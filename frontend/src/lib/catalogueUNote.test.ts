import { describe, expect, it } from "vitest";

import {
  CATALOGUE_U_NOTE,
  CATALOGUE_U_TOLERANCE,
  catalogueLayerU,
  uDiffers,
} from "./catalogueUNote";
import { CONSTRUCTION_CATALOGUE } from "./constructionCatalogue";

describe("catalogus-U melding (O-2026-11-28-01, besluit punt 3)", () => {
  it("de tekst zegt dat de catalogus-U vast is en kan afwijken van de Rc-calculator", () => {
    expect(CATALOGUE_U_NOTE).toMatch(/vaste waarde/);
    expect(CATALOGUE_U_NOTE).toMatch(/niet uit de lagen/);
    expect(CATALOGUE_U_NOTE).toMatch(/Rc-calculator/);
  });

  it("zonder lagen geen lagen-U", () => {
    expect(catalogueLayerU({ layers: [], verticalPosition: "wall" })).toBeNull();
    expect(catalogueLayerU({ layers: undefined, verticalPosition: "wall" })).toBeNull();
  });

  it("onbekend materiaal geeft null of een eindig getal, nooit een fout", () => {
    const u = catalogueLayerU({
      layers: [{ materialId: "bestaat-niet", thickness: 100 }],
      verticalPosition: "wall",
    });
    expect(u === null || Number.isFinite(u)).toBe(true);
  });

  it("afronding op 2 decimalen telt niet als verschil", () => {
    expect(uDiffers(0.19, 0.1949)).toBe(false);
    expect(uDiffers(0.19, 0.19 + CATALOGUE_U_TOLERANCE)).toBe(true);
    expect(uDiffers(0.19, null)).toBe(false);
  });

  it("elke ingebouwde catalogusopbouw met lagen levert een lagen-U", () => {
    const withLayers = CONSTRUCTION_CATALOGUE.filter((e) => (e.layers?.length ?? 0) > 0);
    expect(withLayers.length).toBeGreaterThan(0);
    for (const entry of withLayers) {
      const u = catalogueLayerU(entry);
      expect(u, entry.id).not.toBeNull();
      expect(u as number, entry.id).toBeGreaterThan(0);
    }
  });
});
