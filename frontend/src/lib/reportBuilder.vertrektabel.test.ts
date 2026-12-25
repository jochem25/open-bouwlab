import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import type { Project } from "../types/project";
import type { ProjectResult } from "../types/result";
import { buildReportData } from "./reportBuilder";

// Diagrammen vragen een canvas; hier gaat het om de tabel.
vi.mock("./reportCharts", async (original) => {
  const actual = await original<Record<string, unknown>>();
  return { ...actual, rasterizeSvgToPng: async () => "" };
});

const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`../../../tests/fixtures/${name}`, import.meta.url), "utf-8"));

describe("vertrektabel", () => {
  it("is na te rekenen met de uitleg eronder", async () => {
    const project = fixture("portiekwoning.json") as Project;
    const result = fixture("portiekwoning_result.json") as ProjectResult;
    const data = await buildReportData(project, result);
    const sections = data.sections as {
      title: string;
      content: { type: string; text?: string; headers?: string[]; rows?: string[][] }[];
    }[];
    const content = sections.find((s) => s.title === "Vertrekken")!.content;
    const table = content[0]!;
    const column = (row: string[], name: string) =>
      Number(row[table.headers!.indexOf(`${name} [W]`)]);

    expect(table.rows).toHaveLength(result.rooms.length);
    for (const row of table.rows!) {
      const neighbours = column(row, "Φ_buren");
      const total =
        column(row, "Φ_T") - neighbours + column(row, "Φ_i") +
        Math.hypot(column(row, "Φ_vent"), Math.max(neighbours, 0), column(row, "Φ_hu"));
      // Elke kolom is op hele watts afgerond
      expect(Math.abs(Math.max(total, 0) - column(row, "Φ_totaal")), row[0]).toBeLessThan(3);
    }
    expect(content.find((b) => b.type === "paragraph")!.text).toContain("Φ_extra = √(Φ_vent² + Φ_buren² + Φ_hu²)");
  });
});
