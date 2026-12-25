/**
 * Leegmaken en onvolledige invoer van getalvelden (review O-2026-12-24-01,
 * C-invoer-01/02/05/07/08): leeg is geen nul en een los teken geen NaN.
 */
import { describe, expect, it } from "vitest";

import {
  committableDecimal,
  isPartialDecimal,
  positiveOrNull,
  resolveNumericCell,
} from "./decimalInput";

describe("resolveNumericCell", () => {
  it("leegmaken is 'clear', nooit de waarde 0", () => {
    expect(resolveNumericCell("", 20)).toEqual({ kind: "clear" });
    expect(resolveNumericCell("  ", "0.3")).toEqual({ kind: "clear" });
    expect(resolveNumericCell("", "")).toEqual({ kind: "none" });
  });

  it("komma en punt geven dezelfde waarde; onzin valt terug", () => {
    expect(resolveNumericCell("0,05", 1)).toEqual({ kind: "value", value: "0.05" });
    expect(resolveNumericCell("0.05", 1)).toEqual({ kind: "value", value: "0.05" });
    expect(resolveNumericCell("abc", 1)).toEqual({ kind: "revert" });
    expect(resolveNumericCell("1", 1)).toEqual({ kind: "none" });
  });
});

describe("positiveOrNull (oppervlak, U-waarde, hoogte)", () => {
  it("weigert leeg, nul en negatief", () => {
    for (const raw of ["", " ", "0", "-12", "abc"]) expect(positiveOrNull(raw)).toBeNull();
    expect(positiveOrNull("0.18")).toBe(0.18);
  });
});

describe("committableDecimal", () => {
  it("geeft een onvolledige tussenstand niet door", () => {
    for (const raw of ["-", ".", ",", "-.", "-,"]) {
      expect(isPartialDecimal(raw)).toBe(true);
      expect(committableDecimal(raw)).toBeNull();
    }
  });

  it("geeft leeg als leeg en een getal genormaliseerd door", () => {
    expect(committableDecimal("")).toBe("");
    expect(committableDecimal("-5,5")).toBe("-5.5");
    expect(committableDecimal("0,05")).toBe("0.05");
  });
});
