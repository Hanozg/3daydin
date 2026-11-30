import * as THREE from 'three';
import { DEFAULT_HOUSE_EXTERIOR, LANDMARKS } from '../data/efelerData';
import { ColliderBox, HouseExteriorConfig } from '../types/game';
import { BuildingNpcSystem, createBuildingNpcSystem } from './cityNpcs';
import {
  ACTOR_GEO_SCALE,
  INTERACTION_REAL_COORDS,
  LANDMARK_GEO_SCALE,
  latLngToWorldXZ,
} from './geo/aydinGeo';
import {
  createBeyCamiiLokmaStand,
  createLibraryAndVendor,
  createParkGuitarYouthGroup,
  createStreetMusiciansZeybek,
  LibraryVendorRig,
  LokmaStandRig,
  ParkGuitarYouthRig,
  StreetMusiciansRig,
} from './interactions3d';
import { buildAllLandmarks, BuiltLandmark } from './landmarks';
import {
  AmbientTrafficSystem,
  buildAncientCitiesSignposts,
  createAmbientTrafficSystem,
  createLivingFigTree,
  createPedestrianSystem,
  createSteamTrainSystem,
  createTrafficLightSystem,
  LivingFigTree,
  PedestrianSystem,
  SteamTrainSystem,
  TrafficLightSystem,
} from './livingWorld';
import { CityMaterialLibrary } from './materials';
import { mergeStaticGroupMeshes } from './meshMerge';
import { PerchSystem } from './perchSystem';
import { buildMainRoadSignposts } from './roadSignposts';
import { createSandboxManager, SandboxManager } from './sandboxManager';
import { SeasonalAtmosphereState, SeasonalFoliageSystem } from './seasonalFoliage';
import { buildNeighborhoodsAndProps } from './world/neighborhoodsAndProps';
import { buildRoadNetwork } from './world/roadNetwork';
import { buildTerrainAndStream } from './world/terrainAndStream';

export interface BuiltCity {
  group: THREE.Group;
  landmarks: BuiltLandmark[];
  colliders: ColliderBox[];
  sandbox: SandboxManager;
  figTree: LivingFigTree;
  pedestrians: PedestrianSystem;
  trafficLights: TrafficLightSystem;
  steamTrain: SteamTrainSystem;
  ambientTraffic: AmbientTrafficSystem;
  musicians: StreetMusiciansRig;
  libraryVendor: LibraryVendorRig;
  lokmaStand: LokmaStandRig;
  parkGuitarBand: ParkGuitarYouthRig;
  buildingNpcs: BuildingNpcSystem;
  foliage: SeasonalFoliageSystem;
  homeRingMesh: THREE.Mesh;
  interactiveClickables: THREE.Object3D[];
  perches: PerchSystem;
  crumbSpots: Array<[number, number, number]>;
  updatePlayerHomeExterior: (config: HouseExteriorConfig) => void;
  update: (dt: number, elapsed: number, focusX?: number, focusZ?: number) => void;
  updateAtmosphere: (dt: number, elapsed: number, state: SeasonalAtmosphereState) => void;
  dispose: () => void;
}

export interface BuildCityOptions {
  /**
   * When true (default), renders the Three.js scene as a transparent 3D overlay
   * over the MapLibre GL JS lo-fi pastel Aydın vector map, replacing opaque
   * procedural ground & roads with an invisible depth-mask + soft shadow-catcher plane.
   */
  maplibreGround?: boolean;
}

export function buildEfelerCity(
  mats: CityMaterialLibrary,
  initialHouseExterior: HouseExteriorConfig = DEFAULT_HOUSE_EXTERIOR,
  options: BuildCityOptions = {}
): BuiltCity {
  const maplibreGround = options.maplibreGround ?? true;

  const group = new THREE.Group();
  const staticWorldGroup = new THREE.Group();
  group.add(staticWorldGroup);
  const colliders: ColliderBox[] = [];
  const perches = new PerchSystem();
  const crumbSpots: Array<[number, number, number]> = [];
  const localDisposables: { dispose: () => void }[] = [];

  let terrainMat: THREE.MeshStandardMaterial;
  let blockTurfMat: THREE.MeshStandardMaterial;
  let hillMat: THREE.MeshStandardMaterial;
  let updateStreamProps: (dt: number, elapsed: number, focusX: number, focusZ: number) => void;
  let roadNetworkDispose: () => void = () => {};

  const sandbox = createSandboxManager(group, colliders);

  if (maplibreGround) {
    // Invisible depth-mask ground plane prevents subterranean landmark foundation skirts
    // from poking through the flat MapLibre vector map while keeping the map 100% visible.
    const depthMaskGeo = new THREE.PlaneGeometry(9000, 9000);
    depthMaskGeo.rotateX(-Math.PI / 2);
    const depthMaskMat = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
    });
    const depthMaskPlane = new THREE.Mesh(depthMaskGeo, depthMaskMat);
    depthMaskPlane.position.y = -0.05;
    depthMaskPlane.renderOrder = -1000;
    group.add(depthMaskPlane);

    // Transparent shadow-catcher plane projects soft 3D building & vehicle shadows directly
    // onto the lo-fi pastel OpenFreeMap roads, plazas, and land.
    const shadowCatcherGeo = new THREE.PlaneGeometry(9000, 9000);
    shadowCatcherGeo.rotateX(-Math.PI / 2);
    const shadowCatcherMat = new THREE.ShadowMaterial({
      color: 0x3b2a1c,
      opacity: 0.22,
    });
    const shadowCatcherPlane = new THREE.Mesh(shadowCatcherGeo, shadowCatcherMat);
    shadowCatcherPlane.position.y = 0.03;
    shadowCatcherPlane.receiveShadow = true;
    shadowCatcherPlane.renderOrder = -900;
    group.add(shadowCatcherPlane);

    localDisposables.push(depthMaskGeo, depthMaskMat, shadowCatcherGeo, shadowCatcherMat);

    // Lightweight material stubs for seasonal atmosphere hooks
    terrainMat = new THREE.MeshStandardMaterial();
    blockTurfMat = new THREE.MeshStandardMaterial();
    hillMat = new THREE.MeshStandardMaterial();
    localDisposables.push(terrainMat, blockTurfMat, hillMat);
    updateStreamProps = () => {};
  } else {
    // Legacy procedural ground fallback
    const terrain = buildTerrainAndStream({
      group,
      staticWorldGroup,
      mats,
      colliders,
      perches,
      localDisposables,
    });
    terrainMat = terrain.terrainMat;
    blockTurfMat = terrain.blockTurfMat;
    hillMat = terrain.hillMat;
    updateStreamProps = terrain.updateStreamProps;

    const roadNetwork = buildRoadNetwork({
      group,
      mats,
      localDisposables,
    });
    sandbox.bindRoadNetwork(roadNetwork);
    roadNetworkDispose = () => roadNetwork.dispose();
  }

  // 6. Authentic Historical & Modern Efeler Landmarks placed at real Aydın lat/lng coordinates
  const landmarks = buildAllLandmarks(LANDMARKS, mats, maplibreGround ? LANDMARK_GEO_SCALE : 1);
  landmarks.forEach((lm) => {
    group.add(lm.group);
    group.add(lm.ringMesh);
    colliders.push(...lm.colliders);
    sandbox.registerBuilding({
      id: `landmark:${lm.def.id}`,
      label: lm.def.name,
      category: 'landmark',
      group: lm.group,
      x: lm.def.position[0],
      z: lm.def.position[2],
      rotY: lm.group.rotation.y,
      colliders: lm.colliders,
      ringMesh: lm.ringMesh,
    });
  });

  // 7. Living World Additions: Fig Tree, Pedestrians, Traffic Lights, Steam Train, Ambient Traffic & Signposts
  const figTree = createLivingFigTree(mats);
  group.add(figTree.group);
  const [figX, figZ] = latLngToWorldXZ(
    INTERACTION_REAL_COORDS.figTree[0],
    INTERACTION_REAL_COORDS.figTree[1]
  );
  const figHalf = 2.7 * ACTOR_GEO_SCALE;
  const figTreeCollider: ColliderBox = {
    minX: figX - figHalf,
    maxX: figX + figHalf,
    minZ: figZ - figHalf,
    maxZ: figZ + figHalf,
  };
  colliders.push(figTreeCollider);
  sandbox.registerBuilding({
    id: 'landmark:fig_tree',
    label: 'Atatürk Meydanı İncir Ağacı',
    category: 'landmark',
    group: figTree.group,
    x: figX,
    z: figZ,
    rotY: 0,
    colliders: [figTreeCollider],
    footprintW: figHalf * 2,
    footprintD: figHalf * 2,
  });

  const pedestrians = createPedestrianSystem();
  group.add(pedestrians.group);

  const trafficLights = createTrafficLightSystem(mats);
  group.add(trafficLights.group);

  const steamTrain = createSteamTrainSystem(mats);
  group.add(steamTrain.group);

  const ambientTraffic = createAmbientTrafficSystem(mats);
  group.add(ambientTraffic.group);

  const signposts = buildAncientCitiesSignposts(mats, colliders);
  group.add(signposts);

  if (!maplibreGround) {
    const mainRoadSignposts = buildMainRoadSignposts(mats, colliders, perches);
    group.add(mainRoadSignposts.group);
    localDisposables.push(mainRoadSignposts);
  }

  const musicians = createStreetMusiciansZeybek(mats);
  group.add(musicians.group);

  const libraryVendor = createLibraryAndVendor(mats, colliders);
  group.add(libraryVendor.group);

  const lokmaStand = createBeyCamiiLokmaStand(mats, colliders);
  group.add(lokmaStand.group);

  const parkGuitarBand = createParkGuitarYouthGroup(mats, colliders);
  group.add(parkGuitarBand.group);

  const buildingNpcs = createBuildingNpcSystem(mats, colliders);
  group.add(buildingNpcs.group);

  // 8–10. Player Villa, Seasonal Aegean Foliage & Sky Doves
  const neighborhoods = buildNeighborhoodsAndProps({
    group,
    staticWorldGroup,
    mats,
    colliders,
    perches,
    crumbSpots,
    initialHouseExterior,
    localDisposables,
    sandbox,
    maplibreGround,
  });

  // Bind editable foliage & restore any user-arranged sandbox buildings/trees
  sandbox.bindFoliage(neighborhoods.foliage);
  if (!maplibreGround) {
    sandbox.hydrateFromStorage();
  }

  mergeStaticGroupMeshes(staticWorldGroup);

  const interactiveClickables: THREE.Object3D[] = [
    musicians.clickTarget,
    libraryVendor.clickTarget,
    lokmaStand.clickTarget,
    parkGuitarBand.clickTarget,
    ...buildingNpcs.clickTargets,
  ];

  const _snowSurfaceTint = new THREE.Color(0xeef5fc);
  const _whiteTint = new THREE.Color(0xffffff);
  const _autumnGrassTint = new THREE.Color(0xd2b574);
  const _springGrassTint = new THREE.Color(0xf0fae4);
  const _terracottaSnowTint = new THREE.Color(0xeae6e1);
  const _slateSnowTint = new THREE.Color(0xcbd9e6);
  const _blueSnowTint = new THREE.Color(0xc2d8e8);
  const _turfSummer = new THREE.Color(0x91a85c);
  const _turfAutumn = new THREE.Color(0xb69c58);
  const _turfSpring = new THREE.Color(0x93b662);
  const _turfWinter = new THREE.Color(0xdfe8ef);
  const _yardSummer = new THREE.Color(0x88a454);
  const _yardAutumn = new THREE.Color(0xb09450);
  const _yardSpring = new THREE.Color(0x8cb45c);
  const _mountainBaseTint = new THREE.Color(0xffffff);
  const _mountainAutumnTint = new THREE.Color(0xdec08a);
  const _mountainWinterTint = new THREE.Color(0xeef5fc);
  const _blossomSpring = new THREE.Color(0xf49ebb);
  const _blossomSummer = new THREE.Color(0xd9614a);
  const _blossomAutumn = new THREE.Color(0xe59732);
  const _blossomWinter = new THREE.Color(0xeef4f8);
  const _targetColor = new THREE.Color();

  return {
    group,
    landmarks,
    colliders,
    sandbox,
    figTree,
    pedestrians,
    trafficLights,
    steamTrain,
    ambientTraffic,
    musicians,
    libraryVendor,
    lokmaStand,
    parkGuitarBand,
    buildingNpcs,
    foliage: neighborhoods.foliage,
    homeRingMesh: neighborhoods.homeRingMesh,
    interactiveClickables,
    perches,
    crumbSpots,
    updatePlayerHomeExterior: neighborhoods.updatePlayerHomeExterior,
    update: (dt: number, elapsed: number, focusX = 0, focusZ = 0) => {
      steamTrain.update(dt, elapsed);
      ambientTraffic.update(dt, elapsed, focusX, focusZ);
      updateStreamProps(dt, elapsed, focusX, focusZ);
      neighborhoods.updateDynamicProps(dt, elapsed);
    },
    updateAtmosphere: (() => {
      let lastAtmosKey = '';
      let atmosSettleTimer = 4.0;
      return (dt: number, elapsed: number, state: SeasonalAtmosphereState) => {
        neighborhoods.foliage.update(dt, elapsed, state);

        const atmosKey = `${state.season}|${Math.round(state.frostFactor * 40)}|${Math.round(state.wetFactor * 40)}`;
        if (atmosKey !== lastAtmosKey) {
          lastAtmosKey = atmosKey;
          atmosSettleTimer = 3.5;
        } else {
          atmosSettleTimer = Math.max(0, atmosSettleTimer - dt);
        }

        if (atmosSettleTimer <= 0) return;

        const lerpRate = Math.min(1, dt * 1.4);
        const snowTintT = THREE.MathUtils.clamp(
          Math.max(state.season === 'winter' ? 0.65 : 0, state.frostFactor),
          0,
          1
        );

        _targetColor
          .copy(state.season === 'spring' ? _springGrassTint : state.season === 'autumn' ? _autumnGrassTint : _whiteTint)
          .lerp(_snowSurfaceTint, snowTintT * 0.85);
        terrainMat.color.lerp(_targetColor, lerpRate);

        _targetColor
          .copy(state.season === 'spring' ? _turfSpring : state.season === 'autumn' ? _turfAutumn : _turfSummer)
          .lerp(_turfWinter, snowTintT * 0.86);
        blockTurfMat.color.lerp(_targetColor, lerpRate);

        _targetColor
          .copy(state.season === 'spring' ? _yardSpring : state.season === 'autumn' ? _yardAutumn : _yardSummer)
          .lerp(_turfWinter, snowTintT * 0.88);
        neighborhoods.yardLawnMat.color.lerp(_targetColor, lerpRate);

        _targetColor
          .copy(state.season === 'autumn' ? _mountainAutumnTint : _mountainBaseTint)
          .lerp(_mountainWinterTint, snowTintT * 0.88);
        hillMat.color.lerp(_targetColor, lerpRate);

        _targetColor.copy(
          state.season === 'spring'
            ? _blossomSpring
            : state.season === 'autumn'
              ? _blossomAutumn
              : state.season === 'winter'
                ? _blossomWinter
                : _blossomSummer
        );
        if (state.frostFactor > 0.1) _targetColor.lerp(_blossomWinter, state.frostFactor * 0.7);
        neighborhoods.blossomMat.color.lerp(_targetColor, lerpRate);

        _targetColor.copy(_whiteTint).lerp(_terracottaSnowTint, snowTintT * 0.68);
        mats.terracottaRoof.color.lerp(_targetColor, lerpRate);
        _targetColor.copy(_whiteTint).lerp(_slateSnowTint, snowTintT * 0.65);
        mats.slateRoof.color.lerp(_targetColor, lerpRate);
        _targetColor.copy(_whiteTint).lerp(_blueSnowTint, snowTintT * 0.65);
        mats.aegeanBlueRoof.color.lerp(_targetColor, lerpRate);

        const wetGlossDrop = state.wetFactor * 0.34;
        mats.terracottaRoof.roughness = THREE.MathUtils.damp(
          mats.terracottaRoof.roughness,
          0.74 - wetGlossDrop,
          2.5,
          dt
        );
        mats.slateRoof.roughness = THREE.MathUtils.damp(
          mats.slateRoof.roughness,
          0.66 - wetGlossDrop,
          2.5,
          dt
        );
        mats.aegeanBlueRoof.roughness = THREE.MathUtils.damp(
          mats.aegeanBlueRoof.roughness,
          0.62 - wetGlossDrop,
          2.5,
          dt
        );
      };
    })(),
    dispose: () => {
      sandbox.dispose();
      roadNetworkDispose();
      group.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const geo = (obj as THREE.Mesh).geometry;
          if (!geo.userData?.isSharedHumanGeo) {
            geo.dispose();
          }
        }
      });
      neighborhoods.dispose();
      localDisposables.forEach((d) => d.dispose());
    },
  };
}
