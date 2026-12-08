import { MercatorCoordinate } from 'maplibre-gl';
import * as THREE from 'three';

/**
 * Real-world Aydın Efeler center (Atatürk Kent Meydanı).
 * Three.js world coordinates (x, y, z) represent real-world meters relative to this origin:
 *   +X = East (meters)
 *   +Y = Altitude Up (meters)
 *   +Z = South (meters), -Z = North (meters)
 */
export const AYDIN_ORIGIN = {
  lat: 37.8453,
  lng: 27.8454,
} as const;

export const AYDIN_ORIGIN_MERCATOR = MercatorCoordinate.fromLngLat(
  [AYDIN_ORIGIN.lng, AYDIN_ORIGIN.lat],
  0
);

export const AYDIN_METER_SCALE = AYDIN_ORIGIN_MERCATOR.meterInMercatorCoordinateUnits();

/**
 * Diorama scale multiplier applied to bespoke 3D landmarks and actors so they read
 * crisply and proportionally over real Aydın Efeler city blocks on MapLibre GL JS.
 */
export const LANDMARK_GEO_SCALE = 2.0;
export const ACTOR_GEO_SCALE = 1.35;
export const VEHICLE_GEO_SCALE = 1.18;

/**
 * Playable Aydın Efeler real-world bounding box (meters relative to AYDIN_ORIGIN).
 * Covers Magnesia western approach (-2250m) to Forum Aydın (+2150m) and
 * Kent Ormanı / Pınarbaşı & Tralleis northern hills (-2250m) to Tren Garı & Ilıcabaşı south (+950m).
 */
export const AYDIN_WORLD_BOUNDS = {
  minX: -2250,
  maxX: 2150,
  minZ: -2250,
  maxZ: 950,
} as const;

/**
 * Converts a real-world [lat, lng] pair into Three.js world [x, z] meters
 * anchored at AYDIN_ORIGIN using MapLibre's exact MercatorCoordinate projection.
 */
export function latLngToWorldXZ(lat: number, lng: number): [number, number] {
  const mc = MercatorCoordinate.fromLngLat([lng, lat], 0);
  const x = (mc.x - AYDIN_ORIGIN_MERCATOR.x) / AYDIN_METER_SCALE;
  const z = (mc.y - AYDIN_ORIGIN_MERCATOR.y) / AYDIN_METER_SCALE;
  return [x, z];
}

/**
 * Converts Three.js world (x, z) meters back to [lng, lat] for MapLibre GL JS.
 */
export function worldXZToLngLat(x: number, z: number): [number, number] {
  const mc = new MercatorCoordinate(
    AYDIN_ORIGIN_MERCATOR.x + x * AYDIN_METER_SCALE,
    AYDIN_ORIGIN_MERCATOR.y + z * AYDIN_METER_SCALE,
    0
  );
  const ll = mc.toLngLat();
  return [ll.lng, ll.lat];
}

/**
 * Converts Three.js world (x, z) meters to { lat, lng }.
 */
export function worldXZToLatLng(x: number, z: number): { lat: number; lng: number } {
  const [lng, lat] = worldXZToLngLat(x, z);
  return { lat, lng };
}

/**
 * Transforms Three.js local meter coordinates (+X East, +Y Up, +Z South)
 * into MapLibre's Spherical Mercator [0..1] space (+X East, +Y South, +Z Up).
 *
 * Algebra:
 *   Rx(+90°) * (x, y, z, 1) = (x, -z, y, 1)
 *   Scale(s, -s, s) * (x, -z, y, 1) = (s*x, +s*z, s*y, 1)
 *   Translate(ox, oy, oz) -> (ox + s*x, oy + s*z, oz + s*y, 1)
 *
 * Handedness flips from right-handed Three.js to left-handed Mercator,
 * which cancels MapLibre's projection flip so CCW triangle winding stays intact.
 */
export function createMapLibreModelMatrix(): THREE.Matrix4 {
  const rotX = new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(1, 0, 0), Math.PI / 2);
  return new THREE.Matrix4()
    .makeTranslation(
      AYDIN_ORIGIN_MERCATOR.x,
      AYDIN_ORIGIN_MERCATOR.y,
      AYDIN_ORIGIN_MERCATOR.z ?? 0
    )
    .scale(new THREE.Vector3(AYDIN_METER_SCALE, -AYDIN_METER_SCALE, AYDIN_METER_SCALE))
    .multiply(rotX);
}

export const MAPLIBRE_MODEL_MATRIX = createMapLibreModelMatrix();

/**
 * Real-world [lat, lng] coordinates for Aydın Efeler landmarks.
 */
export const LANDMARK_REAL_COORDS: Record<string, [number, number]> = {
  kentmeydani: [37.8453, 27.8454], // Atatürk Kent Meydanı & Bulvar Dükkanları (Adnan Menderes Blv.)
  saribelediye: [37.84505, 27.84605], // Aydın Büyükşehir Belediyesi (Adnan Menderes & Egemenlik Blv.)
  sevgiyolu: [37.8468, 27.8455], // Sevgi Yolu (Güzelhisar Yaya Caddesi)
  beycamii: [37.8476, 27.8441], // Bey Camii (Süleyman Bey Camii)
  ramazanpasa: [37.8489, 27.8449], // Ramazan Paşa Camii & Çarşısı
  cihanoglu: [37.8501, 27.8466], // Cihanoğlu Külliyesi & Kulesi
  nasuhpasa: [37.8505, 27.8483], // Nasuh Paşa Külliyesi (Zincirli Han)
  yagcilarici: [37.8493, 27.8427], // Yağcılar İçi Tarihi Çarşısı
  trengari: [37.8435, 27.8452], // Tarihi Aydın Tren Garı (1882)
  arkeolojimuzesi: [37.8422, 27.8385], // Aydın Arkeoloji Müzesi
  ortamahalle: [37.8492, 27.8534], // Orta Mahalle Tarihi Dokusu
  sogukkuyucesmesi: [37.84665, 27.85085], // Tarihi Soğukkuyu Çeşmesi (Cuma Mah. – Orta Mahalle Sınırı)
  tekstilpark: [37.8408, 27.8559], // Tekstil Park (Sümerbank Yerleşkesi)
  kipaavm: [37.8415, 27.8364], // Aydın Kipa AVM
  nevzatbicerpark: [37.8451, 27.8342], // Nevzat Biçer Parkı (Cumhuriyet Mah.)
  tralleis: [37.8594, 27.8384], // Tralleis Antik Kenti — Üç Gözler
  pinarbasi: [37.8615, 27.8485], // Kent Ormanı / Pınarbaşı Mesire Alanı
  universite: [37.8576, 27.8569], // ADÜ Aytepe Kampüsü
  forumaydin: [37.8415, 27.8615], // Forum Aydın Yaşam & AVM
  magnesia: [37.8468, 27.8235], // Magnesia Antik Yolu (İzmir Blv. Batı Kapısı)
};

export const PLAYER_HOME_REAL_LATLNG: [number, number] = [37.8461, 27.8438];

export interface LandmarkExclusionZone {
  id: string;
  lat: number;
  lng: number;
  x: number;
  z: number;
  radiusM: number;
  /** Optional world-space AABB for wide rectangular hero plazas (e.g. Atatürk Kent Meydanı) */
  box?: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  };
}

const KENT_MEYDANI_PLAZA_CENTER = worldXZToLatLng(13, -2.5);

// Active custom-built footprints excluded from generic OSM apartment blocks & props.
const RAW_EXCLUSION_RADII: Array<{
  id: string;
  latLng: [number, number];
  radiusM: number;
  box?: { minX: number; maxX: number; minZ: number; maxZ: number };
}> = [
  { id: 'player_home', latLng: PLAYER_HOME_REAL_LATLNG, radiusM: 25 },
  {
    id: 'kentmeydani',
    latLng: [KENT_MEYDANI_PLAZA_CENTER.lat, KENT_MEYDANI_PLAZA_CENTER.lng],
    radiusM: 43,
    // Covers the full 52m x 46m open plaza ([-13..39, -25.5..20.5]) + generous perimeter clearance
    box: { minX: -20, maxX: 47, minZ: -33, maxZ: 28 },
  },
  { id: 'saribelediye', latLng: LANDMARK_REAL_COORDS.saribelediye, radiusM: 39 },
  { id: 'sogukkuyucesmesi', latLng: LANDMARK_REAL_COORDS.sogukkuyucesmesi, radiusM: 15 },
];

export const CUSTOM_LANDMARK_EXCLUSIONS: LandmarkExclusionZone[] = RAW_EXCLUSION_RADII.map(
  ({ id, latLng, radiusM, box }) => {
    const [x, z] = latLngToWorldXZ(latLng[0], latLng[1]);
    return { id, lat: latLng[0], lng: latLng[1], x, z, radiusM, box };
  }
);

/**
 * Dynamically updates (or registers) a hero landmark exclusion zone when live OSM building
 * polygon snapping refines the exact footprint center & radius at runtime.
 */
export function upsertCustomLandmarkExclusion(
  id: string,
  x: number,
  z: number,
  radiusM: number,
  box?: { minX: number; maxX: number; minZ: number; maxZ: number }
): boolean {
  const { lat, lng } = worldXZToLatLng(x, z);
  const existing = CUSTOM_LANDMARK_EXCLUSIONS.find((zone) => zone.id === id);
  if (existing) {
    const dx = x - existing.x;
    const dz = z - existing.z;
    const moved =
      Math.hypot(dx, dz) > 0.75 ||
      Math.abs(existing.radiusM - radiusM) > 0.75 ||
      box !== undefined;
    existing.x = x;
    existing.z = z;
    existing.lat = lat;
    existing.lng = lng;
    existing.radiusM = radiusM;
    if (box) {
      existing.box = box;
    } else if (existing.box && (Math.abs(dx) > 1e-4 || Math.abs(dz) > 1e-4)) {
      existing.box = {
        minX: existing.box.minX + dx,
        maxX: existing.box.maxX + dx,
        minZ: existing.box.minZ + dz,
        maxZ: existing.box.maxZ + dz,
      };
    }
    return moved;
  }
  CUSTOM_LANDMARK_EXCLUSIONS.push({ id, lat, lng, x, z, radiusM, box });
  return true;
}

/**
 * Checks whether a Three.js world point (x, z) falls inside any custom 3D landmark
 * exclusion footprint so procedural trees, lamps, or generic OSM buildings never clip into hero models.
 */
export function isPointInCustomLandmarkExclusion(
  x: number,
  z: number,
  extraPadM = 0
): boolean {
  for (let i = 0; i < CUSTOM_LANDMARK_EXCLUSIONS.length; i++) {
    const zone = CUSTOM_LANDMARK_EXCLUSIONS[i];
    const r = zone.radiusM + extraPadM;
    const dx = x - zone.x;
    const dz = z - zone.z;
    if (dx * dx + dz * dz <= r * r) {
      return true;
    }
    if (zone.box) {
      if (
        x >= zone.box.minX - extraPadM &&
        x <= zone.box.maxX + extraPadM &&
        z >= zone.box.minZ - extraPadM &&
        z <= zone.box.maxZ + extraPadM
      ) {
        return true;
      }
    }
  }
  return false;
}

function pointToSegmentDistSqXZ(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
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
  return dx * dx + dz * dz;
}

/**
 * Checks whether any part of a building polygon ring (centroid, vertices, edge midpoints,
 * or wall segments) enters or approaches a custom hero landmark exclusion zone.
 */
export function doesRingOverlapCustomLandmarkExclusion(
  ring: Array<[number, number]>,
  cx: number,
  cz: number,
  extraPadM = 4
): boolean {
  if (isPointInCustomLandmarkExclusion(cx, cz, extraPadM + 4)) return true;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % n];
    if (isPointInCustomLandmarkExclusion(ax, az, extraPadM)) return true;
    if (isPointInCustomLandmarkExclusion((ax + bx) * 0.5, (az + bz) * 0.5, extraPadM)) {
      return true;
    }
    for (let zIdx = 0; zIdx < CUSTOM_LANDMARK_EXCLUSIONS.length; zIdx++) {
      const zone = CUSTOM_LANDMARK_EXCLUSIONS[zIdx];
      const r = zone.radiusM + extraPadM;
      if (pointToSegmentDistSqXZ(zone.x, zone.z, ax, az, bx, bz) <= r * r) {
        return true;
      }
      if (zone.box) {
        // Sample quarter points along long walls against the rectangular plaza exclusion box
        const q1x = ax + (bx - ax) * 0.25;
        const q1z = az + (bz - az) * 0.25;
        const q3x = ax + (bx - ax) * 0.75;
        const q3z = az + (bz - az) * 0.75;
        const minX = zone.box.minX - extraPadM;
        const maxX = zone.box.maxX + extraPadM;
        const minZ = zone.box.minZ - extraPadM;
        const maxZ = zone.box.maxZ + extraPadM;
        if (
          (q1x >= minX && q1x <= maxX && q1z >= minZ && q1z <= maxZ) ||
          (q3x >= minX && q3x <= maxX && q3z >= minZ && q3z <= maxZ)
        ) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Builds a GeoJSON MultiPolygon covering every custom 3D landmark footprint (ABB,
 * Atatürk Kent Meydanı, Player Home) for MapLibre GL JS
 * `['>', ['distance', geojson], 0]` filtering on 2D/3D OSM buildings.
 */
export function createLandmarkExclusionMultiPolygon(): {
  type: 'MultiPolygon';
  coordinates: number[][][][];
} {
  const SIDES = 12;
  const polygons: number[][][][] = CUSTOM_LANDMARK_EXCLUSIONS.map((zone) => {
    if (zone.box) {
      const { minX, maxX, minZ, maxZ } = zone.box;
      const corners: Array<[number, number]> = [
        [minX, minZ],
        [maxX, minZ],
        [maxX, maxZ],
        [minX, maxZ],
      ];
      const ring: number[][] = corners.map(([wx, wz]) => {
        const [lng, lat] = worldXZToLngLat(wx, wz);
        return [Number(lng.toFixed(6)), Number(lat.toFixed(6))];
      });
      ring.push(ring[0]);
      return [ring];
    }
    const ring: number[][] = [];
    for (let i = 0; i < SIDES; i++) {
      const ang = (i * Math.PI * 2) / SIDES;
      const wx = zone.x + Math.cos(ang) * zone.radiusM;
      const wz = zone.z + Math.sin(ang) * zone.radiusM;
      const [lng, lat] = worldXZToLngLat(wx, wz);
      ring.push([Number(lng.toFixed(6)), Number(lat.toFixed(6))]);
    }
    ring.push(ring[0]);
    return [ring];
  });
  return {
    type: 'MultiPolygon',
    coordinates: polygons,
  };
}

const KENT_MEYDANI_WATER_MASK_RADIUS_M = 112;

/**
 * Checks whether a world point (x, z) lies inside the Atatürk Kent Meydanı water suppression mask
 * (used to hide the generic OpenFreeMap "Meydan Gölet" blue water polygon underneath our 3D square).
 */
export function isPointInKentMeydaniWaterMask(x: number, z: number): boolean {
  const [kx, kz] = latLngToWorldXZ(
    LANDMARK_REAL_COORDS.kentmeydani[0],
    LANDMARK_REAL_COORDS.kentmeydani[1]
  );
  const dx = x - kx;
  const dz = z - kz;
  return dx * dx + dz * dz <= KENT_MEYDANI_WATER_MASK_RADIUS_M * KENT_MEYDANI_WATER_MASK_RADIUS_M;
}

/**
 * Builds a GeoJSON Polygon covering Atatürk Kent Meydanı so MapLibre filters out the generic
 * "Meydan Gölet" blue pond layer while keeping Tabakhane Deresi and outer park ponds untouched.
 */
export function createKentMeydaniWaterMaskPolygon(): {
  type: 'Polygon';
  coordinates: number[][][];
} {
  const [kx, kz] = latLngToWorldXZ(
    LANDMARK_REAL_COORDS.kentmeydani[0],
    LANDMARK_REAL_COORDS.kentmeydani[1]
  );
  const SIDES = 14;
  const ring: number[][] = [];
  for (let i = 0; i < SIDES; i++) {
    const ang = (i * Math.PI * 2) / SIDES;
    const wx = kx + Math.cos(ang) * KENT_MEYDANI_WATER_MASK_RADIUS_M;
    const wz = kz + Math.sin(ang) * KENT_MEYDANI_WATER_MASK_RADIUS_M;
    const [lng, lat] = worldXZToLngLat(wx, wz);
    ring.push([Number(lng.toFixed(6)), Number(lat.toFixed(6))]);
  }
  ring.push(ring[0]);
  return {
    type: 'Polygon',
    coordinates: [ring],
  };
}

export interface MainBoulevardCorridor {
  id: string;
  name: string;
  isFlagship: boolean;
  /** Offset from centerline to sidewalk edge in meters */
  sidewalkOffsetM: number;
  /** Real-world [lat, lng] polyline vertices */
  latLngs: [number, number][];
}

/**
 * Real-world WGS84 alignments for Aydın Efeler's primary boulevards.
 * Used both for crisp dashed yellow/white boulevard markings and sidewalk street lamps/trees.
 */
export const AYDIN_MAIN_BOULEVARDS: MainBoulevardCorridor[] = [
  {
    id: 'adnan-menderes-blv',
    name: 'Adnan Menderes Bulvarı',
    isFlagship: true,
    sidewalkOffsetM: 14.2,
    latLngs: [
      [37.8407, 27.8453],
      [37.8424, 27.8453],
      [37.8444, 27.8451],
      [37.8464, 27.8452],
      [37.8484, 27.8451],
      [37.8508, 27.8449],
      [37.8534, 27.8446],
    ],
  },
  {
    id: 'hukumet-blv',
    name: 'Hükümet Bulvarı',
    isFlagship: true,
    sidewalkOffsetM: 14.2,
    latLngs: [
      [37.8412, 27.8471],
      [37.8431, 27.8470],
      [37.8449, 27.8467],
      [37.8469, 27.8467],
      [37.8488, 27.8468],
      [37.8508, 27.8471],
    ],
  },
  {
    id: 'egemenlik-blv',
    name: 'Egemenlik Bulvarı',
    isFlagship: true,
    sidewalkOffsetM: 14.2,
    latLngs: [
      [37.8446, 27.8358],
      [37.8448, 27.8404],
      [37.8450, 27.8452],
      [37.8449, 27.8486],
    ],
  },
  {
    id: 'istasyon-cd',
    name: 'İstasyon Caddesi',
    isFlagship: true,
    sidewalkOffsetM: 14.2,
    latLngs: [
      [37.8417, 27.8342],
      [37.8415, 27.8384],
      [37.8412, 27.8425],
      [37.8411, 27.8456],
      [37.8411, 27.8495],
      [37.8412, 27.8542],
      [37.8415, 27.8595],
      [37.8421, 27.8650],
    ],
  },
  {
    id: 'gazi-blv',
    name: 'Gazi Bulvarı',
    isFlagship: false,
    sidewalkOffsetM: 11.2,
    latLngs: [
      [37.8476, 27.8260],
      [37.8482, 27.8325],
      [37.8485, 27.8390],
      [37.8485, 27.8451],
      [37.8484, 27.8506],
      [37.8478, 27.8572],
    ],
  },
  {
    id: 'ataturk-blv',
    name: 'Atatürk Bulvarı',
    isFlagship: true,
    sidewalkOffsetM: 14.2,
    latLngs: [
      [37.8414, 27.8398],
      [37.8438, 27.8398],
      [37.8462, 27.8397],
      [37.8485, 27.8395],
      [37.8515, 27.8391],
    ],
  },
  {
    id: 'dogu-cevre-blv',
    name: 'Doğu Çevre Bulvarı',
    isFlagship: false,
    sidewalkOffsetM: 11.2,
    latLngs: [
      [37.8404, 27.8598],
      [37.8430, 27.8602],
      [37.8462, 27.8601],
      [37.8498, 27.8595],
    ],
  },
];

/**
 * Formats world (x, z) coordinates as readable Turkish GPS coordinates (e.g. "37.8444°K, 27.8458°D").
 */
export function formatAydinCoords(lat: number, lng: number): string {
  return `${lat.toFixed(4)}°K, ${lng.toFixed(4)}°D`;
}
