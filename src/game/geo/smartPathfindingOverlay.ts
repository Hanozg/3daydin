import type { Map as MapLibreMap } from 'maplibre-gl';
import * as THREE from 'three';
import { getWalkableSurfaceHeightAt } from '../terrain';
import { AYDIN_MAIN_BOULEVARDS, AYDIN_WORLD_BOUNDS, latLngToWorldXZ } from './aydinGeo';

export type SmartPathObjectiveKind = 'errand' | 'landmark' | 'home';

export interface SmartPathObjectiveTarget {
  id: string;
  label: string;
  kind: SmartPathObjectiveKind;
  x: number;
  z: number;
}

export interface SmartPathUpdateParams {
  dt: number;
  elapsed: number;
  enabled: boolean;
  playerX: number;
  playerZ: number;
  isWalking: boolean;
  isSparrow: boolean;
  target: SmartPathObjectiveTarget | null;
  goldenWarmth: number;
  nightMix: number;
}

export interface SmartPathfindingOverlay {
  group: THREE.Group;
  ingestFromMap: (map: MapLibreMap) => void;
  update: (params: SmartPathUpdateParams) => void;
  dispose: () => void;
}

interface RoadEdge {
  to: number;
  len: number;
  isPedestrian: boolean;
  isMainRoad: boolean;
}

interface RoadNode {
  id: number;
  x: number;
  z: number;
  edges: RoadEdge[];
}

const CELL_SIZE_M = 34;
const MERGE_GRID_M = 4.2;
const MAX_SUBDIV_LEN_M = 24;
const MAX_ROAD_NODES = 8500;
const MAX_SPINE_POINTS = 260;

const EXCLUDED_ROAD_CLASSES = new Set([
  'rail',
  'transit',
  'ferry',
  'aerialway',
  'raceway',
  'pier',
  'busway',
]);

const PEDESTRIAN_ROAD_CLASSES = new Set([
  'path',
  'pedestrian',
  'footway',
  'steps',
  'cycleway',
  'living_street',
  'bridleway',
]);

const MAIN_ROAD_CLASSES = new Set([
  'motorway',
  'trunk',
  'primary',
  'secondary',
  'tertiary',
]);

const OBJECTIVE_COLORS: Record<SmartPathObjectiveKind, number> = {
  landmark: 0xd98a2b, // Warm Aegean amber-gold
  errand: 0x4f9147, // Olive-sage green
  home: 0xc85a32, // Terracotta warmth
};

function createPathRibbonTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 64);

    // 1. Subtle soft-edged ground glow corridor along the centerline
    const bandGrad = ctx.createLinearGradient(0, 0, 0, 64);
    bandGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
    bandGrad.addColorStop(0.22, 'rgba(255, 255, 255, 0.14)');
    bandGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.34)');
    bandGrad.addColorStop(0.78, 'rgba(255, 255, 255, 0.14)');
    bandGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = bandGrad;
    ctx.fillRect(0, 0, 256, 64);

    // 2. Delicate rounded dash / breadcrumb pearls along the spine
    ctx.fillStyle = 'rgba(255, 252, 244, 0.58)';
    for (const cx of [38, 92, 214]) {
      ctx.beginPath();
      ctx.ellipse(cx, 32, 12, 4.4, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. Soft directional chevron (pointing toward +u, i.e. toward the objective)
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Outer halo stroke
    ctx.strokeStyle = 'rgba(255, 248, 232, 0.35)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(132, 15);
    ctx.lineTo(164, 32);
    ctx.lineTo(132, 49);
    ctx.stroke();

    // Crisp inner chevron core
    ctx.strokeStyle = 'rgba(255, 253, 246, 0.94)';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(132, 15);
    ctx.lineTo(164, 32);
    ctx.lineTo(132, 49);
    ctx.stroke();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  tex.needsUpdate = true;
  return tex;
}

function createDestinationRingTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 256);

    // Soft radial halo
    const rad = ctx.createRadialGradient(128, 128, 34, 128, 128, 122);
    rad.addColorStop(0.0, 'rgba(255, 252, 244, 0.0)');
    rad.addColorStop(0.55, 'rgba(255, 252, 244, 0.24)');
    rad.addColorStop(0.76, 'rgba(255, 252, 244, 0.08)');
    rad.addColorStop(1.0, 'rgba(255, 252, 244, 0.0)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, 256, 256);

    // Delicate segmented compass ring
    ctx.save();
    ctx.translate(128, 128);
    ctx.strokeStyle = 'rgba(255, 253, 247, 0.88)';
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    const segments = 8;
    const step = (Math.PI * 2) / segments;
    for (let i = 0; i < segments; i++) {
      const a0 = i * step + 0.14;
      const a1 = (i + 1) * step - 0.14;
      ctx.beginPath();
      ctx.arc(0, 0, 92, a0, a1);
      ctx.stroke();
    }

    // Fine inner ring
    ctx.strokeStyle = 'rgba(255, 253, 247, 0.45)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 62, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  tex.needsUpdate = true;
  return tex;
}

class MinHeap {
  private ids: number[] = [];
  private scores: number[] = [];

  clear() {
    this.ids.length = 0;
    this.scores.length = 0;
  }

  get size(): number {
    return this.ids.length;
  }

  push(id: number, score: number) {
    let idx = this.ids.length;
    this.ids.push(id);
    this.scores.push(score);
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (this.scores[parent] <= score) break;
      this.ids[idx] = this.ids[parent];
      this.scores[idx] = this.scores[parent];
      idx = parent;
    }
    this.ids[idx] = id;
    this.scores[idx] = score;
  }

  pop(): number {
    const top = this.ids[0];
    const lastId = this.ids.pop()!;
    const lastScore = this.scores.pop()!;
    const len = this.ids.length;
    if (len > 0) {
      let idx = 0;
      while (true) {
        const left = (idx << 1) + 1;
        const right = left + 1;
        let smallest = idx;
        let smallestScore = lastScore;
        if (left < len && this.scores[left] < smallestScore) {
          smallest = left;
          smallestScore = this.scores[left];
        }
        if (right < len && this.scores[right] < smallestScore) {
          smallest = right;
        }
        if (smallest === idx) break;
        this.ids[idx] = this.ids[smallest];
        this.scores[idx] = this.scores[smallest];
        idx = smallest;
      }
      this.ids[idx] = lastId;
      this.scores[idx] = lastScore;
    }
    return top;
  }
}

export function createSmartPathfindingOverlay(
  scene: THREE.Scene,
  maxAnisotropy: number
): SmartPathfindingOverlay {
  const group = new THREE.Group();
  group.name = 'smart-pathfinding-overlay';
  group.visible = false;
  scene.add(group);

  // --- Street Navigation Graph ---
  const nodes: RoadNode[] = [];
  const mergeKeyToNodeId = new Map<string, number>();
  const spatialCells = new Map<string, number[]>();
  const edgeKeys = new Set<string>();
  let graphVersion = 0;

  const getOrCreateNode = (x: number, z: number): number => {
    const mx = Math.round(x / MERGE_GRID_M);
    const mz = Math.round(z / MERGE_GRID_M);
    const mKey = `${mx},${mz}`;
    const existing = mergeKeyToNodeId.get(mKey);
    if (existing !== undefined) return existing;
    if (nodes.length >= MAX_ROAD_NODES) return -1;

    const id = nodes.length;
    const node: RoadNode = { id, x, z, edges: [] };
    nodes.push(node);
    mergeKeyToNodeId.set(mKey, id);

    const cx = Math.floor(x / CELL_SIZE_M);
    const cz = Math.floor(z / CELL_SIZE_M);
    const cKey = `${cx},${cz}`;
    let cell = spatialCells.get(cKey);
    if (!cell) {
      cell = [];
      spatialCells.set(cKey, cell);
    }
    cell.push(id);
    return id;
  };

  const addUndirectedEdge = (
    aId: number,
    bId: number,
    isPedestrian: boolean,
    isMainRoad: boolean
  ): boolean => {
    if (aId < 0 || bId < 0 || aId === bId) return false;
    const lo = aId < bId ? aId : bId;
    const hi = aId < bId ? bId : aId;
    const eKey = `${lo}:${hi}`;
    if (edgeKeys.has(eKey)) return false;

    const na = nodes[aId];
    const nb = nodes[bId];
    const len = Math.hypot(nb.x - na.x, nb.z - na.z);
    if (len < 0.8 || len > 95) return false;

    edgeKeys.add(eKey);
    na.edges.push({ to: bId, len, isPedestrian, isMainRoad });
    nb.edges.push({ to: aId, len, isPedestrian, isMainRoad });
    return true;
  };

  const ingestPolylineXZ = (
    pts: Array<[number, number]>,
    isPedestrian: boolean,
    isMainRoad: boolean
  ): number => {
    if (pts.length < 2) return 0;
    let added = 0;

    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      if (
        ax < AYDIN_WORLD_BOUNDS.minX - 120 ||
        ax > AYDIN_WORLD_BOUNDS.maxX + 120 ||
        az < AYDIN_WORLD_BOUNDS.minZ - 120 ||
        az > AYDIN_WORLD_BOUNDS.maxZ + 120
      ) {
        continue;
      }
      const segLen = Math.hypot(bx - ax, bz - az);
      if (segLen < 1.5) continue;

      const steps = Math.max(1, Math.ceil(segLen / MAX_SUBDIV_LEN_M));
      let prevId = getOrCreateNode(ax, az);
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const nx = ax + (bx - ax) * t;
        const nz = az + (bz - az) * t;
        const nextId = getOrCreateNode(nx, nz);
        if (addUndirectedEdge(prevId, nextId, isPedestrian, isMainRoad)) {
          added++;
        }
        prevId = nextId;
      }
    }
    return added;
  };

  // Stitch nearby street nodes that belong to crossing streets across tile seams
  const stitchNearbyIntersections = (startIdx: number) => {
    const maxStitchDistSq = 11.5 * 11.5;
    for (let i = startIdx; i < nodes.length; i++) {
      const n = nodes[i];
      const cx = Math.floor(n.x / CELL_SIZE_M);
      const cz = Math.floor(n.z / CELL_SIZE_M);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const cell = spatialCells.get(`${cx + dx},${cz + dz}`);
          if (!cell) continue;
          for (let k = 0; k < cell.length; k++) {
            const otherId = cell[k];
            if (otherId === n.id || otherId >= i) continue;
            const o = nodes[otherId];
            const ddx = o.x - n.x;
            const ddz = o.z - n.z;
            if (ddx * ddx + ddz * ddz <= maxStitchDistSq) {
              addUndirectedEdge(n.id, otherId, false, false);
            }
          }
        }
      }
    }
  };

  // Seed guaranteed instant Aydın boulevard backbone before tiles finish streaming
  {
    const prevCount = nodes.length;
    for (let i = 0; i < AYDIN_MAIN_BOULEVARDS.length; i++) {
      const corridor = AYDIN_MAIN_BOULEVARDS[i];
      const pts: Array<[number, number]> = corridor.latLngs.map(([lat, lng]) =>
        latLngToWorldXZ(lat, lng)
      );
      ingestPolylineXZ(pts, false, true);
    }
    stitchNearbyIntersections(prevCount);
    graphVersion++;
  }

  const ingestFromMap = (map: MapLibreMap) => {
    if (!map.isStyleLoaded() || nodes.length >= MAX_ROAD_NODES) return;
    const prevCount = nodes.length;
    let addedEdges = 0;

    try {
      const features = map.querySourceFeatures('openmaptiles', {
        sourceLayer: 'transportation',
      });

      for (let i = 0; i < features.length; i++) {
        if (nodes.length >= MAX_ROAD_NODES) break;
        const feat = features[i];
        const geom = feat.geometry;
        if (!geom) continue;

        const props = (feat.properties ?? {}) as Record<string, unknown>;
        const cls = String(props.class ?? '');
        if (EXCLUDED_ROAD_CLASSES.has(cls)) continue;
        if (props.brunnel === 'tunnel') continue;

        const isPedestrian = PEDESTRIAN_ROAD_CLASSES.has(cls);
        const isMainRoad = MAIN_ROAD_CLASSES.has(cls);

        const lines: number[][][] =
          geom.type === 'LineString'
            ? [geom.coordinates]
            : geom.type === 'MultiLineString'
              ? geom.coordinates
              : [];

        for (let l = 0; l < lines.length; l++) {
          const line = lines[l];
          if (!line || line.length < 2) continue;
          const worldPts: Array<[number, number]> = new Array(line.length);
          for (let k = 0; k < line.length; k++) {
            worldPts[k] = latLngToWorldXZ(line[k][1], line[k][0]);
          }
          addedEdges += ingestPolylineXZ(worldPts, isPedestrian, isMainRoad);
        }
      }
    } catch {
      // Tiles still loading
    }

    if (addedEdges > 0 || nodes.length > prevCount) {
      stitchNearbyIntersections(prevCount);
      graphVersion++;
    }
  };

  // Find up to `maxCount` nearest road nodes around (x, z) within `maxRadiusM`
  const findNearestRoadNodes = (
    x: number,
    z: number,
    maxRadiusM: number,
    maxCount: number
  ): Array<{ id: number; dist: number }> => {
    const results: Array<{ id: number; dist: number }> = [];
    const maxRadiusSq = maxRadiusM * maxRadiusM;
    const cellRadius = Math.ceil(maxRadiusM / CELL_SIZE_M);
    const cx = Math.floor(x / CELL_SIZE_M);
    const cz = Math.floor(z / CELL_SIZE_M);

    for (let dx = -cellRadius; dx <= cellRadius; dx++) {
      for (let dz = -cellRadius; dz <= cellRadius; dz++) {
        const cell = spatialCells.get(`${cx + dx},${cz + dz}`);
        if (!cell) continue;
        for (let k = 0; k < cell.length; k++) {
          const id = cell[k];
          const n = nodes[id];
          if (n.edges.length === 0) continue;
          const ddx = n.x - x;
          const ddz = n.z - z;
          const dSq = ddx * ddx + ddz * ddz;
          if (dSq > maxRadiusSq) continue;
          const dist = Math.sqrt(dSq);

          if (results.length < maxCount) {
            results.push({ id, dist });
            results.sort((a, b) => a.dist - b.dist);
          } else if (dist < results[results.length - 1].dist) {
            results[results.length - 1] = { id, dist };
            results.sort((a, b) => a.dist - b.dist);
          }
        }
      }
    }
    return results;
  };

  // Reusable A* buffers
  const openHeap = new MinHeap();
  const gScore = new Map<number, number>();
  const cameFrom = new Map<number, number>();
  const closed = new Set<number>();

  const solveStreetPath = (
    startX: number,
    startZ: number,
    goalX: number,
    goalZ: number,
    isWalking: boolean
  ): Array<[number, number]> => {
    const directDist = Math.hypot(goalX - startX, goalZ - startZ);
    if (directDist <= 26 || nodes.length < 4) {
      return [
        [startX, startZ],
        [goalX, goalZ],
      ];
    }

    const startAnchors = findNearestRoadNodes(startX, startZ, 125, 4);
    const goalAnchors = findNearestRoadNodes(goalX, goalZ, 155, 4);
    if (startAnchors.length === 0 || goalAnchors.length === 0) {
      return [
        [startX, startZ],
        [goalX, goalZ],
      ];
    }

    const GOAL_VIRTUAL_ID = -2;
    const goalAnchorCost = new Map<number, number>();
    for (let i = 0; i < goalAnchors.length; i++) {
      goalAnchorCost.set(goalAnchors[i].id, goalAnchors[i].dist * 1.15);
    }

    openHeap.clear();
    gScore.clear();
    cameFrom.clear();
    closed.clear();

    for (let i = 0; i < startAnchors.length; i++) {
      const a = startAnchors[i];
      const initG = a.dist * 1.15;
      const n = nodes[a.id];
      const h = Math.hypot(goalX - n.x, goalZ - n.z) * 0.92;
      gScore.set(a.id, initG);
      cameFrom.set(a.id, -1);
      openHeap.push(a.id, initG + h);
    }

    let expanded = 0;
    const MAX_EXPANDED = 1900;
    let reachedGoal = false;
    let bestPartialId = startAnchors[0].id;
    let bestPartialDist = Infinity;

    while (openHeap.size > 0 && expanded < MAX_EXPANDED) {
      const currId = openHeap.pop();
      if (currId === GOAL_VIRTUAL_ID) {
        reachedGoal = true;
        break;
      }
      if (closed.has(currId)) continue;
      closed.add(currId);
      expanded++;

      const currNode = nodes[currId];
      const currG = gScore.get(currId) ?? Infinity;
      const dToGoal = Math.hypot(goalX - currNode.x, goalZ - currNode.z);
      if (dToGoal < bestPartialDist) {
        bestPartialDist = dToGoal;
        bestPartialId = currId;
      }

      // Check connection into goal virtual node
      const goalEdgeCost = goalAnchorCost.get(currId);
      if (goalEdgeCost !== undefined) {
        const candG = currG + goalEdgeCost;
        if (candG < (gScore.get(GOAL_VIRTUAL_ID) ?? Infinity)) {
          gScore.set(GOAL_VIRTUAL_ID, candG);
          cameFrom.set(GOAL_VIRTUAL_ID, currId);
          openHeap.push(GOAL_VIRTUAL_ID, candG);
        }
      }

      // Explore street edges
      const edges = currNode.edges;
      for (let e = 0; e < edges.length; e++) {
        const edge = edges[e];
        if (closed.has(edge.to)) continue;
        let mult = 1.0;
        if (isWalking) {
          mult = edge.isPedestrian ? 0.92 : edge.isMainRoad ? 1.04 : 1.0;
        } else {
          mult = edge.isPedestrian ? 1.48 : edge.isMainRoad ? 0.94 : 1.02;
        }
        const tentativeG = currG + edge.len * mult;
        if (tentativeG < (gScore.get(edge.to) ?? Infinity)) {
          gScore.set(edge.to, tentativeG);
          cameFrom.set(edge.to, currId);
          const nextNode = nodes[edge.to];
          const h = Math.hypot(goalX - nextNode.x, goalZ - nextNode.z) * 0.92;
          openHeap.push(edge.to, tentativeG + h);
        }
      }
    }

    const endChainId = reachedGoal ? cameFrom.get(GOAL_VIRTUAL_ID) : bestPartialId;
    if (endChainId === undefined || endChainId < 0) {
      return [
        [startX, startZ],
        [goalX, goalZ],
      ];
    }

    // Reconstruct street node sequence
    const reversed: Array<[number, number]> = [];
    let cursor: number | undefined = endChainId;
    let safety = 0;
    while (cursor !== undefined && cursor >= 0 && safety < 512) {
      const n = nodes[cursor];
      reversed.push([n.x, n.z]);
      cursor = cameFrom.get(cursor);
      safety++;
    }
    reversed.reverse();

    const rawPath: Array<[number, number]> = [[startX, startZ]];
    for (let i = 0; i < reversed.length; i++) {
      const p = reversed[i];
      const prev = rawPath[rawPath.length - 1];
      if (Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 2.2) {
        rawPath.push(p);
      }
    }
    const last = rawPath[rawPath.length - 1];
    if (Math.hypot(goalX - last[0], goalZ - last[1]) > 2.0) {
      rawPath.push([goalX, goalZ]);
    }

    // Reject extreme detours if the street graph was sparse in outer hills
    let polyLen = 0;
    for (let i = 1; i < rawPath.length; i++) {
      polyLen += Math.hypot(rawPath[i][0] - rawPath[i - 1][0], rawPath[i][1] - rawPath[i - 1][1]);
    }
    if (!reachedGoal && bestPartialDist > directDist * 0.65) {
      return [
        [startX, startZ],
        [goalX, goalZ],
      ];
    }
    if (polyLen > Math.max(directDist * 2.55, directDist + 240)) {
      return [
        [startX, startZ],
        [goalX, goalZ],
      ];
    }

    return rawPath;
  };

  // Gentle Chaikin corner rounding + uniform resampling for organic ground hugging
  const smoothAndResamplePath = (raw: Array<[number, number]>): Array<[number, number]> => {
    if (raw.length < 2) return raw;
    let pts = raw;

    // 2 Chaikin passes keep endpoints anchored while softening sharp street corners
    for (let pass = 0; pass < 2; pass++) {
      if (pts.length <= 2) break;
      const next: Array<[number, number]> = [pts[0]];
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (segLen < 3.0) {
          next.push(b);
          continue;
        }
        if (i > 0) {
          next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
        }
        if (i < pts.length - 2) {
          next.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
        }
      }
      next.push(pts[pts.length - 1]);
      pts = next;
    }

    // Measure total length and choose uniform sample step fitting inside MAX_SPINE_POINTS
    let totalLen = 0;
    for (let i = 1; i < pts.length; i++) {
      totalLen += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    }
    if (totalLen < 1.0) return pts;

    const stepM = Math.max(2.4, totalLen / (MAX_SPINE_POINTS - 2));
    const sampled: Array<[number, number]> = [pts[0]];
    let carry = 0;

    for (let i = 1; i < pts.length && sampled.length < MAX_SPINE_POINTS - 1; i++) {
      let ax = pts[i - 1][0];
      let az = pts[i - 1][1];
      const bx = pts[i][0];
      const bz = pts[i][1];
      let segLen = Math.hypot(bx - ax, bz - az);
      if (segLen < 1e-4) continue;
      const ux = (bx - ax) / segLen;
      const uz = (bz - az) / segLen;

      while (carry + segLen >= stepM && sampled.length < MAX_SPINE_POINTS - 1) {
        const advance = stepM - carry;
        ax += ux * advance;
        az += uz * advance;
        sampled.push([ax, az]);
        segLen -= advance;
        carry = 0;
      }
      carry += segLen;
    }

    const endPt = pts[pts.length - 1];
    const lastSampled = sampled[sampled.length - 1];
    if (Math.hypot(endPt[0] - lastSampled[0], endPt[1] - lastSampled[1]) > 0.5) {
      sampled.push(endPt);
    }
    return sampled;
  };

  // --- Pre-allocated Three.js Ground Ribbon & Destination Halo ---
  const ribbonTex = createPathRibbonTexture(maxAnisotropy);
  const ringTex = createDestinationRingTexture(maxAnisotropy);

  const posArray = new Float32Array(MAX_SPINE_POINTS * 2 * 3);
  const uvArray = new Float32Array(MAX_SPINE_POINTS * 2 * 2);
  const indexArray = new Uint16Array((MAX_SPINE_POINTS - 1) * 6);
  for (let i = 0; i < MAX_SPINE_POINTS - 1; i++) {
    const v0 = i * 2;
    const v1 = v0 + 1;
    const v2 = v0 + 2;
    const v3 = v0 + 3;
    const o = i * 6;
    indexArray[o] = v0;
    indexArray[o + 1] = v2;
    indexArray[o + 2] = v1;
    indexArray[o + 3] = v1;
    indexArray[o + 4] = v2;
    indexArray[o + 5] = v3;
  }

  const ribbonGeo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(posArray, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const uvAttr = new THREE.BufferAttribute(uvArray, 2);
  uvAttr.setUsage(THREE.DynamicDrawUsage);
  ribbonGeo.setAttribute('position', posAttr);
  ribbonGeo.setAttribute('uv', uvAttr);
  ribbonGeo.setIndex(new THREE.BufferAttribute(indexArray, 1));
  ribbonGeo.setDrawRange(0, 0);

  const ribbonMat = new THREE.MeshBasicMaterial({
    map: ribbonTex,
    color: new THREE.Color(OBJECTIVE_COLORS.landmark),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const ribbonMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
  ribbonMesh.frustumCulled = false;
  ribbonMesh.renderOrder = 4;
  group.add(ribbonMesh);

  const ringGeo = new THREE.PlaneGeometry(7.6, 7.6);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    map: ringTex,
    color: new THREE.Color(OBJECTIVE_COLORS.landmark),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const destRingMesh = new THREE.Mesh(ringGeo, ringMat);
  destRingMesh.frustumCulled = false;
  destRingMesh.renderOrder = 4;
  group.add(destRingMesh);

  // Runtime path state
  let currentSpine: Array<[number, number]> = [];
  let lastSolvedTargetId = '';
  let lastSolvedX = 1e9;
  let lastSolvedZ = 1e9;
  let lastSolvedGoalX = 1e9;
  let lastSolvedGoalZ = 1e9;
  let lastSolvedWalking = false;
  let lastSolvedGraphVersion = -1;
  let solveCooldown = 0;
  let currentOpacity = 0;
  const targetColor = new THREE.Color(OBJECTIVE_COLORS.landmark);

  const rebuildRibbonGeometry = (
    spine: Array<[number, number]>,
    playerX: number,
    playerZ: number,
    isWalking: boolean
  ) => {
    const count = Math.min(spine.length, MAX_SPINE_POINTS);
    if (count < 2) {
      ribbonGeo.setDrawRange(0, 0);
      return;
    }

    const baseHalfW = isWalking ? 0.72 : 0.92;
    const uvScalePerMeter = 1 / 7.8;

    let accumDist = 0;
    let totalDist = 0;
    for (let i = 1; i < count; i++) {
      totalDist += Math.hypot(spine[i][0] - spine[i - 1][0], spine[i][1] - spine[i - 1][1]);
    }

    for (let i = 0; i < count; i++) {
      const px = spine[i][0];
      const pz = spine[i][1];
      if (i > 0) {
        accumDist += Math.hypot(px - spine[i - 1][0], pz - spine[i - 1][1]);
      }

      // Compute smooth tangent perpendicular
      const prev = spine[i > 0 ? i - 1 : i];
      const next = spine[i < count - 1 ? i + 1 : i];
      let tx = next[0] - prev[0];
      let tz = next[1] - prev[1];
      const tLen = Math.hypot(tx, tz);
      if (tLen > 1e-4) {
        tx /= tLen;
        tz /= tLen;
      } else {
        tx = 0;
        tz = 1;
      }
      // Right normal in XZ plane
      const nx = -tz;
      const nz = tx;

      // Subtle taper near player (starts smoothly ahead of player) & near destination halo
      const distFromPlayer = Math.hypot(px - playerX, pz - playerZ);
      const startTaper = THREE.MathUtils.smoothstep(distFromPlayer, 2.2, 6.2);
      const endTaper = THREE.MathUtils.smoothstep(totalDist - accumDist, 0.4, 3.2);
      const halfW = baseHalfW * Math.max(0.02, startTaper * (0.28 + 0.72 * endTaper));

      const lx = px - nx * halfW;
      const lz = pz - nz * halfW;
      const rx = px + nx * halfW;
      const rz = pz + nz * halfW;

      const py = getWalkableSurfaceHeightAt(px, pz) + 0.24;

      const vOffset = i * 6;
      posArray[vOffset] = lx;
      posArray[vOffset + 1] = py;
      posArray[vOffset + 2] = lz;
      posArray[vOffset + 3] = rx;
      posArray[vOffset + 4] = py;
      posArray[vOffset + 5] = rz;

      const u = accumDist * uvScalePerMeter;
      const uvOffset = i * 4;
      uvArray[uvOffset] = u;
      uvArray[uvOffset + 1] = 0;
      uvArray[uvOffset + 2] = u;
      uvArray[uvOffset + 3] = 1;
    }

    posAttr.needsUpdate = true;
    uvAttr.needsUpdate = true;
    ribbonGeo.setDrawRange(0, (count - 1) * 6);
  };

  const update = (params: SmartPathUpdateParams) => {
    const {
      dt,
      elapsed,
      enabled,
      playerX,
      playerZ,
      isWalking,
      isSparrow,
      target,
      goldenWarmth,
      nightMix,
    } = params;
    const safeDt = Math.min(Math.max(dt, 0.0001), 0.1);

    const distToGoal = target ? Math.hypot(target.x - playerX, target.z - playerZ) : Infinity;
    const shouldShow = enabled && target !== null && distToGoal > 7.5;

    // Subtle, non-intrusive opacity calibrated for daylight, golden hour, and evening contrast
    const baseVisibleOpacity = THREE.MathUtils.clamp(
      0.66 + goldenWarmth * 0.07 + nightMix * 0.14,
      0.62,
      0.84
    );
    const arrivalFade = target ? THREE.MathUtils.smoothstep(distToGoal, 7.5, 16.0) : 0;
    const desiredOpacity = shouldShow ? baseVisibleOpacity * arrivalFade : 0;

    currentOpacity = THREE.MathUtils.damp(currentOpacity, desiredOpacity, 7.5, safeDt);
    group.visible = currentOpacity > 0.01;
    if (!group.visible) return;

    if (target) {
      targetColor.setHex(OBJECTIVE_COLORS[target.kind]);
      ribbonMat.color.lerp(targetColor, 1 - Math.exp(-6.0 * safeDt));
      ringMat.color.lerp(targetColor, 1 - Math.exp(-6.0 * safeDt));

      solveCooldown = Math.max(0, solveCooldown - safeDt);
      const movedSinceSolve = Math.hypot(playerX - lastSolvedX, playerZ - lastSolvedZ);
      const goalMoved = Math.hypot(target.x - lastSolvedGoalX, target.z - lastSolvedGoalZ);
      const needsResolve =
        currentSpine.length < 2 ||
        target.id !== lastSolvedTargetId ||
        goalMoved > 3.0 ||
        isWalking !== lastSolvedWalking ||
        (solveCooldown <= 0 &&
          (movedSinceSolve > 4.5 || graphVersion !== lastSolvedGraphVersion));

      if (needsResolve) {
        solveCooldown = 0.35;
        lastSolvedTargetId = target.id;
        lastSolvedX = playerX;
        lastSolvedZ = playerZ;
        lastSolvedGoalX = target.x;
        lastSolvedGoalZ = target.z;
        lastSolvedWalking = isWalking;
        lastSolvedGraphVersion = graphVersion;

        const rawPath = isSparrow
          ? [
              [playerX, playerZ] as [number, number],
              [target.x, target.z] as [number, number],
            ]
          : solveStreetPath(playerX, playerZ, target.x, target.z, isWalking);
        currentSpine = smoothAndResamplePath(rawPath);
        rebuildRibbonGeometry(currentSpine, playerX, playerZ, isWalking);
      } else if (movedSinceSolve > 0.45 && currentSpine.length >= 2) {
        // Keep the player-end taper smoothly anchored to live player position without re-solving A*
        rebuildRibbonGeometry(currentSpine, playerX, playerZ, isWalking);
      }

      // Position & gently rotate destination halo at target ground elevation
      const goalY = getWalkableSurfaceHeightAt(target.x, target.z) + 0.26;
      destRingMesh.position.set(target.x, goalY, target.z);
      destRingMesh.rotation.y = elapsed * 0.35;
      const gentleScale = 1.0 + Math.sin(elapsed * 2.0) * 0.04;
      destRingMesh.scale.setScalar(gentleScale);
    }

    // Calm directional flow toward the objective
    ribbonTex.offset.x = (ribbonTex.offset.x - safeDt * 0.56) % 1;

    ribbonMat.opacity = currentOpacity;
    ringMat.opacity = currentOpacity * 0.88;
  };

  const dispose = () => {
    scene.remove(group);
    ribbonGeo.dispose();
    ringGeo.dispose();
    ribbonMat.dispose();
    ringMat.dispose();
    ribbonTex.dispose();
    ringTex.dispose();
    nodes.length = 0;
    mergeKeyToNodeId.clear();
    spatialCells.clear();
    edgeKeys.clear();
  };

  return {
    group,
    ingestFromMap,
    update,
    dispose,
  };
}
