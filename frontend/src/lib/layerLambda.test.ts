import { describe, expect, it } from "vitest";

import { calculateRc } from "./rcCalculation";
import {
  CONSTRUCTION_CATALOGUE,
  projectConstructionBoundaryType,
} from "./constructionCatalogue";
import {
  LAYER_LAMBDA_SOURCE,
  type LambdaLayerInput,
  UNKNOWN_BOUNDARY_NOTE,
  manualDryWarning,
  manualModeNote,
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

  it.each(["exterior", "ground", "unheated_space", "water"] as const)(
    "%s: buitenzijde rekent met lambda_nat",
    (boundary) => {
      const r = resolveLayerLambdas(SPOUWMUUR, boundary);
      expect(r.wetApplies).toBe(true);
      expect(r.layers[4]).toMatchObject({ lambda: klinker.lambdaWet, condition: "buiten" });
      expect(r.notes).toEqual([]);
    },
  );

  it.each(["adjacent_room", "adjacent_building"] as const)(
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

describe("water rekent nat, gelijk aan grond (msg_49309d90d4ca punt 2)", () => {
  it("water en grond geven dezelfde lambda per laag", () => {
    const water = resolveLayerLambdas(SPOUWMUUR, "water");
    const ground = resolveLayerLambdas(SPOUWMUUR, "ground");
    expect(water.layers).toEqual(ground.layers);
    expect(wetLambdaApplies("water")).toBe(true);
  });
});

describe("folies en membranen: geen melding over lambda_nat (msg_49309d90d4ca punt 4)", () => {
  it("bitumen aan de buitenzijde: droge lambda, geen melding", () => {
    const layers = [
      { materialId: "beton-beton-gewapend", thickness: 200 },
      { materialId: "isolatie-kunststof-pir-alu-bekleed", thickness: 140 },
      { materialId: "folie-overig-bitumen-sbs", thickness: 5 },
    ];
    const bitumen = getMaterialById("folie-overig-bitumen-sbs")!;
    expect(bitumen.category).toBe("folie");
    const r = resolveLayerLambdas(layers, "exterior");
    expect(r.layers[2]).toMatchObject({ lambda: bitumen.lambda, condition: "buiten-zonder-nat" });
    expect(r.notes).toEqual([]);
  });

  it("niet-folie zonder lambda_nat houdt de melding (gipskarton naast EPDM)", () => {
    const layers = [
      { materialId: "isolatie-kunststof-pir", thickness: 100 },
      { materialId: "plaatmateriaal-gipskartonplaat", thickness: 12.5 },
      { materialId: "folie-overig-epdm", thickness: 2 },
    ];
    const r = resolveLayerLambdas(layers, "exterior");
    expect(r.notes).toHaveLength(1);
    expect(r.notes[0]).toMatch(/^Gipskartonplaat: geen lambda_nat bekend/);
  });

  it("geen catalogusopbouw meldt nog een folie zonder lambda_nat", () => {
    const folieNames = MATERIALS_DATABASE.filter((m) => m.category === "folie").map((m) => m.name);
    for (const e of CONSTRUCTION_CATALOGUE) {
      if (!e.layers?.length) continue;
      const notes = calculateRc(e.layers, e.verticalPosition, e.boundaryType).lambdaNotes ?? [];
      const wrong = notes.filter((n) => folieNames.some((f) => n.startsWith(`${f}:`)));
      expect(wrong, e.id).toEqual([]);
    }
  });
});

describe("nat/droog per laag (msg_49309d90d4ca punt 5)", () => {
  const klinker = getMaterialById("metselwerk-b4-gevelklinkers")!;
  const kzs = getMaterialById("metselwerk-kalkzandsteen")!;
  const withMode = (i: number, mode: "auto" | "nat" | "droog"): LambdaLayerInput[] =>
    SPOUWMUUR.map((l, j) => (j === i ? { ...l, lambdaMode: mode } : l));

  it("automatisch (expliciet of ontbrekend) = huidige uitkomst voor elke catalogusopbouw", () => {
    for (const e of CONSTRUCTION_CATALOGUE) {
      if (!e.layers?.length) continue;
      const auto = e.layers.map((l) => ({ ...l, lambdaMode: "auto" as const }));
      const a = calculateRc(auto, e.verticalPosition, e.boundaryType);
      const b = calculateRc(e.layers, e.verticalPosition, e.boundaryType);
      expect(a.rc, e.id).toBe(b.rc);
      expect(a.lambdaNotes, e.id).toEqual(b.lambdaNotes);
    }
  });

  it("handmatig droog op het buitenblad: droge lambda, melding en waarschuwing", () => {
    const r = resolveLayerLambdas(withMode(4, "droog"), "exterior");
    expect(r.layers[4]).toMatchObject({
      lambda: klinker.lambda,
      condition: "handmatig-droog",
      autoCondition: "buiten",
    });
    const warning = manualDryWarning(4, klinker.name, klinker.lambdaWet!, klinker.lambda!);
    expect(r.notes).toEqual([manualModeNote(4, klinker.name, "droog"), warning]);
    expect(r.warnings).toEqual([warning]);
    expect(warning).toMatch(/onderschat/);

    const auto = calculateRc(SPOUWMUUR, "wall", "exterior");
    const droog = calculateRc(withMode(4, "droog"), "wall", "exterior");
    expect(droog.rc).toBeGreaterThan(auto.rc);
    expect(droog.uValue).toBeLessThan(auto.uValue);
    expect(droog.layers[4]!.lambdaCondition).toBe("handmatig-droog");
  });

  it("handmatig nat op het binnenblad: lambda_nat, melding, geen waarschuwing", () => {
    const r = resolveLayerLambdas(withMode(1, "nat"), "exterior");
    expect(r.layers[1]).toMatchObject({
      lambda: kzs.lambdaWet,
      condition: "handmatig-nat",
      autoCondition: "binnen",
    });
    expect(r.notes).toEqual([manualModeNote(1, kzs.name, "nat")]);
    expect(r.warnings).toEqual([]);
    const auto = calculateRc(SPOUWMUUR, "wall", "exterior");
    const nat = calculateRc(withMode(1, "nat"), "wall", "exterior");
    expect(nat.rc).toBeLessThan(auto.rc);
  });

  it("handmatig nat ook tussen verwarmde ruimten (keuze wint van de grenstype-regel)", () => {
    const r = resolveLayerLambdas(withMode(4, "nat"), "adjacent_room");
    expect(r.layers[4]).toMatchObject({ lambda: klinker.lambdaWet, condition: "handmatig-nat" });
  });

  it("handmatig droog binnen de isolatie: melding, geen waarschuwing", () => {
    const r = resolveLayerLambdas(withMode(1, "droog"), "exterior");
    expect(r.layers[1]!.lambda).toBe(kzs.lambda);
    expect(r.warnings).toEqual([]);
    expect(r.notes).toEqual([manualModeNote(1, kzs.name, "droog")]);
  });

  it("handmatig nat zonder lambda_nat: droge lambda en de bestaande melding", () => {
    const layers: LambdaLayerInput[] = [
      { materialId: "plaatmateriaal-gipskartonplaat", lambdaMode: "nat" },
      { materialId: "isolatie-kunststof-pir" },
    ];
    const r = resolveLayerLambdas(layers, "exterior");
    expect(r.layers[0]!.lambda).toBe(getMaterialById("plaatmateriaal-gipskartonplaat")!.lambda);
    expect(r.notes).toHaveLength(2);
    expect(r.notes[1]).toMatch(/geen lambda_nat bekend/);
    // Binnenlaag, handmatig nat: de melding noemt niet de buitenzijde (review vervolg 4).
    expect(r.notes[1]).toMatch(/bij handmatig nat gerekend/);
    expect(r.notes[1]).not.toMatch(/buitenzijde/);
  });

  it("lambda-override wint van de handmatige keuze", () => {
    const layers = [
      ...SPOUWMUUR.slice(0, 4),
      { ...SPOUWMUUR[4]!, lambdaOverride: 0.9, lambdaMode: "droog" as const },
    ];
    const r = resolveLayerLambdas(layers, "exterior");
    expect(r.layers[4]).toMatchObject({ lambda: 0.9, condition: "override" });
    expect(r.warnings).toEqual([]);
    // De keuze heeft geen effect; dat wordt gemeld (review vervolg 4).
    const skipped = "import (0.9) gaat voor; handmatig droog niet toegepast";
    expect(r.notes.some((n) => n.startsWith("Laag 5 (") && n.includes(skipped))).toBe(true);
  });

  it("grenstype onbekend: alleen gemeld als een automatische laag aan de buitenzijde ligt", () => {
    expect(resolveLayerLambdas(withMode(4, "droog")).notes).not.toContain(UNKNOWN_BOUNDARY_NOTE);
    expect(resolveLayerLambdas(SPOUWMUUR).notes).toContain(UNKNOWN_BOUNDARY_NOTE);
  });
});

describe("projectconstructie: eigen grenstype (msg_49309d90d4ca punt 3)", () => {
  it("eigen veld wint, anders de catalogusbron, anders onbekend", () => {
    expect(
      projectConstructionBoundaryType({
        boundaryType: "ground",
        catalogueSourceId: "binnenwand-licht",
      }),
    ).toBe("ground");
    expect(projectConstructionBoundaryType({ catalogueSourceId: "binnenwand-licht" })).toBe(
      "adjacent_room",
    );
    expect(projectConstructionBoundaryType({})).toBeUndefined();
  });
});
