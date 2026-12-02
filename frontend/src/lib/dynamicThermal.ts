/**
 * Dynamische thermische eigenschappen van een opbouw volgens de methode van
 * NEN-EN-ISO 13786 (warmteoverdrachtsmatrix per laag, periodiek regime).
 *
 * INDICATIEF: de norm zelf is niet in bezit. De methode is ontleend aan
 * openbare uitwerkingen en gevalideerd tegen analytische limieten en
 * gepubliceerde rekenvoorbeelden (zie `dynamicThermal.test.ts`).
 *
 * Model (periode T, standaard 24 h):
 * - per homogene laag (d, λ, ρ, c) de periodieke indringdiepte
 *   δ = sqrt(λ·T / (π·ρ·c)) en ξ = d/δ, met de matrix
 *     Z11 = Z22 = cosh ξ cos ξ + i sinh ξ sin ξ
 *     Z12 = -(δ / 2λ) [sinh ξ cos ξ + cosh ξ sin ξ + i (cosh ξ sin ξ - sinh ξ cos ξ)]
 *     Z21 = -(λ / δ)  [sinh ξ cos ξ - cosh ξ sin ξ + i (sinh ξ cos ξ + cosh ξ sin ξ)]
 * - zuivere weerstand R (spouw met vaste Rd, Rsi, Rse): Z = [[1, -R], [0, 1]]
 * - Z = Z_se · Z_N ··· Z_1 · Z_si, laag 1 = binnenzijde
 * - Y12 = -1/Z12 (periodieke warmtedoorgangscoefficient), Y11 = -Z11/Z12,
 *   Y22 = -Z22/Z12, f = |Y12|/U,
 *   κ1 = T/2π · |(Z11 - 1)/Z12|, κ2 = T/2π · |(Z22 - 1)/Z12|
 * - tijdsverschuiving Δt = T/2π · arg(Y). Voor Y12 wordt de vertraging
 *   (faseverschuiving) positief gerapporteerd, in [0, T).
 *
 * Laagbehandeling (gelijk aan de Rc-calculator, `rcCalculation.ts`):
 * - spouw/laag met vaste Rd: zuivere weerstand;
 * - laag zonder λ (folie met alleen sd): thermisch verwaarloosd;
 * - λ-override van de laag wint van de database-λ (ρ en c uit de database);
 * - laag met onbekende ρ of c, of onbekend materiaal: geen uitkomst; de
 *   reden noemt het materiaal. Er wordt nooit stil een waarde ingevuld;
 * - stijlen/kepers (inhomogene laag): NIET meegenomen; alleen de homogene
 *   laagopbouw wordt gerekend en de uitkomst meldt dat.
 *
 * Pure functies, geen UI.
 */

import type { BoundaryType, VerticalPosition } from "../types";

import PARAMS from "./dynamicThermal.params.json";
import { resolveLayerLambdas } from "./layerLambda";
import { getMaterialById } from "./materialsDatabase";
import type { LayerInput } from "./rcCalculation";

/** Standaardperiode: 24 uur in seconden. */
export const PERIOD_24H_S = PARAMS.periode_h.waarde * 3600;

/** Versie van de rekenkern (uit `dynamicThermal.params.json`); staat in het rapport. */
export const DYNAMIC_KERNEL_VERSION: string = PARAMS.kernVersie;

/** Parameters, conventies en rekenregels met bronlabel (publiek/normatief). */
export const DYNAMIC_PARAMS = PARAMS;

/** Rsi/Rse uit het parameterbestand (gelijk aan de Rc-calculator; test bewaakt dat). */
export function dynamicSurfaceResistances(position: VerticalPosition): { rSi: number; rSe: number } {
  const sr = PARAMS.oppervlakteweerstanden[position];
  return { rSi: sr.rsi, rSe: sr.rse };
}

/** Bronlabels van alle gebruikte parameters en regels. */
export function dynamicSourceLabels(): string[] {
  return [
    PARAMS.periode_h.bron,
    PARAMS.oppervlakteweerstanden.bron,
    PARAMS.conventies.bron,
    ...PARAMS.regels.map((rule) => rule.bron),
  ];
}

/** True als elke parameter en regel een normatief bronlabel heeft. */
export function allRulesNormative(): boolean {
  return dynamicSourceLabels().every((label) => label.startsWith("normatief:"));
}

// ---------- Complexe rekenkunde (minimaal) ----------

export interface Complex {
  re: number;
  im: number;
}

const c = (re: number, im = 0): Complex => ({ re, im });
const add = (a: Complex, b: Complex): Complex => c(a.re + b.re, a.im + b.im);
const sub = (a: Complex, b: Complex): Complex => c(a.re - b.re, a.im - b.im);
const mul = (a: Complex, b: Complex): Complex =>
  c(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const div = (a: Complex, b: Complex): Complex => {
  const den = b.re * b.re + b.im * b.im;
  return c((a.re * b.re + a.im * b.im) / den, (a.im * b.re - a.re * b.im) / den);
};
export const cAbs = (a: Complex): number => Math.hypot(a.re, a.im);
export const cArg = (a: Complex): number => Math.atan2(a.im, a.re);

/** 2x2 complexe matrix [[z11, z12], [z21, z22]]. */
export interface Matrix2 {
  z11: Complex;
  z12: Complex;
  z21: Complex;
  z22: Complex;
}

/** Matrixproduct A·B. */
export function matMul(a: Matrix2, b: Matrix2): Matrix2 {
  return {
    z11: add(mul(a.z11, b.z11), mul(a.z12, b.z21)),
    z12: add(mul(a.z11, b.z12), mul(a.z12, b.z22)),
    z21: add(mul(a.z21, b.z11), mul(a.z22, b.z21)),
    z22: add(mul(a.z21, b.z12), mul(a.z22, b.z22)),
  };
}

/** Matrix van een zuivere thermische weerstand R [m²·K/W]. */
export function resistanceMatrix(r: number): Matrix2 {
  return { z11: c(1), z12: c(-r), z21: c(0), z22: c(1) };
}

/**
 * Matrix van een homogene laag.
 * @param d dikte [m]; @param lambda [W/(m·K)]; @param rho [kg/m³];
 * @param cp soortelijke warmte [J/(kg·K)]; @param periodS periode [s]
 */
export function layerMatrix(
  d: number,
  lambda: number,
  rho: number,
  cp: number,
  periodS: number = PERIOD_24H_S,
): Matrix2 {
  const delta = Math.sqrt((lambda * periodS) / (Math.PI * rho * cp));
  const xi = d / delta;
  const ch = Math.cosh(xi);
  const sh = Math.sinh(xi);
  const co = Math.cos(xi);
  const si = Math.sin(xi);
  const z11 = c(ch * co, sh * si);
  const k12 = -delta / (2 * lambda);
  const z12 = c(k12 * (sh * co + ch * si), k12 * (ch * si - sh * co));
  const k21 = -lambda / delta;
  const z21 = c(k21 * (sh * co - ch * si), k21 * (sh * co + ch * si));
  return { z11, z12, z21, z22: z11 };
}

// ---------- Invoer en uitkomst ----------

/** Een laag zoals de dynamische berekening hem ziet (na materiaalopzoeking). */
export type DynamicLayer =
  | { kind: "mass"; name: string; d: number; lambda: number; rho: number; c: number }
  | { kind: "resistance"; name: string; r: number };

export interface DynamicProperties {
  /** Periode [h]. */
  periodHours: number;
  /** Stationaire U = 1/(Rsi + ΣR + Rse) van dezelfde homogene opbouw [W/(m²·K)]. */
  uSteady: number;
  /** |Y12|: periodieke warmtedoorgangscoefficient [W/(m²·K)]. */
  y12: number;
  /** Faseverschuiving (vertraging) van Y12 [h], in [0, periode). */
  timeShift12: number;
  /** Dempingsfactor f = |Y12| / U [-]. */
  decrementFactor: number;
  /** |Y11|: admittantie binnenzijde [W/(m²·K)]. */
  y11: number;
  /** Tijdsverschuiving van Y11 [h] (positief = voorijlend), T/2π · arg(Y11). */
  timeShift11: number;
  /** |Y22|: admittantie buitenzijde [W/(m²·K)]. */
  y22: number;
  /** Tijdsverschuiving van Y22 [h], T/2π · arg(Y22). */
  timeShift22: number;
  /** κ1: oppervlaktewarmtecapaciteit binnenzijde [kJ/(m²·K)]. */
  kappa1: number;
  /** κ2: oppervlaktewarmtecapaciteit buitenzijde [kJ/(m²·K)]. */
  kappa2: number;
  /** Volledige matrix (voor controle). */
  matrix: Matrix2;
}

export type DynamicResult =
  | {
      ok: true;
      props: DynamicProperties;
      /** De inhomogene correctie (stijlen/kepers) zit niet in deze uitkomst. */
      inhomogeneousIgnored: boolean;
      /** Lagen die als thermisch verwaarloosbaar zijn weggelaten (folies zonder λ). */
      neglectedLayers: string[];
    }
  | { ok: false; reason: string };

export const INHOMOGENEOUS_NOTE =
  "Stijlen/kepers zijn niet meegenomen: de dynamische berekening rekent alleen de homogene laagopbouw.";

/** Korte uitleg per grootheid (geen oordeel), voor UI en rapport. */
export const DYNAMIC_EXPLANATIONS = {
  timeShift:
    "Faseverschuiving: hoeveel uur later het maximum van een dagelijkse warmtegolf van buiten aan de binnenzijde doorkomt.",
  decrement:
    "Demping f = |Y12| / U: welk deel van de stationaire warmtestroom als dagschommeling doorkomt (0 = volledig gedempt, 1 = geen demping).",
  y12: "|Y12|: periodieke warmtedoorgangscoëfficiënt bij een periode van 24 uur [W/(m²·K)].",
  kappa1:
    "κ1: oppervlaktewarmtecapaciteit binnenzijde, de warmte die de constructie aan de binnenzijde per m² en per kelvin dagschommeling opneemt [kJ/(m²·K)].",
} as const;

/** Label zolang niet alle regels normatief zijn en normatieve gevallen groen (zie dynamicVerification.ts). */
export const DYNAMIC_METHOD_LABEL =
  "indicatief, methode NEN-EN-ISO 13786 volgens openbare beschrijving (norm niet in bezit)";

/** Label als alle regels normatief zijn EN de normatieve validatiegevallen groen. */
export const DYNAMIC_METHOD_LABEL_NORMATIVE = "conform NEN-EN-ISO 13786";

/**
 * Bereken de dynamische eigenschappen van een reeks lagen (binnen -> buiten)
 * tussen twee oppervlakteweerstanden.
 */
export function dynamicPropertiesOfLayers(
  layers: DynamicLayer[],
  rSi: number,
  rSe: number,
  periodS: number = PERIOD_24H_S,
): DynamicProperties {
  let z = resistanceMatrix(rSi);
  let rSum = rSi + rSe;
  for (const layer of layers) {
    if (layer.kind === "resistance") {
      z = matMul(resistanceMatrix(layer.r), z);
      rSum += layer.r;
    } else {
      z = matMul(layerMatrix(layer.d, layer.lambda, layer.rho, layer.c, periodS), z);
      rSum += layer.d / layer.lambda;
    }
  }
  z = matMul(resistanceMatrix(rSe), z);

  const minusOne = c(-1);
  const yy12 = div(minusOne, z.z12);
  const yy11 = div(mul(minusOne, z.z11), z.z12);
  const yy22 = div(mul(minusOne, z.z22), z.z12);
  const toHours = periodS / (2 * Math.PI) / 3600;
  const periodHours = periodS / 3600;

  let lag = -cArg(yy12) * toHours;
  if (lag < 0) lag += periodHours;
  // Numerieke rest: een massaloze opbouw geeft arg = -0 of +1e-17.
  if (Math.abs(lag) < 1e-9 || Math.abs(lag - periodHours) < 1e-9) lag = 0;

  const uSteady = 1 / rSum;
  const y12 = cAbs(yy12);
  const kappaFactor = periodS / (2 * Math.PI) / 1000; // J -> kJ
  return {
    periodHours,
    uSteady,
    y12,
    timeShift12: lag,
    decrementFactor: y12 / uSteady,
    y11: cAbs(yy11),
    timeShift11: cArg(yy11) * toHours,
    y22: cAbs(yy22),
    timeShift22: cArg(yy22) * toHours,
    kappa1: kappaFactor * cAbs(div(sub(z.z11, c(1)), z.z12)),
    kappa2: kappaFactor * cAbs(div(sub(z.z22, c(1)), z.z12)),
    matrix: z,
  };
}

/**
 * Dynamische eigenschappen van een opbouw uit de Rc-calculator (binnen ->
 * buiten), met dezelfde Rsi/Rse en laagregels als `calculateRc`.
 */
export function calculateDynamic(
  layers: LayerInput[],
  position: VerticalPosition,
  periodS: number = PERIOD_24H_S,
  /** Grenstype; bepaalt of lambda_nat aan de buitenzijde geldt (layerLambda.ts). */
  boundaryType?: BoundaryType,
): DynamicResult {
  const { rSi, rSe } = dynamicSurfaceResistances(position);
  const dyn: DynamicLayer[] = [];
  const neglected: string[] = [];
  let inhomogeneousIgnored = false;

  const resolvedLambdas = resolveLayerLambdas(layers, boundaryType).layers;
  for (const [index, input] of layers.entries()) {
    if (!input.materialId) continue;
    const material = getMaterialById(input.materialId);
    if (!material) {
      return {
        ok: false,
        reason: `niet te berekenen: materiaal "${input.materialId}" staat niet in de database (ρ en c onbekend)`,
      };
    }
    if (input.stud) inhomogeneousIgnored = true;

    if (material.rdFixed !== null) {
      // Folies staan in de database met Rd = 0: thermisch verwaarloosbaar.
      if (material.rdFixed === 0) {
        neglected.push(material.name);
        continue;
      }
      dyn.push({ kind: "resistance", name: material.name, r: material.rdFixed });
      continue;
    }
    const lambda = resolvedLambdas[index]!.lambda;
    if (lambda === null || lambda <= 0) {
      neglected.push(material.name);
      continue;
    }
    if (!(input.thickness > 0)) continue;
    if (material.c == null || !(material.c > 0)) {
      return { ok: false, reason: `niet te berekenen: c ontbreekt voor ${material.name}` };
    }
    if (material.rho == null || !(material.rho > 0)) {
      return { ok: false, reason: `niet te berekenen: ρ ontbreekt voor ${material.name}` };
    }
    dyn.push({
      kind: "mass",
      name: material.name,
      d: input.thickness / 1000,
      lambda,
      rho: material.rho,
      c: material.c,
    });
  }

  if (dyn.length === 0) {
    return { ok: false, reason: "niet te berekenen: geen lagen" };
  }

  return {
    ok: true,
    props: dynamicPropertiesOfLayers(dyn, rSi, rSe, periodS),
    inhomogeneousIgnored,
    neglectedLayers: neglected,
  };
}
