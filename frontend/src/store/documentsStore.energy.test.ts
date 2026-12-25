/**
 * Regressie uit review O-2026-12-24-01 (deel C): de tab-snapshot (documentsStore.captureSnapshot)
 * bevat `energy`, `bengGeometry` en `uniecReference` NIET. newTab() roept
 * projectStore.reset() aan (energy/bengGeometry/uniecReference -> null) en
 * loadSnapshot() zet ze niet terug. Gevolg: BENG-installatie-invoer en de
 * Uniec 3-referentie van tab A zijn weg zodra de gebruiker een tweede tab
 * opent (Bestand > Nieuw, of Bestand > Openen op desktop) en terugwisselt.
 * Ze staan ook nergens anders (niet in envelope, niet op de server).
 *
 * Verwacht: na newTab() + switchTab(A) is energy van A hersteld.
 * Gekregen: null.
 */
import { afterEach, describe, expect, it } from "vitest";

import { useDocumentsStore } from "./documentsStore";
import { useProjectStore } from "./projectStore";
import { useModellerStore } from "../components/modeller/modellerStore";
import type { EnergyInput } from "../types/beng";

afterEach(() => {
  useProjectStore.getState().reset();
  useDocumentsStore.setState({ tabs: [], snapshots: {}, activeId: null, nextNamelessIndex: 1 });
  useModellerStore.getState().importModel([], [], []);
});

describe("documentsStore — BENG-invoer overleeft een tab-wissel niet", () => {
  it("energy + bengGeometry + uniecReference zijn null na newTab() en terugwisselen", () => {
    const tabA = useDocumentsStore.getState().newTab("Tab A");
    const energy = { heating: { generator: "heat_pump_air_water" } } as unknown as EnergyInput;
    useProjectStore.getState().setEnergy(energy);
    useProjectStore.getState().setBengGeometry({ facades: [] } as never);
    useProjectStore.getState().setUniecReference({ beng1: 50 } as never);
    expect(useProjectStore.getState().energy).toEqual(energy);

    // Bestand > Nieuw (Backstage.handleNormConfirm) -> newTab() -> reset()
    const tabB = useDocumentsStore.getState().newTab();
    expect(useDocumentsStore.getState().activeId).toBe(tabB);
    expect(useProjectStore.getState().energy).toBeNull(); // reset, verwacht voor de nieuwe tab

    // Terug naar tab A
    useDocumentsStore.getState().switchTab(tabA);
    const st = useProjectStore.getState();
    expect(st.energy).toEqual(energy);
    expect(st.bengGeometry).toEqual({ facades: [] });
    expect(st.uniecReference).toEqual({ beng1: 50 });
  });

  it("omgekeerd lekt BENG-invoer van tab B naar tab A (snapshot zet niets terug)", () => {
    const tabA = useDocumentsStore.getState().newTab("Tab A");
    useDocumentsStore.getState().newTab("Tab B");
    const energyB = { heating: { generator: "gas_boiler_hr" } } as unknown as EnergyInput;
    useProjectStore.getState().setEnergy(energyB);
    useDocumentsStore.getState().switchTab(tabA);
    // Verwacht: tab A heeft geen BENG-invoer (null). Gekregen: energy van B.
    expect(useProjectStore.getState().energy).toBeNull();
  });
});
