import { describe, expect, it } from "vitest";

import { EMPTY_PROJECT_FORM, parseProjectForm } from "./ifcProjectContext";

const form = (patch: Partial<typeof EMPTY_PROJECT_FORM>) => ({ ...EMPTY_PROJECT_FORM, ...patch });

describe("parseProjectForm", () => {
  it("leeg formulier stuurt niets mee", () => {
    expect(parseProjectForm(EMPTY_PROJECT_FORM)).toEqual({ context: null, errors: [] });
  });

  it("vult het contract van de engine, met komma of punt", () => {
    const { context, errors } = parseProjectForm(
      form({
        maaiveld_tov_peil_m: "-1,74",
        vloer_op_maaiveld: "grond",
        true_north_deg: "-12.5",
        rc_vloer: "6,3",
        rc_gevel: "4.7",
        u_w_raam: "0,71",
        ggl_raam: "0,4",
        u_deur: "2",
        rekenzones: "Begane grond = *\nVerdieping = 18. piket; Zaal (a)\n",
      }),
    );
    expect(errors).toEqual([]);
    expect(context).toEqual({
      maaiveld_tov_peil_m: -1.74,
      vloer_op_maaiveld: "grond",
      true_north_deg: -12.5,
      constructies: [
        { patroon: ".", kind: "vloer", rc: 6.3 },
        { patroon: ".", kind: "vloer_boven_buitenlucht", rc: 6.3 },
        { patroon: ".", kind: "gevel", rc: 4.7 },
      ],
      kozijnen: [
        { patroon: ".", soort: "raam", u_w: 0.71, ggl: 0.4 },
        { patroon: ".", soort: "deur", u_w: 2 },
      ],
      rekenzones: [
        { id: "rz-1", naam: "Begane grond", rest: true },
        { id: "rz-2", naam: "Verdieping", ruimten: ["^18\\. piket$", "^Zaal \\(a\\)$"] },
      ],
    });
  });

  it("maaiveld 0 is een waarde, geen leeg veld", () => {
    expect(parseProjectForm(form({ maaiveld_tov_peil_m: "0" })).context).toEqual({ maaiveld_tov_peil_m: 0 });
  });

  it("meldt elke onbruikbare waarde", () => {
    const { errors } = parseProjectForm(
      form({ maaiveld_tov_peil_m: "abc", rc_dak: "0", ggl_raam: "1,2", rekenzones: "zonder ruimten\nA = *\nB = *" }),
    );
    expect(errors).toHaveLength(5);
    expect(errors.join(" ")).toMatch(/Maaiveld.*Rc dak.*ggl ramen.*zonder ruimten.*hooguit een zone/);
  });
});
