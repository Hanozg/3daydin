import type {
  ExpressionSpecification,
  FilterSpecification,
  Map as MapLibreMap,
  StyleSpecification,
} from 'maplibre-gl';
import {
  createKentMeydaniWaterMaskPolygon,
  createLandmarkExclusionMultiPolygon,
} from './aydinGeo';
import {
  buildPopularPlacesGeoJSON,
  POPULAR_PLACE_CATEGORY_META,
  PopularPlaceCategory,
} from '../../data/efeler/aydinPopularPlaces';

/**
 * Real Aydın Efeler Lo-Fi Aegean MapLibre GL JS style powered by free OpenFreeMap
 * vector tiles (OpenMapTiles schema):
 *  - Land (Kara): #f4ebd9 | Water (Su): #8ecae6 (generic "Meydan Gölet" masked out at Kent Meydanı)
 *  - Wide ~2.2x physically calibrated asphalt roads with distinct 2-way divided boulevard lanes
 *    (Adnan Menderes, Hükümet, Egemenlik, Atatürk, İstasyon Blv.), raised travertine curbstones,
 *    and wide stone sidewalks scaling crisply all the way to zoom 23
 *  - Procedural tactile grain overlays installed via `installGroundTextureLayers(map)`
 */
export const PASTEL_PALETTE = {
  land: '#f4ebd9',
  water: '#8ecae6',
  waterOutline: '#6caecc',
  // Sidewalks & Curbs
  curbOuter: '#b4ac9e',
  sidewalkMajor: '#dcd5c8',
  sidewalkMinor: '#e3dcd0',
  curbInnerLip: '#f4efe3',
  // Anthracite Asphalt Roads
  asphaltPrimary: '#353941',
  asphaltSecondary: '#3c414a',
  asphaltMinor: '#454a53',
  asphaltShoulder: '#e0dcd2',
  // Pedestrian Cobblestone (Sevgi Yolu, Historic Arasta)
  pedestrianCasing: '#baa990',
  pedestrianFill: '#ded0ba',
  pedestrianJoint: '#c3b298',
  // Lane Markings
  laneWhite: '#f6f4ed',
  laneMinorWhite: '#ece8de',
  laneBoulevardGold: '#f7d87c',
  // Greenery & Olive Orchards
  park: '#dce5ca',
  wood: '#cedbc0',
  orchard: '#d3dfc2',
  residentialTint: '#efe4cf',
  // 2D Footprint Base Shadow
  buildingShadow: '#d8cab4',
  railway: '#8e8173',
  railwayTie: '#f1ebe0',
  // Typography
  labelMain: '#5d4634',
  labelRoadText: '#f6f2e9',
  labelRoadHalo: '#2b2e35',
  labelHalo: '#f4ebd9',
  waterLabel: '#3b7a99',
} as const;

// At Aydın (37.8453°N): 512 * AYDIN_METER_SCALE * 2^16 ≈ 1.06 px/m, and 2^7 = 128x at z=23.
const PX_PER_METER_Z16 = 1.06;
const PX_PER_METER_Z23 = PX_PER_METER_Z16 * 128;

/**
 * Physical road widths in meters (~2.2x widened so vehicles comfortably follow clear two-way
 * lanes in over-the-shoulder view; shared with aydinUrbanPopulator.ts & streetSignSystem.ts).
 */
export const ROAD_PHYSICAL_WIDTHS_M = {
  primaryCurbOuter: 32.8,
  primarySidewalk: 31.6,
  primaryCurbInner: 25.2,
  primaryAsphalt: 24.0,
  primaryShoulderOffset: 11.1,
  primarySubLaneOffset: 5.7,
  primaryMedianOffset: 0.34,

  secondaryCurbOuter: 25.8,
  secondarySidewalk: 24.8,
  secondaryCurbInner: 19.4,
  secondaryAsphalt: 18.4,
  secondaryShoulderOffset: 8.4,

  minorCurbOuter: 18.4,
  minorSidewalk: 17.6,
  minorCurbInner: 13.4,
  minorAsphalt: 12.6,
  minorShoulderOffset: 5.7,

  pedestrianCasing: 10.8,
  pedestrianFill: 9.6,
} as const;

function meterWidth(
  meters: number,
  lowZoom: number,
  lowPx: number
): ExpressionSpecification {
  const z23Px = Number((meters * PX_PER_METER_Z23).toFixed(1));
  if (lowZoom >= 16) {
    const startZ = Math.min(lowZoom, 22);
    const physicalStartPx = Number(
      (meters * PX_PER_METER_Z16 * Math.pow(2, startZ - 16)).toFixed(2)
    );
    return [
      'interpolate',
      ['exponential', 2],
      ['zoom'],
      startZ,
      Math.max(lowPx, physicalStartPx),
      23,
      z23Px,
    ];
  }
  return [
    'interpolate',
    ['exponential', 2],
    ['zoom'],
    lowZoom,
    lowPx,
    16,
    Number((meters * PX_PER_METER_Z16).toFixed(2)),
    23,
    z23Px,
  ];
}

function meterOffset(meters: number): ExpressionSpecification {
  const sign = meters >= 0 ? 1 : -1;
  const absM = Math.abs(meters);
  return [
    'interpolate',
    ['exponential', 2],
    ['zoom'],
    16,
    Number((sign * absM * PX_PER_METER_Z16).toFixed(2)),
    23,
    Number((sign * absM * PX_PER_METER_Z23).toFixed(1)),
  ];
}

export function createLoFiPastelAydinStyle(): StyleSpecification {
  const landmarkExclusion = createLandmarkExclusionMultiPolygon();
  const kentMeydaniWaterMask = createKentMeydaniWaterMaskPolygon();

  // Exclude generic OSM building footprints that touch or overlap our custom 3D hero landmarks
  const buildingExclusionFilter: FilterSpecification = [
    'all',
    ['!', ['to-boolean', ['get', 'hide_3d']]],
    ['>', ['distance', landmarkExclusion], 0],
  ];

  // Exclude generic "Meydan Gölet" blue pond polygon & label right underneath Atatürk Kent Meydanı
  const waterExclusionFilter: FilterSpecification = [
    '>',
    ['distance', kentMeydaniWaterMask],
    0,
  ];
  const waterNameStrExpr: ExpressionSpecification = [
    'to-string',
    ['coalesce', ['get', 'name:tr'], ['get', 'name'], ''],
  ];
  const waterLabelFilter: FilterSpecification = [
    'all',
    ['>', ['distance', kentMeydaniWaterMask], 0],
    ['<', ['index-of', 'Meydan', waterNameStrExpr], 0],
  ];

  return {
    version: 8,
    name: 'Efeler Lo-Fi Aegean 3D Aydın',
    light: {
      anchor: 'map',
      color: '#fff4df',
      intensity: 0.44,
      position: [1.25, 205, 42],
    },
    sources: {
      openmaptiles: {
        type: 'vector',
        url: 'https://tiles.openfreemap.org/planet',
      },
    },
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    layers: [
      // 1. Base Land (Kara: #f4ebd9)
      {
        id: 'background',
        type: 'background',
        paint: {
          'background-color': PASTEL_PALETTE.land,
        },
      },

      // 2. Pastel Landuse, Parks, Woods & Olive Orchards
      {
        id: 'landuse-residential',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'landuse',
        filter: ['in', 'class', 'residential', 'suburb', 'neighbourhood'],
        paint: {
          'fill-color': PASTEL_PALETTE.residentialTint,
          'fill-opacity': 0.5,
        },
      },
      {
        id: 'landcover-wood',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'landcover',
        filter: ['in', 'class', 'wood', 'forest'],
        paint: {
          'fill-color': PASTEL_PALETTE.wood,
          'fill-opacity': 0.74,
        },
      },
      {
        id: 'landcover-grass',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'landcover',
        filter: ['in', 'class', 'grass', 'farmland', 'wetland'],
        paint: {
          'fill-color': PASTEL_PALETTE.orchard,
          'fill-opacity': 0.64,
        },
      },
      {
        id: 'landuse-orchard',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'landuse',
        filter: ['in', 'class', 'orchard', 'vineyard', 'meadow', 'forest', 'village_green'],
        paint: {
          'fill-color': PASTEL_PALETTE.orchard,
          'fill-opacity': 0.74,
        },
      },
      {
        id: 'park-fill',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'park',
        paint: {
          'fill-color': PASTEL_PALETTE.park,
          'fill-opacity': 0.84,
        },
      },
      {
        id: 'landuse-park',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'landuse',
        filter: [
          'in',
          'class',
          'park',
          'cemetery',
          'stadium',
          'pitch',
          'playground',
          'school',
          'hospital',
          'recreation_ground',
        ],
        paint: {
          'fill-color': PASTEL_PALETTE.park,
          'fill-opacity': 0.78,
        },
      },

      // 3. Water (Su: #8ecae6) — outer lakes & Tabakhane Deresi (generic "Meydan Gölet" masked out)
      {
        id: 'water-fill',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'water',
        filter: waterExclusionFilter,
        paint: {
          'fill-color': PASTEL_PALETTE.water,
        },
      },
      {
        id: 'water-outline',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'water',
        filter: waterExclusionFilter,
        paint: {
          'line-color': PASTEL_PALETTE.waterOutline,
          'line-width': ['interpolate', ['linear'], ['zoom'], 13, 1.2, 19, 2.2, 22, 3.2],
        },
      },
      {
        id: 'waterway-river',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'waterway',
        filter: ['in', 'class', 'river', 'canal'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': PASTEL_PALETTE.water,
          'line-width': meterWidth(9.5, 11, 2.5),
        },
      },
      {
        id: 'waterway-stream',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'waterway',
        filter: ['!in', 'class', 'river', 'canal'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': PASTEL_PALETTE.water,
          'line-width': meterWidth(5.5, 12, 1.8),
        },
      },

      // 4. Railway (1882 İzmir–Aydın Demiryolu)
      {
        id: 'railway-base',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: ['==', 'class', 'rail'],
        paint: {
          'line-color': PASTEL_PALETTE.railway,
          'line-width': meterWidth(4.2, 12, 1.8),
        },
      },
      {
        id: 'railway-dash',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: ['==', 'class', 'rail'],
        paint: {
          'line-color': PASTEL_PALETTE.railwayTie,
          'line-width': meterWidth(2.2, 12, 1.0),
          'line-dasharray': [2.2, 2.2],
        },
      },

      // 5A. Road Sidewalk Outer Curb Borders (dark stone shadow framing widened sidewalks)
      {
        id: 'road-minor-curb',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: ['in', 'class', 'minor', 'service', 'track', 'living_street'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'line-round-limit': 1.05,
        },
        paint: {
          'line-color': PASTEL_PALETTE.curbOuter,
          'line-width': meterWidth(ROAD_PHYSICAL_WIDTHS_M.minorCurbOuter, 13, 3.6),
          'line-blur': 0.4,
        },
      },
      {
        id: 'road-secondary-curb',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: ['in', 'class', 'tertiary', 'secondary'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'line-round-limit': 1.05,
        },
        paint: {
          'line-color': PASTEL_PALETTE.curbOuter,
          'line-width': meterWidth(ROAD_PHYSICAL_WIDTHS_M.secondaryCurbOuter, 12, 4.6),
          'line-blur': 0.4,
        },
      },
      {
        id: 'road-primary-curb',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: ['in', 'class', 'primary', 'trunk', 'motorway'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'line-round-limit': 1.05,
        },
        paint: {
          'line-color': PASTEL_PALETTE.curbOuter,
          'line-width': meterWidth(ROAD_PHYSICAL_WIDTHS_M.primaryCurbOuter, 11, 5.4),
          'line-blur': 0.4,
        },
      },

      // 5B. Wide Light Travertine Stone Sidewalks (Kaldırım Payı)
      {
        id: 'road-pedestrian-casing',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: ['in', 'class', 'path', 'pedestrian'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'line-round-limit': 1.05,
        },
        paint: {
          'line-color': PASTEL_PALETTE.pedestrianCasing,
          'line-width': meterWidth(ROAD_PHYSICAL_WIDTHS_M.pedestrianCasing, 14, 3.0),
          'line-blur': 0.4,
        },
      },
      {
        id: 'road-minor-sidewalk',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: ['in', 'class', 'minor', 'service', 'track', 'living_street'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'line-round-limit': 1.05,
        },
        paint: {
          'line-color': PASTEL_PALETTE.sidewalkMinor,
          'line-width': meterWidth(ROAD_PHYSICAL_WIDTHS_M.minorSidewalk, 13, 3.0),
          'line-blur': 0.4,
        },
      },
      {
        id: 'road-secondary-sidewalk',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: ['in', 'class', 'tertiary', 'secondary'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'line-round-limit': 1.05,
        },
        paint: {
          'line-color': PASTEL_PALETTE.sidewalkMajor,
          'line-width': meterWidth(ROAD_PHYSICAL_WIDTHS_M.secondarySidewalk, 12, 4.0),
          'line-blur': 0.4,
        },
      },
      {
        id: 'road-primary-sidewalk',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: ['in', 'class', 'primary', 'trunk', 'motorway'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'line-round-limit': 1.05,
        },
        paint: {
          'line-color': PASTEL_PALETTE.sidewalkMajor,
          'line-width': meterWidth(ROAD_PHYSICAL_WIDTHS_M.primarySidewalk, 11, 4.6),
          'line-blur': 0.4,
        },
      },

      // 5B-2. Crisp Raised Inner Curbstone Lips (Bright Travertine Edge between Sidewalk & Asphalt)
      {
        id: 'road-minor-curb-inner',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 15.5,
        filter: ['in', 'class', 'minor', 'service', 'track', 'living_street'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'line-round-limit': 1.05,
        },
        paint: {
          'line-color': PASTEL_PALETTE.curbInnerLip,
          'line-width': meterWidth(ROAD_PHYSICAL_WIDTHS_M.minorCurbInner, 14.5, 5.0),
          'line-blur': 0.4,
        },
      },
      {
        id: 'road-secondary-curb-inner',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 15.0,
        filter: ['in', 'class', 'tertiary', 'secondary'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'line-round-limit': 1.05,
        },
        paint: {
          'line-color': PASTEL_PALETTE.curbInnerLip,
          'line-width': meterWidth(ROAD_PHYSICAL_WIDTHS_M.secondaryCurbInner, 14, 6.4),
          'line-blur': 0.4,
        },
      },
      {
        id: 'road-primary-curb-inner',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 14.5,
        filter: ['in', 'class', 'primary', 'trunk', 'motorway'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'line-round-limit': 1.05,
        },
        paint: {
          'line-color': PASTEL_PALETTE.curbInnerLip,
          'line-width': meterWidth(ROAD_PHYSICAL_WIDTHS_M.primaryCurbInner, 13.5, 7.8),
          'line-blur': 0.4,
        },
      },

      // 5C. Widened (~2.2x) Pedestrian Travertine Walkways & Anthracite Asphalt Road Bodies
      {
        id: 'road-path-pedestrian',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: ['in', 'class', 'path', 'pedestrian'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': PASTEL_PALETTE.pedestrianFill,
          'line-width': meterWidth(ROAD_PHYSICAL_WIDTHS_M.pedestrianFill, 14, 2.2),
        },
      },
      {
        id: 'road-pedestrian-paver-joints',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 17.5,
        filter: ['in', 'class', 'path', 'pedestrian'],
        layout: {
          'line-cap': 'butt',
          'line-join': 'round',
        },
        paint: {
          'line-color': PASTEL_PALETTE.pedestrianJoint,
          'line-width': meterWidth(8.6, 17, 11.0),
          'line-dasharray': [0.22, 0.72],
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 17.5, 0.0, 19.5, 0.34, 22, 0.46],
        },
      },
      {
        id: 'road-minor-asphalt',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: ['in', 'class', 'minor', 'service', 'track', 'living_street'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'line-round-limit': 1.05,
        },
        paint: {
          'line-color': PASTEL_PALETTE.asphaltMinor,
          'line-width': meterWidth(ROAD_PHYSICAL_WIDTHS_M.minorAsphalt, 13, 1.8),
          'line-blur': 0.45,
        },
      },
      {
        id: 'road-secondary-asphalt',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: ['in', 'class', 'tertiary', 'secondary'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'line-round-limit': 1.05,
        },
        paint: {
          'line-color': PASTEL_PALETTE.asphaltSecondary,
          'line-width': meterWidth(ROAD_PHYSICAL_WIDTHS_M.secondaryAsphalt, 12, 2.8),
          'line-blur': 0.45,
        },
      },
      // Zero-offset concentric shoulder stripe on secondary roads (eliminates offset corner kinks & intersection spikes!)
      {
        id: 'road-secondary-shoulder-band',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 16.4,
        filter: ['in', 'class', 'tertiary', 'secondary'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'line-round-limit': 1.05,
        },
        paint: {
          'line-color': PASTEL_PALETTE.asphaltShoulder,
          'line-width': meterWidth(17.1, 16, 17.5),
          'line-blur': 0.4,
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 16.4, 0.0, 18.2, 0.56, 22, 0.72],
        },
      },
      {
        id: 'road-secondary-asphalt-core',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 16.4,
        filter: ['in', 'class', 'tertiary', 'secondary'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'line-round-limit': 1.05,
        },
        paint: {
          'line-color': PASTEL_PALETTE.asphaltSecondary,
          'line-width': meterWidth(16.6, 16, 17.0),
          'line-blur': 0.4,
        },
      },
      {
        id: 'road-primary-asphalt',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: ['in', 'class', 'primary', 'trunk', 'motorway'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'line-round-limit': 1.05,
        },
        paint: {
          'line-color': PASTEL_PALETTE.asphaltPrimary,
          'line-width': meterWidth(ROAD_PHYSICAL_WIDTHS_M.primaryAsphalt, 11, 3.6),
          'line-blur': 0.45,
        },
      },
      // Zero-offset concentric shoulder stripe on primary boulevards (perfect curves & clean junctions!)
      {
        id: 'road-primary-shoulder-band',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 15.8,
        filter: ['in', 'class', 'primary', 'trunk', 'motorway'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'line-round-limit': 1.05,
        },
        paint: {
          'line-color': PASTEL_PALETTE.asphaltShoulder,
          'line-width': meterWidth(22.5, 15.8, 22.0),
          'line-blur': 0.4,
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 15.8, 0.0, 17.8, 0.65, 22, 0.8],
        },
      },
      {
        id: 'road-primary-asphalt-core',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 15.8,
        filter: ['in', 'class', 'primary', 'trunk', 'motorway'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'line-round-limit': 1.05,
        },
        paint: {
          'line-color': PASTEL_PALETTE.asphaltPrimary,
          'line-width': meterWidth(21.95, 15.8, 21.4),
          'line-blur': 0.4,
        },
      },

      // 5D. Smooth Anti-Aliased Lane Dividers & Zero-Offset Twin Golden Boulevard Medians
      {
        id: 'road-minor-centerline',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 16.4,
        filter: ['in', 'class', 'minor', 'living_street'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'line-round-limit': 1.05,
          'line-miter-limit': 1.4,
        },
        paint: {
          'line-color': PASTEL_PALETTE.laneMinorWhite,
          'line-width': meterWidth(0.2, 16, 0.55),
          'line-dasharray': [5.2, 6.2],
          'line-blur': 0.4,
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 16.4, 0.0, 18.2, 0.62, 22, 0.76],
        },
      },
      {
        id: 'road-secondary-centerline',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 14.5,
        filter: ['in', 'class', 'tertiary', 'secondary'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'line-round-limit': 1.05,
          'line-miter-limit': 1.4,
        },
        paint: {
          'line-color': PASTEL_PALETTE.laneWhite,
          'line-width': meterWidth(0.28, 14.5, 0.85),
          'line-dasharray': [5.8, 5.6],
          'line-blur': 0.4,
          'line-opacity': 0.88,
        },
      },
      // Primary / Boulevard Directional Sub-Lane Dashes (2 lanes each way -> smooth 4-lane boulevard)
      {
        id: 'road-primary-sublane-left',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 16.4,
        filter: ['in', 'class', 'primary', 'trunk', 'motorway'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'line-round-limit': 1.05,
          'line-miter-limit': 1.4,
        },
        paint: {
          'line-color': PASTEL_PALETTE.laneWhite,
          'line-width': meterWidth(0.2, 16, 0.45),
          'line-offset': meterOffset(-5.4),
          'line-dasharray': [5.6, 6.4],
          'line-blur': 0.42,
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 16.4, 0.0, 18.2, 0.68, 22, 0.84],
        },
      },
      {
        id: 'road-primary-sublane-right',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 16.4,
        filter: ['in', 'class', 'primary', 'trunk', 'motorway'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'line-round-limit': 1.05,
          'line-miter-limit': 1.4,
        },
        paint: {
          'line-color': PASTEL_PALETTE.laneWhite,
          'line-width': meterWidth(0.2, 16, 0.45),
          'line-offset': meterOffset(5.4),
          'line-dasharray': [5.6, 6.4],
          'line-blur': 0.42,
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 16.4, 0.0, 18.2, 0.68, 22, 0.84],
        },
      },
      // Zero-offset concentric Twin Golden Divided Median on primary boulevards (aligned 100% with `transportation`, zero kinks!)
      {
        id: 'road-primary-median-gold-band',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 13.6,
        filter: ['in', 'class', 'primary', 'trunk', 'motorway'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'line-round-limit': 1.05,
        },
        paint: {
          'line-color': PASTEL_PALETTE.laneBoulevardGold,
          'line-width': meterWidth(0.92, 13.6, 1.35),
          'line-blur': 0.35,
          'line-opacity': 0.94,
        },
      },
      {
        id: 'road-primary-median-center-gap',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 15.4,
        filter: ['in', 'class', 'primary', 'trunk', 'motorway'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'line-round-limit': 1.05,
        },
        paint: {
          'line-color': PASTEL_PALETTE.asphaltPrimary,
          'line-width': meterWidth(0.36, 15.4, 0.5),
          'line-blur': 0.3,
        },
      },

      // 6. Subtle 2D Building Footprint Base (3D detailed Aegean buildings are dynamically built in Three.js)
      {
        id: 'building-footprint-base',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'building',
        minzoom: 12.8,
        filter: buildingExclusionFilter,
        paint: {
          'fill-color': PASTEL_PALETTE.buildingShadow,
          'fill-opacity': ['interpolate', ['linear'], ['zoom'], 12.8, 0.22, 15.0, 0.48],
        },
      },
      {
        // Ensures MapLibre retains & indexes OSM `poi` features (name, class, subclass) for 3D shop signboards
        id: 'poi-loader-hook',
        type: 'circle',
        source: 'openmaptiles',
        'source-layer': 'poi',
        minzoom: 13.0,
        paint: {
          'circle-radius': 1,
          'circle-opacity': 0,
        },
      },

      // 7. Crisp Street, Waterway & Neighbourhood Typography
      {
        id: 'road-label',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'transportation_name',
        minzoom: 14.4,
        layout: {
          'symbol-placement': 'line',
          'text-field': ['coalesce', ['get', 'name:tr'], ['get', 'name']],
          'text-font': ['Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 14.4, 10, 18, 12.5, 22, 14],
          'text-max-angle': 30,
        },
        paint: {
          'text-color': PASTEL_PALETTE.labelRoadText,
          'text-halo-color': PASTEL_PALETTE.labelRoadHalo,
          'text-halo-width': 1.7,
        },
      },
      {
        id: 'water-label',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'water_name',
        minzoom: 13,
        filter: waterLabelFilter,
        layout: {
          'text-field': ['coalesce', ['get', 'name:tr'], ['get', 'name']],
          'text-font': ['Noto Sans Italic'],
          'text-size': 11,
        },
        paint: {
          'text-color': PASTEL_PALETTE.waterLabel,
          'text-halo-color': PASTEL_PALETTE.land,
          'text-halo-width': 1.2,
        },
      },
      {
        id: 'place-neighbourhood',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'place',
        filter: ['in', 'class', 'neighbourhood', 'suburb', 'quarter'],
        minzoom: 13.5,
        layout: {
          'text-field': ['coalesce', ['get', 'name:tr'], ['get', 'name']],
          'text-font': ['Noto Sans Bold'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 13.5, 10.5, 17, 13.5],
          'text-transform': 'uppercase',
          'text-letter-spacing': 0.08,
        },
        paint: {
          'text-color': PASTEL_PALETTE.labelMain,
          'text-halo-color': PASTEL_PALETTE.labelHalo,
          'text-halo-width': 1.8,
          'text-opacity': 0.82,
        },
      },
    ],
  };
}

// Deterministic lightweight hash for procedural MapLibre pattern tiles
function tileNoise(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >> 13)) * 1274126177) | 0;
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}

function makeSandstoneGrainImage(size = 128): { width: number; height: number; data: Uint8Array } {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const fine = tileNoise(x, y, 17);
      const med = tileNoise(x >> 2, y >> 2, 53);
      const speck = fine > 0.9 ? 1 : fine < 0.08 ? -1 : 0;
      const isWarmDark = med < 0.42 || speck < 0;
      if (isWarmDark) {
        data[idx] = 178;
        data[idx + 1] = 158;
        data[idx + 2] = 128;
        data[idx + 3] = speck < 0 ? 52 : 24;
      } else {
        data[idx] = 255;
        data[idx + 1] = 250;
        data[idx + 2] = 238;
        data[idx + 3] = speck > 0 ? 48 : 16;
      }
    }
  }
  return { width: size, height: size, data };
}

function makeSidewalkPaverImage(size = 64): { width: number; height: number; data: Uint8Array } {
  const data = new Uint8Array(size * size * 4);
  const tile = 16;
  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / tile);
    const ly = y % tile;
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const offsetX = (x + (row % 2) * 8) % size;
      const lx = offsetX % tile;
      const onJoint = lx === 0 || ly === 0;
      const onBevel = lx === 1 || ly === 1;
      const grain = tileNoise(x, y, 91);

      if (onJoint) {
        data[idx] = 148;
        data[idx + 1] = 138;
        data[idx + 2] = 124;
        data[idx + 3] = 110;
      } else if (onBevel) {
        data[idx] = 252;
        data[idx + 1] = 247;
        data[idx + 2] = 238;
        data[idx + 3] = 58;
      } else {
        const shade = Math.round(212 + (grain - 0.5) * 26);
        data[idx] = shade;
        data[idx + 1] = shade - 6;
        data[idx + 2] = shade - 14;
        data[idx + 3] = 36;
      }
    }
  }
  return { width: size, height: size, data };
}

/**
 * Registers lightweight procedural tileable ground textures onto the MapLibre map.
 * Kept intentionally lean (high minzoom, zero redundant asphalt-grain overdraw) for smooth 60 FPS driving.
 */
export function installGroundTextureLayers(map: MapLibreMap): void {
  try {
    if (!map.hasImage('aegean-ground-grain')) {
      map.addImage('aegean-ground-grain', makeSandstoneGrainImage(128));
    }
    if (!map.hasImage('aegean-sidewalk-paver')) {
      map.addImage('aegean-sidewalk-paver', makeSidewalkPaverImage(64));
    }

    // 1. Subtle tactile sandstone grain across land, plazas & parks (sits under water & roads)
    if (!map.getLayer('ground-grain-overlay') && map.getLayer('water-fill')) {
      map.addLayer(
        {
          id: 'ground-grain-overlay',
          type: 'background',
          minzoom: 17.5,
          paint: {
            'background-pattern': 'aegean-ground-grain',
            'background-opacity': [
              'interpolate',
              ['linear'],
              ['zoom'],
              17.5,
              0.0,
              19.5,
              0.38,
              22.0,
              0.52,
            ],
          },
        },
        'water-fill'
      );
    }

    // 2. Travertine stone paver texture on main sidewalks only when walking up close (minzoom 18.8)
    const sidewalkClasses: Array<{
      id: string;
      filter: FilterSpecification;
      widthM: number;
      lowZoom: number;
      lowPx: number;
    }> = [
      {
        id: 'road-secondary-sidewalk-paver',
        filter: ['in', 'class', 'tertiary', 'secondary'],
        widthM: ROAD_PHYSICAL_WIDTHS_M.secondarySidewalk,
        lowZoom: 12,
        lowPx: 4.0,
      },
      {
        id: 'road-primary-sidewalk-paver',
        filter: ['in', 'class', 'primary', 'trunk', 'motorway'],
        widthM: ROAD_PHYSICAL_WIDTHS_M.primarySidewalk,
        lowZoom: 11,
        lowPx: 4.6,
      },
    ];
    if (map.getLayer('road-minor-curb-inner')) {
      for (const sw of sidewalkClasses) {
        if (!map.getLayer(sw.id)) {
          map.addLayer(
            {
              id: sw.id,
              type: 'line',
              source: 'openmaptiles',
              'source-layer': 'transportation',
              minzoom: 18.8,
              filter: sw.filter,
              layout: { 'line-cap': 'round', 'line-join': 'round', 'line-round-limit': 1.05 },
              paint: {
                'line-pattern': 'aegean-sidewalk-paver',
                'line-width': meterWidth(sw.widthM, sw.lowZoom, sw.lowPx),
                'line-opacity': [
                  'interpolate',
                  ['linear'],
                  ['zoom'],
                  18.8,
                  0.0,
                  20.4,
                  0.42,
                  22.0,
                  0.56,
                ],
              },
            },
            'road-minor-curb-inner'
          );
        }
      }
    }
  } catch {
    // Non-critical visual enhancement; base pastel vector layers remain intact
  }
}

function makePlacePinImageData(
  fillHex: string,
  strokeHex: string,
  glyph: string
): ImageData | null {
  const w = 44;
  const h = 54;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const cx = w / 2;
  const cy = 19;
  const r = 14.5;

  // Soft ground drop shadow
  ctx.fillStyle = 'rgba(42, 30, 20, 0.28)';
  ctx.beginPath();
  ctx.ellipse(cx, 50, 7.5, 3, 0, 0, Math.PI * 2);
  ctx.fill();

  // Teardrop pin silhouette
  ctx.beginPath();
  ctx.arc(cx, cy, r, Math.PI * 0.82, Math.PI * 0.18, false);
  ctx.quadraticCurveTo(cx + 9.5, 36, cx, 49);
  ctx.quadraticCurveTo(cx - 9.5, 36, cx - r * Math.cos(Math.PI * 0.18), cy + r * Math.sin(Math.PI * 0.18));
  ctx.closePath();

  ctx.fillStyle = fillHex;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = strokeHex;
  ctx.stroke();

  // Inner subtle highlight ring
  ctx.beginPath();
  ctx.arc(cx, cy, r - 3.6, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.fill();

  // Center crisp symbol glyph
  ctx.fillStyle = '#fffdf7';
  ctx.font = '700 15px "Noto Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(glyph, cx, cy + 0.5);

  return ctx.getImageData(0, 0, w, h);
}

/**
 * Installs real-world Aydın Efeler popular places markers & close-range readable Turkish labels
 * directly on GPU via MapLibre native symbol layers (zero per-frame JS overhead).
 * Call AFTER adding the Three.js 3D custom layer so place pins & names stay crisp above buildings.
 */
export function installPopularPlaceLayers(map: MapLibreMap): void {
  try {
    const categories = Object.keys(POPULAR_PLACE_CATEGORY_META) as PopularPlaceCategory[];
    for (const cat of categories) {
      const iconId = `place-pin-${cat}`;
      if (!map.hasImage(iconId)) {
        const meta = POPULAR_PLACE_CATEGORY_META[cat];
        const img = makePlacePinImageData(meta.color, meta.stroke, meta.glyph);
        if (img) {
          map.addImage(iconId, img, { pixelRatio: 2 });
        }
      }
    }

    if (!map.getSource('aydin-popular-places')) {
      map.addSource('aydin-popular-places', {
        type: 'geojson',
        data: buildPopularPlacesGeoJSON(),
      });
    }

    // 1. Curated Real Aydın Popular Places (pins visible from medium range, names appear crisply up close)
    if (!map.getLayer('aydin-popular-places-tier1')) {
      map.addLayer({
        id: 'aydin-popular-places-tier1',
        type: 'symbol',
        source: 'aydin-popular-places',
        minzoom: 13.2,
        filter: ['==', ['get', 'tier'], 1],
        layout: {
          'icon-image': ['get', 'icon'],
          'icon-anchor': 'bottom',
          'icon-pitch-alignment': 'viewport',
          'icon-rotation-alignment': 'viewport',
          'icon-size': ['interpolate', ['linear'], ['zoom'], 13.2, 0.72, 16.5, 0.96, 19.5, 1.12],
          'icon-allow-overlap': true,
          'text-field': [
            'step',
            ['zoom'],
            ['get', 'name'],
            17.2,
            ['format', ['get', 'name'], {}, '\n', {}, ['get', 'subtitle'], { 'font-scale': 0.78 }],
          ],
          'text-font': ['Noto Sans Bold'],
          'text-anchor': 'bottom',
          'text-offset': [0, -2.15],
          'text-pitch-alignment': 'viewport',
          'text-rotation-alignment': 'viewport',
          'text-size': ['interpolate', ['linear'], ['zoom'], 14.5, 10.5, 17.0, 13.0, 20.0, 14.5],
          'text-max-width': 13,
          'text-padding': 4,
          'text-optional': false,
        },
        paint: {
          'icon-opacity': ['interpolate', ['linear'], ['zoom'], 13.2, 0.78, 15.0, 0.96],
          'text-color': '#3f2818',
          'text-halo-color': 'rgba(255, 250, 240, 0.96)',
          'text-halo-width': 2.2,
          'text-halo-blur': 0.5,
          // Names smoothly fade in as you get closer to the venue
          'text-opacity': ['interpolate', ['linear'], ['zoom'], 14.4, 0.0, 15.6, 0.95],
        },
      });
    }

    if (!map.getLayer('aydin-popular-places-tier2')) {
      map.addLayer({
        id: 'aydin-popular-places-tier2',
        type: 'symbol',
        source: 'aydin-popular-places',
        minzoom: 14.4,
        filter: ['==', ['get', 'tier'], 2],
        layout: {
          'icon-image': ['get', 'icon'],
          'icon-anchor': 'bottom',
          'icon-pitch-alignment': 'viewport',
          'icon-rotation-alignment': 'viewport',
          'icon-size': ['interpolate', ['linear'], ['zoom'], 14.4, 0.68, 17.0, 0.92, 19.5, 1.06],
          'icon-allow-overlap': false,
          'icon-padding': 3,
          'text-field': [
            'step',
            ['zoom'],
            ['get', 'name'],
            17.6,
            ['format', ['get', 'name'], {}, '\n', {}, ['get', 'subtitle'], { 'font-scale': 0.78 }],
          ],
          'text-font': ['Noto Sans Bold'],
          'text-anchor': 'bottom',
          'text-offset': [0, -2.05],
          'text-pitch-alignment': 'viewport',
          'text-rotation-alignment': 'viewport',
          'text-size': ['interpolate', ['linear'], ['zoom'], 15.4, 10.5, 17.4, 12.5, 20.0, 13.8],
          'text-max-width': 12,
          'text-padding': 4,
          'text-optional': true,
        },
        paint: {
          'icon-opacity': ['interpolate', ['linear'], ['zoom'], 14.4, 0.0, 15.4, 0.92],
          'text-color': '#493020',
          'text-halo-color': 'rgba(255, 250, 240, 0.95)',
          'text-halo-width': 2.0,
          'text-halo-blur': 0.5,
          'text-opacity': ['interpolate', ['linear'], ['zoom'], 15.4, 0.0, 16.5, 0.94],
        },
      });
    }

    if (!map.getLayer('aydin-popular-places-tier3')) {
      map.addLayer({
        id: 'aydin-popular-places-tier3',
        type: 'symbol',
        source: 'aydin-popular-places',
        minzoom: 15.6,
        filter: ['==', ['get', 'tier'], 3],
        layout: {
          'icon-image': ['get', 'icon'],
          'icon-anchor': 'bottom',
          'icon-pitch-alignment': 'viewport',
          'icon-rotation-alignment': 'viewport',
          'icon-size': ['interpolate', ['linear'], ['zoom'], 15.6, 0.66, 17.6, 0.88, 19.8, 1.0],
          'icon-padding': 3,
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Bold'],
          'text-anchor': 'bottom',
          'text-offset': [0, -1.95],
          'text-pitch-alignment': 'viewport',
          'text-rotation-alignment': 'viewport',
          'text-size': ['interpolate', ['linear'], ['zoom'], 16.2, 10.5, 18.2, 12.2],
          'text-max-width': 11,
          'text-padding': 4,
          'text-optional': true,
        },
        paint: {
          'icon-opacity': ['interpolate', ['linear'], ['zoom'], 15.6, 0.0, 16.6, 0.9],
          'text-color': '#523724',
          'text-halo-color': 'rgba(255, 250, 240, 0.94)',
          'text-halo-width': 1.9,
          'text-halo-blur': 0.4,
          'text-opacity': ['interpolate', ['linear'], ['zoom'], 16.2, 0.0, 17.2, 0.92],
        },
      });
    }

    // 2. Close-range real OSM local business & venue names (cafes, restaurants, pharmacies, banks, mosques, schools, shops)
    if (!map.getLayer('aydin-osm-close-poi-labels')) {
      map.addLayer({
        id: 'aydin-osm-close-poi-labels',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'poi',
        minzoom: 17.4,
        filter: [
          'all',
          ['has', 'name'],
          [
            'in',
            'class',
            'cafe',
            'restaurant',
            'fast_food',
            'bakery',
            'pharmacy',
            'hospital',
            'clinic',
            'bank',
            'school',
            'college',
            'university',
            'library',
            'museum',
            'theatre',
            'cinema',
            'park',
            'place_of_worship',
            'town_hall',
            'post',
            'shop',
            'grocery',
            'clothing_store',
            'department_store',
            'hotel',
            'stadium',
          ],
        ],
        layout: {
          'text-field': ['coalesce', ['get', 'name:tr'], ['get', 'name']],
          'text-font': ['Noto Sans Regular'],
          'text-pitch-alignment': 'viewport',
          'text-rotation-alignment': 'viewport',
          'text-size': ['interpolate', ['linear'], ['zoom'], 17.4, 9.8, 19.5, 11.4],
          'text-max-width': 10,
          'text-padding': 6,
          'text-anchor': 'center',
          'symbol-sort-key': ['coalesce', ['get', 'rank'], 100],
        },
        paint: {
          'text-color': '#573c28',
          'text-halo-color': 'rgba(252, 246, 234, 0.92)',
          'text-halo-width': 1.7,
          'text-opacity': ['interpolate', ['linear'], ['zoom'], 17.4, 0.0, 18.2, 0.86],
        },
      });
    }
  } catch {
    // Non-critical visual enhancement; core map rendering stays unaffected
  }
}
