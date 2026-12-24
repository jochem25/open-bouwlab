/**
 * Regressie uit review O-2026-12-24-01 (deel C): extractAndLinkConstructions() leegt de
 * projectconstructies NIET (commit f1c4dc4 bedoelde dat wel:
 * `store.importProjectConstructions([])` voegt een lege lijst TOE i.p.v. te
 * wissen). Gevolg bij elk openen van een envelope (bestand of server):
 *   (1) de projectbibliotheek verdubbelt (originelen uit de envelope +
 *       opnieuw afgeleide kopieen met nieuwe ids);
 *   (2) room-elementen worden omgehangen naar de kopieen, waarvan de
 *       categorie uit het element wordt afgeleid: een wand ZONDER lagen
 *       (handmatige U, of thermal/IFC-import waar lagen op de pc staan en
 *       niet op het element) wordt "kozijnen_vullingen";
 *   (3) met een actieve frameUValueOverride krijgt die wand in de
 *       berekening de kozijn-U i.p.v. zijn eigen U (prepareProjectForCalculation).
 *
 * Verwacht: na import is de bibliotheek identiek aan de envelope, de
 * element-koppelingen ongewijzigd, en een wand blijft "wanden".
 */
import { afterEach, describe, expect, it } from "vitest";

import { extractAndLinkConstructions, importProject, type ImportResult } from "./importExport";
import { prepareProjectForCalculation } from "./frameOverride";
import { useProjectStore } from "../store/projectStore";
import { useModellerStore } from "../components/modeller/modellerStore";
import type { ProjectConstruction } from "../components/modeller/types";
import type { Project } from "../types";

afterEach(() => {
  useProjectStore.getState().reset();
  useModellerStore.getState().importModel([], [], []);
  useModellerStore.getState().replaceProjectConstructions([]);
});

function makeEnvelope(): { envelope: string; pcs: ProjectConstruction[]; project: Project } {
  const pcs: ProjectConstruction[] = [
    {
      id: "proj-wand-handmatig",
      name: "Buitenwand bestaand (handmatige U)",
      category: "wanden",
      materialType: "masonry",
      verticalPosition: "wall",
      layers: [],
      uValue: 1.4,
    },
    {
      id: "proj-raam",
      name: "HR++ kozijn",
      category: "kozijnen_vullingen",
      materialType: "non_masonry",
      verticalPosition: "wall",
      layers: [],
      uValue: 1.6,
    },
  ];
  const project: Project = {
    info: { name: "Dup-test" },
    building: {
      building_type: "terraced", qv10: 100, total_floor_area: 80, security_class: "b",
      default_heating_system: "radiator_ht", aggregation_method: "vabi_compat",
      infiltration_method: "per_exterior_area",
    },
    climate: { theta_e: -10, theta_b_residential: 17, theta_b_non_residential: 14, wind_factor: 1, theta_water: 5 },
    ventilation: { system_type: "system_c", has_heat_recovery: false },
    rooms: [
      {
        id: "r1", name: "Woonkamer", function: "living_room", floor_area: 30, heating_system: "radiator_ht",
        constructions: [
          { id: "c-wand", description: "Buitenwand bestaand (handmatige U)", area: 12, u_value: 1.4, boundary_type: "exterior", material_type: "masonry", vertical_position: "wall", project_construction_id: "proj-wand-handmatig" },
          { id: "c-raam", description: "HR++ kozijn", area: 4, u_value: 1.6, boundary_type: "exterior", material_type: "non_masonry", vertical_position: "wall", project_construction_id: "proj-raam" },
        ],
      },
    ],
  };
  const envelope = JSON.stringify({
    version: "1.0.0",
    schema: "isso51-project-v1",
    exported_at: "2026-12-24T00:00:00.000Z",
    project,
    result: null,
    project_constructions: pcs,
    modeller: { rooms: [], windows: [], doors: [] },
  });
  return { envelope, pcs, project };
}

describe("extractAndLinkConstructions — bibliotheek verdubbelt, categorie kantelt", () => {
  it("na import + extractAndLink: aantal pcs, koppelingen en categorie van de wand", () => {
    const { envelope, pcs } = makeEnvelope();
    const imported = importProject(envelope) as ImportResult;
    // importProject herstelt de envelope-bibliotheek exact (2 entries).
    expect(useModellerStore.getState().projectConstructions.map((p) => p.id)).toEqual(pcs.map((p) => p.id));

    // Zelfde volgorde als Backstage/serverProjects: daarna extractAndLink.
    extractAndLinkConstructions(imported.project);

    const lib = useModellerStore.getState().projectConstructions;
    const wandLinks = imported.project.rooms[0]!.constructions[0]!.project_construction_id;
    const raamLinks = imported.project.rooms[0]!.constructions[1]!.project_construction_id;

    // Verwacht: nog steeds 2 pcs, koppelingen ongewijzigd.
    expect(lib.length).toBe(2);
    expect(wandLinks).toBe("proj-wand-handmatig");
    expect(raamLinks).toBe("proj-raam");

    // Verwacht: de wand blijft "wanden".
    const linkedWand = lib.find((p) => p.id === wandLinks);
    expect(linkedWand?.category).toBe("wanden");
  });

  it("tweede open-cyclus laat de bibliotheek opnieuw groeien (geen idempotentie)", () => {
    const { envelope } = makeEnvelope();
    const a = importProject(envelope) as ImportResult;
    extractAndLinkConstructions(a.project);
    const naEerste = useModellerStore.getState().projectConstructions.length;

    // Tweede keer openen van HETZELFDE bestand (bv. recent-lijst) — de
    // envelope-import vervangt de lijst weer door 2, extractAndLink voegt toe.
    const b = importProject(envelope) as ImportResult;
    extractAndLinkConstructions(b.project);
    const naTweede = useModellerStore.getState().projectConstructions.length;

    // Verwacht: 2 en 2. Gekregen: zie uitvoer.
    expect(naEerste).toBe(2);
    expect(naTweede).toBe(2);
  });

  it("met actieve frameUValueOverride krijgt de handmatige wand na heropenen de kozijn-U", () => {
    const { envelope } = makeEnvelope();
    const imported = importProject(envelope) as ImportResult;
    extractAndLinkConstructions(imported.project);
    useProjectStore.getState().setProject(imported.project);
    useProjectStore.getState().setFrameUValueOverride(1.1); // gebruiker: alle kozijnen U=1,1

    const payload = prepareProjectForCalculation(
      useProjectStore.getState().project,
      useModellerStore.getState().projectConstructions,
    );
    const wand = payload.rooms[0]!.constructions.find((c) => c.id === "c-wand")!;
    const raam = payload.rooms[0]!.constructions.find((c) => c.id === "c-raam")!;
    expect(raam.u_value).toBe(1.1); // kozijn: override hoort te gelden
    // Verwacht: wand houdt 1,4 (geen kozijn). Gekregen: zie uitvoer.
    expect(wand.u_value).toBe(1.4);
  });
});

// ---------------------------------------------------------------------------
// Server-pad: applyServerProjectResponse -> buildServerProjectData (vraag 2)
// ---------------------------------------------------------------------------
import { applyServerProjectResponse, buildServerProjectData } from "./serverProjects";

describe("server round-trip — project_constructions groeit per open/save-cyclus", () => {
  it("open (GET) -> save (PUT) levert 4 i.p.v. 2 project_constructions en andere koppel-ids", () => {
    const { envelope, pcs, project } = makeEnvelope();
    applyServerProjectResponse("proj-1", {
      project_data: JSON.parse(envelope),
      result_data: null,
      updated_at: "2026-12-24 08:00:00",
    });
    const saved = buildServerProjectData();
    const savedIds = saved.project.rooms[0]!.constructions.map((c) => c.project_construction_id);
    const origIds = project.rooms[0]!.constructions.map((c) => c.project_construction_id);
    // Verwacht: identiek aan wat binnenkwam. Gekregen: zie uitvoer.
    expect(saved.project_constructions?.length).toBe(pcs.length);
    expect(savedIds).toEqual(origIds);
  });
});

describe("categorie van een element zonder lagen en koppeling", () => {
  const category = (description: string) => {
    const { project } = makeEnvelope();
    const wall = project.rooms[0]!.constructions[0]!;
    project.rooms[0]!.constructions = [
      { ...wall, description, project_construction_id: undefined },
    ];
    useModellerStore.getState().replaceProjectConstructions([]);
    extractAndLinkConstructions(project);
    return useModellerStore.getState().projectConstructions[0]!.category;
  };

  it.each(["Spouwmuur glaswol", "Muur doorgaand", "Puinwand", "Wand met spuitpleister"])(
    "%s blijft een wand",
    (d) => expect(category(d)).toBe("wanden"),
  );

  it.each(["Dubbelglas", "Voordeur", "Winkelpui", "Puikozijn", "HR++"])(
    "%s is een kozijn of vulling",
    (d) => expect(category(d)).toBe("kozijnen_vullingen"),
  );
});
