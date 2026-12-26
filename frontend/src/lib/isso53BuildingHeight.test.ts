import { describe, expect, it, vi } from "vitest";

import { useProjectStore } from "../store/projectStore";
import type { Project } from "../types";
import { DEFAULT_ISSO53_BUILDING, DEFAULT_ISSO53_ROOM, type Isso53BuildingState } from "../types/projectV2";
import type { Isso53ProjectResult } from "../types/isso53Result";
import { buildIsso53Report } from "./isso53ReportBuilder";

vi.hoisted(() => {
  vi.stubGlobal("document", { documentElement: { setAttribute: () => {} } });
});
// Grafieken vragen een browser (Image, canvas).
vi.mock("./reportCharts", async (original) => ({
  ...(await original<typeof import("./reportCharts")>()),
  rasterizeSvgToPng: async () => ({ data: "", width: 1, height: 1 }),
}));

describe("gebouwhoogte ISSO 53", () => {
  it("een project van voor dit veld opent met een lege hoogte, niet met undefined", () => {
    const { buildingHeight: _weg, ...old } = DEFAULT_ISSO53_BUILDING;
    const { project, setProject } = useProjectStore.getState();
    setProject(project, { norm: "isso53", isso53Building: old as Isso53BuildingState });
    expect(useProjectStore.getState().isso53Building.buildingHeight).toBeNull();
  });

  it.each([
    [null, "niet ingevuld, gerekend met h ≤ 3 m"],
    [5.1, "5.10 m"],
  ])("staat in het rapport: %s", async (buildingHeight, tekst) => {
    const project = useProjectStore.getState().project as Project;
    const result = { rooms: [], summary: new Proxy({}, { get: () => 0 }) } as unknown as Isso53ProjectResult;
    const report = JSON.stringify(
      await buildIsso53Report(project, result, { ...DEFAULT_ISSO53_BUILDING, buildingHeight }, { a: DEFAULT_ISSO53_ROOM }),
    );
    expect(report).toContain(tekst);
  });
});

it("het rapport noemt een verwarmd vlak", async () => {
  const base = useProjectStore.getState().project as Project;
  const vlak = { id: "c1", description: "vloer", area: 10, u_value: 0.2, boundary_type: "ground",
    material_type: "masonry", vertical_position: "floor" } as const;
  const room = { id: "a", name: "A", function: "living_room", floor_area: 10, height: 2.8, heating_system: "radiator_lt",
    constructions: [{ ...vlak, has_embedded_heating: true }] } as unknown as Project["rooms"][number];
  const result = { rooms: [new Proxy({ roomId: "a", roomName: "A" }, { get: (o, k) => Reflect.get(o, k) ?? 0 })],
    summary: new Proxy({}, { get: () => 0 }) } as unknown as Isso53ProjectResult;
  const report = async (p: Project) =>
    JSON.stringify(await buildIsso53Report(p, result, DEFAULT_ISSO53_BUILDING, { a: DEFAULT_ISSO53_ROOM }));
  expect(await report({ ...base, rooms: [room] })).toContain("(verwarmd)");
  expect(await report({ ...base, rooms: [{ ...room, constructions: [vlak] }] })).not.toContain("(verwarmd)");
});
