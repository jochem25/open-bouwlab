import { describe, expect, it } from "vitest";

import { lambdaReportSuffix } from "./layerLambda";
import { calculateRc } from "./rcCalculation";
import { buildLayersSection } from "./rcReportBuilder";

const WALL = [
  { materialId: "afwerking-stucwerk-gips", thickness: 10 },
  { materialId: "metselwerk-kalkzandsteen", thickness: 100 },
  { materialId: "isolatie-kunststof-pir", thickness: 110 },
  { materialId: "spouw-spouw-niet-gevent-rd-0-17", thickness: 40 },
  { materialId: "metselwerk-b4-gevelklinkers", thickness: 100 },
];

describe("rcReportBuilder - lagentabel, nat/droog per laag (msg_49309d90d4ca punt 5)", () => {
  it("automatisch: buitenblad (nat), geen handmatige meldingen", () => {
    const rcResult = calculateRc(WALL, "wall", "exterior");
    const text = JSON.stringify(buildLayersSection({ rcResult }));
    expect(text).toContain("(nat)");
    expect(text).not.toContain("handmatig gekozen");
    expect(text).not.toContain(", handmatig)");
  });

  it("handmatig droog: achtervoegsel, melding en vette waarschuwing", () => {
    const layers = WALL.map((l, i) => (i === 4 ? { ...l, lambdaMode: "droog" as const } : l));
    const text = JSON.stringify(
      buildLayersSection({ rcResult: calculateRc(layers, "wall", "exterior") }),
    );
    expect(text).toContain("(droog, handmatig)");
    expect(text).toContain("Laag 5 (B4 (Gevelklinkers)): handmatig droog gekozen");
    expect(text).toMatch(/<b>Waarschuwing: laag 5 .*onderschat<\/b>/);
  });

  it("handmatig nat: achtervoegsel en melding, geen waarschuwing", () => {
    const layers = WALL.map((l, i) => (i === 1 ? { ...l, lambdaMode: "nat" as const } : l));
    const text = JSON.stringify(
      buildLayersSection({ rcResult: calculateRc(layers, "wall", "exterior") }),
    );
    expect(text).toContain("(nat, handmatig)");
    expect(text).toContain("handmatig nat gekozen");
    expect(text).not.toContain("Waarschuwing");
  });

  it("achtervoegsels", () => {
    expect(lambdaReportSuffix(undefined)).toBe("");
    expect(lambdaReportSuffix("binnen")).toBe("");
    expect(lambdaReportSuffix("buiten")).toBe(" (nat)");
  });
});
