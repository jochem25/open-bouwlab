/**
 * Jaarlijkse vochtbalans volgens NEN-EN-ISO 13788 (Glaser-maandmethode).
 *
 * Berekent per maand de condensatie- of droogsnelheid op het kritieke
 * grensvlak in de constructie. Volgt de vochtophoping over het jaar
 * en signaleert schimmelrisico bij > 90 dagen vocht.
 */

import type { BoundaryType, VerticalPosition } from "../types";

import { saturationPressure } from "./glaserCalculation";
import {
  HUMIDITY_CLASS_EXAMPLES,
  type HumidityClass,
  internalVapourPressure,
} from "./humidityClasses";
import { resolveLayerLambdas, type LambdaMode } from "./layerLambda";
import { getMaterialById } from "./materialsDatabase";

// ---------- Toepasbaarheid (grenstype) ----------

/**
 * De jaarbalans rekent met het buitenklimaat aan de koude zijde. Alleen een
 * constructie die aan buitenlucht grenst heeft dat klimaat; voor binnenwanden,
 * vloeren op grond, scheidingswanden enz. is de uitkomst fysisch zinloos.
 */
export const YEARLY_MOISTURE_BOUNDARY: BoundaryType = "exterior";

/** Grenstype als niets bekend is (eigen constructie zonder grenstype). */
export const DEFAULT_MOISTURE_BOUNDARY: BoundaryType = YEARLY_MOISTURE_BOUNDARY;

/** Melding voor UI en rapport als de jaarbalans niet van toepassing is. */
export const YEARLY_MOISTURE_NOT_APPLICABLE_NOTE =
  "Jaarlijkse vochtbalans niet van toepassing: geen buitenklimaat.";

/** Is de jaarlijkse vochtbalans van toepassing voor dit grenstype? */
export function yearlyMoistureApplies(boundaryType: BoundaryType): boolean {
  return boundaryType === YEARLY_MOISTURE_BOUNDARY;
}

// ---------- Maandelijks buitenklimaat Nederland (KNMI De Bilt 1991–2020) ----------

export interface MonthlyClimate {
  month: string;
  thetaE: number;
  rhE: number;
  days: number;
}

export const MONTHLY_CLIMATE_NL: MonthlyClimate[] = [
  { month: "Jan", thetaE: 3.4, rhE: 87, days: 31 },
  { month: "Feb", thetaE: 3.6, rhE: 84, days: 28 },
  { month: "Mrt", thetaE: 6.2, rhE: 80, days: 31 },
  { month: "Apr", thetaE: 9.3, rhE: 74, days: 30 },
  { month: "Mei", thetaE: 13.1, rhE: 73, days: 31 },
  { month: "Jun", thetaE: 15.8, rhE: 74, days: 30 },
  { month: "Jul", thetaE: 17.9, rhE: 76, days: 31 },
  { month: "Aug", thetaE: 17.6, rhE: 77, days: 31 },
  { month: "Sep", thetaE: 14.6, rhE: 81, days: 30 },
  { month: "Okt", thetaE: 10.7, rhE: 84, days: 31 },
  { month: "Nov", thetaE: 6.8, rhE: 88, days: 30 },
  { month: "Dec", thetaE: 4.0, rhE: 88, days: 31 },
];

// ---------- Constanten ----------

/** Dampdoorlatendheid van stilstaande lucht [kg/(m·s·Pa)]. */
const DELTA_0 = 2.0e-10;

const R_SI: Record<VerticalPosition, number> = {
  wall: 0.13,
  ceiling: 0.10,
  floor: 0.17,
};
const R_SE = 0.04;

// ---------- Types ----------

export type MoistureStatus = "dry" | "condensation" | "drying";

/**
 * Binnenklimaat voor de jaarbalans.
 * - "constant": θi en RV_i constant over het jaar (eigen binnenklimaat).
 * - "class": vochtklasse volgens NEN-EN-ISO 13788 bijlage A; pi per maand
 *   = pe + 1,10·Δp(θe). roomTypeLabel is alleen informatief (UI/rapport).
 */
export type InternalMoistureInput =
  | { mode: "constant" }
  | { mode: "class"; humidityClass: HumidityClass; roomTypeLabel?: string };

/** Vastgelegd binnenklimaat in het resultaat (voor tabel en rapport). */
export interface InternalMoistureInfo {
  mode: "constant" | "class";
  thetaI: number;
  /** Alleen bij mode "constant". */
  rhI?: number;
  /** Alleen bij mode "class". */
  humidityClass?: HumidityClass;
  roomTypeLabel?: string;
}

export interface MonthlyMoistureResult {
  month: string;
  thetaE: number;
  rhE: number;
  /** Dampdruk buiten [Pa]. */
  pe: number;
  /** Dampdruk binnen [Pa] (per maand bij een vochtklasse). */
  pi: number;
  /**
   * Werkelijke dampdruk op het condensatievlak [Pa]: het lineaire Glaser-
   * verloop tussen pi en pe, begrensd op pSatC; gelijk aan pSatC zolang er
   * condensatie of vocht aanwezig is.
   */
  pC: number;
  /** Temperatuur op condensatievlak [°C]. */
  thetaC: number;
  /** Verzadigingsdruk op condensatievlak [Pa]. */
  pSatC: number;
  /** Condensatiesnelheid [g/(m²·maand)]. Positief = condensatie, negatief = droging. */
  gc: number;
  /** Opgebouwd vocht [g/m²]. */
  ma: number;
  /** Status van het condensatievlak. */
  status: MoistureStatus;
}

export interface YearlyMoistureResult {
  months: MonthlyMoistureResult[];
  /** Maximaal opgebouwd vocht [g/m²]. */
  maxMa: number;
  /** Aantal dagen met vocht aanwezig. */
  wetDays: number;
  /** Schimmelrisico (> 90 dagen vocht). */
  hasRisk: boolean;
  /** Droogt de constructie volledig uit binnen een jaar (ma ergens in de cyclus 0)? */
  driesOut: boolean;
  /** Naam van de laag aan de binnenzijde van het condensatievlak. */
  planeInnerLayer: string;
  /** Naam van de laag aan de buitenzijde van het condensatievlak. */
  planeOuterLayer: string;
  /** Positie van het condensatievlak [mm vanaf binnen]. */
  planePosition: number;
  /** Gebruikt binnenklimaat. */
  internal: InternalMoistureInfo;
}

/** Omschrijving van het gebruikte binnenklimaat (tabel en rapport). */
export function describeInternalClimate(info: InternalMoistureInfo): string {
  if (info.mode === "class" && info.humidityClass) {
    const c = info.humidityClass;
    const room = info.roomTypeLabel ? `${info.roomTypeLabel}, ` : "";
    return `${room}vochtklasse ${c} (${HUMIDITY_CLASS_EXAMPLES[c]}); θi = ${info.thetaI} °C`;
  }
  return `eigen binnenklimaat: θi = ${info.thetaI} °C, RV = ${info.rhI ?? "-"} % (constant)`;
}

// ---------- Interne laagdata ----------

interface LayerData {
  name: string;
  thickness: number;
  r: number;
  sd: number;
}

// ---------- Berekening ----------

export function calculateYearlyMoisture(
  layers: { materialId: string; thickness: number; lambdaMode?: LambdaMode }[],
  position: VerticalPosition,
  thetaI: number,
  rhI: number,
  climate?: MonthlyClimate[],
  internal: InternalMoistureInput = { mode: "constant" },
): YearlyMoistureResult | null {
  const rSi = R_SI[position];
  const rSe = R_SE;

  // Maandklimaat: gekozen KNMI-data (station + selectie) of de forfaitaire
  // De Bilt 1991–2020-normaal als fallback. Een ongeldige/lege array valt
  // óók terug op de norm-tabel zodat de berekening niet stilvalt.
  const monthlyClimate =
    climate && climate.length === 12 ? climate : MONTHLY_CLIMATE_NL;

  // Bouw laagdata op
  const layerData: LayerData[] = [];
  // De jaarbalans geldt alleen bij buitenklimaat (yearlyMoistureApplies).
  const resolvedLambdas = resolveLayerLambdas(layers, YEARLY_MOISTURE_BOUNDARY).layers;
  for (const [index, li] of layers.entries()) {
    const mat = getMaterialById(li.materialId);
    if (!mat) continue;
    // Rekenwaarde lambda per laag (binnen/buiten), zie layerLambda.ts.
    const lambdaUsed = resolvedLambdas[index]!.lambda;

    let r: number;
    if (mat.rdFixed !== null) {
      r = mat.rdFixed;
    } else if (lambdaUsed && lambdaUsed > 0) {
      r = (li.thickness / 1000) / lambdaUsed;
    } else {
      r = 0;
    }

    const sd = mat.sdFixed !== null
      ? mat.sdFixed
      : mat.mu * (li.thickness / 1000);

    layerData.push({ name: mat.name, thickness: li.thickness, r, sd });
  }

  if (layerData.length === 0) return null;

  const rTotal = rSi + layerData.reduce((s, l) => s + l.r, 0) + rSe;
  const sdTotal = layerData.reduce((s, l) => s + l.sd, 0);

  if (sdTotal <= 0 || rTotal <= 0) return null;

  // Dampdruk binnen: constant (eigen binnenklimaat) of per maand uit de
  // vochtklasse (pi = pe + 1,10·Δp(θe)), begrensd op verzadiging bij θi.
  const piConstant = (rhI / 100) * saturationPressure(thetaI);
  const pSatI = saturationPressure(thetaI);
  const piFor = (thetaE: number, pe: number): number =>
    internal.mode === "class"
      ? Math.min(internalVapourPressure(internal.humidityClass, thetaE, pe), pSatI)
      : piConstant;

  // Grensvlakken opbouwen: na Rsi, na elke laag
  // Interface i zit tussen laag i-1 en laag i (i=0 = binnenoppervlak)
  const interfaces: { rCum: number; sdCum: number; xCum: number }[] = [];
  let rCum = rSi;
  let sdCum = 0;
  let xCum = 0;

  interfaces.push({ rCum, sdCum, xCum });

  for (const layer of layerData) {
    rCum += layer.r;
    sdCum += layer.sd;
    xCum += layer.thickness;
    interfaces.push({ rCum, sdCum, xCum });
  }

  // Vind het kritieke condensatievlak (maximale condensatie in koudste maand)
  const coldest = monthlyClimate.reduce((prev, curr) =>
    curr.thetaE < prev.thetaE ? curr : prev,
  );
  const peCold = (coldest.rhE / 100) * saturationPressure(coldest.thetaE);
  const piCold = piFor(coldest.thetaE, peCold);

  let maxGc = -Infinity;
  let critIdx = 0;

  for (let i = 0; i < interfaces.length; i++) {
    const iface = interfaces[i]!;
    const theta = thetaI - (thetaI - coldest.thetaE) * iface.rCum / rTotal;
    const pSat = saturationPressure(theta);

    const sdIn = Math.max(iface.sdCum, 0.001);
    const sdOut = Math.max(sdTotal - iface.sdCum, 0.001);

    const gIn = DELTA_0 * (piCold - pSat) / sdIn;
    const gOut = DELTA_0 * (pSat - peCold) / sdOut;
    const gc = (gIn - gOut) * coldest.days * 86400 * 1000;

    if (gc > maxGc) {
      maxGc = gc;
      critIdx = i;
    }
  }

  const crit = interfaces[critIdx]!;

  // Laagnamen rond het condensatievlak
  const planeInnerLayer = critIdx > 0
    ? layerData[critIdx - 1]?.name ?? "Rsi"
    : "Rsi";
  const planeOuterLayer = critIdx < layerData.length
    ? layerData[critIdx]?.name ?? "Rse"
    : "Rse";

  // Bereken gc per maand
  const monthlyGc: number[] = [];

  for (let m = 0; m < 12; m++) {
    const climate = monthlyClimate[m]!;
    const pe = (climate.rhE / 100) * saturationPressure(climate.thetaE);
    const pi = piFor(climate.thetaE, pe);
    const thetaC = thetaI - (thetaI - climate.thetaE) * crit.rCum / rTotal;
    const pSatC = saturationPressure(thetaC);

    const sdIn = Math.max(crit.sdCum, 0.001);
    const sdOut = Math.max(sdTotal - crit.sdCum, 0.001);

    const gIn = DELTA_0 * (pi - pSatC) / sdIn;
    const gOut = DELTA_0 * (pSatC - pe) / sdOut;
    const gc = (gIn - gOut) * climate.days * 86400 * 1000;

    monthlyGc.push(gc);
  }

  // Start bij de maand met hoogste condensatie (ISO 13788)
  const startMonth = monthlyGc.indexOf(Math.max(...monthlyGc));

  // Itereer 2× door het jaar (24 maanden) zodat het stabiliseert
  let ma = 0;
  const settled: MonthlyMoistureResult[] = [];

  for (let iter = 0; iter < 24; iter++) {
    const m = (startMonth + iter) % 12;
    const climate = monthlyClimate[m]!;
    const pe = (climate.rhE / 100) * saturationPressure(climate.thetaE);
    const pi = piFor(climate.thetaE, pe);
    const thetaC = thetaI - (thetaI - climate.thetaE) * crit.rCum / rTotal;
    const pSatC = saturationPressure(thetaC);
    const pLinear = pi - (pi - pe) * crit.sdCum / sdTotal;

    let gc = monthlyGc[m]!;

    // Geen vocht → geen droging mogelijk
    if (ma <= 0 && gc < 0) gc = 0;
    // Droging kan niet meer vocht verwijderen dan aanwezig
    if (ma + gc < 0) gc = -ma;

    ma = Math.max(0, ma + gc);

    // Bewaar alleen de tweede iteratie (maand 12–23)
    if (iter >= 12) {
      let status: MoistureStatus;
      if (gc > 0.1) {
        status = "condensation";
      } else if (ma > 0.1) {
        status = "drying";
      } else {
        status = "dry";
      }

      settled.push({
        month: climate.month,
        thetaE: climate.thetaE,
        rhE: climate.rhE,
        pe,
        pi,
        pC: status === "dry" ? Math.min(pLinear, pSatC) : pSatC,
        thetaC,
        pSatC,
        gc,
        ma,
        status,
      });
    }
  }

  // Hersorteer naar kalendermaand (Jan–Dec)
  const months: MonthlyMoistureResult[] = [];
  for (let m = 0; m < 12; m++) {
    const target = monthlyClimate[m]!.month;
    const found = settled.find((r) => r.month === target);
    if (found) months.push(found);
  }

  const maxMa = Math.max(...months.map((r) => r.ma), 0);
  const wetMonths = months.filter((r) => r.ma > 0.1).length;
  const wetDays = wetMonths * 30;
  // ISO 13788: condensaat moet in de droogperiode volledig verdampen. In de
  // gestabiliseerde jaarcyclus betekent dat: ma bereikt ergens (vrijwel) 0.
  // Eerder werd alleen december getoetst; die valt in het condensatieseizoen.
  const driesOut = months.some((r) => r.ma < 0.1);

  return {
    months,
    maxMa,
    wetDays,
    hasRisk: wetDays > 90,
    driesOut,
    planeInnerLayer,
    planeOuterLayer,
    planePosition: crit.xCum,
    internal:
      internal.mode === "class"
        ? {
            mode: "class",
            thetaI,
            humidityClass: internal.humidityClass,
            roomTypeLabel: internal.roomTypeLabel,
          }
        : { mode: "constant", thetaI, rhI },
  };
}

/**
 * Jaarbalans met toets op het grenstype: `null` als de balans niet van
 * toepassing is (geen buitenklimaat). Gebruik `yearlyMoistureApplies` om dat
 * geval te onderscheiden van "geen resultaat" (onbekende materialen).
 */
export function calculateYearlyMoistureForBoundary(
  boundaryType: BoundaryType,
  ...args: Parameters<typeof calculateYearlyMoisture>
): YearlyMoistureResult | null {
  if (!yearlyMoistureApplies(boundaryType)) return null;
  return calculateYearlyMoisture(...args);
}
