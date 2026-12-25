/**
 * Ventilatie uit het IFC (ventilatie-import v1, `schemas/v1/ventilatie-import.schema.json`)
 * naar de vertrekken: toevoer, personen, gebruiksfunctie en ruimtetype.
 *
 * `null` in het document betekent dat het model het niet zegt; dan blijft de
 * bestaande waarde van het vertrek staan. Er wordt niets aangevuld.
 */
import type { Project } from "../types";
import type { Isso53GebruiksFunctie, Isso53RoomState, Isso53RuimteType } from "../types/projectV2";

/** Een ruimte uit ventilatie-import v1 (alleen de velden die wij lezen). */
export interface IfcVentilationRoom {
  /** Gelijk aan `rooms[].id` in thermal-import. */
  id: string;
  naam: string;
  /** Zone of Area, geen vertrek. */
  is_gebied: boolean;
  gebruiksfunctie: string | null;
  ruimtefunctie: string | null;
  personen: number | null;
  qv_toevoer_dm3s: number | null;
  qv_afvoer_dm3s: number | null;
}

export interface IfcVentilationDocument {
  format: "ventilatie-import";
  version: string;
  ruimten: IfcVentilationRoom[];
}

/** Wat er bij de overname uit het model kwam; bron voor de checklist. */
export interface IfcVentilationSummary {
  /** Vertrekken met een toevoer uit het model, met de overgenomen waarde in dm³/s. */
  supply: Record<string, number>;
  /** Afvoer groter dan toevoer: een deel van de lucht komt uit andere ruimten. */
  overflow_room_ids: string[];
  /** Verblijfsruimten met toevoer 0 en geen afvoer: gelezen als "niet ingevuld". */
  empty_room_ids: string[];
  /** Alle ingevulde toevoeren zijn 0: gelezen als "niet ingevuld". */
  all_zero: boolean;
}

export interface IfcVentilationResult {
  project: Project;
  isso53Rooms: Record<string, Partial<Isso53RoomState>>;
  summary: IfcVentilationSummary;
}

/** Bbl-gebruiksfunctie -> ISSO 53. "Overige gebruiksfunctie" kent ISSO 53 niet. */
const USAGE: Record<string, Isso53GebruiksFunctie> = {
  kantoor: "kantoor",
  onderwijs: "onderwijs",
  gezondheidszorg: "gezondheidszorg",
  bijeenkomst: "bijeenkomst",
  logies: "logies",
  sport: "sport",
  winkel: "winkel",
  cel: "cel",
  industrie: "industrie",
};

const ROOM_TYPE: Record<string, Isso53RuimteType> = {
  verblijfsruimte: "verblijfsruimte",
  verblijfsgebied: "verblijfsgebied",
  badruimte: "badruimte",
  toiletruimte: "toiletruimte",
  verkeersruimte: "verkeersruimte",
  "technische ruimte": "technischeRuimte",
  meterruimte: "technischeRuimte",
  bergruimte: "bergruimte",
};

const key = (term: string | null): string => (term ?? "").trim().toLowerCase();

function isso53Fields(room: IfcVentilationRoom): Partial<Isso53RoomState> {
  const usage = USAGE[key(room.gebruiksfunctie).replace(/functie$/, "")];
  const type = ROOM_TYPE[key(room.ruimtefunctie)];
  return {
    ...(usage ? { gebruiksFunctie: usage } : {}),
    ...(type ? { ruimteType: type } : {}),
    // Revit schrijft een leeg getalveld als 0: dat zegt niets over de bezetting.
    ...(room.personen != null && room.personen > 0 ? { personen: room.personen } : {}),
  };
}

/**
 * Zet de ventilatiegegevens op de verwarmde vertrekken van een zojuist
 * geïmporteerd project.
 *
 * `ventilation_rate` is de lucht die van buiten komt, dus alleen de toevoer. Een
 * ruimte met 0 toevoer en wel afvoer krijgt 0: haar lucht komt uit andere
 * ruimten en is daar al verwarmd. Revit schrijft een leeg veld als 0. Zijn alle
 * toevoeren 0, of heeft een verblijfsruimte toevoer 0 en geen afvoer, dan geldt
 * het veld als niet ingevuld en verandert er niets.
 */
export function applyIfcVentilation(project: Project, doc: IfcVentilationDocument): IfcVentilationResult {
  const byId = new Map(doc.ruimten.filter((r) => !r.is_gebied).map((r) => [r.id, r]));
  const targets = project.rooms.filter((r) => !r.unheated && byId.has(r.id));
  const known = doc.ruimten.filter((r) => !r.is_gebied && r.qv_toevoer_dm3s != null);
  const allZero = known.length > 0 && known.every((r) => r.qv_toevoer_dm3s === 0);

  const isso53Rooms: Record<string, Partial<Isso53RoomState>> = {};
  const supply: Record<string, number> = {};
  const overflow: string[] = [];
  const empty: string[] = [];
  for (const { id } of targets) {
    const source = byId.get(id)!;
    const fields = isso53Fields(source);
    if (Object.keys(fields).length > 0) isso53Rooms[id] = fields;
    if (allZero || source.qv_toevoer_dm3s == null) continue;
    const living = ["verblijfsruimte", "verblijfsgebied"].includes(key(source.ruimtefunctie));
    if (living && source.qv_toevoer_dm3s === 0 && !source.qv_afvoer_dm3s) {
      empty.push(id);
      continue;
    }
    supply[id] = source.qv_toevoer_dm3s;
    if ((source.qv_afvoer_dm3s ?? 0) > source.qv_toevoer_dm3s) overflow.push(id);
  }
  return {
    project: {
      ...project,
      rooms: project.rooms.map((r) => (r.id in supply ? { ...r, ventilation_rate: supply[r.id] } : r)),
    },
    isso53Rooms,
    summary: { supply, overflow_room_ids: overflow, empty_room_ids: empty, all_zero: allZero },
  };
}
