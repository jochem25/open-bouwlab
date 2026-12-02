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

  it("aantal materialen in de database blijft 168 (wijzig bewust; +bitumineuze dampremmer alu msg_49309d90d4ca)", () => {
    expect(MATERIALS_DATABASE.length).toBe(168);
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

  it("heeft c voor precies 127 materialen (120 uit de toets + 7 nieuwe varianten)", () => {
    expect(withC.length).toBe(127);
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

/**
 * Stap B (VOORSTEL, O-2026-11-28-01): lambda-correcties met bron per materiaal.
 * NTA 8800:2025+C1:2026 bijlage E eerst (metselwerk E.14/E.16/E.17), anders de
 * materiaaltoets van 04-11-2026 (norm/fabrikant).
 */
describe("MATERIALS_DATABASE - lambda-correcties met bron (stap B)", () => {
  const byId = (id: string) => MATERIALS_DATABASE.find((m) => m.id === id);

  it("13 materialen volgen NTA 8800 bijlage E, 34 de materiaaltoets", () => {
    const nta = MATERIALS_DATABASE.filter((m) => m.lambdaSource?.bron.startsWith("NTA 8800"));
    const toets = MATERIALS_DATABASE.filter((m) => m.lambdaSource?.bron.startsWith("toets 04-11"));
    expect(nta.length).toBe(13);
    expect(toets.length).toBe(34);
  });

  it("bijlage E: lambda = droog binnenmilieu, lambda_nat = overige toepassingen (afgerond)", () => {
    const cases: ReadonlyArray<readonly [string, number, number]> = [
      ["metselwerk-kalkzandsteen", 1.0, 1.75], // E.16, klasse 1850 (DB-rho 1900)
      ["metselwerk-b4-gevelklinkers", 0.7, 1.16], // E.14 metselwerk, 1800
      ["beton-cellenbeton-500", 0.145, 0.155], // E.17: 0,141/0,153 naar boven afgerond
      ["beton-cellenbeton-700", 0.195, 0.22], // E.17: 0,195/0,211
    ];
    for (const [id, l, ln] of cases) {
      expect(byId(id)?.lambda, id).toBe(l);
      expect(byId(id)?.lambdaWet, id).toBe(ln);
      expect(byId(id)?.lambdaSource?.betrouwbaarheid, id).toBe("norm");
    }
  });

  it("buiten bijlage E (cellenbeton 1000, beton in situ) blijft de toetswaarde", () => {
    expect(byId("beton-cellenbeton-1000")?.lambda).toBe(0.29);
    expect(byId("beton-beton-gewapend")?.lambda).toBe(2.5);
  });
});
