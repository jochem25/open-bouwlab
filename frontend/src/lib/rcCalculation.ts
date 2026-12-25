/**
 * Rc/U-waarde berekening volgens NTA 8800:2025+C1:2026 bijlage C.1.2, de
 * Nederlandse implementatie van NEN-EN-ISO 6946:2017. ISSO 51 par. 2.4 wijst
 * deze methode aan.
 *
 * - enkelvoudige constructies: formule C.3;
 * - samengestelde constructies (stijlen): formule C.4 met weegfactor a' uit
 *   tabel C.1;
 * - bevestigingsmiddelen: toeslag ΔU_fa (8.11/8.12), alleen als die meer dan
 *   3 % van U_T bedraagt.
 *
 * Pure functies — geen side-effects, geen state.
 */

import type { VerticalPosition } from "../types";

import { calculateFastenerCorrection } from "./fastenerCorrection";
import { getMaterialById, type Material } from "./materialsDatabase";

// ---------- Oppervlakteweerstanden (NEN-EN-ISO 6946) ----------

/** Binnenoppervlakteweerstand Rsi [m²·K/W] per constructiepositie. */
const R_SI: Record<VerticalPosition, number> = {
  wall: 0.13,
  ceiling: 0.10,
  floor: 0.17,
};

/** Buitenoppervlakteweerstand Rse [m²·K/W]. */
const R_SE = 0.04;

/**
 * Oppervlakteweerstanden Rsi/Rse [m²·K/W] die `calculateRc` voor een
 * constructiepositie gebruikt. Ook gebruikt door de dynamische berekening
 * (`dynamicThermal.ts`), zodat beide met dezelfde waarden rekenen.
 */
export function surfaceResistances(position: VerticalPosition): { rSi: number; rSe: number } {
  return { rSi: R_SI[position], rSe: R_SE };
}

/** Aantal decimalen waarop U-waarden in de UI en opslag worden afgerond. */
const UVALUE_DECIMALS = 3;

/**
 * Rond een U-waarde af op 3 decimalen (W/(m²·K)). Single source of truth —
 * voorheen stond `Math.round(x * 1000) / 1000` verspreid door de codebase.
 */
export function roundUValue(value: number): number {
  const factor = 10 ** UVALUE_DECIMALS;
  return Math.round(value * factor) / factor;
}

// ---------- Bbl minimale Rc-eisen (nieuwbouw) ----------

/** Minimale Rc [m²·K/W] per constructiepositie (Bbl art. 4.152, nieuwbouw). */
export const RC_MIN_BOUWBESLUIT: Record<VerticalPosition, number> = {
  wall: 4.7,
  ceiling: 6.3,
  floor: 3.7,
};

/**
 * Toets Rc aan een eis met één decimaal: Rc wordt eerst op één decimaal
 * afgerond, dus 4,65 voldoet aan 4,7 (NTA 8800 C.1.2, opmerking 4 e.v.).
 */
export function meetsRcRequirement(rc: number, rcMin: number): boolean {
  // Eerst op 2 decimalen (de Rc is een eindresultaat op 2 decimalen).
  return Math.round(Math.round(rc * 100) / 10) / 10 >= rcMin;
}

// ---------- Types ----------

/** Stijl/keper configuratie voor een samengestelde laag (NTA 8800 C.1.2). */
export interface StudConfig {
  /** Materiaal-ID van de stijl (bijv. "hout-naaldhout"). */
  materialId: string;
  /** Breedte stijl loodrecht op de laag [mm]. */
  width: number;
  /** Hart-op-hart afstand [mm]. */
  spacing: number;
}

/** Bevestigingsmiddelen door een isolatielaag (NTA 8800 8.2.2.2.2.3). */
export interface FastenerConfig {
  /** Lambda bevestigingsmiddel [W/(m·K)]. Staal=50, RVS=17, kunststof<1. */
  lambdaFastener: number;
  /** Doorsnede-oppervlak per bevestigingsmiddel [mm²]. */
  crossSection: number;
  /** Aantal per m². */
  countPerM2: number;
  /** Lengte door isolatielaag [mm]. */
  penetrationDepth: number;
}

export interface LayerInput {
  materialId: string;
  /** Laagdikte in mm. */
  thickness: number;
  /** Optionele handmatige lambda-override [W/(m·K)]. */
  lambdaOverride?: number;
  /** Stijlen/kepers in deze laag (ISO 6946 inhomogene laag). */
  stud?: StudConfig;
  /** Bevestigingsmiddelen door deze laag. */
  fastener?: FastenerConfig;
}

/**
 * Kopieer lagen naar rekeninvoer met ALLE velden die de U-waarde bepalen.
 * Gebruik deze functie overal waar lagen worden overgenomen: een vergeten
 * `lambdaOverride` maakte van U 0,26 een U van 5,88.
 */
export function toLayerInputs(layers: readonly LayerInput[]): LayerInput[] {
  return layers.map((l) => ({
    materialId: l.materialId,
    thickness: l.thickness,
    ...(l.lambdaOverride !== undefined ? { lambdaOverride: l.lambdaOverride } : {}),
    ...(l.stud ? { stud: { ...l.stud } } : {}),
    ...(l.fastener ? { fastener: { ...l.fastener } } : {}),
  }));
}

/**
 * Ander materiaal in een laag kiezen. De lambda-override hoort bij het oude
 * (geïmporteerde) materiaal en vervalt; anders staat het nieuwe materiaal
 * naast een R die met de oude lambda is berekend.
 */
export function withMaterial<T extends LayerInput>(layer: T, materialId: string): T {
  const { lambdaOverride: _oud, ...rest } = layer;
  return { ...rest, materialId } as T;
}

export interface LayerResult {
  name: string;
  thickness: number;
  lambda: number | null;
  /** Thermische weerstand van deze laag [m²·K/W] (homogeen of effectief). */
  r: number;
  /** Effectieve R na inhomogeen-correctie [m²·K/W]. Alleen bij stud. */
  rEffective?: number;
  /** Fractioneel oppervlak stijl [-]. Alleen bij stud. */
  studFraction?: number;
}

export interface RcResult {
  layers: LayerResult[];
  /** Binnenoppervlakteweerstand [m²·K/W]. */
  rSi: number;
  /** Buitenoppervlakteweerstand [m²·K/W]. */
  rSe: number;
  /** Constructieweerstand Rc = Σ R_lagen [m²·K/W]. */
  rc: number;
  /** Totale weerstand R_totaal = Rsi + Rc + Rse [m²·K/W]. */
  rTotal: number;
  /** U-waarde = 1 / R_totaal [W/(m²·K)]. */
  uValue: number;
  /** Bovengrens R'_T [m²·K/W] — alleen bij inhomogene lagen. */
  rUpper?: number;
  /** Ondergrens R''_T [m²·K/W]. */
  rLower?: number;
  /** Ratio R'_T / R''_T — moet < 1.5 zijn (ISO 6946 §6.7.2). */
  ratio?: number;
  /** Weegfactor a' uit NTA 8800 tabel C.1; alleen bij inhomogene lagen. */
  weightFactor?: number;
  /**
   * Toeslag bevestigingsmiddelen ΔU_fa [W/(m²·K)]. Zit al in `uValue`,
   * `rTotal` en `rc` wanneer `deltaUfApplied` waar is.
   */
  deltaUf?: number;
  /** ΔU_fa is meer dan 3 % van U_T en telt dus mee. */
  deltaUfApplied?: boolean;
  /** Invoerfouten; de uitkomst is dan een veilige (ongunstige) benadering. */
  errors?: string[];
}

// ---------- Helpers ----------

/** ΔU telt alleen mee boven dit deel van U_T (NTA 8800 C.1.2 / 8.2.2.2.2). */
const DELTA_U_THRESHOLD = 0.03;
/** RT' mag tot deze factor boven RT'' liggen voordat a' > 0 (tabel C.1). */
const UPPER_LOWER_THRESHOLD = 1.05;
/** Minimale dikte [mm] van een thermisch afschermende isolatielaag (tabel C.1). */
const SHIELD_MIN_THICKNESS = 20;
/** Bovengrens dikte [mm] voor "eenzijdig afgeschermd" metaal (tabel C.1). */
const SHIELD_METAL_MAX_THICKNESS = 30;
/** Lambda-grenzen van het doorbrekende materiaal (tabel C.1). */
const LAMBDA_WOOD_MIN = 0.15;
const LAMBDA_STONE_MIN = 0.3;
/** Vanaf deze lambda geldt het doorbrekende materiaal als metaal. */
const LAMBDA_METAL_MIN = 10;
/** Tot deze lambda telt een laag zonder isolatie-categorie als isolatie. */
const LAMBDA_INSULATION_MAX = 0.1;

/** Is deze laag een isolatielaag? */
function isInsulation(input: LayerInput): boolean {
  const material = getMaterialById(input.materialId);
  if (material?.category.startsWith("isolatie")) return true;
  if (material && material.rdFixed !== null) return false;
  const lambda = input.lambdaOverride ?? material?.lambda;
  return lambda != null && lambda > 0 && lambda <= LAMBDA_INSULATION_MAX;
}

/**
 * Aandeel stijl in de laag [-]. Bij een onmogelijke h.o.h.-maat (0, negatief
 * of kleiner dan de stijl) telt de hele laag als stijl: ongunstig, nooit
 * NaN of U = 0. De fout staat in `RcResult.errors`.
 */
function studFraction(stud: StudConfig): number {
  if (!(stud.width > 0)) return 0;
  if (!(stud.spacing > stud.width)) return 1;
  return stud.width / stud.spacing;
}

function validateLayers(layers: readonly LayerInput[]): string[] {
  const errors: string[] = [];
  layers.forEach((l, i) => {
    if (l.thickness < 0 || !Number.isFinite(l.thickness)) {
      errors.push(`Laag ${i + 1}: dikte moet 0 mm of meer zijn.`);
    }
    if (l.stud && !(l.stud.width > 0 && l.stud.spacing > l.stud.width)) {
      errors.push(
        `Laag ${i + 1}: h.o.h.-afstand moet groter zijn dan de stijlbreedte, en de stijlbreedte groter dan 0 mm.`,
      );
    }
  });
  return errors;
}

/** Dikste aangrenzende, niet-doorbroken isolatielaag [mm]; 0 als die er niet is. */
function shieldThickness(inputs: readonly LayerInput[], index: number): number {
  return Math.max(
    0,
    ...[inputs[index - 1], inputs[index + 1]]
      .filter((l): l is LayerInput => l !== undefined && !l.stud && isInsulation(l))
      .map((l) => l.thickness),
  );
}

/**
 * Weegfactor a' volgens NTA 8800 tabel C.1. Bij meer doorbroken lagen telt
 * de ongunstigste (laagste) waarde.
 */
function weightFactor(
  inputs: readonly LayerInput[],
  rUpper: number,
  rLower: number,
): number {
  if (rUpper <= UPPER_LOWER_THRESHOLD * rLower) return 0;
  const perLayer = inputs.map((input, i) => {
    if (!input.stud || !isInsulation(input)) return 1;
    const lambda = getMaterialById(input.stud.materialId)?.lambda ?? 0;
    const shield = shieldThickness(inputs, i);
    if (shield <= SHIELD_MIN_THICKNESS) {
      if (lambda > LAMBDA_STONE_MIN) return 0;
      if (lambda > LAMBDA_WOOD_MIN) return 0.5;
      return 1;
    }
    if (lambda >= LAMBDA_METAL_MIN && shield <= SHIELD_METAL_MAX_THICKNESS) {
      return 0.5;
    }
    return 1;
  });
  return Math.min(1, ...perLayer);
}

/** Som van ΔU_fa over alle lagen met bevestigingsmiddelen [W/(m²·K)]. */
function fastenerSurcharge(
  inputs: readonly LayerInput[],
  rTotalHomogeneous: number,
): number {
  return inputs.reduce((sum, input) => {
    if (!input.fastener) return sum;
    const material = getMaterialById(input.materialId);
    const r1 = material
      ? layerResistance(material, input.thickness, input.lambdaOverride)
      : fallbackResistance(input.thickness, input.lambdaOverride);
    return (
      sum +
      calculateFastenerCorrection(input.fastener, input.thickness, r1, rTotalHomogeneous)
    );
  }, 0);
}

/** Bereken R-waarde voor één homogene laag wanneer een database-match bestaat. */
function layerResistance(
  material: Material,
  thicknessMm: number,
  lambdaOverride?: number,
): number {
  // Spouwen/folies met vaste Rd-waarde (database wint van override)
  if (material.rdFixed !== null) {
    return material.rdFixed;
  }

  const lambda = lambdaOverride ?? material.lambda;
  if (lambda === null || lambda <= 0) return 0;

  // d in meters
  const dMeters = Math.max(0, thicknessMm) / 1000;
  return dMeters / lambda;
}

/**
 * Bereken R-waarde voor een laag waarvan het materiaal NIET in de database
 * staat. Gebruikt uitsluitend `lambdaOverride` — als die ontbreekt of ≤ 0
 * retourneert de functie 0 (de laag draagt dan niets bij).
 *
 * Deze fallback is bedoeld voor geïmporteerde constructies (Revit thermal
 * export) waar de exporter wel een lambda meegeeft maar de material-naam
 * niet gematched kan worden tegen de materialsDatabase.
 */
function fallbackResistance(
  thicknessMm: number,
  lambdaOverride?: number,
): number {
  if (lambdaOverride === undefined || lambdaOverride <= 0) return 0;
  const dMeters = Math.max(0, thicknessMm) / 1000;
  return dMeters / lambdaOverride;
}

// ---------- Berekening ----------

/**
 * Bereken Rc en U-waarde voor een constructie-opbouw volgens NTA 8800 C.1.2.
 *
 * - Homogene lagen: RT = Rsi + Σ(d/λ) + Rse (C.3)
 * - Inhomogene lagen (stud): RT = (a'·RT' + RT'') / (1 + 1,05·a') (C.4)
 * - Bevestigingsmiddelen: UC = 1/RT + ΔU_fa, als ΔU_fa > 3 % van 1/RT (C.2/C.8)
 */
export function calculateRc(
  layers: LayerInput[],
  position: VerticalPosition,
): RcResult {
  const base = calculateUncorrected(layers, position);
  const errors = validateLayers(layers);
  const result: RcResult = errors.length > 0 ? { ...base, errors } : base;

  if (!layers.some((l) => l.fastener)) return result;

  // RT in (8.11) is de homogene som volgens (C.3), zonder thermische bruggen.
  const rHomogeneous = calculateUncorrected(
    layers.map(({ stud: _stud, ...l }) => l),
    position,
  ).rTotal;
  const deltaUf = fastenerSurcharge(layers, rHomogeneous);
  const uT = 1 / base.rTotal;
  if (deltaUf <= DELTA_U_THRESHOLD * uT) {
    return { ...result, deltaUf, deltaUfApplied: false };
  }
  const uValue = uT + deltaUf;
  const rTotal = 1 / uValue;
  return {
    ...result,
    uValue,
    rTotal,
    rc: rTotal - base.rSi - base.rSe,
    deltaUf,
    deltaUfApplied: true,
  };
}

/** Berekening zonder toeslag voor bevestigingsmiddelen. */
function calculateUncorrected(
  layers: LayerInput[],
  position: VerticalPosition,
): RcResult {
  const rSi = R_SI[position];
  const rSe = R_SE;

  const hasInhomogeneous = layers.some((l) => l.stud);

  // Bouw per-laag resultaten op
  const layerResults: LayerResult[] = layers.map((input) => {
    const material = getMaterialById(input.materialId);
    if (!material) {
      // Geen database-match: gebruik de lambdaOverride wanneer die beschikbaar
      // is (bijv. uit een Revit thermal export). Zonder override is R=0 en
      // toont de UI "Onbekend materiaal".
      const rFallback = fallbackResistance(
        input.thickness,
        input.lambdaOverride,
      );
      return {
        name: "Onbekend materiaal",
        thickness: input.thickness,
        lambda:
          input.lambdaOverride !== undefined && input.lambdaOverride > 0
            ? input.lambdaOverride
            : null,
        r: rFallback,
      };
    }

    const lambda = input.lambdaOverride ?? material.lambda;
    const rHomogeneous = layerResistance(material, input.thickness, input.lambdaOverride);

    if (input.stud) {
      const studMaterial = getMaterialById(input.stud.materialId);
      const studLambda = studMaterial?.lambda ?? 0;
      const fStud = studFraction(input.stud);
      const dMeters = Math.max(0, input.thickness) / 1000;

      // R per sectie
      const rInsulation = rHomogeneous;
      const rStud = studLambda > 0 ? dMeters / studLambda : 0;

      // Effectieve R (ondergrens-methode per laag: parallel)
      const rEff =
        rInsulation > 0 && rStud > 0
          ? 1 / ((1 - fStud) / rInsulation + fStud / rStud)
          : rHomogeneous;

      return {
        name: material.name,
        thickness: input.thickness,
        lambda,
        r: rEff,
        rEffective: rEff,
        studFraction: fStud,
      };
    }

    return {
      name: material.name,
      thickness: input.thickness,
      lambda,
      r: rHomogeneous,
    };
  });

  // Als er inhomogene lagen zijn → combined method
  if (hasInhomogeneous) {
    return calculateCombined(layers, layerResults, rSi, rSe);
  }

  // Standaard homogene berekening
  const rc = layerResults.reduce((sum, l) => sum + l.r, 0);
  const rTotal = rSi + rc + rSe;
  const uValue = rTotal > 0 ? 1 / rTotal : 0;

  return {
    layers: layerResults,
    rSi,
    rSe,
    rc,
    rTotal,
    uValue,
  };
}

/**
 * Samengestelde constructies volgens NTA 8800 C.1.2.
 *
 * Stap 1: Identificeer secties (door isolatie / door stijl)
 * Stap 2: Bereken bovengrens R'_T (secties parallel over hele opbouw) (C.5)
 * Stap 3: Bereken ondergrens R''_T (per laag parallel, dan in serie) (C.6/C.7)
 * Stap 4: R_T = (a'·R'_T + R''_T) / (1 + 1,05·a') (C.4), a' uit tabel C.1
 */
function calculateCombined(
  inputs: LayerInput[],
  layerResults: LayerResult[],
  rSi: number,
  rSe: number,
): RcResult {
  // Bepaal fractionele oppervlakken.
  // Vereenvoudiging: we nemen aan dat alle inhomogene lagen dezelfde
  // stijlpositie hebben (typisch HSB: alle stijlen op zelfde h.o.h.).
  // Bij meerdere inhomogene lagen met verschillende stud-config
  // gebruiken we de eerste als referentie voor de secties.
  const firstStud = inputs.find((l) => l.stud)?.stud;
  if (!firstStud) {
    // Geen stijlen → homogeen (zou niet bereikt moeten worden)
    const rc = layerResults.reduce((sum, l) => sum + l.r, 0);
    const rTotal = rSi + rc + rSe;
    return {
      layers: layerResults,
      rSi,
      rSe,
      rc,
      rTotal,
      uValue: rTotal > 0 ? 1 / rTotal : 0,
    };
  }

  // --- Bovengrens R'_T (secties parallel) ---
  // Sectie A = door isolatie, Sectie B = door stijl
  let rTotalA = rSi + rSe; // R door isolatiesectie
  let rTotalB = rSi + rSe; // R door stijlsectie
  let fA = 1.0; // fractie isolatie (wordt overschreven per inhomogene laag)
  let fB = 0.0; // fractie stijl

  // --- Ondergrens R''_T (per laag parallel) ---
  let rLowerSum = rSi + rSe;

  for (let i = 0; i < inputs.length; i++) {
    const input = inputs[i]!;
    const material = getMaterialById(input.materialId);
    if (!material) {
      // Geen database-match — gebruik lambdaOverride voor homogene bijdrage.
      const rFallback = fallbackResistance(
        input.thickness,
        input.lambdaOverride,
      );
      rTotalA += rFallback;
      rTotalB += rFallback;
      rLowerSum += rFallback;
      continue;
    }

    const dMeters = Math.max(0, input.thickness) / 1000;

    if (input.stud) {
      const studMaterial = getMaterialById(input.stud.materialId);
      const studLambda = studMaterial?.lambda ?? 0;

      const fStud = studFraction(input.stud);
      const fIns = 1 - fStud;
      fA = fIns;
      fB = fStud;

      // R per sectie per materiaal
      // Via layerResistance, zodat een spouw met regelwerk zijn vaste Rd houdt.
      const rIns = layerResistance(material, input.thickness, input.lambdaOverride);
      const rStud = studLambda > 0 ? dMeters / studLambda : 0;

      // Bovengrens: voeg per sectie toe
      rTotalA += rIns;
      rTotalB += rStud;

      // Ondergrens: parallelle R voor deze laag
      if (rIns > 0 && rStud > 0) {
        rLowerSum += 1 / (fIns / rIns + fStud / rStud);
      } else {
        rLowerSum += rIns || rStud;
      }
    } else {
      // Homogene laag — zelfde R in alle secties
      const rLayer = layerResistance(material, input.thickness, input.lambdaOverride);
      rTotalA += rLayer;
      rTotalB += rLayer;
      rLowerSum += rLayer;
    }
  }

  // Bovengrens: 1/R'_T = fA/R_T,A + fB/R_T,B
  const rUpper =
    rTotalA > 0 && rTotalB > 0
      ? 1 / (fA / rTotalA + fB / rTotalB)
      : Math.max(rTotalA, rTotalB);

  const rLower = rLowerSum;

  const a = weightFactor(inputs, rUpper, rLower);
  const rTotal = (a * rUpper + rLower) / (1 + 1.05 * a);
  const rc = rTotal - rSi - rSe;
  const uValue = rTotal > 0 ? 1 / rTotal : 0;
  const ratio = rLower > 0 ? rUpper / rLower : 1;

  return {
    layers: layerResults,
    rSi,
    rSe,
    rc,
    rTotal,
    uValue,
    rUpper,
    rLower,
    ratio,
    weightFactor: a,
  };
}
