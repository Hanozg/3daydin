import { LandmarkDef } from '../../types/game';
import { LANDMARK_GEO_SCALE } from '../geo/aydinGeo';
import { CityMaterialLibrary } from '../materials';
import { mergeStaticGroupMeshes } from '../meshMerge';
import { getTerrainHeightAt } from '../terrain';
import { buildMagnesia, buildTralleis } from './ancient';
import { buildForumAvm, buildKipaAvm, buildSevgiYolu, buildYagcilarIci } from './bazaarsAndMalls';
import {
  buildArkeolojiMuzesi,
  buildNevzatBicerPark,
  buildOrtaMahalle,
  buildPinarbasi,
  buildSariBelediye,
  buildTekstilPark,
  buildTrenGari,
  buildUniversite,
} from './civicAndParks';
import { buildKentMeydani } from './kentMeydani';
import {
  buildBeyCamii,
  buildCihanoglu,
  buildNasuhPasa,
  buildRamazanPasa,
} from './ottoman';
import { BuiltLandmark, LandmarkBuilder } from './shared';

/**
 * Extensible landmark builder registry.
 * Adding a new 3D landmark only requires registering its builder function here.
 */
export const LANDMARK_BUILDERS: Record<string, LandmarkBuilder> = {
  tralleis: buildTralleis,
  beycamii: buildBeyCamii,
  nasuhpasa: buildNasuhPasa,
  ramazanpasa: buildRamazanPasa,
  cihanoglu: buildCihanoglu,
  kentmeydani: buildKentMeydani,
  saribelediye: buildSariBelediye,
  tekstilpark: buildTekstilPark,
  forumaydin: buildForumAvm,
  trengari: buildTrenGari,
  arkeolojimuzesi: buildArkeolojiMuzesi,
  pinarbasi: buildPinarbasi,
  ortamahalle: buildOrtaMahalle,
  universite: buildUniversite,
  magnesia: buildMagnesia,
  nevzatbicerpark: buildNevzatBicerPark,
  kipaavm: buildKipaAvm,
  sevgiyolu: buildSevgiYolu,
  yagcilarici: buildYagcilarIci,
};

export function buildAllLandmarks(
  defs: LandmarkDef[],
  mats: CityMaterialLibrary,
  geoScale = LANDMARK_GEO_SCALE
): BuiltLandmark[] {
  return defs.map((def) => {
    const builder = LANDMARK_BUILDERS[def.id] ?? buildKentMeydani;
    const built = builder(def, mats);
    const [lx, , lz] = def.position;
    const baseY = getTerrainHeightAt(lx, lz);
    built.group.position.set(lx, baseY, lz);
    built.group.scale.setScalar(geoScale);

    // Rescale colliders around each landmark's real-world origin (lx, lz)
    if (geoScale !== 1) {
      built.colliders.forEach((col) => {
        col.minX = lx + (col.minX - lx) * geoScale;
        col.maxX = lx + (col.maxX - lx) * geoScale;
        col.minZ = lz + (col.minZ - lz) * geoScale;
        col.maxZ = lz + (col.maxZ - lz) * geoScale;
        if (col.maxY !== undefined) {
          col.maxY = baseY + (col.maxY - baseY) * geoScale;
        }
        if (col.roof) {
          col.roof.cx = lx + (col.roof.cx - lx) * geoScale;
          col.roof.cz = lz + (col.roof.cz - lz) * geoScale;
          col.roof.halfW *= geoScale;
          col.roof.halfD *= geoScale;
          col.roof.wallTopY = baseY + (col.roof.wallTopY - baseY) * geoScale;
          col.roof.peakH *= geoScale;
        }
      });
    }

    // Place discovery ring cleanly at real-world door/entrance coordinates
    const [rx, rz] = def.doorPosition ?? [lx, lz + 26];
    built.ringMesh.position.set(rx, baseY + 0.14, rz);
    built.ringMesh.scale.setScalar(geoScale * 0.92);

    mergeStaticGroupMeshes(built.group);
    return built;
  });
}

export type { BuiltLandmark, LandmarkBuilder } from './shared';
