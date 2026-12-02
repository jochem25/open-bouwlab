/**
 * Glaser (stationair, extreme maand) versus jaarbalans (NEN-EN-ISO 13788,
 * bepalend): geen tegenstrijdig signaal zonder uitleg (besluit Jochem
 * 02-12-2026, O-2026-11-28-01 vervolg 4 punt 2).
 */
import { describe, expect, it } from "vitest";

import { CONSTRUCTION_CATALOGUE } from "./constructionCatalogue";
import { calculateGlaser, GLASER_DEFAULTS } from "./glaserCalculation";
import { glaserBalanceNote, MOISTURE_PRESENT_THRESHOLD_G_M2 } from "./glaserBalanceNote";
import {
  calculateYearlyMoistureForBoundary,
  type YearlyMoistureResult,
} from "./yearlyMoistureCalculation";

const { thetaI, thetaE, rhI, rhE } = GLASER_DEFAULTS;

function moisture(over: Partial<YearlyMoistureResult>): YearlyMoistureResult {
  return {
    months: [],
    maxMa: 0,
    wetDays: 0,
    hasRisk: false,
    driesOut: true,
    planeInnerLayer: "",
    planeOuterLayer: "",
    planePosition: 0,
    internal: { mode: "constant", thetaI, rhI } as YearlyMoistureResult["internal"],
    ...over,
  };
}

describe("glaserBalanceNote: relatie en toon", () => {
  it("Glaser condensatie, jaarbalans droog: uitleg, geen rood", () => {
    const n = glaserBalanceNote(true, moisture({}), thetaE, rhE);
    expect(n.relation).toBe("glaser-only");
    expect(n.tone).toBe("warn");
    expect(n.text).toContain("stationaire toets op een extreme maand");
    expect(n.text).toContain("Geen tegenstrijdigheid");
    expect(n.text).toContain("jaarbalans is bepalend");
  });

  it("Glaser condensatie, jaarbalans tijdelijk vocht dat uitdroogt", () => {
    const n = glaserBalanceNote(true, moisture({ maxMa: 12.3, wetDays: 60 }), thetaE, rhE);
    expect(n.relation).toBe("glaser-balance-dries");
    expect(n.tone).toBe("warn");
    expect(n.text).toContain("12.3 g/m²");
  });

  it("Glaser condensatie, jaarbalans schimmelrisico: rood", () => {
    const n = glaserBalanceNote(
      true,
      moisture({ maxMa: 40, wetDays: 200, hasRisk: true, driesOut: false }),
      thetaE,
      rhE,
    );
    expect(n.relation).toBe("both-risk");
    expect(n.tone).toBe("bad");
  });

  it("uitdrogen volgt uit driesOut, niet uit het aantal dagen (review vervolg 4)", () => {
    const notDry = glaserBalanceNote(
      true,
      moisture({ maxMa: 8, wetDays: 60, driesOut: false }),
      thetaE,
      rhE,
    );
    expect(notDry.text).toContain("niet volledig uitdroogt");
    const risk = glaserBalanceNote(
      true,
      moisture({ maxMa: 30, wetDays: 120, hasRisk: true, driesOut: true }),
      thetaE,
      rhE,
    );
    expect(risk.text).toContain("schimmelrisico");
    expect(risk.text).toContain("volledig uitdroogt");
    expect(risk.text).not.toContain("ophoping");
  });

  it("Glaser droog, jaarbalans vocht: uitleg welke bepalend is", () => {
    const n = glaserBalanceNote(false, moisture({ maxMa: 5, wetDays: 30 }), thetaE, rhE);
    expect(n.relation).toBe("balance-only");
    expect(n.text).toContain("bepalend");
  });

  it("geen jaarbalans (grenst niet aan buitenlucht)", () => {
    expect(glaserBalanceNote(true, null, thetaE, rhE).relation).toBe("no-balance");
    expect(glaserBalanceNote(false, null, thetaE, rhE).tone).toBe("ok");
  });
});

describe("catalogus: Glaser-badge alleen rood als de jaarbalans het bevestigt", () => {
  for (const entry of CONSTRUCTION_CATALOGUE.filter((e) => e.layers?.length)) {
    it(entry.id, () => {
      const layers = entry.layers ?? [];
      const glaser = calculateGlaser({
        layers,
        position: entry.verticalPosition,
        boundaryType: entry.boundaryType,
        thetaI,
        thetaE,
        rhI,
        rhE,
      });
      const year = calculateYearlyMoistureForBoundary(
        entry.boundaryType ?? "exterior",
        layers,
        entry.verticalPosition,
        thetaI,
        rhI,
      );
      const n = glaserBalanceNote(glaser.hasCondensation, year, thetaE, rhE);

      expect(n.text).toContain("stationaire toets op een extreme maand");
      if (n.tone === "bad") {
        expect(glaser.hasCondensation && year?.hasRisk).toBe(true);
      }
      if (glaser.hasCondensation && year && year.maxMa <= MOISTURE_PRESENT_THRESHOLD_G_M2) {
        expect(n.relation).toBe("glaser-only");
      }
    });
  }

  it("plat-dak-nieuwbouw: Glaser condensatie, jaarbalans droog -> uitleg", () => {
    const entry = CONSTRUCTION_CATALOGUE.find((e) => e.id === "plat-dak-nieuwbouw");
    expect(entry).toBeDefined();
    const layers = entry?.layers ?? [];
    const glaser = calculateGlaser({
      layers,
      position: "ceiling",
      boundaryType: "exterior",
      thetaI,
      thetaE,
      rhI,
      rhE,
    });
    const year = calculateYearlyMoistureForBoundary("exterior", layers, "ceiling", thetaI, rhI);
    const n = glaserBalanceNote(glaser.hasCondensation, year, thetaE, rhE);
    expect(glaser.hasCondensation).toBe(true);
    expect(n.relation).toBe("glaser-only");
  });
});
