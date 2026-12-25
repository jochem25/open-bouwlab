import { describe, expect, it } from "vitest";

import fixture from "../../../tests/fixtures/ventilatie-import-v1.json";
import type { Project } from "../types";
import type { IfcImportOrigin } from "../types/ifcImport";
import { buildIfcImportChecklist } from "./ifcImportChecklist";
import { applyIfcVentilation, type IfcVentilationDocument } from "./ifcVentilation";

const doc = (): IfcVentilationDocument => structuredClone(fixture) as IfcVentilationDocument;

const project = (): Project =>
  ({
    rooms: ["room-1", "room-2", "room-3", "room-9"].map((id) => ({
      id,
      name: id,
      function: "living_room",
      floor_area: 10,
      constructions: [],
      ventilation_rate: null,
    })),
    ventilation: { system_type: "system_d" },
    climate: {},
    building: {},
  }) as unknown as Project;

const rates = (p: Project) => p.rooms.map((r) => r.ventilation_rate);

describe("applyIfcVentilation", () => {
  it("neemt alleen toevoer over; niet ingevuld en onbekende ruimte blijven leeg", () => {
    const r = applyIfcVentilation(project(), doc());
    expect(rates(r.project)).toEqual([72, 0, null, null]);
    expect(r.summary).toEqual({
      supply: { "room-1": 72, "room-2": 0 },
      overflow_room_ids: ["room-2"],
      empty_room_ids: [],
      all_zero: false,
    });
  });

  it("vult ISSO 53 alleen met wat het model zegt", () => {
    const { isso53Rooms } = applyIfcVentilation(project(), doc());
    expect(isso53Rooms).toEqual({
      "room-1": { gebruiksFunctie: "bijeenkomst", ruimteType: "verblijfsruimte", personen: 10 },
      "room-2": { ruimteType: "toiletruimte" },
      "room-3": { ruimteType: "verkeersruimte" },
    });
  });

  it("overal 0 is niet ingevuld, geen gebouw zonder ventilatie", () => {
    const d = doc();
    for (const r of d.ruimten) r.qv_toevoer_dm3s = 0;
    const r = applyIfcVentilation(project(), d);
    expect(rates(r.project)).toEqual([null, null, null, null]);
    expect(r.summary.all_zero).toBe(true);
  });

  it("een verblijfsruimte met 0 toevoer en 0 afvoer is niet ingevuld", () => {
    const d = doc();
    Object.assign(d.ruimten.find((r) => r.id === "room-3")!, {
      ruimtefunctie: "verblijfsruimte",
      qv_toevoer_dm3s: 0,
      qv_afvoer_dm3s: 0,
    });
    const r = applyIfcVentilation(project(), d);
    expect(rates(r.project)).toEqual([72, 0, null, null]);
    expect(r.summary.empty_room_ids).toEqual(["room-3"]);
  });

  it("slaat gebieden en onverwarmde ruimten over", () => {
    const d = doc();
    d.ruimten[0]!.is_gebied = true;
    const p = project();
    p.rooms[1]!.unheated = true;
    const r = applyIfcVentilation(p, d);
    expect(rates(r.project)).toEqual([null, null, null, null]);
    expect(r.isso53Rooms).not.toHaveProperty("room-2");
  });
});

describe("checklist ventilatie uit het model", () => {
  const items = (p: Project, ventilation: IfcImportOrigin["ventilation"]) =>
    buildIfcImportChecklist(p, {
      approved_room_ids: p.rooms.map((r) => r.id),
      ventilation,
    } as unknown as IfcImportOrigin).filter((i) => i.id.startsWith("ventilatie-model"));

  it("noemt som, toevoer 0 en overstroom; een gewijzigde waarde telt niet mee", () => {
    const { project: p, summary } = applyIfcVentilation(project(), doc());
    const [item] = items(p, summary);
    expect(item!.aantal).toBe(2);
    expect(item!.tekst).toContain("72,0 dm³/s");
    expect(item!.details).toEqual([
      "room-2: verblijfsruimte met toevoer 0",
      "room-2: lucht uit andere ruimten, telt niet mee als verlies",
    ]);
    p.rooms[1]!.function = "hallway";
    expect(items(p, { ...summary, overflow_room_ids: [] })[0]!.details).toEqual([
      "room-2: toevoer 0 in het model, geen ventilatieverlies",
    ]);
    p.rooms[1]!.ventilation_rate = 7;
    expect(items(p, summary)[0]!.aantal).toBe(1);
  });

  it("meldt een model waarin alles op 0 staat", () => {
    const summary = { supply: {}, overflow_room_ids: [], empty_room_ids: [], all_zero: true };
    expect(items(project(), summary).map((i) => i.id)).toEqual(["ventilatie-model-leeg"]);
  });
});
