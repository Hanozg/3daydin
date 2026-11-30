import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  Map as MapLibreMap,
  setWorkerUrl,
  type CustomLayerInterface,
  type CustomRenderMethodInput,
} from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ANCIENT_SIGNPOST_POSITIONS,
  getSolarClockLabel,
  LANDMARKS,
  TIME_MOODS,
  TIME_PHASE_ANCHORS,
} from '../data/efelerData';
import { BUILDING_NPCS } from '../data/npcData';
import { audioEngine } from '../game/audioEngine';
import { buildEfelerCity } from '../game/cityBuilder';
import {
  CityAvatarRig,
  CompanionWalkerRig,
  createCityAvatarRig,
  createCompanionWalkerRig,
} from '../game/cityNpcs';
import {
  ACTOR_GEO_SCALE,
  AYDIN_ORIGIN,
  AYDIN_WORLD_BOUNDS,
  MAPLIBRE_MODEL_MATRIX,
  VEHICLE_GEO_SCALE,
  worldXZToLatLng,
} from '../game/geo/aydinGeo';
import {
  AydinDynamicBuildings,
  createAydinDynamicBuildings,
} from '../game/geo/aydinDynamicBuildings';
import {
  AydinUrbanPopulator,
  createAydinUrbanPopulator,
} from '../game/geo/aydinUrbanPopulator';
import {
  createLoFiPastelAydinStyle,
  installGroundTextureLayers,
} from '../game/geo/pastelMapStyle';
import {
  createSmartPathfindingOverlay,
  SmartPathfindingOverlay,
  SmartPathObjectiveTarget,
} from '../game/geo/smartPathfindingOverlay';
import {
  AydinStreetSignSystem,
  createAydinStreetSignSystem,
} from '../game/geo/streetSignSystem';
import { CityMaterialLibrary, createCityMaterials } from '../game/materials';
import { SparrowChaseCamera } from '../game/sparrowCamera';
import { SparrowController, SparrowInputState } from '../game/sparrowController';
import { SparrowFX } from '../game/sparrowFx';
import { SparrowMesh } from '../game/sparrowMesh';
import {
  getRealElevationMeters,
  getTerrainHeightAt,
  getWalkableSlopeAngles,
  getWalkableSurfaceHeightAt,
} from '../game/terrain';
import { createProceduralTextures, ProceduralTextureSet } from '../game/textures';
import { createVehicleModel, VehicleRig } from '../game/vehicles';
import {
  AvatarConfig,
  BuildingNpcDef,
  CameraPreset,
  ErrandDef,
  ExplorationMode,
  GamePhase,
  HeldTreatType,
  HouseExteriorConfig,
  LandmarkDef,
  NearbyStreetInteraction,
  PlayerHudSnapshot,
  SandboxCustomHouseSpec,
  SandboxHudState,
  SandboxNewRoadSpec,
  SandboxRoadSurface,
  SandboxToolMode,
  SandboxTreeKind,
  SeasonType,
  StreetInteractionType,
  TimeOfDay,
  VehicleConfig,
  WeatherType,
} from '../types/game';
import {
  createAtmosphereRuntimeState,
  updateAtmosphereAndLighting,
} from './canvas/atmosphereUpdater';
import {
  createMapCameraSmoothState,
  updateMapLibreCamera,
} from './canvas/cameraUpdater';
import {
  createDustParticleSystem,
  createWeatherParticleSystem,
  detectSoftwareWebGL,
  DustParticleSystem,
  resolveCollision,
  resolveLocationLabels,
  WeatherParticleSystem,
} from './canvas/canvasHelpers';

if (typeof window !== 'undefined') {
  setWorkerUrl(new URL(maplibreWorkerUrl, window.location.href).href);
}

export interface TouchDriveInput {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  joyX?: number;
  joyY?: number;
  flap?: boolean;
  dive?: boolean;
}

export interface EfelerCanvasHandle {
  teleportTo: (x: number, z: number, heading?: number) => void;
  triggerDiscoverNearby: () => void;
  triggerHorn: () => void;
  triggerChirp: () => void;
  setTouchInput: (next: Partial<TouchDriveInput>) => void;
  adjustZoom: (delta: number) => void;
  startCompanionWalk: (npc: BuildingNpcDef, treat: HeldTreatType) => void;
  giveTreat: (treat: HeldTreatType) => void;
  sandboxSetToolMode: (mode: SandboxToolMode) => void;
  sandboxSelectBuilding: (id: string | null) => void;
  sandboxFocusBuilding: (id: string) => void;
  sandboxRotateSelected: (deltaRad: number) => void;
  sandboxNudgeSelected: (dx: number, dz: number) => void;
  sandboxSpawnHouse: (spec: SandboxCustomHouseSpec) => void;
  sandboxDeleteSelected: () => void;
  sandboxResetSelected: () => void;
  sandboxSelectTree: (id: string | null) => void;
  sandboxRotateSelectedTree: (deltaRad: number) => void;
  sandboxScaleSelectedTree: (deltaScale: number) => void;
  sandboxNudgeSelectedTree: (dx: number, dz: number) => void;
  sandboxSpawnTree: (kind: SandboxTreeKind) => void;
  sandboxDeleteSelectedTree: () => void;
  sandboxResetSelectedTree: () => void;
  sandboxSelectRoad: (id: string | null) => void;
  sandboxFocusRoad: (id: string) => void;
  sandboxAdjustRoadWidth: (delta: number) => void;
  sandboxSetRoadSurface: (surface: SandboxRoadSurface) => void;
  sandboxToggleRoadSurface: () => void;
  sandboxToggleRoadCenterLine: () => void;
  sandboxToggleRoadSidewalk: () => void;
  sandboxSetRoadCornerRadius: (radius: number) => void;
  sandboxToggleAutoRoundCorners: () => void;
  sandboxAppendRoadNode: () => void;
  sandboxDeleteRoadNode: () => void;
  sandboxSpawnRoad: (spec: SandboxNewRoadSpec) => void;
  sandboxDeleteSelectedRoad: () => void;
  sandboxResetSelectedRoad: () => void;
  sandboxResetAll: () => void;
  sandboxUndo: () => void;
  sandboxToggleGridSnap: () => void;
  getLandmarkPosition: (landmarkId: string) => [number, number] | null;
}

interface EfelerCanvasProps {
  phase: GamePhase;
  sandboxMode: boolean;
  explorationMode: ExplorationMode;
  avatarConfig: AvatarConfig;
  vehicleConfig: VehicleConfig;
  houseExterior: HouseExteriorConfig;
  timeOfDay: TimeOfDay;
  season: SeasonType;
  weather: WeatherType;
  autoAtmosphere: boolean;
  cameraPreset: CameraPreset;
  smartPathfindingEnabled?: boolean;
  discoveredIds: string[];
  completedErrandIds?: string[];
  coins: number;
  activeErrand: ErrandDef | null;
  errandPickedUp: boolean;
  initialTransform?: { x: number; z: number; heading: number };
  onHudUpdate: (snapshot: PlayerHudSnapshot) => void;
  onSandboxStateChange?: (state: SandboxHudState) => void;
  onDiscoverLandmark: (landmark: LandmarkDef) => void;
  onErrandAction: (landmarkId: string) => void;
  onInspectSignpost: () => void;
  onStreetEvent: (type: StreetInteractionType) => void;
  onInteractNpc: (npc: BuildingNpcDef) => void;
  onWalkChatMessage: (msg: string) => void;
  onAutoTimeSync?: (nextTod: TimeOfDay) => void;
  onAutoWeatherSync?: (nextWeather: WeatherType) => void;
  onCollectCrumb?: (amount: number) => void;
  onEnterHome: () => void;
}

const CUSTOM_LAYER_ID = 'efeler-3d-landmarks';

const _lookCurrent = new THREE.Vector3();
const _projVec = new THREE.Vector3();
const _pointerVec = new THREE.Vector2();
const _chaseTarget = new THREE.Vector3();
const _sbGroundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _sbPlaneHit = new THREE.Vector3();
const _sbDragOffset = new THREE.Vector2();
const _totalMvp = new THREE.Matrix4();
const _totalMvpInverse = new THREE.Matrix4();
const _rayNear = new THREE.Vector3();
const _rayFar = new THREE.Vector3();

type BuiltEfelerCity = ReturnType<typeof buildEfelerCity>;

interface ThreeCustomLayerRuntime {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  mapCamera: THREE.Camera;
  envRT: THREE.WebGLRenderTarget;
  textures: ProceduralTextureSet;
  mats: CityMaterialLibrary;
  city: BuiltEfelerCity;
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  rimLight: THREE.DirectionalLight;
  shadowTexel: number;
  vehicleRig: VehicleRig;
  cityAvatarRig: CityAvatarRig;
  companionRig: CompanionWalkerRig;
  sparrowMesh: SparrowMesh;
  sparrowFx: SparrowFX;
  sparrowController: SparrowController;
  dustSystem: DustParticleSystem;
  weatherSystem: WeatherParticleSystem;
  urbanPopulator: AydinUrbanPopulator;
  streetSigns: AydinStreetSignSystem;
  dynamicBuildings: AydinDynamicBuildings;
  smartPathfinding: SmartPathfindingOverlay;
  hasRenderedMatrix: boolean;
  lastBufW: number;
  lastBufH: number;
}

export const EfelerCanvas = forwardRef<EfelerCanvasHandle, EfelerCanvasProps>(
  function EfelerCanvas(
    {
      phase,
      sandboxMode,
      explorationMode,
      avatarConfig,
      vehicleConfig,
      houseExterior,
      timeOfDay,
      season,
      weather,
      autoAtmosphere,
      cameraPreset,
      smartPathfindingEnabled = false,
      discoveredIds,
      completedErrandIds = [],
      coins,
      activeErrand,
      errandPickedUp,
      initialTransform,
      onHudUpdate,
      onSandboxStateChange,
      onDiscoverLandmark,
      onErrandAction,
      onInspectSignpost,
      onStreetEvent,
      onInteractNpc,
      onWalkChatMessage,
      onAutoTimeSync,
      onAutoWeatherSync,
      onCollectCrumb,
      onEnterHome,
    },
    ref
  ) {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const [contextLost, setContextLost] = useState(false);

    const phaseRef = useRef(phase);
    const sandboxModeRef = useRef(sandboxMode);
    const explorationModeRef = useRef(explorationMode);
    const avatarConfigRef = useRef(avatarConfig);
    const vehicleConfigRef = useRef(vehicleConfig);
    const houseExteriorRef = useRef(houseExterior);
    const timeOfDayRef = useRef(timeOfDay);
    const seasonRef = useRef(season);
    const weatherRef = useRef(weather);
    const autoAtmosphereRef = useRef(autoAtmosphere);
    const cameraPresetRef = useRef(cameraPreset);
    const smartPathfindingRef = useRef(smartPathfindingEnabled);
    const discoveredIdsRef = useRef(discoveredIds);
    const completedErrandIdsRef = useRef(completedErrandIds);
    const coinsRef = useRef(coins);
    const activeErrandRef = useRef(activeErrand);
    const errandPickedUpRef = useRef(errandPickedUp);
    const callbacksRef = useRef({
      onHudUpdate,
      onSandboxStateChange,
      onDiscoverLandmark,
      onErrandAction,
      onInspectSignpost,
      onStreetEvent,
      onInteractNpc,
      onWalkChatMessage,
      onAutoTimeSync,
      onAutoWeatherSync,
      onCollectCrumb,
      onEnterHome,
    });

    phaseRef.current = phase;
    sandboxModeRef.current = sandboxMode;
    explorationModeRef.current = explorationMode;
    avatarConfigRef.current = avatarConfig;
    vehicleConfigRef.current = vehicleConfig;
    houseExteriorRef.current = houseExterior;
    timeOfDayRef.current = timeOfDay;
    seasonRef.current = season;
    weatherRef.current = weather;
    autoAtmosphereRef.current = autoAtmosphere;
    cameraPresetRef.current = cameraPreset;
    smartPathfindingRef.current = smartPathfindingEnabled;
    discoveredIdsRef.current = discoveredIds;
    completedErrandIdsRef.current = completedErrandIds;
    coinsRef.current = coins;
    activeErrandRef.current = activeErrand;
    errandPickedUpRef.current = errandPickedUp;
    callbacksRef.current = {
      onHudUpdate,
      onSandboxStateChange,
      onDiscoverLandmark,
      onErrandAction,
      onInspectSignpost,
      onStreetEvent,
      onInteractNpc,
      onWalkChatMessage,
      onAutoTimeSync,
      onAutoWeatherSync,
      onCollectCrumb,
      onEnterHome,
    };

    const startX = initialTransform?.x ?? 0;
    const startZ = initialTransform?.z ?? 12;

    const sandboxCamRef = useRef({
      x: startX,
      z: startZ,
      yaw: 0,
      zoom: 0.9,
    });

    const sandboxBridgeRef = useRef<{
      setToolMode: (mode: SandboxToolMode) => void;
      selectBuilding: (id: string | null) => void;
      focusBuilding: (id: string) => void;
      rotateSelected: (deltaRad: number) => void;
      nudgeSelected: (dx: number, dz: number) => void;
      spawnHouse: (spec: SandboxCustomHouseSpec) => void;
      deleteSelected: () => void;
      resetSelected: () => void;
      selectTree: (id: string | null) => void;
      rotateSelectedTree: (deltaRad: number) => void;
      scaleSelectedTree: (deltaScale: number) => void;
      nudgeSelectedTree: (dx: number, dz: number) => void;
      spawnTree: (kind: SandboxTreeKind) => void;
      deleteSelectedTree: () => void;
      resetSelectedTree: () => void;
      selectRoad: (id: string | null) => void;
      focusRoad: (id: string) => void;
      adjustRoadWidth: (delta: number) => void;
      setRoadSurface: (surface: SandboxRoadSurface) => void;
      toggleRoadSurface: () => void;
      toggleRoadCenterLine: () => void;
      toggleRoadSidewalk: () => void;
      setRoadCornerRadius: (radius: number) => void;
      toggleAutoRoundCorners: () => void;
      appendRoadNode: () => void;
      deleteRoadNode: () => void;
      spawnRoad: (spec: SandboxNewRoadSpec) => void;
      deleteSelectedRoad: () => void;
      resetSelectedRoad: () => void;
      resetAll: () => void;
      undo: () => void;
      toggleGridSnap: () => void;
      getLandmarkPosition: (landmarkId: string) => [number, number] | null;
    } | null>(null);

    const lastAutoSyncedTodRef = useRef<TimeOfDay>(timeOfDay);
    const manualTargetPhaseRef = useRef<number | null>(null);

    const simRef = useRef({
      x: startX,
      z: startZ,
      y: getWalkableSurfaceHeightAt(startX, startZ),
      pitch: 0,
      roll: 0,
      heading: initialTransform?.heading ?? 0,
      speed: 0,
      steerAngle: 0,
      wheelSpin: 0,
      zoomFactor: 1.0,
      isoYawOffset: 0,
      fpYaw: 0,
      fpPitch: -0.04,
      rebuildVehicleRequested: false,
      updateAvatarConfigRequested: false,
      rebuildHomeRequested: false,
      nearbyLandmark: null as LandmarkDef | null,
      nearbyNpc: null as BuildingNpcDef | null,
      nearAncientSignpost: false,
      nearPlayerHome: false,
      nearbyStreetInteraction: null as NearbyStreetInteraction | null,
      heldTreat: 'none' as HeldTreatType,
      treatTimer: 0,
      treatDirty: false,
      companionNpc: null as BuildingNpcDef | null,
      companionTimer: 0,
      companionChatAccum: 0,
      companionChatIdx: 0,
      companionX: startX,
      companionZ: startZ,
      companionDirty: false,
      zeybekTimer: 0,
      zeybekElapsed: 0,
      lastZeybekDipBar: -1,
    });

    const touchInputRef = useRef<TouchDriveInput>({
      forward: false,
      backward: false,
      left: false,
      right: false,
      joyX: 0,
      joyY: 0,
      flap: false,
      dive: false,
    });

    const sparrowActionsRef = useRef<{
      chirp: () => void;
      resetAt: (x: number, z: number, yaw: number) => void;
    } | null>(null);

    const streetTriggersRef = useRef<{
      triggerMusicians: () => void;
      triggerLokma: () => void;
      triggerVendor: () => void;
      triggerGuitarBand: () => void;
    } | null>(null);

    const performDiscover = () => {
      const streetInt = simRef.current.nearbyStreetInteraction;
      if (streetInt && streetTriggersRef.current) {
        if (streetInt.type === 'musicians') {
          streetTriggersRef.current.triggerMusicians();
          return;
        }
        if (streetInt.type === 'lokma') {
          streetTriggersRef.current.triggerLokma();
          return;
        }
        if (streetInt.type === 'vendor') {
          streetTriggersRef.current.triggerVendor();
          return;
        }
        if (streetInt.type === 'guitar_band') {
          streetTriggersRef.current.triggerGuitarBand();
          return;
        }
      }

      if (simRef.current.nearbyNpc) {
        audioEngine.playDiscoveryChime();
        callbacksRef.current.onInteractNpc(simRef.current.nearbyNpc);
        return;
      }

      if (simRef.current.nearPlayerHome) {
        audioEngine.updateEngineSound(0, vehicleConfigRef.current.type, false);
        audioEngine.playDiscoveryChime();
        callbacksRef.current.onEnterHome();
        return;
      }

      if (simRef.current.nearAncientSignpost && !simRef.current.nearbyLandmark) {
        audioEngine.playDiscoveryChime();
        callbacksRef.current.onInspectSignpost();
        return;
      }

      const lm = simRef.current.nearbyLandmark;
      if (!lm) return;
      if (!discoveredIdsRef.current.includes(lm.id)) {
        audioEngine.playDiscoveryChime();
        callbacksRef.current.onDiscoverLandmark(lm);
      }
      const err = activeErrandRef.current;
      if (err) {
        const targetId = errandPickedUpRef.current ? err.toLandmarkId : err.fromLandmarkId;
        if (targetId === lm.id) {
          audioEngine.playDiscoveryChime();
          callbacksRef.current.onErrandAction(lm.id);
        }
      }
    };

    useImperativeHandle(ref, () => ({
      teleportTo: (x: number, z: number, heading = 0) => {
        simRef.current.x = x;
        simRef.current.z = z;
        simRef.current.y = getWalkableSurfaceHeightAt(x, z);
        simRef.current.pitch = 0;
        simRef.current.roll = 0;
        simRef.current.heading = heading;
        simRef.current.speed = 0;
        sparrowActionsRef.current?.resetAt(x, z, heading + Math.PI);
        if (simRef.current.companionNpc) {
          simRef.current.companionX = x + Math.cos(heading) * 2.2;
          simRef.current.companionZ = z - Math.sin(heading) * 2.2;
        }
      },
      triggerDiscoverNearby: () => {
        performDiscover();
      },
      triggerHorn: () => {
        if (explorationModeRef.current === 'sparrow') {
          sparrowActionsRef.current?.chirp();
        } else {
          audioEngine.playHorn(vehicleConfigRef.current.type);
        }
      },
      triggerChirp: () => {
        if (explorationModeRef.current === 'sparrow') {
          sparrowActionsRef.current?.chirp();
        } else {
          audioEngine.playSparrowChirp(false);
        }
      },
      setTouchInput: (next: Partial<TouchDriveInput>) => {
        Object.assign(touchInputRef.current, next);
      },
      adjustZoom: (delta: number) => {
        if (sandboxModeRef.current) {
          sandboxCamRef.current.zoom = THREE.MathUtils.clamp(
            sandboxCamRef.current.zoom + delta,
            0.35,
            2.4
          );
          return;
        }
        simRef.current.zoomFactor = THREE.MathUtils.clamp(
          simRef.current.zoomFactor + delta,
          0.55,
          2.4
        );
      },
      startCompanionWalk: (npc: BuildingNpcDef, treat: HeldTreatType) => {
        const s = simRef.current;
        s.companionNpc = npc;
        s.companionTimer = 30;
        s.companionChatAccum = 3.5;
        s.companionChatIdx = 0;
        s.companionX = s.x + Math.cos(s.heading) * 2.3;
        s.companionZ = s.z - Math.sin(s.heading) * 2.3;
        s.companionDirty = true;
        s.heldTreat = treat;
        s.treatTimer = 34;
        s.treatDirty = true;
      },
      giveTreat: (treat: HeldTreatType) => {
        const s = simRef.current;
        s.heldTreat = treat;
        s.treatTimer = 30;
        s.treatDirty = true;
      },
      sandboxSetToolMode: (mode: SandboxToolMode) => {
        sandboxBridgeRef.current?.setToolMode(mode);
      },
      sandboxSelectBuilding: (id: string | null) => {
        sandboxBridgeRef.current?.selectBuilding(id);
      },
      sandboxFocusBuilding: (id: string) => {
        sandboxBridgeRef.current?.focusBuilding(id);
      },
      sandboxRotateSelected: (deltaRad: number) => {
        sandboxBridgeRef.current?.rotateSelected(deltaRad);
      },
      sandboxNudgeSelected: (dx: number, dz: number) => {
        sandboxBridgeRef.current?.nudgeSelected(dx, dz);
      },
      sandboxSpawnHouse: (spec: SandboxCustomHouseSpec) => {
        sandboxBridgeRef.current?.spawnHouse(spec);
      },
      sandboxDeleteSelected: () => {
        sandboxBridgeRef.current?.deleteSelected();
      },
      sandboxResetSelected: () => {
        sandboxBridgeRef.current?.resetSelected();
      },
      sandboxSelectTree: (id: string | null) => {
        sandboxBridgeRef.current?.selectTree(id);
      },
      sandboxRotateSelectedTree: (deltaRad: number) => {
        sandboxBridgeRef.current?.rotateSelectedTree(deltaRad);
      },
      sandboxScaleSelectedTree: (deltaScale: number) => {
        sandboxBridgeRef.current?.scaleSelectedTree(deltaScale);
      },
      sandboxNudgeSelectedTree: (dx: number, dz: number) => {
        sandboxBridgeRef.current?.nudgeSelectedTree(dx, dz);
      },
      sandboxSpawnTree: (kind: SandboxTreeKind) => {
        sandboxBridgeRef.current?.spawnTree(kind);
      },
      sandboxDeleteSelectedTree: () => {
        sandboxBridgeRef.current?.deleteSelectedTree();
      },
      sandboxResetSelectedTree: () => {
        sandboxBridgeRef.current?.resetSelectedTree();
      },
      sandboxSelectRoad: (id: string | null) => {
        sandboxBridgeRef.current?.selectRoad(id);
      },
      sandboxFocusRoad: (id: string) => {
        sandboxBridgeRef.current?.focusRoad(id);
      },
      sandboxAdjustRoadWidth: (delta: number) => {
        sandboxBridgeRef.current?.adjustRoadWidth(delta);
      },
      sandboxSetRoadSurface: (surface: SandboxRoadSurface) => {
        sandboxBridgeRef.current?.setRoadSurface(surface);
      },
      sandboxToggleRoadSurface: () => {
        sandboxBridgeRef.current?.toggleRoadSurface();
      },
      sandboxToggleRoadCenterLine: () => {
        sandboxBridgeRef.current?.toggleRoadCenterLine();
      },
      sandboxToggleRoadSidewalk: () => {
        sandboxBridgeRef.current?.toggleRoadSidewalk();
      },
      sandboxSetRoadCornerRadius: (radius: number) => {
        sandboxBridgeRef.current?.setRoadCornerRadius(radius);
      },
      sandboxToggleAutoRoundCorners: () => {
        sandboxBridgeRef.current?.toggleAutoRoundCorners();
      },
      sandboxAppendRoadNode: () => {
        sandboxBridgeRef.current?.appendRoadNode();
      },
      sandboxDeleteRoadNode: () => {
        sandboxBridgeRef.current?.deleteRoadNode();
      },
      sandboxSpawnRoad: (spec: SandboxNewRoadSpec) => {
        sandboxBridgeRef.current?.spawnRoad(spec);
      },
      sandboxDeleteSelectedRoad: () => {
        sandboxBridgeRef.current?.deleteSelectedRoad();
      },
      sandboxResetSelectedRoad: () => {
        sandboxBridgeRef.current?.resetSelectedRoad();
      },
      sandboxResetAll: () => {
        sandboxBridgeRef.current?.resetAll();
      },
      sandboxUndo: () => {
        sandboxBridgeRef.current?.undo();
      },
      sandboxToggleGridSnap: () => {
        sandboxBridgeRef.current?.toggleGridSnap();
      },
      getLandmarkPosition: (landmarkId: string) => {
        return sandboxBridgeRef.current?.getLandmarkPosition(landmarkId) ?? null;
      },
    }));

    useEffect(() => {
      simRef.current.rebuildVehicleRequested = true;
    }, [vehicleConfig]);

    useEffect(() => {
      simRef.current.updateAvatarConfigRequested = true;
    }, [avatarConfig]);

    useEffect(() => {
      simRef.current.rebuildHomeRequested = true;
    }, [houseExterior]);

    useEffect(() => {
      if (timeOfDay !== lastAutoSyncedTodRef.current) {
        lastAutoSyncedTodRef.current = timeOfDay;
        manualTargetPhaseRef.current = TIME_PHASE_ANCHORS[timeOfDay];
      }
    }, [timeOfDay]);

    useEffect(() => {
      // Always reset manual zoom offset on preset switch so each mode applies its exact defined distance
      simRef.current.zoomFactor = 1.0;
      if (cameraPreset === 'perspective') {
        simRef.current.isoYawOffset = 0;
      } else if (cameraPreset === 'first_person') {
        simRef.current.isoYawOffset = 0;
        simRef.current.fpYaw = 0;
        simRef.current.fpPitch = -0.04;
      }
    }, [cameraPreset]);

    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      const isSoftwareGl = detectSoftwareWebGL();
      const isTouchDevice =
        window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;

      const map = new MapLibreMap({
        container,
        style: createLoFiPastelAydinStyle(),
        center: [AYDIN_ORIGIN.lng, AYDIN_ORIGIN.lat],
        zoom: 17.2,
        pitch: 56,
        bearing: -45,
        maxPitch: 82,
        minZoom: 12.2,
        maxZoom: 23.8,
        interactive: false,
        attributionControl: { compact: true },
        canvasContextAttributes: {
          antialias: !isSoftwareGl && !isTouchDevice,
          powerPreference: 'high-performance',
          preserveDrawingBuffer: false,
        },
      });

      const canvasEl = map.getCanvas();
      canvasEl.style.display = 'block';
      canvasEl.style.width = '100%';
      canvasEl.style.height = '100%';
      canvasEl.style.touchAction = 'none';

      const handleContextLost = (e: Event) => {
        e.preventDefault();
        setContextLost(true);
      };
      const handleContextRestored = () => {
        setContextLost(false);
      };
      canvasEl.addEventListener('webglcontextlost', handleContextLost);
      canvasEl.addEventListener('webglcontextrestored', handleContextRestored);

      const sparrowChaseCam = new SparrowChaseCamera();
      const unbindChaseDrag = sparrowChaseCam.bindDrag(
        canvasEl,
        () =>
          phaseRef.current === 'playing' &&
          !sandboxModeRef.current &&
          explorationModeRef.current === 'sparrow'
      );

      let rt: ThreeCustomLayerRuntime | null = null;
      let disposed = false;
      let frameId = 0;
      let lastLokmaTime = -20;
      let prevVendorBubble = false;

      const emitSandboxState = () => {
        if (!rt) return;
        callbacksRef.current.onSandboxStateChange?.(rt.city.sandbox.getSnapshot());
      };

      const buildThreeRuntime = (
        mapInstance: MapLibreMap,
        gl: WebGL2RenderingContext
      ): ThreeCustomLayerRuntime => {
        const renderer = new THREE.WebGLRenderer({
          canvas: mapInstance.getCanvas(),
          context: gl,
          antialias: !isSoftwareGl && !isTouchDevice,
        });
        renderer.autoClear = false;
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.15;
        renderer.shadowMap.enabled = !isSoftwareGl;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;

        const scene = new THREE.Scene();
        scene.background = null;
        scene.fog = null;

        // Generate soft ambient PBR environment map without clobbering MapLibre GL state
        const prevFbo = gl.getParameter(gl.FRAMEBUFFER_BINDING);
        renderer.resetState();
        const pmrem = new THREE.PMREMGenerator(renderer);
        const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
        scene.environment = envRT.texture;
        pmrem.dispose();
        gl.bindFramebuffer(gl.FRAMEBUFFER, prevFbo);
        renderer.resetState();

        const mapCamera = new THREE.Camera();
        mapCamera.matrixAutoUpdate = false;
        mapCamera.matrixWorldAutoUpdate = false;

        const initialMood = TIME_MOODS[timeOfDayRef.current];
        const hemiLight = new THREE.HemisphereLight(
          initialMood.hemiSky,
          initialMood.hemiGround,
          initialMood.hemiIntensity
        );
        scene.add(hemiLight);

        const sunLight = new THREE.DirectionalLight(
          initialMood.sunColor,
          initialMood.sunIntensity
        );
        sunLight.position.set(
          initialMood.sunPosition[0] * 1.85,
          initialMood.sunPosition[1] * 1.85,
          initialMood.sunPosition[2] * 1.85
        );
        sunLight.castShadow = !isSoftwareGl;
        const shadowRes = isTouchDevice ? 512 : 1024;
        sunLight.shadow.mapSize.width = shadowRes;
        sunLight.shadow.mapSize.height = shadowRes;
        sunLight.shadow.camera.near = 10;
        sunLight.shadow.camera.far = 420;
        const d = isTouchDevice ? 62 : 92;
        sunLight.shadow.camera.left = -d;
        sunLight.shadow.camera.right = d;
        sunLight.shadow.camera.top = d;
        sunLight.shadow.camera.bottom = -d;
        sunLight.shadow.bias = -0.00045;
        sunLight.shadow.normalBias = 0.04;
        sunLight.shadow.radius = isTouchDevice ? 1.1 : 1.5;
        const shadowTexel = (2 * d) / shadowRes;
        scene.add(sunLight);
        scene.add(sunLight.target);

        const rimLight = new THREE.DirectionalLight(0xffe0ba, 0.36);
        rimLight.position.set(78, 52, -84);
        scene.add(rimLight);

        const textures = createProceduralTextures(renderer.capabilities.getMaxAnisotropy());
        const mats = createCityMaterials(textures, isSoftwareGl);
        const city = buildEfelerCity(mats, houseExteriorRef.current, { maplibreGround: true });
        scene.add(city.group);

        const vehicleRig = createVehicleModel(
          vehicleConfigRef.current,
          textures.contactShadow,
          isSoftwareGl
        );
        vehicleRig.root.scale.setScalar(VEHICLE_GEO_SCALE);
        vehicleRig.root.position.set(simRef.current.x, simRef.current.y, simRef.current.z);
        vehicleRig.root.rotation.order = 'YXZ';
        scene.add(vehicleRig.root);

        const cityAvatarRig = createCityAvatarRig(avatarConfigRef.current, textures.contactShadow);
        cityAvatarRig.root.scale.setScalar(ACTOR_GEO_SCALE);
        cityAvatarRig.root.position.set(simRef.current.x, simRef.current.y, simRef.current.z);
        cityAvatarRig.root.visible = explorationModeRef.current === 'walk';
        scene.add(cityAvatarRig.root);

        const companionRig = createCompanionWalkerRig();
        companionRig.root.scale.setScalar(ACTOR_GEO_SCALE);
        scene.add(companionRig.root);

        const sparrowMesh = new SparrowMesh(1.32 * ACTOR_GEO_SCALE);
        sparrowMesh.root.visible = explorationModeRef.current === 'sparrow';
        scene.add(sparrowMesh.root);

        const sparrowFx = new SparrowFX(city.crumbSpots);
        scene.add(sparrowFx.group);

        const sparrowController = new SparrowController(
          sparrowMesh,
          city.perches,
          city.colliders,
          sparrowFx
        );
        sparrowController.resetAt(
          simRef.current.x,
          simRef.current.z,
          simRef.current.heading + Math.PI
        );
        sparrowChaseCam.snapTo(sparrowController.position, sparrowController.yaw);

        const dustSystem = createDustParticleSystem(scene);
        const weatherSystem = createWeatherParticleSystem(scene, isTouchDevice);
        const urbanPopulator = createAydinUrbanPopulator(scene, city.colliders, isSoftwareGl);
        const streetSigns = createAydinStreetSignSystem(
          scene,
          urbanPopulator,
          renderer.capabilities.getMaxAnisotropy(),
          isSoftwareGl
        );
        const dynamicBuildings = createAydinDynamicBuildings(
          scene,
          renderer.capabilities.getMaxAnisotropy(),
          isSoftwareGl
        );
        const smartPathfinding = createSmartPathfindingOverlay(
          scene,
          renderer.capabilities.getMaxAnisotropy()
        );

        sparrowActionsRef.current = {
          chirp: () => sparrowController.triggerChirp(),
          resetAt: (x: number, z: number, yaw: number) => {
            sparrowController.resetAt(x, z, yaw);
            sparrowChaseCam.snapTo(sparrowController.position, sparrowController.yaw);
          },
        };

        streetTriggersRef.current = {
          triggerMusicians: () => {
            city.musicians.triggerZeybek();
            audioEngine.playZeybekDance(11.5);
            const s = simRef.current;
            s.zeybekTimer = 11.5;
            s.zeybekElapsed = 0;
            s.lastZeybekDipBar = -2;
            s.speed = 0;
            const dxM = city.musicians.center[0] - s.x;
            const dzM = city.musicians.center[1] - s.z;
            if (Math.hypot(dxM, dzM) > 0.25) {
              s.heading = Math.atan2(-dxM, -dzM);
            }
            callbacksRef.current.onStreetEvent('musicians');
          },
          triggerLokma: () => {
            const now = performance.now() / 1000;
            if (now - lastLokmaTime < 5) return;
            lastLokmaTime = now;
            city.lokmaStand.triggerServeEffect();
            audioEngine.playLokmaGain();
            callbacksRef.current.onStreetEvent('lokma');
          },
          triggerVendor: () => {
            city.libraryVendor.triggerBubble();
            audioEngine.playVendorCallout();
            callbacksRef.current.onStreetEvent('vendor');
          },
          triggerGuitarBand: () => {
            city.parkGuitarBand.triggerJam();
            audioEngine.playParkGuitarJam(12.0);
            callbacksRef.current.onStreetEvent('guitar_band');
          },
        };

        sandboxBridgeRef.current = {
          setToolMode: (mode) => {
            city.sandbox.setToolMode(mode);
            emitSandboxState();
          },
          selectBuilding: (id) => {
            city.sandbox.selectBuilding(id);
            emitSandboxState();
          },
          focusBuilding: (id) => {
            city.sandbox.setToolMode('buildings');
            city.sandbox.selectBuilding(id);
            const t = city.sandbox.getBuildingTransform(id);
            if (t) {
              sandboxCamRef.current.x = t.x;
              sandboxCamRef.current.z = t.z;
            }
            emitSandboxState();
          },
          rotateSelected: (deltaRad) => {
            city.sandbox.rotateSelected(deltaRad);
            emitSandboxState();
          },
          nudgeSelected: (dx, dz) => {
            city.sandbox.nudgeSelected(dx, dz);
            emitSandboxState();
          },
          spawnHouse: (spec) => {
            city.sandbox.setToolMode('buildings');
            const cam = sandboxCamRef.current;
            const id = city.sandbox.spawnCustomHouse(spec, cam.x, cam.z, 0);
            if (id) {
              audioEngine.playDiscoveryChime();
              emitSandboxState();
            }
          },
          deleteSelected: () => {
            const selId = city.sandbox.getSelectedId();
            if (selId && city.sandbox.deleteCustomHouse(selId)) {
              emitSandboxState();
            }
          },
          resetSelected: () => {
            const selId = city.sandbox.getSelectedId();
            if (selId) {
              city.sandbox.resetBuilding(selId);
              emitSandboxState();
            }
          },
          selectTree: (id) => {
            city.sandbox.selectTree(id);
            emitSandboxState();
          },
          rotateSelectedTree: (deltaRad) => {
            city.sandbox.rotateSelectedTree(deltaRad);
            emitSandboxState();
          },
          scaleSelectedTree: (deltaScale) => {
            city.sandbox.scaleSelectedTree(deltaScale);
            emitSandboxState();
          },
          nudgeSelectedTree: (dx, dz) => {
            city.sandbox.nudgeSelectedTree(dx, dz);
            emitSandboxState();
          },
          spawnTree: (kind) => {
            city.sandbox.setToolMode('trees');
            const cam = sandboxCamRef.current;
            const id = city.sandbox.spawnCustomTree(kind, cam.x, cam.z);
            if (id) {
              audioEngine.playDiscoveryChime();
              emitSandboxState();
            }
          },
          deleteSelectedTree: () => {
            if (city.sandbox.deleteSelectedTree()) {
              emitSandboxState();
            }
          },
          resetSelectedTree: () => {
            city.sandbox.resetSelectedTree();
            emitSandboxState();
          },
          selectRoad: (id) => {
            city.sandbox.selectRoad(id);
            emitSandboxState();
          },
          focusRoad: (id) => {
            city.sandbox.setToolMode('roads');
            city.sandbox.selectRoad(id, 0);
            const center = city.sandbox.getRoadCenter(id);
            if (center) {
              sandboxCamRef.current.x = center[0];
              sandboxCamRef.current.z = center[1];
            }
            emitSandboxState();
          },
          adjustRoadWidth: (delta) => {
            city.sandbox.adjustSelectedRoadWidth(delta);
            emitSandboxState();
          },
          setRoadSurface: (surface) => {
            city.sandbox.setSelectedRoadSurface(surface);
            emitSandboxState();
          },
          toggleRoadSurface: () => {
            city.sandbox.toggleSelectedRoadSurface();
            emitSandboxState();
          },
          toggleRoadCenterLine: () => {
            city.sandbox.toggleSelectedRoadCenterLine();
            emitSandboxState();
          },
          toggleRoadSidewalk: () => {
            city.sandbox.toggleSelectedRoadSidewalk();
            emitSandboxState();
          },
          setRoadCornerRadius: (radius) => {
            city.sandbox.setSelectedRoadCornerRadius(radius);
            emitSandboxState();
          },
          toggleAutoRoundCorners: () => {
            city.sandbox.setAutoRoundCorners(!city.sandbox.isAutoRoundCorners());
            emitSandboxState();
          },
          appendRoadNode: () => {
            if (city.sandbox.appendRoadNode()) {
              emitSandboxState();
            }
          },
          deleteRoadNode: () => {
            if (city.sandbox.deleteSelectedRoadNode()) {
              emitSandboxState();
            }
          },
          spawnRoad: (spec) => {
            city.sandbox.setToolMode('roads');
            const cam = sandboxCamRef.current;
            const id = city.sandbox.spawnCustomRoad(spec, cam.x, cam.z);
            if (id) {
              audioEngine.playDiscoveryChime();
              emitSandboxState();
            }
          },
          deleteSelectedRoad: () => {
            if (city.sandbox.deleteSelectedRoad()) {
              emitSandboxState();
            }
          },
          resetSelectedRoad: () => {
            city.sandbox.resetSelectedRoad();
            emitSandboxState();
          },
          resetAll: () => {
            city.sandbox.resetAll();
            emitSandboxState();
          },
          undo: () => {
            if (city.sandbox.undo()) {
              emitSandboxState();
            }
          },
          toggleGridSnap: () => {
            city.sandbox.setGridSnap(!city.sandbox.isGridSnap());
            emitSandboxState();
          },
          getLandmarkPosition: (landmarkId) => city.sandbox.getLandmarkPosition(landmarkId),
        };

        return {
          renderer,
          scene,
          mapCamera,
          envRT,
          textures,
          mats,
          city,
          sunLight,
          hemiLight,
          rimLight,
          shadowTexel,
          vehicleRig,
          cityAvatarRig,
          companionRig,
          sparrowMesh,
          sparrowFx,
          sparrowController,
          dustSystem,
          weatherSystem,
          urbanPopulator,
          streetSigns,
          dynamicBuildings,
          smartPathfinding,
          hasRenderedMatrix: false,
          lastBufW: gl.drawingBufferWidth,
          lastBufH: gl.drawingBufferHeight,
        };
      };

      const customLayer: CustomLayerInterface = {
        id: CUSTOM_LAYER_ID,
        type: 'custom',
        renderingMode: '3d',
        onAdd(mapInstance: MapLibreMap, gl: WebGL2RenderingContext) {
          rt = buildThreeRuntime(mapInstance, gl);
          emitSandboxState();
        },
        render(gl: WebGL2RenderingContext, options: CustomRenderMethodInput) {
          if (!rt || disposed) return;

          // 1. Compose MapLibre Mercator MVP * Aydın meter-to-Mercator model matrix
          const rawMvp = options.defaultProjectionData.mainMatrix as unknown as ArrayLike<number>;
          _totalMvp.fromArray(rawMvp).multiply(MAPLIBRE_MODEL_MATRIX);
          _totalMvpInverse.copy(_totalMvp).invert();

          // 2. Factor camera translation out of projection so PBR view vectors & speculars use real eye position
          // Column 2 of MVP^-1 equals V^-1 * P^-1 * (0,0,1,0)^T = (eyeX, eyeY, eyeZ, 1) / B
          const invE = _totalMvpInverse.elements;
          const invW = invE[11];
          const hasEye = Math.abs(invW) > 1e-9;
          const camX = hasEye ? invE[8] / invW : _lookCurrent.x;
          const camY = hasEye ? invE[9] / invW : 120;
          const camZ = hasEye ? invE[10] / invW : _lookCurrent.z;

          rt.mapCamera.matrixWorld.makeTranslation(camX, camY, camZ);
          rt.mapCamera.matrixWorldInverse.makeTranslation(-camX, -camY, -camZ);
          rt.mapCamera.projectionMatrix.copy(_totalMvp).multiply(rt.mapCamera.matrixWorld);
          rt.mapCamera.projectionMatrixInverse.copy(rt.mapCamera.projectionMatrix).invert();
          rt.hasRenderedMatrix = true;

          // 3. Render Three.js 3D scene cleanly over MapLibre vector tiles
          const bw = gl.drawingBufferWidth;
          const bh = gl.drawingBufferHeight;
          if (bw > 0 && bh > 0 && (bw !== rt.lastBufW || bh !== rt.lastBufH)) {
            rt.lastBufW = bw;
            rt.lastBufH = bh;
            rt.renderer.setDrawingBufferSize(bw, bh, 1);
          }
          const prevFbo = gl.getParameter(gl.FRAMEBUFFER_BINDING);
          rt.renderer.resetState();
          rt.renderer.render(rt.scene, rt.mapCamera);
          if (prevFbo) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, prevFbo);
          }
          rt.renderer.resetState();
        },
        onRemove() {
          // Resources disposed in effect cleanup
        },
      };

      let urbanIngestTimer: number | null = null;
      const scheduleUrbanIngest = () => {
        if (disposed || !rt) return;
        if (urbanIngestTimer !== null) return;
        urbanIngestTimer = window.setTimeout(() => {
          urbanIngestTimer = null;
          if (!disposed && rt) {
            rt.urbanPopulator.ingestFromMap(map);
            rt.streetSigns.ingestFromMap(map);
            rt.streetSigns.reconcileAgainstObstacles();
            rt.dynamicBuildings.ingestFromMap(map);
            rt.smartPathfinding.ingestFromMap(map);
          }
        }, 360);
      };

      const onMapSourceData = (e: { sourceId?: string; isSourceLoaded?: boolean }) => {
        if (e.sourceId === 'openmaptiles' && e.isSourceLoaded) {
          scheduleUrbanIngest();
        }
      };

      map.on('idle', scheduleUrbanIngest);
      map.on('sourcedata', onMapSourceData);

      const attachCustomLayer = () => {
        if (disposed) return;
        installGroundTextureLayers(map);
        if (!map.getLayer(CUSTOM_LAYER_ID)) {
          map.addLayer(customLayer);
        }
        scheduleUrbanIngest();
      };

      if (map.isStyleLoaded()) {
        attachCustomLayer();
      } else {
        map.once('style.load', attachCustomLayer);
      }

      let mapLightAccum = 0.5;
      let lastMapLightKey = '';

      // Raycasting helper backed by the exact MapLibre CustomLayer MVP inverse
      const raycaster = new THREE.Raycaster();
      let lastMoveRaycast = 0;
      let lastSandboxEmit = 0;
      let lastSandboxRoadWarn = false;
      let activeDragPointerId: number | null = null;
      let sandboxDragPointerId: number | null = null;
      let sandboxDragBuildingId: string | null = null;
      let sandboxDragTreeId: string | null = null;
      let sandboxDragRoad: { roadId: string; nodeIndex: number } | null = null;
      let sandboxPanPointerId: number | null = null;
      let sandboxRotatePointerId: number | null = null;
      let lastDragX = 0;
      let lastDragY = 0;
      let pointerDragDist = 0;
      let pinchStartDist = 0;
      let pinchStartZoom = 1;

      const updatePointerAndRay = (clientX: number, clientY: number): boolean => {
        if (!rt || !rt.hasRenderedMatrix) return false;
        const rect = canvasEl.getBoundingClientRect();
        _pointerVec.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
        _pointerVec.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
        _rayNear.set(_pointerVec.x, _pointerVec.y, -1).applyMatrix4(_totalMvpInverse);
        _rayFar.set(_pointerVec.x, _pointerVec.y, 1).applyMatrix4(_totalMvpInverse);
        raycaster.ray.origin.copy(_rayNear);
        raycaster.ray.direction.subVectors(_rayFar, _rayNear).normalize();
        return true;
      };

      const raycastTerrainPoint = (clientX: number, clientY: number): THREE.Vector3 | null => {
        if (!updatePointerAndRay(clientX, clientY)) return null;
        _sbGroundPlane.constant = 0;
        if (!raycaster.ray.intersectPlane(_sbGroundPlane, _sbPlaneHit)) return null;
        return _sbPlaneHit;
      };

      const pickHoveredTreeSlot = () => {
        if (!rt) return null;
        const targets = rt.city.sandbox.getTreeRaycastTargets();
        if (targets.length === 0) return null;
        const hits = raycaster.intersectObjects(targets, false);
        for (let i = 0; i < hits.length; i++) {
          const h = hits[i];
          if (!h.object.visible || typeof h.instanceId !== 'number') continue;
          const kind = h.object.userData.sandboxTreeKind as SandboxTreeKind | undefined;
          if (!kind) continue;
          const slot = rt.city.sandbox.getTreeByInstance(kind, h.instanceId);
          if (slot && !slot.deleted) return slot;
        }
        return null;
      };

      const onContextMenu = (e: MouseEvent) => {
        if (sandboxModeRef.current && phaseRef.current === 'playing') {
          e.preventDefault();
        }
      };

      const onPointerDown = (e: PointerEvent) => {
        if (phaseRef.current !== 'playing' || pinchStartDist > 0) return;

        if (sandboxModeRef.current && rt) {
          lastDragX = e.clientX;
          lastDragY = e.clientY;
          pointerDragDist = 0;

          if (e.button === 2) {
            sandboxRotatePointerId = e.pointerId;
            canvasEl.style.cursor = 'ew-resize';
            return;
          }

          if (sandboxDragPointerId !== null || sandboxPanPointerId !== null) return;

          const activeTool = rt.city.sandbox.getToolMode();
          if (updatePointerAndRay(e.clientX, e.clientY)) {
            if (activeTool === 'buildings') {
              const hits = raycaster.intersectObjects(rt.city.sandbox.hitProxies, false);
              if (hits.length > 0) {
                const bId = hits[0].object.userData.sandboxBuildingId as string | undefined;
                if (bId) {
                  const tr = rt.city.sandbox.getBuildingTransform(bId);
                  rt.city.sandbox.beginDrag(bId);
                  sandboxDragBuildingId = bId;
                  sandboxDragPointerId = e.pointerId;
                  if (tr) {
                    _sbGroundPlane.constant = -getTerrainHeightAt(tr.x, tr.z);
                    if (raycaster.ray.intersectPlane(_sbGroundPlane, _sbPlaneHit)) {
                      _sbDragOffset.set(tr.x - _sbPlaneHit.x, tr.z - _sbPlaneHit.z);
                    } else {
                      _sbDragOffset.set(0, 0);
                    }
                  } else {
                    _sbDragOffset.set(0, 0);
                  }
                  try {
                    canvasEl.setPointerCapture(e.pointerId);
                  } catch {
                    // Ignore synthetic pointer events
                  }
                  canvasEl.style.cursor = 'grabbing';
                  lastSandboxRoadWarn = false;
                  emitSandboxState();
                  return;
                }
              }
            } else if (activeTool === 'trees') {
              const treeSlot = pickHoveredTreeSlot();
              if (treeSlot) {
                rt.city.sandbox.beginTreeDrag(treeSlot.id);
                sandboxDragTreeId = treeSlot.id;
                sandboxDragPointerId = e.pointerId;
                _sbGroundPlane.constant = -getTerrainHeightAt(treeSlot.x, treeSlot.z);
                if (raycaster.ray.intersectPlane(_sbGroundPlane, _sbPlaneHit)) {
                  _sbDragOffset.set(treeSlot.x - _sbPlaneHit.x, treeSlot.z - _sbPlaneHit.z);
                } else {
                  _sbDragOffset.set(0, 0);
                }
                try {
                  canvasEl.setPointerCapture(e.pointerId);
                } catch {
                  // Ignore synthetic pointer events
                }
                canvasEl.style.cursor = 'grabbing';
                lastSandboxRoadWarn = false;
                emitSandboxState();
                return;
              }
            } else if (activeTool === 'roads') {
              const handleHits = raycaster.intersectObjects(
                rt.city.sandbox.getRoadHandleTargets(),
                false
              );
              if (handleHits.length > 0) {
                const ud = handleHits[0].object.userData as {
                  sandboxRoadHandleType?: 'vertex' | 'midpoint';
                  roadId?: string;
                  nodeIndex?: number;
                };
                if (ud.roadId && typeof ud.nodeIndex === 'number') {
                  let targetIdx: number | null = null;
                  if (ud.sandboxRoadHandleType === 'vertex') {
                    if (rt.city.sandbox.beginRoadNodeDrag(ud.roadId, ud.nodeIndex)) {
                      targetIdx = ud.nodeIndex;
                    }
                  } else if (ud.sandboxRoadHandleType === 'midpoint') {
                    targetIdx = rt.city.sandbox.insertRoadNodeAndBeginDrag(
                      ud.roadId,
                      ud.nodeIndex
                    );
                  }
                  if (targetIdx !== null) {
                    const nodePos = rt.city.sandbox.getRoadNodePosition(ud.roadId, targetIdx);
                    sandboxDragRoad = { roadId: ud.roadId, nodeIndex: targetIdx };
                    sandboxDragPointerId = e.pointerId;
                    if (nodePos) {
                      _sbGroundPlane.constant = -getTerrainHeightAt(nodePos[0], nodePos[1]);
                      if (raycaster.ray.intersectPlane(_sbGroundPlane, _sbPlaneHit)) {
                        _sbDragOffset.set(nodePos[0] - _sbPlaneHit.x, nodePos[1] - _sbPlaneHit.z);
                      } else {
                        _sbDragOffset.set(0, 0);
                      }
                    } else {
                      _sbDragOffset.set(0, 0);
                    }
                    try {
                      canvasEl.setPointerCapture(e.pointerId);
                    } catch {
                      // Ignore synthetic pointer events
                    }
                    canvasEl.style.cursor = 'grabbing';
                    emitSandboxState();
                    return;
                  }
                }
              }
            }
          }

          sandboxPanPointerId = e.pointerId;
          canvasEl.style.cursor = 'move';
          return;
        }

        if (activeDragPointerId !== null) return;
        activeDragPointerId = e.pointerId;
        lastDragX = e.clientX;
        lastDragY = e.clientY;
        pointerDragDist = 0;
      };

      const onPointerMove = (e: PointerEvent) => {
        if (phaseRef.current !== 'playing') return;

        if (sandboxModeRef.current && rt) {
          if (sandboxDragBuildingId && sandboxDragPointerId === e.pointerId && pinchStartDist === 0) {
            if (
              updatePointerAndRay(e.clientX, e.clientY) &&
              raycaster.ray.intersectPlane(_sbGroundPlane, _sbPlaneHit)
            ) {
              const tr = rt.city.sandbox.getBuildingTransform(sandboxDragBuildingId);
              const roadWarn = rt.city.sandbox.moveBuildingLive(
                sandboxDragBuildingId,
                _sbPlaneHit.x + _sbDragOffset.x,
                _sbPlaneHit.z + _sbDragOffset.y,
                tr ? tr.rotY : 0,
                0.75
              );
              const now = performance.now();
              if (roadWarn !== lastSandboxRoadWarn || now - lastSandboxEmit > 80) {
                lastSandboxRoadWarn = roadWarn;
                lastSandboxEmit = now;
                emitSandboxState();
              }
            }
            return;
          }

          if (sandboxDragTreeId && sandboxDragPointerId === e.pointerId && pinchStartDist === 0) {
            if (
              updatePointerAndRay(e.clientX, e.clientY) &&
              raycaster.ray.intersectPlane(_sbGroundPlane, _sbPlaneHit)
            ) {
              const roadWarn = rt.city.sandbox.moveTreeLive(
                sandboxDragTreeId,
                _sbPlaneHit.x + _sbDragOffset.x,
                _sbPlaneHit.z + _sbDragOffset.y,
                0.65
              );
              const now = performance.now();
              if (roadWarn !== lastSandboxRoadWarn || now - lastSandboxEmit > 80) {
                lastSandboxRoadWarn = roadWarn;
                lastSandboxEmit = now;
                emitSandboxState();
              }
            }
            return;
          }

          if (sandboxDragRoad && sandboxDragPointerId === e.pointerId && pinchStartDist === 0) {
            if (
              updatePointerAndRay(e.clientX, e.clientY) &&
              raycaster.ray.intersectPlane(_sbGroundPlane, _sbPlaneHit)
            ) {
              rt.city.sandbox.moveRoadNodeLive(
                sandboxDragRoad.roadId,
                sandboxDragRoad.nodeIndex,
                _sbPlaneHit.x + _sbDragOffset.x,
                _sbPlaneHit.z + _sbDragOffset.y
              );
              const now = performance.now();
              if (now - lastSandboxEmit > 90) {
                lastSandboxEmit = now;
                emitSandboxState();
              }
            }
            return;
          }

          if (sandboxRotatePointerId === e.pointerId && pinchStartDist === 0) {
            const dx = e.clientX - lastDragX;
            lastDragX = e.clientX;
            lastDragY = e.clientY;
            sandboxCamRef.current.yaw -= dx * 0.006;
            return;
          }

          if (sandboxPanPointerId === e.pointerId && pinchStartDist === 0) {
            const dx = e.clientX - lastDragX;
            const dy = e.clientY - lastDragY;
            lastDragX = e.clientX;
            lastDragY = e.clientY;
            pointerDragDist += Math.hypot(dx, dy);

            const metersPerPx =
              (0.45 / Math.max(0.35, sandboxCamRef.current.zoom)) *
              Math.pow(2, 17.0 - map.getZoom());
            const bearingRad = (map.getBearing() * Math.PI) / 180;
            const rightX = Math.cos(bearingRad);
            const rightZ = Math.sin(bearingRad);
            const upX = Math.sin(bearingRad);
            const upZ = -Math.cos(bearingRad);

            sandboxCamRef.current.x = THREE.MathUtils.clamp(
              sandboxCamRef.current.x + (-dx * rightX + dy * 1.45 * upX) * metersPerPx,
              AYDIN_WORLD_BOUNDS.minX,
              AYDIN_WORLD_BOUNDS.maxX
            );
            sandboxCamRef.current.z = THREE.MathUtils.clamp(
              sandboxCamRef.current.z + (-dx * rightZ + dy * 1.45 * upZ) * metersPerPx,
              AYDIN_WORLD_BOUNDS.minZ,
              AYDIN_WORLD_BOUNDS.maxZ
            );
            return;
          }

          if (e.pointerType === 'touch') return;
          const now = performance.now();
          if (now - lastMoveRaycast < 55) return;
          lastMoveRaycast = now;
          if (!updatePointerAndRay(e.clientX, e.clientY)) return;

          const activeTool = rt.city.sandbox.getToolMode();
          if (activeTool === 'buildings') {
            const hits = raycaster.intersectObjects(rt.city.sandbox.hitProxies, false);
            const hitId =
              hits.length > 0
                ? ((hits[0].object.userData.sandboxBuildingId as string | undefined) ?? null)
                : null;
            rt.city.sandbox.setHoveredBuilding(hitId);
            canvasEl.style.cursor = hitId ? 'grab' : 'default';
          } else if (activeTool === 'trees') {
            const slot = pickHoveredTreeSlot();
            rt.city.sandbox.setHoveredTree(slot ? slot.id : null);
            canvasEl.style.cursor = slot ? 'grab' : 'default';
          } else {
            const handleHits = raycaster.intersectObjects(
              rt.city.sandbox.getRoadHandleTargets(),
              false
            );
            if (handleHits.length > 0) {
              const t = handleHits[0].object.userData.sandboxRoadHandleType;
              canvasEl.style.cursor = t === 'midpoint' ? 'copy' : 'grab';
            } else {
              canvasEl.style.cursor = 'pointer';
            }
          }
          return;
        }

        if (activeDragPointerId === e.pointerId && pinchStartDist === 0) {
          const dx = e.clientX - lastDragX;
          const dy = e.clientY - lastDragY;
          lastDragX = e.clientX;
          lastDragY = e.clientY;
          pointerDragDist += Math.hypot(dx, dy);
          if (cameraPresetRef.current === 'first_person') {
            simRef.current.fpYaw = THREE.MathUtils.clamp(
              simRef.current.fpYaw - dx * 0.0055,
              -2.1,
              2.1
            );
            simRef.current.fpPitch = THREE.MathUtils.clamp(
              simRef.current.fpPitch - dy * 0.0045,
              -0.52,
              0.45
            );
          } else if (explorationModeRef.current !== 'sparrow') {
            if (cameraPresetRef.current === 'perspective') {
              simRef.current.isoYawOffset += dx * 0.0052;
            } else {
              simRef.current.isoYawOffset -= dx * 0.0052;
            }
          }
        }
        if (e.pointerType === 'touch' || !rt) return;
        const now = performance.now();
        if (now - lastMoveRaycast < 65) return;
        lastMoveRaycast = now;
        if (!updatePointerAndRay(e.clientX, e.clientY)) return;
        const hits = raycaster.intersectObjects(rt.city.interactiveClickables, false);
        canvasEl.style.cursor = hits.length > 0 ? 'pointer' : 'default';
      };

      const onPointerUp = (e: PointerEvent) => {
        if (sandboxDragPointerId === e.pointerId && rt) {
          try {
            canvasEl.releasePointerCapture(e.pointerId);
          } catch {
            // Ignore
          }
          sandboxDragPointerId = null;
          if (sandboxDragBuildingId) {
            const endedId = sandboxDragBuildingId;
            sandboxDragBuildingId = null;
            rt.city.sandbox.endDrag(endedId);
          } else if (sandboxDragTreeId) {
            const endedTreeId = sandboxDragTreeId;
            sandboxDragTreeId = null;
            rt.city.sandbox.endTreeDrag(endedTreeId);
          } else if (sandboxDragRoad) {
            sandboxDragRoad = null;
            rt.city.sandbox.endRoadNodeDrag();
          }
          canvasEl.style.cursor = sandboxModeRef.current ? 'grab' : 'default';
          emitSandboxState();
        }
        if (sandboxPanPointerId === e.pointerId && rt) {
          sandboxPanPointerId = null;
          if (sandboxModeRef.current && pointerDragDist <= 6) {
            const activeTool = rt.city.sandbox.getToolMode();
            if (activeTool === 'buildings') {
              rt.city.sandbox.selectBuilding(null);
            } else if (activeTool === 'trees') {
              rt.city.sandbox.selectTree(null);
            } else if (activeTool === 'roads') {
              const hitPt = raycastTerrainPoint(e.clientX, e.clientY);
              if (hitPt) {
                rt.city.sandbox.pickRoadAt(hitPt.x, hitPt.z);
              } else {
                rt.city.sandbox.selectRoad(null);
              }
            }
            emitSandboxState();
          }
          canvasEl.style.cursor = 'default';
        }
        if (sandboxRotatePointerId === e.pointerId) {
          sandboxRotatePointerId = null;
          canvasEl.style.cursor = 'default';
        }
        if (activeDragPointerId === e.pointerId) {
          activeDragPointerId = null;
        }
      };

      const onPointerClick = (e: MouseEvent) => {
        if (phaseRef.current !== 'playing' || sandboxModeRef.current || !rt) return;
        if (pointerDragDist > 8) return;
        if (!updatePointerAndRay(e.clientX, e.clientY)) return;
        const hits = raycaster.intersectObjects(rt.city.interactiveClickables, false);
        if (hits.length > 0) {
          const ud = hits[0].object.userData;
          if (ud.npcId) {
            const npc = BUILDING_NPCS.find((n) => n.id === ud.npcId);
            if (npc) {
              audioEngine.playDiscoveryChime();
              callbacksRef.current.onInteractNpc(npc);
              return;
            }
          }
          if (streetTriggersRef.current) {
            const type = ud.interactionType as StreetInteractionType;
            if (type === 'musicians') streetTriggersRef.current.triggerMusicians();
            else if (type === 'lokma') streetTriggersRef.current.triggerLokma();
            else if (type === 'vendor') streetTriggersRef.current.triggerVendor();
            else if (type === 'guitar_band') streetTriggersRef.current.triggerGuitarBand();
          }
        }
      };

      canvasEl.addEventListener('contextmenu', onContextMenu);
      canvasEl.addEventListener('pointerdown', onPointerDown);
      canvasEl.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);
      canvasEl.addEventListener('click', onPointerClick);

      const heldKeys = new Set<string>();
      let flapQueued = false;
      let chirpQueued = false;
      let peckQueued = false;
      let prevTouchFlap = false;
      let prevMode: ExplorationMode = explorationModeRef.current;
      let prevCamPreset: CameraPreset = cameraPresetRef.current;
      let prevSandboxMode = false;

      const onKeyDown = (e: KeyboardEvent) => {
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
          if (phaseRef.current === 'playing') e.preventDefault();
        }
        const wasDown = heldKeys.has(e.code);
        heldKeys.add(e.code);

        if (phaseRef.current !== 'playing') return;

        if (sandboxModeRef.current && rt) {
          if (!wasDown) {
            const activeTool = rt.city.sandbox.getToolMode();
            if (e.code === 'Digit1') {
              rt.city.sandbox.setToolMode('buildings');
              emitSandboxState();
            } else if (e.code === 'Digit2') {
              rt.city.sandbox.setToolMode('trees');
              emitSandboxState();
            } else if (e.code === 'Digit3') {
              rt.city.sandbox.setToolMode('roads');
              emitSandboxState();
            } else if (e.code === 'KeyR') {
              const delta = e.shiftKey ? -Math.PI / 4 : Math.PI / 4;
              if (activeTool === 'buildings') {
                rt.city.sandbox.rotateSelected(delta);
              } else if (activeTool === 'trees') {
                rt.city.sandbox.rotateSelectedTree(delta);
              }
              emitSandboxState();
            } else if (e.code === 'Equal' || e.code === 'NumpadAdd') {
              if (activeTool === 'trees') {
                rt.city.sandbox.scaleSelectedTree(0.15);
                emitSandboxState();
              } else if (activeTool === 'roads') {
                rt.city.sandbox.adjustSelectedRoadWidth(0.8);
                emitSandboxState();
              }
            } else if (e.code === 'Minus' || e.code === 'NumpadSubtract') {
              if (activeTool === 'trees') {
                rt.city.sandbox.scaleSelectedTree(-0.15);
                emitSandboxState();
              } else if (activeTool === 'roads') {
                rt.city.sandbox.adjustSelectedRoadWidth(-0.8);
                emitSandboxState();
              }
            } else if (e.code === 'KeyG') {
              rt.city.sandbox.setGridSnap(!rt.city.sandbox.isGridSnap());
              emitSandboxState();
            } else if (e.code === 'Delete' || e.code === 'Backspace') {
              if (activeTool === 'buildings') {
                const selId = rt.city.sandbox.getSelectedId();
                if (selId && rt.city.sandbox.deleteCustomHouse(selId)) {
                  e.preventDefault();
                  emitSandboxState();
                }
              } else if (activeTool === 'trees') {
                if (rt.city.sandbox.deleteSelectedTree()) {
                  e.preventDefault();
                  emitSandboxState();
                }
              } else if (activeTool === 'roads') {
                if (
                  rt.city.sandbox.deleteSelectedRoadNode() ||
                  rt.city.sandbox.deleteSelectedRoad()
                ) {
                  e.preventDefault();
                  emitSandboxState();
                }
              }
            } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
              e.preventDefault();
              if (rt.city.sandbox.undo()) {
                emitSandboxState();
              }
            }
          }
          return;
        }

        if (!wasDown) {
          if (e.code === 'Space') {
            if (explorationModeRef.current === 'sparrow') {
              flapQueued = true;
            } else {
              audioEngine.playHorn(vehicleConfigRef.current.type);
            }
          } else if (e.code === 'KeyQ') {
            chirpQueued = true;
          } else if (e.code === 'KeyE') {
            if (explorationModeRef.current === 'sparrow') {
              peckQueued = true;
            }
            performDiscover();
          }
        }
      };
      const onKeyUp = (e: KeyboardEvent) => {
        heldKeys.delete(e.code);
      };
      const onWindowBlur = () => {
        heldKeys.clear();
        touchInputRef.current.forward = false;
        touchInputRef.current.backward = false;
        touchInputRef.current.left = false;
        touchInputRef.current.right = false;
        touchInputRef.current.flap = false;
        touchInputRef.current.dive = false;
      };
      const onWheel = (e: WheelEvent) => {
        if (phaseRef.current !== 'playing') return;
        if (sandboxModeRef.current) {
          sandboxCamRef.current.zoom = THREE.MathUtils.clamp(
            sandboxCamRef.current.zoom - e.deltaY * 0.0008,
            0.35,
            2.4
          );
          return;
        }
        simRef.current.zoomFactor = THREE.MathUtils.clamp(
          simRef.current.zoomFactor - e.deltaY * 0.0008,
          0.55,
          2.4
        );
      };

      const getTouchDist = (t1: Touch, t2: Touch) =>
        Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);

      const onTouchStart = (e: TouchEvent) => {
        if (phaseRef.current !== 'playing') return;
        if (e.touches.length === 2) {
          activeDragPointerId = null;
          sandboxPanPointerId = null;
          pinchStartDist = getTouchDist(e.touches[0], e.touches[1]);
          pinchStartZoom = sandboxModeRef.current
            ? sandboxCamRef.current.zoom
            : simRef.current.zoomFactor;
        }
      };
      const onTouchMove = (e: TouchEvent) => {
        if (phaseRef.current !== 'playing') return;
        if (e.touches.length === 2 && pinchStartDist > 10) {
          e.preventDefault();
          const dist = getTouchDist(e.touches[0], e.touches[1]);
          const ratio = dist / pinchStartDist;
          if (sandboxModeRef.current) {
            sandboxCamRef.current.zoom = THREE.MathUtils.clamp(pinchStartZoom * ratio, 0.35, 2.4);
          } else {
            simRef.current.zoomFactor = THREE.MathUtils.clamp(pinchStartZoom * ratio, 0.55, 2.4);
          }
        }
      };
      const onTouchEnd = (e: TouchEvent) => {
        if (e.touches.length < 2) {
          pinchStartDist = 0;
        }
      };

      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      window.addEventListener('blur', onWindowBlur);
      canvasEl.addEventListener('wheel', onWheel, { passive: true });
      canvasEl.addEventListener('touchstart', onTouchStart, { passive: true });
      canvasEl.addEventListener('touchmove', onTouchMove, { passive: false });
      canvasEl.addEventListener('touchend', onTouchEnd, { passive: true });
      canvasEl.addEventListener('touchcancel', onTouchEnd, { passive: true });

      const onResize = () => {
        map.resize();
      };
      window.addEventListener('resize', onResize);

      const clock = new THREE.Clock();
      const mapCamState = createMapCameraSmoothState(simRef.current.x, simRef.current.z);
      const atmosState = createAtmosphereRuntimeState(
        timeOfDayRef.current,
        seasonRef.current,
        weatherRef.current
      );
      let hudAccum = 0;

      const tick = () => {
        if (disposed) return;
        const rawDt = clock.getDelta();
        const dt = Math.min(rawDt, 0.05);
        const elapsed = clock.elapsedTime;

        if (!rt) {
          frameId = requestAnimationFrame(tick);
          return;
        }

        const {
          scene,
          renderer,
          city,
          mats,
          textures,
          sunLight,
          hemiLight,
          rimLight,
          shadowTexel,
          cityAvatarRig,
          companionRig,
          sparrowMesh,
          sparrowFx,
          sparrowController,
          dustSystem,
          weatherSystem,
        } = rt;

        if (simRef.current.rebuildVehicleRequested) {
          simRef.current.rebuildVehicleRequested = false;
          scene.remove(rt.vehicleRig.root);
          rt.vehicleRig.dispose();
          rt.vehicleRig = createVehicleModel(
            vehicleConfigRef.current,
            textures.contactShadow,
            isSoftwareGl
          );
          rt.vehicleRig.root.scale.setScalar(VEHICLE_GEO_SCALE);
          rt.vehicleRig.root.position.set(simRef.current.x, simRef.current.y, simRef.current.z);
          rt.vehicleRig.root.rotation.order = 'YXZ';
          rt.vehicleRig.root.rotation.y = simRef.current.heading;
          rt.vehicleRig.root.rotation.x = simRef.current.pitch;
          scene.add(rt.vehicleRig.root);
        }

        if (simRef.current.updateAvatarConfigRequested) {
          simRef.current.updateAvatarConfigRequested = false;
          cityAvatarRig.applyConfig(avatarConfigRef.current);
        }

        if (simRef.current.rebuildHomeRequested) {
          simRef.current.rebuildHomeRequested = false;
          city.updatePlayerHomeExterior(houseExteriorRef.current);
        }

        const { frostFactor, wetFactor, windStrength, goldenWarmth, nightMix } =
          updateAtmosphereAndLighting({
            dt,
            state: atmosState,
            phase: phaseRef.current,
            season: seasonRef.current,
            weather: weatherRef.current,
            autoAtmosphere: autoAtmosphereRef.current,
            manualTargetPhaseRef,
            lastAutoSyncedTodRef,
            onAutoTimeSync: callbacksRef.current.onAutoTimeSync,
            onAutoWeatherSync: callbacksRef.current.onAutoWeatherSync,
            scene,
            renderer,
            sunLight,
            hemiLight,
            rimLight,
            mats,
            vehicleRig: rt.vehicleRig,
          });

        city.update(dt, elapsed, _lookCurrent.x, _lookCurrent.z);
        city.figTree.update(
          dt,
          coinsRef.current,
          elapsed,
          seasonRef.current,
          frostFactor,
          windStrength
        );
        city.updateAtmosphere(dt, elapsed, {
          season: seasonRef.current,
          frostFactor,
          wetFactor,
          windStrength,
          lookX: _lookCurrent.x,
          lookZ: _lookCurrent.z,
        });

        const liveLampLevel = Math.max(
          atmosState.sampledSolar.lampLevel,
          atmosState.weatherWeights.storm * 0.85 + atmosState.weatherWeights.rain * 0.55
        );
        rt.urbanPopulator.update({
          dt,
          elapsed,
          lookX: _lookCurrent.x,
          lookZ: _lookCurrent.z,
          season: seasonRef.current,
          frostFactor,
          lampLevel: liveLampLevel,
          goldenWarmth,
          nightMix,
        });
        rt.dynamicBuildings.update({
          dt,
          elapsed,
          focusX: _lookCurrent.x,
          focusZ: _lookCurrent.z,
          lampLevel: liveLampLevel,
          goldenWarmth,
          nightMix,
        });

        // Smoothly sync MapLibre 3D building extrusion sunlight with Golden Hour & Evening
        mapLightAccum += dt;
        if (mapLightAccum >= 0.45 && map.isStyleLoaded()) {
          mapLightAccum = 0;
          const gKey = Math.round(goldenWarmth * 12);
          const nKey = Math.round(nightMix * 12);
          const lightKey = `${gKey}|${nKey}`;
          if (lightKey !== lastMapLightKey) {
            lastMapLightKey = lightKey;
            const r = Math.round(
              THREE.MathUtils.lerp(THREE.MathUtils.lerp(255, 255, goldenWarmth), 146, nightMix)
            );
            const g = Math.round(
              THREE.MathUtils.lerp(THREE.MathUtils.lerp(244, 210, goldenWarmth), 160, nightMix)
            );
            const b = Math.round(
              THREE.MathUtils.lerp(THREE.MathUtils.lerp(223, 165, goldenWarmth), 204, nightMix)
            );
            const intensity = THREE.MathUtils.clamp(
              0.44 + goldenWarmth * 0.14 - nightMix * 0.18,
              0.22,
              0.62
            );
            const polar = THREE.MathUtils.clamp(42 + goldenWarmth * 24 + nightMix * 12, 24, 72);
            map.setLight({
              anchor: 'map',
              color: `rgb(${r}, ${g}, ${b})`,
              intensity,
              position: [1.25, 205 + goldenWarmth * 35, polar],
            });
          }
        }
        city.pedestrians.update(dt, elapsed, _lookCurrent.x, _lookCurrent.z);
        city.trafficLights.update(elapsed);
        city.musicians.update(dt, elapsed, _lookCurrent.x, _lookCurrent.z);
        city.libraryVendor.update(dt, elapsed, _lookCurrent.x, _lookCurrent.z);
        city.lokmaStand.update(dt, elapsed, _lookCurrent.x, _lookCurrent.z);
        city.parkGuitarBand.update(dt, elapsed, _lookCurrent.x, _lookCurrent.z);
        city.buildingNpcs.update(
          dt,
          elapsed,
          _lookCurrent.x,
          _lookCurrent.z,
          activeErrandRef.current?.id ?? null,
          completedErrandIdsRef.current
        );

        const bubbleNow = city.libraryVendor.isBubbleVisible();
        if (bubbleNow && !prevVendorBubble && phaseRef.current === 'playing') {
          if (
            Math.hypot(
              simRef.current.x - city.libraryVendor.vendorPos[0],
              simRef.current.z - city.libraryVendor.vendorPos[1]
            ) < 85
          ) {
            audioEngine.playVendorCallout();
          }
        }
        prevVendorBubble = bubbleNow;

        const sim = simRef.current;
        const vType = vehicleConfigRef.current.type;
        const curMode = explorationModeRef.current;
        const isWalking = curMode === 'walk';
        const isSparrow = curMode === 'sparrow';
        const isFirstPerson =
          cameraPresetRef.current === 'first_person' && phaseRef.current !== 'title';

        if (isSparrow && prevMode !== 'sparrow') {
          sparrowController.resetAt(sim.x, sim.z, sim.heading + Math.PI);
          sparrowChaseCam.snapTo(sparrowController.position, sparrowController.yaw);
        } else if (!isSparrow && prevMode === 'sparrow') {
          sim.x = THREE.MathUtils.clamp(
            sparrowController.position.x,
            AYDIN_WORLD_BOUNDS.minX,
            AYDIN_WORLD_BOUNDS.maxX
          );
          sim.z = THREE.MathUtils.clamp(
            sparrowController.position.z,
            AYDIN_WORLD_BOUNDS.minZ,
            AYDIN_WORLD_BOUNDS.maxZ
          );
          sim.y = getWalkableSurfaceHeightAt(sim.x, sim.z);
          sim.heading = sparrowController.yaw + Math.PI;
          sim.speed = 0;
        }
        prevMode = curMode;

        if (cameraPresetRef.current === 'perspective' && prevCamPreset !== 'perspective') {
          if (isSparrow) {
            sparrowChaseCam.snapTo(sparrowController.position, sparrowController.yaw, false);
          } else {
            _chaseTarget.set(sim.x, sim.y, sim.z);
            sparrowChaseCam.snapTo(_chaseTarget, sim.heading + Math.PI, !isWalking);
          }
        }
        prevCamPreset = cameraPresetRef.current;

        if (sim.treatTimer > 0) {
          sim.treatTimer -= dt;
          if (sim.treatTimer <= 0) {
            sim.heldTreat = 'none';
            sim.treatDirty = true;
          }
        }
        if (sim.treatDirty) {
          sim.treatDirty = false;
          cityAvatarRig.setTreat(sim.heldTreat);
        }

        sparrowFx.update(
          dt,
          elapsed,
          goldenWarmth,
          nightMix,
          atmosState.weatherWeights.storm
        );

        const touchFlapNow = Boolean(touchInputRef.current.flap);
        const touchFlapRising = touchFlapNow && !prevTouchFlap;
        prevTouchFlap = touchFlapNow;

        if (sim.zeybekTimer > 0) {
          sim.zeybekTimer = Math.max(0, sim.zeybekTimer - dt);
          sim.zeybekElapsed += dt;
          const distMus = Math.hypot(
            sim.x - city.musicians.center[0],
            sim.z - city.musicians.center[1]
          );
          if (Math.abs(sim.speed) > 3.5 || distMus > 40) {
            sim.zeybekTimer = 0;
          }
        }

        let groundY = getWalkableSurfaceHeightAt(sim.x, sim.z);

        const nowSandbox = sandboxModeRef.current && phaseRef.current === 'playing';
        if (nowSandbox !== prevSandboxMode) {
          prevSandboxMode = nowSandbox;
          city.sandbox.setSandboxActive(nowSandbox);
          if (nowSandbox) {
            sandboxCamRef.current.x = sim.x;
            sandboxCamRef.current.z = sim.z;
            sandboxCamRef.current.yaw = sim.isoYawOffset;
            sandboxCamRef.current.zoom = THREE.MathUtils.clamp(sim.zoomFactor * 0.85, 0.55, 1.3);
            sim.speed = 0;
            audioEngine.updateEngineSound(0, vType, false);
          } else {
            sandboxDragBuildingId = null;
            sandboxDragTreeId = null;
            sandboxDragRoad = null;
            sandboxDragPointerId = null;
            sandboxPanPointerId = null;
            sandboxRotatePointerId = null;
            canvasEl.style.cursor = 'default';
          }
          emitSandboxState();
        }

        if (nowSandbox) {
          audioEngine.updateEngineSound(0, vType, false);
          const cam = sandboxCamRef.current;
          const panSpeed = (110 / Math.max(0.4, cam.zoom)) * dt;
          const bearingRad = (map.getBearing() * Math.PI) / 180;
          const rightX = Math.cos(bearingRad);
          const rightZ = Math.sin(bearingRad);
          const upX = Math.sin(bearingRad);
          const upZ = -Math.cos(bearingRad);

          let moveRight = 0;
          let moveUp = 0;
          if (heldKeys.has('KeyW') || heldKeys.has('ArrowUp')) moveUp += 1;
          if (heldKeys.has('KeyS') || heldKeys.has('ArrowDown')) moveUp -= 1;
          if (heldKeys.has('KeyD') || heldKeys.has('ArrowRight')) moveRight += 1;
          if (heldKeys.has('KeyA') || heldKeys.has('ArrowLeft')) moveRight -= 1;
          if (moveRight !== 0 || moveUp !== 0) {
            const len = Math.hypot(moveRight, moveUp);
            const nx = moveRight / len;
            const ny = moveUp / len;
            cam.x = THREE.MathUtils.clamp(
              cam.x + (nx * rightX + ny * upX) * panSpeed,
              AYDIN_WORLD_BOUNDS.minX,
              AYDIN_WORLD_BOUNDS.maxX
            );
            cam.z = THREE.MathUtils.clamp(
              cam.z + (nx * rightZ + ny * upZ) * panSpeed,
              AYDIN_WORLD_BOUNDS.minZ,
              AYDIN_WORLD_BOUNDS.maxZ
            );
          }
          if (heldKeys.has('KeyQ')) cam.yaw += 1.35 * dt;
          if (heldKeys.has('KeyE')) cam.yaw -= 1.35 * dt;

          city.sandbox.updateVisuals(elapsed);
        } else if (isSparrow) {
          rt.vehicleRig.root.visible = false;
          cityAvatarRig.root.visible = false;
          companionRig.root.visible = false;
          sparrowMesh.root.visible = !isFirstPerson;
          audioEngine.updateEngineSound(0, vType, false);

          const sparrowInput: SparrowInputState = {
            forward:
              heldKeys.has('KeyW') || heldKeys.has('ArrowUp') || touchInputRef.current.forward,
            backward:
              heldKeys.has('KeyS') || heldKeys.has('ArrowDown') || touchInputRef.current.backward,
            left: heldKeys.has('KeyA') || heldKeys.has('ArrowLeft') || touchInputRef.current.left,
            right:
              heldKeys.has('KeyD') || heldKeys.has('ArrowRight') || touchInputRef.current.right,
            joyX: touchInputRef.current.joyX ?? 0,
            joyY: touchInputRef.current.joyY ?? 0,
            flapHeld: heldKeys.has('Space') || touchFlapNow,
            flapPressed: flapQueued || touchFlapRising,
            diveHeld:
              heldKeys.has('ShiftLeft') ||
              heldKeys.has('ShiftRight') ||
              Boolean(touchInputRef.current.dive),
            chirpPressed: chirpQueued,
            peckPressed: peckQueued,
          };
          flapQueued = false;
          chirpQueued = false;
          peckQueued = false;

          sparrowController.update(
            dt,
            elapsed,
            sparrowChaseCam.yaw,
            sparrowInput,
            phaseRef.current === 'playing'
          );

          if (sim.zeybekTimer > 0 && sparrowController.mode !== 'flying') {
            const barSec = 2.52;
            const barIdx = Math.floor(sim.zeybekElapsed / barSec);
            const u = (sim.zeybekElapsed % barSec) / barSec;
            if (sim.lastZeybekDipBar === -2) {
              sim.lastZeybekDipBar = -1;
              sparrowController.triggerChirp();
            } else if (u >= 0.5 && u <= 0.64 && barIdx !== sim.lastZeybekDipBar) {
              sim.lastZeybekDipBar = barIdx;
              sparrowController.triggerChirp();
            }
          }

          sim.x = sparrowController.position.x;
          sim.y = sparrowController.position.y;
          sim.z = sparrowController.position.z;
          sim.heading = sparrowController.yaw + Math.PI;
          sim.speed = Math.hypot(sparrowController.velocity.x, sparrowController.velocity.z);
          sim.pitch = -sparrowMesh.bodyPivot.rotation.x;
          groundY = getWalkableSurfaceHeightAt(sim.x, sim.z);
        } else {
          sparrowMesh.root.visible = false;
          flapQueued = false;
          peckQueued = false;
          if (chirpQueued) {
            chirpQueued = false;
            audioEngine.playSparrowMicroChirp('idle');
          }

          if (phaseRef.current === 'playing') {
            const keyForward = heldKeys.has('KeyW') || heldKeys.has('ArrowUp');
            const keyBackward = heldKeys.has('KeyS') || heldKeys.has('ArrowDown');
            const keyLeft = heldKeys.has('KeyA') || heldKeys.has('ArrowLeft');
            const keyRight = heldKeys.has('KeyD') || heldKeys.has('ArrowRight');
            const hasKeyMove = keyForward || keyBackward || keyLeft || keyRight;

            const joyX = touchInputRef.current.joyX ?? 0;
            const joyY = touchInputRef.current.joyY ?? 0;
            const joyMag = Math.min(1, Math.hypot(joyX, joyY));
            const touchButtonsActive =
              touchInputRef.current.forward ||
              touchInputRef.current.backward ||
              touchInputRef.current.left ||
              touchInputRef.current.right;

            const sprint = heldKeys.has('ShiftLeft') || heldKeys.has('ShiftRight');

            // Tuned for real-world Aydın Efeler street blocks (meters/sec)
            const maxSpeed = isWalking
              ? sprint
                ? 15.5
                : 10.0
              : vType === 'bicycle'
                ? 21.0
                : vType === 'motorcycle'
                  ? 38.0
                  : 33.0;
            const accel = isWalking ? 36 : vType === 'bicycle' ? 24 : vType === 'motorcycle' ? 38 : 30;
            const drag = isWalking ? 13 : vType === 'bicycle' ? 3.8 : 2.8;
            const turnRate = isWalking
              ? 2.75
              : vType === 'bicycle'
                ? 2.55
                : vType === 'motorcycle'
                  ? 2.4
                  : 2.05;

            const isIsoCam =
              cameraPresetRef.current !== 'first_person' &&
              cameraPresetRef.current !== 'perspective';

            if (isIsoCam && joyMag > 0.08 && !hasKeyMove && !touchButtonsActive) {
              const bearingRad = (map.getBearing() * Math.PI) / 180;
              const rightX = Math.cos(bearingRad);
              const rightZ = Math.sin(bearingRad);
              const upX = Math.sin(bearingRad);
              const upZ = -Math.cos(bearingRad);
              const worldDirX = joyX * rightX + joyY * upX;
              const worldDirZ = joyX * rightZ + joyY * upZ;
              const targetHeading = Math.atan2(-worldDirX, -worldDirZ);
              let diff = targetHeading - sim.heading;
              while (diff > Math.PI) diff -= Math.PI * 2;
              while (diff < -Math.PI) diff += Math.PI * 2;
              const steerResponsiveness = isWalking
                ? 12
                : vType === 'bicycle'
                  ? 8.5
                  : vType === 'motorcycle'
                    ? 7.8
                    : 6.4;
              sim.heading += diff * Math.min(1, dt * steerResponsiveness);
              const cornerFactor = isWalking
                ? 1.0
                : Math.max(0.35, 1.0 - Math.abs(diff) / (Math.PI * 1.15));
              const targetSpeed = maxSpeed * joyMag * cornerFactor;
              sim.speed = THREE.MathUtils.damp(sim.speed, targetSpeed, isWalking ? 14 : 6.5, dt);
              sim.steerAngle = THREE.MathUtils.damp(
                sim.steerAngle,
                THREE.MathUtils.clamp(diff * 0.55, -0.45, 0.45),
                10,
                dt
              );
            } else {
              const joyFwd =
                joyY > 0.1
                  ? joyY
                  : Math.abs(joyX) > 0.25 && joyY > -0.2
                    ? Math.abs(joyX) * 0.42
                    : 0;
              const joyRev = joyY < -0.35 ? (-joyY - 0.35) / 0.65 : 0;
              const forwardStrength = Math.max(
                keyForward || touchInputRef.current.forward ? 1 : 0,
                joyFwd
              );
              const backwardStrength = Math.max(
                keyBackward || touchInputRef.current.backward ? 1 : 0,
                joyRev
              );

              if (forwardStrength > 0.05) {
                const cap = maxSpeed * forwardStrength;
                if (sim.speed < cap) {
                  sim.speed = Math.min(cap, sim.speed + accel * forwardStrength * dt);
                } else {
                  sim.speed = THREE.MathUtils.damp(sim.speed, cap, drag, dt);
                }
              } else if (backwardStrength > 0.05) {
                const revCap = -maxSpeed * (isWalking ? 0.65 : 0.45) * backwardStrength;
                sim.speed = Math.max(revCap, sim.speed - accel * 0.9 * backwardStrength * dt);
              } else {
                sim.speed = THREE.MathUtils.damp(sim.speed, 0, drag, dt);
                if (Math.abs(sim.speed) < 0.05) sim.speed = 0;
              }

              const left = keyLeft || touchInputRef.current.left;
              const right = keyRight || touchInputRef.current.right;
              const steerInput = THREE.MathUtils.clamp(
                (left ? 1 : 0) - (right ? 1 : 0) - joyX,
                -1,
                1
              );
              sim.steerAngle = THREE.MathUtils.damp(sim.steerAngle, steerInput * 0.42, 10, dt);

              if (isWalking) {
                sim.heading += steerInput * turnRate * dt;
              } else if (Math.abs(sim.speed) > 0.2) {
                const dirSign = sim.speed >= 0 ? 1 : -1;
                const speedTurnScale = THREE.MathUtils.clamp(Math.abs(sim.speed) / 7.5, 0.45, 1.0);
                sim.heading += steerInput * turnRate * speedTurnScale * dirSign * dt;
              } else if (Math.abs(steerInput) > 0.15) {
                sim.heading += steerInput * turnRate * 0.48 * dt;
              }
            }

            const moveX = -Math.sin(sim.heading) * sim.speed * dt;
            const moveZ = -Math.cos(sim.heading) * sim.speed * dt;

            const colRadius = isWalking
              ? 0.6 * ACTOR_GEO_SCALE
              : (vType === 'car' ? 1.32 : 0.8) * VEHICLE_GEO_SCALE;
            const [boxX, boxZ] = resolveCollision(
              sim.x + moveX,
              sim.z + moveZ,
              colRadius,
              city.colliders
            );
            const bldgCol = rt.dynamicBuildings.resolveActorCollision(
              sim.x,
              sim.z,
              boxX,
              boxZ,
              colRadius
            );
            const [finalX, finalZ] = bldgCol.collided
              ? resolveCollision(bldgCol.x, bldgCol.z, colRadius, city.colliders)
              : [bldgCol.x, bldgCol.z];
            if (bldgCol.collided && Math.abs(sim.speed) > 0.35) {
              const attempted = Math.hypot(moveX, moveZ);
              const actual = Math.hypot(finalX - sim.x, finalZ - sim.z);
              const slideRatio =
                attempted > 1e-4 ? THREE.MathUtils.clamp(actual / attempted, 0, 1) : 0;
              sim.speed *= THREE.MathUtils.lerp(0.55, 0.96, slideRatio);
            }
            sim.x = finalX;
            sim.z = finalZ;

            if (isWalking) {
              audioEngine.updateEngineSound(0, vType, false);
            } else {
              audioEngine.updateEngineSound(Math.abs(sim.speed) * 0.55, vType, true);
            }
          } else {
            sim.speed = THREE.MathUtils.damp(sim.speed, 0, 4, dt);
            audioEngine.updateEngineSound(0, vType, false);
          }

          groundY = getWalkableSurfaceHeightAt(sim.x, sim.z);
          const slopes = getWalkableSlopeAngles(sim.x, sim.z, sim.heading);
          sim.y = THREE.MathUtils.damp(sim.y, groundY, 22, dt);
          sim.pitch = THREE.MathUtils.damp(sim.pitch, slopes.pitch, 12, dt);
          sim.roll = THREE.MathUtils.damp(sim.roll, -slopes.roll, 12, dt);

          if (isWalking) {
            const isDancing = sim.zeybekTimer > 0 && Math.abs(sim.speed) < 1.2;
            rt.vehicleRig.root.visible = false;
            cityAvatarRig.root.visible = !isFirstPerson;
            cityAvatarRig.root.position.set(sim.x, sim.y, sim.z);
            cityAvatarRig.root.rotation.order = 'YXZ';
            cityAvatarRig.root.rotation.y = sim.heading;
            cityAvatarRig.root.rotation.x = isDancing ? 0 : sim.pitch * 0.18;
            if (isDancing) {
              cityAvatarRig.updateZeybek(dt, elapsed, sim.zeybekElapsed);
              const barSec = 2.52;
              const barIdx = Math.floor(sim.zeybekElapsed / barSec);
              const u = (sim.zeybekElapsed % barSec) / barSec;
              if (sim.lastZeybekDipBar === -2) {
                sim.lastZeybekDipBar = -1;
                _chaseTarget.set(sim.x, groundY + 0.08, sim.z);
                sparrowFx.spawnChirpRing(_chaseTarget, 0xf5be49);
              } else if (u >= 0.5 && u <= 0.64 && barIdx !== sim.lastZeybekDipBar) {
                sim.lastZeybekDipBar = barIdx;
                _chaseTarget.set(sim.x, groundY + 0.08, sim.z);
                sparrowFx.spawnChirpRing(_chaseTarget, 0xf5be49);
                sparrowFx.spawnCrumbs(_chaseTarget, 5);
              }
            } else {
              cityAvatarRig.updateWalk(sim.speed / ACTOR_GEO_SCALE, dt, elapsed);
            }
          } else {
            cityAvatarRig.root.visible = false;
            rt.vehicleRig.root.visible = !isFirstPerson;
            rt.vehicleRig.root.position.set(sim.x, sim.y, sim.z);
            rt.vehicleRig.root.rotation.order = 'YXZ';
            rt.vehicleRig.root.rotation.y = sim.heading;
            rt.vehicleRig.root.rotation.x = sim.pitch;

            sim.wheelSpin +=
              (sim.speed * dt) / ((vType === 'car' ? 0.33 : 0.35) * VEHICLE_GEO_SCALE);
            rt.vehicleRig.wheels.forEach((w) => {
              w.rotation.x = -sim.wheelSpin;
            });
            rt.vehicleRig.steerPivots.forEach((p) => {
              p.rotation.y = sim.steerAngle;
            });
            if (rt.vehicleRig.pedalCrank) {
              rt.vehicleRig.pedalCrank.rotation.x = -sim.wheelSpin * 0.7;
            }
            const steerRoll =
              vType === 'car'
                ? -sim.steerAngle * Math.min(1, Math.abs(sim.speed) / 20) * 0.14
                : sim.steerAngle * Math.min(1, Math.abs(sim.speed) / 14) * 0.36;
            rt.vehicleRig.tiltGroup.rotation.z = THREE.MathUtils.damp(
              rt.vehicleRig.tiltGroup.rotation.z,
              steerRoll + sim.roll,
              8,
              dt
            );
          }
        }

        // Crumb pickups
        if (phaseRef.current === 'playing') {
          for (let i = 0; i < sparrowFx.pickups.length; i++) {
            const pk = sparrowFx.pickups[i];
            if (pk.collected) continue;
            if (
              Math.hypot(sim.x - pk.pos.x, sim.z - pk.pos.z) < 3.4 &&
              Math.abs(sim.y - pk.pos.y) < 3.2
            ) {
              pk.collected = true;
              pk.mesh.visible = false;
              pk.respawnTimer = 45;
              sparrowFx.spawnCrumbs(pk.pos, 9);
              audioEngine.playCrumbEat();
              if (isSparrow) sparrowController.triggerEat();
              callbacksRef.current.onCollectCrumb?.(3);
            }
          }
        }

        // Companion walker
        if (sim.companionDirty && sim.companionNpc) {
          sim.companionDirty = false;
          companionRig.configure(
            sim.companionNpc,
            sim.heldTreat !== 'none' ? sim.heldTreat : 'icecream'
          );
        }
        if (sim.companionNpc && isWalking) {
          sim.companionTimer -= dt;
          companionRig.root.visible = true;
          const targetCX =
            sim.x + Math.cos(sim.heading) * 2.4 + Math.sin(sim.heading) * 0.3;
          const targetCZ =
            sim.z - Math.sin(sim.heading) * 2.4 + Math.cos(sim.heading) * 0.3;
          const stepX = THREE.MathUtils.damp(sim.companionX, targetCX, 5.5, dt);
          const stepZ = THREE.MathUtils.damp(sim.companionZ, targetCZ, 5.5, dt);
          const compRadius = 0.5 * ACTOR_GEO_SCALE;
          const [boxCX, boxCZ] = resolveCollision(stepX, stepZ, compRadius, city.colliders);
          const compBldgCol = rt.dynamicBuildings.resolveActorCollision(
            sim.companionX,
            sim.companionZ,
            boxCX,
            boxCZ,
            compRadius
          );
          const [resCX, resCZ] = compBldgCol.collided
            ? resolveCollision(compBldgCol.x, compBldgCol.z, compRadius, city.colliders)
            : [compBldgCol.x, compBldgCol.z];
          const compSpeed =
            Math.hypot(resCX - sim.companionX, resCZ - sim.companionZ) / Math.max(0.001, dt);
          sim.companionX = resCX;
          sim.companionZ = resCZ;
          companionRig.root.position.set(resCX, getWalkableSurfaceHeightAt(resCX, resCZ), resCZ);
          companionRig.root.rotation.y = sim.heading;
          if (sim.zeybekTimer > 0 && Math.abs(sim.speed) < 1.2) {
            companionRig.updateZeybek(dt, elapsed, sim.zeybekElapsed);
          } else {
            companionRig.updateWalk(compSpeed / ACTOR_GEO_SCALE, dt, elapsed);
          }

          if (phaseRef.current === 'playing') {
            sim.companionChatAccum -= dt;
            if (sim.companionChatAccum <= 0) {
              sim.companionChatAccum = 8.5;
              const lines = sim.companionNpc.walkChatLines || [
                'Efeler sokaklarında birlikte yürümek çok keyifli!',
              ];
              const line = lines[sim.companionChatIdx % lines.length];
              sim.companionChatIdx += 1;
              callbacksRef.current.onWalkChatMessage(`${sim.companionNpc.name}: “${line}”`);
            }
          }

          if (sim.companionTimer <= 0) {
            const doneName = sim.companionNpc.name;
            sim.companionNpc = null;
            companionRig.root.visible = false;
            callbacksRef.current.onWalkChatMessage(
              `${doneName} ile keyifli bulvar yürüyüşünüz tamamlandı!`
            );
          }
        } else {
          if (!isWalking && sim.companionNpc) {
            sim.companionNpc = null;
            sim.companionTimer = 0;
          }
          companionRig.root.visible = false;
        }

        dustSystem.update(
          dt,
          !isWalking && !isSparrow && Math.abs(sim.speed) > 8.5 && phaseRef.current === 'playing',
          sim.x,
          groundY,
          sim.z,
          sim.heading
        );

        // Landmark proximity & discovery rings
        let closestLm: LandmarkDef | null = null;
        let closestDist = Infinity;
        const errandTargetId = activeErrandRef.current
          ? errandPickedUpRef.current
            ? activeErrandRef.current.toLandmarkId
            : activeErrandRef.current.fromLandmarkId
          : null;
        for (const blm of city.landmarks) {
          const rx = blm.ringMesh.position.x;
          const rz = blm.ringMesh.position.z;
          const dist = Math.hypot(sim.x - rx, sim.z - rz);
          const centerDist = Math.hypot(
            sim.x - blm.group.position.x,
            sim.z - blm.group.position.z
          );
          const effDist = Math.min(dist, centerDist);
          if (effDist < blm.def.interactionRadius && effDist < closestDist) {
            closestDist = effDist;
            closestLm = blm.def;
          }

          const isDiscovered = discoveredIdsRef.current.includes(blm.def.id);
          const isErrandTarget = errandTargetId === blm.def.id;

          if (effDist <= 180) {
            const scalePulse = isErrandTarget
              ? 1.15 + Math.sin(elapsed * 3.5) * 0.14
              : 1.0 + Math.sin(elapsed * 2.2) * 0.06;
            blm.ringMesh.scale.setScalar(scalePulse);
          }

          const visualState = isErrandTarget
            ? 'errand'
            : isDiscovered
              ? 'discovered'
              : 'undiscovered';
          if (blm.ringMesh.userData.lastVisualState !== visualState) {
            blm.ringMesh.userData.lastVisualState = visualState;
            const ringMat = blm.ringMesh.material as THREE.MeshStandardMaterial;
            if (visualState === 'errand') {
              ringMat.color.setHex(0x61b88a);
              ringMat.emissive.setHex(0x4ba877);
              ringMat.emissiveIntensity = 1.0;
            } else if (visualState === 'discovered') {
              ringMat.color.setHex(0x9ab091);
              ringMat.emissive.setHex(0x6b8462);
              ringMat.emissiveIntensity = 0.25;
            } else {
              ringMat.color.setHex(0xe3a84f);
              ringMat.emissive.setHex(0xe3a84f);
              ringMat.emissiveIntensity = 0.72;
            }
          }
        }
        sim.nearbyLandmark = closestLm;

        let closestNpc: BuildingNpcDef | null = null;
        let closestNpcDist = 13.5;
        for (const npc of BUILDING_NPCS) {
          const nd = Math.hypot(sim.x - npc.position[0], sim.z - npc.position[1]);
          if (nd < closestNpcDist) {
            closestNpcDist = nd;
            closestNpc = npc;
          }
        }
        sim.nearbyNpc = closestNpc;

        let streetInt: NearbyStreetInteraction | null = null;
        const dMusicians = Math.hypot(
          sim.x - city.musicians.center[0],
          sim.z - city.musicians.center[1]
        );
        const dLokma = Math.hypot(
          sim.x - city.lokmaStand.pos[0],
          sim.z - city.lokmaStand.pos[1]
        );
        const dVendor = Math.hypot(
          sim.x - city.libraryVendor.vendorPos[0],
          sim.z - city.libraryVendor.vendorPos[1]
        );
        const dGuitarBand = Math.hypot(
          sim.x - city.parkGuitarBand.center[0],
          sim.z - city.parkGuitarBand.center[1]
        );

        if (dMusicians < 17) {
          streetInt = {
            type: 'musicians',
            label: city.musicians.isDancing()
              ? 'Efeler Zeybek Oynuyor!'
              : 'Sokak Müzisyenleri — Zeybek Çaldır (Tıkla veya E)',
          };
        } else if (dLokma < 14) {
          streetInt = {
            type: 'lokma',
            label: 'Bey Camii Önü Hayır Lokması — +1 Lokma Gücü Al (Tıkla veya E)',
          };
        } else if (dVendor < 13) {
          streetInt = {
            type: 'vendor',
            label: 'Kütüphane Önü Mendil & Lif Satıcısıyla Konuş (Tıkla veya E)',
          };
        } else if (dGuitarBand < 17) {
          streetInt = {
            type: 'guitar_band',
            label: city.parkGuitarBand.isPlaying()
              ? 'Gençler Parkta Akustik Gitar Çalıyor!'
              : 'Nevzat Biçer Parkı Gençleri — Akustik Gitar Dinle (Tıkla veya E)',
          };
        }
        sim.nearbyStreetInteraction = streetInt;

        let nearSign = false;
        for (const [sx, sz] of ANCIENT_SIGNPOST_POSITIONS) {
          if (Math.hypot(sim.x - sx, sim.z - sz) < 18) {
            nearSign = true;
            break;
          }
        }
        sim.nearAncientSignpost = nearSign;

        const dHome = Math.hypot(
          sim.x - city.homeRingMesh.position.x,
          sim.z - city.homeRingMesh.position.z
        );
        sim.nearPlayerHome = dHome < 15;
        if (dHome <= 160) {
          city.homeRingMesh.scale.setScalar(
            sim.nearPlayerHome
              ? 1.18 + Math.sin(elapsed * 4) * 0.1
              : 1.0 + Math.sin(elapsed * 2.2) * 0.06
          );
        }

        weatherSystem.update(dt, elapsed, atmosState.weatherWeights, _lookCurrent);

        // Resolve nearest active objective for Smart Pathfinding overlay
        const pathActive =
          smartPathfindingRef.current && phaseRef.current === 'playing' && !nowSandbox;
        let resolvedPathTarget: SmartPathObjectiveTarget | null = null;
        if (pathActive) {
          const getLmTargetXZ = (lm: LandmarkDef): [number, number] => {
            const livePos = city.sandbox.getLandmarkPosition(lm.id);
            const lx = livePos ? livePos[0] : lm.position[0];
            const lz = livePos ? livePos[1] : lm.position[2];
            if (lm.doorPosition) {
              return [
                lx + (lm.doorPosition[0] - lm.position[0]),
                lz + (lm.doorPosition[1] - lm.position[2]),
              ];
            }
            return [lx, lz];
          };

          if (activeErrandRef.current) {
            const targetId = errandPickedUpRef.current
              ? activeErrandRef.current.toLandmarkId
              : activeErrandRef.current.fromLandmarkId;
            const lm = LANDMARKS.find((l) => l.id === targetId);
            if (lm) {
              const [tx, tz] = getLmTargetXZ(lm);
              resolvedPathTarget = {
                id: `errand:${activeErrandRef.current.id}:${errandPickedUpRef.current ? 'to' : 'from'}`,
                label: `${errandPickedUpRef.current ? 'Teslimat' : 'Alım'}: ${lm.name}`,
                kind: 'errand',
                x: tx,
                z: tz,
              };
            }
          }

          if (!resolvedPathTarget) {
            const disc = discoveredIdsRef.current;
            let bestLm: LandmarkDef | null = null;
            let bestX = 0;
            let bestZ = 0;
            let bestDistSq = Infinity;
            for (let i = 0; i < LANDMARKS.length; i++) {
              const lm = LANDMARKS[i];
              if (disc.includes(lm.id)) continue;
              const [tx, tz] = getLmTargetXZ(lm);
              const dSq = (tx - sim.x) * (tx - sim.x) + (tz - sim.z) * (tz - sim.z);
              if (dSq < bestDistSq) {
                bestDistSq = dSq;
                bestLm = lm;
                bestX = tx;
                bestZ = tz;
              }
            }
            if (bestLm) {
              resolvedPathTarget = {
                id: `lm:${bestLm.id}`,
                label: bestLm.name,
                kind: 'landmark',
                x: bestX,
                z: bestZ,
              };
            } else {
              // All landmarks discovered: guide gently to nearest landmark (>30m) or Player Home
              const hx = city.homeRingMesh.position.x;
              const hz = city.homeRingMesh.position.z;
              const dHomeSq = (hx - sim.x) * (hx - sim.x) + (hz - sim.z) * (hz - sim.z);
              if (dHomeSq > 26 * 26) {
                resolvedPathTarget = {
                  id: 'home',
                  label: 'Sıcak Yuvam',
                  kind: 'home',
                  x: hx,
                  z: hz,
                };
              } else {
                for (let i = 0; i < LANDMARKS.length; i++) {
                  const lm = LANDMARKS[i];
                  const [tx, tz] = getLmTargetXZ(lm);
                  const dSq = (tx - sim.x) * (tx - sim.x) + (tz - sim.z) * (tz - sim.z);
                  if (dSq > 30 * 30 && dSq < bestDistSq) {
                    bestDistSq = dSq;
                    bestLm = lm;
                    bestX = tx;
                    bestZ = tz;
                  }
                }
                if (bestLm) {
                  resolvedPathTarget = {
                    id: `lm:${bestLm.id}`,
                    label: bestLm.name,
                    kind: 'landmark',
                    x: bestX,
                    z: bestZ,
                  };
                }
              }
            }
          }
        }

        rt.smartPathfinding.update({
          dt,
          elapsed,
          enabled: pathActive,
          playerX: sim.x,
          playerZ: sim.z,
          isWalking,
          isSparrow,
          target: resolvedPathTarget,
          goldenWarmth,
          nightMix,
        });

        // Sync MapLibre GL JS camera smoothly with player / sandbox / title orbit
        updateMapLibreCamera({
          dt,
          elapsed,
          phase: phaseRef.current,
          cameraPreset: cameraPresetRef.current,
          isFirstPerson,
          isSparrow,
          isWalking,
          isPointerDragging: activeDragPointerId !== null,
          sandboxMode: nowSandbox,
          sandboxCam: sandboxCamRef.current,
          sim,
          sparrowChaseCam,
          sparrowController,
          colliders: city.colliders,
          dynamicBuildings: rt.dynamicBuildings,
          map,
          camState: mapCamState,
          lookCurrent: _lookCurrent,
          sunLight,
          shadowTexel,
          sunPos: atmosState.sampledSolar.sunPos,
        });

        // Trigger MapLibre GL repaint so our CustomLayer draws every animated frame
        map.triggerRepaint();

        // Throttled HUD snapshot update
        hudAccum += dt;
        const hudInterval = city.libraryVendor.isBubbleVisible() ? 0.085 : 0.18;
        if (hudAccum >= hudInterval) {
          hudAccum = 0;
          const loc = resolveLocationLabels(sim.x, sim.z);
          const geo = worldXZToLatLng(sim.x, sim.z);
          let distToErrand: number | null = null;
          if (activeErrandRef.current) {
            const targetId = errandPickedUpRef.current
              ? activeErrandRef.current.toLandmarkId
              : activeErrandRef.current.fromLandmarkId;
            const livePos = city.sandbox.getLandmarkPosition(targetId);
            if (livePos) {
              distToErrand = Math.round(Math.hypot(sim.x - livePos[0], sim.z - livePos[1]));
            } else {
              const targetLm = LANDMARKS.find((l) => l.id === targetId);
              if (targetLm) {
                distToErrand = Math.round(
                  Math.hypot(sim.x - targetLm.position[0], sim.z - targetLm.position[2])
                );
              }
            }
          }

          let vendorBubble: PlayerHudSnapshot['vendorBubble'] = null;
          if (city.libraryVendor.isBubbleVisible() && container && rt.hasRenderedMatrix) {
            _projVec.copy(city.libraryVendor.headWorldPos).applyMatrix4(_totalMvp);
            if (_projVec.z < 1 && Math.abs(_projVec.x) <= 1.05 && Math.abs(_projVec.y) <= 1.05) {
              vendorBubble = {
                x: Math.round(((_projVec.x + 1) / 2) * container.clientWidth),
                y: Math.round((-((_projVec.y - 1) / 2)) * container.clientHeight),
                visible: true,
                text: 'Mendil yara bandı ıslak mendil lif ister misiniz ? buyrunnn',
              };
            }
          }

          const displayKmh = isWalking
            ? Math.round(Math.abs(sim.speed) * 0.65)
            : Math.round(Math.abs(sim.speed) * 2.1);

          callbacksRef.current.onHudUpdate({
            speedKmh: displayKmh,
            currentDistrict: loc.district,
            currentStreet: loc.street,
            nearbyLandmark: closestLm,
            nearbyNpc: closestNpc,
            nearAncientSignpost: nearSign,
            nearPlayerHome: sim.nearPlayerHome,
            nearbyStreetInteraction: streetInt,
            vendorBubble,
            distanceToActiveErrand: distToErrand,
            playerPos: [sim.x, sim.z],
            playerLatLng: [geo.lat, geo.lng],
            headingRad: sim.heading,
            companionName: sim.companionNpc ? sim.companionNpc.name : null,
            heldTreat: sim.heldTreat,
            solarClock: getSolarClockLabel(atmosState.solarPhase),
            sparrowState: isSparrow ? sparrowController.mode : undefined,
            sparrowStamina: isSparrow ? sparrowController.flightStamina : undefined,
            isDancingZeybek: sim.zeybekTimer > 0,
            elevationMeters: getRealElevationMeters(sim.x, sim.z),
            pathObjective: resolvedPathTarget
              ? {
                  label: resolvedPathTarget.label,
                  distanceM: Math.round(
                    Math.hypot(resolvedPathTarget.x - sim.x, resolvedPathTarget.z - sim.z)
                  ),
                  kind: resolvedPathTarget.kind,
                }
              : null,
          });
        }

        frameId = requestAnimationFrame(tick);
      };

      frameId = requestAnimationFrame(tick);

      return () => {
        disposed = true;
        cancelAnimationFrame(frameId);
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', onWindowBlur);
        window.removeEventListener('resize', onResize);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);
        canvasEl.removeEventListener('contextmenu', onContextMenu);
        canvasEl.removeEventListener('pointerdown', onPointerDown);
        canvasEl.removeEventListener('pointermove', onPointerMove);
        canvasEl.removeEventListener('click', onPointerClick);
        canvasEl.removeEventListener('wheel', onWheel);
        canvasEl.removeEventListener('touchstart', onTouchStart);
        canvasEl.removeEventListener('touchmove', onTouchMove);
        canvasEl.removeEventListener('touchend', onTouchEnd);
        canvasEl.removeEventListener('touchcancel', onTouchEnd);
        canvasEl.removeEventListener('webglcontextlost', handleContextLost);
        canvasEl.removeEventListener('webglcontextrestored', handleContextRestored);

        audioEngine.updateEngineSound(0, vehicleConfigRef.current.type, false);
        unbindChaseDrag();
        sandboxBridgeRef.current = null;
        sparrowActionsRef.current = null;

        if (urbanIngestTimer !== null) {
          clearTimeout(urbanIngestTimer);
          urbanIngestTimer = null;
        }
        map.off('idle', scheduleUrbanIngest);
        map.off('sourcedata', onMapSourceData);

        if (map.getLayer(CUSTOM_LAYER_ID)) {
          map.removeLayer(CUSTOM_LAYER_ID);
        }

        if (rt) {
          rt.smartPathfinding.dispose();
          rt.dynamicBuildings.dispose();
          rt.streetSigns.dispose();
          rt.urbanPopulator.dispose();
          rt.sparrowFx.dispose();
          rt.vehicleRig.dispose();
          rt.cityAvatarRig.dispose();
          rt.companionRig.dispose();
          rt.dustSystem.dispose();
          rt.weatherSystem.dispose();
          rt.city.dispose();
          rt.mats.dispose();
          rt.textures.dispose();
          rt.envRT.dispose();
          rt.renderer.dispose();
          rt = null;
        }
        map.remove();
      };
    }, []);

    return (
      <div
        className={`relative w-full h-full overflow-hidden efeler-atmosphere-root efeler-cycle-${timeOfDay} efeler-weather-${weather}`}
        data-time-of-day={timeOfDay}
        data-weather={weather}
      >
        <div aria-hidden="true" className="absolute inset-0 pointer-events-none efeler-sky-backdrop" />
        {(timeOfDay === 'evening' || timeOfDay === 'golden') && (
          <div aria-hidden="true" className="absolute inset-0 pointer-events-none efeler-sky-stars" />
        )}
        <div ref={mountRef} className="relative w-full h-full efeler-canvas-stage" />
        <div aria-hidden="true" className="absolute inset-0 pointer-events-none efeler-lighting-overlay" />
        {contextLost && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#181612]/90 text-[#F5EFE6]">
            <div className="text-center max-w-sm px-6">
              <h2 className="font-display text-xl font-semibold mb-2">
                Grafik Bağlamı Yenileniyor
              </h2>
              <p className="text-sm text-[#C7BEB0]">
                Efeler sahnesi birkaç saniye içinde yeniden yüklenecektir.
              </p>
            </div>
          </div>
        )}
      </div>
    );
  }
);
