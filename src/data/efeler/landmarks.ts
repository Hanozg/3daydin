import {
  LANDMARK_REAL_COORDS,
  latLngToWorldXZ,
  PLAYER_HOME_REAL_LATLNG,
} from '../../game/geo/aydinGeo';
import { LandmarkDef } from '../../types/game';

const [kmX, kmZ] = latLngToWorldXZ(
  LANDMARK_REAL_COORDS.kentmeydani[0],
  LANDMARK_REAL_COORDS.kentmeydani[1]
);
const [abbX, abbZ] = latLngToWorldXZ(
  LANDMARK_REAL_COORDS.saribelediye[0],
  LANDMARK_REAL_COORDS.saribelediye[1]
);
const [skX, skZ] = latLngToWorldXZ(
  LANDMARK_REAL_COORDS.sogukkuyucesmesi[0],
  LANDMARK_REAL_COORDS.sogukkuyucesmesi[1]
);

/**
 * Custom Efeler hero landmarks list.
 * Each iconic Aydın structure is crafted individually in src/game/heroLandmarks.ts.
 */
export const LANDMARKS: LandmarkDef[] = [
  {
    id: 'saribelediye',
    name: 'Aydın Büyükşehir Belediyesi (ABB)',
    era: 'Çağdaş Kamu Mimarisi',
    district: 'Güzelhisar Mah. · Adnan Menderes & Egemenlik Blv.',
    latLng: LANDMARK_REAL_COORDS.saribelediye,
    position: [abbX, 0, abbZ],
    interactionRadius: 32,
    summary:
      'Adnan Menderes ve Egemenlik Bulvarı kesişiminde yükselen, modern cam giydirme cepheli, dairesel kat teraslı ve bayrak direkli prestijli belediye hizmet binası.',
    architectureNote:
      'Oval/dairesel kademeli cam giydirme kütle, traverten saçak kuşakları, cam korkuluklu kat terasları ve “T.C. Aydın Büyükşehir Belediyesi” giriş kanopisi.',
    rewardCoins: 35,
    doorPosition: [abbX - 18, abbZ + 14],
  },
  {
    id: 'kentmeydani',
    name: 'Atatürk Kent Meydanı & Bulvar Dükkanları',
    era: 'Cumhuriyet Meydanı & Sosyal Aks',
    district: 'Güzelhisar Mah. · Adnan Menderes Bulvarı',
    latLng: LANDMARK_REAL_COORDS.kentmeydani,
    position: [kmX, 0, kmZ],
    interactionRadius: 38,
    summary:
      'Aydın’ın kalbi Atatürk Kent Meydanı; fıskiyeli süs havuzu, Atatürk Anıtı, oturma basamakları, bulvar kafeleri ve ışıklı tabelalı restoran vitrinleriyle kentin buluşma noktası.',
    architectureNote:
      'Traverten meydan platformu, çok fıskiyeli yansıtma havuzu, bronz Atatürk Anıtı, kademeli oturma basamakları, dış mekân bulvar kafeleri ve Popeyes · Burger King · Usta Dönerci cephe hattı.',
    rewardCoins: 40,
    doorPosition: [kmX - 9, kmZ + 6],
  },
  {
    id: 'sogukkuyucesmesi',
    name: 'Tarihi Soğukkuyu Çeşmesi',
    era: 'Geç Osmanlı · Mahalle Çeşmesi (1894)',
    district: 'Cuma Mah. – Orta Mahalle Sınırı · Soğukkuyu Mevkii',
    latLng: LANDMARK_REAL_COORDS.sogukkuyucesmesi,
    position: [skX, 0, skZ],
    interactionRadius: 20,
    summary:
      'Cuma Mahallesi ile Orta Mahalle’nin kesiştiği Soğukkuyu mevkiinde, buz gibi suyuyla nesiller boyu mahalleliye serinlik veren almaşık kesme taş-tuğla çeşme ve tarihi soğuk su kuyusu.',
    architectureNote:
      'Almaşık taş-tuğla duvar örgüsü, sivri kemerli niş, oymalı mermer ayna taşı ve Osmanlı kitabesi, tunç lüle, yalak havuzu, alaturka kiremitli geniş ahşap saçaklı çatı ve yanında taş kuyu bileziği.',
    rewardCoins: 30,
    doorPosition: [skX, skZ + 7.5],
  },
];

export const ANCIENT_SIGNPOST_POSITIONS: [number, number][] = [];

const [homeX, homeZ] = latLngToWorldXZ(PLAYER_HOME_REAL_LATLNG[0], PLAYER_HOME_REAL_LATLNG[1]);
export const PLAYER_HOME_POS: [number, number] = [homeX, homeZ];
export const PLAYER_HOME_DOOR_POS: [number, number] = [homeX + 12.5, homeZ];
