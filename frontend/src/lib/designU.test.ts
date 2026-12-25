import { describe, expect, it } from "vitest";

import type { Project } from "../types";
import type { IfcImportOrigin } from "../types/ifcImport";
import {
  catalogDesignUDifferences,
  catalogEntryUValue,
  designUDifferences,
  designUText,
  type DesignUValue,
} from "./designU";
import { buildIfcImportChecklist } from "./ifcImportChecklist";
import type { CatalogEntry } from "./thermalImport";

const design = (u_value: number): DesignUValue => ({
  u_value,
  source: "KBA_Bouwfysica.u_w_m2k",
  surface_count: 3,
});

const entry = (material: string, designU: number, lambda?: number): CatalogEntry => ({
  id: "cat-1",
  description: "Gevel",
  layers: [{ material, thickness_mm: 200, ...(lambda ? { lambda } : {}) }],
  used_for: [["exterior", "wall"]],
  total_area_m2: 10,
  surface_count: 3,
  design_u_values: [design(designU)],
});

describe("ontwerp-U naast de berekende U", () => {
  it("meldt pas boven 10 %, naar beide kanten", () => {
    for (const [u, meldingen] of [
      [0.22, 0],
      [0.18, 0],
      [0.221, 1],
      [0.179, 1],
    ] as const) {
      expect(designUDifferences("Gevel", u, [design(0.2)]), String(u)).toHaveLength(meldingen);
    }
  });

  it("zonder berekende of ontwerp-U is er niets te toetsen", () => {
    expect(designUDifferences("Gevel", null, [design(0.2)])).toEqual([]);
    expect(designUDifferences("Gevel", 0, [design(0.2)])).toEqual([]);
    expect(designUDifferences("Gevel", 0.5, undefined)).toEqual([]);
  });

  it("rekent de U uit de lagen; een open materiaal geeft geen U en geen melding", () => {
    // R = 0,2/0,04 + 0,13 + 0,04 = 5,17 -> U = 0,193
    expect(catalogEntryUValue(entry("isolatie x", 0.2, 0.04))).toBeCloseTo(0.193, 3);
    expect(catalogDesignUDifferences([entry("isolatie x", 0.2, 0.04)])).toEqual([]);
    expect(catalogDesignUDifferences([entry("isolatie x", 0.15, 0.04)])).toHaveLength(1);
    expect(catalogEntryUValue(entry("volstrekt onbekend spul", 0.2))).toBeNull();
    expect(catalogDesignUDifferences([entry("volstrekt onbekend spul", 0.2)])).toEqual([]);
  });

  it("een U van de gebruiker gaat voor op de lagen", () => {
    const user = new Map([["cat-1", 0.15]]);
    expect(catalogDesignUDifferences([entry("isolatie x", 0.15, 0.04)], user)).toEqual([]);
  });

  it("de tekst noemt beide waarden, richting en herkomst", () => {
    const [d] = designUDifferences("Gevel", 0.25, [design(0.2)]);
    expect(designUText(d!)).toBe(
      "Gevel: berekende U 0,25 is 25 % hoger dan de ontwerp-U 0,20 uit het model (3 vlakken, KBA_Bouwfysica.u_w_m2k)",
    );
  });
});

describe("checklist na overname", () => {
  const items = (u: number, designs: Record<string, DesignUValue[]>) => {
    const ce = { id: "r-g1", description: "Gevel", area: 10, u_value: u, catalog_ref: "cat-1" };
    const project = {
      rooms: [{ id: "r", name: "r", function: "toilet", constructions: [ce, { ...ce, id: "r-g2" }] }],
      ventilation: { system_type: "system_c" },
      building: {},
      climate: {},
    } as unknown as Project;
    const origin = {
      approved_room_ids: ["r"],
      room_function_sources: {},
      design_u_values: designs,
    } as unknown as IfcImportOrigin;
    return buildIfcImportChecklist(project, origin).filter((i) => i.id === "u-ontwerp");
  };

  it("telt een opbouw een keer en verdwijnt als de U klopt", () => {
    const [item] = items(0.3, { "cat-1": [design(0.2)] });
    expect(item?.aantal).toBe(1);
    expect(item?.details?.[0]).toContain("50 % hoger");
    expect(items(0.2, { "cat-1": [design(0.2)] })).toEqual([]);
    expect(items(0.3, {})).toEqual([]);
  });
});
