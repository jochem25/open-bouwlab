import { describe, expect, it } from "vitest";

import { calculateRc } from "./rcCalculation";
import {
  LAYER_LAMBDA_SOURCE,
  UNKNOWN_BOUNDARY_NOTE,
  outerBoundaryIndex,
  resolveLayerLambdas,
  uniformBoundaryType,
  wetLambdaApplies,
} from "./layerLambda";
import { MATERIALS_DATABASE, getMaterialById } from "./materialsDatabase";

const SPOUWMUUR = [
  { materialId: "afwerking-stucwerk-gips", thickness: 10 },
  { materialId: "metselwerk-kalkzandsteen", thickness: 100 },
  { materialId: "isolatie-kunststof-pir", thickness: 110 },
  { materialId: "spouw-spouw-niet-gevent-rd-0-17", thickness: 40 },
  { materialId: "metselwerk-b4-gevelklinkers", thickness: 100 },
];

describe("lambda per laag (msg_7fe52b0a2763 punt 2)", () => {
  it("regel heeft een normatief bronlabel (NTA 8800 bijlage E)", () => {
    expect(LAYER_LAMBDA_SOURCE).toMatch(/^normatief:NTA 8800:2025\+C1:2026 bijlage E/);
  });

  it("spouwmuur: buitenblad lambda_nat, binnenblad lambda", () => {
    const r = resolveLayerLambdas(SPOUWMUUR, "exterior");
    expect(r.boundaryIndex).toBe(3);
    const klinker = getMaterialById("metselwerk-b4-gevelklinkers")!;
    const kzs = getMaterialById("metselwerk-kalkzandsteen")!;
    expect(r.layers[4]).toMatchObject({ lambda: klinker.lambdaWet, condition: "buiten" });
    expect(r.layers[1]).toMatchObject({ lambda: kzs.lambda, condition: "binnen" });
    expect(r.layers[2]!.condition).toBe("binnen");
    expect(r.notes).toEqual([]);
  });

  it("calculateRc rekent het buitenblad met lambda_nat", () => {
    const res = calculateRc(SPOUWMUUR, "wall", "exterior");
    const klinker = getMaterialById("metselwerk-b4-gevelklinkers")!;
    expect(res.layers[4]!.lambda).toBe(klinker.lambdaWet);
    expect(res.layers[4]!.r).toBeCloseTo(0.1 / klinker.lambdaWet!, 10);
    expect(res.layers[4]!.lambdaCondition).toBe("buiten");
  });

  it("zonder isolatie of spouw: alles lambda (binnen)", () => {
    const layers = [
      { materialId: "afwerking-stucwerk-gips", thickness: 10 },
      { materialId: "metselwerk-kalkzandsteen", thickness: 100 },
      { materialId: "afwerking-stucwerk-gips", thickness: 10 },
    ];
    expect(outerBoundaryIndex(layers)).toBe(-1);
    for (const l of resolveLayerLambdas(layers).layers) expect(l.condition).toBe("binnen");
  });

  it("lambda-override wint, ook aan de buitenzijde", () => {
    const layers = [...SPOUWMUUR.slice(0, 4), { ...SPOUWMUUR[4]!, lambdaOverride: 0.9 }];
    const r = resolveLayerLambdas(layers);
    expect(r.layers[4]).toMatchObject({ lambda: 0.9, condition: "override" });
  });

  it("ontbreekt lambda_nat aan de buitenzijde: lambda en een melding", () => {
    const gips = getMaterialById("plaatmateriaal-gipskartonplaat")!;
    expect(gips.lambdaWet).toBeNull();
    const layers = [
      { materialId: "isolatie-kunststof-pir", thickness: 100 },
      { materialId: "plaatmateriaal-gipskartonplaat", thickness: 12.5 },
    ];
    const r = resolveLayerLambdas(layers, "exterior");
    expect(r.layers[1]).toMatchObject({ lambda: gips.lambda, condition: "buiten-zonder-nat" });
    expect(r.notes).toHaveLength(1);
    expect(r.notes[0]).toMatch(/geen lambda_nat bekend \(geen bron\).*droge lambda 0\.25/);
    expect(calculateRc(layers, "wall", "exterior").lambdaNotes).toEqual(r.notes);
  });

  it("lambda_nat is in de database nergens kleiner dan lambda", () => {
    const wrong = MATERIALS_DATABASE.filter(
      (m) => m.lambda !== null && m.lambdaWet !== null && m.lambdaWet < m.lambda,
    );
    expect(wrong.map((m) => `${m.id} ${m.lambda} > ${m.lambdaWet}`)).toEqual([]);
  });
});

describe("lambda per laag: reikwijdte per grenstype (msg_df7ce9a9ef39 punt 1)", () => {
  const klinker = getMaterialById("metselwerk-b4-gevelklinkers")!;

  it.each(["exterior", "ground", "unheated_space"] as const)(
    "%s: buitenzijde rekent met lambda_nat",
    (boundary) => {
      const r = resolveLayerLambdas(SPOUWMUUR, boundary);
      expect(r.wetApplies).toBe(true);
      expect(r.layers[4]).toMatchObject({ lambda: klinker.lambdaWet, condition: "buiten" });
      expect(r.notes).toEqual([]);
    },
  );

  it.each(["adjacent_room", "adjacent_building", "water"] as const)(
    "%s: overal droge lambda, geen meldingen",
    (boundary) => {
      const r = resolveLayerLambdas(SPOUWMUUR, boundary);
      expect(r.wetApplies).toBe(false);
      for (const l of r.layers) expect(l.condition).toBe("binnen");
      expect(r.layers[4]!.lambda).toBe(klinker.lambda);
      expect(r.notes).toEqual([]);
    },
  );

  it("woningscheidende wand (aangrenzend gebouw): beide KZS-bladen droog", () => {
    const layers = [
      { materialId: "afwerking-stucwerk-gips", thickness: 10 },
      { materialId: "metselwerk-kalkzandsteen", thickness: 100 },
      { materialId: "spouw-spouw-niet-gevent-rd-0-17", thickness: 40 },
      { materialId: "metselwerk-kalkzandsteen", thickness: 100 },
      { materialId: "afwerking-stucwerk-gips", thickness: 10 },
    ];
    const kzs = getMaterialById("metselwerk-kalkzandsteen")!;
    const res = calculateRc(layers, "wall", "adjacent_building");
    expect(res.layers[3]!.lambda).toBe(kzs.lambda);
    expect(res.lambdaNotes).toBeUndefined();
  });

  it("grenstype onbekend: lambda_nat toegepast en gemeld", () => {
    const r = resolveLayerLambdas(SPOUWMUUR);
    expect(r.layers[4]!.condition).toBe("buiten");
    expect(r.notes).toEqual([UNKNOWN_BOUNDARY_NOTE]);
    expect(wetLambdaApplies(undefined)).toBe(true);
  });

  it("grenstype onbekend zonder lagen aan de buitenzijde: geen melding", () => {
    const layers = [
      { materialId: "afwerking-stucwerk-gips", thickness: 10 },
      { materialId: "metselwerk-kalkzandsteen", thickness: 100 },
    ];
    expect(resolveLayerLambdas(layers).notes).toEqual([]);
  });

  it("uniformBoundaryType: alleen bij gelijke, geldige waarden", () => {
    expect(uniformBoundaryType(["exterior", "exterior"])).toBe("exterior");
    expect(uniformBoundaryType(["exterior", "ground"])).toBeUndefined();
    expect(uniformBoundaryType([])).toBeUndefined();
    expect(uniformBoundaryType(["onzin"])).toBeUndefined();
  });
});
