/**
 * Regressie uit review O-2026-12-24-01 (deel C): `.ifcenergy` (desktop "Opslaan"-default) draagt de
 * ISSO 53-sidecars (norm, isso53Building, isso53Rooms) NIET mee.
 *
 * Verwacht: na exportIfcEnergy -> openProjectFile -> setProject (zoals
 * Backstage.handleOpenLocal doet) staan isso53Building en isso53Rooms weer
 * exact zoals voor het opslaan.
 * Gekregen: imported.isso53 === undefined, imported.norm === undefined;
 * isso53Rooms wordt {} en isso53Building valt terug op DEFAULT_ISSO53_BUILDING.
 *
 * Een test die de BUG aantoont mag falen (briefing).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { exportIfcEnergy, openProjectFile, type ImportResult } from "./importExport";
import { useProjectStore } from "../store/projectStore";
import { useModellerStore } from "../components/modeller/modellerStore";
import type { Project } from "../types";
import {
  DEFAULT_ISSO53_BUILDING,
  type Isso53BuildingState,
  type Isso53RoomState,
} from "../types/projectV2";

let lastBlobContent = "";
class FakeBlob {
  constructor(parts: BlobPart[]) {
    lastBlobContent = parts.map((p) => String(p)).join("");
  }
}

beforeEach(() => {
  lastBlobContent = "";
  vi.stubGlobal("Blob", FakeBlob as unknown as typeof Blob);
  vi.stubGlobal("URL", { createObjectURL: () => "blob:fake", revokeObjectURL: () => undefined });
  vi.stubGlobal("document", {
    createElement: () => ({ href: "", download: "", click: () => undefined }),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  useProjectStore.getState().reset();
  useModellerStore.getState().importModel([], [], []);
});

function makeIsso53Project(): Project {
  return {
    info: { name: "Kantoor ISSO 53" },
    building: {
      building_type: "terraced",
      qv10: 100,
      total_floor_area: 400,
      security_class: "b",
      num_floors: 2,
      default_heating_system: "radiatorenConvHtEnLuchtverwarming",
      aggregation_method: "vabi_compat",
      infiltration_method: "per_exterior_area",
    },
    climate: { theta_e: -10, theta_b_residential: 17, theta_b_non_residential: 14, wind_factor: 1.0, theta_water: 5 },
    ventilation: { system_type: "system_d", has_heat_recovery: true, heat_recovery_efficiency: 0.8 },
    rooms: [
      { id: "r1", name: "Kantoortuin", function: "custom", floor_area: 120, constructions: [], heating_system: "radiatorenConvHtEnLuchtverwarming" },
      { id: "r2", name: "Vergaderzaal", function: "custom", floor_area: 40, constructions: [], heating_system: "radiatorenConvHtEnLuchtverwarming" },
    ],
  };
}

describe(".ifcenergy — ISSO 53 sidecars gaan verloren bij opslaan/heropenen", () => {
  it("imported.isso53 en imported.norm ontbreken; store valt terug op defaults", async () => {
    const project = makeIsso53Project();
    const building: Isso53BuildingState = {
      ...DEFAULT_ISSO53_BUILDING,
      buildingShape: "eenLaagMetPlatDak",
      buildingPosition: "enkellaagsVrijstaand",
      qv10KarClass: "GreaterThan100", // afwijkend van default From040To060
      bouwfase: "bestaand", // ~+89% Phi_V verschil t.o.v. nieuwbouw volgens doc-comment
      heatingUp: { ...DEFAULT_ISSO53_BUILDING.heatingUp, setbackActive: true, pWPerM2Override: 12 },
    };
    const rooms: Record<string, Isso53RoomState> = {
      r1: { gebruiksFunctie: "kantoor", ruimteType: "kantoorruimte", infiltrationReductionZ: 0.7, personen: 12 },
      r2: { gebruiksFunctie: "bijeenkomst", ruimteType: "vergaderruimte", infiltrationReductionZ: 0.5, personen: 20, isUnheated: false },
    };
    useProjectStore.getState().setProject(project, {
      norm: "isso53",
      isso53Building: building,
      isso53Rooms: rooms,
    });
    expect(useProjectStore.getState().norm).toBe("isso53");

    // Desktop "Bestand > Opslaan" schrijft .ifcenergy (Backstage.handleSave, niet-web pad).
    await exportIfcEnergy(project, null);
    expect(lastBlobContent.length).toBeGreaterThan(0);
    const raw = lastBlobContent;

    // Meting 1: staat er uberhaupt isso53-informatie in het bestand?
    expect(raw.includes("isso53Building") || raw.includes("\"isso53\"")).toBe(true);

    // Heropenen zoals Backstage.handleOpenLocal / AppShell.importPath doen.
    const imported = openProjectFile(raw) as ImportResult & { format?: string };
    expect(imported.format).toBe("ifcenergy");
    expect(imported.norm).toBe("isso53");
    expect(imported.isso53?.building).toEqual(building);
    expect(imported.isso53?.rooms).toEqual(rooms);

    useProjectStore.getState().setProject(imported.project, {
      norm: imported.norm,
      isso53Building: imported.isso53?.building,
      isso53Rooms: imported.isso53?.rooms,
      sharedExtra: imported.sharedExtra,
      ventilation: imported.ventilation,
      ifcImport: imported.ifcImport,
    });
    const after = useProjectStore.getState();
    expect(after.norm).toBe("isso53"); // detectie uit heating-shape redt dit nog
    expect(after.isso53Rooms).toEqual(rooms);
    expect(after.isso53Building).toEqual(building);
  });
});
