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
} from '../seasonalFoliage';
import {
  getBuildingPadHeight,
  getTerrainHeightAt,
  getWalkableSurfaceHeightAt,
} from '../terrain';
import { registerHousePerches } from './geometryHelpers';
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

  // In MapLibre real-map mode, AydinUrbanPopulator places all trees & shrubs strictly using
  // live OSM building, road, water, and park polygons so zero foliage overlaps roads or water.
  // Keep an empty SeasonalFoliageSystem attached so Sandbox custom tree spawning continues to work.
  const foliage = createSeasonalFoliageSystem([], [], [], []);
  group.add(foliage.group);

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
