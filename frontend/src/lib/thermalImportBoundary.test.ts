/**
 * Thermal-import: de projectconstructie krijgt het grenstype waarmee de
 * import-U wordt berekend (review vervolg 4, O-2026-11-28-01). Zonder dat veld
 * vielen latere herberekeningen terug op "onbekend = buiten" en kreeg een
 * woningscheidende wand een andere U dan bij de import.
 */
import { describe, expect, it } from "vitest";

import type { ProjectConstruction } from "../components/modeller/types";
import { projectConstructionBoundaryType, resolveConstruction } from "./constructionCatalogue";
import { calculateRc } from "./rcCalculation";
import { type CatalogEntry, importCatalogToProjectConstructions } from "./thermalImport";

/** Woningscheidende wand: KZS | spouw | KZS, aan een naburig gebouw. */
function entry(usedFor: CatalogEntry["used_for"]): CatalogEntry {
  return {
    id: "cat-ws",
    description: "Woningscheidende wand",
    layers: [
      { material: "kalkzandsteen", thickness_mm: 100, lambda: 1.0 },
      { material: "kalkzandsteen", thickness_mm: 100, lambda: 1.0 },
    ],
    used_for: usedFor,
    total_area_m2: 10,
    surface_count: 1,
  } as CatalogEntry;
}

function importOne(e: CatalogEntry): ProjectConstruction {
  const created: ProjectConstruction[] = [];
  importCatalogToProjectConstructions([e], (data) => {
    const id = `proj-${created.length + 1}`;
    created.push({ ...data, id } as ProjectConstruction);
    return id;
  });
  return created[0]!;
}

describe("thermal-import: grenstype op de projectconstructie", () => {
  it("uniform gebruik: grenstype overgenomen, U gelijk aan de import-U", () => {
    const pc = importOne(entry([["adjacent_building", "wall"]]));
    expect(pc.boundaryType).toBe("adjacent_building");
    expect(projectConstructionBoundaryType(pc)).toBe("adjacent_building");
    const importU = Math.round(
      calculateRc(pc.layers, pc.verticalPosition, "adjacent_building").uValue * 1000,
    ) / 1000;
    expect(resolveConstruction(pc.id, [], [pc])?.uValue).toBe(importU);
  });

  it("gemengd gebruik blijft onbekend", () => {
    const pc = importOne(
      entry([
        ["exterior", "wall"],
        ["adjacent_room", "wall"],
      ]),
    );
    expect(pc.boundaryType).toBeUndefined();
  });
});
