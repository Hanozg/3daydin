import type { FeatureCollection, Point } from 'geojson';

export type PopularPlaceCategory =
  | 'civic'
  | 'shopping'
  | 'historic'
  | 'park'
  | 'transit'
  | 'education'
  | 'health'
  | 'bazaar';

export interface AydinPopularPlace {
  id: string;
  name: string;
  subtitle: string;
  category: PopularPlaceCategory;
  /** Real-world WGS84 [lat, lng] verified against Aydın Efeler Google Maps / OSM data */
  lat: number;
  lng: number;
  /**
   * Visibility priority tier:
   *  1 = Iconic Aydın hubs (pins visible from medium-wide view, names appear as you move closer)
   *  2 = Well-known venues, parks, mosques, hospitals & public buildings (close-medium view)
   *  3 = Local favorites, cultural halls, markets & street spots (close-up view)
   */
  tier: 1 | 2 | 3;
}

export const POPULAR_PLACE_CATEGORY_META: Record<
  PopularPlaceCategory,
  { label: string; color: string; stroke: string; glyph: string }
> = {
  civic: { label: 'Kamu & Meydan', color: '#c85a35', stroke: '#fff8ec', glyph: '★' },
  shopping: { label: 'AVM & Alışveriş', color: '#d4872a', stroke: '#fff8ec', glyph: '◆' },
  historic: { label: 'Tarihi & Kültür', color: '#7b528c', stroke: '#fff8ec', glyph: '❖' },
  park: { label: 'Park & Doğa', color: '#4c8553', stroke: '#fff8ec', glyph: '♣' },
  transit: { label: 'Ulaşım', color: '#2e6f9e', stroke: '#fff8ec', glyph: '▲' },
  education: { label: 'Üniversite & Spor', color: '#446f85', stroke: '#fff8ec', glyph: '●' },
  health: { label: 'Sağlık', color: '#c43a42', stroke: '#fff8ec', glyph: '+' },
  bazaar: { label: 'Çarşı & Sosyal', color: '#b8683a', stroke: '#fff8ec', glyph: '◈' },
};

/**
 * Curated real-world popular landmarks, parks, shopping centers, historic mosques,
 * cultural venues, and civic hubs across Aydın Efeler.
 */
export const AYDIN_POPULAR_PLACES: AydinPopularPlace[] = [
  // === TIER 1: Iconic Aydın Efeler Hubs ===
  {
    id: 'ataturk-kent-meydani',
    name: 'Atatürk Kent Meydanı',
    subtitle: 'Merkez Meydan & Kafeler',
    category: 'civic',
    lat: 37.8453,
    lng: 27.8454,
    tier: 1,
  },
  {
    id: 'aydin-buyuksehir-belediyesi',
    name: 'Aydın Büyükşehir Belediyesi',
    subtitle: 'Belediye Hizmet Binası',
    category: 'civic',
    lat: 37.84505,
    lng: 27.84605,
    tier: 1,
  },
  {
    id: 'forum-aydin-avm',
    name: 'Forum Aydın AVM',
    subtitle: 'Alışveriş & Yaşam Merkezi',
    category: 'shopping',
    lat: 37.84542,
    lng: 27.86094,
    tier: 1,
  },
  {
    id: 'aydin-tekstil-park',
    name: 'Aydın Tekstil Park',
    subtitle: 'Tarihi Sümerbank Parkı',
    category: 'park',
    lat: 37.84655,
    lng: 27.85751,
    tier: 1,
  },
  {
    id: 'aydin-tren-gari',
    name: 'Aydın Tren Garı (TCDD)',
    subtitle: 'Tarihi Gar · 1882',
    category: 'transit',
    lat: 37.8435,
    lng: 27.8452,
    tier: 1,
  },
  {
    id: 'sevgi-yolu',
    name: 'Sevgi Yolu',
    subtitle: 'Yaya Caddesi & Mağazalar',
    category: 'bazaar',
    lat: 37.84841,
    lng: 27.84421,
    tier: 1,
  },
  {
    id: 'aydin-arkeoloji-muzesi',
    name: 'Aydın Arkeoloji Müzesi',
    subtitle: 'Müze Bulvarı',
    category: 'historic',
    lat: 37.8467,
    lng: 27.8625,
    tier: 1,
  },
  {
    id: 'tralleis-antik-kenti',
    name: 'Tralleis Antik Kenti (Üç Gözler)',
    subtitle: 'Antik Gymnasion',
    category: 'historic',
    lat: 37.85972,
    lng: 27.83333,
    tier: 1,
  },
  {
    id: 'adu-merkez-kampusu',
    name: 'ADÜ Merkez Kampüsü',
    subtitle: 'Adnan Menderes Üniversitesi',
    category: 'education',
    lat: 37.8547,
    lng: 27.8547,
    tier: 1,
  },
  {
    id: 'pinarbasi-mesire',
    name: 'Pınarbaşı Mesire Alanı',
    subtitle: 'Kent Ormanı & Seyir',
    category: 'park',
    lat: 37.85205,
    lng: 27.84689,
    tier: 1,
  },
  {
    id: 'aydin-valiligi',
    name: 'Aydın Valiliği',
    subtitle: 'Hükümet Konağı',
    category: 'civic',
    lat: 37.845,
    lng: 27.8396,
    tier: 1,
  },
  {
    id: 'sogukkuyu-cesmesi',
    name: 'Tarihi Soğukkuyu Çeşmesi',
    subtitle: 'Cuma & Orta Mah. · Taş Çeşme & Kuyu',
    category: 'historic',
    lat: 37.84665,
    lng: 27.85085,
    tier: 1,
  },
  {
    id: 'orta-mahalle-evleri',
    name: 'Orta Mahalle Tarihi Evleri',
    subtitle: 'Cumbalı Taş & Ahşap Sokaklar',
    category: 'historic',
    lat: 37.8476,
    lng: 27.8538,
    tier: 1,
  },

  // === TIER 2: Popular Venues, Parks, Historic Sites & Public Hubs ===
  {
    id: 'bey-camii',
    name: 'Bey Camii (Süleyman Bey)',
    subtitle: 'Tarihi Osmanlı Camii · 1683',
    category: 'historic',
    lat: 37.8475,
    lng: 27.84333,
    tier: 2,
  },
  {
    id: 'ramazan-pasa-camii',
    name: 'Ramazan Paşa Camii',
    subtitle: 'Tarihi Cami & Meydan',
    category: 'historic',
    lat: 37.8495,
    lng: 27.84434,
    tier: 2,
  },
  {
    id: 'zincirlihan',
    name: 'Tarihi Zincirlihan',
    subtitle: 'Nasuh Paşa Külliyesi · 1708',
    category: 'historic',
    lat: 37.85177,
    lng: 27.8405,
    tier: 2,
  },
  {
    id: 'cihanoglu-kulliyesi',
    name: 'Cihanoğlu Külliyesi',
    subtitle: 'Tarihi Cami & Kule',
    category: 'historic',
    lat: 37.8501,
    lng: 27.8466,
    tier: 2,
  },
  {
    id: 'yagcilar-ici',
    name: 'Yağcılar İçi Çarşısı',
    subtitle: 'Tarihi Kapalı Çarşı',
    category: 'bazaar',
    lat: 37.8492,
    lng: 27.8456,
    tier: 2,
  },
  {
    id: 'efeler-belediyesi',
    name: 'Efeler Belediyesi',
    subtitle: 'Belediye Hizmet Binası',
    category: 'civic',
    lat: 37.8424,
    lng: 27.8492,
    tier: 2,
  },
  {
    id: 'aydin-adliyesi',
    name: 'Aydın Adliyesi',
    subtitle: 'Adalet Sarayı',
    category: 'civic',
    lat: 37.85234,
    lng: 27.84464,
    tier: 2,
  },
  {
    id: 'nevzat-bicer-parki',
    name: 'Nevzat Biçer Parkı',
    subtitle: 'Cumhuriyet Mah. Parkı',
    category: 'park',
    lat: 37.84696,
    lng: 27.83792,
    tier: 2,
  },
  {
    id: 'aytepe-mesire',
    name: 'Aytepe Mesire Alanı',
    subtitle: 'Seyir Terası & Kafe',
    category: 'park',
    lat: 37.85054,
    lng: 27.85192,
    tier: 2,
  },
  {
    id: 'mimar-sinan-parki',
    name: 'Mimar Sinan Parkı',
    subtitle: 'Yürüyüş & Park Alanı',
    category: 'park',
    lat: 37.85444,
    lng: 27.81257,
    tier: 2,
  },
  {
    id: 'aydin-devlet-hastanesi',
    name: 'Aydın Devlet Hastanesi',
    subtitle: 'Sağlık Yerleşkesi',
    category: 'health',
    lat: 37.8491,
    lng: 27.8457,
    tier: 2,
  },
  {
    id: 'ataturk-devlet-hastanesi',
    name: 'Atatürk Devlet Hastanesi',
    subtitle: 'Kurtuluş Mah.',
    category: 'health',
    lat: 37.8485,
    lng: 27.8372,
    tier: 2,
  },
  {
    id: 'adnan-menderes-stadyumu',
    name: 'Adnan Menderes Stadyumu',
    subtitle: 'Spor & Etkinlik Alanı',
    category: 'education',
    lat: 37.8447,
    lng: 27.8389,
    tier: 2,
  },
  {
    id: 'sukran-gungor-kultur',
    name: 'Şükran Güngör - Yıldız Kenter',
    subtitle: 'Kültür Merkezi & Tiyatro',
    category: 'historic',
    lat: 37.8372,
    lng: 27.8375,
    tier: 2,
  },
  {
    id: 'aydin-kipa-avm',
    name: 'Aydın Kipa AVM',
    subtitle: 'Alışveriş Merkezi',
    category: 'shopping',
    lat: 37.8415,
    lng: 27.8364,
    tier: 2,
  },

  // === TIER 3: Close-Range Local Favorites, Cafes, Schools & Cultural Spots ===
  {
    id: 'kent-meydani-carsi',
    name: 'Kent Meydanı Çarşı & Restoranlar',
    subtitle: 'Popeyes · Burger King · Kafeler',
    category: 'bazaar',
    lat: 37.84552,
    lng: 27.8456,
    tier: 3,
  },
  {
    id: 'adnan-menderes-bulvari-kafeler',
    name: 'Bulvar Kafeleri',
    subtitle: 'Adnan Menderes Bulvarı',
    category: 'bazaar',
    lat: 37.84685,
    lng: 27.84515,
    tier: 3,
  },
  {
    id: 'vali-yazicioglu-kultur',
    name: 'Vali Yazıcıoğlu Kültür Merkezi',
    subtitle: 'Adnan Menderes Blv.',
    category: 'historic',
    lat: 37.8451,
    lng: 27.843,
    tier: 3,
  },
  {
    id: 'aydin-lisesi',
    name: 'Aydın Lisesi',
    subtitle: 'Tarihi Eğitim Kurumu',
    category: 'education',
    lat: 37.843,
    lng: 27.841,
    tier: 3,
  },
  {
    id: 'sali-pazari',
    name: 'Aydın Salı Pazarı',
    subtitle: 'Halk Pazarı & Yöresel Ürünler',
    category: 'bazaar',
    lat: 37.8467,
    lng: 27.8492,
    tier: 3,
  },
  {
    id: 'cuma-mahallesi',
    name: 'Cuma Mahallesi',
    subtitle: 'Geleneksel Mahalle & Esnaf Sokakları',
    category: 'bazaar',
    lat: 37.8468,
    lng: 27.8487,
    tier: 2,
  },
  {
    id: 'istasyon-meydani',
    name: 'İstasyon Meydanı',
    subtitle: 'Gar Önü & Çay Bahçeleri',
    category: 'transit',
    lat: 37.84405,
    lng: 27.84525,
    tier: 3,
  },
  {
    id: 'kizilay-parki',
    name: 'Kızılay Meydanı & Parkı',
    subtitle: 'Ramazan Paşa',
    category: 'park',
    lat: 37.8481,
    lng: 27.8456,
    tier: 3,
  },
];

export function buildPopularPlacesGeoJSON(): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: AYDIN_POPULAR_PLACES.map((p) => ({
      type: 'Feature',
      id: p.id,
      geometry: {
        type: 'Point',
        coordinates: [p.lng, p.lat],
      },
      properties: {
        id: p.id,
        name: p.name,
        subtitle: p.subtitle,
        category: p.category,
        tier: p.tier,
        icon: `place-pin-${p.category}`,
      },
    })),
  };
}
