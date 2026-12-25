/**
 * Rc/U volgens NTA 8800:2025+C1:2026 bijlage C.1.2 (p. 773-776) en de toeslag
 * voor bevestigingsmiddelen volgens 8.2.2.2.2.3 (p. 233-234). Repro's uit
 * review O-2026-12-24-01: C-rc-1 t/m C-rc-7, C-rekenlibs-01, C-invoer-04.
 */
import { describe, expect, it } from "vitest";

import { resolveConstruction } from "./constructionCatalogue";
import { calculateFastenerCorrection, diameterToCrossSection } from "./fastenerCorrection";
import {
  calculateRc,
  meetsRcRequirement,
  toLayerInputs,
  withMaterial,
  type LayerInput,
} from "./rcCalculation";

const HOUT = "hout-naaldhout";
const GLASWOL = "isolatie-mineraal-glaswol";
const OSB = "hout-osb";
const SPOUW = "spouw-spouw-niet-gevent-rd-0-17";
const BAKSTEEN = "metselwerk-baksteen-1800-kg-m";

const stijl = { materialId: HOUT, width: 38, spacing: 600 };
const hsb = (width: number): LayerInput[] => [
  { materialId: OSB, thickness: 12.5 },
  { materialId: GLASWOL, thickness: 140, stud: { ...stijl, width } },
  { materialId: OSB, thickness: 18 },
];

describe("samengestelde constructies: formule C.4 met tabel C.1", () => {
  it("RT' <= 1,05 RT'': a' = 0, RT = RT''", () => {
    const r = calculateRc(hsb(38), "wall");
    expect(r.rUpper! / r.rLower!).toBeLessThanOrEqual(1.05);
    expect(r.weightFactor).toBe(0);
    expect(r.rTotal).toBeCloseTo(r.rLower!, 12);
    expect(r.rc).toBeCloseTo(3.449, 3);
  });

  it("houten stijl zonder thermische afscherming: a' = 0,5", () => {
    const r = calculateRc(hsb(90), "wall");
    expect(r.rUpper! / r.rLower!).toBeGreaterThan(1.05);
    expect(r.weightFactor).toBe(0.5);
    expect(r.rTotal).toBeCloseTo((0.5 * r.rUpper! + r.rLower!) / 1.525, 12);
  });

  it("houten stijl met een doorgaande isolatielaag > 20 mm: a' = 1", () => {
    const layers = hsb(90);
    layers.splice(2, 0, { materialId: GLASWOL, thickness: 40 });
    const r = calculateRc(layers, "wall");
    expect(r.rUpper! / r.rLower!).toBeGreaterThan(1.05);
    expect(r.weightFactor).toBe(1);
  });

  it("een spouw met regelwerk houdt zijn vaste Rd", () => {
    const layers: LayerInput[] = [
      { materialId: OSB, thickness: 18 },
      { materialId: SPOUW, thickness: 38, stud: stijl },
      { materialId: GLASWOL, thickness: 140 },
    ];
    const r = calculateRc(layers, "wall");
    expect(r.rUpper!).toBeGreaterThanOrEqual(r.rLower! - 1e-12);
    const homogeen = calculateRc(layers.map(({ stud: _s, ...l }) => l), "wall");
    expect(Math.abs(r.rc - homogeen.rc)).toBeLessThan(0.05);
  });
});

describe("ongeldige stijl- en laagmaten", () => {
  it.each([
    [38, 0],
    [38, -600],
    [700, 600],
    [100, 50],
  ])("stijl %d h.o.h. %d: eindige, ongunstige U en een foutmelding", (width, spacing) => {
    const r = calculateRc(
      [{ materialId: GLASWOL, thickness: 140, stud: { materialId: HOUT, width, spacing } }],
      "wall",
    );
    expect(Number.isFinite(r.uValue)).toBe(true);
    expect(r.uValue).toBeGreaterThan(0.5);
    expect(r.errors).toHaveLength(1);
  });

  it("negatieve dikte geeft R = 0 en een foutmelding", () => {
    const r = calculateRc([{ materialId: HOUT, thickness: -100 }], "wall");
    expect(r.layers[0]!.r).toBe(0);
    expect(r.errors).toHaveLength(1);
  });

  it("geldige opbouw heeft geen errors", () => {
    expect(calculateRc(hsb(38), "wall").errors).toBeUndefined();
  });
});

describe("bevestigingsmiddelen (8.11), (8.12) en de 3 %-regel", () => {
  const spouwmuur = (countPerM2?: number): LayerInput[] => [
    { materialId: BAKSTEEN, thickness: 100 },
    {
      materialId: GLASWOL,
      thickness: 140,
      ...(countPerM2
        ? {
            fastener: {
              lambdaFastener: 17,
              crossSection: diameterToCrossSection(4),
              countPerM2,
              penetrationDepth: 140,
            },
          }
        : {}),
    },
    { materialId: BAKSTEEN, thickness: 100 },
  ];

  it("ΔU_fa bevat de factor (R1/RT)²", () => {
    const zonder = calculateRc(spouwmuur(), "wall");
    const met = calculateRc(spouwmuur(5), "wall");
    const r1 = zonder.layers[1]!.r;
    const alpha = (0.8 * (5 * 17 * diameterToCrossSection(4) * 1e-6)) / 0.14;
    expect(met.deltaUf).toBeCloseTo(alpha * (r1 / zonder.rTotal) ** 2, 12);
    expect(
      calculateFastenerCorrection(spouwmuur(5)[1]!.fastener!, 140, r1, zonder.rTotal),
    ).toBeCloseTo(met.deltaUf!, 12);
  });

  it("boven 3 % van U zit de toeslag in U, RT en Rc", () => {
    const zonder = calculateRc(spouwmuur(), "wall");
    const met = calculateRc(spouwmuur(8), "wall");
    expect(met.deltaUfApplied).toBe(met.deltaUf! > 0.03 * zonder.uValue);
    expect(met.deltaUfApplied).toBe(true);
    expect(met.uValue).toBeCloseTo(zonder.uValue + met.deltaUf!, 12);
    expect(met.rc).toBeCloseTo(1 / met.uValue - met.rSi - met.rSe, 12);
  });

  it("tot 3 % van U telt de toeslag niet mee", () => {
    const zonder = calculateRc(spouwmuur(), "wall");
    const met = calculateRc(spouwmuur(1), "wall");
    expect(met.deltaUfApplied).toBe(false);
    expect(met.uValue).toBe(zonder.uValue);
  });

  it("de projectbibliotheek rekent met dezelfde U als de Rc-calculator", () => {
    const layers = spouwmuur(8);
    const entry = resolveConstruction("proj-1", [], [
      {
        id: "proj-1",
        name: "Gevel",
        category: "wanden",
        materialType: "masonry",
        verticalPosition: "wall",
        layers: toLayerInputs(layers),
      },
    ]);
    expect(entry!.uValue).toBeCloseTo(calculateRc(layers, "wall").uValue, 3);
  });
});

describe("lambda-override", () => {
  const imported: LayerInput = { materialId: "", thickness: 100, lambdaOverride: 0.04 };

  it("blijft behouden bij kopiëren naar project of rapport", () => {
    expect(calculateRc(toLayerInputs([imported]), "wall").uValue).toBeCloseTo(
      calculateRc([imported], "wall").uValue,
      12,
    );
  });

  it("vervalt bij het kiezen van een ander materiaal", () => {
    const na = calculateRc([withMaterial(imported, HOUT)], "wall");
    const schoon = calculateRc([{ materialId: HOUT, thickness: 100 }], "wall");
    expect(na.rc).toBeCloseTo(schoon.rc, 12);
  });
});

describe("Rc-toets op één decimaal", () => {
  it("4,65 voldoet aan 4,7 en 4,64 niet", () => {
    expect(meetsRcRequirement(4.65, 4.7)).toBe(true);
    expect(meetsRcRequirement(4.7, 4.7)).toBe(true);
    expect(meetsRcRequirement(4.64, 4.7)).toBe(false);
  });
});
