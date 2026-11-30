import * as THREE from 'three';
import { LANDMARKS, PLAYER_HOME_DOOR_POS, PLAYER_HOME_POS } from '../../data/efelerData';
import { ColliderBox, HouseExteriorConfig } from '../../types/game';
import { buildCustomPlayerHouse, buildDioramaHouse, BuiltCustomPlayerHouse } from '../dioramaHouses';
import {
  ACTOR_GEO_SCALE,
  LANDMARK_GEO_SCALE,
  LANDMARK_REAL_COORDS,
  latLngToWorldXZ,
} from '../geo/aydinGeo';
import { CityMaterialLibrary } from '../materials';
import { PerchSystem } from '../perchSystem';
import { SandboxManager } from '../sandboxManager';
import {
  createSeasonalFoliageSystem,
  SeasonalFoliageSystem,
  ShrubPlacement,
  TreePlacement,
} from '../seasonalFoliage';
import {
  getBuildingPadHeight,
  getSurfaceHeightAt,
  getTerrainHeightAt,
  getWalkableSurfaceHeightAt,
} from '../terrain';
import { overlapsAny, registerHousePerches } from './geometryHelpers';
import { buildSummerResortModel } from './summerResortModels';

export interface NeighborhoodsAndPropsResult {
  foliage: SeasonalFoliageSystem;
  homeRingMesh: THREE.Mesh;
  yardLawnMat: THREE.MeshStandardMaterial;
  blossomMat: THREE.MeshStandardMaterial;
  updatePlayerHomeExterior: (config: HouseExteriorConfig) => void;
  updateDynamicProps: (dt: number, elapsed: number) => void;
  dispose: () => void;
}

export function buildNeighborhoodsAndProps(params: {
  group: THREE.Group;
  staticWorldGroup: THREE.Group;
  mats: CityMaterialLibrary;
  colliders: ColliderBox[];
  perches: PerchSystem;
  crumbSpots: Array<[number, number, number]>;
  initialHouseExterior: HouseExteriorConfig;
  localDisposables: { dispose: () => void }[];
  sandbox?: SandboxManager;
  maplibreGround?: boolean;
}): NeighborhoodsAndPropsResult {
  const {
    group,
    mats,
    colliders,
    perches,
    crumbSpots,
    initialHouseExterior,
    localDisposables,
    sandbox,
    maplibreGround = true,
  } = params;

  const geoScale = maplibreGround ? LANDMARK_GEO_SCALE : 1;

  const plasterMats = [
    mats.creamPlaster,
    mats.peachPlaster,
    mats.terracottaPlaster,
    mats.ochrePlaster,
    mats.sagePlaster,
    mats.skyBluePlaster,
    mats.whitePlaster,
  ];
  const yardLawnMat = new THREE.MeshStandardMaterial({
    color: 0x88a454,
    map: mats.grassMicroGrain,
    roughness: 0.91,
    metalness: 0.0,
  });
  const flowerBoxMat = new THREE.MeshStandardMaterial({ color: 0x5d8242, roughness: 0.85 });
  const blossomMat = new THREE.MeshStandardMaterial({ color: 0xd9614a, roughness: 0.76 });
  localDisposables.push(yardLawnMat, flowerBoxMat, blossomMat);
  const chimneyOrigins: [number, number, number][] = [];

  // Player's Own House ("Sıcak Yuvam") placed at real Aydın Efeler coordinates
  const [hx, hz] = PLAYER_HOME_POS;
  const homeY = getBuildingPadHeight(hx, hz, 3.7 * geoScale, 3.7 * geoScale);
  let builtHome: BuiltCustomPlayerHouse = buildCustomPlayerHouse({
    config: initialHouseExterior,
    mats,
    lawnMat: yardLawnMat,
    flowerBoxMat,
    blossomMat,
  });
  builtHome.group.position.set(hx, homeY, hz);
  builtHome.group.rotation.y = Math.PI / 2;
  builtHome.group.scale.setScalar(geoScale);
  group.add(builtHome.group);
  const homePeak = registerHousePerches(
    perches,
    'player_home',
    hx,
    homeY,
    hz,
    6.0 * geoScale,
    5.4 * geoScale,
    4.4 * geoScale,
    0,
    Math.PI / 2
  );
  const homeChimneyIndex = chimneyOrigins.length;
  chimneyOrigins.push([
    hx + builtHome.chimneyTopLocal[2] * geoScale,
    homeY + builtHome.chimneyTopLocal[1] * geoScale,
    hz - builtHome.chimneyTopLocal[0] * geoScale,
  ]);
  const homeCollider: ColliderBox = {
    minX: hx - 3.0 * geoScale,
    maxX: hx + 4.0 * geoScale,
    minZ: hz - 3.2 * geoScale,
    maxZ: hz + 3.2 * geoScale,
    maxY: homeY + (4.4 + 0.22) * geoScale + homePeak + 0.14,
    roof: {
      cx: hx,
      cz: hz,
      halfW: (6.0 / 2 + 0.3) * geoScale,
      halfD: (5.4 / 2 + 0.3) * geoScale,
      wallTopY: homeY + (4.4 + 0.22) * geoScale,
      peakH: homePeak + 0.12,
      ridgeAlongZ: true,
      rotY: Math.PI / 2,
    },
  };
  colliders.push(homeCollider);
  crumbSpots.push([hx + 3.6 * geoScale, homeY + 3.85 * geoScale, hz]);

  const homeRingMesh = new THREE.Mesh(
    new THREE.RingGeometry(1.15, 1.55, 32),
    new THREE.MeshStandardMaterial({
      color: 0x61b88a,
      emissive: 0x4ba877,
      emissiveIntensity: 0.85,
      side: THREE.DoubleSide,
      roughness: 0.4,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    })
  );
  homeRingMesh.rotation.x = -Math.PI / 2;
  homeRingMesh.position.set(
    PLAYER_HOME_DOOR_POS[0],
    getWalkableSurfaceHeightAt(PLAYER_HOME_DOOR_POS[0], PLAYER_HOME_DOOR_POS[1]) + 0.14,
    PLAYER_HOME_DOOR_POS[1]
  );
  homeRingMesh.scale.setScalar(geoScale * 0.9);
  group.add(homeRingMesh);

  sandbox?.registerBuilding({
    id: 'player_home',
    label: 'Sıcak Yuvam (Evim)',
    category: 'player_home',
    group: builtHome.group,
    x: hx,
    z: hz,
    rotY: Math.PI / 2,
    colliders: [homeCollider],
    ringMesh: homeRingMesh,
    footprintW: 6.8 * geoScale,
    footprintD: 6.4 * geoScale,
  });

  sandbox?.setCustomHouseFactory((spec, sx, sz, sRotY) => {
    if (spec.kind && spec.kind !== 'house') {
      const resort = buildSummerResortModel(spec, mats, sx, sz, sRotY, localDisposables);
      resort.group.scale.setScalar(geoScale);
      return resort;
    }
    const gy = getBuildingPadHeight(sx, sz, (spec.w + 1.35) * 0.5, (spec.d + 2.05) * 0.5);
    const wallMat = plasterMats[spec.variant % plasterMats.length];
    const built = buildDioramaHouse({
      w: spec.w,
      d: spec.d,
      h: spec.h,
      variant: spec.variant,
      mats,
      wallMat,
      lawnMat: yardLawnMat,
      flowerBoxMat,
      blossomMat,
    });
    built.group.position.set(sx, gy, sz);
    built.group.rotation.y = sRotY;
    built.group.scale.setScalar(geoScale);

    const peakH = Math.max(1.3, Math.min(spec.w, spec.d) * 0.34) * geoScale;
    const cosR = Math.cos(sRotY);
    const sinR = Math.sin(sRotY);
    const hw = (spec.w / 2 + 0.3) * geoScale;
    const hd = (spec.d / 2 + 0.5) * geoScale;
    const effHW = Math.abs(hw * cosR) + Math.abs(hd * sinR);
    const effHD = Math.abs(hw * sinR) + Math.abs(hd * cosR);

    const collider: ColliderBox = {
      minX: sx - effHW,
      maxX: sx + effHW,
      minZ: sz - effHD,
      maxZ: sz + effHD,
      maxY: gy + (spec.h + 0.22) * geoScale + peakH + 0.14,
      roof: {
        cx: sx,
        cz: sz,
        halfW: (spec.w / 2 + 0.28) * geoScale,
        halfD: (spec.d / 2 + 0.28) * geoScale,
        wallTopY: gy + (spec.h + 0.22) * geoScale,
        peakH: peakH + 0.12,
        ridgeAlongZ: spec.variant % 2 === 0,
        rotY: sRotY,
      },
    };
    return {
      group: built.group,
      colliders: [collider],
      footprintW: (spec.w + 0.6) * geoScale,
      footprintD: (spec.d + 1.0) * geoScale,
    };
  });

  // Cozy Chimney Smoke Puffs (Player Home)
  const smokeGeo = new THREE.IcosahedronGeometry(0.28 * geoScale, 1);
  const smokeMat = new THREE.MeshBasicMaterial({
    color: 0xf7efe2,
    transparent: true,
    opacity: 0.36,
  });
  localDisposables.push(smokeMat);
  const smokeCount = Math.max(1, chimneyOrigins.length * 2);
  const smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, smokeCount);
  smokeMesh.frustumCulled = false;
  group.add(smokeMesh);
  const smokeDummy = new THREE.Object3D();

  // Seasonal Aegean Foliage clustered around real Aydın Efeler parks, avenues & landmarks
  const canPlaceFoliage = (x: number, z: number, clearance = 3.2): boolean => {
    if (Math.hypot(x - PLAYER_HOME_DOOR_POS[0], z - PLAYER_HOME_DOOR_POS[1]) < 9) {
      return false;
    }
    for (const lm of LANDMARKS) {
      if (lm.doorPosition) {
        if (Math.hypot(x - lm.doorPosition[0], z - lm.doorPosition[1]) < 9) return false;
      }
    }
    if (overlapsAny(x, z, clearance * 2, clearance * 2, colliders, 2.2)) return false;
    return true;
  };

  const rawPalms: [number, number][] = [];
  const rawBroadleaf: [number, number][] = [];
  const rawPines: [number, number][] = [];
  const rawShrubs: [number, number][] = [];

  // In MapLibre real-map mode, AydinUrbanPopulator places all trees & shrubs strictly using
  // live OSM building, road, water, and park polygons so zero foliage overlaps roads or water.
  if (!maplibreGround) {
    // Palms along Atatürk Kent Meydanı, Adnan Menderes Blv., Sevgi Yolu, Tekstil Park & Forum Aydın
    const palmAnchors: Array<{ id: string; radius: number; count: number }> = [
      { id: 'kentmeydani', radius: 42, count: 10 },
      { id: 'saribelediye', radius: 32, count: 6 },
      { id: 'sevgiyolu', radius: 28, count: 6 },
      { id: 'tekstilpark', radius: 46, count: 8 },
      { id: 'forumaydin', radius: 44, count: 8 },
      { id: 'trengari', radius: 38, count: 6 },
    ];
    palmAnchors.forEach(({ id, radius, count }) => {
      const ll = LANDMARK_REAL_COORDS[id];
      if (!ll) return;
      const [cx, cz] = latLngToWorldXZ(ll[0], ll[1]);
      for (let i = 0; i < count; i++) {
        const ang = (i * Math.PI * 2) / count + 0.35;
        rawPalms.push([cx + Math.cos(ang) * radius, cz + Math.sin(ang) * radius]);
      }
    });

    // Broadleaf / Olive trees around parks, Ottoman mosques, historic bazaars & Player Home
    const broadleafAnchors: Array<{ pos: [number, number]; radius: number; count: number }> = [
      { pos: PLAYER_HOME_POS, radius: 18, count: 5 },
      { pos: latLngToWorldXZ(...LANDMARK_REAL_COORDS.nevzatbicerpark), radius: 46, count: 14 },
      { pos: latLngToWorldXZ(...LANDMARK_REAL_COORDS.tekstilpark), radius: 58, count: 14 },
      { pos: latLngToWorldXZ(...LANDMARK_REAL_COORDS.beycamii), radius: 28, count: 6 },
      { pos: latLngToWorldXZ(...LANDMARK_REAL_COORDS.ramazanpasa), radius: 28, count: 6 },
      { pos: latLngToWorldXZ(...LANDMARK_REAL_COORDS.cihanoglu), radius: 30, count: 6 },
      { pos: latLngToWorldXZ(...LANDMARK_REAL_COORDS.nasuhpasa), radius: 30, count: 6 },
      { pos: latLngToWorldXZ(...LANDMARK_REAL_COORDS.ortamahalle), radius: 34, count: 8 },
      { pos: latLngToWorldXZ(...LANDMARK_REAL_COORDS.yagcilarici), radius: 32, count: 6 },
      { pos: latLngToWorldXZ(...LANDMARK_REAL_COORDS.kipaavm), radius: 42, count: 6 },
    ];
    broadleafAnchors.forEach(({ pos: [cx, cz], radius, count }) => {
      for (let i = 0; i < count; i++) {
        const ang = (i * Math.PI * 2) / count + (i % 2) * 0.25;
        const r = radius + (i % 3) * 7;
        rawBroadleaf.push([cx + Math.cos(ang) * r, cz + Math.sin(ang) * r]);
      }
    });

    // Aegean Stone Pines around Tralleis hillside, ADÜ Aytepe campus & Magnesia ancient road
    const pineAnchors: Array<{ id: string; radius: number; count: number }> = [
      { id: 'tralleis', radius: 48, count: 14 },
      { id: 'universite', radius: 56, count: 14 },
      { id: 'magnesia', radius: 52, count: 12 },
      { id: 'nevzatbicerpark', radius: 60, count: 8 },
    ];
    pineAnchors.forEach(({ id, radius, count }) => {
      const ll = LANDMARK_REAL_COORDS[id];
      if (!ll) return;
      const [cx, cz] = latLngToWorldXZ(ll[0], ll[1]);
      for (let i = 0; i < count; i++) {
        const ang = (i * Math.PI * 2) / count + 0.18;
        const r = radius + (i % 3) * 10;
        rawPines.push([cx + Math.cos(ang) * r, cz + Math.sin(ang) * r]);
      }
    });

    // Cozy shrubs flanking Kent Meydanı, Nevzat Biçer Parkı & Tekstil Park
    ['kentmeydani', 'nevzatbicerpark', 'tekstilpark', 'sevgiyolu'].forEach((id) => {
      const ll = LANDMARK_REAL_COORDS[id];
      if (!ll) return;
      const [cx, cz] = latLngToWorldXZ(ll[0], ll[1]);
      for (let i = 0; i < 6; i++) {
        const ang = (i * Math.PI * 2) / 6 + 0.5;
        rawShrubs.push([cx + Math.cos(ang) * 34, cz + Math.sin(ang) * 34]);
      }
    });
  }

  const treeScaleBase = maplibreGround ? ACTOR_GEO_SCALE : 1;

  const palmSpots: TreePlacement[] = rawPalms
    .filter(([x, z]) => canPlaceFoliage(x, z, 2.2))
    .map(([x, z], i) => ({
      x,
      z,
      rotY: (i * 1.1) % (Math.PI * 2),
      scale: (0.92 + ((i * 19) % 24) * 0.01) * treeScaleBase,
      heightScale: 1,
      variant: i,
    }));

  const broadleafSpots: TreePlacement[] = rawBroadleaf
    .filter(([x, z]) => canPlaceFoliage(x, z, 2.8))
    .map(([x, z], i) => ({
      x,
      z,
      rotY: (i * 0.9) % (Math.PI * 2),
      scale: (0.88 + ((i * 23) % 30) * 0.01) * treeScaleBase,
      heightScale: 0.96 + (i % 3) * 0.08,
      variant: i,
    }));

  const pineSpots: TreePlacement[] = rawPines
    .filter(([x, z]) => canPlaceFoliage(x, z, 2.6))
    .map(([x, z], i) => ({
      x,
      z,
      rotY: (i * 1.37) % (Math.PI * 2),
      scale: (0.94 + (i % 4) * 0.11) * treeScaleBase,
      heightScale: 0.98 + (i % 3) * 0.1,
      variant: i,
    }));

  const shrubSpots: ShrubPlacement[] = rawShrubs
    .filter(([x, z]) => canPlaceFoliage(x, z, 1.5))
    .map(([x, z], i) => ({
      x,
      z,
      rotY: i * 0.8,
      scale: (0.85 + (i % 4) * 0.14) * treeScaleBase,
      variant: i,
    }));

  const foliage = createSeasonalFoliageSystem(
    broadleafSpots,
    pineSpots,
    palmSpots,
    shrubSpots
  );
  group.add(foliage.group);

  broadleafSpots.forEach((t, idx) => {
    const ty = getSurfaceHeightAt(t.x, t.z) + 3.9 * t.heightScale * t.scale;
    perches.addStaticSegment(
      `tree_${idx}`,
      new THREE.Vector3(t.x - 1.5, ty, t.z),
      new THREE.Vector3(t.x + 1.5, ty, t.z),
      0.3,
      'foliage'
    );
  });

  // Sparrow collectible bread crumbs near real Aydın landmarks
  LANDMARKS.forEach((lm) => {
    const [lx, , lz] = lm.position;
    crumbSpots.push([lx, getTerrainHeightAt(lx, lz) + 6.5 * geoScale, lz]);
  });

  // Peaceful Gliding White Doves over Kent Meydanı, Tralleis & ADÜ Aytepe
  const birdCount = 9;
  const birdGeo = new THREE.BoxGeometry(0.56 * ACTOR_GEO_SCALE, 0.08 * ACTOR_GEO_SCALE, 0.22 * ACTOR_GEO_SCALE);
  const birdMat = new THREE.MeshBasicMaterial({ color: 0xfbf6ea });
  localDisposables.push(birdMat);
  const birdInst = new THREE.InstancedMesh(birdGeo, birdMat, birdCount);
  birdInst.frustumCulled = false;
  group.add(birdInst);

  const [kmX, kmZ] = latLngToWorldXZ(...LANDMARK_REAL_COORDS.kentmeydani);
  const [trX, trZ] = latLngToWorldXZ(...LANDMARK_REAL_COORDS.tralleis);
  const [unX, unZ] = latLngToWorldXZ(...LANDMARK_REAL_COORDS.universite);
  const birdCenters: [number, number, number][] = [
    [kmX, 28, kmZ],
    [trX, 32, trZ],
    [unX, 32, unZ],
  ];
  const birdDummy = new THREE.Object3D();

  let fxAccum = 0.032;

  return {
    foliage,
    homeRingMesh,
    yardLawnMat,
    blossomMat,
    updatePlayerHomeExterior: (nextConfig: HouseExteriorConfig) => {
      const liveTransform = sandbox?.getBuildingTransform('player_home');
      const curX = liveTransform ? liveTransform.x : hx;
      const curZ = liveTransform ? liveTransform.z : hz;
      const curRotY = liveTransform ? liveTransform.rotY : Math.PI / 2;
      const curY = getBuildingPadHeight(curX, curZ, 3.7 * geoScale, 3.7 * geoScale);

      group.remove(builtHome.group);
      builtHome.dispose();
      builtHome = buildCustomPlayerHouse({
        config: nextConfig,
        mats,
        lawnMat: yardLawnMat,
        flowerBoxMat,
        blossomMat,
      });
      builtHome.group.position.set(curX, curY, curZ);
      builtHome.group.rotation.y = curRotY;
      builtHome.group.scale.setScalar(geoScale);
      group.add(builtHome.group);
      sandbox?.rebindBuildingGroup('player_home', builtHome.group);

      const cosR = Math.cos(curRotY);
      const sinR = Math.sin(curRotY);
      const [cx, cy, cz] = builtHome.chimneyTopLocal;
      chimneyOrigins[homeChimneyIndex] = [
        curX + (cx * cosR + cz * sinR) * geoScale,
        curY + cy * geoScale,
        curZ + (-cx * sinR + cz * cosR) * geoScale,
      ];
    },
    updateDynamicProps: (dt, elapsed) => {
      fxAccum += dt;
      if (fxAccum >= 0.032) {
        fxAccum = 0;
        for (let i = 0; i < smokeCount; i++) {
          const origin = chimneyOrigins[Math.floor(i / 2)] ?? chimneyOrigins[0];
          if (!origin) continue;
          const phase = (elapsed * 0.45 + i * 0.37) % 1;
          smokeDummy.position.set(
            origin[0] + Math.sin(elapsed * 1.2 + i) * 0.4 + phase * 1.6,
            origin[1] + phase * 5.2,
            origin[2] + phase * 0.7
          );
          const s = (0.55 + phase * 1.15) * (1 - phase * 0.45);
          smokeDummy.scale.setScalar(Math.max(0.05, s));
          smokeDummy.updateMatrix();
          smokeMesh.setMatrixAt(i, smokeDummy.matrix);
        }
        smokeMesh.instanceMatrix.needsUpdate = true;

        for (let i = 0; i < birdCount; i++) {
          const c = birdCenters[i % birdCenters.length];
          const ang = elapsed * 0.35 + i * 1.7;
          const rad = 18 + (i % 3) * 8;
          birdDummy.position.set(
            c[0] + Math.cos(ang) * rad,
            c[1] + Math.sin(elapsed * 2.2 + i) * 1.1,
            c[2] + Math.sin(ang) * rad
          );
          birdDummy.rotation.set(0, -ang, Math.sin(elapsed * 7 + i) * 0.28);
          birdDummy.scale.setScalar(1);
          birdDummy.updateMatrix();
          birdInst.setMatrixAt(i, birdDummy.matrix);
        }
        birdInst.instanceMatrix.needsUpdate = true;
      }
    },
    dispose: () => {
      builtHome.dispose();
      foliage.dispose();
    },
  };
}
