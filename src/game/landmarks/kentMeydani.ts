import * as THREE from 'three';
import { ColliderBox, LandmarkDef } from '../../types/game';
import { CityMaterialLibrary } from '../materials';
import {
  addBoxCollider,
  BuiltLandmark,
  createStoreSignTexture,
  createTurkishFlagTexture,
  makeDiscoveryRing,
} from './shared';

function createKentMeydaniPoolTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 384;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 512, 384);
  grad.addColorStop(0, '#0ebde4');
  grad.addColorStop(0.5, '#19d2f2');
  grad.addColorStop(1, '#0eb6de');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 384);

  // Subtle ceramic tile grid
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= 512; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 384);
    ctx.stroke();
  }
  for (let y = 0; y <= 384; y += 24) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  // Geometric circular star & compass motifs matching Aydın Kent Meydanı pool floor
  const drawMosaicCircle = (cx: number, cy: number, r: number) => {
    ctx.strokeStyle = 'rgba(9, 78, 108, 0.48)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.62, 0, Math.PI * 2);
    ctx.stroke();

    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r * 0.16, cy + Math.sin(a) * r * 0.16);
      ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      ctx.stroke();
    }
  };

  drawMosaicCircle(155, 192, 86);
  drawMosaicCircle(345, 180, 104);
  ctx.strokeStyle = 'rgba(10, 88, 120, 0.36)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(32, 310);
  ctx.lineTo(480, 68);
  ctx.moveTo(58, 72);
  ctx.lineTo(445, 320);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 6. Atatürk Kent Meydanı & Efeler Anıtı (Based on Real Aydın Atatürk Kent Meydanı Photo)
 * - Huge Turquoise Geometric Pool + Green Circular Island Decks + Towering Turkish Flag
 * - Atatürk & Efeler Monument directly across from the Pool
 * - Municipal Cafés (Belediye Kafeleri) with cream umbrellas right beside the Pool
 * - Large Open Paved Square featuring Burger King, Popeyes & Usta Döner
 */
export function buildKentMeydani(def: LandmarkDef, mats: CityMaterialLibrary): BuiltLandmark {
  const group = new THREE.Group();
  const [lx, , lz] = def.position;
  group.position.set(lx, 0, lz);

  // 1. Compact, Self-Contained Travertine Plaza Floor centered cleanly on (37.8453, 27.8454)
  // Local x in [-8.7..+8.7] (±17.4m world), z in [-12.6..+8.6] (-25.2m..+17.2m world) — zero road/building overlap!
  const plazaW = 17.4;
  const plazaD = 21.2;
  const plazaCZ = -2.0;

  const plazaSkirt = new THREE.Mesh(new THREE.BoxGeometry(plazaW + 0.2, 2.2, plazaD + 0.4), mats.travertine);
  plazaSkirt.position.set(0, -1.08, plazaCZ);
  plazaSkirt.receiveShadow = true;
  group.add(plazaSkirt);

  const plazaSlab = new THREE.Mesh(new THREE.BoxGeometry(plazaW, 0.24, plazaD), mats.plaza);
  plazaSlab.position.set(0, 0.12, plazaCZ);
  plazaSlab.receiveShadow = true;
  group.add(plazaSlab);

  // Travertine Outer Border Curbs & North/South Approach Thresholds
  const westCurb = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.27, plazaD + 0.1), mats.travertine);
  westCurb.position.set(-plazaW / 2 + 0.2, 0.135, plazaCZ);
  const eastCurb = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.27, plazaD + 0.1), mats.travertine);
  eastCurb.position.set(plazaW / 2 - 0.2, 0.135, plazaCZ);
  const northCurb = new THREE.Mesh(new THREE.BoxGeometry(plazaW + 0.1, 0.27, 0.55), mats.travertine);
  northCurb.position.set(0, 0.135, plazaCZ - plazaD / 2);
  const southCurb = new THREE.Mesh(new THREE.BoxGeometry(plazaW + 0.1, 0.27, 0.55), mats.travertine);
  southCurb.position.set(0, 0.135, plazaCZ + plazaD / 2);
  const northGateStep = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.22, 0.8), mats.travertine);
  northGateStep.position.set(0, 0.11, plazaCZ - plazaD / 2 - 0.35);
  const southGateStep = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.22, 0.8), mats.travertine);
  southGateStep.position.set(0, 0.11, plazaCZ + plazaD / 2 + 0.35);
  group.add(westCurb, eastCurb, northCurb, southCurb, northGateStep, southGateStep);

  // Subtle Travertine Paving Bands across the Ceremonial Esplanade
  [-8.6, -2.0, 6.8].forEach((gz) => {
    const band = new THREE.Mesh(new THREE.BoxGeometry(plazaW - 1.8, 0.02, 0.26), mats.travertine);
    band.position.set(0, 0.25, gz);
    band.receiveShadow = true;
    group.add(band);
  });

  // 2. Turquoise Geometric Reflecting Pool ("Meydan Havuzu") — directly IN FRONT OF the Atatürk Monument
  const poolCX = 0.0;
  const poolCZ = 2.6;
  const poolW = 10.2;
  const poolD = 5.4;

  // Travertine Pool Coping Walls (North, South, West, East)
  const rimH = 0.26;
  const rimY = 0.35;
  const northRim = new THREE.Mesh(new THREE.BoxGeometry(poolW + 0.45, rimH, 0.42), mats.travertine);
  northRim.position.set(poolCX, rimY, poolCZ - poolD / 2);
  northRim.castShadow = true;
  const southRim = new THREE.Mesh(new THREE.BoxGeometry(poolW + 0.45, rimH, 0.42), mats.travertine);
  southRim.position.set(poolCX, rimY, poolCZ + poolD / 2);
  southRim.castShadow = true;
  const westRim = new THREE.Mesh(new THREE.BoxGeometry(0.42, rimH, poolD + 0.45), mats.travertine);
  westRim.position.set(poolCX - poolW / 2, rimY, poolCZ);
  westRim.castShadow = true;
  const eastRim = new THREE.Mesh(new THREE.BoxGeometry(0.42, rimH, poolD + 0.45), mats.travertine);
  eastRim.position.set(poolCX + poolW / 2, rimY, poolCZ);
  eastRim.castShadow = true;
  group.add(northRim, southRim, westRim, eastRim);

  // Turquoise Geometric Mosaic Pool Floor + Translucent Water Surface
  const mosaicMat = new THREE.MeshStandardMaterial({
    map: createKentMeydaniPoolTexture(),
    roughness: 0.32,
    metalness: 0.05,
  });
  const poolFloor = new THREE.Mesh(new THREE.PlaneGeometry(poolW - 0.28, poolD - 0.28), mosaicMat);
  poolFloor.rotation.x = -Math.PI / 2;
  poolFloor.position.set(poolCX, 0.36, poolCZ);
  poolFloor.receiveShadow = true;
  group.add(poolFloor);

  const waterSurfaceMat = new THREE.MeshStandardMaterial({
    color: 0x1fd8f7,
    transparent: true,
    opacity: 0.38,
    roughness: 0.08,
    metalness: 0.16,
  });
  const waterSurface = new THREE.Mesh(
    new THREE.PlaneGeometry(poolW - 0.3, poolD - 0.3),
    waterSurfaceMat
  );
  waterSurface.rotation.x = -Math.PI / 2;
  waterSurface.position.set(poolCX, 0.44, poolCZ);
  group.add(waterSurface);

  // Fountain Spray Jets inside the Turquoise Pool
  const jetMat = new THREE.MeshStandardMaterial({
    color: 0xe6fbff,
    transparent: true,
    opacity: 0.78,
    roughness: 0.1,
  });
  [-2.6, 0.0, 2.6].forEach((jx) => {
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.2, 0.18, 10), mats.travertine);
    nozzle.position.set(jx, 0.45, poolCZ);
    const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.2, 0.82, 8), jetMat);
    jet.position.set(jx, 0.9, poolCZ);
    group.add(nozzle, jet);
  });

  // Two Compact Circular Green-Roofed Viewing Pergolas Flanking the Pool inside the Plaza
  const islandGreenMat = new THREE.MeshStandardMaterial({ color: 0x5c8f3e, roughness: 0.88 });
  const buildPoolIsland = (ix: number, iz: number, rad: number) => {
    const isl = new THREE.Group();
    isl.position.set(ix, 0.24, iz);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad + 0.12, 0.34, 18), mats.travertine);
    base.position.y = 0.17;
    base.castShadow = true;
    base.receiveShadow = true;
    isl.add(base);

    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.85, 6), mats.darkTimber);
      post.position.set(Math.cos(a) * (rad * 0.66), 1.2, Math.sin(a) * (rad * 0.66));
      post.castShadow = true;
      isl.add(post);
    }

    const fascia = new THREE.Mesh(
      new THREE.CylinderGeometry(rad + 0.1, rad + 0.1, 0.22, 20),
      mats.darkTimber
    );
    fascia.position.y = 2.15;
    fascia.castShadow = true;
    const roofTop = new THREE.Mesh(
      new THREE.CylinderGeometry(rad + 0.02, rad + 0.08, 0.13, 20),
      islandGreenMat
    );
    roofTop.position.y = 2.3;
    roofTop.receiveShadow = true;
    isl.add(fascia, roofTop);

    const bench = new THREE.Mesh(new THREE.BoxGeometry(rad * 0.95, 0.3, 0.48), mats.darkTimber);
    bench.position.set(0, 0.48, 0);
    isl.add(bench);

    group.add(isl);
  };
  buildPoolIsland(-6.6, 2.6, 1.28);
  buildPoolIsland(6.6, 2.6, 1.28);

  // 3. Equestrian Atatürk & Efeler Monument — Ceremonial Focal Point directly behind the Pool
  const monGroup = new THREE.Group();
  monGroup.position.set(0.0, 0.24, -4.6);
  monGroup.rotation.y = 0; // Facing South (+Z) directly across the reflecting pool!

  // 3a. Outer Square Lawn Plot + Low Perimeter Stone-Post Railings
  const monLawnMat = new THREE.MeshStandardMaterial({
    color: 0x7f9f52,
    map: mats.grassMicroGrain,
    roughness: 0.92,
  });
  const monLawn = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.08, 6.6), monLawnMat);
  monLawn.position.y = 0.04;
  monLawn.receiveShadow = true;
  monGroup.add(monLawn);

  const railPipeMat = new THREE.MeshStandardMaterial({ color: 0x5c6369, roughness: 0.5, metalness: 0.55 });
  const postOffsets = [-3.2, -1.6, 0, 1.6, 3.2];
  [
    { axis: 'x', fixed: -3.2 },
    { axis: 'x', fixed: 3.2 },
    { axis: 'z', fixed: -3.2 },
    { axis: 'z', fixed: 3.2 },
  ].forEach(({ axis, fixed }) => {
    const rail = new THREE.Mesh(
      axis === 'x' ? new THREE.BoxGeometry(0.05, 0.05, 6.4) : new THREE.BoxGeometry(6.4, 0.05, 0.05),
      railPipeMat
    );
    rail.position.set(axis === 'x' ? fixed : 0, 0.36, axis === 'z' ? fixed : 0);
    monGroup.add(rail);
    postOffsets.forEach((p) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.42, 0.12), mats.travertine);
      post.position.set(axis === 'x' ? fixed : p, 0.21, axis === 'z' ? fixed : p);
      post.castShadow = true;
      monGroup.add(post);
    });
  });

  // 3b. Cruciform Stepped Travertine Base + 4 Corner Bushes + Ceremonial Stairs
  const crossArmA = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.22, 3.6), mats.travertine);
  crossArmA.position.y = 0.13;
  crossArmA.receiveShadow = true;
  const crossArmB = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.22, 5.6), mats.travertine);
  crossArmB.position.y = 0.136;
  crossArmB.receiveShadow = true;

  const midArmA = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.22, 2.8), mats.creamPlaster);
  midArmA.position.y = 0.35;
  midArmA.receiveShadow = true;
  const midArmB = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.22, 4.6), mats.creamPlaster);
  midArmB.position.y = 0.356;
  midArmB.receiveShadow = true;

  const upperDeck = new THREE.Mesh(new THREE.BoxGeometry(3.65, 0.22, 3.65), mats.travertine);
  upperDeck.position.y = 0.57;
  upperDeck.receiveShadow = true;
  monGroup.add(crossArmA, crossArmB, midArmA, midArmB, upperDeck);

  // 4 Corner Rounded Bushes on the Grass Square
  const bushMat = new THREE.MeshStandardMaterial({ color: 0x5c8b42, roughness: 0.88 });
  [
    [-2.25, -2.25],
    [2.25, -2.25],
    [-2.25, 2.25],
    [2.25, 2.25],
  ].forEach(([bx, bz]) => {
    const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.36, 1), bushMat);
    bush.position.set(bx, 0.34, bz);
    bush.scale.set(1.05, 0.92, 1.05);
    bush.castShadow = true;
    monGroup.add(bush);
  });

  // Small Corner Turkish Flagpole on the Front Terrace Landing (matching the illustration)
  const monFlagGroup = new THREE.Group();
  monFlagGroup.position.set(1.65, 0.24, 2.35);
  const monMast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, 2.25, 8), railPipeMat);
  monMast.position.y = 1.12;
  const monFlag = new THREE.Mesh(
    new THREE.PlaneGeometry(0.82, 0.54, 4, 2),
    new THREE.MeshStandardMaterial({
      map: createTurkishFlagTexture(),
      side: THREE.DoubleSide,
      roughness: 0.65,
    })
  );
  monFlag.position.set(0.42, 1.94, 0.02);
  monFlag.rotation.y = 0.15;
  monFlagGroup.add(monMast, monFlag);
  monGroup.add(monFlagGroup);

  // 3c. Tall Tapered Cream Ashlar Stone Pedestal
  const tierHeights = [0.58, 0.56, 0.56, 0.52];
  const tierWidths = [2.22, 2.04, 1.88, 1.72];
  const tierDepths = [2.42, 2.24, 2.08, 1.92];
  let curY = 0.68;
  tierHeights.forEach((h, idx) => {
    const mat = idx % 2 === 0 ? mats.creamPlaster : mats.travertine;
    const block = new THREE.Mesh(new THREE.BoxGeometry(tierWidths[idx], h, tierDepths[idx]), mat);
    block.position.y = curY + h / 2;
    block.castShadow = true;
    block.receiveShadow = true;
    monGroup.add(block);
    curY += h;
  });

  const pedCap = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.18, 2.15), mats.travertine);
  pedCap.position.y = curY + 0.09;
  pedCap.castShadow = true;
  monGroup.add(pedCap);

  const bronzeMat = new THREE.MeshStandardMaterial({
    color: 0x6b533b,
    roughness: 0.55,
    metalness: 0.3,
    flatShading: false,
  });
  const darkBronzeMat = new THREE.MeshStandardMaterial({
    color: 0x4c3a29,
    roughness: 0.58,
    metalness: 0.3,
    flatShading: false,
  });

  const addStatueMesh = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  const statuePlinth = addStatueMesh(
    monGroup,
    new THREE.BoxGeometry(1.36, 0.18, 2.12),
    darkBronzeMat
  );
  statuePlinth.position.y = curY + 0.27;

  // Shared high-segment sculpted geometries for flanking bronze figures
  const figLegGeo = new THREE.CapsuleGeometry(0.056, 0.42, 8, 16);
  const figTorsoGeo = new THREE.CapsuleGeometry(0.145, 0.28, 10, 20);
  const figArmGeo = new THREE.CapsuleGeometry(0.044, 0.32, 8, 16);
  const figJointGeo = new THREE.SphereGeometry(0.062, 14, 12);
  const figHeadGeo = new THREE.SphereGeometry(0.112, 20, 16);
  const figNeckGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.064, 0.0),
      new THREE.Vector2(0.052, 0.05),
      new THREE.Vector2(0.056, 0.095),
    ],
    18
  );
  figNeckGeo.computeVertexNormals();
  const figSkirtGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.24, 0.0),
      new THREE.Vector2(0.21, 0.18),
      new THREE.Vector2(0.165, 0.42),
      new THREE.Vector2(0.135, 0.62),
    ],
    24
  );
  figSkirtGeo.computeVertexNormals();
  const figHelmetGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.138, 0.0),
      new THREE.Vector2(0.125, 0.025),
      new THREE.Vector2(0.115, 0.075),
      new THREE.Vector2(0.072, 0.115),
      new THREE.Vector2(0.0, 0.128),
    ],
    22
  );
  figHelmetGeo.computeVertexNormals();
  const figCapGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.112, 0.0),
      new THREE.Vector2(0.116, 0.04),
      new THREE.Vector2(0.134, 0.072),
      new THREE.Vector2(0.112, 0.09),
      new THREE.Vector2(0.0, 0.094),
    ],
    22
  );
  figCapGeo.computeVertexNormals();

  // 3d. Flanking Bronze Soldiers & Citizens Around Pedestal Base
  const buildStandingFigure = (
    fx: number,
    fz: number,
    rotY: number,
    variant: 'soldier' | 'salute' | 'citizen'
  ) => {
    const fig = new THREE.Group();
    fig.position.set(fx, 0.68, fz);
    fig.rotation.y = rotY;

    if (variant === 'citizen') {
      const skirt = addStatueMesh(fig, figSkirtGeo, bronzeMat);
      skirt.position.y = 0.02;
    } else {
      [-0.068, 0.068].forEach((lx) => {
        const leg = addStatueMesh(fig, figLegGeo, bronzeMat);
        leg.position.set(lx, 0.28, 0);
        const hip = addStatueMesh(fig, figJointGeo, bronzeMat);
        hip.position.set(lx, 0.54, 0);
      });
    }

    const torso = addStatueMesh(fig, figTorsoGeo, bronzeMat);
    torso.scale.set(1.06, 1.0, 0.82);
    torso.position.y = 0.82;

    // Softened spherical shoulder joints
    [-0.145, 0.145].forEach((sx) => {
      const sh = addStatueMesh(fig, figJointGeo, bronzeMat);
      sh.position.set(sx, 0.99, 0);
    });

    const neck = addStatueMesh(fig, figNeckGeo, bronzeMat);
    neck.position.y = 1.02;

    const fHead = addStatueMesh(fig, figHeadGeo, bronzeMat);
    fHead.scale.set(0.95, 1.06, 0.98);
    fHead.position.y = 1.19;

    if (variant === 'soldier') {
      const helmet = addStatueMesh(fig, figHelmetGeo, darkBronzeMat);
      helmet.position.y = 1.21;

      const leftArm = addStatueMesh(fig, figArmGeo, bronzeMat);
      leftArm.position.set(-0.17, 0.8, 0.03);
      leftArm.rotation.z = 0.14;
      const rightArm = addStatueMesh(fig, figArmGeo, bronzeMat);
      rightArm.position.set(0.16, 0.86, 0.08);
      rightArm.rotation.set(-0.42, 0, -0.2);

      const rifleCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.08, 0.52, -0.02),
        new THREE.Vector3(0.15, 0.92, -0.03),
        new THREE.Vector3(0.24, 1.42, -0.05),
      ]);
      addStatueMesh(fig, new THREE.TubeGeometry(rifleCurve, 14, 0.024, 12, false), darkBronzeMat);
    } else if (variant === 'salute') {
      const cap = addStatueMesh(fig, figCapGeo, darkBronzeMat);
      cap.position.y = 1.24;

      const raisedArm = addStatueMesh(fig, figArmGeo, bronzeMat);
      raisedArm.position.set(-0.2, 1.12, 0.07);
      raisedArm.rotation.set(-0.25, 0, 0.52);

      const otherArm = addStatueMesh(fig, figArmGeo, bronzeMat);
      otherArm.position.set(0.17, 0.78, 0.02);
      otherArm.rotation.z = -0.14;
    } else {
      const scarfCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.12, 1.02, 0.06),
        new THREE.Vector3(-0.13, 1.24, 0.0),
        new THREE.Vector3(0.0, 1.32, -0.04),
        new THREE.Vector3(0.13, 1.24, 0.0),
        new THREE.Vector3(0.11, 0.98, 0.08),
      ]);
      addStatueMesh(fig, new THREE.TubeGeometry(scarfCurve, 20, 0.042, 12, false), darkBronzeMat);

      [-0.17, 0.17].forEach((ax) => {
        const arm = addStatueMesh(fig, figArmGeo, bronzeMat);
        arm.position.set(ax, 0.8, 0.04);
        arm.rotation.z = ax < 0 ? 0.16 : -0.16;
      });
    }
    monGroup.add(fig);
  };

  // Front & Back Soldier Plinths + Side Citizen/Officer Plinths
  [
    { px: 0, pz: 1.48 },
    { px: 0, pz: -1.48 },
    { px: 1.38, pz: 0 },
    { px: -1.38, pz: 0 },
  ].forEach(({ px, pz }) => {
    const ledge = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.36, 0.74), mats.travertine);
    ledge.position.set(px, 0.68, pz);
    ledge.castShadow = true;
    ledge.receiveShadow = true;
    monGroup.add(ledge);
  });

  buildStandingFigure(0, 1.48, 0, 'soldier');
  buildStandingFigure(0, -1.48, Math.PI, 'soldier');
  buildStandingFigure(1.32, -0.15, Math.PI / 2, 'salute');
  buildStandingFigure(1.42, 0.2, Math.PI / 2, 'citizen');
  buildStandingFigure(-1.38, 0, -Math.PI / 2, 'soldier');

  // 3e. Heroic Bronze Equestrian Atatürk Statue atop the Pedestal (y = ~3.17 up to ~6.15)
  const eqBaseY = curY + 0.36;
  const eqGroup = new THREE.Group();
  eqGroup.position.set(0, eqBaseY, 0);

  // Sculpted Horse Body (smooth capsule barrel + muscular chest & rump blends)
  const horseBarrel = addStatueMesh(
    eqGroup,
    new THREE.CapsuleGeometry(0.355, 0.92, 12, 24),
    bronzeMat
  );
  horseBarrel.rotation.x = Math.PI / 2;
  horseBarrel.scale.set(0.96, 1.0, 1.06);
  horseBarrel.position.set(0, 1.06, 0);

  const horseChest = addStatueMesh(eqGroup, new THREE.SphereGeometry(0.39, 22, 18), bronzeMat);
  horseChest.scale.set(0.95, 1.06, 1.02);
  horseChest.position.set(0, 1.09, 0.6);

  const horseRump = addStatueMesh(eqGroup, new THREE.SphereGeometry(0.38, 22, 18), bronzeMat);
  horseRump.scale.set(0.96, 1.04, 1.05);
  horseRump.position.set(0, 1.07, -0.58);

  // Sculpted Horse Arched Neck, Organic Capsule Head, Lathe Ears, Flowing Tube Mane & Tail
  const neckProfile = [
    new THREE.Vector2(0.28, 0.0),
    new THREE.Vector2(0.25, 0.22),
    new THREE.Vector2(0.21, 0.52),
    new THREE.Vector2(0.165, 0.78),
  ];
  const horseNeckGeo = new THREE.LatheGeometry(neckProfile, 22);
  horseNeckGeo.computeVertexNormals();
  const horseNeck = addStatueMesh(eqGroup, horseNeckGeo, bronzeMat);
  horseNeck.position.set(0, 1.12, 0.65);
  horseNeck.rotation.x = 0.56;

  const horseHead = addStatueMesh(
    eqGroup,
    new THREE.CapsuleGeometry(0.115, 0.34, 10, 20),
    bronzeMat
  );
  horseHead.position.set(0, 1.72, 1.16);
  horseHead.rotation.x = Math.PI / 2 + 0.52;
  horseHead.scale.set(1.0, 1.0, 1.08);

  const horsePoll = addStatueMesh(eqGroup, new THREE.SphereGeometry(0.145, 18, 14), bronzeMat);
  horsePoll.position.set(0, 1.81, 1.02);

  const horseEarGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.042, 0.0),
      new THREE.Vector2(0.032, 0.06),
      new THREE.Vector2(0.012, 0.125),
      new THREE.Vector2(0.0, 0.14),
    ],
    16
  );
  horseEarGeo.computeVertexNormals();
  [-0.075, 0.075].forEach((ex) => {
    const ear = addStatueMesh(eqGroup, horseEarGeo, bronzeMat);
    ear.position.set(ex, 1.88, 1.02);
    ear.rotation.z = ex < 0 ? 0.15 : -0.15;
  });

  // Sculpted flowing mane crest & S-curved horse tail via TubeGeometry
  const maneCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 1.38, 0.56),
    new THREE.Vector3(0, 1.62, 0.74),
    new THREE.Vector3(0, 1.84, 0.94),
  ]);
  addStatueMesh(eqGroup, new THREE.TubeGeometry(maneCurve, 16, 0.055, 12, false), darkBronzeMat);

  const horseTailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 1.24, -0.84),
    new THREE.Vector3(0, 1.06, -1.04),
    new THREE.Vector3(0, 0.72, -1.16),
    new THREE.Vector3(0, 0.38, -1.14),
  ]);
  addStatueMesh(
    eqGroup,
    new THREE.TubeGeometry(horseTailCurve, 22, 0.078, 14, false),
    darkBronzeMat
  );

  // 3 Grounded Horse Legs + 1 Raised Front-Right Foreleg with softened joints & Lathe hooves
  const horseUpperLegGeo = new THREE.CapsuleGeometry(0.078, 0.38, 8, 16);
  const horseLowerLegGeo = new THREE.CapsuleGeometry(0.062, 0.38, 8, 16);
  const horseJointGeo = new THREE.SphereGeometry(0.082, 14, 12);
  const hoofGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.088, 0.0),
      new THREE.Vector2(0.082, 0.04),
      new THREE.Vector2(0.068, 0.1),
    ],
    18
  );
  hoofGeo.computeVertexNormals();

  [
    { lx: -0.22, lz: -0.62, rx: 0.1 }, // Rear-left
    { lx: 0.22, lz: -0.62, rx: -0.08 }, // Rear-right
    { lx: -0.22, lz: 0.62, rx: -0.05 }, // Front-left grounded
  ].forEach(({ lx: legX, lz: legZ, rx }) => {
    const hipJ = addStatueMesh(eqGroup, horseJointGeo, bronzeMat);
    hipJ.position.set(legX, 0.94, legZ);

    const upper = addStatueMesh(eqGroup, horseUpperLegGeo, bronzeMat);
    upper.position.set(legX, 0.72, legZ + rx * 0.16);
    upper.rotation.x = rx;

    const kneeJ = addStatueMesh(eqGroup, horseJointGeo, bronzeMat);
    kneeJ.scale.setScalar(0.86);
    kneeJ.position.set(legX, 0.5, legZ + rx * 0.3);

    const lower = addStatueMesh(eqGroup, horseLowerLegGeo, bronzeMat);
    lower.position.set(legX, 0.28, legZ + rx * 0.4);
    lower.rotation.x = rx * 0.6;

    const hoof = addStatueMesh(eqGroup, hoofGeo, darkBronzeMat);
    hoof.position.set(legX, 0.0, legZ + rx * 0.46);
  });

  // Raised Front-Right Foreleg (bent gracefully forward & up)
  const raisedShoulder = addStatueMesh(eqGroup, horseJointGeo, bronzeMat);
  raisedShoulder.position.set(0.22, 0.98, 0.64);
  const raisedUpper = addStatueMesh(
    eqGroup,
    new THREE.CapsuleGeometry(0.076, 0.34, 8, 16),
    bronzeMat
  );
  raisedUpper.position.set(0.22, 0.92, 0.8);
  raisedUpper.rotation.x = -0.95;
  const raisedKnee = addStatueMesh(eqGroup, horseJointGeo, bronzeMat);
  raisedKnee.scale.setScalar(0.85);
  raisedKnee.position.set(0.22, 0.96, 0.98);
  const raisedLower = addStatueMesh(
    eqGroup,
    new THREE.CapsuleGeometry(0.06, 0.32, 8, 16),
    bronzeMat
  );
  raisedLower.position.set(0.22, 0.78, 1.07);
  raisedLower.rotation.x = 0.55;
  const raisedHoof = addStatueMesh(eqGroup, hoofGeo, darkBronzeMat);
  raisedHoof.position.set(0.22, 0.58, 1.15);
  raisedHoof.rotation.x = 0.65;

  // Sculpted Saddle & Mounted Atatürk in Peaked Military Cap & Officer Uniform
  const saddle = addStatueMesh(
    eqGroup,
    new THREE.CapsuleGeometry(0.24, 0.32, 10, 20),
    darkBronzeMat
  );
  saddle.rotation.x = Math.PI / 2;
  saddle.scale.set(1.24, 1.0, 0.58);
  saddle.position.set(0, 1.44, 0.05);

  const riderTorso = addStatueMesh(
    eqGroup,
    new THREE.CapsuleGeometry(0.215, 0.42, 12, 22),
    bronzeMat
  );
  riderTorso.scale.set(1.08, 1.0, 0.82);
  riderTorso.position.set(0, 1.84, 0.04);

  // Softened officer shoulder yoke + deltoid spheres
  const riderShoulders = addStatueMesh(
    eqGroup,
    new THREE.CapsuleGeometry(0.135, 0.34, 10, 20),
    bronzeMat
  );
  riderShoulders.rotation.z = Math.PI / 2;
  riderShoulders.position.set(0, 2.08, 0.04);

  const riderNeck = addStatueMesh(
    eqGroup,
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.095, 0.0),
        new THREE.Vector2(0.078, 0.065),
        new THREE.Vector2(0.082, 0.13),
      ],
      20
    ),
    bronzeMat
  );
  riderNeck.geometry.computeVertexNormals();
  riderNeck.position.set(0, 2.16, 0.05);

  const riderHead = addStatueMesh(eqGroup, new THREE.SphereGeometry(0.148, 22, 18), bronzeMat);
  riderHead.scale.set(0.95, 1.06, 1.0);
  riderHead.position.set(0, 2.36, 0.06);

  // LatheGeometry Peaked Military Officer Cap + curved TubeGeometry visor rim
  const officerCapGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.142, 0.0),
      new THREE.Vector2(0.146, 0.045),
      new THREE.Vector2(0.178, 0.095),
      new THREE.Vector2(0.148, 0.122),
      new THREE.Vector2(0.0, 0.128),
    ],
    24
  );
  officerCapGeo.computeVertexNormals();
  const officerCap = addStatueMesh(eqGroup, officerCapGeo, darkBronzeMat);
  officerCap.position.set(0, 2.43, 0.06);

  const visorCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.12, 2.44, 0.14),
    new THREE.Vector3(-0.06, 2.425, 0.23),
    new THREE.Vector3(0.0, 2.42, 0.25),
    new THREE.Vector3(0.06, 2.425, 0.23),
    new THREE.Vector3(0.12, 2.44, 0.14),
  ]);
  addStatueMesh(eqGroup, new THREE.TubeGeometry(visorCurve, 14, 0.02, 10, false), darkBronzeMat);

  // Curved Officer Cavalry Saber
  const swordCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.28, 1.62, 0.12),
    new THREE.Vector3(0.3, 1.38, -0.06),
    new THREE.Vector3(0.29, 1.12, -0.26),
  ]);
  addStatueMesh(eqGroup, new THREE.TubeGeometry(swordCurve, 14, 0.018, 10, false), darkBronzeMat);

  // Rider Boots, Arms holding Reins, & Curved Bronze Reins
  const riderBootGeo = new THREE.CapsuleGeometry(0.072, 0.44, 8, 16);
  const riderArmGeo = new THREE.CapsuleGeometry(0.056, 0.4, 8, 16);
  [-0.29, 0.29].forEach((sx) => {
    const boot = addStatueMesh(eqGroup, riderBootGeo, darkBronzeMat);
    boot.position.set(sx, 1.24, 0.14);
    boot.rotation.z = sx > 0 ? -0.18 : 0.18;

    const shoulderJ = addStatueMesh(eqGroup, horseJointGeo, bronzeMat);
    shoulderJ.scale.setScalar(0.95);
    shoulderJ.position.set(sx * 0.92, 2.06, 0.06);

    const arm = addStatueMesh(eqGroup, riderArmGeo, bronzeMat);
    arm.position.set(sx * 0.84, 1.86, 0.26);
    arm.rotation.x = -0.82;

    const reinCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.72, 1.72, 0.44),
      new THREE.Vector3(sx * 0.32, 1.64, 0.78),
      new THREE.Vector3(sx * 0.12, 1.65, 1.18),
    ]);
    addStatueMesh(eqGroup, new THREE.TubeGeometry(reinCurve, 14, 0.014, 8, false), darkBronzeMat);
  });

  monGroup.add(eqGroup);
  group.add(monGroup);

  // 4. Towering Silver Flagpole & Turkish Flag (flanking the Atatürk Monument inside the square)
  const flagGroup = new THREE.Group();
  flagGroup.position.set(5.4, 0.24, -5.6);
  const flagBase = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 0.38, 12), mats.travertine);
  flagBase.position.y = 0.19;
  const poleMat = new THREE.MeshStandardMaterial({ color: 0xd0d6de, metalness: 0.72, roughness: 0.28 });
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.15, 9.2, 10), poleMat);
  mast.position.y = 4.78;
  mast.castShadow = true;
  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), mats.brass);
  finial.position.y = 9.45;
  const flagMat = new THREE.MeshStandardMaterial({
    map: createTurkishFlagTexture(),
    side: THREE.DoubleSide,
    roughness: 0.65,
  });
  const flagCloth = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 2.05, 8, 2), flagMat);
  const fPos = flagCloth.geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < fPos.count; i++) {
    const px = fPos.getX(i);
    const wave = Math.sin((px + 1.55) * 2.1) * 0.16;
    fPos.setZ(i, wave);
  }
  flagCloth.geometry.computeVertexNormals();
  flagCloth.position.set(-1.58, 8.2, 0.12);
  flagCloth.rotation.y = 0.22;
  flagCloth.castShadow = true;
  flagGroup.add(flagBase, mast, finial, flagCloth);
  group.add(flagGroup);

  // 5. Compact Municipal Cafés neatly tucked along the northern backdrop of the square
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x3b4d59,
    emissive: new THREE.Color(0xf6cf88),
    emissiveIntensity: 0.42,
    roughness: 0.2,
    metalness: 0.3,
  });
  const umbrellaCreamMat = new THREE.MeshStandardMaterial({ color: 0xf4ebd9, roughness: 0.78 });

  const buildBelediyeCafe = (cx: number, cz: number, signLabel: string) => {
    const cafe = new THREE.Group();
    cafe.position.set(cx, 0.24, cz);

    const deck = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.16, 2.8), mats.darkTimber);
    deck.position.y = 0.08;
    deck.receiveShadow = true;
    cafe.add(deck);

    const body = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.35, 2.1), mats.creamPlaster);
    body.position.set(0, 1.32, -0.15);
    body.castShadow = true;
    body.receiveShadow = true;
    cafe.add(body);

    const counterGlass = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.55, 0.12), glassMat);
    counterGlass.position.set(0, 1.2, 0.92);
    cafe.add(counterGlass);

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(5.3, 0.2, 3.1), mats.darkTimber);
    canopy.position.set(0, 2.6, 0.25);
    canopy.castShadow = true;
    cafe.add(canopy);

    [-2.2, 2.2].forEach((px) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.13, 2.45, 0.13), mats.wroughtIron);
      post.position.set(px, 1.3, 1.6);
      post.castShadow = true;
      cafe.add(post);
    });

    const signMat = new THREE.MeshStandardMaterial({
      map: createStoreSignTexture(signLabel, 'AYDIN BÜYÜKŞEHİR', '#2f5238', '#faf2e2', '#e5b044'),
      roughness: 0.45,
    });
    const sign = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.56, 0.14), signMat);
    sign.position.set(0, 2.82, 1.82);
    cafe.add(sign);

    [-1.4, 1.4].forEach((tx) => {
      const table = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.06, 10), mats.whitePlaster);
      table.position.set(tx, 0.72, 1.85);
      const tLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.075, 0.66, 6), mats.wroughtIron);
      tLeg.position.set(tx, 0.38, 1.85);
      const uPole = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 2.05, 6), mats.wroughtIron);
      uPole.position.set(tx, 1.08, 1.85);
      const umbrella = new THREE.Mesh(new THREE.ConeGeometry(0.86, 0.38, 8), umbrellaCreamMat);
      umbrella.position.set(tx, 2.12, 1.85);
      umbrella.castShadow = true;
      cafe.add(table, tLeg, uPole, umbrella);
    });

    group.add(cafe);
  };
  buildBelediyeCafe(-4.5, -10.4, 'BELEDİYE KAFE');
  buildBelediyeCafe(4.5, -10.4, 'HALK KAFE');

  // 6. Ornamental Corner Trees strictly inside the Plaza Borders
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x568843, roughness: 0.85 });
  const barkMat = new THREE.MeshStandardMaterial({ color: 0x6f5742, roughness: 0.9 });
  [
    [-6.9, -4.6],
    [7.2, -3.2],
  ].forEach(([tx, tz]) => {
    const tGroup = new THREE.Group();
    tGroup.position.set(tx, 0.24, tz);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.23, 1.85, 8), barkMat);
    trunk.position.y = 0.92;
    trunk.castShadow = true;
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.32, 1), leafMat);
    crown.scale.set(1.08, 0.82, 1.08);
    crown.position.y = 2.45;
    crown.castShadow = true;
    tGroup.add(trunk, crown);
    group.add(tGroup);
  });

  const ringMesh = makeDiscoveryRing(lx, lz + 8.6);
  const colliders: ColliderBox[] = [];
  // Pool rim collider (in front of monument)
  addBoxCollider(colliders, lx + poolCX, lz + poolCZ, poolW + 0.4, poolD + 0.4, 0.55);
  // Monument statue plinth, stepped terrace & low perimeter fence collider
  addBoxCollider(colliders, lx + 0.0, lz - 4.6, 6.7, 6.7, 6.4);
  // Flagpole base collider
  addBoxCollider(colliders, lx + 5.4, lz - 5.6, 1.3, 1.3, 9.6);
  // Municipal Cafés colliders
  addBoxCollider(colliders, lx - 4.5, lz - 10.4, 5.3, 3.0, 3.1);
  addBoxCollider(colliders, lx + 4.5, lz - 10.4, 5.3, 3.0, 3.1);

  return { def, group, ringMesh, colliders };
}
