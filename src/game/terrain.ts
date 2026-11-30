function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Tabakhane Deresi approximate real-world X coordinate (meters east of AYDIN_ORIGIN 37.8444, 27.8458).
 * Retained for helper compatibility; the actual river renders directly on MapLibre GL JS vector tiles.
 */
export function getTabakhaneCenterX(z: number): number {
  return 315 + Math.sin(z * 0.004) * 18;
}

export function getTabakhaneHalfWidth(): number {
  return 6.0;
}

/**
 * Ground plane elevation in Three.js world meters.
 * Because the base ground is MapLibre GL JS (flat Spherical Mercator plane at altitude = 0),
 * all 3D buildings, vehicles, avatars, NPCs, and rings ground cleanly at y = 0.
 */
export function getBaseTerrainHeight(_x: number, _z: number): number {
  return 0;
}

export function getTerrainHeightAt(_x: number, _z: number): number {
  return 0;
}

export function getBuildingPadHeight(
  _x: number,
  _z: number,
  _halfW: number,
  _halfD: number
): number {
  return 0;
}

export function getSurfaceHeightAt(_x: number, _z: number): number {
  return 0;
}

export function getTabakhaneWaterY(_z: number): number {
  return 0;
}

export function getSurfaceSlopeAngles(
  _x: number,
  _z: number,
  _heading: number
): { pitch: number; roll: number } {
  return { pitch: 0, roll: 0 };
}

export function getWalkableSurfaceHeightAt(_x: number, _z: number): number {
  return 0;
}

export function getWalkableSlopeAngles(
  _x: number,
  _z: number,
  _heading: number
): { pitch: number; roll: number } {
  return { pitch: 0, roll: 0 };
}

/**
 * Authentic Aydın Efeler altitude above sea level (meters) computed from real-world meter offsets
 * relative to Atatürk Kent Meydanı (37.8444, 27.8458):
 * - Büyük Menderes Ovası / Tren Garı (z ~ +450m): ~58 m
 * - Atatürk Kent Meydanı / Güzelhisar (z ~ 0m): ~64 m
 * - Tarihi Çarşı / Bey Camii / Cihanoğlu (z ~ -550m): ~82–90 m
 * - Tralleis Antik Kenti (x ~ -650m, z ~ -1660m): ~159 m
 * - ADÜ Aytepe Kampüsü (x ~ +980m, z ~ -1460m): ~176 m
 */
export function getRealElevationMeters(x: number, z: number): number {
  const plainBase = 58 + (1 - smoothstep(450, 0, z)) * 6;
  const bazaarClimb = smoothstep(0, -680, z) * 24;
  const tralleisRidge = smoothstep(-580, -1720, z) * 74;
  const aytepeBoost = smoothstep(320, 1050, x) * smoothstep(-520, -1480, z) * 28;
  return Math.max(54, Math.round(plainBase + bazaarClimb + tralleisRidge + aytepeBoost));
}
