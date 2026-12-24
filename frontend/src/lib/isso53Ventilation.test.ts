import { describe, expect, it } from "vitest";

import {
  isso53BblMinimum,
  isso53BezettingMinimumDm3s,
} from "./isso53Ventilation";

describe("isso53BblMinimum — Bbl art. 4.122", () => {
  it("kantoor 30 m²: zonder personen de aanname, met 4 personen 26 dm³/s", () => {
    expect(isso53BblMinimum("kantoor", "kantoorruimte", 30, null)).toEqual({
      dm3s: 13,
      source: "standard",
    });
    expect(isso53BblMinimum("winkel", "verkoopruimte", 30, null)).toEqual({
      dm3s: null,
      source: "missing",
    });
    expect(isso53BblMinimum("kantoor", "kantoorruimte", 30, 4)).toEqual({
      dm3s: 26,
      source: "room",
    });
  });

  it("gebruikt de projectdichtheid als personen ontbreken", () => {
    expect(
      isso53BblMinimum("kantoor", "kantoorruimte", 30, undefined, {
        kantoorfunctie: 10,
      }),
    ).toEqual({ dm3s: 19.5, source: "density" });
  });

  it("zorg: patiëntenkamer 12 en onderzoekruimte 6,5 per persoon", () => {
    const zorg = (ruimte: "patientenkamer" | "onderzoekruimte") =>
      isso53BblMinimum("gezondheidszorg", ruimte, 20, 2).dm3s;
    expect(zorg("patientenkamer")).toBe(24);
    expect(zorg("onderzoekruimte")).toBe(13);
  });

  it("toilet 7 en badruimte 14; verkeersruimte zonder eis", () => {
    expect(isso53BblMinimum("kantoor", "toiletruimte", 2, 3).dm3s).toBe(7);
    expect(isso53BblMinimum("sport", "badruimte", 10, null).dm3s).toBe(14);
    expect(isso53BblMinimum("kantoor", "verkeersruimte", 40, null)).toEqual({
      dm3s: null,
    });
  });
});

describe("isso53BezettingMinimumDm3s — personen × tabel 4.10-tarief", () => {
  it("Kantoorruimte: 10 pers × 6,5 → 65 dm³/s", () => {
    expect(isso53BezettingMinimumDm3s("kantoor", "kantoorruimte", 10)).toBe(65);
  });

  it("Kantoor verblijfsruimte mapt naar Kantoorruimte: 4 pers × 6,5 → 26", () => {
    expect(isso53BezettingMinimumDm3s("kantoor", "verblijfsruimte", 4)).toBe(26);
  });

  it("Vergaderruimte (catch-all) onder kantoor: 8 pers × 6,5 → 52", () => {
    expect(isso53BezettingMinimumDm3s("kantoor", "vergaderruimte", 8)).toBe(52);
  });

  it("Vergaderruimte (catch-all) onder industrie: 2 pers × 6,5 → 13", () => {
    expect(isso53BezettingMinimumDm3s("industrie", "vergaderruimte", 2)).toBe(13);
  });

  it("Lesruimte: 25 pers × 8,5 → 212,5 dm³/s", () => {
    expect(isso53BezettingMinimumDm3s("onderwijs", "lesruimte", 25)).toBeCloseTo(
      212.5,
      12,
    );
  });

  it("combinatie zonder tarief (kantoor × bergruimte) → null", () => {
    expect(isso53BezettingMinimumDm3s("kantoor", "bergruimte", 5)).toBeNull();
  });

  it("combinatie zonder tarief (kantoor × technischeRuimte) → null", () => {
    expect(
      isso53BezettingMinimumDm3s("kantoor", "technischeRuimte", 5),
    ).toBeNull();
  });

  it("personen null → null (ook bij geldige combi)", () => {
    expect(
      isso53BezettingMinimumDm3s("kantoor", "kantoorruimte", null),
    ).toBeNull();
  });

  it("personen undefined → null", () => {
    expect(
      isso53BezettingMinimumDm3s("kantoor", "kantoorruimte", undefined),
    ).toBeNull();
  });
});
