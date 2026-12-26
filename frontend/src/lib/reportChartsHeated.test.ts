import { expect, it } from "vitest";

import type { Project } from "../types";
import { buildConstructionLossSvg } from "./reportCharts";

it("een verwarmd vlak staat niet als verlies in de constructiegrafiek", () => {
  const room = (heated: boolean) => [{
    id: "a", name: "A", function: "living_room", floor_area: 10, height: 2.8, heating_system: "radiator_lt",
    constructions: [{ id: "c1", description: "gevel", area: 10, u_value: 0.2, boundary_type: "exterior",
      material_type: "masonry", vertical_position: "wall", has_embedded_heating: heated }],
  }] as unknown as Project["rooms"];
  expect(buildConstructionLossSvg(room(false), -10)).not.toBeNull();
  expect(buildConstructionLossSvg(room(true), -10)).toBeNull();
});
