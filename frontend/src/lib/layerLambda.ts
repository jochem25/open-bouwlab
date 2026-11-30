/**
 * Lambda per laag (besluit planner msg_7fe52b0a2763 punt 2, O-2026-11-28-01).
 *
 * Regel en bronlabel staan in `layerLambda.params.json`. Kort: lagen aan de
 * buitenzijde van de buitenste isolatielaag of spouw rekenen met `lambdaWet`
 * (lambda_nat, NTA 8800 bijlage E "overige toepassingen"), de rest met
 * `lambda` ("droog binnenmilieu"). Laagvolgorde binnen -> buiten.
 *
 * Een plek voor de keuze, zodat Rc/U, Glaser, jaarbalans en de dynamische
 * berekening dezelfde rekenwaarde gebruiken.
 */

import params from "./layerLambda.params.json";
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
  | "override";

/** Minimale laagvorm (compatibel met LayerInput en CatalogueLayer). */
export interface LambdaLayerInput {
  materialId: string;
  lambdaOverride?: number;
  stud?: { materialId: string };
}

export interface LayerLambda {
  /** Gebruikte lambda van het laagmateriaal; null = geen lambda (folie/spouw/onbekend). */
  lambda: number | null;
  /** Gebruikte lambda van het stijlmateriaal (alleen bij stud). */
  studLambda: number | null;
  condition: LambdaCondition;
}

export interface LayerLambdaResult {
  layers: LayerLambda[];
  /** Index van de buitenste isolatielaag of spouw; -1 = geen. */
  boundaryIndex: number;
  /** Meldingen (lambda_nat ontbreekt). */
  notes: string[];
}

const BOUNDARY_CATEGORIES: ReadonlySet<MaterialCategory> = new Set(
  params.regels[0]!.grenscategorieen as MaterialCategory[],
);

/** Bronlabel van de regel, voor weergave in rapport en Help. */
export const LAYER_LAMBDA_SOURCE: string = params.regels[0]!.bron;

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

function pick(
  material: Material | undefined,
  outside: boolean,
): { lambda: number | null; missingWet: boolean } {
  if (!material) return { lambda: null, missingWet: false };
  // Vaste Rd (spouw, folie) wint in de R-berekening; lambda doet dan niet mee.
  if (!outside || material.lambda === null || material.rdFixed !== null) {
    return { lambda: material.lambda, missingWet: false };
  }
  if (material.lambdaWet !== null && material.lambdaWet > 0) {
    return { lambda: material.lambdaWet, missingWet: false };
  }
  return { lambda: material.lambda, missingWet: true };
}

/** Bepaal per laag de rekenwaarde lambda volgens de regel uit de params. */
export function resolveLayerLambdas(layers: readonly LambdaLayerInput[]): LayerLambdaResult {
  const boundaryIndex = outerBoundaryIndex(layers);
  const notes: string[] = [];
  const noted = new Set<string>();

  const result = layers.map((input, i): LayerLambda => {
    const outside = boundaryIndex >= 0 && i > boundaryIndex;
    const material = getMaterialById(input.materialId);
    const main = pick(material, outside);
    const studMaterial = input.stud ? getMaterialById(input.stud.materialId) : undefined;
    const stud = input.stud ? pick(studMaterial, outside) : { lambda: null, missingWet: false };

    const hasOverride = input.lambdaOverride !== undefined;
    for (const [m, missing] of [
      [material, main.missingWet && !hasOverride],
      [studMaterial, stud.missingWet],
    ] as const) {
      if (missing && m && !noted.has(m.id)) {
        noted.add(m.id);
        notes.push(
          `${m.name}: geen lambda_nat bekend; aan de buitenzijde gerekend met lambda ${m.lambda}`,
        );
      }
    }

    if (hasOverride) {
      return { lambda: input.lambdaOverride ?? null, studLambda: stud.lambda, condition: "override" };
    }
    let condition: LambdaCondition = "binnen";
    if (outside) condition = main.missingWet ? "buiten-zonder-nat" : "buiten";
    return { lambda: main.lambda, studLambda: stud.lambda, condition };
  });

  return { layers: result, boundaryIndex, notes };
}
