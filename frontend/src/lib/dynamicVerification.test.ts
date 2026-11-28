/**
 * Validatie tegen gepubliceerde rekenvoorbeelden (O-2026-11-28-01 stap D2).
 * Leest dezelfde bestanden als de Help-sectie: tests/verification/rc-dynamisch_*.
 */
import { describe, expect, it } from "vitest";

import { allRulesNormative, DYNAMIC_METHOD_LABEL, dynamicSurfaceResistances } from "./dynamicThermal";
import {
  C_VALUE_VERIFICATION_CASES,
  DYNAMIC_VERIFICATION_CASES,
  deriveDynamicMethodLabel,
  runCValueCase,
  runDynamicCase,
} from "./dynamicVerification";
import { surfaceResistances } from "./rcCalculation";

describe("dynamicVerification - gepubliceerde voorbeelden (tests/verification/rc-dynamisch_*)", () => {
  it("laadt minstens 3 onafhankelijke publieke gevallen, waarvan minstens 1 meerlagig met massieve laag", () => {
    expect(DYNAMIC_VERIFICATION_CASES.length).toBeGreaterThanOrEqual(7);
    const multiMassive = DYNAMIC_VERIFICATION_CASES.filter(
      (c) =>
        c.input.lagen_binnen_naar_buiten.length > 1 &&
        c.input.lagen_binnen_naar_buiten.some((l) => (l.rho ?? 0) >= 1500 && (l.d ?? 0) >= 0.1),
    );
    expect(multiMassive.length).toBeGreaterThanOrEqual(1);
  });

  for (const c of DYNAMIC_VERIFICATION_CASES) {
    it(`${c.id}: binnen tolerantie`, () => {
      const r = runDynamicCase(c);
      for (const row of r.rows) {
        expect(
          Math.abs(row.deviation),
          `${c.id} ${row.metric}: berekend ${row.calculated} tegen ${row.published} (tol ${row.tolerance})`,
        ).toBeLessThanOrEqual(row.tolerance);
      }
    });
  }
});

describe("dynamicVerification - c-waarden in de database", () => {
  it("database bevat exact de c-waarden uit de materiaaltoets", () => {
    expect(C_VALUE_VERIFICATION_CASES.length).toBe(1);
    const r = runCValueCase(C_VALUE_VERIFICATION_CASES[0]!);
    expect(r.rows.length).toBe(130);
    expect(r.rows.filter((x) => !x.pass).map((x) => x.id)).toEqual([]);
  });
});

describe("dynamicVerification - parameters en label", () => {
  it("Rsi/Rse in het parameterbestand zijn gelijk aan die van de Rc-calculator", () => {
    for (const pos of ["wall", "ceiling", "floor"] as const) {
      expect(dynamicSurfaceResistances(pos)).toEqual(surfaceResistances(pos));
    }
  });

  it("zolang regels publiek zijn is het label indicatief", () => {
    expect(allRulesNormative()).toBe(false);
    expect(deriveDynamicMethodLabel()).toBe(DYNAMIC_METHOD_LABEL);
  });
});
