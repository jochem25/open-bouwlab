import { describe, expect, it } from "vitest";

import type { Project } from "../types";
import type { IfcImportOrigin } from "../types/ifcImport";
import { DEFAULT_ISSO53_BUILDING, DEFAULT_ISSO53_ROOM } from "../types/projectV2";
import { buildIfcImportChecklist } from "./ifcImportChecklist";
import { nextBuildingHeight, reductionZ, reductionZByRoom, withImportedInfiltration } from "./ifcInfiltration";
import type { ThermalImportFile } from "./thermalImport";

type Compass = "N" | "NE" | "E" | "SE" | "S" | "SW" | "W" | "NW";

describe("reductionZ (ISSO 53 tabel 4.4)", () => {
  const cases: [string, Partial<Record<Compass, number>>, number][] = [
    ["geen gevel", {}, 1],
    ["één gevel", { N: 10 }, 1],
    ["hoekruimte", { N: 10, E: 8 }, 1],
    ["twee schuin", { N: 10, SE: 8 }, 1],
    ["tegenover elkaar", { W: 3, E: 3 }, 0.5],
    ["tegenover elkaar, schuin gedraaid", { SW: 3, NE: 3 }, 0.5],
    ["drie gevels", { N: 10, E: 8, S: 10 }, 0.7],
    ["smalle strook telt niet als gevel", { N: 10, E: 8, S: 0.5 }, 1],
    ["tegenover elkaar met een strook ertussen", { N: 10, S: 10, E: 0.5 }, 0.7],
  ];
  it.each(cases)("%s", (_naam, areas, z) => {
    expect(reductionZ(new Map(Object.entries(areas) as [Compass, number][]))).toBe(z);
  });
});

const wall = (id: string, room_a: string, room_b: string, compass?: Compass, extra = {}) => ({
  id, room_a, room_b, orientation: "wall" as const, compass, gross_area_m2: 10, layers: [], ...extra,
});

const file = (): ThermalImportFile => ({
  version: "1.2",
  source: "ifc",
  exported_at: "2026-12-26T12:00:00Z",
  rooms: [
    { id: "gang", name: "gang", type: "heated" },
    { id: "kamer", name: "kamer", type: "heated" },
    { id: "kast", name: "kast", type: "heated" },
    { id: "berging", name: "berging", type: "unheated" },
    { id: "buiten", name: "buiten", type: "outside" },
  ] as ThermalImportFile["rooms"],
  constructions: [
    wall("1", "gang", "buiten", "W"),
    wall("2", "buiten", "gang", "E"),
    wall("3", "gang", "kamer", "N"),
    wall("4", "kamer", "buiten", "N"),
    wall("5", "kamer", "berging", "S"),
    wall("6", "kamer", "buiten", "S", { orientation: "roof" }),
    wall("7", "kast", "buiten"),
    wall("8", "berging", "buiten", "W"),
    wall("9", "berging", "buiten", "E"),
  ],
});

describe("reductionZByRoom", () => {
  it("telt alleen buitenwanden van verwarmde ruimten, aan beide kanten van het vlak", () => {
    expect(reductionZByRoom(file())).toEqual({ gang: 0.5, kamer: 1, kast: 1 });
  });
});

describe("nextBuildingHeight", () => {
  it.each([
    ["leeg veld neemt het model over", null, undefined, 5.1, 5.1],
    ["ongewijzigde vorige importwaarde volgt het model", 4.8, 4.8, 5.1, 5.1],
    ["eigen waarde blijft staan", 9, 4.8, 5.1, 9],
    ["model zegt niets: niets wijzigen", 9, 4.8, undefined, 9],
    ["model zonder hoogte wist de waarde uit het vorige model", 5.1, 5.1, undefined, null],
    ["nul is een waarde", 0, undefined, 5.1, 0],
    ["model 0 (alleen begane grond)", null, undefined, 0, 0],
  ])("%s", (_naam, current, previous, imported, expected) => {
    expect(nextBuildingHeight(current, previous, imported)).toBe(expected);
  });
});

describe("withImportedInfiltration (normwissel 51 naar 53)", () => {
  const rooms = { gang: { ...DEFAULT_ISSO53_ROOM, personen: 2 }, nieuw: DEFAULT_ISSO53_ROOM };
  it("neemt hoogte en z uit de import mee", () => {
    const r = withImportedInfiltration(DEFAULT_ISSO53_BUILDING, rooms, { building_height_m: 6.5, z: { gang: 0.5, weg: 0.7 } });
    expect(r.building.buildingHeight).toBe(6.5);
    expect(r.rooms).toEqual({ gang: { ...rooms.gang, infiltrationReductionZ: 0.5 }, nieuw: DEFAULT_ISSO53_ROOM });
  });
  it("laat alles staan zonder import", () => {
    expect(withImportedInfiltration(DEFAULT_ISSO53_BUILDING, rooms, undefined)).toEqual({ building: DEFAULT_ISSO53_BUILDING, rooms });
  });
});

describe("checklist infiltratie", () => {
  const project = {
    rooms: [{ id: "gang", name: "gang", function: "hallway", constructions: [] }],
    ventilation: {}, climate: {}, building: {},
  } as unknown as Project;
  const origin = (height?: number): IfcImportOrigin => ({
    ifc_filename: "m.ifc", engine_name: "e", engine_version: "1", imported_at: "", rooms_count: 1,
    approved_room_ids: ["gang"],
    infiltration: {
      ...(height != null ? { building_height_m: height, building_height_source: "KBA_Gebouw.gebouwhoogte_m" } : {}),
      z: { gang: 0.5 },
    },
  });
  const items = (o: IfcImportOrigin, buildingHeight: number | null, z = 0.5) =>
    buildIfcImportChecklist(project, o, [], {
      building: { ...DEFAULT_ISSO53_BUILDING, buildingHeight },
      rooms: { gang: { ...DEFAULT_ISSO53_ROOM, infiltrationReductionZ: z } },
    }).filter((i) => i.id.startsWith("infiltratie"));

  it("noemt overgenomen hoogte en z met de bron", () => {
    const [hoogte, z] = items(origin(6.52), 6.52);
    expect(hoogte.tekst).toContain("6,52 m");
    expect(hoogte.tekst).toContain("KBA_Gebouw.gebouwhoogte_m");
    expect(z.details).toEqual(["gang: z = 0,5"]);
  });
  it("noemt het verschil als de eigen waarde blijft staan", () => {
    const [hoogte] = items(origin(6.52), 9);
    expect(hoogte.tekst).toContain("6,52 m");
    expect(hoogte.tekst).toContain("9 m");
  });
  it("meldt een ontbrekende hoogte", () => {
    expect(items(origin(), null)[0]).toMatchObject({
      id: "infiltratie-hoogte", severity: "ontbreekt", link: "/warmteverlies/instellingen",
    });
  });
  it("zwijgt over een z die de gebruiker heeft aangepast, en buiten ISSO 53", () => {
    expect(items(origin(5), 5, 1).map((i) => i.id)).toEqual(["infiltratie-hoogte"]);
    expect(buildIfcImportChecklist(project, origin(5)).some((i) => i.id.startsWith("infiltratie"))).toBe(false);
  });
});
