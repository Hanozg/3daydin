import type { Map as MapLibreMap } from 'maplibre-gl';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  AYDIN_MAIN_BOULEVARDS,
  AYDIN_WORLD_BOUNDS,
  doesRingOverlapCustomLandmarkExclusion,
  LANDMARK_REAL_COORDS,
  latLngToWorldXZ,
} from './aydinGeo';
import { ROAD_PHYSICAL_WIDTHS_M } from './pastelMapStyle';

export interface DynamicBuildingsUpdateParams {
  dt: number;
  elapsed: number;
  focusX: number;
  focusZ: number;
  lampLevel: number;
  goldenWarmth: number;
  nightMix: number;
}

export interface BuildingCollisionResult {
  x: number;
  z: number;
  collided: boolean;
}

export interface DynamicBuildingOverride {
  deleted?: boolean;
  dx?: number;
  dz?: number;
  rotY?: number;
  x?: number;
  z?: number;
}

export interface DynamicBuildingSelection {
  id: string;
  label: string;
  cx: number;
  cz: number;
  origCx: number;
  origCz: number;
  rotY: number;
  heightM: number;
  floors: number;
  isMoved: boolean;
}

export interface DynamicBuildingEditStats {
  movedCount: number;
  deletedCount: number;
}

export interface AydinDynamicBuildings {
  group: THREE.Group;
  ingestFromMap: (map: MapLibreMap) => void;
  update: (params: DynamicBuildingsUpdateParams) => void;
  computeCameraClearanceFraction: (
    originX: number,
    originY: number,
    originZ: number,
    eyeX: number,
    eyeY: number,
    eyeZ: number,
    wallPadM?: number
  ) => number;
  resolveActorCollision: (
    prevX: number,
    prevZ: number,
    nextX: number,
    nextZ: number,
    radius: number
  ) => BuildingCollisionResult;
  purgeExcludedBuildings: () => void;
  // Sandbox dynamic OSM building editing API
  setSandboxActive: (active: boolean) => void;
  pickBuildingByRay: (ray: THREE.Ray) => DynamicBuildingSelection | null;
  setHoveredBuilding: (buildingId: string | null) => void;
  selectBuilding: (buildingId: string | null) => DynamicBuildingSelection | null;
  getSelectedBuilding: () => DynamicBuildingSelection | null;
  beginDragBuilding: (buildingId: string) => DynamicBuildingSelection | null;
  moveSelectedBuildingLive: (worldX: number, worldZ: number, gridSnap: boolean) => boolean;
  endDragBuilding: () => void;
  rotateSelectedBuilding: (deltaRad: number) => boolean;
  nudgeSelectedBuilding: (dx: number, dz: number) => boolean;
  deleteSelectedBuilding: () => boolean;
  resetSelectedBuilding: () => boolean;
  resetAllBuildingEdits: () => void;
  undoLastBuildingEdit: () => boolean;
  canUndoBuildingEdit: () => boolean;
  getEditStats: () => DynamicBuildingEditStats;
  exportEditsData: () => {
    deletedBuildingIds: string[];
    movedBuildings: Array<{
      buildingId: string;
      x: number;
      z: number;
      dx: number;
      dz: number;
      rotY: number;
      rotDeg: number;
    }>;
  };
  dispose: () => void;
}

type ShopCategory =
  | 'pharmacy'
  | 'cafe'
  | 'bakery'
  | 'restaurant'
  | 'books'
  | 'market'
  | 'bank'
  | 'boutique'
  | 'service';

interface OsmPoiRecord {
  id: string;
  name: string;
  category: ShopCategory;
  subtitle: string;
  x: number;
  z: number;
  fromLiveOsm: boolean;
}

type RoofStyle = 'flat_terrace' | 'terracotta_hip' | 'penthouse_terrace';
type DistrictStyle = 'standard' | 'cuma' | 'ortamahalle';

interface BuildingFootprintRecord {
  /** Stable unique buildingId derived from original OSM centroid */
  id: string;
  key: string;
  chunkKey: string;
  cx: number;
  cz: number;
  origCx: number;
  origCz: number;
  dx: number;
  dz: number;
  rotY: number;
  radius: number;
  area: number;
  /** Original fitted 2D world XZ ring before user Sandbox transforms */
  origRing: Array<[number, number]>;
  /** Active transformed 2D world XZ ring without closing duplicate */
  ring: Array<[number, number]>;
  heightM: number;
  floors: number;
  seed: number;
  isMainBoulevard: boolean;
  roofStyle: RoofStyle;
  districtStyle: DistrictStyle;
  /** Direct tag on building feature if OSM building itself carries name/shop */
  directName?: string;
  directCategory?: ShopCategory;
  directSubtitle?: string;
}

interface BuildingChunk {
  key: string;
  ix: number;
  iz: number;
  cx: number;
  cz: number;
  records: BuildingFootprintRecord[];
  group: THREE.Group | null;
  built: boolean;
  dirty: boolean;
  visible: boolean;
  signMaterials: THREE.MeshStandardMaterial[];
}

// Spatial chunk & LOD tuning (~300m active radius)
const CHUNK_SIZE_M = 80;
const LOAD_RADIUS_M = 305;
const HIDE_RADIUS_M = 335;
const DISPOSE_RADIUS_M = 560;
const POI_CELL_M = 36;
const ROAD_GRID_CELL_M = 40;
/** Gentle footprint scaling (~88%) so neighborhoods stay full and natural without spilling onto asphalt */
const FOOTPRINT_SHRINK_SCALE = 0.88;
/** Slim facade pad so only buildings directly overlapping asphalt carriageways are trimmed/removed */
const FACADE_PROTRUSION_PAD_M = 0.15;
const BUILDING_EDITS_STORAGE_KEY = 'efeler_osm_building_edits_v1';

interface RoadCorridorSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  halfWidthM: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function getRoadClearanceHalfWidth(roadClass: string): number {
  switch (roadClass) {
    case 'motorway':
    case 'trunk':
    case 'primary':
      // Strictly the 24.0m primary asphalt carriageway (11.5m half) — keeps boulevard storefronts intact
      return ROAD_PHYSICAL_WIDTHS_M.primaryAsphalt * 0.5 - 0.5;
    case 'secondary':
    case 'tertiary':
      // Strictly the 18.4m secondary asphalt carriageway (8.7m half)
      return ROAD_PHYSICAL_WIDTHS_M.secondaryAsphalt * 0.5 - 0.5;
    case 'minor':
    case 'living_street':
      // Drivable 12.6m side-street asphalt core (5.5m half) — preserves dense Efeler neighborhood blocks
      return ROAD_PHYSICAL_WIDTHS_M.minorAsphalt * 0.5 - 0.8;
    case 'service':
    case 'track':
      // Narrow courtyard / service access lanes should not clear inner-block apartments
      return 3.2;
    case 'pedestrian':
    case 'path':
      return 2.6;
    case 'rail':
      return 3.8;
    default:
      return 5.0;
  }
}

function computeTransformedRingXZ(
  origRing: Array<[number, number]>,
  origCx: number,
  origCz: number,
  dx: number,
  dz: number,
  rotY: number
): Array<[number, number]> {
  if (Math.abs(dx) < 1e-5 && Math.abs(dz) < 1e-5 && Math.abs(rotY) < 1e-5) {
    return origRing.map(([x, z]) => [x, z]);
  }
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const out: Array<[number, number]> = new Array(origRing.length);
  for (let i = 0; i < origRing.length; i++) {
    const lx = origRing[i][0] - origCx;
    const lz = origRing[i][1] - origCz;
    const rx = lx * cos + lz * sin;
    const rz = -lx * sin + lz * cos;
    out[i] = [origCx + dx + rx, origCz + dz + rz];
  }
  return out;
}

function isPointInRingXZ(px: number, pz: number, ring: Array<[number, number]>): boolean {
  let inside = false;
  const n = ring.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[i][0];
    const zi = ring[i][1];
    const xj = ring[j][0];
    const zj = ring[j][1];
    const intersect =
      zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function closestPointOnSegment2D(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): { qx: number; qz: number; distSq: number } {
  const ex = bx - ax;
  const ez = bz - az;
  const lenSq = ex * ex + ez * ez;
  let t = 0;
  if (lenSq > 1e-6) {
    t = ((px - ax) * ex + (pz - az) * ez) / lenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  const qx = ax + ex * t;
  const qz = az + ez * t;
  const dx = px - qx;
  const dz = pz - qz;
  return { qx, qz, distSq: dx * dx + dz * dz };
}

function segmentsIntersect2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number
): boolean {
  const rX = bx - ax;
  const rZ = bz - az;
  const sX = dx - cx;
  const sZ = dz - cz;
  const denom = rX * sZ - rZ * sX;
  if (Math.abs(denom) < 1e-8) return false;
  const qpx = cx - ax;
  const qpz = cz - az;
  const t = (qpx * sZ - qpz * sX) / denom;
  if (t < 0 || t > 1) return false;
  const u = (qpx * rZ - qpz * rX) / denom;
  return u >= 0 && u <= 1;
}

function segmentToSegmentDistSq2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number
): number {
  if (segmentsIntersect2D(ax, az, bx, bz, cx, cz, dx, dz)) return 0;
  const d1 = closestPointOnSegment2D(ax, az, cx, cz, dx, dz).distSq;
  const d2 = closestPointOnSegment2D(bx, bz, cx, cz, dx, dz).distSq;
  const d3 = closestPointOnSegment2D(cx, cz, ax, az, bx, bz).distSq;
  const d4 = closestPointOnSegment2D(dx, dz, ax, az, bx, bz).distSq;
  return Math.min(d1, d2, d3, d4);
}

function isSimplePolygonXZ(ring: Array<[number, number]>): boolean {
  const n = ring.length;
  if (n < 3) return false;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = ring[j];
      const d = ring[(j + 1) % n];
      if (segmentsIntersect2D(a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1])) {
        return false;
      }
    }
  }
  return true;
}

// Refined Aegean stucco facade palette (cream, warm beige, crisp off-white / kırık beyaz)
const STUCCO_PALETTE = [
  0xf7f4ee, // Kırık beyaz (crisp Aegean off-white)
  0xf5ebd8, // Warm Aegean cream
  0xf2ede3, // Stone off-white
  0xede2cf, // Soft travertine beige
  0xf4efe6, // Sunlit ivory white
  0xe7d9c3, // Warm sand beige
  0xf3e9d6, // Soft plaster cream
  0xeae0ce, // Muted limestone beige
  0xf6f1e7, // Pearl off-white
  0xe3d4bc, // Earthy Aegean beige
];

// Ground floor travertine/stone commercial base tones
const GROUND_PLINTH_PALETTE = [0xe4d9c7, 0xdcd1bf, 0xeae2d4, 0xd6cab6, 0xe1d7c6];

// Varied weathered terracotta kiremit roof colors (used only on pitched roofs, ~35% of city)
const TERRACOTTA_PALETTE = [
  0xc87252, // Classic Aydın kiremit
  0xd38564, // Sun-washed terracotta
  0xb96447, // Deep weathered clay
  0xd89271, // Pale sand-terracotta
  0xc37457, // Warm baked tile
];

// Sun-bleached Aegean flat/terrace roof deck tones (pebbled stone, travertine, light mortar)
const FLAT_ROOF_DECK_PALETTE = [
  0xe2dbd0, // Warm pebbled concrete
  0xdad3c7, // Travertine terrace stone
  0xe8e2d7, // Bright sun-bleached mortar
  0xd3ccc0, // Soft coastal slate-sand
];

// Commercial awning fabric tints (multiplied onto white/cream striped canvas)
const AWNING_PALETTE = [
  0xc45842, // Terracotta red
  0x477355, // Aegean olive green
  0x3f6382, // Mediterranean coastal blue
  0xc98c3e, // Warm ochre gold
  0x8f4852, // Wine burgundy
  0x4b7b78, // Coastal teal
  0xb56847, // Baked cinnamon
];

// Boulevard ground-floor Turkish esnaf fallback signage (used ONLY when no live OSM/curated POI matches)
const BOULEVARD_FALLBACK_SHOPS: Array<{
  name: string;
  category: ShopCategory;
  subtitle: string;
}> = [
  { name: 'EFELER ECZANESİ', category: 'pharmacy', subtitle: 'ECZANE' },
  { name: 'TAŞ FIRIN & SİMİT', category: 'bakery', subtitle: 'FIRIN · SİMİT' },
  { name: 'ÇINAR KAHVE EVİ', category: 'cafe', subtitle: 'KAFE · KAHVE' },
  { name: 'EGE OPTİK', category: 'boutique', subtitle: 'OPTİK & GÖZLÜK' },
  { name: 'AYDIN PASTANESİ', category: 'bakery', subtitle: 'PASTANE & TATLI' },
  { name: 'MENDERES KİTABEVİ', category: 'books', subtitle: 'KİTAP · KIRTASİYE' },
  { name: 'GÜZELHİSAR BUTİK', category: 'boutique', subtitle: 'GİYİM & MODA' },
  { name: 'ZEYTİN & İNCİR DÜKKANI', category: 'market', subtitle: 'YÖRESEL ÜRÜNLER' },
  { name: 'ANADOLU LOKANTASI', category: 'restaurant', subtitle: 'EV YEMEKLERİ' },
  { name: 'BULVAR MARKET', category: 'market', subtitle: 'MARKET' },
  { name: 'KENT ECZANESİ', category: 'pharmacy', subtitle: 'ECZANE' },
  { name: 'EGE ÇİÇEKÇİLİK', category: 'boutique', subtitle: 'ÇİÇEK & TASARIM' },
  { name: 'AYDIN PİDE SALONU', category: 'restaurant', subtitle: 'PİDE & IZGARA' },
  { name: 'SAHAF & KİTAP', category: 'books', subtitle: 'KİTABEVİ' },
  { name: 'İNCİR TATLICISI', category: 'bakery', subtitle: 'TATLI & BÖREK' },
  { name: 'KAHVE DURAĞI', category: 'cafe', subtitle: 'KAHVE & ÇAY' },
  { name: 'MENDERES ECZANESİ', category: 'pharmacy', subtitle: 'ECZANE' },
  { name: 'EGE BÖREKÇİSİ', category: 'bakery', subtitle: 'BÖREK & POĞAÇA' },
  { name: 'EFELER LOKANTASI', category: 'restaurant', subtitle: 'ESNAF LOKANTASI' },
  { name: 'GÜNEŞ KUYUMCULUK', category: 'boutique', subtitle: 'KUYUMCU & SAAT' },
];

// === CUMA MAHALLESİ & ORTA MAHALLE HISTORIC ARCHITECTURAL PALETTES (ZERO EXTRA MATERIALS) ===
const ORTA_MAHALLE_STUCCO_PALETTE = [
  0xf4ecdc, // Historic Aegean lime whitewash
  0xe7cd9b, // Sunlit Ottoman saffron-ochre
  0xdfa690, // Dusty Aegean terracotta-rose
  0xdbe5eb, // Pale çivit-blue whitewash
  0xebd6b4, // Warm honeyed lime plaster
];
const ORTA_MAHALLE_STONE_PLINTH_PALETTE = [
  0xb9a890, // Warm cut Aydın limestone
  0xac9b83, // Aged ashlar stone
  0xc3b29a, // Sun-bleached travertine stone
  0xa4927a, // Weathered fieldstone base
];
const ORTA_MAHALLE_ROOF_PALETTE = [
  0xb04e32, // Deep aged Ottoman Alaturka clay
  0xbe5c3c, // Sun-baked terracotta tile
  0x9f452b, // Weathered russet kiremit
  0xc76946, // Warm Aegean burnt sienna
];
const ORTA_MAHALLE_SHUTTER_PALETTE = [
  0x4c6b4e, // Aegean olive-green wood shutters
  0x4b6a7d, // Weathered çivit-blue wood shutters
  0x5c3e2b, // Dark walnut wooden shutters
];

const CUMA_STUCCO_PALETTE = [
  0xf1dfc5, // Warm apricot-cream plaster
  0xe8d1ae, // Sunlit travertine ochre
  0xe2bda2, // Muted terracotta-peach
  0xd9e0c8, // Soft pistachio-sage stucco
  0xead6b8, // Honeyed sandstone plaster
];
const CUMA_PLINTH_PALETTE = [
  0xc8b9a3, // Warm cut travertine plinth
  0xbfb099, // Traditional neighborhood masonry
  0xd1c3ae, // Light buff limestone
];
const CUMA_ROOF_PALETTE = [
  0xc66948, // Warm baked cinnamon kiremit
  0xb85c3e, // Classic Aydın terracotta
  0xd17956, // Sunlit clay tile
  0xad5236, // Deep terracotta tile
];

const CUMA_FALLBACK_SHOPS: Array<{
  name: string;
  category: ShopCategory;
  subtitle: string;
}> = [
  { name: 'SOĞUKKUYU KIRAATHANESİ', category: 'cafe', subtitle: 'ÇAY · KAHVE' },
  { name: 'CUMA MAH. TAŞ FIRIN', category: 'bakery', subtitle: 'EKMEK · PİDE' },
  { name: 'SOĞUKKUYU MANAVI', category: 'market', subtitle: 'TAZE SEBZE & MEYVE' },
  { name: 'CUMA ESNAF LOKANTASI', category: 'restaurant', subtitle: 'SULU YEMEK · ÇORBA' },
  { name: 'SOĞUKKUYU ECZANESİ', category: 'pharmacy', subtitle: 'ECZANE' },
  { name: 'MAHALLE BERBERİ', category: 'boutique', subtitle: 'ERKEK KUAFÖRÜ' },
  { name: 'CUMA KASABI & ŞARKÜTERİ', category: 'market', subtitle: 'YÖRESEL · KASAP' },
  { name: 'EGE TERZİHANESİ', category: 'boutique', subtitle: 'TERZİ & GİYİM' },
];

const ORTA_MAHALLE_FALLBACK_SHOPS: Array<{
  name: string;
  category: ShopCategory;
  subtitle: string;
}> = [
  { name: 'ORTA MAHALLE BAKKALI', category: 'market', subtitle: 'MAHALLE BAKKALI' },
  { name: 'TARİHİ AYDIN KAHVESİ', category: 'cafe', subtitle: 'KÖZDE KAHVE · ÇAY' },
  { name: 'DERE BOYU TAŞ FIRIN', category: 'bakery', subtitle: 'ODUN EKMEĞİ' },
  { name: 'ORTA MAHALLE PİDECİSİ', category: 'restaurant', subtitle: 'AYDIN PİDESİ' },
  { name: 'ESKİ MAHALLE BERBERİ', category: 'boutique', subtitle: 'BERBER' },
  { name: 'TABAKHANE ÇAY OCAĞI', category: 'cafe', subtitle: 'ÇAY · SOHBET' },
];

/**
 * Classifies a world-space building centroid into Aydın Efeler architectural quarters:
 * - 'ortamahalle': Historic cumbalı stone-and-timber houses east of Soğukkuyu (Orta Mahalle)
 * - 'cuma': Traditional warm residential & neighborhood esnaf blocks (Cuma Mahallesi / Soğukkuyu)
 * - 'standard': Modern Efeler center & outer boulevards
 */
function classifyBuildingDistrict(x: number, z: number): DistrictStyle {
  if (x >= 560 && x <= 1320 && z >= -680 && z <= 140) {
    return 'ortamahalle';
  }
  if (x >= 95 && x < 560 && z >= -500 && z <= 35) {
    return 'cuma';
  }
  return 'standard';
}

// Precomputed main-boulevard + Sevgi Yolu polylines in world XZ meters for fast storefront/height checks
const BOULEVARD_WORLD_SEGMENTS: Array<[number, number, number, number]> = (() => {
  const segs: Array<[number, number, number, number]> = [];
  for (const blv of AYDIN_MAIN_BOULEVARDS) {
    for (let i = 0; i < blv.latLngs.length - 1; i++) {
      const [ax, az] = latLngToWorldXZ(blv.latLngs[i][0], blv.latLngs[i][1]);
      const [bx, bz] = latLngToWorldXZ(blv.latLngs[i + 1][0], blv.latLngs[i + 1][1]);
      segs.push([ax, az, bx, bz]);
    }
  }
  // Add Sevgi Yolu pedestrian commercial axis
  const [sx, sz] = latLngToWorldXZ(...LANDMARK_REAL_COORDS.sevgiyolu);
  segs.push([sx - 120, sz, sx + 120, sz]);
  return segs;
})();

function distanceToMainBoulevard(x: number, z: number): number {
  let minSq = Infinity;
  for (let i = 0; i < BOULEVARD_WORLD_SEGMENTS.length; i++) {
    const [ax, az, bx, bz] = BOULEVARD_WORLD_SEGMENTS[i];
    const dx = bx - ax;
    const dz = bz - az;
    const lenSq = dx * dx + dz * dz;
    let t = 0;
    if (lenSq > 1e-4) {
      t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / lenSq));
    }
    const px = ax + dx * t;
    const pz = az + dz * t;
    const dSq = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (dSq < minSq) minSq = dSq;
  }
  return Math.sqrt(minSq);
}

/**
 * Curated authentic Aydın Efeler street-level businesses along Sevgi Yolu, Gazi Blv.,
 * Adnan Menderes Blv., Hükümet Blv., and İstasyon Cd.
 * Used ONLY when a tile's OSM `poi` layer doesn't already provide a live shop tag nearby.
 */
const CURATED_AYDIN_SHOPS: Array<{
  lat: number;
  lng: number;
  name: string;
  category: ShopCategory;
  subtitle: string;
}> = [
  // Sevgi Yolu & Güzelhisar
  { lat: 37.8469, lng: 27.8451, name: 'SEVGİ YOLU KAHVECİSİ', category: 'cafe', subtitle: 'KAFE · KAHVE' },
  { lat: 37.8467, lng: 27.8446, name: 'GÜZELHİSAR KİTABEVİ', category: 'books', subtitle: 'SAHAF & KİTAP' },
  { lat: 37.8471, lng: 27.8459, name: 'EGE PASTANESİ', category: 'bakery', subtitle: 'PASTANE & TATLI' },
  { lat: 37.8465, lng: 27.8462, name: 'EFELER ECZANESİ', category: 'pharmacy', subtitle: 'ECZANE' },
  { lat: 37.8470, lng: 27.8439, name: 'ZEYTİN & İNCİR EVİ', category: 'market', subtitle: 'YÖRESEL ÜRÜNLER' },
  // Adnan Menderes Bulvarı
  { lat: 37.8459, lng: 27.8448, name: 'MENDERES TAŞ FIRIN', category: 'bakery', subtitle: 'EKMEK & SİMİT' },
  { lat: 37.8457, lng: 27.8459, name: 'MEŞHUR AYDIN PİDECİSİ', category: 'restaurant', subtitle: 'PİDE & LOKANTA' },
  { lat: 37.8446, lng: 27.8448, name: 'KENT MEYDANI ECZANESİ', category: 'pharmacy', subtitle: 'ECZANE' },
  { lat: 37.8444, lng: 27.8459, name: 'ÇINAR LOKANTASI', category: 'restaurant', subtitle: 'EV YEMEKLERİ' },
  { lat: 37.8463, lng: 27.8453, name: 'AYDIN BUTİK', category: 'boutique', subtitle: 'GİYİM & MODA' },
  { lat: 37.8479, lng: 27.8452, name: 'KERVAN KAHVE', category: 'cafe', subtitle: 'TÜRK KAHVESİ' },
  { lat: 37.8485, lng: 27.8447, name: 'GAZİ ECZANESİ', category: 'pharmacy', subtitle: 'ECZANE' },
  // Gazi Bulvarı
  { lat: 37.8484, lng: 27.8435, name: 'HASANEFENDİ BÖREKÇİSİ', category: 'bakery', subtitle: 'BÖREK & POĞAÇA' },
  { lat: 37.8486, lng: 27.8462, name: 'EFELER KİTAP & KIRTASİYE', category: 'books', subtitle: 'KİTAP · KIRTASİYE' },
  { lat: 37.8483, lng: 27.8415, name: 'GAZİ BULVARI ÇÖP ŞİŞ', category: 'restaurant', subtitle: 'IZGARA & KEBAP' },
  { lat: 37.8482, lng: 27.8398, name: 'CUMHURİYET ECZANESİ', category: 'pharmacy', subtitle: 'ECZANE' },
  { lat: 37.8484, lng: 27.8476, name: 'EGE OPTİK & SAAT', category: 'boutique', subtitle: 'OPTİK & AKSESUAR' },
  // Hükümet Bulvarı
  { lat: 37.8460, lng: 27.8469, name: 'HÜKÜMET BULVARI KAFE', category: 'cafe', subtitle: 'KAFE & BİSTRO' },
  { lat: 37.8448, lng: 27.8469, name: 'AYDIN FIRIN & UNLU MAMULLER', category: 'bakery', subtitle: 'FIRIN & SİMİT' },
  { lat: 37.8474, lng: 27.8468, name: 'ANADOLU ESNAF LOKANTASI', category: 'restaurant', subtitle: 'ESNAF LOKANTASI' },
  // İstasyon Bulvarı & Tren Garı Çevresi
  { lat: 37.8439, lng: 27.8446, name: 'GAR ÇAY & KAHVE EVİ', category: 'cafe', subtitle: 'ÇAY BAHÇESİ' },
  { lat: 37.8438, lng: 27.8460, name: 'İSTASYON ECZANESİ', category: 'pharmacy', subtitle: 'ECZANE' },
  { lat: 37.8429, lng: 27.8458, name: 'KURTULUŞ FIRINI', category: 'bakery', subtitle: 'TAŞ FIRIN' },
  { lat: 37.8424, lng: 27.8432, name: 'KURTULUŞ MARKET', category: 'market', subtitle: 'SÜPERMARKET' },
  { lat: 37.8426, lng: 27.8394, name: 'MÜZE KAFE & SANAT', category: 'cafe', subtitle: 'KAFE' },
  // Atatürk Bulvarı
  { lat: 37.8456, lng: 27.8398, name: 'ATATÜRK BULVARI PASTANESİ', category: 'bakery', subtitle: 'PASTANE' },
  { lat: 37.8442, lng: 27.8397, name: 'CUMHURİYET LOKANTASI', category: 'restaurant', subtitle: 'LOKANTA' },
];

// Deterministic integer hash -> [0, 1)
function hashInt(a: number, b: number, seed = 0): number {
  let h = (a * 374761393 + b * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >> 13)) * 1274126177) | 0;
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}

function classifyOsmPoi(
  rawClass: string,
  rawSubclass: string,
  rawShop: string,
  rawAmenity: string,
  name: string
): { category: ShopCategory; subtitle: string } | null {
  const combined = `${rawClass} ${rawSubclass} ${rawShop} ${rawAmenity}`.toLowerCase();
  const upperName = name.toLocaleUpperCase('tr-TR');

  // Exclude non-business infrastructure POIs
  if (
    /\b(bus_stop|station|parking|waste_basket|bench|recycling|fountain|toilets|atm|pitch|playground|memorial|monument|drinking_water|bicycle_parking|shelter|viewpoint|charging_station)\b/.test(
      combined
    )
  ) {
    return null;
  }

  if (combined.includes('pharmacy') || upperName.includes('ECZANE')) {
    return { category: 'pharmacy', subtitle: 'ECZANE' };
  }
  if (
    combined.includes('bakery') ||
    combined.includes('pastry') ||
    combined.includes('confectionery') ||
    upperName.includes('FIRIN') ||
    upperName.includes('PASTANE') ||
    upperName.includes('BÖREK') ||
    upperName.includes('SİMİT')
  ) {
    return { category: 'bakery', subtitle: 'FIRIN · PASTANE' };
  }
  if (
    combined.includes('cafe') ||
    combined.includes('coffee') ||
    combined.includes('tea') ||
    combined.includes('ice_cream') ||
    upperName.includes('KAFE') ||
    upperName.includes('CAFE') ||
    upperName.includes('KAHVE') ||
    upperName.includes('ÇAY')
  ) {
    return { category: 'cafe', subtitle: 'KAFE · KAHVE' };
  }
  if (
    combined.includes('restaurant') ||
    combined.includes('fast_food') ||
    combined.includes('pub') ||
    combined.includes('bar') ||
    combined.includes('food') ||
    upperName.includes('LOKANTA') ||
    upperName.includes('KEBAP') ||
    upperName.includes('PİDE') ||
    upperName.includes('DÖNER') ||
    upperName.includes('KÖFTE') ||
    upperName.includes('ÇÖP ŞİŞ') ||
    upperName.includes('RESTORAN')
  ) {
    return { category: 'restaurant', subtitle: 'LOKANTA · RESTORAN' };
  }
  if (
    combined.includes('book') ||
    combined.includes('stationery') ||
    combined.includes('library') ||
    upperName.includes('KİTAP') ||
    upperName.includes('KIRTASİYE') ||
    upperName.includes('SAHAF')
  ) {
    return { category: 'books', subtitle: 'KİTABEVİ' };
  }
  if (
    combined.includes('supermarket') ||
    combined.includes('convenience') ||
    combined.includes('grocery') ||
    combined.includes('greengrocer') ||
    combined.includes('butcher') ||
    combined.includes('kiosk') ||
    upperName.includes('MARKET') ||
    upperName.includes('MANAV') ||
    upperName.includes('KASAP') ||
    upperName.includes('BAKKAL')
  ) {
    return { category: 'market', subtitle: 'MARKET' };
  }
  if (combined.includes('bank') || upperName.includes('BANKA')) {
    return { category: 'bank', subtitle: 'BANKA' };
  }
  if (
    combined.includes('clothes') ||
    combined.includes('shoes') ||
    combined.includes('jewelry') ||
    combined.includes('boutique') ||
    combined.includes('optician') ||
    combined.includes('florist') ||
    combined.includes('electronics') ||
    combined.includes('gift') ||
    combined.includes('furniture') ||
    combined.includes('department_store') ||
    combined.includes('mall') ||
    combined.includes('shop') ||
    combined.includes('hairdresser') ||
    combined.includes('beauty') ||
    rawShop.length > 0
  ) {
    return { category: 'boutique', subtitle: 'MAĞAZA' };
  }

  // Allow named local services/offices/clinics if they have a short readable Turkish name
  if (
    combined.includes('clinic') ||
    combined.includes('dentist') ||
    combined.includes('doctor') ||
    combined.includes('hotel') ||
    combined.includes('post') ||
    combined.includes('office')
  ) {
    return { category: 'service', subtitle: 'HİZMET' };
  }

  return null;
}

// =========================================================================
// Procedural PBR Textures (100% CanvasTexture, SRGBColorSpace + Anisotropy)
// =========================================================================

function createStuccoPlasterTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f5f1ea';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle sun-baked Mediterranean stucco grain & soft horizontal trowel streaks
  for (let i = 0; i < 1800; i++) {
    const x = (i * 73) % 256;
    const y = (i * 137) % 256;
    const a = 0.025 + (i % 4) * 0.012;
    ctx.fillStyle = i % 2 === 0 ? `rgba(140, 120, 96, ${a})` : `rgba(255, 252, 245, ${a})`;
    ctx.fillRect(x, y, 2 + (i % 5), 1 + (i % 3));
  }
  // Faint horizontal plaster courses
  ctx.strokeStyle = 'rgba(130, 114, 92, 0.05)';
  ctx.lineWidth = 1;
  for (let y = 16; y < 256; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, maxAniso);
  return tex;
}

function createTerracottaTileTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e7ddd5';
  ctx.fillRect(0, 0, 256, 256);

  // Overlapping Aegean Alaturka barrel clay tile rows
  const rowH = 24;
  const colW = 16;
  for (let r = 0; r < 12; r++) {
    const y0 = r * rowH;
    const shadeRow = r % 2 === 0 ? 0.96 : 1.0;
    for (let col = 0; col < 16; col++) {
      const x0 = col * colW;
      const g = ctx.createLinearGradient(x0, y0, x0 + colW, y0);
      const jitter = ((r * 11 + col * 7) % 5) * 4;
      const base = Math.round((224 + jitter) * shadeRow);
      g.addColorStop(0.0, `rgb(${base - 36}, ${base - 40}, ${base - 42})`);
      g.addColorStop(0.35, `rgb(${base + 12}, ${base + 8}, ${base + 4})`);
      g.addColorStop(0.7, `rgb(${base}, ${base - 4}, ${base - 6})`);
      g.addColorStop(1.0, `rgb(${base - 46}, ${base - 50}, ${base - 52})`);
      ctx.fillStyle = g;
      ctx.fillRect(x0, y0, colW, rowH);
    }
    // Cast lip shadow under each overlapping tile course
    ctx.fillStyle = 'rgba(62, 32, 22, 0.28)';
    ctx.fillRect(0, y0 + rowH - 3, 256, 3);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, maxAniso);
  return tex;
}

function createStripedAwningTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  const stripes = 8;
  const sw = 256 / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#dfd8cc';
    ctx.fillRect(i * sw, 0, sw, 128);
  }
  // Subtle woven canvas fabric cross-hatch & bottom trim band
  ctx.fillStyle = 'rgba(40, 34, 28, 0.08)';
  for (let y = 0; y < 128; y += 4) {
    ctx.fillRect(0, y, 256, 1);
  }
  ctx.fillStyle = 'rgba(48, 36, 26, 0.22)';
  ctx.fillRect(0, 118, 256, 10);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = Math.min(8, maxAniso);
  return tex;
}

function createShopSignTexture(
  name: string,
  category: ShopCategory,
  subtitle: string,
  maxAniso: number
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  const displayName = name.trim().toLocaleUpperCase('tr-TR');

  if (category === 'pharmacy') {
    // Classic Turkish Pharmacy backlit white-and-red Eczane sign
    ctx.fillStyle = '#fcfbf7';
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = '#cc2929';
    ctx.lineWidth = 8;
    ctx.strokeRect(5, 5, 502, 118);

    // Iconic red E emblem box on left
    ctx.fillStyle = '#cc2929';
    ctx.fillRect(20, 22, 84, 84);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 62px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('E', 62, 67);

    // Pharmacy name
    ctx.fillStyle = '#b91c1c';
    ctx.font = '800 34px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(displayName, 122, 54, 372);

    ctx.fillStyle = '#57534e';
    ctx.font = '700 18px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(subtitle || 'ECZANE · NÖBETÇİ', 122, 92, 360);
  } else if (category === 'cafe' || category === 'bakery' || category === 'restaurant') {
    // Warm crafted walnut/cedar wood signboard with cream-gold lettering
    const grad = ctx.createLinearGradient(0, 0, 0, 128);
    if (category === 'cafe') {
      grad.addColorStop(0, '#4a3122');
      grad.addColorStop(1, '#311f15');
    } else if (category === 'bakery') {
      grad.addColorStop(0, '#6e3d24');
      grad.addColorStop(1, '#4b2816');
    } else {
      grad.addColorStop(0, '#6e2c26');
      grad.addColorStop(1, '#481b17');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 128);

    // Subtle wood plank grain lines
    ctx.strokeStyle = 'rgba(255, 225, 185, 0.08)';
    ctx.lineWidth = 2;
    for (let y = 18; y < 128; y += 22) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }

    // Warm brass border frame
    ctx.strokeStyle = '#e2b969';
    ctx.lineWidth = 5;
    ctx.strokeRect(8, 8, 496, 112);

    // Emblem dot/badge
    ctx.fillStyle = '#e2b969';
    ctx.beginPath();
    ctx.arc(46, 64, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3a2216';
    ctx.font = '800 22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(category === 'cafe' ? '☕' : category === 'bakery' ? '✦' : '★', 46, 65);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff7e6';
    ctx.font = '800 33px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(displayName, 276, 52, 405);

    ctx.fillStyle = '#f0cc82';
    ctx.font = '700 17px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(subtitle, 276, 92, 390);
  } else {
    // Sleek Aegean illuminated fascia signboard (books, boutique, market, bank, service)
    const paletteMap: Record<ShopCategory, [string, string, string, string]> = {
      books: ['#234538', '#173026', '#f7edd4', '#d8b467'],
      market: ['#234c6b', '#17354d', '#ffffff', '#f5c85c'],
      bank: ['#2a3548', '#1b2331', '#f8fafc', '#7dd3fc'],
      boutique: ['#35323a', '#232027', '#fff8ee', '#e6b89c'],
      service: ['#2e4756', '#1e323d', '#f5f2eb', '#cbd5e1'],
      pharmacy: ['#ffffff', '#ffffff', '#cc2929', '#cc2929'],
      cafe: ['#4a3122', '#311f15', '#fff7e6', '#e2b969'],
      bakery: ['#6e3d24', '#4b2816', '#fff7e6', '#e2b969'],
      restaurant: ['#6e2c26', '#481b17', '#fff7e6', '#e2b969'],
    };
    const [bgTop, bgBot, fg, accent] = paletteMap[category];
    const grad = ctx.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, bgTop);
    grad.addColorStop(1, bgBot);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 128);

    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.strokeRect(7, 7, 498, 114);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = fg;
    ctx.font = '800 34px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(displayName, 256, 52, 468);

    ctx.fillStyle = accent;
    ctx.font = '700 17px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(subtitle, 256, 92, 440);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAniso);
  return tex;
}

// =========================================================================
// Low-Allocation Geometry Builders (Standardized Position + Normal + UV + Color)
// =========================================================================

const _cTmp = new THREE.Color();

function createColoredBox(
  w: number,
  h: number,
  d: number,
  hexColor: number,
  matrix?: THREE.Matrix4
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  if (matrix) geo.applyMatrix4(matrix);
  const count = geo.attributes.position.count;
  const colors = new Float32Array(count * 3);
  _cTmp.setHex(hexColor);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = _cTmp.r;
    colors[i * 3 + 1] = _cTmp.g;
    colors[i * 3 + 2] = _cTmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function createPlainBox(
  w: number,
  h: number,
  d: number,
  matrix?: THREE.Matrix4
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  if (matrix) geo.applyMatrix4(matrix);
  return geo;
}

/**
 * Creates a clean vertical quad wall between (x0, z0) and (x1, z1) from y0 to y1
 * facing outward along the right-hand normal of the CCW polygon edge.
 */
function pushQuadToArrays(
  pos: number[],
  norm: number[],
  uv: number[],
  col: number[] | null,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
  dx: number,
  dy: number,
  dz: number,
  nx: number,
  ny: number,
  nz: number,
  uSpan: number,
  vSpan: number,
  hexColor?: number
) {
  // Two CCW triangles: (A, B, C) and (A, C, D)
  pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, ax, ay, az, cx, cy, cz, dx, dy, dz);
  for (let i = 0; i < 6; i++) {
    norm.push(nx, ny, nz);
  }
  uv.push(0, 0, uSpan, 0, uSpan, vSpan, 0, 0, uSpan, vSpan, 0, vSpan);
  if (col && hexColor !== undefined) {
    _cTmp.setHex(hexColor);
    for (let i = 0; i < 6; i++) {
      col.push(_cTmp.r, _cTmp.g, _cTmp.b);
    }
  }
}

function buildBufferFromArrays(
  pos: number[],
  norm: number[],
  uv: number[],
  col?: number[]
): THREE.BufferGeometry | null {
  if (pos.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (col && col.length > 0) {
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  }
  return geo;
}

/**
 * Signed area in (X, Z) plane.
 * Positive when vertices wind clockwise in screen (X right, Z down),
 * meaning outward edge normal for edge p0->p1 is (+dz/len, -dx/len).
 */
function signedAreaXZ(ring: Array<[number, number]>): number {
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i];
    const [x1, z1] = ring[(i + 1) % ring.length];
    area += x0 * z1 - x1 * z0;
  }
  return area * 0.5;
}

function normalizeRingXZ(raw: Array<[number, number]>): Array<[number, number]> {
  const cleaned: Array<[number, number]> = [];
  for (let i = 0; i < raw.length; i++) {
    const pt = raw[i];
    const prev = cleaned[cleaned.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 0.35) {
      cleaned.push(pt);
    }
  }
  if (
    cleaned.length > 1 &&
    Math.hypot(
      cleaned[0][0] - cleaned[cleaned.length - 1][0],
      cleaned[0][1] - cleaned[cleaned.length - 1][1]
    ) < 0.35
  ) {
    cleaned.pop();
  }
  if (cleaned.length < 3) return [];

  // Enforce positive signed area in XZ so (dz, -dx) always points OUTWARD
  // and (A=p0@y0, B=p1@y0, C=p1@y1, D=p0@y1) has CCW winding facing outward in Three.js (+X East, +Y Up, +Z South)!
  // Let's verify cross product: (B-A) x (C-A) = (dx, 0, dz) x (dx, h, dz) = (-dz*h, 0, dx*h).
  // If signedAreaXZ > 0 (CW in screen X-right Z-down), interior is to the right of edge (dx, dz),
  // so outward normal is (+dz, -dx)... Wait! Let's check with a square:
  // (0,0) -> (10,0) -> (10,10) -> (0,10):
  // x0*z1 - x1*z0: (0*0-10*0) + (10*10-10*0) + (10*10-0*10) + (0*0-0*10) = +200 -> signedArea = +100!
  // On edge (0,0)->(10,0): dx=+10, dz=0. Interior is z>0 (south). Outward is z<0 (north: nx=0, nz=-1).
  // Wait: (+dz, -dx) = (0, -10) -> outward!!
  // And what is Three.js cross((B-A), (C-A)) = (10, 0, 0) x (0, h, 0) = (0, 0, +10h) -> points INWARD (+Z)!
  // Whereas cross((B-A), (C-A)) for NEGATIVE signedAreaXZ (CCW in screen X-right Z-down):
  // (0,0) -> (0,10) -> (10,10) -> (10,0):
  // Edge (0,0)->(0,10): dx=0, dz=+10. Interior is x>0. Outward is x<0 (nx=-1, nz=0).
  // Three.js cross((0,0,10), (0,h,0)) = (-10h, 0, 0) -> points OUTWARD (-X)!!
  // And outward normal = (-dz/len, +dx/len) = (-1, 0)!!
  if (signedAreaXZ(cleaned) > 0) {
    cleaned.reverse();
  }
  return cleaned;
}

/**
 * Builds a pitched/hipped terracotta tiled roof over any arbitrary OSM building polygon:
 *  - Eave overhang (+0.32m outward) at y = wallH
 *  - Sloped terracotta skirts rising to a raised inset ridge deck at y = wallH + roofH
 *  - Cleanly triangulated top cap (no z-fighting, crisp shadow profile!)
 */
function buildTerracottaRoofGeometry(
  ring: Array<[number, number]>,
  cx: number,
  cz: number,
  wallH: number,
  roofH: number,
  roofHex: number
): THREE.BufferGeometry | null {
  const n = ring.length;
  if (n < 3) return null;

  // Compute outward-offset eave ring and inward-inset ridge ring
  const eave: Array<[number, number]> = [];
  const ridge: Array<[number, number]> = [];
  const eavePad = 0.32;

  for (let i = 0; i < n; i++) {
    const [vx, vz] = ring[i];
    const [px, pz] = ring[(i - 1 + n) % n];
    const [nxPt, nzPt] = ring[(i + 1) % n];

    // Outward normals of incoming & outgoing edges (for negative signedAreaXZ: (-dz, +dx))
    const dx1 = vx - px;
    const dz1 = vz - pz;
    const l1 = Math.hypot(dx1, dz1) || 1;
    const n1x = -dz1 / l1;
    const n1z = dx1 / l1;

    const dx2 = nxPt - vx;
    const dz2 = nzPt - vz;
    const l2 = Math.hypot(dx2, dz2) || 1;
    const n2x = -dz2 / l2;
    const n2z = dx2 / l2;

    let bx = n1x + n2x;
    let bz = n1z + n2z;
    const bl = Math.hypot(bx, bz);
    if (bl > 0.15) {
      bx /= bl;
      bz /= bl;
    } else {
      bx = n1x;
      bz = n1z;
    }

    eave.push([vx + bx * eavePad, vz + bz * eavePad]);
    // Pull ridge vertices smoothly toward polygon centroid (keeps concave polygons well-behaved)
    ridge.push([vx + (cx - vx) * 0.44, vz + (cz - vz) * 0.44]);
  }

  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  _cTmp.setHex(roofHex);
  const topY = wallH + roofH;

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const fn = new THREE.Vector3();

  // 1. Sloped terracotta tile skirts around perimeter
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    const [ex0, ez0] = eave[i];
    const [ex1, ez1] = eave[next];
    const [rx0, rz0] = ridge[i];
    const [rx1, rz1] = ridge[next];

    const edgeLen = Math.hypot(ex1 - ex0, ez1 - ez0);
    const slopeLen = Math.hypot(rx0 - ex0, topY - wallH, rz0 - ez0);

    vA.set(ex0, wallH, ez0);
    vB.set(ex1, wallH, ez1);
    vC.set(rx1, topY, rz1);
    e1.subVectors(vB, vA);
    e2.subVectors(vC, vA);
    fn.crossVectors(e1, e2).normalize();
    if (fn.y < 0) fn.negate();

    pushQuadToArrays(
      pos,
      norm,
      uv,
      col,
      ex0,
      wallH,
      ez0,
      ex1,
      wallH,
      ez1,
      rx1,
      topY,
      rz1,
      rx0,
      topY,
      rz0,
      fn.x,
      fn.y,
      fn.z,
      edgeLen * 0.35,
      slopeLen * 0.35,
      roofHex
    );
  }

  // 2. Triangulated terracotta ridge cap deck (upward normal +Y)
  const contour2D = ridge.map(([x, z]) => new THREE.Vector2(x, z));
  const tris = THREE.ShapeUtils.triangulateShape(contour2D, []);
  for (let i = 0; i < tris.length; i++) {
    const [ia, ib, ic] = tris[i];
    const a = ridge[ia];
    const b = ridge[ib];
    const c = ridge[ic];
    // Ensure upward (+Y) CCW winding in Three.js XZ plane
    const crossY = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const p1 = a;
    const p2 = crossY < 0 ? b : c;
    const p3 = crossY < 0 ? c : b;

    pos.push(p1[0], topY, p1[1], p2[0], topY, p2[1], p3[0], topY, p3[1]);
    norm.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    uv.push(
      (p1[0] - cx) * 0.32,
      (p1[1] - cz) * 0.32,
      (p2[0] - cx) * 0.32,
      (p2[1] - cz) * 0.32,
      (p3[0] - cx) * 0.32,
      (p3[1] - cz) * 0.32
    );
    col.push(_cTmp.r, _cTmp.g, _cTmp.b, _cTmp.r, _cTmp.g, _cTmp.b, _cTmp.r, _cTmp.g, _cTmp.b);
  }

  return buildBufferFromArrays(pos, norm, uv, col);
}

function createFlatTerraceTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e8e2d7';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle Aegean terrace tile grid & sun-baked pebbled mortar grain
  ctx.strokeStyle = 'rgba(130, 120, 106, 0.14)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= 256; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }
  for (let y = 0; y <= 256; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  for (let i = 0; i < 1200; i++) {
    const x = (i * 89) % 256;
    const y = (i * 149) % 256;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(120, 112, 98, 0.06)' : 'rgba(255, 253, 248, 0.08)';
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, maxAniso);
  return tex;
}

/**
 * Builds an authentic Aegean flat / terrace roof (`düz / teras çatı`):
 *  - Triangulated light stone/pebble terrace floor at y = wallH + 0.04
 *  - Clean perimeter stucco parapet wall (0.78m–0.98m tall) with coping cap
 *  - Optional recessed penthouse terrace volume (`penthouse_terrace`) for varied skyline!
 */
function buildFlatTerraceRoofGeometry(
  ring: Array<[number, number]>,
  cx: number,
  cz: number,
  wallH: number,
  parapetH: number,
  deckHex: number,
  parapetHex: number,
  isPenthouse: boolean
): {
  deckGeo: THREE.BufferGeometry | null;
  parapetGeo: THREE.BufferGeometry | null;
} {
  const n = ring.length;
  if (n < 3) return { deckGeo: null, parapetGeo: null };

  const deckPos: number[] = [];
  const deckNorm: number[] = [];
  const deckUv: number[] = [];
  const deckCol: number[] = [];

  const paraPos: number[] = [];
  const paraNorm: number[] = [];
  const paraUv: number[] = [];
  const paraCol: number[] = [];

  const pushTriangulatedCap = (
    poly: Array<[number, number]>,
    y: number,
    hex: number,
    pOut: number[],
    nOut: number[],
    uvOut: number[],
    cOut: number[]
  ) => {
    const contour2D = poly.map(([x, z]) => new THREE.Vector2(x, z));
    const tris = THREE.ShapeUtils.triangulateShape(contour2D, []);
    _cTmp.setHex(hex);
    for (let i = 0; i < tris.length; i++) {
      const [ia, ib, ic] = tris[i];
      const a = poly[ia];
      const b = poly[ib];
      const c = poly[ic];
      const crossY = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      const p1 = a;
      const p2 = crossY < 0 ? b : c;
      const p3 = crossY < 0 ? c : b;
      pOut.push(p1[0], y, p1[1], p2[0], y, p2[1], p3[0], y, p3[1]);
      nOut.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
      uvOut.push(
        (p1[0] - cx) * 0.25,
        (p1[1] - cz) * 0.25,
        (p2[0] - cx) * 0.25,
        (p2[1] - cz) * 0.25,
        (p3[0] - cx) * 0.25,
        (p3[1] - cz) * 0.25
      );
      cOut.push(_cTmp.r, _cTmp.g, _cTmp.b, _cTmp.r, _cTmp.g, _cTmp.b, _cTmp.r, _cTmp.g, _cTmp.b);
    }
  };

  // 1. Main terrace floor slab
  pushTriangulatedCap(ring, wallH + 0.04, deckHex, deckPos, deckNorm, deckUv, deckCol);

  // 2. Perimeter parapet wall (outer face + inner face + top coping band)
  const topY = wallH + parapetH;
  const innerRing: Array<[number, number]> = ring.map(([vx, vz]) => [
    vx + (cx - vx) * 0.06,
    vz + (cz - vz) * 0.06,
  ]);
  const copingHex = 0xf2ece1;

  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    const [x0, z0] = ring[i];
    const [x1, z1] = ring[next];
    const [ix0, iz0] = innerRing[i];
    const [ix1, iz1] = innerRing[next];
    const dx = x1 - x0;
    const dz = z1 - z0;
    const edgeLen = Math.hypot(dx, dz);
    if (edgeLen < 0.3) continue;
    const nx = -dz / edgeLen;
    const nz = dx / edgeLen;

    // Outer parapet face
    pushQuadToArrays(
      paraPos,
      paraNorm,
      paraUv,
      paraCol,
      x0,
      wallH,
      z0,
      x1,
      wallH,
      z1,
      x1,
      topY,
      z1,
      x0,
      topY,
      z0,
      nx,
      0,
      nz,
      edgeLen * 0.25,
      parapetH * 0.25,
      parapetHex
    );
    // Inner parapet face (facing terrace)
    pushQuadToArrays(
      paraPos,
      paraNorm,
      paraUv,
      paraCol,
      ix1,
      wallH,
      iz1,
      ix0,
      wallH,
      iz0,
      ix0,
      topY,
      iz0,
      ix1,
      topY,
      iz1,
      -nx,
      0,
      -nz,
      edgeLen * 0.25,
      parapetH * 0.25,
      parapetHex
    );
    // Parapet top stone coping
    pushQuadToArrays(
      paraPos,
      paraNorm,
      paraUv,
      paraCol,
      x0,
      topY,
      z0,
      x1,
      topY,
      z1,
      ix1,
      topY,
      iz1,
      ix0,
      topY,
      iz0,
      0,
      1,
      0,
      edgeLen * 0.3,
      0.2,
      copingHex
    );
  }

  // 3. Optional Recessed Penthouse / Çatı Katı Terrace Volume
  if (isPenthouse) {
    const pentRing: Array<[number, number]> = ring.map(([vx, vz]) => [
      vx + (cx - vx) * 0.36,
      vz + (cz - vz) * 0.36,
    ]);
    const pentH = 2.55;
    const pentTopY = wallH + pentH;
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      const [px0, pz0] = pentRing[i];
      const [px1, pz1] = pentRing[next];
      const dx = px1 - px0;
      const dz = pz1 - pz0;
      const len = Math.hypot(dx, dz);
      if (len < 0.3) continue;
      const nx = -dz / len;
      const nz = dx / len;
      pushQuadToArrays(
        paraPos,
        paraNorm,
        paraUv,
        paraCol,
        px0,
        wallH + 0.04,
        pz0,
        px1,
        wallH + 0.04,
        pz1,
        px1,
        pentTopY,
        pz1,
        px0,
        pentTopY,
        pz0,
        nx,
        0,
        nz,
        len * 0.25,
        pentH * 0.25,
        parapetHex
      );
    }
    pushTriangulatedCap(pentRing, pentTopY, deckHex, deckPos, deckNorm, deckUv, deckCol);
  }

  return {
    deckGeo: buildBufferFromArrays(deckPos, deckNorm, deckUv, deckCol),
    parapetGeo: buildBufferFromArrays(paraPos, paraNorm, paraUv, paraCol),
  };
}

// =========================================================================
// Main Factory: Dynamic 3D Aegean Buildings + Real OSM Shop Signboards
// =========================================================================

export function createAydinDynamicBuildings(
  scene: THREE.Scene,
  maxAnisotropy = 4,
  isSoftwareGl = false
): AydinDynamicBuildings {
  const rootGroup = new THREE.Group();
  rootGroup.name = 'aydin-dynamic-3d-buildings';
  scene.add(rootGroup);

  // Shared procedural textures
  const stuccoTex = createStuccoPlasterTexture(maxAnisotropy);
  const terracottaTex = createTerracottaTileTexture(maxAnisotropy);
  const flatTerraceTex = createFlatTerraceTexture(maxAnisotropy);
  const awningTex = createStripedAwningTexture(maxAnisotropy);

  // Shared PBR materials across all active chunks (minimizes shader switches!)
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: stuccoTex,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.02,
  });

  const roofMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: terracottaTex,
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.04,
  });

  const flatRoofMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: flatTerraceTex,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.02,
  });

  const solarPanelMat = new THREE.MeshStandardMaterial({
    color: 0x203752,
    roughness: 0.24,
    metalness: 0.48,
  });

  const awningMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: awningTex,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.02,
  });

  const trimAndAcMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.68,
    metalness: 0.08,
  });

  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x2c3038,
    roughness: 0.44,
    metalness: 0.62,
  });

  // Ground-floor vitrin display glass (warm glowing shop interiors at dusk/night)
  const shopGlassMat = new THREE.MeshStandardMaterial({
    color: 0xb7d4df,
    emissive: new THREE.Color(0xffca7a),
    emissiveIntensity: 0.22,
    roughness: 0.14,
    metalness: 0.42,
  });

  // Upper residential lit apartment windows
  const aptWindowLitMat = new THREE.MeshStandardMaterial({
    color: 0x99b9ca,
    emissive: new THREE.Color(0xffc773),
    emissiveIntensity: 0.12,
    roughness: 0.16,
    metalness: 0.36,
  });

  // Upper residential unlit sky-reflecting windows
  const aptWindowDarkMat = new THREE.MeshStandardMaterial({
    color: 0x6f8fa3,
    roughness: 0.18,
    metalness: 0.38,
  });

  // Shared signboard housing box material (back/frame)
  const signHousingMat = new THREE.MeshStandardMaterial({
    color: 0x2a2520,
    roughness: 0.52,
    metalness: 0.35,
  });

  // Cached signboard textures (keyed by `${category}|${name}`)
  const signTexCache = new Map<string, THREE.CanvasTexture>();
  const getSignTexture = (
    name: string,
    category: ShopCategory,
    subtitle: string
  ): THREE.CanvasTexture => {
    const key = `${category}|${name}`;
    const existing = signTexCache.get(key);
    if (existing) return existing;
    const tex = createShopSignTexture(name, category, subtitle, maxAnisotropy);
    signTexCache.set(key, tex);
    return tex;
  };

  // Spatial registries
  const buildingsByKey = new Map<string, BuildingFootprintRecord>();
  const chunks = new Map<string, BuildingChunk>();
  const poiCells = new Map<string, OsmPoiRecord[]>();
  const poiIds = new Set<string>();

  // Spatial road corridor index for keeping widened streets & sidewalks 100% clear of buildings
  const roadGrid = new Map<string, RoadCorridorSegment[]>();
  const roadSegKeys = new Set<string>();

  const registerRoadSegment = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    halfWidthM: number
  ): boolean => {
    const segLen = Math.hypot(bx - ax, bz - az);
    if (segLen < 0.8) return false;
    // Canonical order for deduplication across overlapping tiles
    const swap = ax > bx || (ax === bx && az > bz);
    const x0 = swap ? bx : ax;
    const z0 = swap ? bz : az;
    const x1 = swap ? ax : bx;
    const z1 = swap ? az : bz;
    const key = `${Math.round(x0 * 0.5)},${Math.round(z0 * 0.5)}|${Math.round(x1 * 0.5)},${Math.round(z1 * 0.5)}|${Math.round(halfWidthM * 2)}`;
    if (roadSegKeys.has(key)) return false;
    roadSegKeys.add(key);

    const pad = halfWidthM + FACADE_PROTRUSION_PAD_M;
    const seg: RoadCorridorSegment = {
      ax: x0,
      az: z0,
      bx: x1,
      bz: z1,
      halfWidthM,
      minX: Math.min(x0, x1) - pad,
      maxX: Math.max(x0, x1) + pad,
      minZ: Math.min(z0, z1) - pad,
      maxZ: Math.max(z0, z1) + pad,
    };

    const gx0 = Math.floor(seg.minX / ROAD_GRID_CELL_M);
    const gx1 = Math.floor(seg.maxX / ROAD_GRID_CELL_M);
    const gz0 = Math.floor(seg.minZ / ROAD_GRID_CELL_M);
    const gz1 = Math.floor(seg.maxZ / ROAD_GRID_CELL_M);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const ck = `${gx},${gz}`;
        let list = roadGrid.get(ck);
        if (!list) {
          list = [];
          roadGrid.set(ck, list);
        }
        list.push(seg);
      }
    }
    return true;
  };

  // Pre-seed Aydın's flagship & main boulevards strictly to asphalt carriageway edges
  for (const blv of AYDIN_MAIN_BOULEVARDS) {
    const worldPts = blv.latLngs.map(([lat, lng]) => latLngToWorldXZ(lat, lng));
    const hw = blv.isFlagship
      ? ROAD_PHYSICAL_WIDTHS_M.primaryAsphalt * 0.5 - 0.5
      : ROAD_PHYSICAL_WIDTHS_M.secondaryAsphalt * 0.5 - 0.5;
    for (let s = 0; s < worldPts.length - 1; s++) {
      registerRoadSegment(
        worldPts[s][0],
        worldPts[s][1],
        worldPts[s + 1][0],
        worldPts[s + 1][1],
        hw
      );
    }
  }

  const collectNearbyRoadSegments = (
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number
  ): RoadCorridorSegment[] => {
    const gx0 = Math.floor(minX / ROAD_GRID_CELL_M);
    const gx1 = Math.floor(maxX / ROAD_GRID_CELL_M);
    const gz0 = Math.floor(minZ / ROAD_GRID_CELL_M);
    const gz1 = Math.floor(maxZ / ROAD_GRID_CELL_M);
    const seen = new Set<RoadCorridorSegment>();
    const out: RoadCorridorSegment[] = [];
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const list = roadGrid.get(`${gx},${gz}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const seg = list[i];
          if (seen.has(seg)) continue;
          if (seg.maxX < minX || seg.minX > maxX || seg.maxZ < minZ || seg.minZ > maxZ) continue;
          seen.add(seg);
          out.push(seg);
        }
      }
    }
    return out;
  };

  const computeRingBounds = (ring: Array<[number, number]>) => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let cx = 0;
    let cz = 0;
    for (let i = 0; i < ring.length; i++) {
      const [x, z] = ring[i];
      cx += x;
      cz += z;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    cx /= ring.length;
    cz /= ring.length;
    let radius = 0;
    for (let i = 0; i < ring.length; i++) {
      const d = Math.hypot(ring[i][0] - cx, ring[i][1] - cz);
      if (d > radius) radius = d;
    }
    return { cx, cz, radius, minX, maxX, minZ, maxZ };
  };

  const isPointInRoadCorridor = (
    px: number,
    pz: number,
    nearbySegs: RoadCorridorSegment[],
    extraPad = FACADE_PROTRUSION_PAD_M
  ): boolean => {
    for (let i = 0; i < nearbySegs.length; i++) {
      const seg = nearbySegs[i];
      const clearR = seg.halfWidthM + extraPad;
      if (closestPointOnSegment2D(px, pz, seg.ax, seg.az, seg.bx, seg.bz).distSq < clearR * clearR) {
        return true;
      }
    }
    return false;
  };

  const ringEncroachesRoad = (
    ring: Array<[number, number]>,
    nearbySegs: RoadCorridorSegment[],
    extraPad = FACADE_PROTRUSION_PAD_M
  ): boolean => {
    if (nearbySegs.length === 0) return false;
    const n = ring.length;
    for (let s = 0; s < nearbySegs.length; s++) {
      const seg = nearbySegs[s];
      const clearR = seg.halfWidthM + extraPad;
      const clearRSq = clearR * clearR;

      // Reject if road centerline endpoint or midpoint cuts inside the building polygon
      if (
        isPointInRingXZ(seg.ax, seg.az, ring) ||
        isPointInRingXZ(seg.bx, seg.bz, ring) ||
        isPointInRingXZ((seg.ax + seg.bx) * 0.5, (seg.az + seg.bz) * 0.5, ring)
      ) {
        return true;
      }

      // Exact edge-to-road-segment clearance check across every building wall
      for (let i = 0; i < n; i++) {
        const [e0x, e0z] = ring[i];
        const [e1x, e1z] = ring[(i + 1) % n];
        if (
          segmentToSegmentDistSq2D(e0x, e0z, e1x, e1z, seg.ax, seg.az, seg.bx, seg.bz) < clearRSq
        ) {
          return true;
        }
      }
    }
    return false;
  };

  /**
   * Scales a generic building footprint gently toward its centroid (~88%) and keeps it off
   * asphalt lanes. Only removes buildings whose centroids sit directly on the asphalt lane
   * or whose asphalt-overlapping edges cannot be cleanly tucked back onto the parcel.
   */
  const fitFootprintClearOfRoads = (
    rawRing: Array<[number, number]>,
    applyShrink: boolean
  ): {
    ring: Array<[number, number]>;
    cx: number;
    cz: number;
    radius: number;
    area: number;
  } | null => {
    const rawBounds = computeRingBounds(rawRing);
    const baseRing: Array<[number, number]> = applyShrink
      ? rawRing.map(([vx, vz]) => [
          rawBounds.cx + (vx - rawBounds.cx) * FOOTPRINT_SHRINK_SCALE,
          rawBounds.cz + (vz - rawBounds.cz) * FOOTPRINT_SHRINK_SCALE,
        ])
      : rawRing.map(([vx, vz]) => [vx, vz]);

    const shrunkArea = Math.abs(signedAreaXZ(baseRing));
    if (shrunkArea < 12) return null;

    const b = computeRingBounds(baseRing);
    const nearbySegs = collectNearbyRoadSegments(b.minX, b.maxX, b.minZ, b.maxZ);

    // Fast path: clear of all asphalt carriageways
    if (!ringEncroachesRoad(baseRing, nearbySegs)) {
      return { ring: baseRing, cx: b.cx, cz: b.cz, radius: b.radius, area: shrunkArea };
    }

    // Only reject outright when the building centroid sits squarely inside the asphalt carriageway
    if (isPointInRoadCorridor(b.cx, b.cz, nearbySegs, -0.45)) {
      return null;
    }

    // Gently tuck road-facing vertices back off the asphalt edge (up to 5.4m pullback)
    const trimmed: Array<[number, number]> = baseRing.map(([vx, vz]) => [vx, vz]);
    const MAX_VERTEX_PUSH_M = 5.4;

    for (let pass = 0; pass < 2; pass++) {
      for (let k = 0; k < trimmed.length; k++) {
        let vx = trimmed[k][0];
        let vz = trimmed[k][1];
        const origX = baseRing[k][0];
        const origZ = baseRing[k][1];

        for (let s = 0; s < nearbySegs.length; s++) {
          const seg = nearbySegs[s];
          const targetClear = seg.halfWidthM + FACADE_PROTRUSION_PAD_M + 0.14;
          const res = closestPointOnSegment2D(vx, vz, seg.ax, seg.az, seg.bx, seg.bz);
          if (res.distSq < targetClear * targetClear) {
            const dist = Math.sqrt(res.distSq);
            let pushX = vx - res.qx;
            let pushZ = vz - res.qz;
            if (dist > 1e-3) {
              pushX /= dist;
              pushZ /= dist;
            } else {
              const tx = b.cx - vx;
              const tz = b.cz - vz;
              const tl = Math.hypot(tx, tz) || 1;
              pushX = tx / tl;
              pushZ = tz / tl;
            }
            const needed = targetClear - dist;
            vx += pushX * needed;
            vz += pushZ * needed;
          }
        }

        if (Math.hypot(vx - origX, vz - origZ) > MAX_VERTEX_PUSH_M) {
          return null;
        }
        trimmed[k][0] = vx;
        trimmed[k][1] = vz;
      }
    }

    const cleaned = normalizeRingXZ(trimmed);
    if (cleaned.length < 3 || signedAreaXZ(cleaned) >= 0) return null;
    const trimmedArea = Math.abs(signedAreaXZ(cleaned));
    if (trimmedArea < 12 || trimmedArea < shrunkArea * 0.35) return null;
    if (!isSimplePolygonXZ(cleaned)) return null;

    const tb = computeRingBounds(cleaned);
    const verifySegs = collectNearbyRoadSegments(tb.minX, tb.maxX, tb.minZ, tb.maxZ);
    if (ringEncroachesRoad(cleaned, verifySegs)) return null;

    return {
      ring: cleaned,
      cx: tb.cx,
      cz: tb.cz,
      radius: tb.radius,
      area: trimmedArea,
    };
  };

  const poiCellKey = (x: number, z: number) =>
    `${Math.floor(x / POI_CELL_M)},${Math.floor(z / POI_CELL_M)}`;

  const registerPoi = (poi: OsmPoiRecord) => {
    if (poiIds.has(poi.id)) return;
    poiIds.add(poi.id);
    const ck = poiCellKey(poi.x, poi.z);
    let list = poiCells.get(ck);
    if (!list) {
      list = [];
      poiCells.set(ck, list);
    }
    list.push(poi);
  };

  // Seed curated real Aydın street shops as fallback anchors (lower priority than live OSM POIs)
  CURATED_AYDIN_SHOPS.forEach((s, idx) => {
    const [wx, wz] = latLngToWorldXZ(s.lat, s.lng);
    registerPoi({
      id: `curated-${idx}`,
      name: s.name,
      category: s.category,
      subtitle: s.subtitle,
      x: wx,
      z: wz,
      fromLiveOsm: false,
    });
  });

  const findNearestPoiForBuilding = (
    cx: number,
    cz: number,
    maxDistM: number,
    usedPoiIds: Set<string>
  ): OsmPoiRecord | null => {
    const gx = Math.floor(cx / POI_CELL_M);
    const gz = Math.floor(cz / POI_CELL_M);
    let best: OsmPoiRecord | null = null;
    let bestScore = Infinity;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = poiCells.get(`${gx + dx},${gz + dz}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const p = list[i];
          if (usedPoiIds.has(p.id)) continue;
          const dist = Math.hypot(p.x - cx, p.z - cz);
          if (dist > maxDistM) continue;
          // Prioritize real live OSM POIs over curated fallback anchors
          const score = p.fromLiveOsm ? dist * 0.55 : dist + 6.0;
          if (score < bestScore) {
            bestScore = score;
            best = p;
          }
        }
      }
    }
    return best;
  };

  // =========================================================================
  // Reusable scratch transforms for building chunk construction
  // =========================================================================
  const _m = new THREE.Matrix4();
  const _pos = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const _scl = new THREE.Vector3(1, 1, 1);

  const composeTransform = (
    x: number,
    y: number,
    z: number,
    rotY: number,
    rotX = 0
  ): THREE.Matrix4 => {
    _pos.set(x, y, z);
    _euler.set(rotX, rotY, 0, 'YXZ');
    _quat.setFromEuler(_euler);
    _scl.set(1, 1, 1);
    return _m.compose(_pos, _quat, _scl);
  };

  // Sandbox building editing state (declared here so buildRecordsMeshGroup can skip the active live-edited building)
  const buildingsById = new Map<string, BuildingFootprintRecord>();
  const deletedRecordsBackup = new Map<string, BuildingFootprintRecord>();
  const savedOverrides = new Map<string, DynamicBuildingOverride>();

  const loadOverridesFromStorage = () => {
    try {
      const raw = window.localStorage.getItem(BUILDING_EDITS_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, DynamicBuildingOverride>;
      if (!parsed || typeof parsed !== 'object') return;
      for (const [id, entry] of Object.entries(parsed)) {
        if (!entry || typeof entry !== 'object') continue;
        if (entry.deleted) {
          savedOverrides.set(id, { deleted: true });
        } else {
          const dx = Number(entry.dx ?? 0);
          const dz = Number(entry.dz ?? 0);
          const rotY = Number(entry.rotY ?? 0);
          if (
            Number.isFinite(dx) &&
            Number.isFinite(dz) &&
            Number.isFinite(rotY) &&
            (Math.abs(dx) > 1e-3 || Math.abs(dz) > 1e-3 || Math.abs(rotY) > 1e-4)
          ) {
            savedOverrides.set(id, {
              dx,
              dz,
              rotY,
              x: Number.isFinite(Number(entry.x)) ? Number(entry.x) : undefined,
              z: Number.isFinite(Number(entry.z)) ? Number(entry.z) : undefined,
            });
          }
        }
      }
    } catch {
      // Ignore corrupt or blocked localStorage
    }
  };
  loadOverridesFromStorage();

  const saveOverridesToStorage = () => {
    try {
      if (savedOverrides.size === 0) {
        window.localStorage.removeItem(BUILDING_EDITS_STORAGE_KEY);
        return;
      }
      const obj: Record<string, DynamicBuildingOverride> = {};
      savedOverrides.forEach((val, key) => {
        obj[key] = val;
      });
      window.localStorage.setItem(BUILDING_EDITS_STORAGE_KEY, JSON.stringify(obj));
    } catch {
      // Ignore quota / privacy errors
    }
  };

  let sandboxActive = false;
  let hoveredBuildingId: string | null = null;
  let selectedBuildingId: string | null = null;
  let activeEditGroup: THREE.Group | null = null;
  let activeEditSignMats: THREE.MeshStandardMaterial[] = [];

  /**
   * Constructs a merged mesh group for a list of building records (used both for
   * 80m x 80m static chunks and for the single live-edited building in Sandbox mode).
   */
  const buildRecordsMeshGroup = (
    records: BuildingFootprintRecord[],
    groupName: string,
    skipBuildingId: string | null,
    outSignMats: THREE.MeshStandardMaterial[]
  ): THREE.Group => {
    const wallPos: number[] = [];
    const wallNorm: number[] = [];
    const wallUv: number[] = [];
    const wallCol: number[] = [];

    const roofGeos: THREE.BufferGeometry[] = [];
    const flatRoofGeos: THREE.BufferGeometry[] = [];
    const solarPanelGeos: THREE.BufferGeometry[] = [];
    const awningGeos: THREE.BufferGeometry[] = [];
    const trimAcGeos: THREE.BufferGeometry[] = [];
    const metalGeos: THREE.BufferGeometry[] = [];
    const shopGlassGeos: THREE.BufferGeometry[] = [];
    const litWinGeos: THREE.BufferGeometry[] = [];
    const darkWinGeos: THREE.BufferGeometry[] = [];

    const chunkGroup = new THREE.Group();
    chunkGroup.name = groupName;
    const usedPoiIds = new Set<string>();
    const usedFallbackNames = new Set<string>();
    const signMats = outSignMats;

    const detailLimit = isSoftwareGl ? 10 : 28;

    for (let rIdx = 0; rIdx < records.length; rIdx++) {
      const rec = records[rIdx];
      if (skipBuildingId && rec.id === skipBuildingId) continue;
      const ring = rec.ring;
      const n = ring.length;
      if (n < 3) continue;

      const isOrta = rec.districtStyle === 'ortamahalle';
      const isCuma = rec.districtStyle === 'cuma';

      const stuccoHex = isOrta
        ? ORTA_MAHALLE_STUCCO_PALETTE[rec.seed % ORTA_MAHALLE_STUCCO_PALETTE.length]
        : isCuma
          ? CUMA_STUCCO_PALETTE[rec.seed % CUMA_STUCCO_PALETTE.length]
          : STUCCO_PALETTE[rec.seed % STUCCO_PALETTE.length];
      const plinthHex = isOrta
        ? ORTA_MAHALLE_STONE_PLINTH_PALETTE[
            (rec.seed >> 2) % ORTA_MAHALLE_STONE_PLINTH_PALETTE.length
          ]
        : isCuma
          ? CUMA_PLINTH_PALETTE[(rec.seed >> 2) % CUMA_PLINTH_PALETTE.length]
          : GROUND_PLINTH_PALETTE[(rec.seed >> 2) % GROUND_PLINTH_PALETTE.length];
      const roofHex = isOrta
        ? ORTA_MAHALLE_ROOF_PALETTE[(rec.seed >> 3) % ORTA_MAHALLE_ROOF_PALETTE.length]
        : isCuma
          ? CUMA_ROOF_PALETTE[(rec.seed >> 3) % CUMA_ROOF_PALETTE.length]
          : TERRACOTTA_PALETTE[(rec.seed >> 3) % TERRACOTTA_PALETTE.length];
      const flatDeckHex = FLAT_ROOF_DECK_PALETTE[(rec.seed >> 5) % FLAT_ROOF_DECK_PALETTE.length];
      const awningHex = AWNING_PALETTE[(rec.seed >> 4) % AWNING_PALETTE.length];
      const shutterHex =
        ORTA_MAHALLE_SHUTTER_PALETTE[(rec.seed >> 6) % ORTA_MAHALLE_SHUTTER_PALETTE.length];

      const groundH = isOrta ? 3.25 : rec.isMainBoulevard ? 3.85 : 3.6;
      const wallH = rec.heightM;
      const hasCommercialGround = isOrta
        ? (rec.isMainBoulevard && rec.area >= 34) ||
          (rec.area >= 56 && hashInt(rec.seed, rIdx, 293) < 0.34)
        : isCuma
          ? (rec.isMainBoulevard && rec.area >= 30) ||
            (wallH >= 7.0 && rec.area >= 38 && hashInt(rec.seed, rIdx, 293) < 0.65)
          : (rec.isMainBoulevard && rec.area >= 30) || (wallH >= 7.0 && rec.area >= 42);
      // Historic Orta Mahalle houses ALWAYS feature a stone ground plinth even when residential
      const hasStoneGroundBase = hasCommercialGround || isOrta || (isCuma && wallH >= 7.0);
      const upperFloors = Math.max(1, Math.floor((wallH - groundH) / (isOrta ? 2.85 : 3.0)));
      const floorStepH = (wallH - groundH) / upperFloors;
      const detailed = rIdx < detailLimit;

      // Resolve matched real OSM shop/POI for this building
      let matchedShop: { name: string; category: ShopCategory; subtitle: string; x: number; z: number } | null =
        null;
      if (rec.directName && rec.directCategory) {
        matchedShop = {
          name: rec.directName,
          category: rec.directCategory,
          subtitle: rec.directSubtitle ?? 'İŞLETME',
          x: rec.cx,
          z: rec.cz,
        };
      } else if (hasCommercialGround) {
        const poi = findNearestPoiForBuilding(rec.cx, rec.cz, rec.radius + 16, usedPoiIds);
        if (poi) {
          usedPoiIds.add(poi.id);
          matchedShop = {
            name: poi.name,
            category: poi.category,
            subtitle: poi.subtitle,
            x: poi.x,
            z: poi.z,
          };
        } else if (
          (rec.isMainBoulevard && hashInt(rec.seed, rIdx, 313) < 0.72) ||
          (isCuma && hashInt(rec.seed, rIdx, 313) < 0.45) ||
          (isOrta && hashInt(rec.seed, rIdx, 313) < 0.32)
        ) {
          const shopPool = isOrta
            ? ORTA_MAHALLE_FALLBACK_SHOPS
            : isCuma
              ? CUMA_FALLBACK_SHOPS
              : BOULEVARD_FALLBACK_SHOPS;
          const startIdx = rec.seed % shopPool.length;
          for (let attempt = 0; attempt < shopPool.length; attempt++) {
            const candidate = shopPool[(startIdx + attempt) % shopPool.length];
            if (!usedFallbackNames.has(candidate.name)) {
              usedFallbackNames.add(candidate.name);
              matchedShop = {
                name: candidate.name,
                category: candidate.category,
                subtitle: candidate.subtitle,
                x: rec.cx,
                z: rec.cz,
              };
              break;
            }
          }
        }
      }

      // Find the best street-facing primary edge (longest edge, or closest to matched POI)
      let bestShopEdgeIdx = -1;
      let bestEdgeScore = -Infinity;
      for (let i = 0; i < n; i++) {
        const [x0, z0] = ring[i];
        const [x1, z1] = ring[(i + 1) % n];
        const len = Math.hypot(x1 - x0, z1 - z0);
        if (len < 3.4) continue;
        const mx = (x0 + x1) * 0.5;
        const mz = (z0 + z1) * 0.5;
        let score = Math.min(len, 18);
        if (matchedShop) {
          const distPoi = Math.hypot(matchedShop.x - mx, matchedShop.z - mz);
          score -= distPoi * 0.85;
        }
        if (score > bestEdgeScore) {
          bestEdgeScore = score;
          bestShopEdgeIdx = i;
        }
      }

      // 1. Extrude Ground Commercial Base + Upper Aegean Stucco Walls + Facade Architecture
      for (let i = 0; i < n; i++) {
        const [x0, z0] = ring[i];
        const [x1, z1] = ring[(i + 1) % n];
        const dx = x1 - x0;
        const dz = z1 - z0;
        const edgeLen = Math.hypot(dx, dz);
        if (edgeLen < 0.4) continue;

        const ux = dx / edgeLen;
        const uz = dz / edgeLen;
        // Outward normal for normalized ring (negative signedAreaXZ)
        const nx = -dz / edgeLen;
        const nz = dx / edgeLen;
        // Rotation around Y such that local +Z aligns with outward normal (nx, nz) and local +X aligns with edge
        const rotY = Math.atan2(nx, nz);

        // Ground-floor stone plinth wall (0 .. groundH)
        const splitY = hasStoneGroundBase ? groundH : 0;
        if (hasStoneGroundBase) {
          pushQuadToArrays(
            wallPos,
            wallNorm,
            wallUv,
            wallCol,
            x0,
            0,
            z0,
            x1,
            0,
            z1,
            x1,
            groundH,
            z1,
            x0,
            groundH,
            z0,
            nx,
            0,
            nz,
            edgeLen * 0.25,
            groundH * 0.25,
            plinthHex
          );
        }

        // Upper residential Aegean stucco facade wall (splitY .. wallH)
        pushQuadToArrays(
          wallPos,
          wallNorm,
          wallUv,
          wallCol,
          x0,
          splitY,
          z0,
          x1,
          splitY,
          z1,
          x1,
          wallH,
          z1,
          x0,
          wallH,
          z0,
          nx,
          0,
          nz,
          edgeLen * 0.22,
          (wallH - splitY) * 0.22,
          stuccoHex
        );

        // Skip intricate facade elements on very narrow walls (< 3.2m)
        if (edgeLen < 3.2) continue;

        const midX = (x0 + x1) * 0.5;
        const midZ = (z0 + z1) * 0.5;

        // Horizontal belt beam separating stone base & upper floors
        // Orta Mahalle uses authentic dark walnut timber hatıl; Cuma & standard use warm stone cornice
        if (hasStoneGroundBase && detailed) {
          trimAcGeos.push(
            createColoredBox(
              edgeLen + 0.16,
              isOrta ? 0.24 : 0.22,
              isOrta ? 0.3 : 0.26,
              isOrta ? 0x4c321f : isCuma ? 0xe6d6bc : 0xebe2d2,
              composeTransform(midX + nx * 0.09, groundH, midZ + nz * 0.09, rotY)
            )
          );
        }

        // Roofline cornice / overhanging dark walnut wooden eaves (saçak)
        if (detailed) {
          trimAcGeos.push(
            createColoredBox(
              edgeLen + (isOrta ? 0.44 : 0.2),
              isOrta ? 0.28 : 0.24,
              isOrta ? 0.56 : 0.28,
              isOrta ? 0x4b311e : isCuma ? 0xdfd0b7 : 0xf0e7d8,
              composeTransform(
                midX + nx * (isOrta ? 0.24 : 0.1),
                wallH - 0.12,
                midZ + nz * (isOrta ? 0.24 : 0.1),
                rotY
              )
            )
          );
        }

        // Orta Mahalle exposed walnut corner timber posts ("Ahşap Köşe Dikmesi") on upper story
        if (isOrta && detailed && wallH > groundH + 1.5) {
          const postH = wallH - groundH;
          const postMidY = groundH + postH * 0.5;
          trimAcGeos.push(
            createColoredBox(
              0.2,
              postH,
              0.2,
              0x4e3422,
              composeTransform(x0 + nx * 0.06, postMidY, z0 + nz * 0.06, rotY)
            )
          );
        }

        // Cuma Mahallesi horizontal floor stringcourses ("Kat Silmesi") on multi-story facades
        if (isCuma && detailed && upperFloors >= 2) {
          for (let sf = 1; sf < upperFloors; sf++) {
            const beltY = groundH + sf * floorStepH;
            trimAcGeos.push(
              createColoredBox(
                edgeLen + 0.14,
                0.15,
                0.22,
                0xefe4d0,
                composeTransform(midX + nx * 0.07, beltY, midZ + nz * 0.07, rotY)
              )
            );
          }
        }

        // 2. Ground-Floor Commercial Shopfront (Glazed Display Windows + Striped Awning)
        const isPrimaryFacade = i === bestShopEdgeIdx;
        const shouldHaveShopfront =
          hasCommercialGround &&
          (isPrimaryFacade ||
            (rec.isMainBoulevard && edgeLen >= 5.0) ||
            (edgeLen >= 6.5 && hashInt(rec.seed, i, 19) < 0.62));

        if (shouldHaveShopfront && detailed) {
          const shopMargin = 0.65;
          const usableW = edgeLen - shopMargin * 2;
          const bayCount = Math.max(1, Math.min(4, Math.floor(usableW / 3.4)));
          const bayStep = usableW / bayCount;

          for (let b = 0; b < bayCount; b++) {
            const distAlong = shopMargin + bayStep * (b + 0.5);
            const bx = x0 + ux * distAlong;
            const bz = z0 + uz * distAlong;
            const winW = Math.min(2.65, bayStep - 0.55);

            // Dark anodized aluminum shopfront frame
            metalGeos.push(
              createPlainBox(
                winW + 0.22,
                2.75,
                0.14,
                composeTransform(bx + nx * 0.05, 1.48, bz + nz * 0.05, rotY)
              )
            );
            // Warm reflective glazed shop display window (vitrin camı)
            shopGlassGeos.push(
              createPlainBox(
                winW,
                2.45,
                0.08,
                composeTransform(bx + nx * 0.1, 1.5, bz + nz * 0.1, rotY)
              )
            );
            // Vertical shopfront mullion & low travertine kickplate stallriser
            trimAcGeos.push(
              createColoredBox(
                winW + 0.24,
                0.28,
                0.18,
                0xd8cebc,
                composeTransform(bx + nx * 0.08, 0.15, bz + nz * 0.08, rotY)
              )
            );
          }

          // Projecting Striped Canvas Shop Awning (Tente) over the sidewalk
          const awningW = Math.min(edgeLen - 0.7, 13.5);
          if (awningW >= 2.2) {
            const awningColor =
              bOrHashAwning(matchedShop?.category, rec.seed + i, awningHex);
            // Sloped awning canopy
            awningGeos.push(
              createColoredBox(
                awningW,
                0.12,
                1.28,
                awningColor,
                composeTransform(midX + nx * 0.64, 2.98, midZ + nz * 0.64, rotY, 0.28)
              )
            );
            // Front hanging valance flap
            awningGeos.push(
              createColoredBox(
                awningW,
                0.28,
                0.06,
                awningColor,
                composeTransform(midX + nx * 1.24, 2.68, midZ + nz * 1.24, rotY)
              )
            );
            // Awning support arms
            const armOffset = awningW * 0.44;
            [-armOffset, armOffset].forEach((ao) => {
              const ax = midX + ux * ao + nx * 0.52;
              const az = midZ + uz * ao + nz * 0.52;
              metalGeos.push(
                createPlainBox(0.06, 0.06, 1.05, composeTransform(ax, 2.86, az, rotY))
              );
            });
          }

          // 3. Real 3D Shop Signboard (Gerçek Dükkan Tabelası) mounted above primary facade awning
          if (isPrimaryFacade && matchedShop && edgeLen >= 3.8) {
            const signW = THREE.MathUtils.clamp(edgeLen * 0.54, 2.5, 4.9);
            const signH = 0.82;
            const signY = 3.68;
            const sx = midX + nx * 0.22;
            const sz = midZ + nz * 0.22;

            // 3D signboard frame box
            const housing = new THREE.Mesh(
              new THREE.BoxGeometry(signW + 0.14, signH + 0.12, 0.2),
              signHousingMat
            );
            housing.position.set(sx, signY, sz);
            housing.rotation.y = rotY;
            housing.castShadow = !isSoftwareGl;
            chunkGroup.add(housing);

            // Illuminated/Wooden signboard face with real Turkish shop name
            const signTex = getSignTexture(
              matchedShop.name,
              matchedShop.category,
              matchedShop.subtitle
            );
            const isBacklit =
              matchedShop.category === 'pharmacy' ||
              matchedShop.category === 'bank' ||
              matchedShop.category === 'market' ||
              matchedShop.category === 'boutique';
            const signFaceMat = new THREE.MeshStandardMaterial({
              map: signTex,
              emissiveMap: signTex,
              emissive: new THREE.Color(isBacklit ? 0xffffff : 0xffe4b0),
              emissiveIntensity: isBacklit ? 0.35 : 0.15,
              roughness: isBacklit ? 0.28 : 0.62,
              metalness: 0.05,
            });
            signMats.push(signFaceMat);

            const face = new THREE.Mesh(new THREE.PlaneGeometry(signW, signH), signFaceMat);
            face.position.set(sx + nx * 0.112, signY, sz + nz * 0.112);
            face.rotation.y = rotY;
            chunkGroup.add(face);
          }
        }

        // 4A. Iconic Orta Mahalle Projecting Ottoman Bay Window ("Cumba") with Eliböğründe Brackets
        const hasOrtaCumba =
          isOrta &&
          detailed &&
          isPrimaryFacade &&
          edgeLen >= 4.4 &&
          wallH >= groundH + 2.4 &&
          hashInt(rec.seed, i, 367) < 0.82;
        let cumbaHalfSpan = 0;

        if (hasOrtaCumba) {
          const cumbaW = THREE.MathUtils.clamp(edgeLen * 0.44, 2.35, 4.35);
          const cumbaD = 0.78;
          const cumbaH = Math.min(wallH - groundH - 0.14, 3.25);
          const cumbaBaseY = groundH + 0.08;
          const cumbaMidY = cumbaBaseY + cumbaH * 0.5;
          cumbaHalfSpan = cumbaW * 0.5 + 0.45;

          // Cantilevered plastered cumba volume
          trimAcGeos.push(
            createColoredBox(
              cumbaW,
              cumbaH,
              cumbaD,
              stuccoHex,
              composeTransform(midX + nx * (cumbaD * 0.5), cumbaMidY, midZ + nz * (cumbaD * 0.5), rotY)
            )
          );
          // Dark walnut bottom sill & overhanging cumba eave cap
          trimAcGeos.push(
            createColoredBox(
              cumbaW + 0.18,
              0.18,
              cumbaD + 0.18,
              0x4b311e,
              composeTransform(midX + nx * (cumbaD * 0.5), cumbaBaseY, midZ + nz * (cumbaD * 0.5), rotY)
            )
          );
          trimAcGeos.push(
            createColoredBox(
              cumbaW + 0.34,
              0.2,
              cumbaD + 0.32,
              0x4b311e,
              composeTransform(
                midX + nx * (cumbaD * 0.5 + 0.08),
                cumbaBaseY + cumbaH + 0.04,
                midZ + nz * (cumbaD * 0.5 + 0.08),
                rotY
              )
            )
          );
          // 3 Angled dark walnut timber corbel brackets ("Eliböğründe") beneath the cumba
          for (const brFactor of [-0.38, 0, 0.38]) {
            const bx = midX + ux * (cumbaW * brFactor) + nx * 0.34;
            const bz = midZ + uz * (cumbaW * brFactor) + nz * 0.34;
            trimAcGeos.push(
              createColoredBox(
                0.14,
                0.86,
                0.16,
                0x4a301d,
                composeTransform(bx, cumbaBaseY - 0.38, bz, rotY, 0.58)
              )
            );
          }
          // Paired tall narrow historic Ottoman cumba windows with walnut frames
          const cumbaWinCount = cumbaW >= 3.2 ? 3 : 2;
          const cWinStep = (cumbaW - 0.45) / cumbaWinCount;
          for (let cw = 0; cw < cumbaWinCount; cw++) {
            const cOff = -((cumbaW - 0.45) * 0.5) + cWinStep * (cw + 0.5);
            const cwx = midX + ux * cOff;
            const cwz = midZ + uz * cOff;
            const cWinH = Math.min(1.52, cumbaH - 0.65);
            const cWinLit = hashInt(rec.seed + cw * 19, i, 409) < 0.52;
            trimAcGeos.push(
              createColoredBox(
                0.86,
                cWinH + 0.14,
                0.1,
                0x4f3522,
                composeTransform(cwx + nx * (cumbaD + 0.02), cumbaMidY + 0.04, cwz + nz * (cumbaD + 0.02), rotY)
              )
            );
            (cWinLit ? litWinGeos : darkWinGeos).push(
              createPlainBox(
                0.68,
                cWinH - 0.08,
                0.08,
                composeTransform(cwx + nx * (cumbaD + 0.06), cumbaMidY + 0.04, cwz + nz * (cumbaD + 0.06), rotY)
              )
            );
          }
        }

        // 4B. Upper-Floor Windows, District Balconies, Shutters & Exterior AC Units
        if (detailed && edgeLen >= 3.6) {
          const margin = 0.9;
          const spanW = edgeLen - margin * 2;
          const cols = Math.max(1, Math.min(5, Math.floor(spanW / 3.0)));
          const colStep = spanW / cols;

          for (let f = 0; f < upperFloors; f++) {
            const floorBaseY = (hasStoneGroundBase ? groundH : 0.4) + f * floorStepH;
            const winCenterY = floorBaseY + floorStepH * 0.52;

            for (let c = 0; c < cols; c++) {
              const along = margin + colStep * (c + 0.5);
              // Do not place regular windows directly behind Orta Mahalle's projecting cumba on 1st upper floor
              if (hasOrtaCumba && f === 0 && Math.abs(along - edgeLen * 0.5) < cumbaHalfSpan) {
                continue;
              }

              const wx = x0 + ux * along;
              const wz = z0 + uz * along;
              const hCell = hashInt(rec.seed + f * 31, i * 17 + c, 73);
              const isLit = hashInt(rec.seed + f * 13, i * 29 + c, 101) < 0.44;
              const winTarget = isLit ? litWinGeos : darkWinGeos;

              if (isOrta) {
                // Historic Orta Mahalle tall timber-framed window + Aegean wooden shutters ("Ahşap Panjur")
                const wW = 0.96;
                const wH = Math.min(1.52, floorStepH - 0.72);
                // Walnut timber casing
                trimAcGeos.push(
                  createColoredBox(
                    wW + 0.16,
                    wH + 0.14,
                    0.1,
                    0x533824,
                    composeTransform(wx + nx * 0.04, winCenterY, wz + nz * 0.04, rotY)
                  )
                );
                winTarget.push(
                  createPlainBox(
                    wW - 0.08,
                    wH - 0.08,
                    0.08,
                    composeTransform(wx + nx * 0.08, winCenterY, wz + nz * 0.08, rotY)
                  )
                );
                // Flanking colored Aegean wooden shutters on open bays
                if (colStep >= 2.2) {
                  const shW = 0.36;
                  for (const sSide of [-1, 1]) {
                    const shShift = (wW * 0.5 + shW * 0.5 + 0.06) * sSide;
                    trimAcGeos.push(
                      createColoredBox(
                        shW,
                        wH + 0.04,
                        0.08,
                        shutterHex,
                        composeTransform(
                          wx + ux * shShift + nx * 0.07,
                          winCenterY,
                          wz + uz * shShift + nz * 0.07,
                          rotY
                        )
                      )
                    );
                  }
                }
              } else {
                const isFrenchBalcony =
                  colStep >= 2.5 && (isPrimaryFacade ? hCell < 0.68 : hCell < 0.45);
                const isCumaEnclosedBalcony =
                  isCuma && isFrenchBalcony && hashInt(rec.seed + f * 17, i * 23 + c, 149) < 0.62;

                if (isCumaEnclosedBalcony) {
                  // Signature Cuma Mahallesi projecting cantilevered balcony with solid plaster parapet + top rail
                  const balW = Math.min(2.15, colStep - 0.45);
                  const balD = 0.72;
                  const doorW = 1.24;
                  const doorH = Math.min(2.1, floorStepH - 0.65);
                  const doorMidY = floorBaseY + doorH * 0.5 + 0.22;

                  // Warm cedar/cream door casing & glass
                  trimAcGeos.push(
                    createColoredBox(
                      doorW + 0.18,
                      doorH + 0.14,
                      0.12,
                      0x6b4b32,
                      composeTransform(wx + nx * 0.04, doorMidY, wz + nz * 0.04, rotY)
                    )
                  );
                  winTarget.push(
                    createPlainBox(
                      doorW - 0.06,
                      doorH - 0.08,
                      0.08,
                      composeTransform(wx + nx * 0.085, doorMidY, wz + nz * 0.085, rotY)
                    )
                  );
                  // Deeper projecting balcony floor slab
                  trimAcGeos.push(
                    createColoredBox(
                      balW,
                      0.18,
                      balD,
                      0xe3d4bc,
                      composeTransform(wx + nx * (balD * 0.5), floorBaseY + 0.16, wz + nz * (balD * 0.5), rotY)
                    )
                  );
                  // Solid warm-plaster parapet front & side cheeks
                  trimAcGeos.push(
                    createColoredBox(
                      balW,
                      0.72,
                      0.12,
                      stuccoHex,
                      composeTransform(wx + nx * (balD - 0.06), floorBaseY + 0.58, wz + nz * (balD - 0.06), rotY)
                    )
                  );
                  for (const bSide of [-1, 1]) {
                    trimAcGeos.push(
                      createColoredBox(
                        0.12,
                        0.72,
                        balD,
                        stuccoHex,
                        composeTransform(
                          wx + ux * (balW * 0.5 - 0.06) * bSide + nx * (balD * 0.5),
                          floorBaseY + 0.58,
                          wz + uz * (balW * 0.5 - 0.06) * bSide + nz * (balD * 0.5),
                          rotY
                        )
                      )
                    );
                  }
                  // Wrought-iron top handrail above solid parapet
                  metalGeos.push(
                    createPlainBox(
                      balW + 0.04,
                      0.055,
                      0.055,
                      composeTransform(wx + nx * (balD - 0.06), floorBaseY + 1.04, wz + nz * (balD - 0.06), rotY)
                    )
                  );
                } else if (isFrenchBalcony) {
                  // Full-height Aegean French balcony glass door + cream casing
                  const doorW = 1.28;
                  const doorH = Math.min(2.15, floorStepH - 0.65);
                  const doorMidY = floorBaseY + doorH * 0.5 + 0.22;

                  trimAcGeos.push(
                    createColoredBox(
                      doorW + 0.18,
                      doorH + 0.14,
                      0.12,
                      isCuma ? 0x6b4b32 : 0xf6f2ea,
                      composeTransform(wx + nx * 0.04, doorMidY, wz + nz * 0.04, rotY)
                    )
                  );
                  winTarget.push(
                    createPlainBox(
                      doorW - 0.06,
                      doorH - 0.08,
                      0.08,
                      composeTransform(wx + nx * 0.085, doorMidY, wz + nz * 0.085, rotY)
                    )
                  );
                  trimAcGeos.push(
                    createColoredBox(
                      doorW + 0.48,
                      0.16,
                      0.46,
                      0xe8dece,
                      composeTransform(wx + nx * 0.23, floorBaseY + 0.16, wz + nz * 0.23, rotY)
                    )
                  );
                  const railY = floorBaseY + 1.02;
                  metalGeos.push(
                    createPlainBox(
                      doorW + 0.4,
                      0.055,
                      0.055,
                      composeTransform(wx + nx * 0.41, railY, wz + nz * 0.41, rotY)
                    )
                  );
                  [-0.65, 0, 0.65].forEach((bOff) => {
                    const rx = wx + ux * bOff + nx * 0.41;
                    const rz = wz + uz * bOff + nz * 0.41;
                    metalGeos.push(
                      createPlainBox(
                        0.045,
                        0.82,
                        0.045,
                        composeTransform(rx, floorBaseY + 0.61, rz, rotY)
                      )
                    );
                  });
                } else {
                  // Classic Aegean apartment window with warm sill
                  const wW = 1.18;
                  const wH = 1.38;
                  trimAcGeos.push(
                    createColoredBox(
                      wW + 0.16,
                      wH + 0.14,
                      0.1,
                      isCuma ? 0x6b4b32 : 0xf5f0e7,
                      composeTransform(wx + nx * 0.04, winCenterY, wz + nz * 0.04, rotY)
                    )
                  );
                  winTarget.push(
                    createPlainBox(
                      wW - 0.06,
                      wH - 0.08,
                      0.08,
                      composeTransform(wx + nx * 0.08, winCenterY, wz + nz * 0.08, rotY)
                    )
                  );
                  trimAcGeos.push(
                    createColoredBox(
                      wW + 0.3,
                      0.11,
                      0.24,
                      0xe4d9c7,
                      composeTransform(wx + nx * 0.12, winCenterY - wH * 0.5 - 0.06, wz + nz * 0.12, rotY)
                    )
                  );
                }

                // Exterior AC Condenser Unit (skip on historic Orta Mahalle houses; lighter rate on Cuma)
                const acProb = isCuma ? 0.18 : 0.34;
                if (colStep >= 2.8 && hashInt(rec.seed + f * 53, i * 11 + c, 211) < acProb) {
                  const acSide = (c + f) % 2 === 0 ? 1 : -1;
                  const acShift = Math.min(colStep * 0.4, 1.12) * acSide;
                  const acX = wx + ux * acShift + nx * 0.22;
                  const acZ = wz + uz * acShift + nz * 0.22;
                  const acY = floorBaseY + 0.62;

                  trimAcGeos.push(
                    createColoredBox(
                      0.74,
                      0.52,
                      0.32,
                      0xe7e5df,
                      composeTransform(acX, acY, acZ, rotY)
                    )
                  );
                  metalGeos.push(
                    createPlainBox(
                      0.36,
                      0.36,
                      0.05,
                      composeTransform(
                        acX - ux * 0.12 + nx * 0.165,
                        acY,
                        acZ - uz * 0.12 + nz * 0.165,
                        rotY
                      )
                    )
                  );
                }
              }
            }
          }
        }
      }

      // 5. Varied Aegean Roof Architecture (Historic Pitched Kiremit in Orta/Cuma + Modern Terraces)
      if (rec.roofStyle === 'terracotta_hip') {
        const pitchScale =
          (isOrta ? 0.96 : isCuma ? 0.88 : 0.78) + hashInt(rec.seed, rIdx, 401) * 0.45;
        const roofH = THREE.MathUtils.clamp(
          (1.35 + Math.sqrt(rec.area) * (isOrta ? 0.095 : 0.075)) * pitchScale,
          1.4,
          isOrta ? 3.2 : 2.75
        );
        const roofGeo = buildTerracottaRoofGeometry(ring, rec.cx, rec.cz, wallH, roofH, roofHex);
        if (roofGeo) roofGeos.push(roofGeo);
      } else {
        const isPenthouse = rec.roofStyle === 'penthouse_terrace' && rec.area >= 72;
        const parapetH = 0.72 + hashInt(rec.seed, rIdx, 419) * 0.28;
        const { deckGeo, parapetGeo } = buildFlatTerraceRoofGeometry(
          ring,
          rec.cx,
          rec.cz,
          wallH,
          parapetH,
          flatDeckHex,
          stuccoHex,
          isPenthouse
        );
        if (deckGeo) flatRoofGeos.push(deckGeo);
        if (parapetGeo) trimAcGeos.push(parapetGeo);

        // Authentic Aydın Rooftop Details on Flat Terraces (Güneş Enerjisi / Stair Bulkhead)
        if (detailed && !isPenthouse && rec.area >= 65) {
          const rotRoof = (rec.seed % 4) * (Math.PI * 0.5);
          // Iconic Aegean solar water heater (tilted dark-blue collector + white hot-water tank)
          if (hashInt(rec.seed, rIdx, 433) < 0.68) {
            const ox = Math.cos(rotRoof) * 1.1;
            const oz = Math.sin(rotRoof) * 1.1;
            solarPanelGeos.push(
              createPlainBox(
                2.1,
                0.09,
                1.35,
                composeTransform(rec.cx + ox, wallH + 0.72, rec.cz + oz, rotRoof, 0.52)
              )
            );
            trimAcGeos.push(
              createColoredBox(
                1.95,
                0.42,
                0.42,
                0xf4f2ec,
                composeTransform(
                  rec.cx + ox - Math.sin(rotRoof) * 0.68,
                  wallH + 1.24,
                  rec.cz + oz - Math.cos(rotRoof) * 0.68,
                  rotRoof
                )
              )
            );
          }
          // Compact rooftop stair access bulkhead on larger apartment blocks
          if (rec.area >= 135 && hashInt(rec.seed, rIdx, 449) < 0.58) {
            const bx = rec.cx - Math.cos(rotRoof) * 1.8;
            const bz = rec.cz - Math.sin(rotRoof) * 1.8;
            trimAcGeos.push(
              createColoredBox(
                2.5,
                2.1,
                2.2,
                stuccoHex,
                composeTransform(bx, wallH + 1.08, bz, rotRoof)
              )
            );
          }
        }
      }
    }

    // Merge each material bucket into a single crisp draw call per chunk!
    const wallGeo = buildBufferFromArrays(wallPos, wallNorm, wallUv, wallCol);
    if (wallGeo) {
      const m = new THREE.Mesh(wallGeo, wallMat);
      m.castShadow = !isSoftwareGl;
      m.receiveShadow = true;
      chunkGroup.add(m);
    }

    const addMergedBucket = (
      geos: THREE.BufferGeometry[],
      mat: THREE.Material,
      castShadow: boolean,
      receiveShadow: boolean
    ) => {
      if (geos.length === 0) return;
      const merged = mergeGeometries(geos, false);
      for (let i = 0; i < geos.length; i++) geos[i].dispose();
      if (!merged) return;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = castShadow && !isSoftwareGl;
      mesh.receiveShadow = receiveShadow;
      chunkGroup.add(mesh);
    };

    addMergedBucket(roofGeos, roofMat, true, true);
    addMergedBucket(flatRoofGeos, flatRoofMat, false, true);
    addMergedBucket(solarPanelGeos, solarPanelMat, false, false);
    addMergedBucket(awningGeos, awningMat, false, false);
    addMergedBucket(trimAcGeos, trimAndAcMat, false, true);
    addMergedBucket(metalGeos, darkMetalMat, false, false);
    addMergedBucket(shopGlassGeos, shopGlassMat, false, false);
    addMergedBucket(litWinGeos, aptWindowLitMat, false, false);
    addMergedBucket(darkWinGeos, aptWindowDarkMat, false, false);

    return chunkGroup;
  };

  const buildChunkMeshGroup = (chunk: BuildingChunk): THREE.Group => {
    const signMats: THREE.MeshStandardMaterial[] = [];
    const g = buildRecordsMeshGroup(
      chunk.records,
      `bldg-chunk-${chunk.key}`,
      selectedBuildingId,
      signMats
    );
    chunk.signMaterials = signMats;
    return g;
  };

  const disposeChunkMeshes = (chunk: BuildingChunk) => {
    if (!chunk.group) return;
    chunk.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
      }
    });
    for (let i = 0; i < chunk.signMaterials.length; i++) {
      chunk.signMaterials[i].dispose();
    }
    chunk.signMaterials = [];
    rootGroup.remove(chunk.group);
    chunk.group = null;
    chunk.built = false;
    chunk.visible = false;
  };

  // =========================================================================
  // Live OpenFreeMap Vector Tile Ingestion (`transportation` + `poi` + `building`)
  // =========================================================================

  const purgeRoadEncroachingBuildings = (
    dirtyMinX: number,
    dirtyMaxX: number,
    dirtyMinZ: number,
    dirtyMaxZ: number
  ) => {
    const minIx = Math.floor((dirtyMinX - 45) / CHUNK_SIZE_M);
    const maxIx = Math.floor((dirtyMaxX + 45) / CHUNK_SIZE_M);
    const minIz = Math.floor((dirtyMinZ - 45) / CHUNK_SIZE_M);
    const maxIz = Math.floor((dirtyMaxZ + 45) / CHUNK_SIZE_M);

    for (let ix = minIx; ix <= maxIx; ix++) {
      for (let iz = minIz; iz <= maxIz; iz++) {
        const chunk = chunks.get(`${ix},${iz}`);
        if (!chunk || chunk.records.length === 0) continue;

        let changed = false;
        const kept: BuildingFootprintRecord[] = [];
        for (let i = 0; i < chunk.records.length; i++) {
          const rec = chunk.records[i];
          // Never auto-purge a building the user manually edited in Sandbox mode
          if (savedOverrides.has(rec.id)) {
            kept.push(rec);
            continue;
          }
          const b = computeRingBounds(rec.ring);
          const nearbySegs = collectNearbyRoadSegments(b.minX, b.maxX, b.minZ, b.maxZ);
          if (!ringEncroachesRoad(rec.ring, nearbySegs)) {
            kept.push(rec);
            continue;
          }

          changed = true;
          const fitted = fitFootprintClearOfRoads(rec.origRing, false);
          if (
            fitted &&
            !doesRingOverlapCustomLandmarkExclusion(fitted.ring, fitted.cx, fitted.cz, 4)
          ) {
            rec.origRing = fitted.ring.map(([x, z]) => [x, z]);
            rec.origCx = fitted.cx;
            rec.origCz = fitted.cz;
            rec.ring = fitted.ring;
            rec.cx = fitted.cx;
            rec.cz = fitted.cz;
            rec.radius = fitted.radius;
            rec.area = fitted.area;
            kept.push(rec);
          } else {
            buildingsByKey.delete(rec.key);
            buildingsById.delete(rec.id);
          }
        }

        if (changed) {
          chunk.records = kept;
          if (chunk.records.length === 0 && chunk.group) {
            disposeChunkMeshes(chunk);
            chunk.dirty = false;
          } else {
            chunk.dirty = true;
          }
        }
      }
    }
  };

  const ingestFromMap = (map: MapLibreMap) => {
    if (!map.isStyleLoaded()) return;

    // 0. Ingest widened road corridors BEFORE buildings so buildings never spill onto asphalt/sidewalks
    let newRoadSegs = 0;
    let roadDirtyMinX = Infinity;
    let roadDirtyMaxX = -Infinity;
    let roadDirtyMinZ = Infinity;
    let roadDirtyMaxZ = -Infinity;

    try {
      const roadFeatures = map.querySourceFeatures('openmaptiles', {
        sourceLayer: 'transportation',
      });
      for (let i = 0; i < roadFeatures.length; i++) {
        const feat = roadFeatures[i];
        const geom = feat.geometry;
        if (!geom) continue;
        const props = (feat.properties ?? {}) as Record<string, unknown>;
        const roadClass = String(props.class ?? 'minor');
        // Ignore underground tunnels & aerialways that do not occupy surface streets
        if (props.brunnel === 'tunnel' || roadClass === 'ferry' || roadClass === 'aerialway') {
          continue;
        }
        const hw = getRoadClearanceHalfWidth(roadClass);
        const lines: number[][][] =
          geom.type === 'LineString'
            ? [geom.coordinates]
            : geom.type === 'MultiLineString'
              ? geom.coordinates
              : [];

        for (let l = 0; l < lines.length; l++) {
          const line = lines[l];
          if (!line || line.length < 2) continue;
          let prev = latLngToWorldXZ(line[0][1], line[0][0]);
          for (let k = 1; k < line.length; k++) {
            const cur = latLngToWorldXZ(line[k][1], line[k][0]);
            if (
              (prev[0] >= AYDIN_WORLD_BOUNDS.minX - 60 &&
                prev[0] <= AYDIN_WORLD_BOUNDS.maxX + 60 &&
                prev[1] >= AYDIN_WORLD_BOUNDS.minZ - 60 &&
                prev[1] <= AYDIN_WORLD_BOUNDS.maxZ + 60) ||
              (cur[0] >= AYDIN_WORLD_BOUNDS.minX - 60 &&
                cur[0] <= AYDIN_WORLD_BOUNDS.maxX + 60 &&
                cur[1] >= AYDIN_WORLD_BOUNDS.minZ - 60 &&
                cur[1] <= AYDIN_WORLD_BOUNDS.maxZ + 60)
            ) {
              if (registerRoadSegment(prev[0], prev[1], cur[0], cur[1], hw)) {
                newRoadSegs++;
                const pad = hw + FACADE_PROTRUSION_PAD_M;
                const sMinX = Math.min(prev[0], cur[0]) - pad;
                const sMaxX = Math.max(prev[0], cur[0]) + pad;
                const sMinZ = Math.min(prev[1], cur[1]) - pad;
                const sMaxZ = Math.max(prev[1], cur[1]) + pad;
                if (sMinX < roadDirtyMinX) roadDirtyMinX = sMinX;
                if (sMaxX > roadDirtyMaxX) roadDirtyMaxX = sMaxX;
                if (sMinZ < roadDirtyMinZ) roadDirtyMinZ = sMinZ;
                if (sMaxZ > roadDirtyMaxZ) roadDirtyMaxZ = sMaxZ;
              }
            }
            prev = cur;
          }
        }
      }
    } catch {
      // Road tile layer may still be streaming
    }

    if (newRoadSegs > 0 && Number.isFinite(roadDirtyMinX)) {
      purgeRoadEncroachingBuildings(roadDirtyMinX, roadDirtyMaxX, roadDirtyMinZ, roadDirtyMaxZ);
    }

    // 1. Ingest live OSM POIs (real Aydın cafes, bakeries, pharmacies, restaurants, shops)
    let newPoiCount = 0;
    try {
      const poiFeatures = map.querySourceFeatures('openmaptiles', {
        sourceLayer: 'poi',
      });
      for (let i = 0; i < poiFeatures.length; i++) {
        const feat = poiFeatures[i];
        const geom = feat.geometry;
        if (!geom || geom.type !== 'Point') continue;
        const props = (feat.properties ?? {}) as Record<string, unknown>;
        const rawName = String(props['name:tr'] ?? props.name ?? '').trim();
        if (rawName.length < 2 || rawName.length > 36) continue;

        const classified = classifyOsmPoi(
          String(props.class ?? ''),
          String(props.subclass ?? ''),
          String(props.shop ?? ''),
          String(props.amenity ?? ''),
          rawName
        );
        if (!classified) continue;

        const [lng, lat] = geom.coordinates as [number, number];
        const [wx, wz] = latLngToWorldXZ(lat, lng);
        if (
          wx < AYDIN_WORLD_BOUNDS.minX ||
          wx > AYDIN_WORLD_BOUNDS.maxX ||
          wz < AYDIN_WORLD_BOUNDS.minZ ||
          wz > AYDIN_WORLD_BOUNDS.maxZ
        ) {
          continue;
        }
        const id = `osm-${Math.round(wx / 4)}_${Math.round(wz / 4)}_${rawName.slice(0, 10)}`;
        if (!poiIds.has(id)) {
          registerPoi({
            id,
            name: rawName,
            category: classified.category,
            subtitle: classified.subtitle,
            x: wx,
            z: wz,
            fromLiveOsm: true,
          });
          newPoiCount++;
          // Mark neighboring building chunk dirty so it picks up the newly arrived real shop name!
          const cix = Math.floor(wx / CHUNK_SIZE_M);
          const ciz = Math.floor(wz / CHUNK_SIZE_M);
          const ch = chunks.get(`${cix},${ciz}`);
          if (ch && ch.built) ch.dirty = true;
        }
      }
    } catch {
      // Tile source may still be streaming
    }

    // 2. Ingest real OSM building polygons
    try {
      const bFeatures = map.querySourceFeatures('openmaptiles', {
        sourceLayer: 'building',
      });

      for (let i = 0; i < bFeatures.length; i++) {
        const feat = bFeatures[i];
        const geom = feat.geometry;
        if (!geom) continue;
        const props = (feat.properties ?? {}) as Record<string, unknown>;
        if (props.hide_3d === true || props.hide_3d === 'true') continue;

        const outerRings: number[][][] =
          geom.type === 'Polygon'
            ? [geom.coordinates[0]]
            : geom.type === 'MultiPolygon'
              ? geom.coordinates.map((poly: number[][][]) => poly[0])
              : [];

        const rawRenderH = Number(props.render_height ?? props.height ?? 0);
        const directRawName = String(props['name:tr'] ?? props.name ?? '').trim();
        const directClassified =
          directRawName.length >= 2 && directRawName.length <= 36
            ? classifyOsmPoi(
                String(props.class ?? ''),
                String(props.subclass ?? ''),
                String(props.shop ?? ''),
                String(props.amenity ?? ''),
                directRawName
              )
            : null;

        for (let r = 0; r < outerRings.length; r++) {
          const ringLngLat = outerRings[r];
          if (!ringLngLat || ringLngLat.length < 4 || ringLngLat.length > 42) continue;

          const rawWorld: Array<[number, number]> = [];
          for (let k = 0; k < ringLngLat.length; k++) {
            const [lng, lat] = ringLngLat[k];
            rawWorld.push(latLngToWorldXZ(lat, lng));
          }

          const rawRing = normalizeRingXZ(rawWorld);
          if (rawRing.length < 3 || rawRing.length > 28) continue;

          const rawArea = Math.abs(signedAreaXZ(rawRing));
          if (rawArea < 24 || rawArea > 4200) continue;

          // Gentle footprint scaling (~88%) & asphalt carriageway clearance check
          const fitted = fitFootprintClearOfRoads(rawRing, true);
          if (!fitted) continue;

          const { ring: origRing, cx: origCx, cz: origCz, radius, area } = fitted;

          if (
            origCx < AYDIN_WORLD_BOUNDS.minX ||
            origCx > AYDIN_WORLD_BOUNDS.maxX ||
            origCz < AYDIN_WORLD_BOUNDS.minZ ||
            origCz > AYDIN_WORLD_BOUNDS.maxZ
          ) {
            continue;
          }

          // Never overlap bespoke hero 3D landmarks (ABB, Atatürk Kent Meydanı, Player Home)
          if (doesRingOverlapCustomLandmarkExclusion(origRing, origCx, origCz, 4)) continue;

          const bKey = `${Math.round(origCx / 5)}_${Math.round(origCz / 5)}`;
          const buildingId = `osm_bldg_${Math.round(origCx * 2)}_${Math.round(origCz * 2)}`;

          const existing = buildingsByKey.get(bKey);
          if (existing) {
            // Preserve user-edited or fuller tile footprints without overwriting
            if (savedOverrides.has(existing.id) || area <= existing.area * 1.15) continue;
          }

          const seed = Math.abs(
            ((Math.round(origCx * 3) * 73856093) ^ (Math.round(origCz * 3) * 19349663)) | 0
          );
          const distBlv = distanceToMainBoulevard(origCx, origCz);
          const isMainBoulevard = distBlv <= 44;
          const districtStyle = classifyBuildingDistrict(origCx, origCz);

          // Organic Aydın Efeler story count variation tailored per neighborhood:
          // - Orta Mahalle: intimate 2–3 story historic cumbalı stone-and-timber houses
          // - Cuma Mahallesi: cozy 2–4 story warm traditional neighborhood & esnaf blocks
          // - Standard Efeler: varied 2–6 story apartments & main boulevard commercial blocks
          const heightRoll = hashInt(seed, Math.round(area), 509);
          let fallbackFloors: number;
          if (districtStyle === 'ortamahalle') {
            fallbackFloors = heightRoll < 0.62 ? 2 : 3;
          } else if (districtStyle === 'cuma') {
            if (heightRoll < 0.28) fallbackFloors = 2;
            else if (heightRoll < 0.76) fallbackFloors = 3;
            else fallbackFloors = 4;
          } else if (isMainBoulevard) {
            if (heightRoll < 0.16) fallbackFloors = 3;
            else if (heightRoll < 0.48) fallbackFloors = 4;
            else if (heightRoll < 0.8) fallbackFloors = 5;
            else fallbackFloors = 6;
          } else if (area < 78) {
            if (heightRoll < 0.45) fallbackFloors = 2;
            else if (heightRoll < 0.82) fallbackFloors = 3;
            else fallbackFloors = 4;
          } else {
            if (heightRoll < 0.22) fallbackFloors = 2;
            else if (heightRoll < 0.56) fallbackFloors = 3;
            else if (heightRoll < 0.86) fallbackFloors = 4;
            else fallbackFloors = 5;
          }
          const rawHeightValid = Number.isFinite(rawRenderH) && rawRenderH >= 6.0;
          let heightM: number;
          if (districtStyle === 'ortamahalle') {
            heightM =
              rawHeightValid && rawRenderH <= 14.5
                ? THREE.MathUtils.clamp(rawRenderH, 6.2, 10.6)
                : 3.35 + (fallbackFloors - 1) * 2.95;
          } else if (districtStyle === 'cuma') {
            heightM = rawHeightValid
              ? THREE.MathUtils.clamp(rawRenderH, 6.8, 14.5)
              : 3.6 + (fallbackFloors - 1) * 3.0;
          } else {
            heightM = rawHeightValid
              ? THREE.MathUtils.clamp(rawRenderH, 6.5, 25.0)
              : 3.75 + (fallbackFloors - 1) * 3.05;
          }

          // District-authentic roof silhouettes:
          // - Orta Mahalle: ~88% aged pitched terracotta hip roofs
          // - Cuma Mahallesi: ~72% warm terracotta hip roofs, ~28% terrace/penthouse
          // - Standard Efeler: ~48% flat terrace, ~20% penthouse terrace, ~32% terracotta hip
          const roofRoll = hashInt(seed, Math.round(origCx + origCz), 521);
          const roofStyle: RoofStyle =
            districtStyle === 'ortamahalle'
              ? roofRoll < 0.88
                ? 'terracotta_hip'
                : 'flat_terrace'
              : districtStyle === 'cuma'
                ? roofRoll < 0.72
                  ? 'terracotta_hip'
                  : roofRoll < 0.88
                    ? 'penthouse_terrace'
                    : 'flat_terrace'
                : roofRoll < 0.48
                  ? 'flat_terrace'
                  : roofRoll < 0.68
                    ? 'penthouse_terrace'
                    : 'terracotta_hip';

          // Check persisted Sandbox user edits (deleted / moved / rotated)
          const savedEdit = savedOverrides.get(buildingId);
          const dx = savedEdit && !savedEdit.deleted ? (savedEdit.dx ?? 0) : 0;
          const dz = savedEdit && !savedEdit.deleted ? (savedEdit.dz ?? 0) : 0;
          const rotY = savedEdit && !savedEdit.deleted ? (savedEdit.rotY ?? 0) : 0;
          const activeCx = origCx + dx;
          const activeCz = origCz + dz;
          const activeRing = computeTransformedRingXZ(origRing, origCx, origCz, dx, dz, rotY);

          const cix = Math.floor(activeCx / CHUNK_SIZE_M);
          const ciz = Math.floor(activeCz / CHUNK_SIZE_M);
          const chunkKey = `${cix},${ciz}`;

          const rec: BuildingFootprintRecord = {
            id: buildingId,
            key: bKey,
            chunkKey,
            cx: activeCx,
            cz: activeCz,
            origCx,
            origCz,
            dx,
            dz,
            rotY,
            radius,
            area,
            origRing: origRing.map(([x, z]) => [x, z]),
            ring: activeRing,
            heightM,
            floors: Math.max(2, Math.round(heightM / 3.1)),
            seed,
            isMainBoulevard,
            roofStyle,
            districtStyle,
            directName: directClassified ? directRawName : undefined,
            directCategory: directClassified?.category,
            directSubtitle: directClassified?.subtitle,
          };

          if (savedEdit?.deleted) {
            // Keep clean backup in memory so Reset All or Undo can restore it immediately
            if (!deletedRecordsBackup.has(buildingId)) {
              deletedRecordsBackup.set(buildingId, rec);
            }
            continue;
          }

          if (existing && existing.id !== buildingId) {
            buildingsById.delete(existing.id);
          }
          buildingsByKey.set(bKey, rec);
          buildingsById.set(buildingId, rec);

          let chunk = chunks.get(chunkKey);
          if (!chunk) {
            chunk = {
              key: chunkKey,
              ix: cix,
              iz: ciz,
              cx: (cix + 0.5) * CHUNK_SIZE_M,
              cz: (ciz + 0.5) * CHUNK_SIZE_M,
              records: [],
              group: null,
              built: false,
              dirty: true,
              visible: false,
              signMaterials: [],
            };
            chunks.set(chunkKey, chunk);
          }

          if (existing) {
            if (existing.chunkKey !== chunkKey) {
              const oldChunk = chunks.get(existing.chunkKey);
              if (oldChunk) {
                oldChunk.records = oldChunk.records.filter((item) => item.key !== bKey);
                oldChunk.dirty = true;
              }
            }
            const idx = chunk.records.findIndex((item) => item.key === bKey);
            if (idx >= 0) chunk.records[idx] = rec;
            else chunk.records.push(rec);
          } else {
            chunk.records.push(rec);
          }
          chunk.dirty = true;
        }
      }
    } catch {
      // Ignore transient tile decode windows
    }

    if (newPoiCount > 0) {
      // Chunks already marked dirty above
    }
  };

  // =========================================================================
  // Frame Update: Chunk/LOD Visibility, Budgeted Building & Dusk Lighting
  // =========================================================================
  let lodAccum = 0.25;
  let lastLightBucket = -1;

  const update = (params: DynamicBuildingsUpdateParams) => {
    const { dt, focusX, focusZ, lampLevel, goldenWarmth, nightMix } = params;

    // 1. Update shared window & shopfront evening/golden-hour glow
    const lightBucket =
      Math.round(lampLevel * 20) * 100 +
      Math.round(goldenWarmth * 10) * 10 +
      Math.round(nightMix * 10);
    if (lightBucket !== lastLightBucket) {
      lastLightBucket = lightBucket;
      shopGlassMat.emissiveIntensity = 0.16 + goldenWarmth * 0.34 + lampLevel * 0.72;
      aptWindowLitMat.emissiveIntensity = 0.06 + goldenWarmth * 0.24 + lampLevel * 0.85;

      // Also brighten active chunk illuminated shop signboards gently at Golden Hour & Evening
      const signBoost = 0.22 + goldenWarmth * 0.28 + lampLevel * 0.55;
      chunks.forEach((chunk) => {
        if (!chunk.visible || chunk.signMaterials.length === 0) return;
        for (let i = 0; i < chunk.signMaterials.length; i++) {
          chunk.signMaterials[i].emissiveIntensity = signBoost;
        }
      });
    }

    // 2. Chunk/LOD evaluation (throttled ~5.5Hz + max 1 chunk built per tick for zero stutter!)
    lodAccum += dt;
    if (lodAccum < 0.18) return;
    lodAccum = 0;

    let nearestPending: BuildingChunk | null = null;
    let nearestPendingDistSq = Infinity;

    const loadSq = LOAD_RADIUS_M * LOAD_RADIUS_M;
    const hideSq = HIDE_RADIUS_M * HIDE_RADIUS_M;
    const disposeSq = DISPOSE_RADIUS_M * DISPOSE_RADIUS_M;

    chunks.forEach((chunk) => {
      if (chunk.dirty && chunk.records.length === 0) {
        if (chunk.group) disposeChunkMeshes(chunk);
        chunk.dirty = false;
        return;
      }

      const dx = chunk.cx - focusX;
      const dz = chunk.cz - focusZ;
      const distSq = dx * dx + dz * dz;

      if (distSq <= loadSq) {
        if ((!chunk.built || chunk.dirty) && chunk.records.length > 0) {
          if (distSq < nearestPendingDistSq) {
            nearestPendingDistSq = distSq;
            nearestPending = chunk;
          }
        } else if (chunk.group && !chunk.visible) {
          chunk.group.visible = true;
          chunk.visible = true;
        }
      } else if (distSq >= disposeSq) {
        if (chunk.group) {
          disposeChunkMeshes(chunk);
        }
      } else if (distSq >= hideSq) {
        if (chunk.group && chunk.visible) {
          chunk.group.visible = false;
          chunk.visible = false;
        }
      }
    });

    // Build at most 1 chunk per LOD step so driving stays locked at smooth frame rates
    if (nearestPending) {
      const target = nearestPending as BuildingChunk;
      if (target.group) {
        disposeChunkMeshes(target);
      }
      const builtGroup = buildChunkMeshGroup(target);
      target.group = builtGroup;
      target.built = true;
      target.dirty = false;
      target.visible = true;
      rootGroup.add(builtGroup);
    }
  };

  // =========================================================================
  // Sandbox Mode: Dynamic OSM Building Raycasting, Highlight, Drag/Rotate/Delete
  // =========================================================================

  const hoverShellMat = new THREE.MeshBasicMaterial({
    color: 0xf4c553,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const hoverLineMat = new THREE.LineBasicMaterial({
    color: 0xf9d66b,
    transparent: true,
    opacity: 0.92,
  });
  const selectShellMat = new THREE.MeshBasicMaterial({
    color: 0xe67e36,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const selectLineMat = new THREE.LineBasicMaterial({
    color: 0xffe28a,
    transparent: true,
    opacity: 0.98,
  });

  const highlightRoot = new THREE.Group();
  highlightRoot.name = 'bldg-sandbox-highlights';
  highlightRoot.visible = false;
  rootGroup.add(highlightRoot);

  let hoverHighlightGroup: THREE.Group | null = null;

  type BuildingUndoEntry =
    | {
        kind: 'transform';
        id: string;
        prevDx: number;
        prevDz: number;
        prevRotY: number;
      }
    | {
        kind: 'delete';
        id: string;
        rec: BuildingFootprintRecord;
        prevOverride: DynamicBuildingOverride | null;
      };

  const undoStack: BuildingUndoEntry[] = [];
  const pushUndo = (entry: BuildingUndoEntry) => {
    undoStack.push(entry);
    if (undoStack.length > 40) undoStack.shift();
  };

  let dragStartState: { id: string; prevDx: number; prevDz: number; prevRotY: number } | null = null;

  const disposeGroupGeometries = (g: THREE.Group) => {
    g.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.LineLoop) {
        obj.geometry.dispose();
      }
    });
  };

  const clearHoverHighlight = () => {
    if (!hoverHighlightGroup) return;
    disposeGroupGeometries(hoverHighlightGroup);
    highlightRoot.remove(hoverHighlightGroup);
    hoverHighlightGroup = null;
  };

  const disposeActiveEditGroup = () => {
    if (!activeEditGroup) return;
    disposeGroupGeometries(activeEditGroup);
    for (let i = 0; i < activeEditSignMats.length; i++) {
      activeEditSignMats[i].dispose();
    }
    activeEditSignMats = [];
    rootGroup.remove(activeEditGroup);
    activeEditGroup = null;
  };

  const buildHighlightOverlay = (
    ring: Array<[number, number]>,
    cx: number,
    cz: number,
    topY: number,
    shellMat: THREE.MeshBasicMaterial,
    lineMat: THREE.LineBasicMaterial,
    includeOrientationTick: boolean
  ): THREE.Group => {
    const g = new THREE.Group();
    const n = ring.length;
    if (n < 3) return g;

    // Expand perimeter slightly outward from centroid (~0.14m) to prevent Z-fighting with walls
    const expRing: Array<[number, number]> = ring.map(([x, z]) => {
      const vx = x - cx;
      const vz = z - cz;
      const len = Math.hypot(vx, vz) || 1;
      return [x + (vx / len) * 0.14, z + (vz / len) * 0.14];
    });

    // Side wall shell quads
    const positions: number[] = [];
    const baseY = 0.08;
    for (let i = 0; i < n; i++) {
      const [x0, z0] = expRing[i];
      const [x1, z1] = expRing[(i + 1) % n];
      positions.push(
        x0, baseY, z0,
        x1, baseY, z1,
        x1, topY, z1,
        x0, baseY, z0,
        x1, topY, z1,
        x0, topY, z0
      );
    }
    const wallGeo = new THREE.BufferGeometry();
    wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const wallMesh = new THREE.Mesh(wallGeo, shellMat);
    wallMesh.renderOrder = 12;
    g.add(wallMesh);

    // Roof cap shell using ShapeGeometry
    const shape = new THREE.Shape();
    shape.moveTo(expRing[0][0], -expRing[0][1]);
    for (let i = 1; i < n; i++) {
      shape.lineTo(expRing[i][0], -expRing[i][1]);
    }
    shape.closePath();
    const capGeo = new THREE.ShapeGeometry(shape);
    capGeo.rotateX(-Math.PI / 2);
    capGeo.translate(0, topY + 0.04, 0);
    const capMesh = new THREE.Mesh(capGeo, shellMat);
    capMesh.renderOrder = 12;
    g.add(capMesh);

    // Crisp ground & roof perimeter outlines
    const groundPts = expRing.map(([x, z]) => new THREE.Vector3(x, 0.28, z));
    const groundLine = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(groundPts),
      lineMat
    );
    groundLine.renderOrder = 14;
    g.add(groundLine);

    const topPts = expRing.map(([x, z]) => new THREE.Vector3(x, topY + 0.1, z));
    const topLine = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(topPts),
      lineMat
    );
    topLine.renderOrder = 14;
    g.add(topLine);

    if (includeOrientationTick) {
      let maxR = 2.5;
      for (let i = 0; i < n; i++) {
        const d = Math.hypot(expRing[i][0] - cx, expRing[i][1] - cz);
        if (d > maxR) maxR = d;
      }
      const tickPts = [
        new THREE.Vector3(cx, 0.34, cz - maxR - 0.35),
        new THREE.Vector3(cx, 0.34, cz - maxR - 1.7),
        new THREE.Vector3(cx - 0.55, 0.34, cz - maxR - 1.1),
        new THREE.Vector3(cx, 0.34, cz - maxR - 1.7),
        new THREE.Vector3(cx + 0.55, 0.34, cz - maxR - 1.1),
      ];
      const tickLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(tickPts),
        lineMat
      );
      tickLine.renderOrder = 15;
      g.add(tickLine);
    }

    return g;
  };

  const rebuildChunkImmediate = (chunk: BuildingChunk | undefined) => {
    if (!chunk) return;
    if (chunk.records.length === 0) {
      if (chunk.group) disposeChunkMeshes(chunk);
      chunk.dirty = false;
      return;
    }
    if (!chunk.built && !chunk.visible) {
      chunk.dirty = true;
      return;
    }
    if (chunk.group) disposeChunkMeshes(chunk);
    const builtGroup = buildChunkMeshGroup(chunk);
    chunk.group = builtGroup;
    chunk.built = true;
    chunk.dirty = false;
    chunk.visible = true;
    rootGroup.add(builtGroup);
  };

  const getRecordLabel = (rec: BuildingFootprintRecord): string => {
    if (rec.directName) return rec.directName;
    const shortTag = rec.id.replace(/^osm_bldg_/, '#');
    return `Harita Binası ${shortTag} (${rec.floors} Kat)`;
  };

  const toSelection = (rec: BuildingFootprintRecord): DynamicBuildingSelection => ({
    id: rec.id,
    label: getRecordLabel(rec),
    cx: rec.cx,
    cz: rec.cz,
    origCx: rec.origCx,
    origCz: rec.origCz,
    rotY: rec.rotY,
    heightM: rec.heightM,
    floors: rec.floors,
    isMoved:
      Math.abs(rec.dx) > 0.01 || Math.abs(rec.dz) > 0.01 || Math.abs(rec.rotY) > 0.001,
  });

  const persistRecordTransform = (rec: BuildingFootprintRecord) => {
    const moved =
      Math.abs(rec.dx) > 0.01 || Math.abs(rec.dz) > 0.01 || Math.abs(rec.rotY) > 0.001;
    if (moved) {
      savedOverrides.set(rec.id, {
        dx: Math.round(rec.dx * 100) / 100,
        dz: Math.round(rec.dz * 100) / 100,
        rotY: Math.round(rec.rotY * 10000) / 10000,
        x: Math.round(rec.cx * 100) / 100,
        z: Math.round(rec.cz * 100) / 100,
      });
    } else {
      savedOverrides.delete(rec.id);
    }
    saveOverridesToStorage();
  };

  const ensureRecordInCorrectChunk = (rec: BuildingFootprintRecord) => {
    const newIx = Math.floor(rec.cx / CHUNK_SIZE_M);
    const newIz = Math.floor(rec.cz / CHUNK_SIZE_M);
    const newChunkKey = `${newIx},${newIz}`;
    if (newChunkKey === rec.chunkKey) return;

    const oldChunk = chunks.get(rec.chunkKey);
    if (oldChunk) {
      oldChunk.records = oldChunk.records.filter((r) => r.id !== rec.id);
      rebuildChunkImmediate(oldChunk);
    }

    let nextChunk = chunks.get(newChunkKey);
    if (!nextChunk) {
      nextChunk = {
        key: newChunkKey,
        ix: newIx,
        iz: newIz,
        cx: (newIx + 0.5) * CHUNK_SIZE_M,
        cz: (newIz + 0.5) * CHUNK_SIZE_M,
        records: [],
        group: null,
        built: false,
        dirty: true,
        visible: false,
        signMaterials: [],
      };
      chunks.set(newChunkKey, nextChunk);
    }
    rec.chunkKey = newChunkKey;
    if (!nextChunk.records.some((r) => r.id === rec.id)) {
      nextChunk.records.push(rec);
    }
    nextChunk.dirty = true;
  };

  const mountActiveEditGroup = (rec: BuildingFootprintRecord) => {
    disposeActiveEditGroup();

    const localRing: Array<[number, number]> = rec.origRing.map(([x, z]) => [
      x - rec.origCx,
      z - rec.origCz,
    ]);
    const localRec: BuildingFootprintRecord = {
      ...rec,
      cx: 0,
      cz: 0,
      ring: localRing,
    };

    const signMats: THREE.MeshStandardMaterial[] = [];
    const built = buildRecordsMeshGroup([localRec], `bldg-edit-${rec.id}`, null, signMats);
    activeEditSignMats = signMats;

    const roofExtra =
      rec.roofStyle === 'terracotta_hip'
        ? 1.9
        : rec.roofStyle === 'penthouse_terrace'
          ? 1.8
          : 0.55;
    const overlay = buildHighlightOverlay(
      localRing,
      0,
      0,
      rec.heightM + roofExtra,
      selectShellMat,
      selectLineMat,
      true
    );
    built.add(overlay);

    built.position.set(rec.cx, 0, rec.cz);
    built.rotation.y = rec.rotY;
    activeEditGroup = built;
    rootGroup.add(built);
  };

  const applyRecordTransform = (
    rec: BuildingFootprintRecord,
    dx: number,
    dz: number,
    rotY: number
  ) => {
    rec.dx = dx;
    rec.dz = dz;
    rec.rotY = rotY;
    rec.cx = rec.origCx + dx;
    rec.cz = rec.origCz + dz;
    rec.ring = computeTransformedRingXZ(rec.origRing, rec.origCx, rec.origCz, dx, dz, rotY);
    if (activeEditGroup && selectedBuildingId === rec.id) {
      activeEditGroup.position.set(rec.cx, 0, rec.cz);
      activeEditGroup.rotation.y = rec.rotY;
    }
  };

  const setHoveredBuilding = (buildingId: string | null) => {
    const nextId = sandboxActive && buildingId && buildingId !== selectedBuildingId ? buildingId : null;
    if (nextId === hoveredBuildingId) return;
    hoveredBuildingId = nextId;
    clearHoverHighlight();
    if (!nextId) return;
    const rec = buildingsById.get(nextId);
    if (!rec) return;
    const roofExtra =
      rec.roofStyle === 'terracotta_hip'
        ? 1.9
        : rec.roofStyle === 'penthouse_terrace'
          ? 1.8
          : 0.55;
    hoverHighlightGroup = buildHighlightOverlay(
      rec.ring,
      rec.cx,
      rec.cz,
      rec.heightM + roofExtra,
      hoverShellMat,
      hoverLineMat,
      false
    );
    highlightRoot.add(hoverHighlightGroup);
  };

  const selectBuilding = (buildingId: string | null): DynamicBuildingSelection | null => {
    const targetId = buildingId && buildingsById.has(buildingId) ? buildingId : null;
    if (targetId === selectedBuildingId) {
      const cur = selectedBuildingId ? buildingsById.get(selectedBuildingId) : null;
      return cur ? toSelection(cur) : null;
    }

    const prevId = selectedBuildingId;
    selectedBuildingId = null;
    disposeActiveEditGroup();

    if (prevId) {
      const prevRec = buildingsById.get(prevId);
      if (prevRec) {
        ensureRecordInCorrectChunk(prevRec);
        rebuildChunkImmediate(chunks.get(prevRec.chunkKey));
      }
    }

    if (!targetId) {
      return null;
    }

    const nextRec = buildingsById.get(targetId);
    if (!nextRec) return null;

    selectedBuildingId = targetId;
    if (hoveredBuildingId === targetId) {
      setHoveredBuilding(null);
    }
    rebuildChunkImmediate(chunks.get(nextRec.chunkKey));
    mountActiveEditGroup(nextRec);
    return toSelection(nextRec);
  };

  const setSandboxActive = (active: boolean) => {
    sandboxActive = active;
    highlightRoot.visible = active;
    if (!active) {
      dragStartState = null;
      setHoveredBuilding(null);
      selectBuilding(null);
    }
  };

  const getSelectedBuilding = (): DynamicBuildingSelection | null => {
    if (!selectedBuildingId) return null;
    const rec = buildingsById.get(selectedBuildingId);
    return rec ? toSelection(rec) : null;
  };

  const pickBuildingByRay = (ray: THREE.Ray): DynamicBuildingSelection | null => {
    const ox = ray.origin.x;
    const oy = ray.origin.y;
    const oz = ray.origin.z;
    const dx = ray.direction.x;
    const dy = ray.direction.y;
    const dz = ray.direction.z;

    let bestT = Infinity;
    let bestRec: BuildingFootprintRecord | null = null;
    const testedIds = new Set<string>();

    const testRecord = (rec: BuildingFootprintRecord) => {
      if (testedIds.has(rec.id)) return;
      testedIds.add(rec.id);

      const roofExtra =
        rec.roofStyle === 'terracotta_hip'
          ? 2.2
          : rec.roofStyle === 'penthouse_terrace'
            ? 2.0
            : 0.8;
      const topY = rec.heightM + roofExtra;
      const midY = topY * 0.5;
      const boundR = rec.radius + midY + 1.5;

      // Bounding sphere fast reject
      const toCx = rec.cx - ox;
      const toCy = midY - oy;
      const toCz = rec.cz - oz;
      const proj = toCx * dx + toCy * dy + toCz * dz;
      if (proj < -boundR || proj - boundR > bestT) return;
      const perpSq =
        toCx * toCx + toCy * toCy + toCz * toCz - (proj > 0 ? proj * proj : 0);
      if (perpSq > boundR * boundR) return;

      const ring = rec.ring;
      const n = ring.length;
      if (n < 3) return;

      // 1. Roof top plane intersection (y = topY)
      if (Math.abs(dy) > 1e-6) {
        const tRoof = (topY - oy) / dy;
        if (tRoof > 0 && tRoof < bestT) {
          const hx = ox + dx * tRoof;
          const hz = oz + dz * tRoof;
          if (isPointInRingXZ(hx, hz, ring)) {
            bestT = tRoof;
            bestRec = rec;
          }
        }
      }

      // 2. Vertical facade wall quad intersections (y in [0, topY])
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const ax = ring[j][0];
        const az = ring[j][1];
        const ex = ring[i][0] - ax;
        const ez = ring[i][1] - az;
        const denom = dx * ez - dz * ex;
        if (Math.abs(denom) < 1e-7) continue;

        const qx = ax - ox;
        const qz = az - oz;
        const t = (qx * ez - qz * ex) / denom;
        if (t <= 0 || t >= bestT) continue;
        const s = (qx * dz - qz * dx) / denom;
        if (s < 0 || s > 1) continue;

        const hy = oy + dy * t;
        if (hy >= -0.2 && hy <= topY) {
          bestT = t;
          bestRec = rec;
        }
      }
    };

    if (selectedBuildingId) {
      const selRec = buildingsById.get(selectedBuildingId);
      if (selRec) testRecord(selRec);
    }

    chunks.forEach((chunk) => {
      if (!chunk.built || !chunk.visible || !chunk.group || chunk.records.length === 0) return;
      for (let i = 0; i < chunk.records.length; i++) {
        testRecord(chunk.records[i]);
      }
    });

    return bestRec ? toSelection(bestRec) : null;
  };

  const beginDragBuilding = (buildingId: string): DynamicBuildingSelection | null => {
    const sel = selectBuilding(buildingId);
    if (!sel) return null;
    const rec = buildingsById.get(buildingId);
    if (rec) {
      dragStartState = {
        id: rec.id,
        prevDx: rec.dx,
        prevDz: rec.dz,
        prevRotY: rec.rotY,
      };
    }
    return sel;
  };

  const moveSelectedBuildingLive = (
    worldX: number,
    worldZ: number,
    gridSnap: boolean
  ): boolean => {
    if (!selectedBuildingId) return false;
    const rec = buildingsById.get(selectedBuildingId);
    if (!rec) return false;

    const clampedX = THREE.MathUtils.clamp(
      gridSnap ? Math.round(worldX / 2) * 2 : worldX,
      AYDIN_WORLD_BOUNDS.minX + 10,
      AYDIN_WORLD_BOUNDS.maxX - 10
    );
    const clampedZ = THREE.MathUtils.clamp(
      gridSnap ? Math.round(worldZ / 2) * 2 : worldZ,
      AYDIN_WORLD_BOUNDS.minZ + 10,
      AYDIN_WORLD_BOUNDS.maxZ - 10
    );

    applyRecordTransform(rec, clampedX - rec.origCx, clampedZ - rec.origCz, rec.rotY);

    const b = computeRingBounds(rec.ring);
    const nearbySegs = collectNearbyRoadSegments(b.minX, b.maxX, b.minZ, b.maxZ);
    return ringEncroachesRoad(rec.ring, nearbySegs, 0);
  };

  const endDragBuilding = () => {
    if (!selectedBuildingId) {
      dragStartState = null;
      return;
    }
    const rec = buildingsById.get(selectedBuildingId);
    if (rec) {
      if (
        dragStartState &&
        dragStartState.id === rec.id &&
        (Math.abs(rec.dx - dragStartState.prevDx) > 0.05 ||
          Math.abs(rec.dz - dragStartState.prevDz) > 0.05)
      ) {
        pushUndo({
          kind: 'transform',
          id: rec.id,
          prevDx: dragStartState.prevDx,
          prevDz: dragStartState.prevDz,
          prevRotY: dragStartState.prevRotY,
        });
      }
      ensureRecordInCorrectChunk(rec);
      persistRecordTransform(rec);
    }
    dragStartState = null;
  };

  const rotateSelectedBuilding = (deltaRad: number): boolean => {
    if (!selectedBuildingId) return false;
    const rec = buildingsById.get(selectedBuildingId);
    if (!rec) return false;
    pushUndo({
      kind: 'transform',
      id: rec.id,
      prevDx: rec.dx,
      prevDz: rec.dz,
      prevRotY: rec.rotY,
    });
    const nextRot = rec.rotY + deltaRad;
    applyRecordTransform(rec, rec.dx, rec.dz, nextRot);
    persistRecordTransform(rec);
    return true;
  };

  const nudgeSelectedBuilding = (dxStep: number, dzStep: number): boolean => {
    if (!selectedBuildingId) return false;
    const rec = buildingsById.get(selectedBuildingId);
    if (!rec) return false;
    pushUndo({
      kind: 'transform',
      id: rec.id,
      prevDx: rec.dx,
      prevDz: rec.dz,
      prevRotY: rec.rotY,
    });
    const nextX = THREE.MathUtils.clamp(
      rec.cx + dxStep,
      AYDIN_WORLD_BOUNDS.minX + 10,
      AYDIN_WORLD_BOUNDS.maxX - 10
    );
    const nextZ = THREE.MathUtils.clamp(
      rec.cz + dzStep,
      AYDIN_WORLD_BOUNDS.minZ + 10,
      AYDIN_WORLD_BOUNDS.maxZ - 10
    );
    applyRecordTransform(rec, nextX - rec.origCx, nextZ - rec.origCz, rec.rotY);
    ensureRecordInCorrectChunk(rec);
    persistRecordTransform(rec);
    return true;
  };

  const deleteSelectedBuilding = (): boolean => {
    if (!selectedBuildingId) return false;
    const rec = buildingsById.get(selectedBuildingId);
    if (!rec) return false;

    const prevOverride = savedOverrides.get(rec.id) ?? null;
    pushUndo({
      kind: 'delete',
      id: rec.id,
      rec: {
        ...rec,
        origRing: rec.origRing.map(([x, z]) => [x, z]),
        ring: rec.ring.map(([x, z]) => [x, z]),
      },
      prevOverride: prevOverride ? { ...prevOverride } : null,
    });

    deletedRecordsBackup.set(rec.id, {
      ...rec,
      dx: 0,
      dz: 0,
      rotY: 0,
      cx: rec.origCx,
      cz: rec.origCz,
      ring: rec.origRing.map(([x, z]) => [x, z]),
    });

    selectedBuildingId = null;
    dragStartState = null;
    disposeActiveEditGroup();
    if (hoveredBuildingId === rec.id) setHoveredBuilding(null);

    buildingsById.delete(rec.id);
    buildingsByKey.delete(rec.key);
    savedOverrides.set(rec.id, { deleted: true });
    saveOverridesToStorage();

    const chunk = chunks.get(rec.chunkKey);
    if (chunk) {
      chunk.records = chunk.records.filter((r) => r.id !== rec.id);
      rebuildChunkImmediate(chunk);
    }
    return true;
  };

  const resetSelectedBuilding = (): boolean => {
    if (!selectedBuildingId) return false;
    const rec = buildingsById.get(selectedBuildingId);
    if (!rec) return false;
    if (Math.abs(rec.dx) < 0.01 && Math.abs(rec.dz) < 0.01 && Math.abs(rec.rotY) < 0.001) {
      return false;
    }
    pushUndo({
      kind: 'transform',
      id: rec.id,
      prevDx: rec.dx,
      prevDz: rec.dz,
      prevRotY: rec.rotY,
    });
    applyRecordTransform(rec, 0, 0, 0);
    ensureRecordInCorrectChunk(rec);
    persistRecordTransform(rec);
    return true;
  };

  const restoreDeletedRecord = (
    rec: BuildingFootprintRecord,
    override: DynamicBuildingOverride | null
  ) => {
    const dx = override && !override.deleted ? (override.dx ?? 0) : 0;
    const dz = override && !override.deleted ? (override.dz ?? 0) : 0;
    const rotY = override && !override.deleted ? (override.rotY ?? 0) : 0;
    const restored: BuildingFootprintRecord = {
      ...rec,
      dx,
      dz,
      rotY,
      cx: rec.origCx + dx,
      cz: rec.origCz + dz,
      origRing: rec.origRing.map(([x, z]) => [x, z]),
      ring: computeTransformedRingXZ(rec.origRing, rec.origCx, rec.origCz, dx, dz, rotY),
    };
    const cix = Math.floor(restored.cx / CHUNK_SIZE_M);
    const ciz = Math.floor(restored.cz / CHUNK_SIZE_M);
    restored.chunkKey = `${cix},${ciz}`;

    buildingsById.set(restored.id, restored);
    buildingsByKey.set(restored.key, restored);
    deletedRecordsBackup.delete(restored.id);

    let chunk = chunks.get(restored.chunkKey);
    if (!chunk) {
      chunk = {
        key: restored.chunkKey,
        ix: cix,
        iz: ciz,
        cx: (cix + 0.5) * CHUNK_SIZE_M,
        cz: (ciz + 0.5) * CHUNK_SIZE_M,
        records: [],
        group: null,
        built: false,
        dirty: true,
        visible: false,
        signMaterials: [],
      };
      chunks.set(restored.chunkKey, chunk);
    }
    if (!chunk.records.some((r) => r.id === restored.id)) {
      chunk.records.push(restored);
    }
    rebuildChunkImmediate(chunk);
  };

  const undoLastBuildingEdit = (): boolean => {
    const entry = undoStack.pop();
    if (!entry) return false;

    if (entry.kind === 'transform') {
      const rec = buildingsById.get(entry.id);
      if (!rec) return false;
      applyRecordTransform(rec, entry.prevDx, entry.prevDz, entry.prevRotY);
      ensureRecordInCorrectChunk(rec);
      persistRecordTransform(rec);
      if (selectedBuildingId !== rec.id) {
        rebuildChunkImmediate(chunks.get(rec.chunkKey));
      }
      return true;
    }

    if (entry.kind === 'delete') {
      if (entry.prevOverride) {
        savedOverrides.set(entry.id, entry.prevOverride);
      } else {
        savedOverrides.delete(entry.id);
      }
      saveOverridesToStorage();
      restoreDeletedRecord(entry.rec, entry.prevOverride);
      return true;
    }

    return false;
  };

  const canUndoBuildingEdit = (): boolean => undoStack.length > 0;

  const resetAllBuildingEdits = () => {
    selectBuilding(null);
    setHoveredBuilding(null);
    undoStack.length = 0;
    dragStartState = null;

    // 1. Reset all moved/rotated active buildings back to original footprints
    buildingsById.forEach((rec) => {
      if (Math.abs(rec.dx) > 0.001 || Math.abs(rec.dz) > 0.001 || Math.abs(rec.rotY) > 0.001) {
        const oldChunkKey = rec.chunkKey;
        applyRecordTransform(rec, 0, 0, 0);
        ensureRecordInCorrectChunk(rec);
        const oldCh = chunks.get(oldChunkKey);
        if (oldCh) oldCh.dirty = true;
        const curCh = chunks.get(rec.chunkKey);
        if (curCh) curCh.dirty = true;
      }
    });

    // 2. Restore all deleted buildings kept in session backup
    const toRestore = Array.from(deletedRecordsBackup.values());
    for (let i = 0; i < toRestore.length; i++) {
      restoreDeletedRecord(toRestore[i], null);
    }
    deletedRecordsBackup.clear();

    savedOverrides.clear();
    saveOverridesToStorage();

    chunks.forEach((chunk) => {
      if (chunk.dirty && chunk.visible) {
        rebuildChunkImmediate(chunk);
      }
    });
  };

  const getEditStats = (): DynamicBuildingEditStats => {
    let movedCount = 0;
    let deletedCount = 0;
    savedOverrides.forEach((ov) => {
      if (ov.deleted) deletedCount++;
      else movedCount++;
    });
    return { movedCount, deletedCount };
  };

  const exportEditsData = () => {
    const deletedBuildingIds: string[] = [];
    const movedBuildings: Array<{
      buildingId: string;
      x: number;
      z: number;
      dx: number;
      dz: number;
      rotY: number;
      rotDeg: number;
    }> = [];

    savedOverrides.forEach((ov, buildingId) => {
      if (ov.deleted) {
        deletedBuildingIds.push(buildingId);
      } else {
        const rec = buildingsById.get(buildingId);
        const dx = Math.round((ov.dx ?? 0) * 100) / 100;
        const dz = Math.round((ov.dz ?? 0) * 100) / 100;
        const rotY = Math.round((ov.rotY ?? 0) * 10000) / 10000;
        const x = Math.round((rec ? rec.cx : (ov.x ?? 0)) * 100) / 100;
        const z = Math.round((rec ? rec.cz : (ov.z ?? 0)) * 100) / 100;
        const rotDeg = ((Math.round((rotY * 180) / Math.PI) % 360) + 360) % 360;
        movedBuildings.push({ buildingId, x, z, dx, dz, rotY, rotDeg });
      }
    });

    deletedBuildingIds.sort();
    movedBuildings.sort((a, b) => a.buildingId.localeCompare(b.buildingId));
    return { deletedBuildingIds, movedBuildings };
  };

  const dispose = () => {
    clearHoverHighlight();
    disposeActiveEditGroup();
    chunks.forEach((chunk) => disposeChunkMeshes(chunk));
    chunks.clear();
    buildingsByKey.clear();
    buildingsById.clear();
    deletedRecordsBackup.clear();
    poiCells.clear();
    poiIds.clear();
    roadGrid.clear();
    roadSegKeys.clear();

    signTexCache.forEach((tex) => tex.dispose());
    signTexCache.clear();

    stuccoTex.dispose();
    terracottaTex.dispose();
    flatTerraceTex.dispose();
    awningTex.dispose();

    wallMat.dispose();
    roofMat.dispose();
    flatRoofMat.dispose();
    solarPanelMat.dispose();
    awningMat.dispose();
    trimAndAcMat.dispose();
    darkMetalMat.dispose();
    shopGlassMat.dispose();
    aptWindowLitMat.dispose();
    aptWindowDarkMat.dispose();
    signHousingMat.dispose();
    hoverShellMat.dispose();
    hoverLineMat.dispose();
    selectShellMat.dispose();
    selectLineMat.dispose();

    scene.remove(rootGroup);
  };

  const pointToRingDistSqXZ = (px: number, pz: number, ring: Array<[number, number]>): number => {
    let minD2 = Infinity;
    const n = ring.length;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const ax = ring[j][0];
      const az = ring[j][1];
      const bx = ring[i][0];
      const bz = ring[i][1];
      const ex = bx - ax;
      const ez = bz - az;
      const lenSq = ex * ex + ez * ez;
      let t = 0;
      if (lenSq > 1e-6) {
        t = ((px - ax) * ex + (pz - az) * ez) / lenSq;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
      }
      const dx = px - (ax + ex * t);
      const dz = pz - (az + ez * t);
      const d2 = dx * dx + dz * dz;
      if (d2 < minD2) minD2 = d2;
    }
    return minD2;
  };

  const computeCameraClearanceFraction = (
    originX: number,
    originY: number,
    originZ: number,
    eyeX: number,
    eyeY: number,
    eyeZ: number,
    wallPadM = 2.6
  ): number => {
    const dx = eyeX - originX;
    const dy = eyeY - originY;
    const dz = eyeZ - originZ;
    const segLen = Math.hypot(dx, dy, dz);
    if (segLen < 0.05) return 1;

    const segLen2DSq = dx * dx + dz * dz;
    const padSq = wallPadM * wallPadM;
    const padT = wallPadM / segLen;

    const minX = (originX < eyeX ? originX : eyeX) - (46 + wallPadM);
    const maxX = (originX > eyeX ? originX : eyeX) + (46 + wallPadM);
    const minZ = (originZ < eyeZ ? originZ : eyeZ) - (46 + wallPadM);
    const maxZ = (originZ > eyeZ ? originZ : eyeZ) + (46 + wallPadM);

    const minIx = Math.floor(minX / CHUNK_SIZE_M);
    const maxIx = Math.floor(maxX / CHUNK_SIZE_M);
    const minIz = Math.floor(minZ / CHUNK_SIZE_M);
    const maxIz = Math.floor(maxZ / CHUNK_SIZE_M);

    let bestT = 1.0;

    for (let ix = minIx; ix <= maxIx; ix++) {
      for (let iz = minIz; iz <= maxIz; iz++) {
        const chunk = chunks.get(`${ix},${iz}`);
        if (!chunk || !chunk.visible) continue;
        const records = chunk.records;

        for (let r = 0; r < records.length; r++) {
          const rec = records[r];
          const roofExtra =
            rec.roofStyle === 'terracotta_hip'
              ? 2.6
              : rec.roofStyle === 'penthouse_terrace'
                ? 2.4
                : 0.9;
          const topY = rec.heightM + roofExtra + 0.85;

          // If both ends of the boom are safely above the roof, skip
          if (originY > topY && eyeY > topY) continue;

          // Closest point along 2D boom segment to building centroid
          let u = 0;
          if (segLen2DSq > 1e-6) {
            u = ((rec.cx - originX) * dx + (rec.cz - originZ) * dz) / segLen2DSq;
            if (u < 0) u = 0;
            else if (u > 1) u = 1;
          }
          const qx = originX + dx * u;
          const qz = originZ + dz * u;
          const rPad = rec.radius + wallPadM + 1.2;
          const dCx = qx - rec.cx;
          const dCz = qz - rec.cz;
          if (dCx * dCx + dCz * dCz > rPad * rPad) continue;

          const ring = rec.ring;
          const n = ring.length;
          if (n < 3) continue;

          // Never lock the camera inside a building if the player origin itself overlaps the footprint
          if (isPointInRingXZ(originX, originZ, ring)) continue;

          // 1) Exact 2D segment intersection against every facade wall edge
          for (let i = 0, j = n - 1; i < n; j = i++) {
            const ax = ring[j][0];
            const az = ring[j][1];
            const ex = ring[i][0] - ax;
            const ez = ring[i][1] - az;
            const denom = dx * ez - dz * ex;
            if (Math.abs(denom) < 1e-7) continue;

            const ox = ax - originX;
            const oz = az - originZ;
            const t = (ox * ez - oz * ex) / denom;
            if (t < 0.02 || t > bestT) continue;
            const s = (ox * dz - oz * dx) / denom;
            if (s < 0 || s > 1) continue;

            const hitY = originY + dy * t;
            if (hitY <= topY) {
              const safeT = t - padT;
              if (safeT < bestT) bestT = safeT > 0.05 ? safeT : 0.05;
            }
          }

          // 2) Wall-padding & grazing clearance samples along [0.12 .. bestT]
          const steps = 10;
          for (let k = 1; k <= steps; k++) {
            const t = (k / steps) * bestT;
            if (t < 0.1) continue;
            const sy = originY + dy * t;
            if (sy > topY) continue;
            const sx = originX + dx * t;
            const sz = originZ + dz * t;
            if (isPointInRingXZ(sx, sz, ring) || pointToRingDistSqXZ(sx, sz, ring) < padSq) {
              const safeT = t - padT * 0.85;
              if (safeT < bestT) bestT = safeT > 0.05 ? safeT : 0.05;
              break;
            }
          }
        }
      }
    }

    return bestT;
  };

  /**
   * Resolves horizontal actor/vehicle movement against all nearby OSM building footprint polygons.
   * Uses sub-stepping + iterative closest-edge push-out so actors never penetrate building walls
   * and smoothly slide along facades and corners.
   */
  const resolveActorCollision = (
    prevX: number,
    prevZ: number,
    nextX: number,
    nextZ: number,
    radius: number
  ): BuildingCollisionResult => {
    const safeRadius = Math.max(0.35, radius);
    const totalDx = nextX - prevX;
    const totalDz = nextZ - prevZ;
    const moveDist = Math.hypot(totalDx, totalDz);
    const maxStep = Math.max(0.45, safeRadius * 0.6);
    const subSteps = Math.max(1, Math.min(6, Math.ceil(moveDist / maxStep)));
    const stepDx = totalDx / subSteps;
    const stepDz = totalDz / subSteps;

    let curX = prevX;
    let curZ = prevZ;
    let collided = false;
    const radiusSq = safeRadius * safeRadius;

    for (let step = 0; step < subSteps; step++) {
      curX += stepDx;
      curZ += stepDz;

      const queryPad = safeRadius + 46;
      const minIx = Math.floor((curX - queryPad) / CHUNK_SIZE_M);
      const maxIx = Math.floor((curX + queryPad) / CHUNK_SIZE_M);
      const minIz = Math.floor((curZ - queryPad) / CHUNK_SIZE_M);
      const maxIz = Math.floor((curZ + queryPad) / CHUNK_SIZE_M);

      // 3 relaxation passes cleanly resolve corners & narrow alleyways without oscillation
      for (let iter = 0; iter < 3; iter++) {
        let iterHit = false;

        for (let ix = minIx; ix <= maxIx; ix++) {
          for (let iz = minIz; iz <= maxIz; iz++) {
            const chunk = chunks.get(`${ix},${iz}`);
            if (!chunk || !chunk.built || !chunk.visible || !chunk.group || chunk.records.length === 0) {
              continue;
            }
            const records = chunk.records;

            for (let r = 0; r < records.length; r++) {
              const rec = records[r];
              const maxR = rec.radius + safeRadius + 0.6;
              const dCx = curX - rec.cx;
              const dCz = curZ - rec.cz;
              if (dCx * dCx + dCz * dCz > maxR * maxR) continue;

              const ring = rec.ring;
              const n = ring.length;
              if (n < 3) continue;

              let bestDistSq = Infinity;
              let closestX = curX;
              let closestZ = curZ;
              let edgeOutNx = 0;
              let edgeOutNz = 1;

              for (let i = 0, j = n - 1; i < n; j = i++) {
                const ax = ring[j][0];
                const az = ring[j][1];
                const bx = ring[i][0];
                const bz = ring[i][1];
                const ex = bx - ax;
                const ez = bz - az;
                const lenSq = ex * ex + ez * ez;
                let t = 0;
                if (lenSq > 1e-6) {
                  t = ((curX - ax) * ex + (curZ - az) * ez) / lenSq;
                  if (t < 0) t = 0;
                  else if (t > 1) t = 1;
                }
                const qx = ax + ex * t;
                const qz = az + ez * t;
                const dx = curX - qx;
                const dz = curZ - qz;
                const d2 = dx * dx + dz * dz;
                if (d2 < bestDistSq) {
                  bestDistSq = d2;
                  closestX = qx;
                  closestZ = qz;
                  const eLen = Math.sqrt(lenSq) || 1;
                  // Normalized ring has negative signedAreaXZ -> outward normal is (-ez, +ex)
                  edgeOutNx = -ez / eLen;
                  edgeOutNz = ex / eLen;
                }
              }

              const inside = isPointInRingXZ(curX, curZ, ring);
              if (inside) {
                const toEdgeX = closestX - curX;
                const toEdgeZ = closestZ - curZ;
                const toEdgeLen = Math.hypot(toEdgeX, toEdgeZ);
                let outX = edgeOutNx;
                let outZ = edgeOutNz;
                if (toEdgeLen > 1e-4) {
                  outX = toEdgeX / toEdgeLen;
                  outZ = toEdgeZ / toEdgeLen;
                }
                curX = closestX + outX * (safeRadius + 0.03);
                curZ = closestZ + outZ * (safeRadius + 0.03);
                collided = true;
                iterHit = true;
              } else if (bestDistSq < radiusSq) {
                const dist = Math.sqrt(bestDistSq);
                let outX = edgeOutNx;
                let outZ = edgeOutNz;
                if (dist > 1e-4) {
                  outX = (curX - closestX) / dist;
                  outZ = (curZ - closestZ) / dist;
                }
                const overlap = safeRadius - dist + 0.01;
                curX += outX * overlap;
                curZ += outZ * overlap;
                collided = true;
                iterHit = true;
              }
            }
          }
        }

        if (!iterHit) break;
      }
    }

    return {
      x: THREE.MathUtils.clamp(curX, AYDIN_WORLD_BOUNDS.minX, AYDIN_WORLD_BOUNDS.maxX),
      z: THREE.MathUtils.clamp(curZ, AYDIN_WORLD_BOUNDS.minZ, AYDIN_WORLD_BOUNDS.maxZ),
      collided,
    };
  };

  const purgeExcludedBuildings = () => {
    for (const chunk of chunks.values()) {
      const before = chunk.records.length;
      chunk.records = chunk.records.filter((rec) => {
        if (!savedOverrides.has(rec.id) && doesRingOverlapCustomLandmarkExclusion(rec.ring, rec.cx, rec.cz, 4)) {
          buildingsByKey.delete(rec.key);
          buildingsById.delete(rec.id);
          return false;
        }
        return true;
      });
      if (chunk.records.length !== before) {
        if (chunk.records.length === 0 && chunk.group) {
          disposeChunkMeshes(chunk);
          chunk.dirty = false;
        } else {
          chunk.dirty = true;
        }
      }
    }
  };

  return {
    group: rootGroup,
    ingestFromMap,
    update,
    computeCameraClearanceFraction,
    resolveActorCollision,
    purgeExcludedBuildings,
    setSandboxActive,
    pickBuildingByRay,
    setHoveredBuilding,
    selectBuilding,
    getSelectedBuilding,
    beginDragBuilding,
    moveSelectedBuildingLive,
    endDragBuilding,
    rotateSelectedBuilding,
    nudgeSelectedBuilding,
    deleteSelectedBuilding,
    resetSelectedBuilding,
    resetAllBuildingEdits,
    undoLastBuildingEdit,
    canUndoBuildingEdit,
    getEditStats,
    exportEditsData,
    dispose,
  };
}

function bOrHashAwning(
  category: ShopCategory | undefined,
  seed: number,
  fallbackHex: number
): number {
  if (category === 'pharmacy') return 0xd44d42;
  if (category === 'bakery') return 0xc9823c;
  if (category === 'cafe') return 0x4c7356;
  if (category === 'restaurant') return 0xb54c3b;
  if (category === 'books') return 0x3b617a;
  return AWNING_PALETTE[Math.abs(seed) % AWNING_PALETTE.length] ?? fallbackHex;
}
