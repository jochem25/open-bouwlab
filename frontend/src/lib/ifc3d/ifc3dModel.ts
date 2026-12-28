/**
 * Invoer van het scherm "3D-detail uit IFC" (route `/detail-3d-ifc`): gekozen
 * punt en kubus, drempels, randklassen met omgeving en Rs, en de omzetting
 * naar de kern-invoer. Omgevingsvrij, zodat het te toetsen is.
 */
import type { IfcInvoer, RandKlasse } from "../../types/ifc3d";
import { RAND_KLASSEN } from "../../types/ifc3d";
import type { T3dInvoer } from "../../types/thermal3d";
import { surfaceResistances } from "../rcCalculation";
import { type Gebruiksfunctie, type Raster3d, RASTER_STANDAARD } from "../thermal3dModel";

export type Vec3 = [number, number, number];

/** Rol van een randklasse: binnenlucht, buitenlucht of geen warmteoverdracht. */
export type RandRol = "binnen" | "buiten" | "adiabatisch";

export interface RandklasseInstelling {
  rol: RandRol;
  /** Overgangsweerstand [m²·K/W]. */
  rs: number;
}

export interface Ifc3dStand {
  titel: string;
  /** Gekozen punt [mm, IFC-stelsel]; null = nog niet gekozen. */
  punt: Vec3 | null;
  /** Ribbe van de kubus [mm]. */
  kubusMaat: number;
  /** Kieren tot en met deze maat worden gesloten [mm]. */
  kierMm: number;
  raster: Raster3d;
  tBinnen: number;
  tBuiten: number;
  randklassen: Record<RandKlasse, RandklasseInstelling>;
  gebruiksfunctie: Gebruiksfunctie;
}

/** Standaardkubus: 2 m, zodat elk snijvlak 1 m van het midden ligt (NTA 8800 par. 8.6.2.2.2). */
export const KUBUS_STANDAARD_MM = 2000;
export const KUBUS_MIN_MM = 300;
export const KUBUS_MAX_MM = 6000;
/** Halve kubusmaat waaronder de snijvlakken dichter dan 1 m op het detail liggen. */
export const SNIJVLAK_AFSTAND_MM = 1000;
export const KIER_STANDAARD_MM = 5;

const WAND = surfaceResistances("wall");
const VLOER = surfaceResistances("floor");
const PLAFOND = surfaceResistances("ceiling");

/** Rs per randklasse uit NTA 8800:2025+C1:2026 tabel C.2 (via rcCalculation). */
export function randklassenStandaard(): Record<RandKlasse, RandklasseInstelling> {
  return {
    binnen_wand: { rol: "binnen", rs: WAND.rSi },
    binnen_vloer: { rol: "binnen", rs: VLOER.rSi },
    binnen_plafond: { rol: "binnen", rs: PLAFOND.rSi },
    buiten_wand: { rol: "buiten", rs: WAND.rSe },
    buiten_boven: { rol: "buiten", rs: WAND.rSe },
    buiten_onder: { rol: "buiten", rs: WAND.rSe },
  };
}

export function leegIfc3d(): Ifc3dStand {
  return {
    titel: "",
    punt: null,
    kubusMaat: KUBUS_STANDAARD_MM,
    kierMm: KIER_STANDAARD_MM,
    raster: { ...RASTER_STANDAARD },
    tBinnen: 20,
    tBuiten: 0,
    randklassen: randklassenStandaard(),
    gebruiksfunctie: "woon",
  };
}

/** Kubus [mm] rond het punt; null zonder punt. */
export function kubusVan(stand: Pick<Ifc3dStand, "punt" | "kubusMaat">): { min: Vec3; max: Vec3 } | null {
  if (!stand.punt) return null;
  const h = stand.kubusMaat / 2;
  const r = (v: number) => Math.round(v * 10) / 10;
  return {
    min: [r(stand.punt[0] - h), r(stand.punt[1] - h), r(stand.punt[2] - h)],
    max: [r(stand.punt[0] + h), r(stand.punt[1] + h), r(stand.punt[2] + h)],
  };
}

/** Snijvlakken dichter dan 1 m op het gekozen punt. */
export function snijvlakTeDichtbij(stand: Pick<Ifc3dStand, "kubusMaat">): boolean {
  return stand.kubusMaat / 2 < SNIJVLAK_AFSTAND_MM - 1e-9;
}

export const BINNEN_NAAM = "binnen";
export const BUITEN_NAAM = "buiten";

/**
 * Kern-invoer voor `ifcBereken`: twee omgevingen en per randklasse een rand
 * (volgorde `RAND_KLASSEN`); een adiabatische klasse krijgt geen omgeving.
 */
export function naarInvoerRandklassen(stand: Ifc3dStand): T3dInvoer {
  return {
    omgevingen: [
      { naam: BINNEN_NAAM, t: stand.tBinnen },
      { naam: BUITEN_NAAM, t: stand.tBuiten },
    ],
    binnen: BINNEN_NAAM,
    buiten: BUITEN_NAAM,
    blokken: [],
    randen: RAND_KLASSEN.map((k) => {
      const r = stand.randklassen[k];
      return {
        naam: k,
        omgeving: r.rol === "adiabatisch" ? null : r.rol === "binnen" ? BINNEN_NAAM : BUITEN_NAAM,
        x1: 0,
        y1: 0,
        z1: 0,
        x2: 0,
        y2: 0,
        z2: 0,
        rs: r.rol === "adiabatisch" ? null : r.rs,
      };
    }),
    delen_vlak: [],
    delen_lijn: [],
    meetpunten: [],
    raster: { min_cel: stand.raster.minCel, max_cel: stand.raster.maxCel, groei: stand.raster.groei, min_aantal: stand.raster.minAantal, verfijning: 1 },
    controle_verfijning: false,
  };
}

/** Vult de velden van `IfcInvoer` die uit het scherm komen (kubus, drempels, raster). */
export function metSchermInstellingen(invoer: IfcInvoer, stand: Ifc3dStand): IfcInvoer {
  return {
    ...invoer,
    raster: { min_cel: stand.raster.minCel, max_cel: stand.raster.maxCel, groei: stand.raster.groei, min_aantal: stand.raster.minAantal, verfijning: 1 },
    kier_mm: stand.kierMm,
  };
}

/** Grove schatting van het aantal roostercellen voor de kubus (alleen voor de melding vooraf). */
export function schatCellenKubus(stand: Pick<Ifc3dStand, "kubusMaat" | "raster">, grenzenPerAs = 6): number {
  const grof = stand.kubusMaat / stand.raster.maxCel;
  const perAs = Math.max(1, grof + grenzenPerAs * stand.raster.minAantal);
  return Math.round(perAs ** 3);
}

/** Geldige getalwaarde of de huidige, voor invoervelden. */
export function begrens(v: number, min: number, max: number, huidig: number): number {
  return Number.isFinite(v) && v >= min && v <= max ? v : huidig;
}

/** Bestandsvorm van de scherminstellingen (zonder model). */
export const BESTAND_SCHEMA_IFC3D = "open-bouwlab/detail-3d-ifc/1";

export function herstelIfc3d(ruw: unknown): Ifc3dStand | null {
  if (!ruw || typeof ruw !== "object") return null;
  const r = ruw as Partial<Ifc3dStand>;
  const leeg = leegIfc3d();
  const getal = (v: unknown, terugval: number, min = -Infinity, max = Infinity) => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : terugval);
  const punt = Array.isArray(r.punt) && r.punt.length === 3 && r.punt.every((v) => typeof v === "number" && Number.isFinite(v)) ? (r.punt as Vec3) : null;
  const randklassen = randklassenStandaard();
  for (const k of RAND_KLASSEN) {
    const x = r.randklassen?.[k];
    if (!x) continue;
    if (x.rol === "binnen" || x.rol === "buiten" || x.rol === "adiabatisch") randklassen[k].rol = x.rol;
    randklassen[k].rs = getal(x.rs, randklassen[k].rs, 0, 10);
  }
  return {
    titel: typeof r.titel === "string" ? r.titel : "",
    punt,
    kubusMaat: getal(r.kubusMaat, leeg.kubusMaat, KUBUS_MIN_MM, KUBUS_MAX_MM),
    kierMm: getal(r.kierMm, leeg.kierMm, 0, 50),
    raster: {
      minCel: getal(r.raster?.minCel, leeg.raster.minCel, 0.1, 1000),
      maxCel: getal(r.raster?.maxCel, leeg.raster.maxCel, 0.1, 1000),
      groei: getal(r.raster?.groei, leeg.raster.groei, 1, 2),
      minAantal: getal(r.raster?.minAantal, leeg.raster.minAantal, 1, 100),
    },
    tBinnen: getal(r.tBinnen, leeg.tBinnen, -50, 60),
    tBuiten: getal(r.tBuiten, leeg.tBuiten, -50, 60),
    randklassen,
    gebruiksfunctie: typeof r.gebruiksfunctie === "string" ? (r.gebruiksfunctie as Gebruiksfunctie) : "woon",
  };
}
