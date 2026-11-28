/**
 * Validatie dynamische eigenschappen (methode NEN-EN-ISO 13786), O-2026-11-28-01 stap D.
 * De norm is NIET in bezit; gevalideerd tegen:
 *  1. analytische controles (deze sectie);
 *  2. gepubliceerde rekenvoorbeelden uit openbare bronnen (sectie "gepubliceerd");
 *  3. plausibiliteit tegen de tabel uit het plannergesprek van 06-11 (vergelijking, geen referentie).
 */
import { describe, expect, it } from "vitest";

import {
  type Complex,
  type DynamicLayer,
  PERIOD_24H_S,
  cAbs,
  cArg,
  calculateDynamic,
  dynamicPropertiesOfLayers,
  layerMatrix,
} from "./dynamicThermal";
import { calculateRc } from "./rcCalculation";

// --- onafhankelijke complexe hulpfuncties voor de gesloten oplossing ---
const cx = (re: number, im = 0): Complex => ({ re, im });
const cmul = (a: Complex, b: Complex): Complex => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const cadd = (a: Complex, b: Complex): Complex => cx(a.re + b.re, a.im + b.im);
const cdiv = (a: Complex, b: Complex): Complex => {
  const n = b.re * b.re + b.im * b.im;
  return cx((a.re * b.re + a.im * b.im) / n, (a.im * b.re - a.re * b.im) / n);
};
const csinh = (z: Complex): Complex => cx(Math.sinh(z.re) * Math.cos(z.im), Math.cosh(z.re) * Math.sin(z.im));
const ccosh = (z: Complex): Complex => cx(Math.cosh(z.re) * Math.cos(z.im), Math.sinh(z.re) * Math.sin(z.im));

/**
 * Gesloten oplossing van de periodieke warmtevergelijking voor een homogene
 * plaat (d, λ, ρ, c) tussen Rsi en Rse: met k = (1+i)·sqrt(ωρc/2λ) is
 *   Y12 = 1 / [ cosh(kd)(Rsi+Rse) + sinh(kd)/(λk) + Rsi·Rse·λk·sinh(kd) ].
 * Onafhankelijk van de reele uitschrijving in layerMatrix().
 */
function closedFormY12(d: number, lambda: number, rho: number, cp: number, rSi: number, rSe: number): Complex {
  const omega = (2 * Math.PI) / PERIOD_24H_S;
  const m = Math.sqrt((omega * rho * cp) / (2 * lambda));
  const k = cx(m, m);
  const kd = cx(m * d, m * d);
  const lk = cmul(cx(lambda), k);
  const den = cadd(
    cadd(cmul(ccosh(kd), cx(rSi + rSe)), cdiv(csinh(kd), lk)),
    cmul(cx(rSi * rSe), cmul(lk, csinh(kd))),
  );
  return cdiv(cx(1), den);
}

const HOURS = PERIOD_24H_S / (2 * Math.PI) / 3600;

describe("dynamicThermal - analytische controles", () => {
  it("massaloze opbouw: |Y12| = U, faseverschuiving 0, f = 1", () => {
    const layers: DynamicLayer[] = [
      { kind: "resistance", name: "R1", r: 2.5 },
      { kind: "resistance", name: "R2", r: 0.17 },
    ];
    const p = dynamicPropertiesOfLayers(layers, 0.13, 0.04);
    const u = 1 / (0.13 + 2.5 + 0.17 + 0.04);
    expect(p.uSteady).toBeCloseTo(u, 12);
    expect(p.y12).toBeCloseTo(u, 12);
    expect(p.timeShift12).toBe(0);
    expect(p.decrementFactor).toBeCloseTo(1, 12);
    expect(p.kappa1).toBeCloseTo(0, 12);
    expect(p.kappa2).toBeCloseTo(0, 12);
  });

  it("limiet ρc -> 0 (bijna massaloze laag): |Y12| -> U, faseverschuiving -> 0", () => {
    const p = dynamicPropertiesOfLayers(
      [{ kind: "mass", name: "licht", d: 0.1, lambda: 0.04, rho: 1e-3, c: 1 }],
      0.13,
      0.04,
    );
    expect(p.decrementFactor).toBeCloseTo(1, 6);
    expect(p.timeShift12).toBeLessThan(1e-4);
  });

  it("periode -> oneindig: Y12 -> U (meerlagig, met massa)", () => {
    const layers: DynamicLayer[] = [
      { kind: "mass", name: "beton", d: 0.2, lambda: 2.0, rho: 2400, c: 1000 },
      { kind: "mass", name: "EPS", d: 0.1, lambda: 0.035, rho: 20, c: 1450 },
      { kind: "resistance", name: "spouw", r: 0.17 },
      { kind: "mass", name: "baksteen", d: 0.1, lambda: 0.8, rho: 1800, c: 1000 },
    ];
    const p = dynamicPropertiesOfLayers(layers, 0.13, 0.04, 1e4 * 365 * 24 * 3600);
    expect(p.y12 / p.uSteady).toBeCloseTo(1, 6);
  });

  it("enkele homogene laag zonder oppervlakteweerstanden = gesloten oplossing λk/sinh(kd)", () => {
    for (const [d, lambda, rho, cp] of [
      [0.2, 2.0, 2400, 1000],
      [0.16, 0.04, 160, 2000],
      [0.05, 0.13, 500, 1600],
    ] as const) {
      const p = dynamicPropertiesOfLayers([{ kind: "mass", name: "x", d, lambda, rho, c: cp }], 0, 0);
      const ref = closedFormY12(d, lambda, rho, cp, 0, 0);
      expect(p.y12 / cAbs(ref)).toBeCloseTo(1, 10);
      const lagRef = -cArg(ref) * HOURS;
      expect(p.timeShift12).toBeCloseTo(lagRef < 0 ? lagRef + 24 : lagRef, 8);
    }
  });

  it("enkele homogene laag met Rsi/Rse = gesloten oplossing", () => {
    const [d, lambda, rho, cp] = [0.3, 0.8, 1800, 1000];
    const p = dynamicPropertiesOfLayers([{ kind: "mass", name: "x", d, lambda, rho, c: cp }], 0.13, 0.04);
    const ref = closedFormY12(d, lambda, rho, cp, 0.13, 0.04);
    expect(p.y12 / cAbs(ref)).toBeCloseTo(1, 10);
    let lagRef = -cArg(ref) * HOURS;
    if (lagRef < 0) lagRef += 24;
    expect(p.timeShift12).toBeCloseTo(lagRef, 8);
  });

  it("dikke laag zonder oppervlakteweerstand: admittantie -> λ·sqrt(2)/δ met 3 h voorijling", () => {
    const [lambda, rho, cp] = [2.0, 2400, 1000];
    const delta = Math.sqrt((lambda * PERIOD_24H_S) / (Math.PI * rho * cp));
    const p = dynamicPropertiesOfLayers([{ kind: "mass", name: "x", d: 20 * delta, lambda, rho, c: cp }], 0, 0);
    expect(p.y11 / ((lambda * Math.SQRT2) / delta)).toBeCloseTo(1, 8);
    expect(p.timeShift11).toBeCloseTo(3, 8);
  });

  it("determinant van een laagmatrix is 1 (reciprociteit)", () => {
    const z = layerMatrix(0.2, 2.0, 2400, 1000);
    const det = {
      re: z.z11.re * z.z22.re - z.z11.im * z.z22.im - (z.z12.re * z.z21.re - z.z12.im * z.z21.im),
      im: z.z11.re * z.z22.im + z.z11.im * z.z22.re - (z.z12.re * z.z21.im + z.z12.im * z.z21.re),
    };
    expect(det.re).toBeCloseTo(1, 10);
    expect(det.im).toBeCloseTo(0, 10);
  });

  it("symmetrische opbouw: Y11 = Y22 en κ1 = κ2", () => {
    const m: DynamicLayer = { kind: "mass", name: "steen", d: 0.1, lambda: 0.8, rho: 1800, c: 1000 };
    const p = dynamicPropertiesOfLayers(
      [m, { kind: "mass", name: "MW", d: 0.1, lambda: 0.035, rho: 30, c: 1030 }, m],
      0.13,
      0.13,
    );
    expect(p.y11).toBeCloseTo(p.y22, 10);
    expect(p.kappa1).toBeCloseTo(p.kappa2, 10);
  });
});

describe("dynamicThermal - koppeling met de Rc-calculator", () => {
  it("gebruikt dezelfde Rsi/Rse en dezelfde U als calculateRc bij een homogene opbouw", () => {
    const layers = [
      { materialId: "afwerking-stucwerk-gips", thickness: 10 },
      { materialId: "metselwerk-kalkzandsteen", thickness: 100 },
      { materialId: "isolatie-kunststof-pir", thickness: 110 },
      { materialId: "spouw-spouw-niet-gevent-rd-0-17", thickness: 40 },
      { materialId: "metselwerk-b4-gevelklinkers", thickness: 100 },
    ];
    const rc = calculateRc(layers, "wall");
    const r = calculateDynamic(layers, "wall");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.props.uSteady).toBeCloseTo(rc.uValue, 12);
    expect(r.inhomogeneousIgnored).toBe(false);
  });

  it("folie met alleen sd wordt verwaarloosd (zoals in de Rc-calculator)", () => {
    const base = [
      { materialId: "plaatmateriaal-gipskartonplaat", thickness: 12.5 },
      { materialId: "isolatie-mineraal-minerale-wol-platen", thickness: 140 },
    ];
    const withFoil = [base[0]!, { materialId: "folie-dampremmend-pe-folie-0-15mm", thickness: 0.15 }, base[1]!];
    const a = calculateDynamic(base, "wall");
    const b = calculateDynamic(withFoil, "wall");
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(b.props.y12).toBeCloseTo(a.props.y12, 12);
    expect(b.neglectedLayers).toEqual(["PE-folie 0.15mm"]);
  });

  it("onbekende c: geen uitkomst, reden noemt het materiaal", () => {
    const r = calculateDynamic(
      [
        { materialId: "afwerking-leemstuc", thickness: 15 },
        { materialId: "isolatie-natuurlijk-houtvezelplaat-droog", thickness: 100 },
      ],
      "wall",
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe("niet te berekenen: c ontbreekt voor Leemstuc");
  });

  it("onbekend materiaal: geen uitkomst", () => {
    const r = calculateDynamic([{ materialId: "revit-x", thickness: 100, lambdaOverride: 0.5 }], "wall");
    expect(r.ok).toBe(false);
  });

  it("stijlen: homogene opbouw gerekend en gemeld", () => {
    const r = calculateDynamic(
      [
        { materialId: "plaatmateriaal-gipskartonplaat", thickness: 12.5 },
        {
          materialId: "isolatie-mineraal-minerale-wol-platen",
          thickness: 140,
          stud: { materialId: "hout-naaldhout", width: 38, spacing: 600 },
        },
      ],
      "wall",
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.inhomogeneousIgnored).toBe(true);
  });
});

/**
 * Plausibiliteit tegen de tabel uit het plannergesprek van 06-11-2026
 * (enkele laag R = 4: houtvezelplaat ca. 10 u / f ca. 0,07; minerale wol
 * ca. 3 u / f ca. 0,45). VERGELIJKING, GEEN REFERENTIE: alleen de ordening
 * wordt getoetst; de absolute waarden en de verschillen staan in LEVERING.md.
 */
describe("dynamicThermal - plausibiliteit (tabel 06-11, alleen vergelijking)", () => {
  const singleLayerR4 = (materialId: string, lambda: number) =>
    calculateDynamic([{ materialId, thickness: 4 * lambda * 1000 }], "wall");

  it("houtvezelplaat R=4 heeft meer faseverschuiving en meer demping dan minerale wol R=4", () => {
    const hv = singleLayerR4("isolatie-natuurlijk-houtvezelplaat-droog", 0.045);
    const mw = singleLayerR4("isolatie-mineraal-minerale-wol-platen", 0.035);
    expect(hv.ok && mw.ok).toBe(true);
    if (!hv.ok || !mw.ok) return;
    expect(hv.props.uSteady).toBeCloseTo(mw.props.uSteady, 6);
    expect(hv.props.timeShift12).toBeGreaterThan(mw.props.timeShift12 + 3);
    expect(hv.props.decrementFactor).toBeLessThan(mw.props.decrementFactor);
  });
});
