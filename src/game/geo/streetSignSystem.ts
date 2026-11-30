import type { Map as MapLibreMap } from 'maplibre-gl';
import * as THREE from 'three';
import { AYDIN_MAIN_BOULEVARDS, AYDIN_WORLD_BOUNDS, latLngToWorldXZ } from './aydinGeo';

export interface StreetSignObstacleChecker {
  isCleanSidewalkSpot: (x: number, z: number, footprintRadiusM: number) => boolean;
}

export interface AydinStreetSignSystem {
  group: THREE.Group;
  ingestFromMap: (map: MapLibreMap) => void;
  reconcileAgainstObstacles: () => void;
  dispose: () => void;
}

interface PlacedSignPost {
  root: THREE.Group;
  x: number;
  z: number;
  normalX: number;
  normalZ: number;
  hidden: boolean;
}

interface StreetSegmentEntry {
  name: string;
  roadClass: string;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  ux: number;
  uz: number;
  priority: number;
}

const MAX_STREET_SIGN_POSTS = 340;

function getRoadClassPriority(cls: string): number {
  switch (cls) {
    case 'primary':
    case 'trunk':
    case 'motorway':
      return 4;
    case 'secondary':
      return 3;
    case 'tertiary':
      return 2;
    case 'minor':
    case 'living_street':
    case 'pedestrian':
      return 1;
    default:
      return 0;
  }
}

function getSidewalkCornerOffset(cls: string): number {
  switch (cls) {
    case 'primary':
    case 'trunk':
    case 'motorway':
      return 14.0;
    case 'secondary':
    case 'tertiary':
      return 10.9;
    case 'minor':
    case 'living_street':
      return 7.7;
    case 'pedestrian':
      return 5.6;
    default:
      return 7.7;
  }
}

function inWorldBounds(x: number, z: number): boolean {
  return (
    x >= AYDIN_WORLD_BOUNDS.minX - 120 &&
    x <= AYDIN_WORLD_BOUNDS.maxX + 120 &&
    z >= AYDIN_WORLD_BOUNDS.minZ - 160 &&
    z <= AYDIN_WORLD_BOUNDS.maxZ + 120
  );
}

/**
 * Normalizes Turkish street/avenue names cleanly into authentic municipal uppercase
 * Turkish typography (handling İ/I/Ö/Ü/Ş/Ç/Ğ accurately).
 */
function formatTurkishStreetLabel(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  return cleaned.toLocaleUpperCase('tr-TR');
}

function createTurkishStreetSignTexture(
  labelText: string,
  isMajorBoulevard: boolean,
  anisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Authentic Turkish municipal blue enamel background gradient
    const bgGrad = ctx.createLinearGradient(0, 0, 0, canvas.height);
    if (isMajorBoulevard) {
      bgGrad.addColorStop(0, '#175bb0');
      bgGrad.addColorStop(1, '#0c3e7d');
    } else {
      bgGrad.addColorStop(0, '#1a64bd');
      bgGrad.addColorStop(1, '#104a91');
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Classic Turkish white rounded inset border frame
    const pad = 9;
    const r = 12;
    const bw = canvas.width - pad * 2;
    const bh = canvas.height - pad * 2;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(pad + r, pad);
    ctx.lineTo(pad + bw - r, pad);
    ctx.quadraticCurveTo(pad + bw, pad, pad + bw, pad + r);
    ctx.lineTo(pad + bw, pad + bh - r);
    ctx.quadraticCurveTo(pad + bw, pad + bh, pad + bw - r, pad + bh);
    ctx.lineTo(pad + r, pad + bh);
    ctx.quadraticCurveTo(pad, pad + bh, pad, pad + bh - r);
    ctx.lineTo(pad, pad + r);
    ctx.quadraticCurveTo(pad, pad, pad + r, pad);
    ctx.closePath();
    ctx.stroke();

    // Subtle top micro-header ("EFELER") matching real Aydın municipal street plaques
    ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
    ctx.font = '700 15px "Inter", "Noto Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('AYDIN · EFELER', canvas.width / 2, 27);

    // Subtle hairline separator under municipal header
    ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.fillRect(156, 39, 200, 1.8);

    // Main bold Turkish street name auto-fitted cleanly to width
    const maxTextWidth = canvas.width - 56;
    let fontSize = 42;
    ctx.font = `800 ${fontSize}px "Inter", "Noto Sans", system-ui, sans-serif`;
    while (fontSize > 22 && ctx.measureText(labelText).width > maxTextWidth) {
      fontSize -= 2;
      ctx.font = `800 ${fontSize}px "Inter", "Noto Sans", system-ui, sans-serif`;
    }

    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0, 18, 46, 0.45)';
    ctx.shadowBlur = 3;
    ctx.shadowOffsetY = 1.5;
    ctx.fillText(labelText, canvas.width / 2, 81, maxTextWidth);
    ctx.shadowColor = 'transparent';
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, Math.max(1, anisotropy));
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates authentic Turkish blue/white 3D street & avenue signposts at real Aydın Efeler
 * intersections and boulevard sidewalks using live OpenStreetMap `transportation_name` data.
 */
export function createAydinStreetSignSystem(
  scene: THREE.Scene,
  obstacleChecker: StreetSignObstacleChecker,
  maxAnisotropy: number,
  isSoftwareGl: boolean
): AydinStreetSignSystem {
  const group = new THREE.Group();
  group.name = 'aydin-turkish-street-signs';
  scene.add(group);

  const disposables: { dispose: () => void }[] = [];

  // Shared pole & hardware geometries / materials (zero redundant GPU allocations)
  const poleHeight = 3.85;
  const poleGeo = new THREE.CylinderGeometry(0.068, 0.082, poleHeight, 10);
  poleGeo.translate(0, poleHeight * 0.5, 0);
  const collarGeo = new THREE.CylinderGeometry(0.15, 0.19, 0.24, 10);
  collarGeo.translate(0, 0.12, 0);
  const capGeo = new THREE.SphereGeometry(0.09, 10, 8);
  capGeo.translate(0, poleHeight + 0.04, 0);
  const clampGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.14, 10);
  const bladeUnitGeo = new THREE.BoxGeometry(1.0, 0.54, 0.065);

  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x626b75,
    metalness: 0.68,
    roughness: 0.34,
  });
  const collarMat = new THREE.MeshStandardMaterial({
    color: 0x3b4149,
    metalness: 0.45,
    roughness: 0.52,
  });
  const bladeEdgeMat = new THREE.MeshStandardMaterial({
    color: 0x0e3d78,
    metalness: 0.32,
    roughness: 0.45,
  });

  disposables.push(poleGeo, collarGeo, capGeo, clampGeo, bladeUnitGeo, poleMat, collarMat, bladeEdgeMat);

  // Cache 1 CanvasTexture + 1 Material array per unique Turkish street name
  const plaqueMaterialsCache = new Map<string, THREE.Material[]>();
  const getPlaqueMaterials = (label: string, isMajor: boolean): THREE.Material[] => {
    const key = `${isMajor ? 'M' : 'S'}:${label}`;
    const existing = plaqueMaterialsCache.get(key);
    if (existing) return existing;

    const tex = createTurkishStreetSignTexture(label, isMajor, maxAnisotropy);
    const faceMat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.38,
      metalness: 0.08,
    });
    disposables.push(tex, faceMat);
    // BoxGeometry faces: +X, -X, +Y, -Y, +Z (front), -Z (back — upright left-to-right!)
    const mats: THREE.Material[] = [
      bladeEdgeMat,
      bladeEdgeMat,
      bladeEdgeMat,
      bladeEdgeMat,
      faceMat,
      faceMat,
    ];
    plaqueMaterialsCache.set(key, mats);
    return mats;
  };

  const placedPosts: PlacedSignPost[] = [];
  const cornerCells = new Set<string>();
  const streetCells = new Set<string>();
  const processedNameGeomKeys = new Set<string>();

  // Spatial bucket of named street endpoints/vertices for real intersection detection
  const JUNCTION_BUCKET = 9;
  const junctionBuckets = new Map<string, StreetSegmentEntry[]>();

  const cornerKey = (x: number, z: number, cellSize: number) =>
    `${Math.round(x / cellSize)},${Math.round(z / cellSize)}`;

  const computeBladeWidth = (label: string): number => {
    // Legible 2.15m..3.05m blades from Over-the-Shoulder camera
    return THREE.MathUtils.clamp(1.65 + label.length * 0.072, 2.15, 3.05);
  };

  const buildSignPostGroup = (
    x: number,
    z: number,
    blades: Array<{ label: string; yawRad: number; isMajor: boolean }>
  ): THREE.Group => {
    const root = new THREE.Group();
    root.position.set(x, 0, z);

    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.castShadow = !isSoftwareGl;
    pole.receiveShadow = true;
    const collar = new THREE.Mesh(collarGeo, collarMat);
    const cap = new THREE.Mesh(capGeo, collarMat);
    root.add(pole, collar, cap);

    // Mount 1 or 2 stacked double-sided Turkish blue/white street blades near the top of the pole
    const heights = blades.length > 1 ? [3.38, 2.74] : [3.26];
    for (let i = 0; i < Math.min(2, blades.length); i++) {
      const b = blades[i];
      const y = heights[i];
      const width = computeBladeWidth(b.label);
      const mats = getPlaqueMaterials(b.label, b.isMajor);

      const blade = new THREE.Mesh(bladeUnitGeo, mats);
      blade.scale.set(width, 1, 1);
      blade.position.set(0, y, 0);
      blade.rotation.y = b.yawRad;
      blade.castShadow = !isSoftwareGl;
      root.add(blade);

      const clamp = new THREE.Mesh(clampGeo, collarMat);
      clamp.position.set(0, y, 0);
      root.add(clamp);
    }

    return root;
  };

  const tryPlaceSignPost = (
    baseX: number,
    baseZ: number,
    normalX: number,
    normalZ: number,
    blades: Array<{ label: string; yawRad: number; isMajor: boolean }>,
    dedupCellM = 34
  ): boolean => {
    if (placedPosts.length >= MAX_STREET_SIGN_POSTS) return false;
    if (blades.length === 0) return false;

    const len = Math.hypot(normalX, normalZ);
    const nx = len > 0.01 ? normalX / len : 0;
    const nz = len > 0.01 ? normalZ / len : 0;

    // Test clean sidewalk corner offsets (nudging gently outward/inward to stay off asphalt & walls)
    const nudges = [0, 0.7, -0.5, 1.4, 2.1];
    for (let i = 0; i < nudges.length; i++) {
      const x = baseX + nx * nudges[i];
      const z = baseZ + nz * nudges[i];
      if (!inWorldBounds(x, z)) continue;
      if (cornerCells.has(cornerKey(x, z, dedupCellM))) return false;
      if (!obstacleChecker.isCleanSidewalkSpot(x, z, 0.72)) continue;

      const root = buildSignPostGroup(x, z, blades);
      group.add(root);
      placedPosts.push({ root, x, z, normalX: nx, normalZ: nz, hidden: false });
      cornerCells.add(cornerKey(x, z, dedupCellM));
      for (let b = 0; b < blades.length; b++) {
        streetCells.add(`${blades[b].label}:${cornerKey(x, z, 46)}`);
      }
      return true;
    }
    return false;
  };

  let mainBoulevardsSeeded = false;

  const seedMainBoulevardSegments = (outSegments: StreetSegmentEntry[]) => {
    if (mainBoulevardsSeeded) return;
    mainBoulevardsSeeded = true;
    for (let b = 0; b < AYDIN_MAIN_BOULEVARDS.length; b++) {
      const blv = AYDIN_MAIN_BOULEVARDS[b];
      const label = formatTurkishStreetLabel(blv.name);
      if (!label) continue;
      const cls = blv.isFlagship ? 'primary' : 'secondary';
      const priority = blv.isFlagship ? 4 : 3;
      const pts = blv.latLngs;
      for (let k = 0; k < pts.length - 1; k++) {
        const [ax, az] = latLngToWorldXZ(pts[k][0], pts[k][1]);
        const [bx, bz] = latLngToWorldXZ(pts[k + 1][0], pts[k + 1][1]);
        const dx = bx - ax;
        const dz = bz - az;
        const segLen = Math.hypot(dx, dz);
        if (segLen < 8) continue;
        const seg: StreetSegmentEntry = {
          name: label,
          roadClass: cls,
          ax,
          az,
          bx,
          bz,
          ux: dx / segLen,
          uz: dz / segLen,
          priority,
        };
        outSegments.push(seg);
        const samples = Math.min(10, Math.max(2, Math.floor(segLen / 18)));
        for (let m = 0; m <= samples; m++) {
          const t = m / samples;
          const bk = cornerKey(ax + dx * t, az + dz * t, JUNCTION_BUCKET);
          let bucket = junctionBuckets.get(bk);
          if (!bucket) {
            bucket = [];
            junctionBuckets.set(bk, bucket);
          }
          if (bucket.length < 10 && !bucket.some((e) => e.name === seg.name)) {
            bucket.push(seg);
          }
        }
      }
    }
  };

  const ingestFromMap = (map: MapLibreMap) => {
    if (placedPosts.length >= MAX_STREET_SIGN_POSTS) return;
    if (!map.getSource('openmaptiles')) return;

    const newSegments: StreetSegmentEntry[] = [];
    seedMainBoulevardSegments(newSegments);

    try {
      const nameFeats = map.querySourceFeatures('openmaptiles', {
        sourceLayer: 'transportation_name',
      });

      for (let i = 0; i < nameFeats.length; i++) {
        const feat = nameFeats[i];
        const rawName = String(feat.properties?.['name:tr'] ?? feat.properties?.name ?? '').trim();
        if (!rawName || rawName.length < 2) continue;
        const label = formatTurkishStreetLabel(rawName);
        if (!label) continue;

        const cls = String(feat.properties?.class ?? 'minor');
        const priority = getRoadClassPriority(cls);
        if (priority <= 0) continue;

        const geom = feat.geometry;
        const lines: number[][][] =
          geom.type === 'LineString'
            ? [geom.coordinates]
            : geom.type === 'MultiLineString'
              ? geom.coordinates
              : [];

        for (const line of lines) {
          if (line.length < 2) continue;
          const sig = `sn:${label}:${Math.round(line[0][0] * 2500)},${Math.round(line[0][1] * 2500)}:${line.length}`;
          if (processedNameGeomKeys.has(sig)) continue;
          processedNameGeomKeys.add(sig);

          for (let k = 0; k < line.length - 1; k++) {
            const [ax, az] = latLngToWorldXZ(line[k][1], line[k][0]);
            const [bx, bz] = latLngToWorldXZ(line[k + 1][1], line[k + 1][0]);
            if (!inWorldBounds(ax, az) && !inWorldBounds(bx, bz)) continue;
            const dx = bx - ax;
            const dz = bz - az;
            const segLen = Math.hypot(dx, dz);
            if (segLen < 5) continue;

            const seg: StreetSegmentEntry = {
              name: label,
              roadClass: cls,
              ax,
              az,
              bx,
              bz,
              ux: dx / segLen,
              uz: dz / segLen,
              priority,
            };
            newSegments.push(seg);

            // Register endpoints (and midpoints for long stretches) into intersection buckets
            const pts: Array<[number, number]> = [
              [ax, az],
              [bx, bz],
            ];
            if (segLen > 18) {
              const mids = Math.min(8, Math.floor(segLen / 14));
              for (let m = 1; m < mids; m++) {
                const t = m / mids;
                pts.push([ax + dx * t, az + dz * t]);
              }
            }
            for (let p = 0; p < pts.length; p++) {
              const bk = cornerKey(pts[p][0], pts[p][1], JUNCTION_BUCKET);
              let bucket = junctionBuckets.get(bk);
              if (!bucket) {
                bucket = [];
                junctionBuckets.set(bk, bucket);
              }
              if (bucket.length < 10 && !bucket.some((e) => e.name === seg.name)) {
                bucket.push(seg);
              }
            }
          }
        }
      }
    } catch {
      return;
    }

    if (newSegments.length === 0) return;

    // 1. Place stacked 2-blade Turkish intersection corner signs wherever 2+ differently named streets meet
    for (const [bk, entries] of junctionBuckets.entries()) {
      if (placedPosts.length >= MAX_STREET_SIGN_POSTS) break;
      if (entries.length < 2) continue;

      const [gxStr, gzStr] = bk.split(',');
      const ix = Number(gxStr) * JUNCTION_BUCKET;
      const iz = Number(gzStr) * JUNCTION_BUCKET;
      if (!inWorldBounds(ix, iz)) continue;
      if (cornerCells.has(cornerKey(ix, iz, 22))) continue;

      // Sort highest-priority streets first (e.g., Bulvar on top blade, Sokak on lower blade)
      const sorted = [...entries].sort((a, b) => b.priority - a.priority);
      const sA = sorted[0];
      const sB = sorted.find((e) => e.name !== sA.name);
      if (!sB) continue;

      const offA = getSidewalkCornerOffset(sA.roadClass);
      const offB = getSidewalkCornerOffset(sB.roadClass);

      // Compute perpendicular sidewalk normals for both roads and test all 4 corner quadrants
      const nAx = -sA.uz;
      const nAz = sA.ux;
      const nBx = -sB.uz;
      const nBz = sB.ux;

      // Blade local +X runs along street direction (ux, uz): Three.js rotation.y = atan2(-uz, ux)
      const yawA = Math.atan2(-sA.uz, sA.ux);
      const yawB = Math.atan2(-sB.uz, sB.ux);
      const blades = [
        { label: sA.name, yawRad: yawA, isMajor: sA.priority >= 3 },
        { label: sB.name, yawRad: yawB, isMajor: sB.priority >= 3 },
      ];

      const quadrants: Array<[1 | -1, 1 | -1]> = [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ];
      for (let q = 0; q < quadrants.length; q++) {
        const [qA, qB] = quadrants[q];
        const cx = ix + nAx * offA * qA + nBx * offB * qB * 0.72;
        const cz = iz + nAz * offA * qA + nBz * offB * qB * 0.72;
        const outNx = nAx * qA + nBx * qB;
        const outNz = nAz * qA + nBz * qB;
        if (tryPlaceSignPost(cx, cz, outNx, outNz, blades, 22)) {
          break;
        }
      }
    }

    // 2. Place single-blade sidewalk signs along named boulevards & streets so every corridor is clearly signed
    for (let i = 0; i < newSegments.length; i++) {
      if (placedPosts.length >= MAX_STREET_SIGN_POSTS) break;
      const seg = newSegments[i];
      const midX = (seg.ax + seg.bx) * 0.5;
      const midZ = (seg.az + seg.bz) * 0.5;
      if (!inWorldBounds(midX, midZ)) continue;
      if (streetCells.has(`${seg.name}:${cornerKey(midX, midZ, 46)}`)) continue;

      const off = getSidewalkCornerOffset(seg.roadClass);
      const nx = -seg.uz;
      const nz = seg.ux;
      const yaw = Math.atan2(-seg.uz, seg.ux);
      const blade = [{ label: seg.name, yawRad: yaw, isMajor: seg.priority >= 3 }];

      // Try right sidewalk first, then left sidewalk
      if (!tryPlaceSignPost(midX + nx * off, midZ + nz * off, nx, nz, blade, 26)) {
        tryPlaceSignPost(midX - nx * off, midZ - nz * off, -nx, -nz, blade, 26);
      }
    }
  };

  const reconcileAgainstObstacles = () => {
    const shiftOffsets = [1.1, 2.0, -0.8, 2.8];
    for (let i = 0; i < placedPosts.length; i++) {
      const p = placedPosts[i];
      if (p.hidden) continue;
      if (obstacleChecker.isCleanSidewalkSpot(p.x, p.z, 0.7)) continue;

      let moved = false;
      if (Math.hypot(p.normalX, p.normalZ) > 0.5) {
        for (let s = 0; s < shiftOffsets.length; s++) {
          const nx = p.x + p.normalX * shiftOffsets[s];
          const nz = p.z + p.normalZ * shiftOffsets[s];
          if (obstacleChecker.isCleanSidewalkSpot(nx, nz, 0.75)) {
            p.x = nx;
            p.z = nz;
            p.root.position.set(nx, 0, nz);
            moved = true;
            break;
          }
        }
      }
      if (!moved) {
        p.hidden = true;
        p.root.visible = false;
      }
    }
  };

  return {
    group,
    ingestFromMap,
    reconcileAgainstObstacles,
    dispose: () => {
      scene.remove(group);
      plaqueMaterialsCache.clear();
      disposables.forEach((d) => d.dispose());
    },
  };
}
