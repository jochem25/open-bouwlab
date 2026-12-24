/**
 * Een resultaat hoort bij de invoer waarmee het is berekend (review
 * O-2026-12-24-01, C-opslag-04). Opslaan mag dat signaal niet wissen.
 */
import { afterEach, describe, expect, it } from "vitest";

import type { ProjectResult } from "../types";
import {
  getProjectInputEpoch,
  mergePersistedProjectStore,
  partializeProjectStore,
  useProjectStore,
} from "./projectStore";

const fakeResult = {
  rooms: [{ room_id: "r1", total_heat_loss: 1000 }],
  summary: { connection_capacity: 1000 },
} as unknown as ProjectResult;

function berekendProject() {
  const s = useProjectStore.getState();
  s.addRoom({
    id: "r1",
    name: "Woonkamer",
    function: "living_room",
    floor_area: 20,
    constructions: [],
    heating_system: "radiator_ht",
  });
  s.setResult(fakeResult, getProjectInputEpoch());
}

afterEach(() => useProjectStore.getState().reset());

it("een nieuw project telt verlies via onverwarmde ruimten mee", () => {
  useProjectStore.getState().reset();
  expect(useProjectStore.getState().project.building.aggregation_method).toBe(
    "norm_strict",
  );
});

describe("resultStale", () => {
  it("vers resultaat is niet verouderd; een invoerwijziging markeert het", () => {
    berekendProject();
    expect(useProjectStore.getState().resultStale).toBe(false);
    useProjectStore.getState().updateRoom("r1", { floor_area: 40 });
    expect(useProjectStore.getState().resultStale).toBe(true);
  });

  it("opslaan wist het signaal niet; herladen ook niet", () => {
    berekendProject();
    useProjectStore.getState().updateRoom("r1", { floor_area: 40 });
    useProjectStore.setState({ isDirty: false });
    expect(useProjectStore.getState().resultStale).toBe(true);

    const persisted = JSON.parse(
      JSON.stringify(partializeProjectStore(useProjectStore.getState())),
    ) as unknown;
    useProjectStore.getState().reset();
    expect(
      mergePersistedProjectStore(persisted, useProjectStore.getState()).resultStale,
    ).toBe(true);
  });

  it("projectgegevens (naam) raken de uitkomst niet", () => {
    berekendProject();
    const { project } = useProjectStore.getState();
    useProjectStore.setState({ project: { ...project, info: { ...project.info, name: "Nieuw" } } });
    expect(useProjectStore.getState().resultStale).toBe(false);
  });

  it("een naamswijziging tijdens de berekening maakt het resultaat niet verouderd", () => {
    berekendProject();
    const epoch = getProjectInputEpoch();
    const { project } = useProjectStore.getState();
    useProjectStore.setState({ project: { ...project, info: { ...project.info, name: "X" } } });
    useProjectStore.getState().setResult(fakeResult, epoch);
    expect(useProjectStore.getState().resultStale).toBe(false);

    useProjectStore.getState().updateRoom("r1", { floor_area: 50 });
    useProjectStore.getState().setResult(fakeResult, epoch);
    expect(useProjectStore.getState().resultStale).toBe(true);
  });

  it("een opgeslagen resultaat van oudere rekenregels is verouderd", () => {
    berekendProject();
    const persisted = JSON.parse(
      JSON.stringify(partializeProjectStore(useProjectStore.getState())),
    ) as Record<string, unknown>;
    const merged = () =>
      mergePersistedProjectStore(persisted, useProjectStore.getState()).resultStale;
    expect(merged()).toBe(false);
    delete persisted.resultRevision;
    expect(merged()).toBe(true);
  });

  it("opnieuw berekenen maakt het resultaat weer actueel", () => {
    berekendProject();
    useProjectStore.getState().updateRoom("r1", { floor_area: 40 });
    useProjectStore.getState().setResult(fakeResult, getProjectInputEpoch());
    expect(useProjectStore.getState().resultStale).toBe(false);
  });
});
