import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { beforeAll, describe, expect, it, vi } from "vitest";

import nlCommon from "../../i18n/locales/nl/common.json";
import type { ConstructionElement } from "../../types";
import { ConstructionCells } from "./ConstructionRow";

const stand = vi.hoisted(() => ({ norm: "isso53" }));
// Server-side rendering leest de beginstand van zustand; de norm moet hier wisselen.
vi.mock("../../store/projectStore", async (original) => {
  const echt = await original<typeof import("../../store/projectStore")>();
  type Stand = ReturnType<typeof echt.useProjectStore.getState>;
  return {
    ...echt,
    useProjectStore: Object.assign(
      (kies: (s: Stand) => unknown) => kies({ ...echt.useProjectStore.getState(), norm: stand.norm } as Stand),
      echt.useProjectStore,
    ),
  };
});

const vloer: ConstructionElement = {
  id: "c1", description: "vloer", area: 10, u_value: 0.2, boundary_type: "ground",
  material_type: "masonry", vertical_position: "floor", has_embedded_heating: true,
};

function rij(element: ConstructionElement): string {
  return renderToString(
    <MemoryRouter>
      <table><tbody><tr>
        <ConstructionCells construction={element} onUpdate={() => {}} onRemove={() => {}} />
      </tr></tbody></table>
    </MemoryRouter>,
  );
}

beforeAll(async () => {
  await i18next.use(initReactI18next).init({
    resources: { nl: { common: nlCommon } }, lng: "nl", defaultNS: "common",
    interpolation: { escapeValue: false }, initImmediate: false,
  });
});

describe("verwarmd vlak aankruisen", () => {
  it("kan bij ISSO 53 en toont de stand", () => {
    stand.norm = "isso53";
    expect(rij(vloer)).toMatch(/type="checkbox" checked=""/);
    expect(rij({ ...vloer, has_embedded_heating: false })).toMatch(/type="checkbox"\/>/);
    expect(rij(vloer)).toContain("verwarmd");
  });

  it("staat bij ISSO 51 alleen als het vlak al verwarmd is, zodat het uit kan", () => {
    stand.norm = "isso51";
    expect(rij({ ...vloer, has_embedded_heating: false })).not.toContain('type="checkbox"');
    expect(rij(vloer)).toMatch(/type="checkbox" checked=""/);
  });
});
