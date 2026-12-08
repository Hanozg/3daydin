import * as THREE from 'three';
import { DEFAULT_HOUSE_EXTERIOR } from '../data/efelerData';
import { ColliderBox, HouseExteriorConfig, LandmarkDef } from '../types/game';
import { buildHeroLandmarks, HeroLandmarksSystem } from './heroLandmarks';
import { CityMaterialLibrary } from './materials';
import { mergeStaticGroupMeshes } from './meshMerge';
import { PerchSystem } from './perchSystem';
import { createSandboxManager, SandboxManager } from './sandboxManager';
import { SeasonalAtmosphereState, SeasonalFoliageSystem } from './seasonalFoliage';
import { buildNeighborhoodsAndProps } from './world/neighborhoodsAndProps';

export interface BuiltLandmark {
  def: LandmarkDef;
  group: THREE.Group;
  ringMesh: THREE.Mesh;
  colliders: ColliderBox[];
}

export interface BuiltCity {
  group: THREE.Group;
  landmarks: BuiltLandmark[];
  heroLandmarks: HeroLandmarksSystem;
  colliders: ColliderBox[];
  sandbox: SandboxManager;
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
  maplibreGround?: boolean;
  anisotropy?: number;
}

/**
 * Builds the lightweight 3D overlay scene on top of the live MapLibre Aydın map.
 * Legacy first-prototype landmarks, NPCs, procedural terrain, and static props have been removed
 * so custom hero buildings can be crafted cleanly one by one.
 */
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

  const sandbox = createSandboxManager(group, colliders);

  // Invisible depth-mask plane keeps subterranean foundations clipped under the MapLibre map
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

  // Transparent shadow-catcher projects 3D shadows directly onto MapLibre roads & plazas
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

  // Bespoke 3D Hero Landmarks (Aydın Büyükşehir Belediyesi, Atatürk Kent Meydanı & future icons)
  const heroLandmarks = buildHeroLandmarks({
    mats,
    colliders,
    anisotropy: options.anisotropy ?? 4,
    sandbox,
  });
  group.add(heroLandmarks.group);
  const landmarks: BuiltLandmark[] = [...heroLandmarks.landmarks];

  // Player Villa ("Sıcak Yuvam"), Sandbox House Factory & Sky Doves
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

  sandbox.bindFoliage(neighborhoods.foliage);
  sandbox.hydrateFromStorage();
  mergeStaticGroupMeshes(staticWorldGroup);

  const interactiveClickables: THREE.Object3D[] = [];

  const _whiteTint = new THREE.Color(0xffffff);
  const _terracottaSnowTint = new THREE.Color(0xeae6e1);
  const _slateSnowTint = new THREE.Color(0xcbd9e6);
  const _blueSnowTint = new THREE.Color(0xc2d8e8);
  const _turfWinter = new THREE.Color(0xdfe8ef);
  const _yardSummer = new THREE.Color(0x88a454);
  const _yardAutumn = new THREE.Color(0xb09450);
  const _yardSpring = new THREE.Color(0x8cb45c);
  const _blossomSpring = new THREE.Color(0xf49ebb);
  const _blossomSummer = new THREE.Color(0xd9614a);
  const _blossomAutumn = new THREE.Color(0xe59732);
  const _blossomWinter = new THREE.Color(0xeef4f8);
  const _targetColor = new THREE.Color();

  return {
    group,
    landmarks,
    heroLandmarks,
    colliders,
    sandbox,
    foliage: neighborhoods.foliage,
    homeRingMesh: neighborhoods.homeRingMesh,
    interactiveClickables,
    perches,
    crumbSpots,
    updatePlayerHomeExterior: neighborhoods.updatePlayerHomeExterior,
    update: (dt: number, elapsed: number) => {
      heroLandmarks.update(dt, elapsed);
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
          .copy(
            state.season === 'spring'
              ? _yardSpring
              : state.season === 'autumn'
                ? _yardAutumn
                : _yardSummer
          )
          .lerp(_turfWinter, snowTintT * 0.88);
        neighborhoods.yardLawnMat.color.lerp(_targetColor, lerpRate);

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
      group.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const geo = (obj as THREE.Mesh).geometry;
          if (!geo.userData?.isSharedHumanGeo) {
            geo.dispose();
          }
        }
      });
      heroLandmarks.dispose();
      neighborhoods.dispose();
      localDisposables.forEach((d) => d.dispose());
    },
  };
}
