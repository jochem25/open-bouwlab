/**
 * Lambda per laag (besluit planner msg_7fe52b0a2763 punt 2 en besluit Jochem
 * 02-12-2026 msg_df7ce9a9ef39, O-2026-11-28-01).
 *
 * Regel en bronlabel staan in `layerLambda.params.json`. Kort: bij een
 * constructie die grenst aan buiten, grond of onverwarmde ruimte rekenen lagen
 * aan de buitenzijde van de buitenste isolatielaag of spouw met `lambdaWet`
 * (lambda_nat, NTA 8800 bijlage E "overige toepassingen"), de rest met
 * `lambda` ("droog binnenmilieu"). Tussen verwarmde ruimten overal `lambda`.
 * Laagvolgorde binnen -> buiten (laag 0 = binnenzijde).
 *
 * Per laag kan de gebruiker de regel overrulen met `lambdaMode` ("nat" of
 * "droog"; ontbrekend of "auto" = de regel). Besluit Jochem 02-12-2026
 * msg_49309d90d4ca punt 5.
 *
 * Een plek voor de keuze, zodat Rc/U, Glaser, jaarbalans en de dynamische
 * berekening dezelfde rekenwaarde gebruiken.
 */

import params from "./layerLambda.params.json";
import type { BoundaryType } from "../types/project";
import { getMaterialById, type Material, type MaterialCategory } from "./materialsDatabase";

/** Welke rekenwaarde een laag krijgt. */
export type LambdaCondition =
  /** binnenzijde of geen isolatie/spouw: lambda (droog binnenmilieu) */
  | "binnen"
  /** buitenzijde: lambda_nat (overige toepassingen) */
  | "buiten"
  /** buitenzijde, maar lambda_nat ontbreekt: lambda gebruikt en gemeld */
  | "buiten-zonder-nat"
  /** lambda-override van de gebruiker of import */
  | "override"
  /** handmatig nat gekozen (lambdaMode "nat") */
  | "handmatig-nat"
  /** handmatig droog gekozen (lambdaMode "droog") */
  | "handmatig-droog";

/** Keuze per laag: automatisch (regel, standaard), nat (lambda_nat) of droog (lambda). */
export type LambdaMode = "auto" | "nat" | "droog";

export const LAMBDA_MODES: readonly LambdaMode[] = ["auto", "nat", "droog"];

export const LAMBDA_MODE_LABELS: Record<LambdaMode, string> = {
  auto: "automatisch",
  nat: "nat",
  droog: "droog",
};

/** Minimale laagvorm (compatibel met LayerInput en CatalogueLayer). */
export interface LambdaLayerInput {
  materialId: string;
  lambdaOverride?: number;
  /** Handmatige keuze nat/droog; ontbrekend = "auto". */
  lambdaMode?: LambdaMode;
  stud?: { materialId: string };
}

export interface LayerLambda {
  /** Gebruikte lambda van het laagmateriaal; null = geen lambda (folie/spouw/onbekend). */
  lambda: number | null;
  /** Gebruikte lambda van het stijlmateriaal (alleen bij stud). */
  studLambda: number | null;
  condition: LambdaCondition;
  /** Wat de regel zonder handmatige keuze zou geven (gelijk aan condition bij "auto"). */
  autoCondition: Exclude<LambdaCondition, "handmatig-nat" | "handmatig-droog">;
  /** True bij handmatig droog waar de regel lambda_nat geeft (onderschatting warmteverlies). */
  warning?: boolean;
}

export interface LayerLambdaResult {
  layers: LayerLambda[];
  /** Index van de buitenste isolatielaag of spouw; -1 = geen. */
  boundaryIndex: number;
  /** True als lambda_nat aan de buitenzijde geldt (grenstype buiten/grond/onverwarmd of onbekend). */
  wetApplies: boolean;
  /** Meldingen (lambda_nat ontbreekt, grenstype onbekend, handmatig nat/droog, waarschuwingen). */
  notes: string[];
  /** Waarschuwingen (ook in notes): handmatig droog waar de regel lambda_nat geeft. */
  warnings: string[];
}

const BOUNDARY_CATEGORIES: ReadonlySet<MaterialCategory> = new Set(
  params.regels[0]!.grenscategorieen as MaterialCategory[],
);

const NO_MISSING_WET_NOTE_CATEGORIES: ReadonlySet<MaterialCategory> = new Set(
  params.regels[2]!.geen_melding_categorieen as MaterialCategory[],
);

const WET_BOUNDARY_TYPES: ReadonlySet<BoundaryType> = new Set(
  params.regels[1]!.grenstypen as BoundaryType[],
);

/** Melding als het grenstype onbekend is en lambda_nat toch is toegepast. */
export const UNKNOWN_BOUNDARY_NOTE =
  "Grenstype onbekend: lagen aan de buitenzijde van de isolatie gerekend met lambda_nat, " +
  "alsof de constructie grenst aan buiten, grond of onverwarmde ruimte";

/** Bronlabel van de regel, voor weergave in rapport en Help. */
export const LAYER_LAMBDA_SOURCE: string = params.regels[0]!.bron;

/**
 * True als lambda_nat aan de buitenzijde geldt voor dit grenstype. Onbekend
 * grenstype: ja (zelfde aanname als Rse = 0,04 in de Rc-berekening).
 */
export function wetLambdaApplies(boundaryType: BoundaryType | undefined): boolean {
  return boundaryType === undefined || WET_BOUNDARY_TYPES.has(boundaryType);
}

/** True als het materiaal isolatie of een spouw is (grens voor de regel). */
export function isBoundaryMaterial(material: Material | undefined): boolean {
  return material !== undefined && BOUNDARY_CATEGORIES.has(material.category);
}

/** Index van de buitenste isolatielaag of spouw (laagvolgorde binnen -> buiten). */
export function outerBoundaryIndex(layers: readonly LambdaLayerInput[]): number {
  for (let i = layers.length - 1; i >= 0; i--) {
    if (isBoundaryMaterial(getMaterialById(layers[i]!.materialId))) return i;
  }
  return -1;
}

interface Pick {
  lambda: number | null;
  /** lambda_nat gevraagd maar niet bekend: droge lambda gebruikt. */
  missingWet: boolean;
}

function pick(material: Material | undefined, wet: boolean): Pick {
  if (!material) return { lambda: null, missingWet: false };
  // Vaste Rd (spouw, folie) wint in de R-berekening; lambda doet dan niet mee.
  if (!wet || material.lambda === null || material.rdFixed !== null) {
    return { lambda: material.lambda, missingWet: false };
  }
  if (material.lambdaWet !== null && material.lambdaWet > 0) {
    return { lambda: material.lambdaWet, missingWet: false };
  }
  return { lambda: material.lambda, missingWet: true };
}

/** True als een ontbrekende lambda_nat gemeld moet worden (niet bij folies/membranen). */
function notifyMissingWet(material: Material): boolean {
  return !NO_MISSING_WET_NOTE_CATEGORIES.has(material.category);
}

/** Melding per laag met een handmatige keuze. */
export function manualModeNote(index: number, name: string, mode: "nat" | "droog"): string {
  return `Laag ${index + 1} (${name}): handmatig ${mode} gekozen`;
}

const LAMBDA_REPORT_SUFFIX: Record<LambdaCondition, string> = {
  binnen: "",
  buiten: " (nat)",
  "buiten-zonder-nat": "",
  override: "",
  "handmatig-nat": " (nat, handmatig)",
  "handmatig-droog": " (droog, handmatig)",
};

/**
 * Achtervoegsel bij lambda in een rapporttabel. Een handmatige keuze per laag
 * is altijd zichtbaar (besluit msg_49309d90d4ca punt 5).
 */
export function lambdaReportSuffix(condition: LambdaCondition | undefined): string {
  return condition ? LAMBDA_REPORT_SUFFIX[condition] : "";
}

/** Begin van elke waarschuwing in notes (uitvoer en rapport tonen die opvallend). */
export const LAMBDA_WARNING_PREFIX = "Waarschuwing:";

/** True als een melding uit resolveLayerLambdas een waarschuwing is. */
export function isLambdaWarning(note: string): boolean {
  return note.startsWith(LAMBDA_WARNING_PREFIX);
}

/** Waarschuwing bij handmatig droog waar de regel lambda_nat geeft. */
export function manualDryWarning(index: number, name: string, wet: number, dry: number): string {
  return (
    `${LAMBDA_WARNING_PREFIX} laag ${index + 1} (${name}) handmatig droog gerekend ` +
    `(lambda ${dry}); ` +
    `automatisch zou lambda_nat ${wet} gelden. Risico: warmteverlies onderschat`
  );
}

/**
 * Bepaal per laag de rekenwaarde lambda volgens de regel uit de params.
 *
 * @param boundaryType grenstype van de constructie; weglaten = onbekend.
 */
export function resolveLayerLambdas(
  layers: readonly LambdaLayerInput[],
  boundaryType?: BoundaryType,
): LayerLambdaResult {
  const boundaryIndex = outerBoundaryIndex(layers);
  const wetApplies = wetLambdaApplies(boundaryType);
  const notes: string[] = [];
  const warnings: string[] = [];
  const noted = new Set<string>();
  let anyAutoOutside = false;

  // where: waarom lambda_nat gevraagd werd (automatisch buiten, of handmatig nat
  // op een willekeurige laag; review vervolg 4: de tekst zei altijd "buitenzijde").
  const noteMissing = (
    m: Material | undefined,
    missing: boolean,
    where = "aan de buitenzijde",
  ): void => {
    if (missing && m && notifyMissingWet(m) && !noted.has(m.id)) {
      noted.add(m.id);
      notes.push(
        `${m.name}: geen lambda_nat bekend (geen bron); ${where} gerekend ` +
          `met de droge lambda ${m.lambda}`,
      );
    }
  };

  const result = layers.map((input, i): LayerLambda => {
    const outside = wetApplies && boundaryIndex >= 0 && i > boundaryIndex;
    const mode: LambdaMode = input.lambdaMode ?? "auto";
    const hasOverride = input.lambdaOverride !== undefined;
    const material = getMaterialById(input.materialId);
    const studMaterial = input.stud ? getMaterialById(input.stud.materialId) : undefined;

    // Wat de regel geeft (automatisch).
    const autoMain = pick(material, outside);
    const autoStud = input.stud ? pick(studMaterial, outside) : { lambda: null, missingWet: false };
    let autoCondition: LayerLambda["autoCondition"] = "binnen";
    if (hasOverride) autoCondition = "override";
    else if (outside) autoCondition = autoMain.missingWet ? "buiten-zonder-nat" : "buiten";

    if (hasOverride) {
      if (outside) anyAutoOutside = true;
      // lambdaOverride (import) wint altijd; een handmatige keuze heeft dan geen
      // effect. Melden, anders suggereert de keuzelijst een effect (review vervolg 4).
      if (mode !== "auto") {
        notes.push(
          `Laag ${i + 1} (${material?.name ?? input.materialId}): lambda uit de import ` +
            `(${input.lambdaOverride}) gaat voor; handmatig ${mode} niet toegepast`,
        );
      }
      noteMissing(studMaterial, mode === "auto" && autoStud.missingWet);
      return {
        lambda: input.lambdaOverride ?? null,
        studLambda: autoStud.lambda,
        condition: "override",
        autoCondition,
      };
    }

    if (mode === "auto") {
      if (outside) anyAutoOutside = true;
      noteMissing(material, autoMain.missingWet);
      noteMissing(studMaterial, autoStud.missingWet);
      return {
        lambda: autoMain.lambda,
        studLambda: autoStud.lambda,
        condition: autoCondition,
        autoCondition,
      };
    }

    // Handmatige keuze.
    const wet = mode === "nat";
    const main = pick(material, wet);
    const stud = input.stud ? pick(studMaterial, wet) : { lambda: null, missingWet: false };
    const name = material?.name ?? input.materialId;
    let warned = false;
    notes.push(manualModeNote(i, name, mode));
    if (wet) {
      noteMissing(material, main.missingWet, "bij handmatig nat");
      noteMissing(studMaterial, stud.missingWet, "bij handmatig nat");
    } else if (
      autoCondition === "buiten" &&
      ((autoMain.lambda ?? 0) > (main.lambda ?? 0) || (autoStud.lambda ?? 0) > (stud.lambda ?? 0))
    ) {
      const w = manualDryWarning(i, name, autoMain.lambda ?? 0, main.lambda ?? 0);
      warnings.push(w);
      notes.push(w);
      warned = true;
    }
    return {
      lambda: main.lambda,
      studLambda: stud.lambda,
      condition: wet ? "handmatig-nat" : "handmatig-droog",
      autoCondition,
      ...(warned ? { warning: true } : {}),
    };
  });

  if (boundaryType === undefined && anyAutoOutside) {
    notes.push(UNKNOWN_BOUNDARY_NOTE);
  }

  return { layers: result, boundaryIndex, wetApplies, notes, warnings };
}

/** Alle grenstypen (Record dwingt volledigheid af bij een nieuw grenstype). */
const KNOWN_BOUNDARY_TYPES: Record<BoundaryType, true> = {
  exterior: true,
  unheated_space: true,
  adjacent_room: true,
  adjacent_building: true,
  ground: true,
  water: true,
};

/**
 * Het grenstype als alle opgegeven waarden gelijk en geldig zijn, anders
 * undefined (onbekend). Voor geimporteerde constructies met meerdere
 * toepassingen (used_for).
 */
export function uniformBoundaryType(values: readonly string[]): BoundaryType | undefined {
  const first = values[0];
  if (first === undefined || !(first in KNOWN_BOUNDARY_TYPES)) return undefined;
  return values.every((v) => v === first) ? (first as BoundaryType) : undefined;
}
