import { describe, expect, it } from "vitest";
import { MATERIALS_DATABASE } from "./materialsDatabase";

/**
 * Borgt het externe id-contract voor materialen (zie `ifcMaterialMatcher.ts:96`,
 * dat exact op `Material.id` matcht). Revit-modellen leggen dit id vast per
 * materiaal — een stilzwijgende wijziging (bv. door hernoemen, wat vroeger het
 * afgeleide id veranderde) breekt die koppeling zonder foutmelding.
 */
describe("MATERIALS_DATABASE — id-contract", () => {
  it("heeft voor elk ingebouwd materiaal een expliciet, niet-leeg id", () => {
    for (const material of MATERIALS_DATABASE) {
      expect(material.isBuiltIn).toBe(true);
      expect(typeof material.id).toBe("string");
      expect(material.id.length).toBeGreaterThan(0);
    }
  });

  it("heeft unieke id's over de hele database", () => {
    const ids = MATERIALS_DATABASE.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("houdt bekende id's stabiel (regressie tegen per-ongeluk hernoemen)", () => {
    const sample: ReadonlyArray<readonly [string, string]> = [
      ["isolatie-kunststof-pir", "PIR"],
      ["isolatie-kunststof-eps", "EPS"],
      ["isolatie-kunststof-xps", "XPS"],
      ["hout-naaldhout", "Naaldhout"],
      ["metselwerk-kalkzandsteen", "Kalkzandsteen"],
      ["beton-beton-gewapend", "Beton gewapend"],
      ["metselwerk-baksteen-700-kg-m", "Baksteen 700 kg/m³"],
    ];
    for (const [id, expectedName] of sample) {
      const material = MATERIALS_DATABASE.find((m) => m.id === id);
      expect(material, `id "${id}" niet gevonden in database`).toBeDefined();
      expect(material?.name).toBe(expectedName);
    }
  });

  it("aantal materialen in de database blijft 160 (wijzig bewust, niet per ongeluk)", () => {
    expect(MATERIALS_DATABASE.length).toBe(160);
  });
});

/**
 * Soortelijke warmte c (O-2026-11-28-01 stap A). Bron: materiaaltoets
 * 04-11-2026, tabblad Vergelijking, kolom "c bron", gekoppeld op id.
 * 130 regels in de toets; 120 met c, 10 zonder (blijven null). Alle 130
 * ids uit de toets bestaan in de database.
 */
describe("MATERIALS_DATABASE — soortelijke warmte c", () => {
  const withC = MATERIALS_DATABASE.filter((m) => m.c != null);

  it("heeft c voor precies 120 materialen (alle c-waarden uit de toets van 04-11)", () => {
    expect(withC.length).toBe(120);
  });

  it("alle c-waarden zijn eindig en > 0", () => {
    for (const m of withC) {
      expect(Number.isFinite(m.c), m.id).toBe(true);
      expect(m.c as number, m.id).toBeGreaterThan(0);
    }
  });

  it("heeft een bron (korte naam + betrouwbaarheid) precies als c bekend is", () => {
    const reliabilities = new Set(["norm", "fabrikant", "literatuur", "indicatief"]);
    for (const m of MATERIALS_DATABASE) {
      if (m.c != null) {
        expect(m.cSource, m.id).not.toBeNull();
        expect(m.cSource?.bron.length, m.id).toBeGreaterThan(0);
        expect(reliabilities.has(m.cSource?.betrouwbaarheid ?? ""), m.id).toBe(true);
      } else {
        expect(m.cSource ?? null, m.id).toBeNull();
      }
    }
  });

  it("materialen zonder c in de toets blijven null (geen eigen waarden)", () => {
    const noC = [
      "beton-magnesiet-dekvloer",
      "plaatmateriaal-magnesiumoxideplaat",
      "plaatmateriaal-hpl-trespa",
      "isolatie-kunststof-pe-schuim",
      "isolatie-natuurlijk-kokos",
      "afwerking-acrylaat-pleister",
      "afwerking-silicaat-pleister",
      "afwerking-siliconen-pleister",
      "afwerking-leemstuc",
      "overig-zand-droog",
    ];
    for (const id of noC) {
      const m = MATERIALS_DATABASE.find((x) => x.id === id);
      expect(m, id).toBeDefined();
      expect(m?.c ?? null, id).toBeNull();
    }
  });

  it("steekproef c-waarden gelijk aan de toets", () => {
    const sample: ReadonlyArray<readonly [string, number]> = [
      ["beton-beton-gewapend", 1000],
      ["hout-naaldhout", 1600],
      ["isolatie-kunststof-eps", 1450],
      ["isolatie-mineraal-minerale-wol-platen", 1030],
      ["isolatie-natuurlijk-houtvezelplaat-droog", 2000],
      ["metaal-staal", 450],
      ["plaatmateriaal-gipsvezelplaat-fermacell", 1100],
      ["glas-glas-float", 750],
    ];
    for (const [id, c] of sample) {
      expect(MATERIALS_DATABASE.find((m) => m.id === id)?.c, id).toBe(c);
    }
  });
});
