/**
 * Regressie uit review O-2026-12-24-01 (deel C): saveExistingServerProject() zet `isDirty: false`
 * onvoorwaardelijk na de server-response, ook als de gebruiker TIJDENS de
 * lopende PUT nog heeft bewerkt. Die bewerking staat dan niet op de server
 * en wordt niet meer door de auto-save opgepikt (useAutoSave vuurt alleen
 * bij isDirty === true).
 *
 * Verwacht: isDirty blijft true wanneer de store-input na het opbouwen van
 * de payload gewijzigd is (zelfde epoch-guard als setResult).
 * Gekregen: isDirty false; de nieuwe ruimte staat niet in de verstuurde payload.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { saveExistingServerProject } from "./serverProjects";
import { useProjectStore } from "../store/projectStore";
import { useSaveStatusStore } from "../store/saveStatusStore";
import { useModellerStore } from "../components/modeller/modellerStore";
import type { ProjectEnvelope } from "./importExport";

afterEach(() => {
  vi.unstubAllGlobals();
  useProjectStore.getState().reset();
  useSaveStatusStore.getState().resetStatus();
  useModellerStore.getState().importModel([], [], []);
});

describe("auto-save race — edit tijdens lopende PUT wordt als opgeslagen gemarkeerd", () => {
  it("isDirty hoort true te blijven; de payload mist de tussentijdse edit", async () => {
    let resolveFetch: ((r: unknown) => void) | null = null;
    let sentBody: { project_data: ProjectEnvelope } | null = null;
    const fetchSpy = vi.fn((_url: string, init: { body: string }) => {
      sentBody = JSON.parse(init.body) as { project_data: ProjectEnvelope };
      return new Promise((resolve) => {
        resolveFetch = resolve;
      });
    });
    vi.stubGlobal("fetch", fetchSpy);
    vi.stubGlobal("navigator", { onLine: true });

    const store = useProjectStore.getState();
    store.loadServerProject("proj-X", { ...store.project, info: { name: "X" } }, null, "2026-12-24 09:00:00");
    store.addRoom({ id: "r1", name: "Eerste", function: "living_room", floor_area: 20, constructions: [], heating_system: "radiator_ht" });
    expect(useProjectStore.getState().isDirty).toBe(true);

    // Auto-save vuurt (debounce 5 s verstreken).
    const pending = saveExistingServerProject("proj-X");
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Gebruiker werkt door terwijl de PUT onderweg is.
    useProjectStore.getState().addRoom({ id: "r2", name: "Tweede (tijdens save)", function: "bedroom", floor_area: 12, constructions: [], heating_system: "radiator_ht" });
    expect(useProjectStore.getState().isDirty).toBe(true);

    resolveFetch!({
      ok: true,
      redirected: false,
      status: 200,
      headers: { get: () => "application/json" },
      json: async () => ({ ok: true, updated_at: "2026-12-24 09:00:05" }),
    });
    await pending;

    const sentRoomIds = sentBody!.project_data.project.rooms.map((r) => r.id);
    expect(sentRoomIds).toEqual(["r1"]); // r2 is NIET verstuurd (correct: payload was al gebouwd)

    // Verwacht: store weet dat r2 nog niet op de server staat.
    // Gekregen: isDirty false -> useAutoSave plant geen nieuwe save.
    expect(useProjectStore.getState().project.rooms.map((r) => r.id)).toEqual(["r1", "r2"]);
    expect(useProjectStore.getState().isDirty).toBe(true);
  });
});
