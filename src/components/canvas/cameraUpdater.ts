import type { Map as MapLibreMap } from 'maplibre-gl';
import * as THREE from 'three';
import type { AydinDynamicBuildings } from '../../game/geo/aydinDynamicBuildings';
import { AYDIN_METER_SCALE, worldXZToLngLat } from '../../game/geo/aydinGeo';
import { SparrowChaseCamera } from '../../game/sparrowCamera';
import { SparrowController } from '../../game/sparrowController';
import { getWalkableSurfaceHeightAt } from '../../game/terrain';
import { CameraPreset, ColliderBox, GamePhase } from '../../types/game';

export interface CameraPresetSpec {
  distanceM: number;
  minDistanceM: number;
  maxDistanceM: number;
  minSafeDistM: number;
  targetHeightM: number;
  minEyeHeightM: number;
  pitchDeg: number;
  shoulderRightM: number;
  leadDistM: number;
  wallPadM: number;
  enableOcclusion: boolean;
}

/**
 * Explicit real-world 3D distance, target height, minimum eye clearance,
 * and viewing pitch specs for all 5 camera modes (balanced for widened Aydın streets
 * and smooth progression from street-level driving/walking to clear neighborhood overview).
 */
export const CAMERA_PRESET_SPECS = {
  isometric: {
    distanceM: 112,
    minDistanceM: 66,
    maxDistanceM: 185,
    minSafeDistM: 66,
    targetHeightM: 1.8,
    minEyeHeightM: 26,
    pitchDeg: 53,
    shoulderRightM: 0,
    leadDistM: 4.0,
    wallPadM: 2.0,
    enableOcclusion: false,
  },
  perspectiveWalk: {
    distanceM: 30,
    minDistanceM: 16,
    maxDistanceM: 52,
    minSafeDistM: 11.0,
    targetHeightM: 2.9,
    minEyeHeightM: 7.5,
    pitchDeg: 64,
    shoulderRightM: 1.1,
    leadDistM: 5.5,
    wallPadM: 2.8,
    enableOcclusion: true,
  },
  perspectiveVehicle: {
    distanceM: 40,
    minDistanceM: 22,
    maxDistanceM: 68,
    minSafeDistM: 14.5,
    targetHeightM: 3.2,
    minEyeHeightM: 9.5,
    pitchDeg: 65,
    shoulderRightM: 0,
    leadDistM: 7.2,
    wallPadM: 3.0,
    enableOcclusion: true,
  },
  perspectiveSparrow: {
    distanceM: 28,
    minDistanceM: 14,
    maxDistanceM: 64,
    minSafeDistM: 10.0,
    targetHeightM: 1.8,
    minEyeHeightM: 5.8,
    pitchDeg: 62,
    shoulderRightM: 0,
    leadDistM: 4.5,
    wallPadM: 2.6,
    enableOcclusion: true,
  },
  closeWalk: {
    distanceM: 58,
    minDistanceM: 34,
    maxDistanceM: 94,
    minSafeDistM: 16.0,
    targetHeightM: 2.4,
    minEyeHeightM: 12.0,
    pitchDeg: 58,
    shoulderRightM: 0,
    leadDistM: 4.0,
    wallPadM: 2.8,
    enableOcclusion: true,
  },
  closeVehicle: {
    distanceM: 72,
    minDistanceM: 42,
    maxDistanceM: 116,
    minSafeDistM: 19.5,
    targetHeightM: 2.6,
    minEyeHeightM: 14.5,
    pitchDeg: 57,
    shoulderRightM: 0,
    leadDistM: 5.8,
    wallPadM: 3.0,
    enableOcclusion: true,
  },
  overview: {
    distanceM: 195,
    minDistanceM: 125,
    maxDistanceM: 340,
    minSafeDistM: 125,
    targetHeightM: 1.4,
    minEyeHeightM: 48,
    pitchDeg: 47,
    shoulderRightM: 0,
    leadDistM: 3.5,
    wallPadM: 2.0,
    enableOcclusion: false,
  },
  firstPersonWalk: {
    distanceM: 11.5,
    minDistanceM: 8.5,
    maxDistanceM: 15.5,
    minSafeDistM: 6.5,
    targetHeightM: 3.25,
    minEyeHeightM: 3.1,
    pitchDeg: 78,
    shoulderRightM: 0,
    leadDistM: 0,
    wallPadM: 0,
    enableOcclusion: false,
  },
  firstPersonVehicle: {
    distanceM: 13.0,
    minDistanceM: 9.5,
    maxDistanceM: 17.5,
    minSafeDistM: 7.5,
    targetHeightM: 3.55,
    minEyeHeightM: 3.4,
    pitchDeg: 78,
    shoulderRightM: 0,
    leadDistM: 0,
    wallPadM: 0,
    enableOcclusion: false,
  },
} as const satisfies Record<string, CameraPresetSpec>;

export interface MapCameraSmoothState {
  x: number;
  z: number;
  elevation: number;
  distanceM: number;
  zoom: number;
  pitch: number;
  bearing: number;
  occlusionFactor: number;
  lastPreset: CameraPreset | 'sandbox' | 'title' | null;
  transitionTimer: number;
  initialized: boolean;
}

export function createMapCameraSmoothState(x: number, z: number): MapCameraSmoothState {
  return {
    x,
    z,
    elevation: 1.6,
    distanceM: CAMERA_PRESET_SPECS.isometric.distanceM,
    zoom: 18.8,
    pitch: CAMERA_PRESET_SPECS.isometric.pitchDeg,
    bearing: -45,
    occlusionFactor: 1.0,
    lastPreset: null,
    transitionTimer: 0,
    initialized: false,
  };
}

function dampAngleDeg(current: number, target: number, lambda: number, dt: number): number {
  let diff = ((target - current + 540) % 360) - 180;
  if (diff < -180) diff += 360;
  return current + diff * (1 - Math.exp(-lambda * dt));
}

function dampLogDistance(currentM: number, targetM: number, lambda: number, dt: number): number {
  const safeCur = Math.max(2.5, currentM);
  const safeTgt = Math.max(2.5, targetM);
  const logNext = THREE.MathUtils.damp(Math.log(safeCur), Math.log(safeTgt), lambda, dt);
  return Math.exp(logNext);
}

/**
 * Exact MapLibre GL JS inverse projection:
 * Converts desired real-world 3D eye-to-center distance (meters) into MapLibre zoom level,
 * accounting for viewport height and vertical FOV so framing stays identical on every display.
 */
function distanceMetersToMapZoom(map: MapLibreMap, distanceM: number): number {
  const container = map.getContainer();
  const viewH = Math.max(320, container?.clientHeight || window.innerHeight || 720);
  const fovDeg =
    typeof map.getVerticalFieldOfView === 'function' ? map.getVerticalFieldOfView() : 36.87;
  const fovRad = THREE.MathUtils.clamp((fovDeg * Math.PI) / 180, 0.25, 1.45);
  const cameraToCenterPx = (0.5 / Math.tan(fovRad * 0.5)) * viewH;
  const safeDist = Math.max(3.5, distanceM);
  const rawZoom = Math.log2(cameraToCenterPx / (512 * AYDIN_METER_SCALE * safeDist));
  return THREE.MathUtils.clamp(rawZoom, 12.2, 23.6);
}

/**
 * Zero-allocation 3D ray-vs-AABB slab clearance check against bespoke landmark & city colliders.
 * Returns earliest safe fraction t in (0.05, 1.0] along the camera boom from origin to desired eye.
 */
function computeColliderClearanceFraction(
  originX: number,
  originY: number,
  originZ: number,
  eyeX: number,
  eyeY: number,
  eyeZ: number,
  colliders: ColliderBox[],
  wallPadM: number
): number {
  const dx = eyeX - originX;
  const dy = eyeY - originY;
  const dz = eyeZ - originZ;
  const segLen = Math.hypot(dx, dy, dz);
  if (segLen < 0.05) return 1.0;

  const invDx = Math.abs(dx) > 1e-6 ? 1 / dx : Infinity;
  const invDy = Math.abs(dy) > 1e-6 ? 1 / dy : Infinity;
  const invDz = Math.abs(dz) > 1e-6 ? 1 / dz : Infinity;
  const padT = wallPadM / segLen;

  let bestT = 1.0;

  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    const minX = c.minX - wallPadM;
    const maxX = c.maxX + wallPadM;
    const minZ = c.minZ - wallPadM;
    const maxZ = c.maxZ + wallPadM;
    const roofTop = c.roof ? c.roof.wallTopY + c.roof.peakH : 0;
    const maxY = Math.max(c.maxY ?? 12.5, roofTop) + 0.8;
    const minY = -2.0;

    // Ignore collider if player origin itself is inside the raw box footprint
    if (
      originX >= c.minX &&
      originX <= c.maxX &&
      originZ >= c.minZ &&
      originZ <= c.maxZ &&
      originY <= maxY
    ) {
      continue;
    }

    // Standard 3D slab test
    let tMin = 0.0;
    let tMax = bestT;

    if (Number.isFinite(invDx)) {
      let t1 = (minX - originX) * invDx;
      let t2 = (maxX - originX) * invDx;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) continue;
    } else if (originX < minX || originX > maxX) {
      continue;
    }

    if (Number.isFinite(invDz)) {
      let t1 = (minZ - originZ) * invDz;
      let t2 = (maxZ - originZ) * invDz;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) continue;
    } else if (originZ < minZ || originZ > maxZ) {
      continue;
    }

    if (Number.isFinite(invDy)) {
      let t1 = (minY - originY) * invDy;
      let t2 = (maxY - originY) * invDy;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) continue;
    } else if (originY < minY || originY > maxY) {
      continue;
    }

    if (tMin >= 0.02 && tMin < bestT) {
      const safeT = tMin - padT * 0.5;
      bestT = safeT > 0.05 ? safeT : 0.05;
    }
  }

  return bestT;
}

export interface MapLibreCameraUpdateParams {
  dt: number;
  elapsed: number;
  phase: GamePhase;
  cameraPreset: CameraPreset;
  isFirstPerson: boolean;
  isSparrow: boolean;
  isWalking: boolean;
  isPointerDragging?: boolean;
  sandboxMode?: boolean;
  sandboxCam?: {
    x: number;
    z: number;
    yaw: number;
    zoom: number;
  };
  sim: {
    x: number;
    y: number;
    z: number;
    heading: number;
    speed: number;
    pitch: number;
    zoomFactor: number;
    isoYawOffset: number;
    fpYaw: number;
    fpPitch: number;
  };
  sparrowChaseCam: SparrowChaseCamera;
  sparrowController: SparrowController;
  colliders?: ColliderBox[];
  dynamicBuildings?: AydinDynamicBuildings;
  map: MapLibreMap;
  camState: MapCameraSmoothState;
  lookCurrent: THREE.Vector3;
  sunLight: THREE.DirectionalLight;
  shadowTexel: number;
  sunPos: [number, number, number];
}

export function updateMapLibreCamera(params: MapLibreCameraUpdateParams): {
  bearingDeg: number;
  zoom: number;
} {
  const {
    dt,
    elapsed,
    phase,
    cameraPreset,
    isFirstPerson,
    isSparrow,
    isWalking,
    isPointerDragging = false,
    sandboxMode = false,
    sandboxCam,
    sim,
    sparrowChaseCam,
    sparrowController,
    colliders,
    dynamicBuildings,
    map,
    camState,
    lookCurrent,
    sunLight,
    shadowTexel,
    sunPos,
  } = params;

  const safeDt = Math.min(Math.max(dt, 0.0001), 0.1);
  const modeKey: MapCameraSmoothState['lastPreset'] =
    phase === 'title' ? 'title' : sandboxMode ? 'sandbox' : cameraPreset;

  // Trigger smooth mode-switch transition whenever camera preset changes
  if (camState.initialized && camState.lastPreset !== null && camState.lastPreset !== modeKey) {
    camState.transitionTimer = 0.95;
  }
  camState.lastPreset = modeKey;
  if (camState.transitionTimer > 0) {
    camState.transitionTimer = Math.max(0, camState.transitionTimer - safeDt);
  }

  const zoomFactor = THREE.MathUtils.clamp(sim.zoomFactor, 0.55, 2.4);
  const playerGroundY = getWalkableSurfaceHeightAt(sim.x, sim.z);
  const actorBaseY = isSparrow ? Math.max(playerGroundY, sim.y) : playerGroundY;

  let goalX = sim.x;
  let goalZ = sim.z;
  let goalElevation = playerGroundY + 1.6;
  let goalDistanceM: number = CAMERA_PRESET_SPECS.isometric.distanceM;
  let goalPitch: number = CAMERA_PRESET_SPECS.isometric.pitchDeg;
  let goalBearing = -45;

  let posLambda = 8.0;
  let elevLambda = 7.5;
  let distLambda = 6.5;
  let pitchLambda = 6.0;
  let rotLambda = 7.5;

  let activeSpec: CameraPresetSpec | null = null;
  let desiredBaseDist = goalDistanceM;
  let shoulderOffsetM = 0;
  let leadOffsetM = 0;

  if (phase === 'title') {
    // Gentle aerial diorama orbit around real Atatürk Kent Meydanı (37.8453, 27.8454)
    const orbitAngle = elapsed * 0.085;
    goalX = Math.sin(orbitAngle) * 24;
    goalZ = Math.cos(orbitAngle) * 24;
    goalElevation = getWalkableSurfaceHeightAt(goalX, goalZ) + 2.0;
    goalDistanceM = 190;
    goalPitch = 57;
    goalBearing = -38 + Math.sin(orbitAngle * 0.7) * 32;
    posLambda = 3.2;
    elevLambda = 3.2;
    distLambda = 3.2;
    pitchLambda = 3.0;
    rotLambda = 2.6;
  } else if (sandboxMode && sandboxCam) {
    goalX = sandboxCam.x;
    goalZ = sandboxCam.z;
    goalElevation = getWalkableSurfaceHeightAt(goalX, goalZ) + 1.5;
    goalDistanceM = THREE.MathUtils.clamp(
      155 / Math.max(0.35, sandboxCam.zoom),
      45,
      460
    );
    goalPitch = 52;
    goalBearing = -45 - (sandboxCam.yaw * 180) / Math.PI;
    posLambda = 11.0;
    elevLambda = 9.0;
    distLambda = 9.0;
    pitchLambda = 8.0;
    rotLambda = 9.0;
  } else if (isFirstPerson) {
    // 1. Şahıs: anchor camera eye cleanly at head/cabin height looking forward with zero ground clipping
    const spec = isWalking
      ? CAMERA_PRESET_SPECS.firstPersonWalk
      : CAMERA_PRESET_SPECS.firstPersonVehicle;
    const lookAngle = sim.heading + sim.fpYaw;
    const eyeHeightAboveGround = isSparrow
      ? Math.max(1.8, sim.y - playerGroundY + 1.35)
      : spec.targetHeightM;
    const eyeY = playerGroundY + eyeHeightAboveGround;

    goalBearing = (-lookAngle * 180) / Math.PI;
    goalPitch = THREE.MathUtils.clamp(spec.pitchDeg + sim.fpPitch * 16, 68, 82);

    const bRad = (goalBearing * Math.PI) / 180;
    const pRad = (goalPitch * Math.PI) / 180;
    const fwdX = Math.sin(bRad);
    const fwdZ = -Math.cos(bRad);

    const desiredLookAhead = THREE.MathUtils.clamp(
      spec.distanceM / zoomFactor,
      spec.minDistanceM,
      spec.maxDistanceM
    );
    // Guarantee center elevation never dips below ground so camera eye stays right at head height
    const maxSafeD = (eyeY - (playerGroundY + 0.35)) / Math.max(0.14, Math.cos(pRad));
    goalDistanceM = THREE.MathUtils.clamp(
      Math.min(desiredLookAhead, maxSafeD),
      spec.minSafeDistM,
      spec.maxDistanceM
    );
    const horizAhead = goalDistanceM * Math.sin(pRad);
    goalX = sim.x + fwdX * horizAhead;
    goalZ = sim.z + fwdZ * horizAhead;
    goalElevation = Math.max(playerGroundY + 0.35, eyeY - goalDistanceM * Math.cos(pRad));

    posLambda = 14.5;
    elevLambda = 14.0;
    distLambda = 11.0;
    pitchLambda = 12.0;
    rotLambda = 13.5;
  } else if (isSparrow || cameraPreset === 'perspective') {
    if (isSparrow) {
      const spec = CAMERA_PRESET_SPECS.perspectiveSparrow;
      activeSpec = spec;
      const isFlying = sparrowController.mode === 'flying';
      const lookYaw = sparrowChaseCam.yaw;
      const speedPull = THREE.MathUtils.clamp(sim.speed * 0.38, 0, 12);
      const altitudePull = Math.min(18, Math.max(0, sim.y - playerGroundY) * 0.45);

      // Sparrow yaw=0 faces +Z (South = bearing 180°); yaw=PI faces -Z (North = bearing 0°)
      goalBearing = 180 - (lookYaw * 180) / Math.PI;
      goalPitch = isFlying ? 67 : 63;
      desiredBaseDist = THREE.MathUtils.clamp(
        (spec.distanceM + speedPull + altitudePull) / zoomFactor,
        spec.minDistanceM,
        spec.maxDistanceM
      );
      leadOffsetM = THREE.MathUtils.clamp(
        spec.leadDistM + sim.speed * 0.28,
        spec.leadDistM,
        12
      );
      goalElevation = actorBaseY + spec.targetHeightM;
      posLambda = 9.0;
      elevLambda = 8.0;
      distLambda = 7.0;
      pitchLambda = 6.5;
      rotLambda = 8.0;
    } else {
      // Omuz Arkası (perspective) for Walking & Vehicle
      const spec = isWalking
        ? CAMERA_PRESET_SPECS.perspectiveWalk
        : CAMERA_PRESET_SPECS.perspectiveVehicle;
      activeSpec = spec;

      // Gently auto-recenter manual camera orbit while walking/driving forward
      if (!isPointerDragging && Math.abs(sim.speed) > 0.9 && Math.abs(sim.isoYawOffset) > 0.001) {
        sim.isoYawOffset = THREE.MathUtils.damp(sim.isoYawOffset, 0, 1.35, safeDt);
      }

      const absSpeed = Math.abs(sim.speed);
      const speedPull = isWalking ? 0 : THREE.MathUtils.clamp(absSpeed * 0.24, 0, 6.5);
      desiredBaseDist = THREE.MathUtils.clamp(
        (spec.distanceM + speedPull) / zoomFactor,
        spec.minDistanceM,
        spec.maxDistanceM
      );
      leadOffsetM = isWalking
        ? spec.leadDistM
        : THREE.MathUtils.clamp(spec.leadDistM + absSpeed * 0.22, spec.leadDistM, 11.5);
      shoulderOffsetM = spec.shoulderRightM;

      goalBearing = (-sim.heading * 180) / Math.PI + (sim.isoYawOffset * 180) / Math.PI;
      goalPitch = spec.pitchDeg;
      goalElevation = playerGroundY + spec.targetHeightM;

      posLambda = 9.5;
      elevLambda = 8.5;
      distLambda = 7.2;
      pitchLambda = 6.2;
      rotLambda = 5.8;
    }
  } else if (cameraPreset === 'close') {
    // Yakın mode — close angled diorama with building/wall collision & ground clearance
    const spec = isWalking
      ? CAMERA_PRESET_SPECS.closeWalk
      : CAMERA_PRESET_SPECS.closeVehicle;
    activeSpec = spec;

    const absSpeed = Math.abs(sim.speed);
    desiredBaseDist = THREE.MathUtils.clamp(
      (spec.distanceM + (isWalking ? 0 : Math.min(8, absSpeed * 0.25))) / zoomFactor,
      spec.minDistanceM,
      spec.maxDistanceM
    );
    leadOffsetM = THREE.MathUtils.clamp(spec.leadDistM + absSpeed * 0.18, 0, 8.5);
    goalBearing = -45 - (sim.isoYawOffset * 180) / Math.PI;
    goalPitch = spec.pitchDeg;
    goalElevation = playerGroundY + spec.targetHeightM;

    posLambda = 8.2;
    elevLambda = 7.5;
    distLambda = 6.8;
    pitchLambda = 6.0;
    rotLambda = 8.0;
  } else if (cameraPreset === 'overview') {
    // Geniş mode — wide city panorama
    const spec = CAMERA_PRESET_SPECS.overview;
    desiredBaseDist = THREE.MathUtils.clamp(
      spec.distanceM / zoomFactor,
      spec.minDistanceM,
      spec.maxDistanceM
    );
    goalDistanceM = desiredBaseDist;
    const lead = THREE.MathUtils.clamp(Math.abs(sim.speed) * 0.25, 0, 12);
    const fwdSign = sim.speed >= -0.2 ? 1 : -1;
    goalX = sim.x - Math.sin(sim.heading) * lead * fwdSign;
    goalZ = sim.z - Math.cos(sim.heading) * lead * fwdSign;
    goalElevation = playerGroundY + spec.targetHeightM;
    goalPitch = spec.pitchDeg;
    goalBearing = -45 - (sim.isoYawOffset * 180) / Math.PI;

    posLambda = 6.5;
    elevLambda = 6.0;
    distLambda = 5.8;
    pitchLambda = 5.5;
    rotLambda = 7.5;
  } else {
    // İzometrik mode — classic Aydın neighborhood diorama
    const spec = CAMERA_PRESET_SPECS.isometric;
    desiredBaseDist = THREE.MathUtils.clamp(
      spec.distanceM / zoomFactor,
      spec.minDistanceM,
      spec.maxDistanceM
    );
    goalDistanceM = desiredBaseDist;
    const lead = THREE.MathUtils.clamp(Math.abs(sim.speed) * 0.28, 0, 10);
    const fwdSign = sim.speed >= -0.2 ? 1 : -1;
    goalX = sim.x - Math.sin(sim.heading) * lead * fwdSign;
    goalZ = sim.z - Math.cos(sim.heading) * lead * fwdSign;
    goalElevation = playerGroundY + spec.targetHeightM;
    goalPitch = spec.pitchDeg;
    goalBearing = -45 - (sim.isoYawOffset * 180) / Math.PI;

    posLambda = 7.5;
    elevLambda = 7.0;
    distLambda = 6.2;
    pitchLambda = 5.8;
    rotLambda = 8.0;
  }

  // Building / wall collision avoidance & minimum ground clearance for Omuz Arkası & Yakın
  if (activeSpec && activeSpec.enableOcclusion) {
    const bRad = (goalBearing * Math.PI) / 180;
    const pRad = (goalPitch * Math.PI) / 180;
    const fwdX = Math.sin(bRad);
    const fwdZ = -Math.cos(bRad);
    const rightX = Math.cos(bRad);
    const rightZ = Math.sin(bRad);

    // Direction of actor movement for look-ahead lead
    let leadDirX = fwdX;
    let leadDirZ = fwdZ;
    if (isSparrow) {
      leadDirX = Math.sin(sparrowController.yaw);
      leadDirZ = Math.cos(sparrowController.yaw);
    } else if (cameraPreset === 'close') {
      const fwdSign = sim.speed >= -0.2 ? 1 : -1;
      leadDirX = -Math.sin(sim.heading) * fwdSign;
      leadDirZ = -Math.cos(sim.heading) * fwdSign;
    }

    const baseGoalX = sim.x + leadDirX * leadOffsetM + rightX * shoulderOffsetM;
    const baseGoalZ = sim.z + leadDirZ * leadOffsetM + rightZ * shoulderOffsetM;

    // Desired unobstructed 3D eye position
    const desiredEyeX = baseGoalX - fwdX * desiredBaseDist * Math.sin(pRad);
    const desiredEyeY = goalElevation + desiredBaseDist * Math.cos(pRad);
    const desiredEyeZ = baseGoalZ - fwdZ * desiredBaseDist * Math.sin(pRad);

    // Raycast from player's torso/shoulder height to desired eye against BOTH OSM buildings & landmarks
    const originY = actorBaseY + activeSpec.targetHeightM;
    const cBuildings = dynamicBuildings
      ? dynamicBuildings.computeCameraClearanceFraction(
          sim.x,
          originY,
          sim.z,
          desiredEyeX,
          desiredEyeY,
          desiredEyeZ,
          activeSpec.wallPadM
        )
      : 1.0;
    const cColliders = colliders
      ? computeColliderClearanceFraction(
          sim.x,
          originY,
          sim.z,
          desiredEyeX,
          desiredEyeY,
          desiredEyeZ,
          colliders,
          activeSpec.wallPadM
        )
      : 1.0;

    const rawClearance = Math.min(cBuildings, cColliders);

    // Asymmetric smooth damping: fast pull-in before hitting a wall, velvety ease-out after passing it
    const occLambda = rawClearance < camState.occlusionFactor ? 14.0 : 3.8;
    camState.occlusionFactor = THREE.MathUtils.damp(
      camState.occlusionFactor,
      rawClearance,
      occLambda,
      safeDt
    );

    const safeDist = Math.max(activeSpec.minSafeDistM, desiredBaseDist * camState.occlusionFactor);
    goalDistanceM = safeDist;

    // When walls tighten the camera, smoothly pull focus back toward the character so they stay clearly framed
    const offsetScale = THREE.MathUtils.clamp((camState.occlusionFactor - 0.35) / 0.55, 0.15, 1.0);
    goalX = sim.x + (leadDirX * leadOffsetM + rightX * shoulderOffsetM) * offsetScale;
    goalZ = sim.z + (leadDirZ * leadOffsetM + rightZ * shoulderOffsetM) * offsetScale;

    // Lift pitch slightly when squeezed against a close wall so the camera looks over the character cleanly
    if (camState.occlusionFactor < 0.78) {
      const squeeze = (0.78 - camState.occlusionFactor) / 0.78;
      goalPitch = Math.max(42, goalPitch - squeeze * 18);
    }

    // Enforce minimum camera eye height above terrain at the resolved eye position
    const adjPRad = (goalPitch * Math.PI) / 180;
    const safeEyeX = goalX - fwdX * safeDist * Math.sin(adjPRad);
    const safeEyeZ = goalZ - fwdZ * safeDist * Math.sin(adjPRad);
    const groundAtEye = getWalkableSurfaceHeightAt(safeEyeX, safeEyeZ);
    const minEyeY = Math.max(actorBaseY, groundAtEye) + activeSpec.minEyeHeightM;
    const curEyeY = goalElevation + safeDist * Math.cos(adjPRad);

    if (curEyeY < minEyeY) {
      const neededCos = THREE.MathUtils.clamp(
        (minEyeY - goalElevation) / Math.max(1.5, safeDist),
        0.15,
        0.92
      );
      const liftedPitchDeg = (Math.acos(neededCos) * 180) / Math.PI;
      goalPitch = Math.min(goalPitch, liftedPitchDeg);
    }
  } else {
    // Relax occlusion factor smoothly when in aerial / first-person / title modes
    camState.occlusionFactor = THREE.MathUtils.damp(camState.occlusionFactor, 1.0, 5.0, safeDt);
  }

  // Smooth transition blending whenever switching between camera modes (eliminates abrupt jumps)
  if (camState.transitionTimer > 0) {
    const tBlend = Math.min(1, camState.transitionTimer / 0.95);
    posLambda = THREE.MathUtils.lerp(posLambda, 5.6, tBlend);
    elevLambda = THREE.MathUtils.lerp(elevLambda, 5.4, tBlend);
    distLambda = THREE.MathUtils.lerp(distLambda, 5.0, tBlend);
    pitchLambda = THREE.MathUtils.lerp(pitchLambda, 5.0, tBlend);
    rotLambda = THREE.MathUtils.lerp(rotLambda, 5.2, tBlend);
  }

  if (!camState.initialized) {
    camState.x = goalX;
    camState.z = goalZ;
    camState.elevation = goalElevation;
    camState.distanceM = goalDistanceM;
    camState.pitch = goalPitch;
    camState.bearing = goalBearing;
    camState.zoom = distanceMetersToMapZoom(map, camState.distanceM);
    camState.initialized = true;
  } else {
    camState.x = THREE.MathUtils.damp(camState.x, goalX, posLambda, safeDt);
    camState.z = THREE.MathUtils.damp(camState.z, goalZ, posLambda, safeDt);
    camState.elevation = THREE.MathUtils.damp(camState.elevation, goalElevation, elevLambda, safeDt);
    camState.distanceM = dampLogDistance(camState.distanceM, goalDistanceM, distLambda, safeDt);
    camState.pitch = THREE.MathUtils.damp(camState.pitch, goalPitch, pitchLambda, safeDt);
    camState.bearing = dampAngleDeg(camState.bearing, goalBearing, rotLambda, safeDt);
    camState.zoom = distanceMetersToMapZoom(map, camState.distanceM);
  }

  lookCurrent.set(camState.x, camState.elevation, camState.z);

  const centerLngLat = worldXZToLngLat(camState.x, camState.z);
  map.jumpTo({
    center: centerLngLat,
    elevation: camState.elevation,
    zoom: camState.zoom,
    pitch: camState.pitch,
    bearing: camState.bearing,
  });

  // Snap directional shadow camera cleanly around the player / focal point
  const snapSunX = Math.round(lookCurrent.x / shadowTexel) * shadowTexel;
  const snapSunZ = Math.round(lookCurrent.z / shadowTexel) * shadowTexel;
  sunLight.target.position.set(snapSunX, lookCurrent.y, snapSunZ);
  sunLight.position.set(
    snapSunX + sunPos[0] * 1.85,
    lookCurrent.y + sunPos[1] * 1.85,
    snapSunZ + sunPos[2] * 1.85
  );

  return {
    bearingDeg: camState.bearing,
    zoom: camState.zoom,
  };
}
