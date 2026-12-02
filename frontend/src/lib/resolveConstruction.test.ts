/**
 * resolveConstruction en toCatalogueLayers nemen alle rekenvelden van een laag
 * mee, ook lambdaOverride en lambdaMode (besluit Jochem 02-12-2026,
 * O-2026-11-28-01 vervolg 4 punt 3: bestaande fout, lambdaOverride ontbrak in
 * resolveConstruction en bij 'Opslaan als projectconstructie').
 */
import { describe, expect, it } from "vitest";

import type { ProjectConstruction } from "../components/modeller/types";
import {
  type CatalogueLayer,
  resolveConstruction,
  toCatalogueLayers,
} from "./constructionCatalogue";
import { calculateRc } from "./rcCalculation";

/** Materiaal dat niet in de database staat: rekent alleen via lambdaOverride. */
const UNKNOWN_MATERIAL = "ifc-import-onbekend-materiaal";
const OVERRIDE_LAMBDA = 0.035;

function pc(layers: CatalogueLayer[]): ProjectConstruction {
  return {
    id: "proj-test",
    name: "test",
    category: "wanden",
    materialType: "masonry",
    verticalPosition: "wall",
    boundaryType: "exterior",
    layers,
  };
}

function roundU(u: number): number {
  return Math.round(u * 1000) / 1000;
}

describe("toCatalogueLayers", () => {
  it("kopieert materiaal, dikte, lambdaOverride, lambdaMode en stud", () => {
    const stud = { materialId: "hout-naaldhout", width: 38, spacing: 600 };
    const [out] = toCatalogueLayers([
      {
        materialId: UNKNOWN_MATERIAL,
        thickness: 100,
        lambdaOverride: OVERRIDE_LAMBDA,
        lambdaMode: "droog",
        stud,
      },
    ]);
    expect(out).toEqual({
      materialId: UNKNOWN_MATERIAL,
      thickness: 100,
      lambdaOverride: OVERRIDE_LAMBDA,
      lambdaMode: "droog",
      stud,
    });
  });
});

describe("resolveConstruction: projectconstructie rekent met alle laagvelden", () => {
  it("lambdaOverride telt mee in de U (materiaal zonder database-match)", () => {
    const layers: CatalogueLayer[] = [
      { materialId: "metselwerk-kalkzandsteen", thickness: 100 },
      { materialId: UNKNOWN_MATERIAL, thickness: 100, lambdaOverride: OVERRIDE_LAMBDA },
      { materialId: "metselwerk-b4-gevelklinkers", thickness: 100 },
    ];
    const resolved = resolveConstruction("proj-test", [], [pc(layers)]);
    const withOverride = roundU(calculateRc(layers, "wall", "exterior").uValue);
    const withoutOverride = roundU(
      calculateRc(
        layers.map(({ lambdaOverride: _drop, ...rest }) => rest),
        "wall",
        "exterior",
      ).uValue,
    );

    expect(withOverride).not.toBe(withoutOverride);
    expect(resolved?.uValue).toBe(withOverride);
  });

  it("lambdaMode droog op de buitenste laag telt mee in de U", () => {
    const auto: CatalogueLayer[] = [
      { materialId: "afwerking-stucwerk-gips", thickness: 10 },
      { materialId: "metselwerk-kalkzandsteen", thickness: 100 },
      { materialId: "isolatie-kunststof-pir", thickness: 110 },
      { materialId: "spouw-spouw-niet-gevent-rd-0-17", thickness: 40 },
      { materialId: "metselwerk-b4-gevelklinkers", thickness: 100 },
    ];
    const dry = auto.map((l, i) =>
      i === auto.length - 1 ? { ...l, lambdaMode: "droog" as const } : l,
    );
    const uAuto = roundU(calculateRc(auto, "wall", "exterior").uValue);
    const uDry = roundU(calculateRc(dry, "wall", "exterior").uValue);

    expect(uDry).not.toBe(uAuto);
    expect(resolveConstruction("proj-test", [], [pc(dry)])?.uValue).toBe(uDry);
  });
});
