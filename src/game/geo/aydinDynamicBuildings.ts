import type { Map as MapLibreMap } from 'maplibre-gl';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  AYDIN_MAIN_BOULEVARDS,
  AYDIN_WORLD_BOUNDS,
  isPointInCustomLandmarkExclusion,
  LANDMARK_REAL_COORDS,
  latLngToWorldXZ,
} from './aydinGeo';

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

interface BuildingFootprintRecord {
  key: string;
  chunkKey: string;
  cx: number;
  cz: number;
  radius: number;
  area: number;
  /** Clockwise/CCW normalized 2D world XZ ring without closing duplicate */
  ring: Array<[number, number]>;
  heightM: number;
  floors: number;
  seed: number;
  isMainBoulevard: boolean;
  roofStyle: RoofStyle;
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

  /**
   * Constructs one merged 80m x 80m chunk containing detailed 3D Aegean apartment
   * buildings, ground-floor shopfronts, awnings, French balconies, AC units,
   * terracotta tiled roofs, and real 3D shop signboards.
   */
  const buildChunkMeshGroup = (chunk: BuildingChunk): THREE.Group => {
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
    chunkGroup.name = `bldg-chunk-${chunk.key}`;
    const usedPoiIds = new Set<string>();
    const usedFallbackNames = new Set<string>();
    const signMats: THREE.MeshStandardMaterial[] = [];

    const detailLimit = isSoftwareGl ? 10 : 28;
    const records = chunk.records;

    for (let rIdx = 0; rIdx < records.length; rIdx++) {
      const rec = records[rIdx];
      const ring = rec.ring;
      const n = ring.length;
      if (n < 3) continue;

      const stuccoHex = STUCCO_PALETTE[rec.seed % STUCCO_PALETTE.length];
      const plinthHex = GROUND_PLINTH_PALETTE[(rec.seed >> 2) % GROUND_PLINTH_PALETTE.length];
      const roofHex = TERRACOTTA_PALETTE[(rec.seed >> 3) % TERRACOTTA_PALETTE.length];
      const flatDeckHex = FLAT_ROOF_DECK_PALETTE[(rec.seed >> 5) % FLAT_ROOF_DECK_PALETTE.length];
      const awningHex = AWNING_PALETTE[(rec.seed >> 4) % AWNING_PALETTE.length];

      const groundH = rec.isMainBoulevard ? 3.85 : 3.65;
      const wallH = rec.heightM;
      const hasCommercialGround =
        (rec.isMainBoulevard && rec.area >= 30) || (wallH >= 7.0 && rec.area >= 42);
      const upperFloors = Math.max(1, Math.floor((wallH - groundH) / 3.0));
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
        } else if (rec.isMainBoulevard && hashInt(rec.seed, rIdx, 313) < 0.72) {
          // Ensure main boulevards (Adnan Menderes, Hükümet, Gazi, İstasyon, Sevgi Yolu) feel lively
          // with varied Turkish street-level esnaf signboards even where OSM lacks a POI node
          const startIdx = rec.seed % BOULEVARD_FALLBACK_SHOPS.length;
          for (let attempt = 0; attempt < BOULEVARD_FALLBACK_SHOPS.length; attempt++) {
            const candidate =
              BOULEVARD_FALLBACK_SHOPS[(startIdx + attempt) % BOULEVARD_FALLBACK_SHOPS.length];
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

        // Ground-floor commercial stone plinth wall (0 .. groundH)
        const splitY = hasCommercialGround ? groundH : 0;
        if (hasCommercialGround) {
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

        // Horizontal stone cornice belt separating ground floor shops & upper apartments
        if (hasCommercialGround && detailed) {
          trimAcGeos.push(
            createColoredBox(
              edgeLen + 0.16,
              0.22,
              0.26,
              0xebe2d2,
              composeTransform(midX + nx * 0.08, groundH, midZ + nz * 0.08, rotY)
            )
          );
        }

        // Roofline cornice trim
        if (detailed) {
          trimAcGeos.push(
            createColoredBox(
              edgeLen + 0.2,
              0.24,
              0.28,
              0xf0e7d8,
              composeTransform(midX + nx * 0.1, wallH - 0.12, midZ + nz * 0.1, rotY)
            )
          );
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

        // 4. Upper-Floor Aegean Apartment Windows, French Balconies & Exterior AC Units
        if (detailed && edgeLen >= 3.6) {
          const margin = 0.9;
          const spanW = edgeLen - margin * 2;
          const cols = Math.max(1, Math.min(5, Math.floor(spanW / 3.0)));
          const colStep = spanW / cols;

          for (let f = 0; f < upperFloors; f++) {
            const floorBaseY = (hasCommercialGround ? groundH : 0.4) + f * floorStepH;
            const winCenterY = floorBaseY + floorStepH * 0.52;

            for (let c = 0; c < cols; c++) {
              const along = margin + colStep * (c + 0.5);
              const wx = x0 + ux * along;
              const wz = z0 + uz * along;
              const hCell = hashInt(rec.seed + f * 31, i * 17 + c, 73);
              const isFrenchBalcony =
                colStep >= 2.5 && (isPrimaryFacade ? hCell < 0.68 : hCell < 0.45);
              const isLit = hashInt(rec.seed + f * 13, i * 29 + c, 101) < 0.44;
              const winTarget = isLit ? litWinGeos : darkWinGeos;

              if (isFrenchBalcony) {
                // Full-height Aegean French balcony glass door + cream casing
                const doorW = 1.28;
                const doorH = Math.min(2.15, floorStepH - 0.65);
                const doorMidY = floorBaseY + doorH * 0.5 + 0.22;

                // White window/door frame
                trimAcGeos.push(
                  createColoredBox(
                    doorW + 0.18,
                    doorH + 0.14,
                    0.12,
                    0xf6f2ea,
                    composeTransform(wx + nx * 0.04, doorMidY, wz + nz * 0.04, rotY)
                  )
                );
                // Glass pane
                winTarget.push(
                  createPlainBox(
                    doorW - 0.06,
                    doorH - 0.08,
                    0.08,
                    composeTransform(wx + nx * 0.085, doorMidY, wz + nz * 0.085, rotY)
                  )
                );
                // Projecting travertine French balcony slab ledge
                trimAcGeos.push(
                  createColoredBox(
                    doorW + 0.48,
                    0.16,
                    0.46,
                    0xe8dece,
                    composeTransform(wx + nx * 0.23, floorBaseY + 0.16, wz + nz * 0.23, rotY)
                  )
                );
                // Wrought-iron French balcony guardrail (top bar + 3 vertical balusters)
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
                // Classic Aegean apartment window with travertine sill
                const wW = 1.18;
                const wH = 1.38;
                trimAcGeos.push(
                  createColoredBox(
                    wW + 0.16,
                    wH + 0.14,
                    0.1,
                    0xf5f0e7,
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
                // Projecting stone window sill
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

              // Exterior AC Condenser Unit (Klima Ünitesi) mounted neatly beside select bays
              if (colStep >= 2.8 && hashInt(rec.seed + f * 53, i * 11 + c, 211) < 0.34) {
                const acSide = (c + f) % 2 === 0 ? 1 : -1;
                const acShift = Math.min(colStep * 0.4, 1.12) * acSide;
                const acX = wx + ux * acShift + nx * 0.22;
                const acZ = wz + uz * acShift + nz * 0.22;
                const acY = floorBaseY + 0.62;

                // Off-white metal AC condenser casing
                trimAcGeos.push(
                  createColoredBox(
                    0.74,
                    0.52,
                    0.32,
                    0xe7e5df,
                    composeTransform(acX, acY, acZ, rotY)
                  )
                );
                // Dark front circular-feel fan louver vent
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

      // 5. Varied Aegean Roof Architecture (Flat/Terrace + Penthouse Terrace + Terracotta Kiremit)
      if (rec.roofStyle === 'terracotta_hip') {
        const pitchScale = 0.78 + hashInt(rec.seed, rIdx, 401) * 0.45;
        const roofH = THREE.MathUtils.clamp((1.3 + Math.sqrt(rec.area) * 0.075) * pitchScale, 1.3, 2.7);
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
    addMergedBucket(awningGeos, awningMat, true, false);
    addMergedBucket(trimAcGeos, trimAndAcMat, true, true);
    addMergedBucket(metalGeos, darkMetalMat, false, false);
    addMergedBucket(shopGlassGeos, shopGlassMat, false, false);
    addMergedBucket(litWinGeos, aptWindowLitMat, false, false);
    addMergedBucket(darkWinGeos, aptWindowDarkMat, false, false);

    chunk.signMaterials = signMats;
    return chunkGroup;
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
  // Live OpenFreeMap Vector Tile Ingestion (`building` + `poi`)
  // =========================================================================

  const ingestFromMap = (map: MapLibreMap) => {
    if (!map.isStyleLoaded()) return;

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

          const ring = normalizeRingXZ(rawWorld);
          if (ring.length < 3 || ring.length > 28) continue;

          const area = Math.abs(signedAreaXZ(ring));
          if (area < 24 || area > 4200) continue;

          let cx = 0;
          let cz = 0;
          for (let k = 0; k < ring.length; k++) {
            cx += ring[k][0];
            cz += ring[k][1];
          }
          cx /= ring.length;
          cz /= ring.length;

          if (
            cx < AYDIN_WORLD_BOUNDS.minX ||
            cx > AYDIN_WORLD_BOUNDS.maxX ||
            cz < AYDIN_WORLD_BOUNDS.minZ ||
            cz > AYDIN_WORLD_BOUNDS.maxZ
          ) {
            continue;
          }

          // Never overlap bespoke hero 3D landmarks (Kent Meydanı, Bey Camii, Tren Garı, etc.)
          if (isPointInCustomLandmarkExclusion(cx, cz, 7)) continue;

          let radius = 0;
          let touchesLandmark = false;
          for (let k = 0; k < ring.length; k++) {
            const d = Math.hypot(ring[k][0] - cx, ring[k][1] - cz);
            if (d > radius) radius = d;
            if (isPointInCustomLandmarkExclusion(ring[k][0], ring[k][1], 2)) {
              touchesLandmark = true;
              break;
            }
          }
          if (touchesLandmark) continue;

          const bKey = `${Math.round(cx / 5)}_${Math.round(cz / 5)}`;
          const existing = buildingsByKey.get(bKey);
          if (existing) {
            // Keep whichever tile fragment has the fuller footprint
            if (area <= existing.area * 1.15) continue;
          }

          const seed = Math.abs(
            ((Math.round(cx * 3) * 73856093) ^ (Math.round(cz * 3) * 19349663)) | 0
          );
          const distBlv = distanceToMainBoulevard(cx, cz);
          const isMainBoulevard = distBlv <= 44;

          // Organic Aydın Efeler story count variation:
          // - Main boulevards: lively mix of 3, 4, 5, and 6-story commercial-base apartment blocks
          // - Side streets / inner quarters: varied 2, 3, 4, and occasional 5-story buildings
          const heightRoll = hashInt(seed, Math.round(area), 509);
          let fallbackFloors: number;
          if (isMainBoulevard) {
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
          const heightM =
            Number.isFinite(rawRenderH) && rawRenderH >= 6.0
              ? THREE.MathUtils.clamp(rawRenderH, 6.5, 25.0)
              : 3.75 + (fallbackFloors - 1) * 3.05;

          // Mix roof styles organically to break uniform terracotta repetition:
          // ~48% flat/terrace roofs, ~20% recessed penthouse terraces, ~32% pitched terracotta roofs
          const roofRoll = hashInt(seed, Math.round(cx + cz), 521);
          const roofStyle: RoofStyle =
            roofRoll < 0.48
              ? 'flat_terrace'
              : roofRoll < 0.68
                ? 'penthouse_terrace'
                : 'terracotta_hip';

          const cix = Math.floor(cx / CHUNK_SIZE_M);
          const ciz = Math.floor(cz / CHUNK_SIZE_M);
          const chunkKey = `${cix},${ciz}`;

          const rec: BuildingFootprintRecord = {
            key: bKey,
            chunkKey,
            cx,
            cz,
            radius,
            area,
            ring,
            heightM,
            floors: Math.max(2, Math.round(heightM / 3.1)),
            seed,
            isMainBoulevard,
            roofStyle,
            directName: directClassified ? directRawName : undefined,
            directCategory: directClassified?.category,
            directSubtitle: directClassified?.subtitle,
          };

          buildingsByKey.set(bKey, rec);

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

    // 2. Chunk/LOD evaluation (throttled ~8Hz + max 1 chunk built per tick for 0 stutter!)
    lodAccum += dt;
    if (lodAccum < 0.12) return;
    lodAccum = 0;

    let nearestPending: BuildingChunk | null = null;
    let nearestPendingDistSq = Infinity;

    const loadSq = LOAD_RADIUS_M * LOAD_RADIUS_M;
    const hideSq = HIDE_RADIUS_M * HIDE_RADIUS_M;
    const disposeSq = DISPOSE_RADIUS_M * DISPOSE_RADIUS_M;

    chunks.forEach((chunk) => {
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

  const dispose = () => {
    chunks.forEach((chunk) => disposeChunkMeshes(chunk));
    chunks.clear();
    buildingsByKey.clear();
    poiCells.clear();
    poiIds.clear();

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

    scene.remove(rootGroup);
  };

  const isPointInRingXZ = (px: number, pz: number, ring: Array<[number, number]>): boolean => {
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
            if (!chunk || chunk.records.length === 0) continue;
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

  return {
    group: rootGroup,
    ingestFromMap,
    update,
    computeCameraClearanceFraction,
    resolveActorCollision,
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
