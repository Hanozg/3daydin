import { latLngToWorldXZ, PLAYER_HOME_REAL_LATLNG } from '../../game/geo/aydinGeo';
import { LandmarkDef } from '../../types/game';

/**
 * Custom Efeler landmarks list.
 * Cleared of legacy first-prototype landmarks so custom buildings can be added one by one.
 */
export const LANDMARKS: LandmarkDef[] = [];

export const ANCIENT_SIGNPOST_POSITIONS: [number, number][] = [];

const [homeX, homeZ] = latLngToWorldXZ(PLAYER_HOME_REAL_LATLNG[0], PLAYER_HOME_REAL_LATLNG[1]);
export const PLAYER_HOME_POS: [number, number] = [homeX, homeZ];
export const PLAYER_HOME_DOOR_POS: [number, number] = [homeX + 12.5, homeZ];
