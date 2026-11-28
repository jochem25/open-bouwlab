import { describe, expect, it } from "vitest";

import { calculateDynamic } from "./dynamicThermal";
import { buildDynamicSection } from "./rcReportBuilder";

const WALL = [
  { materialId: "afwerking-stucwerk-gips", thickness: 10 },
  { materialId: "metselwerk-kalkzandsteen", thickness: 100 },
  { materialId: "isolatie-kunststof-pir", thickness: 110 },
  { materialId: "spouw-spouw-niet-gevent-rd-0-17", thickness: 40 },
  { materialId: "metselwerk-b4-gevelklinkers", thickness: 100 },
];

describe("rcReportBuilder - sectie Zomer / dynamisch", () => {
  it("bevat faseverschuiving, f, |Y12| en kappa1 met het indicatief-label", () => {
    const r = calculateDynamic(WALL, "wall");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const section = buildDynamicSection(r);
    const text = JSON.stringify(section);
    expect(section.title).toBe("Zomer / dynamisch (indicatief)");
    expect(text).toContain("norm niet in bezit");
    expect(text).toContain("Rekenkern dynamisch versie 1.0.0");
    expect(text).toContain(`${r.props.timeShift12.toFixed(1)} h`);
    expect(text).toContain(r.props.decrementFactor.toFixed(3));
    expect(text).toContain(`${r.props.y12.toFixed(3)} W/(m²·K)`);
    expect(text).toContain(`${r.props.kappa1.toFixed(1)} kJ/(m²·K)`);
  });

  it("geeft geen oordeel (geen goed/slecht/voldoet/advies)", () => {
    const r = calculateDynamic(WALL, "wall");
    const text = JSON.stringify(buildDynamicSection(r)).toLowerCase();
    for (const word of ["goed", "slecht", "voldoet", "advies", "aanbevolen"]) {
      expect(text).not.toContain(word);
    }
  });

  it("toont de reden als de opbouw niet te berekenen is", () => {
    const r = calculateDynamic([{ materialId: "afwerking-leemstuc", thickness: 15 }], "wall");
    expect(JSON.stringify(buildDynamicSection(r))).toContain("c ontbreekt voor Leemstuc");
  });
});
