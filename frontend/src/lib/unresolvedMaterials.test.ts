import { describe, expect, it } from "vitest";

import type { ProjectConstruction } from "../components/modeller/types";
import { getProjectConstructionUValue } from "../components/modeller/projectConstructionUtils";
import type { ConstructionElement, Room } from "../types";
import { findUnresolvedMaterials, unresolvedMaterialsError } from "./unresolvedMaterials";

function pc(id: string, layers: ProjectConstruction["layers"]): ProjectConstruction {
  return {
    id,
    name: id,
    category: "wanden",
    materialType: "masonry",
    verticalPosition: "wall",
    layers,
  } as ProjectConstruction;
}

function room(pcId: string, uValue: number): Room {
  const ce: ConstructionElement = {
    id: "e1",
    description: "Wand",
    area: 10,
    u_value: uValue,
    boundary_type: "exterior",
    material_type: "masonry",
    vertical_position: "wall",
    project_construction_id: pcId,
  };
  return {
    id: "r1",
    name: "Ruimte",
    function: "living_room",
    floor_area: 20,
    heating_system: "radiator_ht",
    constructions: [ce],
  };
}

const OPEN_WAND = pc("a", [
  { materialId: "isolatie_ntb_ntb", thickness: 100 },
  { materialId: "hout-osb", thickness: 18 },
]);

describe("findUnresolvedMaterials", () => {
  it("blokkeert op een laag zonder materiaal en zonder lambda", () => {
    const open = findUnresolvedMaterials(
      [room("a", getProjectConstructionUValue(OPEN_WAND))],
      [OPEN_WAND],
    );
    expect(open).toEqual([{ name: "isolatie_ntb_ntb", surfaces: 1 }]);
    expect(unresolvedMaterialsError(open)).toContain("isolatie_ntb_ntb");
  });

  it("laat een laag met meegeleverde lambda door", () => {
    const met = pc("a", [{ materialId: "isolatie_ntb_ntb", thickness: 100, lambdaOverride: 0.035 }]);
    expect(findUnresolvedMaterials([room("a", getProjectConstructionUValue(met))], [met])).toEqual([]);
  });

  it("laat een vlak met handmatige U-waarde door", () => {
    expect(findUnresolvedMaterials([room("a", 0.21)], [OPEN_WAND])).toEqual([]);
  });

  it("negeert ongebruikte constructies en geeft dan geen fout", () => {
    expect(findUnresolvedMaterials([room("b", 0.3)], [OPEN_WAND])).toEqual([]);
    expect(unresolvedMaterialsError([])).toBeNull();
  });
});
