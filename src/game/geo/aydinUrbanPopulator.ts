import type { Map as MapLibreMap } from 'maplibre-gl';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ColliderBox, SeasonType } from '../../types/game';
import { overlapsAny } from '../world/geometryHelpers';
import {
  ACTOR_GEO_SCALE,
  AYDIN_MAIN_BOULEVARDS,
  AYDIN_WORLD_BOUNDS,
  isPointInCustomLandmarkExclusion,
  isPointInKentMeydaniWaterMask,
  LANDMARK_REAL_COORDS,
  latLngToWorldXZ,
} from './aydinGeo';

export interface UrbanPopulatorUpdateParams {
  dt: number;
  elapsed: number;
  lookX: number;
  lookZ: number;
  season: SeasonType;
  frostFactor: number;
  lampLevel: number;
  goldenWarmth: number;
  nightMix: number;
}

export interface AydinUrbanPopulator {
  group: THREE.Group;
  ingestFromMap: (map: MapLibreMap) => void;
  update: (params: UrbanPopulatorUpdateParams) => void;
  isCleanSidewalkSpot: (x: number, z: number, footprintRadiusM: number) => boolean;
  dispose: () => void;
}

interface PlacedLamp {
  index: number;
  x: number;
  z: number;
  headX: number;
  headY: number;
  headZ: number;
  facingAngle: number;
  normalX: number;
  normalZ: number;
  hidden: boolean;
}

interface PlacedBench {
  index: number;
  x: number;
  z: number;
  rotY: number;
  normalX: number;
  normalZ: number;
  prunable: boolean;
  hidden: boolean;
}

interface PlacedTreeSlot {
  index: number;
  x: number;
  z: number;
  scale: number;
  rotY: number;
  variant: number;
  prunable: boolean;
  isSidewalkEdge?: boolean;
  hidden: boolean;
}

// Reusable scratch objects (zero per-frame GC)
const _dummy = new THREE.Object3D();
const _cTmp = new THREE.Color();
const _cTarget = new THREE.Color();
const _cSpringTint = new THREE.Color(0xd7eac2);
const _cSummerTint = new THREE.Color(0xffffff);
const _cAutumnTint = new THREE.Color(0xe5c88c);
const _cPlaneAutumnTint = new THREE.Color(0xdfb056);
const _cWinterTint = new THREE.Color(0xcfdce3);
const _cFrost = new THREE.Color(0xeef5fb);
const _cLampDay = new THREE.Color(0xfff1cf);
const _cLampWarm = new THREE.Color(0xffc966);

// Deterministic fast hash in [0, 1)
function hash2D(ix: number, iz: number, seed = 0): number {
  let h = (ix * 374761393 + iz * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >> 13)) * 1274126177) | 0;
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}

function addVerticalVertexGradient(
  geo: THREE.BufferGeometry,
  topHex: number,
  bottomHex: number
): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const span = Math.max(0.01, maxY - minY);
  const top = new THREE.Color(topHex);
  const bot = new THREE.Color(bottomHex);
  const tmp = new THREE.Color();
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = THREE.MathUtils.clamp((pos.getY(i) - minY) / span, 0, 1);
    tmp.copy(bot).lerp(top, t);
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function createOrientedLimb(
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  rBot: number,
  rTop: number,
  segs = 6
): THREE.BufferGeometry {
  const start = new THREE.Vector3(x0, y0, z0);
  const end = new THREE.Vector3(x1, y1, z1);
  const dir = new THREE.Vector3().subVectors(end, start);
  const len = Math.max(0.05, dir.length());
  const geo = new THREE.CylinderGeometry(rTop, rBot, len, segs);
  geo.translate(0, len * 0.5, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    dir.normalize()
  );
  geo.applyQuaternion(q);
  geo.translate(start.x, start.y, start.z);
  return geo;
}

/**
 * Multi-part gnarled Aegean Olive Tree (Zeytin Ağacı) trunk & airy silvery-sage crown.
 */
function createOliveTrunkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    // Flared gnarled lower trunk
    createOrientedLimb(0, 0, 0, 0.08, 1.35, -0.05, 0.36, 0.22, 7),
    createOrientedLimb(0.14, 0, 0.08, 0.03, 0.55, 0.02, 0.16, 0.08, 5),
    createOrientedLimb(-0.14, 0, -0.08, -0.02, 0.52, -0.02, 0.15, 0.08, 5),
    // 3 spreading olive boughs
    createOrientedLimb(0.06, 1.22, -0.04, 0.85, 2.38, 0.42, 0.14, 0.065, 6),
    createOrientedLimb(0.06, 1.25, -0.04, -0.82, 2.32, 0.28, 0.14, 0.065, 6),
    createOrientedLimb(0.06, 1.28, -0.04, 0.05, 2.48, -0.78, 0.13, 0.06, 6),
  ];
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  addVerticalVertexGradient(merged, 0xffffff, 0xc4b8ab);
  return merged;
}

function createOliveCrownGeometry(): THREE.BufferGeometry {
  const lobes: Array<[number, number, number, number, number, number]> = [
    [0.0, 2.95, 0.0, 1.38, 0.88, 1.32],
    [0.95, 2.62, 0.45, 0.96, 0.68, 0.94],
    [-0.92, 2.58, 0.35, 0.98, 0.68, 0.92],
    [0.12, 2.68, -0.92, 0.94, 0.66, 0.92],
    [-0.45, 3.22, -0.35, 0.82, 0.6, 0.82],
    [0.52, 3.26, 0.22, 0.84, 0.6, 0.82],
    [0.0, 3.55, -0.06, 0.72, 0.52, 0.72],
  ];
  const parts = lobes.map(([x, y, z, sx, sy, sz]) => {
    const g = new THREE.IcosahedronGeometry(1, 1);
    g.scale(sx, sy, sz);
    g.translate(x, y, z);
    return g;
  });
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  addVerticalVertexGradient(merged, 0xffffff, 0xbec9b6);
  return merged;
}

/**
 * Multi-part Mediterranean Pine (Fıstık Çamı / Çam) trunk & tiered faceted crown.
 */
function createPineTrunkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    createOrientedLimb(0, 0, 0, 0, 2.35, 0, 0.32, 0.16, 7),
    createOrientedLimb(0.12, 0, 0.06, 0, 0.55, 0, 0.14, 0.07, 5),
    createOrientedLimb(-0.11, 0, -0.07, 0, 0.55, 0, 0.13, 0.07, 5),
  ];
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

function createPineCrownGeometry(): THREE.BufferGeometry {
  const tiers = [
    { y: 2.35, r: 1.55, h: 1.45, segs: 8, rot: 0.0 },
    { y: 3.32, r: 1.26, h: 1.35, segs: 8, rot: 0.42 },
    { y: 4.22, r: 0.88, h: 1.18, segs: 7, rot: 0.84 },
    { y: 4.96, r: 0.48, h: 0.9, segs: 6, rot: 0.22 },
  ];
  const parts: THREE.BufferGeometry[] = [];
  for (const t of tiers) {
    const c = new THREE.ConeGeometry(t.r, t.h, t.segs, 1, false);
    c.rotateY(t.rot);
    c.translate(0, t.y, 0);
    const nonIdx = c.toNonIndexed();
    c.dispose();
    nonIdx.computeVertexNormals();
    addVerticalVertexGradient(nonIdx, 0xf2fae9, 0x9ab890);
    parts.push(nonIdx);
  }
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Multi-part Boulevard Palm (Palmiye) ringed trunk & arched double-tier fronds.
 */
function createPalmTrunkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    createOrientedLimb(0, 0, 0, 0.08, 1.9, 0.02, 0.3, 0.23, 7),
    createOrientedLimb(0.08, 1.85, 0.02, 0.14, 3.8, 0.04, 0.23, 0.18, 7),
    createOrientedLimb(0.14, 3.75, 0.04, 0.1, 5.45, 0.02, 0.18, 0.14, 7),
  ];
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  addVerticalVertexGradient(merged, 0xffffff, 0xc7b5a1);
  return merged;
}

function createPalmCrownGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const frondCount = 9;
  for (let i = 0; i < frondCount; i++) {
    const angle = (i * Math.PI * 2) / frondCount;
    const outer = new THREE.BoxGeometry(0.44, 0.09, 2.35);
    outer.translate(0, 0, 1.12);
    outer.rotateX(0.32);
    outer.rotateY(angle);
    outer.translate(0.1, 5.45, 0.02);
    parts.push(outer);

    const inner = new THREE.BoxGeometry(0.32, 0.08, 1.55);
    inner.translate(0, 0, 0.75);
    inner.rotateX(-0.2);
    inner.rotateY(angle + 0.34);
    inner.translate(0.1, 5.62, 0.02);
    parts.push(inner);
  }
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  addVerticalVertexGradient(merged, 0xffffff, 0xbfd1ae);
  return merged;
}

/**
 * Multi-part Anatolian Plane Tree (Çınar Ağacı): broad pale-mottled trunk with 4 spreading limbs
 * and a wide, lush billowing canopy for shady Aydın boulevards and historic squares.
 */
function createPlaneTrunkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    createOrientedLimb(0, 0, 0, 0.04, 1.95, 0.03, 0.42, 0.28, 8),
    createOrientedLimb(0.18, 0, 0.1, 0.04, 0.65, 0.02, 0.18, 0.09, 5),
    createOrientedLimb(-0.17, 0, -0.1, -0.02, 0.62, -0.02, 0.17, 0.09, 5),
    // 4 broad spreading boughs supporting the wide umbrella dome
    createOrientedLimb(0.04, 1.8, 0.02, 1.25, 3.25, 0.72, 0.17, 0.08, 6),
    createOrientedLimb(0.04, 1.82, 0.02, -1.22, 3.18, 0.65, 0.17, 0.08, 6),
    createOrientedLimb(0.04, 1.86, 0.02, 0.62, 3.35, -1.18, 0.16, 0.075, 6),
    createOrientedLimb(0.04, 1.84, 0.02, -0.68, 3.28, -1.12, 0.16, 0.075, 6),
  ];
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  addVerticalVertexGradient(merged, 0xf2ede3, 0xa89f92);
  return merged;
}

function createPlaneCrownGeometry(): THREE.BufferGeometry {
  const lobes: Array<[number, number, number, number, number, number]> = [
    [0.0, 4.15, 0.0, 1.85, 1.25, 1.85],
    [1.38, 3.65, 0.78, 1.28, 0.92, 1.25],
    [-1.34, 3.6, 0.72, 1.3, 0.9, 1.22],
    [0.72, 3.72, -1.32, 1.26, 0.92, 1.24],
    [-0.76, 3.68, -1.26, 1.24, 0.88, 1.22],
    [0.95, 4.52, -0.45, 1.08, 0.82, 1.05],
    [-0.92, 4.48, 0.42, 1.06, 0.8, 1.04],
    [0.12, 4.92, -0.08, 1.02, 0.72, 1.02],
  ];
  const parts = lobes.map(([x, y, z, sx, sy, sz]) => {
    const g = new THREE.IcosahedronGeometry(1, 1);
    g.scale(sx, sy, sz);
    g.translate(x, y, z);
    return g;
  });
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  addVerticalVertexGradient(merged, 0xffffff, 0xa9bf96);
  return merged;
}

/**
 * Multi-part Mediterranean Shrub & Flower Cluster (Çalı & Çiçek Kümesi):
 * rounded evergreen boxwood/oleander mound + bright sunlit blossom tufts.
 */
function createShrubFoliageGeometry(): THREE.BufferGeometry {
  const mounds: Array<[number, number, number, number, number, number]> = [
    [0.0, 0.42, 0.0, 0.72, 0.48, 0.7],
    [0.54, 0.34, 0.24, 0.52, 0.38, 0.5],
    [-0.5, 0.36, 0.28, 0.54, 0.4, 0.52],
    [0.18, 0.32, -0.52, 0.5, 0.36, 0.48],
    [-0.44, 0.3, -0.38, 0.46, 0.34, 0.46],
  ];
  const parts = mounds.map(([x, y, z, sx, sy, sz]) => {
    const g = new THREE.IcosahedronGeometry(1, 1);
    g.scale(sx, sy, sz);
    g.translate(x, y, z);
    return g;
  });
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  addVerticalVertexGradient(merged, 0xffffff, 0x99b38b);
  return merged;
}

function createShrubBlossomGeometry(): THREE.BufferGeometry {
  const blooms: Array<[number, number, number, number]> = [
    [0.06, 0.84, 0.08, 0.21],
    [-0.32, 0.74, 0.26, 0.18],
    [0.44, 0.68, 0.34, 0.19],
    [0.58, 0.58, -0.08, 0.16],
    [-0.56, 0.62, 0.02, 0.17],
    [0.14, 0.66, -0.46, 0.18],
    [-0.36, 0.58, -0.38, 0.16],
    [0.26, 0.78, -0.18, 0.17],
    [-0.14, 0.76, 0.42, 0.16],
  ];
  const parts = blooms.map(([x, y, z, r]) => {
    const g = new THREE.IcosahedronGeometry(r, 0);
    g.scale(1.12, 0.78, 1.12);
    g.translate(x, y, z);
    return g;
  });
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Multi-part Cast-Iron Boulevard Street Lamp (pedestal + post + gooseneck arm + lantern cap).
 * Oriented so the lantern arm extends along +X (inward over the boulevard asphalt).
 */
function createStreetLampPoleGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Octagonal stepped cast-iron plinth
  const base1 = new THREE.CylinderGeometry(0.28, 0.36, 0.42, 8);
  base1.translate(0, 0.21, 0);
  parts.push(base1);

  const base2 = new THREE.CylinderGeometry(0.19, 0.26, 0.55, 8);
  base2.translate(0, 0.69, 0);
  parts.push(base2);

  // Decorative collar ring
  const collar = new THREE.CylinderGeometry(0.22, 0.22, 0.12, 8);
  collar.translate(0, 1.0, 0);
  parts.push(collar);

  // Tapered main post
  const post = new THREE.CylinderGeometry(0.085, 0.145, 4.35, 8);
  post.translate(0, 3.18, 0);
  parts.push(post);

  // Curved gooseneck cantilever arm extending toward +X
  const arm1 = createOrientedLimb(0, 5.25, 0, 0.48, 5.72, 0, 0.075, 0.062, 6);
  const arm2 = createOrientedLimb(0.48, 5.72, 0, 1.15, 5.78, 0, 0.062, 0.055, 6);
  const arm3 = createOrientedLimb(1.15, 5.78, 0, 1.42, 5.56, 0, 0.055, 0.05, 6);
  parts.push(arm1, arm2, arm3);

  // Ornamental diagonal scroll brace
  const brace = createOrientedLimb(0, 4.68, 0, 0.62, 5.58, 0, 0.036, 0.036, 5);
  parts.push(brace);

  // Wide vintage lantern cap hood
  const cap = new THREE.ConeGeometry(0.42, 0.26, 8);
  cap.translate(1.42, 5.52, 0);
  parts.push(cap);

  // Top finial spire
  const finial = new THREE.CylinderGeometry(0.015, 0.06, 0.22, 6);
  finial.translate(1.42, 5.72, 0);
  parts.push(finial);

  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

function createStreetLampBulbGeometry(): THREE.BufferGeometry {
  const globe = new THREE.CylinderGeometry(0.24, 0.16, 0.44, 8);
  globe.translate(1.42, 5.18, 0);
  return globe;
}

function createStreetLampHaloGeometry(): THREE.BufferGeometry {
  const halo = new THREE.SphereGeometry(0.95, 10, 8);
  halo.translate(1.42, 5.16, 0);
  return halo;
}

function createWarmLightPoolTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size * 0.5,
      size * 0.5,
      2,
      size * 0.5,
      size * 0.5,
      size * 0.5
    );
    grad.addColorStop(0.0, 'rgba(255, 228, 148, 0.95)');
    grad.addColorStop(0.32, 'rgba(255, 192, 92, 0.56)');
    grad.addColorStop(0.68, 'rgba(255, 152, 52, 0.18)');
    grad.addColorStop(1.0, 'rgba(255, 140, 40, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Multi-part Park / Plaza Bench: cedar wood slats + wrought-iron frame & armrests.
 */
function createBenchWoodGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // 3 seat planks
  for (let i = 0; i < 3; i++) {
    const slat = new THREE.BoxGeometry(2.15, 0.065, 0.16);
    slat.translate(0, 0.48, -0.17 + i * 0.175);
    parts.push(slat);
  }
  // 2 reclined backrest planks
  for (let i = 0; i < 2; i++) {
    const back = new THREE.BoxGeometry(2.15, 0.15, 0.06);
    back.rotateX(-0.2);
    back.translate(0, 0.72 + i * 0.19, -0.3 + i * -0.04);
    parts.push(back);
  }
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

function createBenchIronGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const xs = [-0.88, 0.88];
  for (const x of xs) {
    // Front & rear legs
    const frontLeg = new THREE.BoxGeometry(0.07, 0.52, 0.07);
    frontLeg.translate(x, 0.26, 0.22);
    parts.push(frontLeg);

    const rearLeg = new THREE.BoxGeometry(0.07, 0.96, 0.07);
    rearLeg.rotateX(-0.14);
    rearLeg.translate(x, 0.47, -0.26);
    parts.push(rearLeg);

    // Seat crossrail
    const seatRail = new THREE.BoxGeometry(0.07, 0.06, 0.56);
    seatRail.translate(x, 0.43, -0.02);
    parts.push(seatRail);

    // Armrest loop
    const arm = new THREE.BoxGeometry(0.07, 0.055, 0.46);
    arm.translate(x, 0.66, 0.02);
    parts.push(arm);

    const armPost = new THREE.BoxGeometry(0.06, 0.22, 0.06);
    armPost.translate(x, 0.56, 0.22);
    parts.push(armPost);
  }

  // Center under-seat support bar
  const tie = new THREE.BoxGeometry(1.76, 0.055, 0.06);
  tie.translate(0, 0.38, -0.02);
  parts.push(tie);

  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

// Fast 2D point-in-ring ray-casting test in Three.js world (x, z) meters
function pointInRingXZ(x: number, z: number, ring: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const zi = ring[i][1];
    const xj = ring[j][0];
    const zj = ring[j][1];
    const intersect =
      zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function createAydinUrbanPopulator(
  scene: THREE.Scene,
  colliders: ColliderBox[],
  isSoftwareGl: boolean
): AydinUrbanPopulator {
  const group = new THREE.Group();
  group.name = 'aydin-urban-populator';
  scene.add(group);

  const disposables: { dispose: () => void }[] = [];

  // Generous pre-allocated capacities for rich Aydın urban canopy & street lighting
  const OLIVE_CAP = 2200;
  const PINE_CAP = 900;
  const PALM_CAP = 720;
  const PLANE_CAP = 900;
  const SHRUB_CAP = 1350;
  const LAMP_CAP = 980;
  const BENCH_CAP = 340;

  const treeScaleBase = ACTOR_GEO_SCALE * 1.18;
  const shrubScaleBase = ACTOR_GEO_SCALE * 1.0;
  const lampScaleBase = ACTOR_GEO_SCALE * 1.05;
  const benchScaleBase = ACTOR_GEO_SCALE * 0.96;

  // --- 1. Olive Trees (Zeytinlikler & Park/Avenue Olives) ---
  const oliveTrunkGeo = createOliveTrunkGeometry();
  const oliveCrownGeo = createOliveCrownGeometry();
  const oliveTrunkMat = new THREE.MeshStandardMaterial({
    color: 0x6f5b4a,
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.02,
  });
  const oliveCrownMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.0,
  });
  const oliveTrunks = new THREE.InstancedMesh(oliveTrunkGeo, oliveTrunkMat, OLIVE_CAP);
  const oliveCrowns = new THREE.InstancedMesh(oliveCrownGeo, oliveCrownMat, OLIVE_CAP);
  oliveTrunks.count = 0;
  oliveCrowns.count = 0;
  oliveTrunks.castShadow = false;
  oliveTrunks.receiveShadow = true;
  oliveCrowns.castShadow = !isSoftwareGl;
  oliveCrowns.receiveShadow = true;
  oliveTrunks.frustumCulled = false;
  oliveCrowns.frustumCulled = false;
  group.add(oliveTrunks, oliveCrowns);
  disposables.push(oliveTrunkGeo, oliveCrownGeo, oliveTrunkMat, oliveCrownMat);

  // --- 2. Mediterranean Stone Pines (Çam) ---
  const pineTrunkGeo = createPineTrunkGeometry();
  const pineCrownGeo = createPineCrownGeometry();
  const pineTrunkMat = new THREE.MeshStandardMaterial({
    color: 0x7e5035,
    roughness: 0.9,
    metalness: 0.02,
  });
  const pineCrownMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.8,
    flatShading: true,
  });
  const pineTrunks = new THREE.InstancedMesh(pineTrunkGeo, pineTrunkMat, PINE_CAP);
  const pineCrowns = new THREE.InstancedMesh(pineCrownGeo, pineCrownMat, PINE_CAP);
  pineTrunks.count = 0;
  pineCrowns.count = 0;
  pineTrunks.castShadow = false;
  pineCrowns.castShadow = !isSoftwareGl;
  pineCrowns.receiveShadow = true;
  pineTrunks.frustumCulled = false;
  pineCrowns.frustumCulled = false;
  group.add(pineTrunks, pineCrowns);
  disposables.push(pineTrunkGeo, pineCrownGeo, pineTrunkMat, pineCrownMat);

  // --- 3. Boulevard Palms (Palmiye) ---
  const palmTrunkGeo = createPalmTrunkGeometry();
  const palmCrownGeo = createPalmCrownGeometry();
  const palmTrunkMat = new THREE.MeshStandardMaterial({
    color: 0x886a4e,
    vertexColors: true,
    roughness: 0.9,
  });
  const palmCrownMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.72,
  });
  const palmTrunks = new THREE.InstancedMesh(palmTrunkGeo, palmTrunkMat, PALM_CAP);
  const palmCrowns = new THREE.InstancedMesh(palmCrownGeo, palmCrownMat, PALM_CAP);
  palmTrunks.count = 0;
  palmCrowns.count = 0;
  palmTrunks.castShadow = false;
  palmCrowns.castShadow = !isSoftwareGl;
  palmTrunks.frustumCulled = false;
  palmCrowns.frustumCulled = false;
  group.add(palmTrunks, palmCrowns);
  disposables.push(palmTrunkGeo, palmCrownGeo, palmTrunkMat, palmCrownMat);

  // --- 3B. Anatolian Plane Trees (Çınar Ağacı — shady avenues & squares) ---
  const planeTrunkGeo = createPlaneTrunkGeometry();
  const planeCrownGeo = createPlaneCrownGeometry();
  const planeTrunkMat = new THREE.MeshStandardMaterial({
    color: 0xbcb3a4,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.02,
  });
  const planeCrownMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.0,
  });
  const planeTrunks = new THREE.InstancedMesh(planeTrunkGeo, planeTrunkMat, PLANE_CAP);
  const planeCrowns = new THREE.InstancedMesh(planeCrownGeo, planeCrownMat, PLANE_CAP);
  planeTrunks.count = 0;
  planeCrowns.count = 0;
  planeTrunks.castShadow = false;
  planeTrunks.receiveShadow = true;
  planeCrowns.castShadow = !isSoftwareGl;
  planeCrowns.receiveShadow = true;
  planeTrunks.frustumCulled = false;
  planeCrowns.frustumCulled = false;
  group.add(planeTrunks, planeCrowns);
  disposables.push(planeTrunkGeo, planeCrownGeo, planeTrunkMat, planeCrownMat);

  // --- 3C. Mediterranean Shrub & Flower Clusters (Çalı & Çiçek Kümeleri) ---
  const shrubFoliageGeo = createShrubFoliageGeometry();
  const shrubFlowerGeo = createShrubBlossomGeometry();
  const shrubFoliageMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.0,
  });
  const shrubFlowerMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.68,
    metalness: 0.0,
  });
  const shrubFoliages = new THREE.InstancedMesh(shrubFoliageGeo, shrubFoliageMat, SHRUB_CAP);
  const shrubFlowers = new THREE.InstancedMesh(shrubFlowerGeo, shrubFlowerMat, SHRUB_CAP);
  shrubFoliages.count = 0;
  shrubFlowers.count = 0;
  shrubFoliages.castShadow = false;
  shrubFoliages.receiveShadow = true;
  shrubFlowers.castShadow = false;
  shrubFlowers.receiveShadow = true;
  shrubFoliages.frustumCulled = false;
  shrubFlowers.frustumCulled = false;
  group.add(shrubFoliages, shrubFlowers);
  disposables.push(shrubFoliageGeo, shrubFlowerGeo, shrubFoliageMat, shrubFlowerMat);

  // --- 4. Boulevard Street Lamps + Warm Evening Ground Light Pools + Halo ---
  const lampPoleGeo = createStreetLampPoleGeometry();
  const lampBulbGeo = createStreetLampBulbGeometry();
  const lampHaloGeo = createStreetLampHaloGeometry();
  const lampPoolGeo = new THREE.PlaneGeometry(18.5, 18.5);
  lampPoolGeo.rotateX(-Math.PI / 2);

  const lampPoleMat = new THREE.MeshStandardMaterial({
    color: 0x2d323a,
    roughness: 0.36,
    metalness: 0.74,
  });
  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff3d4,
    emissive: 0xffb844,
    emissiveIntensity: 0.25,
    roughness: 0.2,
    metalness: 0.05,
  });
  const lampPoolTex = createWarmLightPoolTexture();
  const lampPoolMat = new THREE.MeshBasicMaterial({
    map: lampPoolTex,
    color: 0xffd278,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const lampHaloMat = new THREE.MeshBasicMaterial({
    color: 0xffcc6b,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const lampPoles = new THREE.InstancedMesh(lampPoleGeo, lampPoleMat, LAMP_CAP);
  const lampBulbs = new THREE.InstancedMesh(lampBulbGeo, lampBulbMat, LAMP_CAP);
  const lampPools = new THREE.InstancedMesh(lampPoolGeo, lampPoolMat, LAMP_CAP);
  const lampHalos = new THREE.InstancedMesh(lampHaloGeo, lampHaloMat, LAMP_CAP);
  lampPoles.count = 0;
  lampBulbs.count = 0;
  lampPools.count = 0;
  lampHalos.count = 0;
  lampPoles.castShadow = false;
  lampPoles.receiveShadow = true;
  lampPools.renderOrder = -400;
  lampHalos.renderOrder = 200;
  lampPoles.frustumCulled = false;
  lampBulbs.frustumCulled = false;
  lampPools.frustumCulled = false;
  lampHalos.frustumCulled = false;
  group.add(lampPoles, lampBulbs, lampPools, lampHalos);
  disposables.push(
    lampPoleGeo,
    lampBulbGeo,
    lampHaloGeo,
    lampPoolGeo,
    lampPoleMat,
    lampBulbMat,
    lampPoolTex,
    lampPoolMat,
    lampHaloMat
  );

  // 6 Pooled real PointLights that snap to the closest street lamps around the player/camera at dusk & night
  const pooledPointLights: THREE.PointLight[] = [];
  const pointLightCount = isSoftwareGl ? 2 : 6;
  for (let i = 0; i < pointLightCount; i++) {
    const pl = new THREE.PointLight(0xffbe52, 0, 64, 1.65);
    pl.castShadow = false;
    pl.visible = false;
    group.add(pl);
    pooledPointLights.push(pl);
  }

  // --- 5. Plaza & Promenade Benches ---
  const benchWoodGeo = createBenchWoodGeometry();
  const benchIronGeo = createBenchIronGeometry();
  const benchWoodMat = new THREE.MeshStandardMaterial({
    color: 0x9b6a42,
    roughness: 0.82,
    metalness: 0.04,
  });
  const benchIronMat = new THREE.MeshStandardMaterial({
    color: 0x2c3037,
    roughness: 0.4,
    metalness: 0.74,
  });
  const benchWoods = new THREE.InstancedMesh(benchWoodGeo, benchWoodMat, BENCH_CAP);
  const benchIrons = new THREE.InstancedMesh(benchIronGeo, benchIronMat, BENCH_CAP);
  benchWoods.count = 0;
  benchIrons.count = 0;
  benchWoods.castShadow = !isSoftwareGl;
  benchWoods.receiveShadow = true;
  benchIrons.receiveShadow = true;
  benchWoods.frustumCulled = false;
  benchIrons.frustumCulled = false;
  group.add(benchWoods, benchIrons);
  disposables.push(benchWoodGeo, benchIronGeo, benchWoodMat, benchIronMat);

  // Palettes for natural lo-fi variation (per-instance setColorAt)
  const OLIVE_PALETTE = [0x829770, 0x8ea37d, 0x758b65, 0x99ad87, 0x6f8560, 0x899e78];
  const PINE_PALETTE = [0x4c7942, 0x58874b, 0x436d3a, 0x629052, 0x4f7d45];
  const PALM_PALETTE = [0x608f47, 0x6f9e53, 0x54813e, 0x76a65a];
  const PLANE_PALETTE = [0x588c42, 0x679c4c, 0x4f803b, 0x73a655, 0x609348];
  const SHRUB_PALETTE = [0x4c7c3e, 0x598b47, 0x437037, 0x62944f, 0x538443];
  const FLOWER_PALETTE = [
    0xd94c7a, // Aegean bougainvillea magenta
    0xeb7c9f, // Oleander rose pink
    0xf2b944, // Sunlit marigold gold
    0xa380cf, // Mediterranean lavender
    0xfaf2e1, // Warm jasmine white
    0xe46e56, // Terracotta geranium coral
  ];

  // Spatial deduplication & fine-grained 3m occupancy sets (strict road, building & water exclusion)
  const OCC_CELL = 3;
  const treeCells = new Set<string>();
  const shrubCells = new Set<string>();
  const lampCells = new Set<string>();
  const benchCells = new Set<string>();
  const buildingCells = new Set<string>();
  const roadCells = new Set<string>();
  const waterCells = new Set<string>();
  const processedTileKeys = new Set<string>();
  const stampedRoadGeomKeys = new Set<string>();

  const oliveSlots: PlacedTreeSlot[] = [];
  const pineSlots: PlacedTreeSlot[] = [];
  const palmSlots: PlacedTreeSlot[] = [];
  const planeSlots: PlacedTreeSlot[] = [];
  const shrubSlots: PlacedTreeSlot[] = [];
  const placedLamps: PlacedLamp[] = [];
  const benchSlots: PlacedBench[] = [];

  const cellKey = (x: number, z: number, cellSize: number) =>
    `${Math.round(x / cellSize)},${Math.round(z / cellSize)}`;

  const stampDiskToSet = (
    set: Set<string>,
    cx: number,
    cz: number,
    radiusM: number
  ): boolean => {
    const rCells = Math.ceil(radiusM / OCC_CELL);
    const gx0 = Math.round(cx / OCC_CELL);
    const gz0 = Math.round(cz / OCC_CELL);
    const rLimitSq = (radiusM + OCC_CELL * 0.55) * (radiusM + OCC_CELL * 0.55);
    let added = false;
    for (let dx = -rCells; dx <= rCells; dx++) {
      const wx = (gx0 + dx) * OCC_CELL;
      const ddx = wx - cx;
      for (let dz = -rCells; dz <= rCells; dz++) {
        const wz = (gz0 + dz) * OCC_CELL;
        const ddz = wz - cz;
        if (ddx * ddx + ddz * ddz <= rLimitSq) {
          const k = `${gx0 + dx},${gz0 + dz}`;
          if (!set.has(k)) {
            set.add(k);
            added = true;
          }
        }
      }
    }
    return added;
  };

  const stampSegmentToSet = (
    set: Set<string>,
    ax: number,
    az: number,
    bx: number,
    bz: number,
    halfWidthM: number
  ): boolean => {
    const dx = bx - ax;
    const dz = bz - az;
    const segLen = Math.hypot(dx, dz);
    const step = Math.max(1.8, Math.min(2.6, halfWidthM * 0.55));
    const steps = Math.max(1, Math.ceil(segLen / step));
    let added = false;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const px = ax + dx * t;
      const pz = az + dz * t;
      if (stampDiskToSet(set, px, pz, halfWidthM)) {
        added = true;
      }
    }
    return added;
  };

  const stampPolygonToSet = (
    set: Set<string>,
    ringXZ: Array<[number, number]>,
    edgePadM: number,
    maxCellsSpan = 75
  ): boolean => {
    if (ringXZ.length < 3) return false;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < ringXZ.length; i++) {
      const [wx, wz] = ringXZ[i];
      if (wx < minX) minX = wx;
      if (wx > maxX) maxX = wx;
      if (wz < minZ) minZ = wz;
      if (wz > maxZ) maxZ = wz;
    }
    if (!inWorldBounds((minX + maxX) * 0.5, (minZ + maxZ) * 0.5)) return false;

    const clampedMinX = Math.max(minX - edgePadM, AYDIN_WORLD_BOUNDS.minX - 180);
    const clampedMaxX = Math.min(maxX + edgePadM, AYDIN_WORLD_BOUNDS.maxX + 180);
    const clampedMinZ = Math.max(minZ - edgePadM, AYDIN_WORLD_BOUNDS.minZ - 240);
    const clampedMaxZ = Math.min(maxZ + edgePadM, AYDIN_WORLD_BOUNDS.maxZ + 180);

    const x0 = Math.floor(clampedMinX / OCC_CELL);
    const x1 = Math.ceil(clampedMaxX / OCC_CELL);
    const z0 = Math.floor(clampedMinZ / OCC_CELL);
    const z1 = Math.ceil(clampedMaxZ / OCC_CELL);
    let added = false;

    // 1. Interior cells via exact point-in-polygon
    if (x1 - x0 <= maxCellsSpan && z1 - z0 <= maxCellsSpan) {
      for (let gx = x0; gx <= x1; gx++) {
        const wx = gx * OCC_CELL;
        for (let gz = z0; gz <= z1; gz++) {
          const wz = gz * OCC_CELL;
          if (pointInRingXZ(wx, wz, ringXZ)) {
            const k = `${gx},${gz}`;
            if (!set.has(k)) {
              set.add(k);
              added = true;
            }
          }
        }
      }
    }

    // 2. Perimeter margin along every polygon edge so angled walls & shorelines stay cleanly padded
    if (edgePadM > 0.2) {
      for (let i = 0; i < ringXZ.length; i++) {
        const [ax, az] = ringXZ[i];
        const [bx, bz] = ringXZ[(i + 1) % ringXZ.length];
        if (Math.hypot(bx - ax, bz - az) < 0.2) continue;
        if (stampSegmentToSet(set, ax, az, bx, bz, edgePadM)) {
          added = true;
        }
      }
    }
    return added;
  };

  const hasCellNear = (set: Set<string>, x: number, z: number, extraCells = 0): boolean => {
    const cx = Math.round(x / OCC_CELL);
    const cz = Math.round(z / OCC_CELL);
    if (extraCells <= 0) return set.has(`${cx},${cz}`);
    for (let dx = -extraCells; dx <= extraCells; dx++) {
      for (let dz = -extraCells; dz <= extraCells; dz++) {
        if (set.has(`${cx + dx},${cz + dz}`)) return true;
      }
    }
    return false;
  };

  const isBuildingOccupied = (x: number, z: number, extraCells = 0): boolean =>
    hasCellNear(buildingCells, x, z, extraCells);

  const isRoadOccupied = (x: number, z: number, extraCells = 0): boolean =>
    hasCellNear(roadCells, x, z, extraCells);

  const isWaterOccupied = (x: number, z: number, extraCells = 0): boolean =>
    hasCellNear(waterCells, x, z, extraCells);

  const inWorldBounds = (x: number, z: number): boolean =>
    x >= AYDIN_WORLD_BOUNDS.minX - 180 &&
    x <= AYDIN_WORLD_BOUNDS.maxX + 180 &&
    z >= AYDIN_WORLD_BOUNDS.minZ - 240 &&
    z <= AYDIN_WORLD_BOUNDS.maxZ + 180;

  // Check if a slim sidewalk prop (lamp or bench) sits safely off asphalt, buildings, and water
  const isCleanSidewalkFurnitureSpot = (
    x: number,
    z: number,
    footprintRadiusM: number
  ): boolean => {
    if (!inWorldBounds(x, z)) return false;
    if (isWaterOccupied(x, z, 0)) return false;
    if (isRoadOccupied(x, z, 0)) return false;
    if (isBuildingOccupied(x, z, 0)) return false;
    // Check 4 footprint extremities so benches/poles never protrude onto asphalt or into water
    const r = footprintRadiusM;
    if (
      isRoadOccupied(x + r, z, 0) ||
      isRoadOccupied(x - r, z, 0) ||
      isRoadOccupied(x, z + r, 0) ||
      isRoadOccupied(x, z - r, 0) ||
      isWaterOccupied(x + r, z, 0) ||
      isWaterOccupied(x - r, z, 0) ||
      isWaterOccupied(x, z + r, 0) ||
      isWaterOccupied(x, z - r, 0)
    ) {
      return false;
    }
    if (overlapsAny(x, z, r * 2 + 0.6, r * 2 + 0.6, colliders, 1.1)) return false;
    return true;
  };

  // Strict clearance check for sidewalk-edge boulevard trees (never protrudes onto asphalt, walls, or water)
  const isCleanSidewalkTreeSpot = (x: number, z: number): boolean => {
    if (!inWorldBounds(x, z)) return false;
    if (isPointInCustomLandmarkExclusion(x, z, 1.5)) return false;
    if (isWaterOccupied(x, z, 1)) return false;
    if (isRoadOccupied(x, z, 0) || isBuildingOccupied(x, z, 0)) return false;
    const r = 1.4;
    if (
      isRoadOccupied(x + r, z, 0) ||
      isRoadOccupied(x - r, z, 0) ||
      isRoadOccupied(x, z + r, 0) ||
      isRoadOccupied(x, z - r, 0) ||
      isBuildingOccupied(x + r, z, 0) ||
      isBuildingOccupied(x - r, z, 0) ||
      isBuildingOccupied(x, z + r, 0) ||
      isBuildingOccupied(x, z - r, 0)
    ) {
      return false;
    }
    if (overlapsAny(x, z, 3.6, 3.6, colliders, 1.8)) return false;
    return true;
  };

  const canPlaceSidewalkTree = (x: number, z: number, minCellSize: number): boolean => {
    if (treeCells.has(cellKey(x, z, minCellSize))) return false;
    return isCleanSidewalkTreeSpot(x, z);
  };

  // Trees strictly avoid water (+3m), roads (+3m), buildings (+3m), and custom landmark footprints
  const canPlaceTree = (
    x: number,
    z: number,
    minCellSize: number
  ): boolean => {
    if (!inWorldBounds(x, z)) return false;
    if (treeCells.has(cellKey(x, z, minCellSize))) return false;
    if (isPointInCustomLandmarkExclusion(x, z, 2)) return false;
    if (isWaterOccupied(x, z, 1)) return false;
    if (isRoadOccupied(x, z, 1)) return false;
    if (isBuildingOccupied(x, z, 1)) return false;
    if (overlapsAny(x, z, 4.5, 4.5, colliders, 2.5)) return false;
    return true;
  };

  const canPlaceShrub = (
    x: number,
    z: number,
    minCellSize: number,
    allowNearLandmark = false
  ): boolean => {
    if (!inWorldBounds(x, z)) return false;
    if (shrubCells.has(cellKey(x, z, minCellSize))) return false;
    if (!allowNearLandmark && isPointInCustomLandmarkExclusion(x, z, 0)) return false;
    if (isWaterOccupied(x, z, 0)) return false;
    if (isRoadOccupied(x, z, 0)) return false;
    if (isBuildingOccupied(x, z, 0)) return false;
    if (overlapsAny(x, z, 2.4, 2.4, colliders, 1.0)) return false;
    return true;
  };

  // Physical road carriageway exclusion half-widths matching widened (~2.2x) ROAD_PHYSICAL_WIDTHS_M + curb margin
  const getRoadCarriagewayHalfWidth = (roadClass: string): number => {
    switch (roadClass) {
      case 'motorway':
      case 'trunk':
      case 'primary':
        return 12.9; // 12.0m asphalt + 0.9m inner curb buffer -> sidewalk strip is 12.6..15.8m
      case 'secondary':
      case 'tertiary':
        return 10.0; // 9.2m asphalt + 0.8m inner curb buffer -> sidewalk strip is 9.7..12.4m
      case 'minor':
      case 'service':
      case 'track':
      case 'living_street':
        return 7.0; // 6.3m asphalt + 0.7m inner curb buffer -> sidewalk strip is 6.7..8.8m
      case 'pedestrian':
      case 'path':
        return 5.2; // 4.8m walkway + 0.4m edge clearance
      case 'rail':
        return 5.5;
      default:
        return 7.0;
    }
  };

  // Pre-stamp Aydın's main boulevards before Phase 1 so even frame-0 plaza props stay off asphalt
  for (const blv of AYDIN_MAIN_BOULEVARDS) {
    const worldPts = blv.latLngs.map(([lat, lng]) => latLngToWorldXZ(lat, lng));
    const hw = blv.isFlagship ? 12.9 : 10.0;
    for (let s = 0; s < worldPts.length - 1; s++) {
      stampSegmentToSet(
        roadCells,
        worldPts[s][0],
        worldPts[s][1],
        worldPts[s + 1][0],
        worldPts[s + 1][1],
        hw
      );
    }
  }

  let oliveDirty = false;
  let pineDirty = false;
  let palmDirty = false;
  let planeDirty = false;
  let shrubDirty = false;
  let lampDirty = false;
  let benchDirty = false;

  const addOlive = (
    x: number,
    z: number,
    scaleMult = 1,
    prunable = true,
    isSidewalkEdge = false
  ): boolean => {
    if (oliveSlots.length >= OLIVE_CAP) return false;
    const idx = oliveSlots.length;
    const h = hash2D(Math.round(x), Math.round(z), 11);
    const rotY = h * Math.PI * 2;
    const scale = treeScaleBase * scaleMult * (0.85 + hash2D(Math.round(x), Math.round(z), 23) * 0.3);
    const heightScale = 0.92 + hash2D(Math.round(x), Math.round(z), 37) * 0.18;

    _dummy.position.set(x, 0, z);
    _dummy.rotation.set(0, rotY, 0);
    _dummy.scale.set(scale, scale * heightScale, scale);
    _dummy.updateMatrix();
    oliveTrunks.setMatrixAt(idx, _dummy.matrix);
    oliveCrowns.setMatrixAt(idx, _dummy.matrix);

    const variant = Math.floor(h * OLIVE_PALETTE.length);
    _cTmp.setHex(OLIVE_PALETTE[variant % OLIVE_PALETTE.length]);
    oliveCrowns.setColorAt(idx, _cTmp);

    oliveSlots.push({
      index: idx,
      x,
      z,
      scale,
      rotY,
      variant,
      prunable,
      isSidewalkEdge,
      hidden: false,
    });
    oliveTrunks.count = oliveSlots.length;
    oliveCrowns.count = oliveSlots.length;
    treeCells.add(cellKey(x, z, 9));
    oliveDirty = true;
    return true;
  };

  const addPine = (
    x: number,
    z: number,
    scaleMult = 1,
    prunable = true,
    isSidewalkEdge = false
  ): boolean => {
    if (pineSlots.length >= PINE_CAP) return false;
    const idx = pineSlots.length;
    const h = hash2D(Math.round(x), Math.round(z), 41);
    const rotY = h * Math.PI * 2;
    const scale = treeScaleBase * scaleMult * (0.86 + hash2D(Math.round(x), Math.round(z), 53) * 0.28);
    const heightScale = 0.96 + hash2D(Math.round(x), Math.round(z), 67) * 0.22;

    _dummy.position.set(x, 0, z);
    _dummy.rotation.set(0, rotY, 0);
    _dummy.scale.set(scale, scale * heightScale, scale);
    _dummy.updateMatrix();
    pineTrunks.setMatrixAt(idx, _dummy.matrix);
    pineCrowns.setMatrixAt(idx, _dummy.matrix);

    const variant = Math.floor(h * PINE_PALETTE.length);
    _cTmp.setHex(PINE_PALETTE[variant % PINE_PALETTE.length]);
    pineCrowns.setColorAt(idx, _cTmp);

    pineSlots.push({
      index: idx,
      x,
      z,
      scale,
      rotY,
      variant,
      prunable,
      isSidewalkEdge,
      hidden: false,
    });
    pineTrunks.count = pineSlots.length;
    pineCrowns.count = pineSlots.length;
    treeCells.add(cellKey(x, z, 9));
    pineDirty = true;
    return true;
  };

  const addPalm = (
    x: number,
    z: number,
    scaleMult = 1,
    prunable = true,
    isSidewalkEdge = false
  ): boolean => {
    if (palmSlots.length >= PALM_CAP) return false;
    const idx = palmSlots.length;
    const h = hash2D(Math.round(x), Math.round(z), 79);
    const rotY = h * Math.PI * 2;
    const scale = treeScaleBase * scaleMult * (0.88 + hash2D(Math.round(x), Math.round(z), 89) * 0.24);

    _dummy.position.set(x, 0, z);
    _dummy.rotation.set(0, rotY, 0);
    _dummy.scale.setScalar(scale);
    _dummy.updateMatrix();
    palmTrunks.setMatrixAt(idx, _dummy.matrix);
    palmCrowns.setMatrixAt(idx, _dummy.matrix);

    const variant = Math.floor(h * PALM_PALETTE.length);
    _cTmp.setHex(PALM_PALETTE[variant % PALM_PALETTE.length]);
    palmCrowns.setColorAt(idx, _cTmp);

    palmSlots.push({
      index: idx,
      x,
      z,
      scale,
      rotY,
      variant,
      prunable,
      isSidewalkEdge,
      hidden: false,
    });
    palmTrunks.count = palmSlots.length;
    palmCrowns.count = palmSlots.length;
    treeCells.add(cellKey(x, z, 9));
    palmDirty = true;
    return true;
  };

  const addPlane = (
    x: number,
    z: number,
    scaleMult = 1,
    prunable = true,
    isSidewalkEdge = false
  ): boolean => {
    if (planeSlots.length >= PLANE_CAP) return false;
    const idx = planeSlots.length;
    const h = hash2D(Math.round(x), Math.round(z), 97);
    const rotY = h * Math.PI * 2;
    const scale = treeScaleBase * scaleMult * (0.86 + hash2D(Math.round(x), Math.round(z), 103) * 0.28);
    const heightScale = 0.94 + hash2D(Math.round(x), Math.round(z), 109) * 0.16;

    _dummy.position.set(x, 0, z);
    _dummy.rotation.set(0, rotY, 0);
    _dummy.scale.set(scale, scale * heightScale, scale);
    _dummy.updateMatrix();
    planeTrunks.setMatrixAt(idx, _dummy.matrix);
    planeCrowns.setMatrixAt(idx, _dummy.matrix);

    const variant = Math.floor(h * PLANE_PALETTE.length);
    _cTmp.setHex(PLANE_PALETTE[variant % PLANE_PALETTE.length]);
    planeCrowns.setColorAt(idx, _cTmp);

    planeSlots.push({
      index: idx,
      x,
      z,
      scale,
      rotY,
      variant,
      prunable,
      isSidewalkEdge,
      hidden: false,
    });
    planeTrunks.count = planeSlots.length;
    planeCrowns.count = planeSlots.length;
    treeCells.add(cellKey(x, z, 10));
    planeDirty = true;
    return true;
  };

  const addShrubCluster = (x: number, z: number, scaleMult = 1, prunable = true): boolean => {
    if (shrubSlots.length >= SHRUB_CAP) return false;
    const idx = shrubSlots.length;
    const h = hash2D(Math.round(x), Math.round(z), 149);
    const rotY = h * Math.PI * 2;
    const scale =
      shrubScaleBase * scaleMult * (0.78 + hash2D(Math.round(x), Math.round(z), 157) * 0.44);
    const heightScale = 0.85 + hash2D(Math.round(x), Math.round(z), 163) * 0.32;

    _dummy.position.set(x, 0, z);
    _dummy.rotation.set(0, rotY, 0);
    _dummy.scale.set(scale, scale * heightScale, scale);
    _dummy.updateMatrix();
    shrubFoliages.setMatrixAt(idx, _dummy.matrix);
    shrubFlowers.setMatrixAt(idx, _dummy.matrix);

    const leafVar = Math.floor(h * SHRUB_PALETTE.length);
    _cTmp.setHex(SHRUB_PALETTE[leafVar % SHRUB_PALETTE.length]);
    shrubFoliages.setColorAt(idx, _cTmp);

    const flowerVar = Math.floor(
      hash2D(Math.round(x), Math.round(z), 173) * FLOWER_PALETTE.length
    );
    _cTmp.setHex(FLOWER_PALETTE[flowerVar % FLOWER_PALETTE.length]);
    shrubFlowers.setColorAt(idx, _cTmp);

    shrubSlots.push({ index: idx, x, z, scale, rotY, variant: flowerVar, prunable, hidden: false });
    shrubFoliages.count = shrubSlots.length;
    shrubFlowers.count = shrubSlots.length;
    shrubCells.add(cellKey(x, z, 5));
    shrubDirty = true;
    return true;
  };

  const writeLampMatrices = (
    idx: number,
    x: number,
    z: number,
    facingRoadAngle: number
  ): { headX: number; headY: number; headZ: number } => {
    _dummy.position.set(x, 0, z);
    _dummy.rotation.set(0, facingRoadAngle, 0);
    _dummy.scale.setScalar(lampScaleBase);
    _dummy.updateMatrix();

    lampPoles.setMatrixAt(idx, _dummy.matrix);
    lampBulbs.setMatrixAt(idx, _dummy.matrix);
    lampHalos.setMatrixAt(idx, _dummy.matrix);

    const headX = x + Math.cos(facingRoadAngle) * 1.42 * lampScaleBase;
    const headZ = z - Math.sin(facingRoadAngle) * 1.42 * lampScaleBase;
    const headY = 5.18 * lampScaleBase;

    _dummy.position.set(headX, 0.08, headZ);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.setScalar(1.0);
    _dummy.updateMatrix();
    lampPools.setMatrixAt(idx, _dummy.matrix);
    return { headX, headY, headZ };
  };

  const addLamp = (
    x: number,
    z: number,
    facingRoadAngle: number,
    normalX = 0,
    normalZ = 0
  ): boolean => {
    if (placedLamps.length >= LAMP_CAP) return false;
    if (lampCells.has(cellKey(x, z, 13))) return false;
    if (!isCleanSidewalkFurnitureSpot(x, z, 0.95)) return false;

    const idx = placedLamps.length;
    const { headX, headY, headZ } = writeLampMatrices(idx, x, z, facingRoadAngle);

    placedLamps.push({
      index: idx,
      x,
      z,
      headX,
      headY,
      headZ,
      facingAngle: facingRoadAngle,
      normalX,
      normalZ,
      hidden: false,
    });
    lampPoles.count = placedLamps.length;
    lampBulbs.count = placedLamps.length;
    lampPools.count = placedLamps.length;
    lampHalos.count = placedLamps.length;
    lampCells.add(cellKey(x, z, 13));
    lampDirty = true;
    return true;
  };

  const writeBenchMatrices = (idx: number, x: number, z: number, rotY: number) => {
    _dummy.position.set(x, 0, z);
    _dummy.rotation.set(0, rotY, 0);
    _dummy.scale.setScalar(benchScaleBase);
    _dummy.updateMatrix();
    benchWoods.setMatrixAt(idx, _dummy.matrix);
    benchIrons.setMatrixAt(idx, _dummy.matrix);
  };

  const addBench = (
    x: number,
    z: number,
    rotY: number,
    normalX = 0,
    normalZ = 0,
    prunable = true
  ): boolean => {
    if (benchSlots.length >= BENCH_CAP) return false;
    if (benchCells.has(cellKey(x, z, 7))) return false;
    if (!isCleanSidewalkFurnitureSpot(x, z, 1.25)) return false;

    const idx = benchSlots.length;
    writeBenchMatrices(idx, x, z, rotY);

    benchSlots.push({ index: idx, x, z, rotY, normalX, normalZ, prunable, hidden: false });
    benchWoods.count = benchSlots.length;
    benchIrons.count = benchSlots.length;
    benchCells.add(cellKey(x, z, 7));
    benchDirty = true;
    return true;
  };

  const flushDirtyBuffers = () => {
    if (oliveDirty) {
      oliveTrunks.instanceMatrix.needsUpdate = true;
      oliveCrowns.instanceMatrix.needsUpdate = true;
      if (oliveCrowns.instanceColor) oliveCrowns.instanceColor.needsUpdate = true;
      oliveDirty = false;
    }
    if (pineDirty) {
      pineTrunks.instanceMatrix.needsUpdate = true;
      pineCrowns.instanceMatrix.needsUpdate = true;
      if (pineCrowns.instanceColor) pineCrowns.instanceColor.needsUpdate = true;
      pineDirty = false;
    }
    if (palmDirty) {
      palmTrunks.instanceMatrix.needsUpdate = true;
      palmCrowns.instanceMatrix.needsUpdate = true;
      if (palmCrowns.instanceColor) palmCrowns.instanceColor.needsUpdate = true;
      palmDirty = false;
    }
    if (planeDirty) {
      planeTrunks.instanceMatrix.needsUpdate = true;
      planeCrowns.instanceMatrix.needsUpdate = true;
      if (planeCrowns.instanceColor) planeCrowns.instanceColor.needsUpdate = true;
      planeDirty = false;
    }
    if (shrubDirty) {
      shrubFoliages.instanceMatrix.needsUpdate = true;
      shrubFlowers.instanceMatrix.needsUpdate = true;
      if (shrubFoliages.instanceColor) shrubFoliages.instanceColor.needsUpdate = true;
      if (shrubFlowers.instanceColor) shrubFlowers.instanceColor.needsUpdate = true;
      shrubDirty = false;
    }
    if (lampDirty) {
      lampPoles.instanceMatrix.needsUpdate = true;
      lampBulbs.instanceMatrix.needsUpdate = true;
      lampPools.instanceMatrix.needsUpdate = true;
      lampHalos.instanceMatrix.needsUpdate = true;
      lampDirty = false;
    }
    if (benchDirty) {
      benchWoods.instanceMatrix.needsUpdate = true;
      benchIrons.instanceMatrix.needsUpdate = true;
      benchDirty = false;
    }
  };

  // =========================================================================
  // PHASE 1: Immediate Frame-0 Baseline (Plaza Benches, Park/Square Greenery,
  //          and Northern/Outer Aydın Hillside Olive Groves — ALL prunable
  //          against real OSM roads, buildings, and water as tiles stream in!)
  // =========================================================================

  // 1A. Plaza & Park Benches around Atatürk Kent Meydanı & Iconic Squares
  const seedRingBenches = (
    latLng: [number, number],
    radiusM: number,
    count: number,
    phaseOffset = 0
  ) => {
    const [cx, cz] = latLngToWorldXZ(latLng[0], latLng[1]);
    for (let i = 0; i < count; i++) {
      const ang = (i * Math.PI * 2) / count + phaseOffset;
      const nx = Math.cos(ang);
      const nz = Math.sin(ang);
      const bx = cx + nx * radiusM;
      const bz = cz + nz * radiusM;
      // Face inward toward plaza center (+Z is bench front)
      const rotY = Math.atan2(cx - bx, cz - bz);
      addBench(bx, bz, rotY, -nx, -nz, true);
    }
  };

  // Atatürk Kent Meydanı (centered directly on real coordinate 37.8453, 27.8454)
  const KENT_PLAZA_CENTER: [number, number] = LANDMARK_REAL_COORDS.kentmeydani;
  seedRingBenches(KENT_PLAZA_CENTER, 24, 6, 0.25);
  // Nevzat Biçer Parkı, Tekstil Park & Pınarbaşı park walkways
  seedRingBenches(LANDMARK_REAL_COORDS.nevzatbicerpark, 38, 8, 0.15);
  seedRingBenches(LANDMARK_REAL_COORDS.tekstilpark, 42, 8, 0.45);
  seedRingBenches(LANDMARK_REAL_COORDS.pinarbasi, 40, 8, 0.25);

  // 1A-2. Natural Mixed Plaza & Park Greenery (all prunable against live OSM roads/buildings/water)
  const seedPlazaGreenery = (
    latLng: [number, number],
    treeRadiusM: number,
    treeCount: number,
    shrubRadiusM: number,
    shrubCount: number,
    seedBase: number
  ) => {
    const [cx, cz] = latLngToWorldXZ(latLng[0], latLng[1]);
    for (let i = 0; i < treeCount; i++) {
      const angJitter = (hash2D(i, seedBase, 311) - 0.5) * 0.42;
      const radJitter = (hash2D(i, seedBase, 317) - 0.5) * 7.5;
      const ang = (i * Math.PI * 2) / treeCount + angJitter;
      const tx = cx + Math.cos(ang) * (treeRadiusM + radJitter);
      const tz = cz + Math.sin(ang) * (treeRadiusM + radJitter);
      if (canPlaceTree(tx, tz, 12)) {
        const sp = hash2D(i, seedBase, 331);
        if (sp < 0.46) addPlane(tx, tz, 0.96, true);
        else if (sp < 0.84) addOlive(tx, tz, 0.94, true);
        else addPalm(tx, tz, 0.92, true);
      }
    }
    for (let i = 0; i < shrubCount; i++) {
      const angJitter = (hash2D(i, seedBase, 347) - 0.5) * 0.48;
      const radJitter = (hash2D(i, seedBase, 353) - 0.5) * 6.5;
      const ang = (i * Math.PI * 2) / shrubCount + angJitter;
      const sx = cx + Math.cos(ang) * (shrubRadiusM + radJitter);
      const sz = cz + Math.sin(ang) * (shrubRadiusM + radJitter);
      if (canPlaceShrub(sx, sz, 5, true)) {
        addShrubCluster(sx, sz, 0.92, true);
        if (hash2D(i, seedBase, 359) < 0.5) {
          const cx2 = sx + Math.cos(ang + 1.1) * 3.1;
          const cz2 = sz + Math.sin(ang + 1.1) * 3.1;
          if (canPlaceShrub(cx2, cz2, 4, true)) {
            addShrubCluster(cx2, cz2, 0.72, true);
          }
        }
      }
    }
  };

  seedPlazaGreenery(KENT_PLAZA_CENTER, 34, 8, 28, 10, 11);
  seedPlazaGreenery(LANDMARK_REAL_COORDS.nevzatbicerpark, 46, 10, 36, 14, 61);
  seedPlazaGreenery(LANDMARK_REAL_COORDS.tekstilpark, 50, 10, 40, 14, 71);
  seedPlazaGreenery(LANDMARK_REAL_COORDS.pinarbasi, 48, 10, 38, 12, 79);

  // 1B. Aydın Hillside Olive Groves (Zeytinlikler) — strictly prunable once OSM roads/water/buildings stream in
  {
    const GRID = 34;
    for (let gx = -1950; gx <= 1950; gx += GRID) {
      for (let gz = -2180; gz <= 760; gz += GRID) {
        const distFromCenter = Math.hypot(gx, gz);
        const northHillFactor = THREE.MathUtils.clamp((-gz - 380) / 920, 0, 1.35);
        const outerHillFactor = THREE.MathUtils.clamp((distFromCenter - 780) / 950, 0, 1.0);
        const density = Math.max(northHillFactor * 0.92, outerHillFactor * 0.62);

        if (density < 0.12) continue;

        const clusterNoise =
          0.5 +
          0.28 * Math.sin(gx * 0.0065 + gz * 0.0042) +
          0.22 * Math.cos(gx * 0.0038 - gz * 0.0074);
        const h = hash2D(gx, gz, 107);
        if (h > density * clusterNoise * 0.92) continue;

        const jx = gx + (hash2D(gx, gz, 113) - 0.5) * GRID * 0.78;
        const jz = gz + (hash2D(gx, gz, 127) - 0.5) * GRID * 0.78;

        if (!canPlaceTree(jx, jz, 13)) continue;

        const speciesRoll = hash2D(gx, gz, 139);
        if (speciesRoll < 0.78 + northHillFactor * 0.08) {
          addOlive(jx, jz, 0.92 + northHillFactor * 0.14, true);
        } else {
          addPine(jx, jz, 0.96 + northHillFactor * 0.16, true);
        }
      }
    }
  }

  flushDirtyBuffers();

  // =========================================================================
  // PHASE 2: Live OpenFreeMap Vector Tile Ingestion (Buildings, Water/Waterways,
  //          All OSM Roads, Obstacle Reconciliation/Relocation, Sidewalk Lamps
  //          & Benches, and Green-Space/Open-Gap Tree Distribution)
  // =========================================================================

  const hideTreeSlot = (
    slot: PlacedTreeSlot,
    trunks: THREE.InstancedMesh,
    crowns: THREE.InstancedMesh
  ) => {
    slot.hidden = true;
    _dummy.position.set(0, -999, 0);
    _dummy.scale.set(0, 0, 0);
    _dummy.updateMatrix();
    trunks.setMatrixAt(slot.index, _dummy.matrix);
    crowns.setMatrixAt(slot.index, _dummy.matrix);
  };

  const reconcileAllPropsAgainstObstacles = () => {
    const isTreeSlotInvalid = (slot: PlacedTreeSlot): boolean => {
      if (slot.isSidewalkEdge) {
        return !isCleanSidewalkTreeSpot(slot.x, slot.z);
      }
      return (
        isBuildingOccupied(slot.x, slot.z, 1) ||
        isRoadOccupied(slot.x, slot.z, 1) ||
        isWaterOccupied(slot.x, slot.z, 1)
      );
    };

    // 1. Prune ALL trees (olive, pine, palm, plane) touching buildings, roads, or water
    for (let i = 0; i < oliveSlots.length; i++) {
      const slot = oliveSlots[i];
      if (!slot.prunable || slot.hidden) continue;
      if (isTreeSlotInvalid(slot)) {
        hideTreeSlot(slot, oliveTrunks, oliveCrowns);
        oliveDirty = true;
      }
    }
    for (let i = 0; i < pineSlots.length; i++) {
      const slot = pineSlots[i];
      if (!slot.prunable || slot.hidden) continue;
      if (isTreeSlotInvalid(slot)) {
        hideTreeSlot(slot, pineTrunks, pineCrowns);
        pineDirty = true;
      }
    }
    for (let i = 0; i < palmSlots.length; i++) {
      const slot = palmSlots[i];
      if (!slot.prunable || slot.hidden) continue;
      if (isTreeSlotInvalid(slot)) {
        hideTreeSlot(slot, palmTrunks, palmCrowns);
        palmDirty = true;
      }
    }
    for (let i = 0; i < planeSlots.length; i++) {
      const slot = planeSlots[i];
      if (!slot.prunable || slot.hidden) continue;
      if (isTreeSlotInvalid(slot)) {
        hideTreeSlot(slot, planeTrunks, planeCrowns);
        planeDirty = true;
      }
    }

    // 2. Prune shrubs overlapping buildings, roads, or water
    for (let i = 0; i < shrubSlots.length; i++) {
      const slot = shrubSlots[i];
      if (!slot.prunable || slot.hidden) continue;
      if (
        isBuildingOccupied(slot.x, slot.z, 0) ||
        isRoadOccupied(slot.x, slot.z, 0) ||
        isWaterOccupied(slot.x, slot.z, 0)
      ) {
        hideTreeSlot(slot, shrubFoliages, shrubFlowers);
        shrubDirty = true;
      }
    }

    // 3. Street Lamps: if overlapping new road/building/water, try nudging onto clean sidewalk margin else hide
    const shiftOffsets = [1.2, 2.0, -1.0, 2.8];
    for (let i = 0; i < placedLamps.length; i++) {
      const lp = placedLamps[i];
      if (lp.hidden) continue;
      if (isCleanSidewalkFurnitureSpot(lp.x, lp.z, 0.9)) continue;

      let relocated = false;
      if (Math.hypot(lp.normalX, lp.normalZ) > 0.5) {
        for (let s = 0; s < shiftOffsets.length; s++) {
          const nx = lp.x + lp.normalX * shiftOffsets[s];
          const nz = lp.z + lp.normalZ * shiftOffsets[s];
          if (isCleanSidewalkFurnitureSpot(nx, nz, 0.95)) {
            lp.x = nx;
            lp.z = nz;
            const head = writeLampMatrices(lp.index, nx, nz, lp.facingAngle);
            lp.headX = head.headX;
            lp.headY = head.headY;
            lp.headZ = head.headZ;
            lampDirty = true;
            relocated = true;
            break;
          }
        }
      }

      if (!relocated) {
        lp.hidden = true;
        _dummy.position.set(0, -999, 0);
        _dummy.scale.set(0, 0, 0);
        _dummy.updateMatrix();
        lampPoles.setMatrixAt(lp.index, _dummy.matrix);
        lampBulbs.setMatrixAt(lp.index, _dummy.matrix);
        lampHalos.setMatrixAt(lp.index, _dummy.matrix);
        lampPools.setMatrixAt(lp.index, _dummy.matrix);
        lampDirty = true;
      }
    }

    // 4. Benches: if overlapping new road/building/water, try nudging onto clean sidewalk/plaza edge else hide
    for (let i = 0; i < benchSlots.length; i++) {
      const b = benchSlots[i];
      if (!b.prunable || b.hidden) continue;
      if (isCleanSidewalkFurnitureSpot(b.x, b.z, 1.2)) continue;

      let relocated = false;
      if (Math.hypot(b.normalX, b.normalZ) > 0.5) {
        for (let s = 0; s < shiftOffsets.length; s++) {
          const nx = b.x + b.normalX * shiftOffsets[s];
          const nz = b.z + b.normalZ * shiftOffsets[s];
          if (isCleanSidewalkFurnitureSpot(nx, nz, 1.25)) {
            b.x = nx;
            b.z = nz;
            writeBenchMatrices(b.index, nx, nz, b.rotY);
            benchDirty = true;
            relocated = true;
            break;
          }
        }
      }

      if (!relocated) {
        b.hidden = true;
        _dummy.position.set(0, -999, 0);
        _dummy.scale.set(0, 0, 0);
        _dummy.updateMatrix();
        benchWoods.setMatrixAt(b.index, _dummy.matrix);
        benchIrons.setMatrixAt(b.index, _dummy.matrix);
        benchDirty = true;
      }
    }
  };

  const sampleGreenPolygonRing = (
    lngLatRing: number[][],
    category: 'park' | 'grass' | 'wood' | 'orchard'
  ) => {
    if (lngLatRing.length < 4) return;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    const ringXZ: Array<[number, number]> = [];

    for (let i = 0; i < lngLatRing.length; i++) {
      const [lng, lat] = lngLatRing[i];
      const [wx, wz] = latLngToWorldXZ(lat, lng);
      ringXZ.push([wx, wz]);
      if (wx < minX) minX = wx;
      if (wx > maxX) maxX = wx;
      if (wz < minZ) minZ = wz;
      if (wz > maxZ) maxZ = wz;
    }

    minX = Math.max(minX, AYDIN_WORLD_BOUNDS.minX - 120);
    maxX = Math.min(maxX, AYDIN_WORLD_BOUNDS.maxX + 120);
    minZ = Math.max(minZ, AYDIN_WORLD_BOUNDS.minZ - 180);
    maxZ = Math.min(maxZ, AYDIN_WORLD_BOUNDS.maxZ + 120);
    if (maxX - minX < 10 || maxZ - minZ < 10) return;

    const midZ = (minZ + maxZ) * 0.5;
    const midX = (minX + maxX) * 0.5;
    const hillBoost =
      THREE.MathUtils.clamp((-midZ - 260) / 850, 0, 1) * 0.55 +
      THREE.MathUtils.clamp((Math.hypot(midX, midZ) - 550) / 900, 0, 1) * 0.45;

    const baseStep =
      category === 'orchard'
        ? 12
        : category === 'wood'
          ? 13
          : category === 'park'
            ? 14
            : 16;
    const step = Math.max(10, Math.round(baseStep - hillBoost * 3.5));

    const startX = Math.floor(minX / step) * step;
    const startZ = Math.floor(minZ / step) * step;
    let placedInPoly = 0;
    const maxPerPoly = 90;

    for (let gx = startX; gx <= maxX && placedInPoly < maxPerPoly; gx += step) {
      for (let gz = startZ; gz <= maxZ && placedInPoly < maxPerPoly; gz += step) {
        const jx = gx + (hash2D(gx, gz, 211) - 0.5) * step * 0.68;
        const jz = gz + (hash2D(gx, gz, 223) - 0.5) * step * 0.68;
        if (!pointInRingXZ(jx, jz, ringXZ)) continue;
        if (!canPlaceTree(jx, jz, 9)) continue;

        const r = hash2D(gx, gz, 229);
        let ok = false;
        if (category === 'orchard' || hillBoost > 0.45) {
          ok = r < 0.84 ? addOlive(jx, jz, 0.98, true) : addPine(jx, jz, 0.96, true);
        } else if (category === 'wood') {
          if (r < 0.46) ok = addOlive(jx, jz, 1.0, true);
          else if (r < 0.78) ok = addPine(jx, jz, 1.05, true);
          else ok = addPlane(jx, jz, 0.98, true);
        } else if (category === 'park') {
          if (r < 0.36) ok = addPlane(jx, jz, 0.98, true);
          else if (r < 0.68) ok = addOlive(jx, jz, 0.96, true);
          else if (r < 0.86) ok = addPalm(jx, jz, 0.94, true);
          else ok = addPine(jx, jz, 0.94, true);
        } else {
          if (r < 0.5) ok = addOlive(jx, jz, 0.94, true);
          else if (r < 0.74) ok = addPlane(jx, jz, 0.94, true);
          else if (r < 0.9) ok = addPine(jx, jz, 0.92, true);
          else ok = addPalm(jx, jz, 0.9, true);
        }

        if (ok) {
          placedInPoly++;
          if ((category === 'park' || category === 'grass') && hash2D(gx, gz, 241) < 0.58) {
            const ang = hash2D(gx, gz, 251) * Math.PI * 2;
            const fx = jx + Math.cos(ang) * 4.2;
            const fz = jz + Math.sin(ang) * 4.2;
            if (pointInRingXZ(fx, fz, ringXZ) && canPlaceShrub(fx, fz, 5, false)) {
              addShrubCluster(fx, fz, 0.92, true);
            }
          }
        }
      }
    }
  };

  // Try placing sidewalk furniture along the exact sidewalk strip margin without touching asphalt/buildings
  const tryPlaceOnSidewalkMargin = (
    px: number,
    pz: number,
    nx: number,
    nz: number,
    side: 1 | -1,
    baseOffsetM: number,
    nudges: number[],
    placeAt: (fx: number, fz: number, outNx: number, outNz: number) => boolean
  ): boolean => {
    const outNx = nx * side;
    const outNz = nz * side;
    for (let i = 0; i < nudges.length; i++) {
      const off = baseOffsetM + nudges[i];
      const fx = px + outNx * off;
      const fz = pz + outNz * off;
      if (placeAt(fx, fz, outNx, outNz)) return true;
    }
    return false;
  };

  const populateSidewalkPropsAlongRoad = (coords: number[][], roadClass: string) => {
    const isPrimary = roadClass === 'primary' || roadClass === 'trunk';
    const isSecondary = roadClass === 'secondary' || roadClass === 'tertiary';
    const isMinor = roadClass === 'minor' || roadClass === 'living_street';
    const isPedestrian = roadClass === 'pedestrian';
    if (!isPrimary && !isSecondary && !isMinor && !isPedestrian) return;

    // Exact sidewalk strip centerline (aligned with widened ROAD_PHYSICAL_WIDTHS_M in pastelMapStyle.ts)
    const lampBaseOff = isPrimary ? 14.2 : isSecondary ? 11.0 : isMinor ? 7.8 : 5.7;
    const benchBaseOff = isPrimary ? 14.5 : isSecondary ? 11.2 : 5.8;
    const lampNudges = isPrimary
      ? [0, 0.6, -0.5, 1.1]
      : isSecondary
        ? [0, 0.5, -0.4, 0.9]
        : [0, 0.4, -0.3];
    const benchNudges = isPrimary ? [0, 0.6, -0.4, 1.0] : [0, 0.45, -0.3];

    const lampStep = isPrimary ? 19 : isSecondary ? 24 : isPedestrian ? 22 : 34;
    const benchStep = isPrimary ? 52 : isSecondary ? 68 : isPedestrian ? 28 : 9999;
    const openGapTreeStep = isPrimary ? 22 : isSecondary ? 28 : isPedestrian ? 26 : 38;

    let lampAccum = 9;
    let benchAccum = 24;
    let treeAccum = 14;
    let stepIdx = 0;

    const tryPlaceBoulevardTree = (
      px: number,
      pz: number,
      nx: number,
      nz: number,
      side: 1 | -1
    ): boolean => {
      const candidateOffsets = isPrimary
        ? [lampBaseOff + 1.4, lampBaseOff + 3.2, lampBaseOff + 5.0]
        : isSecondary
          ? [lampBaseOff + 1.3, lampBaseOff + 3.0, lampBaseOff + 4.8]
          : [lampBaseOff + 1.5, lampBaseOff + 3.2];
      for (let o = 0; o < candidateOffsets.length; o++) {
        const off = candidateOffsets[o];
        const tx = px + nx * off * side;
        const tz = pz + nz * off * side;
        const isEdge = o === 0;
        const ok = isEdge ? canPlaceSidewalkTree(tx, tz, 10) : canPlaceTree(tx, tz, 10);
        if (!ok) continue;
        const r = hash2D(Math.round(tx), Math.round(tz), 307);
        if (r < 0.36) return addPlane(tx, tz, 0.92, true, isEdge);
        if (r < 0.68) return addOlive(tx, tz, 0.92, true, isEdge);
        if (isPrimary && r < 0.92) return addPalm(tx, tz, 0.94, true, isEdge);
        return addOlive(tx, tz, 0.9, true, isEdge);
      }
      return false;
    };

    for (let i = 0; i < coords.length - 1; i++) {
      const [lngA, latA] = coords[i];
      const [lngB, latB] = coords[i + 1];
      const [ax, az] = latLngToWorldXZ(latA, lngA);
      const [bx, bz] = latLngToWorldXZ(latB, lngB);
      const dx = bx - ax;
      const dz = bz - az;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 6) continue;

      const ux = dx / segLen;
      const uz = dz / segLen;
      const nx = -uz;
      const nz = ux;

      // Keep clear of street corners/intersections by skipping first/last 5m of each segment
      const safeStart = Math.min(5, segLen * 0.25);
      const safeEnd = Math.max(safeStart, segLen - 5);

      // 1. Street lamps neatly aligned along the sidewalk strip facing the asphalt road
      for (let d = Math.max(lampAccum, safeStart); d < safeEnd; d += lampStep) {
        const px = ax + ux * d;
        const pz = az + uz * d;

        // Primary & secondary boulevards get balanced lamps on both sidewalks; minor streets stagger left/right
        const primarySide: 1 | -1 = stepIdx % 2 === 0 ? 1 : -1;
        tryPlaceOnSidewalkMargin(px, pz, nx, nz, primarySide, lampBaseOff, lampNudges, (lx, lz, onx, onz) => {
          const facingRoadAngle = Math.atan2(onz, -onx);
          return addLamp(lx, lz, facingRoadAngle, onx, onz);
        });

        if (isPrimary || isSecondary) {
          const oppSide: 1 | -1 = primarySide === 1 ? -1 : 1;
          tryPlaceOnSidewalkMargin(px, pz, nx, nz, oppSide, lampBaseOff, lampNudges, (lx, lz, onx, onz) => {
            const facingRoadAngle = Math.atan2(onz, -onx);
            return addLamp(lx, lz, facingRoadAngle, onx, onz);
          });
        }
        stepIdx++;
      }
      lampAccum = (lampAccum + segLen) % lampStep;

      // 2. Sidewalk benches along major boulevards & pedestrian promenades (facing road/walkway, flush to curb payı)
      if (benchStep < 500) {
        for (let d = Math.max(benchAccum, safeStart); d < safeEnd; d += benchStep) {
          const px = ax + ux * d;
          const pz = az + uz * d;
          const side: 1 | -1 = Math.round((px + pz) * 0.08) % 2 === 0 ? 1 : -1;
          tryPlaceOnSidewalkMargin(px, pz, nx, nz, side, benchBaseOff, benchNudges, (bxp, bzp, onx, onz) => {
            // Bench +Z front faces inward toward road/promenade (-onx, -onz)
            const rotY = Math.atan2(-onx, -onz);
            return addBench(bxp, bzp, rotY, onx, onz, true);
          });
        }
        benchAccum = (benchAccum + segLen) % benchStep;
      }

      // 3. Denser sidewalk-edge & green-pocket trees strictly clear of asphalt, buildings, and water
      if (openGapTreeStep < 500) {
        for (let d = Math.max(treeAccum, safeStart); d < safeEnd; d += openGapTreeStep) {
          const px = ax + ux * d;
          const pz = az + uz * d;
          const side: 1 | -1 = Math.round((px - pz) * 0.09) % 2 === 0 ? 1 : -1;
          tryPlaceBoulevardTree(px, pz, nx, nz, side);
          if (isPrimary || isSecondary) {
            tryPlaceBoulevardTree(px, pz, nx, nz, side === 1 ? -1 : 1);
          }
          if (hash2D(Math.round(px), Math.round(pz), 313) < 0.48) {
            const fx = px - nx * (lampBaseOff + 1.8) * side;
            const fz = pz - nz * (lampBaseOff + 1.8) * side;
            if (canPlaceShrub(fx, fz, 5, false)) {
              addShrubCluster(fx, fz, 0.86, true);
            }
          }
        }
        treeAccum = (treeAccum + segLen) % openGapTreeStep;
      }
    }
  };

  const ingestFromMap = (map: MapLibreMap) => {
    if (!map.getSource('openmaptiles')) return;

    let obstaclesExpanded = false;

    // 1. Register exact OSM building polygons (+ 2.1m facade buffer) into buildingCells
    try {
      const buildingFeats = map.querySourceFeatures('openmaptiles', {
        sourceLayer: 'building',
      });
      for (let i = 0; i < buildingFeats.length; i++) {
        const geom = buildingFeats[i].geometry;
        const rings: number[][][] =
          geom.type === 'Polygon'
            ? [geom.coordinates[0]]
            : geom.type === 'MultiPolygon'
              ? (geom.coordinates as number[][][][]).map((p: number[][][]) => p[0])
              : [];
        for (const ring of rings) {
          if (!ring || ring.length < 3) continue;
          const sig = `b:${Math.round(ring[0][0] * 3000)},${Math.round(ring[0][1] * 3000)}:${ring.length}`;
          if (processedTileKeys.has(sig)) continue;
          processedTileKeys.add(sig);

          const ringXZ: Array<[number, number]> = [];
          for (let k = 0; k < ring.length; k++) {
            ringXZ.push(latLngToWorldXZ(ring[k][1], ring[k][0]));
          }
          if (stampPolygonToSet(buildingCells, ringXZ, 2.1, 65)) {
            obstaclesExpanded = true;
          }
        }
      }
    } catch {
      // Source not ready yet
    }

    // 2. Register OSM water polygons (+ 3.2m shoreline buffer) & waterway lines (Tabakhane Deresi, canals, ponds)
    try {
      const waterFeats = map.querySourceFeatures('openmaptiles', {
        sourceLayer: 'water',
      });
      for (let i = 0; i < waterFeats.length; i++) {
        const geom = waterFeats[i].geometry;
        const rings: number[][][] =
          geom.type === 'Polygon'
            ? [geom.coordinates[0]]
            : geom.type === 'MultiPolygon'
              ? (geom.coordinates as number[][][][]).map((p: number[][][]) => p[0])
              : [];
        for (const ring of rings) {
          if (!ring || ring.length < 3) continue;
          const sig = `w:${Math.round(ring[0][0] * 2500)},${Math.round(ring[0][1] * 2500)}:${ring.length}`;
          if (processedTileKeys.has(sig)) continue;
          processedTileKeys.add(sig);

          const ringXZ: Array<[number, number]> = [];
          let sumX = 0;
          let sumZ = 0;
          for (let k = 0; k < ring.length; k++) {
            const pt = latLngToWorldXZ(ring[k][1], ring[k][0]);
            ringXZ.push(pt);
            sumX += pt[0];
            sumZ += pt[1];
          }
          // Skip the masked generic "Meydan Gölet" polygon under Atatürk Kent Meydanı
          if (isPointInKentMeydaniWaterMask(sumX / ringXZ.length, sumZ / ringXZ.length)) {
            continue;
          }
          if (stampPolygonToSet(waterCells, ringXZ, 3.2, 160)) {
            obstaclesExpanded = true;
          }
        }
      }
    } catch {
      // Ignore transient query errors
    }

    try {
      const waterwayFeats = map.querySourceFeatures('openmaptiles', {
        sourceLayer: 'waterway',
      });
      for (let i = 0; i < waterwayFeats.length; i++) {
        const feat = waterwayFeats[i];
        const cls = String(feat.properties?.class ?? '');
        const halfW = cls === 'river' || cls === 'canal' ? 9.5 : 6.0;
        const geom = feat.geometry;
        const lines: number[][][] =
          geom.type === 'LineString'
            ? [geom.coordinates]
            : geom.type === 'MultiLineString'
              ? geom.coordinates
              : [];
        for (const line of lines) {
          if (line.length < 2) continue;
          const sig = `ww:${cls}:${Math.round(line[0][0] * 2000)},${Math.round(line[0][1] * 2000)}:${line.length}`;
          if (processedTileKeys.has(sig)) continue;
          processedTileKeys.add(sig);
          for (let k = 0; k < line.length - 1; k++) {
            const [ax, az] = latLngToWorldXZ(line[k][1], line[k][0]);
            const [bx, bz] = latLngToWorldXZ(line[k + 1][1], line[k + 1][0]);
            if (stampSegmentToSet(waterCells, ax, az, bx, bz, halfW)) {
              obstaclesExpanded = true;
            }
          }
        }
      }
    } catch {
      // Ignore transient query errors
    }

    // 3. Two-pass OSM transportation ingestion:
    //    Pass 3A: Stamp ALL road/path/rail carriageways FIRST so intersections are 100% protected.
    const roadsToPopulate: Array<{ line: number[][]; cls: string }> = [];
    try {
      const roadFeats = map.querySourceFeatures('openmaptiles', {
        sourceLayer: 'transportation',
      });
      for (let i = 0; i < roadFeats.length; i++) {
        const feat = roadFeats[i];
        const cls = String(feat.properties?.class ?? '');
        if (!cls) continue;
        const geom = feat.geometry;
        const lines: number[][][] =
          geom.type === 'LineString'
            ? [geom.coordinates]
            : geom.type === 'MultiLineString'
              ? geom.coordinates
              : [];
        const halfW = getRoadCarriagewayHalfWidth(cls);

        for (const line of lines) {
          if (line.length < 2) continue;
          const sig = `rs:${cls}:${Math.round(line[0][0] * 2000)},${Math.round(line[0][1] * 2000)}:${Math.round(line[line.length - 1][0] * 2000)},${Math.round(line[line.length - 1][1] * 2000)}:${line.length}`;
          if (stampedRoadGeomKeys.has(sig)) continue;
          stampedRoadGeomKeys.add(sig);

          for (let k = 0; k < line.length - 1; k++) {
            const [ax, az] = latLngToWorldXZ(line[k][1], line[k][0]);
            const [bx, bz] = latLngToWorldXZ(line[k + 1][1], line[k + 1][0]);
            if (stampSegmentToSet(roadCells, ax, az, bx, bz, halfW)) {
              obstaclesExpanded = true;
            }
          }
          roadsToPopulate.push({ line, cls });
        }
      }
    } catch {
      // Ignore transient query errors while tiles stream
    }

    // 4. Clean up or relocate any existing trees (incl. palms), shrubs, lamps & benches now touching obstacles
    if (obstaclesExpanded) {
      reconcileAllPropsAgainstObstacles();
    }

    // Pass 3B: Place sidewalk-aligned street lamps & benches along real curved OSM roads
    for (let i = 0; i < roadsToPopulate.length; i++) {
      populateSidewalkPropsAlongRoad(roadsToPopulate[i].line, roadsToPopulate[i].cls);
    }

    // 5. Sample OSM park, grass, wood, and orchard polygons for authentic Aydın greenery (strictly off roads/water/buildings)
    const greenLayers: Array<{
      sourceLayer: string;
      classify: (cls: string) => 'park' | 'grass' | 'wood' | 'orchard' | null;
    }> = [
      {
        sourceLayer: 'park',
        classify: () => 'park',
      },
      {
        sourceLayer: 'landcover',
        classify: (cls) => {
          if (cls === 'wood' || cls === 'forest') return 'wood';
          if (cls === 'grass' || cls === 'farmland') return 'grass';
          return null;
        },
      },
      {
        sourceLayer: 'landuse',
        classify: (cls) => {
          if (cls === 'orchard' || cls === 'vineyard') return 'orchard';
          if (cls === 'forest') return 'wood';
          if (cls === 'park' || cls === 'recreation_ground' || cls === 'village_green' || cls === 'cemetery') {
            return 'park';
          }
          if (cls === 'grass' || cls === 'meadow') return 'grass';
          return null;
        },
      },
    ];

    for (const cfg of greenLayers) {
      if (oliveSlots.length >= OLIVE_CAP - 10 && pineSlots.length >= PINE_CAP - 10) break;
      try {
        const feats = map.querySourceFeatures('openmaptiles', {
          sourceLayer: cfg.sourceLayer,
        });
        for (let i = 0; i < feats.length; i++) {
          const feat = feats[i];
          const cls = String(feat.properties?.class ?? '');
          const category = cfg.classify(cls);
          if (!category) continue;

          const geom = feat.geometry;
          const rings: number[][][] =
            geom.type === 'Polygon'
              ? [geom.coordinates[0]]
              : geom.type === 'MultiPolygon'
                ? (geom.coordinates as number[][][][]).map((p: number[][][]) => p[0])
                : [];
          for (const ring of rings) {
            if (!ring || ring.length < 4) continue;
            const sig = `g:${category}:${Math.round(ring[0][0] * 2500)},${Math.round(ring[0][1] * 2500)}:${ring.length}`;
            if (processedTileKeys.has(sig)) continue;
            processedTileKeys.add(sig);
            sampleGreenPolygonRing(ring, category);
          }
        }
      } catch {
        // Ignore transient tile query errors
      }
    }

    flushDirtyBuffers();
  };

  // =========================================================================
  // PHASE 3: Dynamic Golden Hour / Evening Streetlights & Seasonal Foliage Sync
  // =========================================================================

  let lightPoolUpdateAccum = 0.28;
  let lastSeasonKey = '';
  const nearestLampIdx = new Int32Array(pooledPointLights.length);
  const nearestLampDist = new Float64Array(pooledPointLights.length);

  const update = (params: UrbanPopulatorUpdateParams) => {
    const { dt, elapsed, lookX, lookZ, season, frostFactor, lampLevel, goldenWarmth, nightMix } =
      params;

    // 1. Rich Warm Evening & Golden Hour Streetlight Glow
    const glowFactor = THREE.MathUtils.clamp(
      Math.max(lampLevel, goldenWarmth * 0.68, nightMix),
      0,
      1
    );
    const targetEmissive = 0.18 + glowFactor * 4.2;
    lampBulbMat.emissiveIntensity = THREE.MathUtils.damp(
      lampBulbMat.emissiveIntensity,
      targetEmissive,
      3.5,
      dt
    );
    lampBulbMat.color.lerpColors(_cLampDay, _cLampWarm, glowFactor * 0.78);

    const targetPoolOpacity =
      glowFactor > 0.1 ? THREE.MathUtils.clamp((glowFactor - 0.08) * 0.98, 0, 0.88) : 0;
    lampPoolMat.opacity = THREE.MathUtils.damp(lampPoolMat.opacity, targetPoolOpacity, 3.2, dt);
    lampPools.visible = lampPoolMat.opacity > 0.015;

    const targetHaloOpacity =
      glowFactor > 0.12 ? THREE.MathUtils.clamp((glowFactor - 0.1) * 0.72, 0, 0.58) : 0;
    lampHaloMat.opacity = THREE.MathUtils.damp(lampHaloMat.opacity, targetHaloOpacity, 3.2, dt);
    lampHalos.visible = lampHaloMat.opacity > 0.015;

    // 2. Snap pooled real PointLights to the closest street lamps near the player/camera
    lightPoolUpdateAccum += dt;
    if (lightPoolUpdateAccum >= 0.28) {
      lightPoolUpdateAccum = 0;
      const activeIntensity =
        glowFactor > 0.14 ? (glowFactor - 0.12) * (28 + Math.sin(elapsed * 2.1) * 1.1) : 0;

      if (activeIntensity <= 0.1 || placedLamps.length === 0) {
        for (let i = 0; i < pooledPointLights.length; i++) {
          pooledPointLights[i].visible = false;
          pooledPointLights[i].intensity = 0;
        }
      } else {
        // Find top K nearest lamps with zero heap allocations
        const k = pooledPointLights.length;
        for (let i = 0; i < k; i++) {
          nearestLampIdx[i] = -1;
          nearestLampDist[i] = Infinity;
        }
        const bestIdx = nearestLampIdx;
        const bestDist = nearestLampDist;

        for (let i = 0; i < placedLamps.length; i++) {
          const lp = placedLamps[i];
          if (lp.hidden) continue;
          const dx = lp.headX - lookX;
          const dz = lp.headZ - lookZ;
          const dSq = dx * dx + dz * dz;
          if (dSq > 150 * 150) continue;

          for (let slot = 0; slot < k; slot++) {
            if (dSq < bestDist[slot]) {
              for (let shift = k - 1; shift > slot; shift--) {
                bestDist[shift] = bestDist[shift - 1];
                bestIdx[shift] = bestIdx[shift - 1];
              }
              bestDist[slot] = dSq;
              bestIdx[slot] = i;
              break;
            }
          }
        }

        for (let slot = 0; slot < k; slot++) {
          const pl = pooledPointLights[slot];
          const idx = bestIdx[slot];
          if (idx >= 0) {
            const lp = placedLamps[idx];
            pl.position.set(lp.headX, lp.headY - 0.5, lp.headZ);
            pl.intensity = activeIntensity;
            pl.visible = true;
          } else {
            pl.visible = false;
            pl.intensity = 0;
          }
        }
      }
    }

    // 3. Smooth Seasonal Canopy Tint (olives stay silvery-sage evergreen; çınar turns golden in autumn)
    const seasonKey = `${season}|${Math.round(frostFactor * 20)}`;
    if (seasonKey !== lastSeasonKey) {
      lastSeasonKey = seasonKey;
      if (season === 'spring') _cTarget.copy(_cSpringTint);
      else if (season === 'autumn') _cTarget.copy(_cAutumnTint);
      else if (season === 'winter') _cTarget.copy(_cWinterTint);
      else _cTarget.copy(_cSummerTint);
      if (frostFactor > 0.05) {
        _cTarget.lerp(_cFrost, frostFactor * 0.45);
      }
      oliveCrownMat.color.copy(_cTarget);
      pineCrownMat.color.copy(_cTarget);
      palmCrownMat.color.copy(_cTarget);
      shrubFoliageMat.color.copy(_cTarget);

      // Deciduous Çınar glows warm golden-amber in autumn
      if (season === 'autumn') {
        planeCrownMat.color.copy(_cPlaneAutumnTint);
      } else {
        planeCrownMat.color.copy(_cTarget);
      }

      // Flowers stay bright in spring/summer and soften gently in winter frost
      if (season === 'winter') {
        shrubFlowerMat.color.setHex(0xd6d2cc);
      } else if (season === 'autumn') {
        shrubFlowerMat.color.setHex(0xf2e3cf);
      } else {
        shrubFlowerMat.color.setHex(0xffffff);
      }
    }
  };

  return {
    group,
    ingestFromMap,
    update,
    isCleanSidewalkSpot: isCleanSidewalkFurnitureSpot,
    dispose: () => {
      scene.remove(group);
      disposables.forEach((d) => d.dispose());
    },
  };
}
