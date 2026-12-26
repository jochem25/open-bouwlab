/**
 * Infiltratie-invoer voor ISSO 53 uit het IFC: de gebouwhoogte (tabel 4.5) en
 * de reductiefactor z per ruimte (tabel 4.4).
 */
import type { Isso53BuildingState, Isso53RoomState } from "../types/projectV2";
import type { ThermalConstruction, ThermalImportFile } from "./thermalImport";

type Compass = NonNullable<ThermalConstruction["compass"]>;

const COMPASS: Compass[] = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

/**
 * Vanaf dit deel van het gevelvlak telt een richting als gevel. Een strook van
 * enkele decimeters (dagkant, verspringing) mag de infiltratie niet verlagen.
 */
const MIN_FACADE_SHARE = 0.1;

/** Wat er bij de overname uit het model kwam; bron voor de checklist. */
export interface IfcInfiltrationSummary {
  /** Ontbreekt als het model de hoogte niet kent. */
  building_height_m?: number;
  building_height_source?: string;
  /** Voorgestelde z per ruimte. */
  z: Record<string, number>;
}

/**
 * z volgens ISSO 53 tabel 4.4 uit het gevelvlak per windrichting: één gevel of
 * twee die niet tegenover elkaar liggen 1; twee tegenover elkaar 0,5; overige 0,7.
 * Ligt er tussen twee tegenovergestelde gevels nog een strook, dan is het "overige".
 */
export function reductionZ(areaByCompass: ReadonlyMap<Compass, number>): number {
  const total = [...areaByCompass.values()].reduce((sum, a) => sum + a, 0);
  const facades = [...areaByCompass]
    .filter(([, area]) => area >= MIN_FACADE_SHARE * total)
    .map(([compass]) => COMPASS.indexOf(compass));
  if (facades.length < 2) return 1;
  if (facades.length > 2) return 0.7;
  if (Math.abs(facades[0]! - facades[1]!) !== 4) return 1;
  return areaByCompass.size === 2 ? 0.5 : 0.7;
}

/** z voor elke verwarmde ruimte; zonder windrichting in het model is z 1. */
export function reductionZByRoom(file: ThermalImportFile): Record<string, number> {
  const outside = new Set(file.rooms.filter((r) => r.type === "outside").map((r) => r.id));
  const areas = new Map(
    file.rooms.filter((r) => r.type === "heated").map((r) => [r.id, new Map<Compass, number>()]),
  );
  for (const c of file.constructions) {
    if (c.orientation !== "wall" || !c.compass) continue;
    const room = outside.has(c.room_b) ? c.room_a : outside.has(c.room_a) ? c.room_b : null;
    const own = room === null ? undefined : areas.get(room);
    own?.set(c.compass, (own.get(c.compass) ?? 0) + c.gross_area_m2);
  }
  return Object.fromEntries([...areas].map(([id, own]) => [id, reductionZ(own)]));
}

/**
 * Gebouwhoogte na een import. Een leeg veld en een ongewijzigde waarde uit de
 * vorige import volgen het model; een eigen waarde blijft staan. Kent het nieuwe
 * model geen hoogte, dan wordt het veld weer leeg: de oude hoorde bij een ander model.
 */
export function nextBuildingHeight(
  current: number | null,
  previousImport: number | undefined,
  imported: number | undefined,
): number | null {
  return current === null || current === previousImport ? (imported ?? null) : current;
}

/** Hoogte en z uit een eerdere import op verse ISSO 53-gegevens (normwissel 51 naar 53). */
export function withImportedInfiltration(
  building: Isso53BuildingState,
  rooms: Record<string, Isso53RoomState>,
  imported: IfcInfiltrationSummary | undefined,
): { building: Isso53BuildingState; rooms: Record<string, Isso53RoomState> } {
  if (!imported) return { building, rooms };
  return {
    building: { ...building, buildingHeight: imported.building_height_m ?? building.buildingHeight },
    rooms: Object.fromEntries(
      Object.entries(rooms).map(([id, room]) => {
        const z = imported.z[id];
        return [id, z === undefined ? room : { ...room, infiltrationReductionZ: z }];
      }),
    ),
  };
}
