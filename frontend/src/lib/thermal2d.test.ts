/**
 * 2D-warmtekern via WASM, zoals de browser hem gebruikt, plus het model en de
 * weergavefuncties van het scherm "2D-detail".
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

import { bronHash } from "../../scripts/thermal2d-bronhash.mjs";
import type { T2dInvoer, T2dVeld } from "../types/thermal2d";
import { CONSTRUCTION_CATALOGUE } from "./constructionCatalogue";
import { calculateRc } from "./rcCalculation";
import { isotherm, isothermNiveaus, kleurCss, labelPlaats, rasterVerschil, temperatuurOp } from "./thermal2dBeeld";
import { laadKern, Thermal2dFout, type Thermal2dKern } from "./thermal2dKern";
import {
  type Detail,
  deelsGedekt,
  leegDetail,
  markeerRand,
  naarInvoer,
  omtrek,
  rekenLambda,
  ruimRandenOp,
  uVanSnede,
  voorbeeldDagkant,
  voorbeeldHoek,
} from "./thermal2dModel";

const ROOT = resolve(__dirname, "../../..");
let kern: Thermal2dKern;

beforeAll(async () => {
  kern = await laadKern(readFileSync(resolve(ROOT, "frontend/src/wasm/thermal2d.wasm")));
});

/** Wandstrook van 200 mm hoog met de lagen van binnen (links) naar buiten. */
function wandDetail(lagen: { materialId: string; thickness: number; lambdaOverride?: number }[], rs: { rSi: number; rSe: number }): Detail {
  let detail: Detail = { ...leegDetail(), rsi: rs.rSi, rse: rs.rSe };
  let x = 0;
  for (const [i, l] of lagen.entries()) {
    detail.rechthoeken.push({ id: String(i), materiaalId: l.materialId, x, y: 0, b: l.thickness, h: 200, lambdaEigen: l.lambdaOverride ?? null });
    x += l.thickness;
  }
  detail = markeerRand(detail, { x1: 0, y1: 0, x2: 0, y2: 200 }, "binnen");
  return markeerRand(detail, { x1: x, y1: 0, x2: x, y2: 200 }, "buiten");
}

describe("WASM-kern", () => {
  it("is gebouwd uit de huidige Rust-bronnen", () => {
    const { sha256 } = JSON.parse(readFileSync(resolve(ROOT, "frontend/src/wasm/thermal2d.bron.json"), "utf8")) as { sha256: string };
    expect(sha256, "draai: npm run build:thermal2d").toBe(bronHash(ROOT));
  });

  it.each(["iso10211-geval-1", "iso10211-geval-2"])("%s: gepubliceerde waarden", (geval) => {
    const lees = (b: string) => JSON.parse(readFileSync(resolve(ROOT, `tests/verification/thermal2d_${geval}/${b}.json`), "utf8"));
    const uit = kern(lees("input") as T2dInvoer);
    const verwacht = lees("expected") as { temperaturen: Record<string, number>; tolerantie_t: number };
    for (const m of uit.meetpunten) {
      expect(Math.abs(m.t - verwacht.temperaturen[m.naam]!), m.naam).toBeLessThanOrEqual(verwacht.tolerantie_t);
    }
  });

  it("test d (dagkant H001): 1D-controle, psi onder forfaitair, fRsi boven de eis", () => {
    const invoer = JSON.parse(readFileSync(resolve(ROOT, "tests/verification/thermal2d_dagkant-h001/input.json"), "utf8")) as T2dInvoer;
    const uit = kern(invoer);
    const dt = invoer.t_binnen - invoer.t_buiten;
    const ver = uit.randen.find((r) => r.naam === "binnen wand ver")!;
    const uVer = ver.warmtestroom / (ver.lengte / 1000) / dt;
    expect(Math.abs(uVer - invoer.delen_1d[0]!.u) / invoer.delen_1d[0]!.u).toBeLessThan(0.005);
    expect(uit.psi!).toBeGreaterThan(0);
    expect(uit.psi!).toBeLessThan(0.19);
    expect(Math.abs(uit.verdubbeling!.verschil_psi!)).toBeLessThan(0.02);
    // fRsi ter informatie (geen Bbl-toets: kozijn en glas vallen buiten art. 4.119, NEN 2778 niet in het corpus)
    expect(uit.f_rsi!).toBeGreaterThan(0.65);
    expect(uit.f_rsi!).toBeLessThan(0.75);
  });

  it("test e (Febelcem S01-08): L2D, psi en f binnen de vooraf vastgelegde tolerantie", () => {
    const invoer = JSON.parse(readFileSync(resolve(ROOT, "tests/verification/thermal2d_febelcem-s01-08/input.json"), "utf8")) as T2dInvoer;
    const uit = kern(invoer);
    const dt = invoer.t_binnen - invoer.t_buiten;
    const gevel = invoer.delen_1d[0]!;
    const ver = uit.randen.find((r) => r.naam === "binnen wand ver")!;
    const uVer = ver.warmtestroom / (ver.lengte / 1000) / dt;
    expect(Math.abs(uVer - gevel.u) / gevel.u).toBeLessThan(0.005);
    // Fiche: Q 28,79 W bij 1 m gevel + 1 m raam en 30 K; psi 0,040; f 0,85 (Tsi 15,40 °C).
    const l2d1m = uit.l2d - gevel.u * (gevel.lengte / 1000 - 1);
    expect(Math.abs(l2d1m - 0.9597)).toBeLessThanOrEqual(0.015);
    expect(Math.abs(uit.psi! - 0.04)).toBeLessThanOrEqual(0.015);
    expect(Math.abs(uit.f_rsi! - 0.847)).toBeLessThanOrEqual(0.03);
    expect(Math.abs(uit.verdubbeling!.verschil_psi!)).toBeLessThan(0.02);
  });

  it("meldt omtrekstukken die na het vergroten van een rechthoek maar deels een rand hebben", () => {
    const detail = wandDetail([{ materialId: "metselwerk-kalkzandsteen", thickness: 200, lambdaOverride: 0.05 }], { rSi: 0.13, rSe: 0.04 });
    expect(deelsGedekt(detail)).toEqual([]);
    const groter = ruimRandenOp({ ...detail, rechthoeken: detail.rechthoeken.map((r) => ({ ...r, h: 2000 })) });
    const melding = deelsGedekt(groter);
    expect(melding.map((m) => [m.lengte, m.gedekt])).toEqual([
      [2000, 200],
      [2000, 200],
    ]);
    // De kern rekent het onbedekte deel adiabatisch en waarschuwt niet; met de
    // randen over de volle 2000 mm is L2D ruwweg tien keer zo groot.
    let volledig = markeerRand(groter, { x1: 0, y1: 0, x2: 0, y2: 2000 }, "binnen");
    volledig = markeerRand(volledig, { x1: 200, y1: 0, x2: 200, y2: 2000 }, "buiten");
    const uit = kern(naarInvoer(groter));
    expect(uit.waarschuwingen).toEqual([]);
    expect(uit.l2d).toBeLessThan(0.2 * kern(naarInvoer(volledig)).l2d);
  });

  it("voorbeeld dagkant is dezelfde invoer als het verificatiebestand", () => {
    const bestand = JSON.parse(readFileSync(resolve(ROOT, "tests/verification/thermal2d_dagkant-h001/input.json"), "utf8")) as T2dInvoer;
    const invoer = naarInvoer(voorbeeldDagkant());
    expect(invoer.rechthoeken.map((r) => [r.x, r.y, r.b, r.h, r.lambda])).toEqual(
      bestand.rechthoeken.map((r) => [r.x, r.y, r.b, r.h, r.lambda]),
    );
    expect(invoer.rechthoeken.map((r) => r.naam)).toEqual(bestand.rechthoeken.map((r, i) => `${i + 1} ${r.naam}`));
    expect(invoer.randen.map((r) => [r.soort, r.x1, r.y1, r.x2, r.y2, r.rs])).toEqual(
      bestand.randen.map((r) => [r.soort, r.x1, r.y1, r.x2, r.y2, r.rs]),
    );
    expect(invoer.delen_1d).toEqual(bestand.delen_1d);
    expect(Math.abs(kern(invoer).psi! - kern(bestand).psi!)).toBeLessThan(1e-9);
  });

  it("geeft een invoerfout door als leesbare melding en blijft bruikbaar", () => {
    const invoer = naarInvoer(voorbeeldHoek());
    expect(() => kern({ ...invoer, t_buiten: 20 })).toThrow(Thermal2dFout);
    expect(() => kern({ ...invoer, t_buiten: 20 })).toThrow(/verschillen/);
    expect(kern(invoer).l2d).toBeGreaterThan(0);
  });
});

describe("1D-wand: U gelijk aan de Rc-calculator", () => {
  // Alle catalogusopbouwen zonder stijlen. Lagen met R = 0 (folie) dragen in de
  // Rc-calculator niets bij en vallen weg.
  const gevallen = CONSTRUCTION_CATALOGUE.flatMap((c) => {
    if (!c.layers?.length || c.layers.some((l) => l.stud)) return [];
    const rc = calculateRc(c.layers, c.verticalPosition);
    return [{ naam: c.name, rc, lagen: c.layers.filter((_, i) => rc.layers[i]!.r > 0) }];
  });

  it("dekt meerdere opbouwen", () => expect(gevallen.length).toBeGreaterThan(5));

  it.each(gevallen)("$naam", ({ rc, lagen }) => {
    const detail = wandDetail(lagen, rc);
    const uit = kern(naarInvoer(detail));
    const u = uit.l2d / 0.2;
    expect(Math.abs(u / rc.uValue - 1)).toBeLessThan(0.005);
    expect(uVanSnede(detail, "horizontaal", 100)! / rc.uValue).toBeCloseTo(1, 6);
  });
});

describe("model van het detail", () => {
  it("voorbeeldhoek rekent, met psi en convergentie onder 1 %", () => {
    const uit = kern(naarInvoer(voorbeeldHoek()));
    expect(uit.waarschuwingen).toEqual([]);
    expect(uit.psi!).toBeGreaterThan(0);
    expect(uit.verdubbeling!.verschil_psi!).toBeLessThan(0.01);
    expect(uit.f_rsi!).toBeGreaterThan(0.8);
  });

  it("omtrek van een L-vorm heeft zes stukken", () => {
    expect(omtrek(voorbeeldHoek().rechthoeken)).toHaveLength(6);
  });

  it("omtrek volgt een gat in het materiaal", () => {
    const r = (id: string, x: number, y: number, b: number, h: number) => ({ id, x, y, b, h, materiaalId: "m", lambdaEigen: 1 });
    const ring = [r("l", 0, 0, 10, 30), r("r", 20, 0, 10, 30), r("o", 10, 0, 10, 10), r("b", 10, 20, 10, 10)];
    expect(omtrek(ring)).toHaveLength(8);
  });

  it("een rand opnieuw markeren vervangt de oude; adiabatisch haalt hem weg", () => {
    let d = voorbeeldHoek();
    const s = { x1: 0, y1: 0, x2: 0, y2: 1340 };
    d = markeerRand(d, s, "binnen");
    expect(d.randen).toHaveLength(4);
    d = markeerRand(d, s, "adiabatisch");
    expect(d.randen).toHaveLength(3);
  });

  it("ruimt randen op die niet meer op de omtrek liggen", () => {
    const d = voorbeeldHoek();
    expect(ruimRandenOp(d)).toBe(d);
    const zonder = ruimRandenOp({ ...d, rechthoeken: d.rechthoeken.map((r) => ({ ...r, x: r.x + 5 })) });
    expect(zonder.randen.every((r) => r.y1 === r.y2)).toBe(true);
  });

  it("spouw met vaste Rd krijgt d/Rd; folie zonder lambda geeft een melding", () => {
    const r = { id: "1", x: 0, y: 0, b: 40, h: 500, lambdaEigen: null };
    expect(rekenLambda({ ...r, materiaalId: "spouw-spouw-niet-gevent-rd-0-17" })).toBeCloseTo(0.04 / 0.17, 9);
    const sterk = { ...r, materiaalId: "spouw-spouw-sterk-gevent-rd-0" };
    expect(() => naarInvoer({ ...leegDetail(), rechthoeken: [sterk] })).toThrow(/eigen lambda/);
  });

  it("U van een snede die geen binnen- en buitenrand raakt is null", () => {
    expect(uVanSnede(voorbeeldHoek(), "horizontaal", 5000)).toBeNull();
    expect(uVanSnede({ ...voorbeeldHoek(), randen: [] }, "horizontaal", 1300)).toBeNull();
  });
});

describe("verschil met het verdubbelde raster", () => {
  const metPsi = (grof: number, fijn: number) => {
    const uit = kern(naarInvoer(voorbeeldHoek()));
    return rasterVerschil({ ...uit, psi: grof, verdubbeling: { ...uit.verdubbeling!, psi: fijn } })!;
  };

  it("waarschuwt niet bij psi rond 0 en wel bij een echt verschil", () => {
    expect(metPsi(1e-14, 5e-14).teGroot).toBe(false);
    expect(metPsi(0.05, 0.0502).teGroot).toBe(false);
    expect(metPsi(0.05, 0.052).teGroot).toBe(true);
    expect(metPsi(-0.05, -0.052).teGroot).toBe(true);
  });
});

describe("weergave van het veld", () => {
  // t = x op een raster van 2 x 1 cellen; rechtercel zonder materiaal.
  const veld: T2dVeld = { x: [0, 10, 20], y: [0, 10], t_cel: [5, null], t_knoop: [0, 10, null, 0, 10, null] };

  it("leest temperaturen af en geeft null buiten het materiaal", () => {
    expect(temperatuurOp(veld, 4, 7)).toBeCloseTo(4, 9);
    expect(temperatuurOp(veld, 15, 5)).toBeNull();
    expect(temperatuurOp(veld, 25, 5)).toBeNull();
  });

  it("isotherm ligt op de juiste plaats", () => {
    const stukken = isotherm(veld, 3);
    expect(stukken).toHaveLength(2);
    for (const [x1, , x2] of stukken) {
      expect(x1).toBeCloseTo(3, 9);
      expect(x2).toBeCloseTo(3, 9);
    }
  });

  it("zet labels verspreid langs de isotherm", () => {
    const stukken = isotherm(veld, 3);
    expect(labelPlaats(stukken, 0.1)!.y).toBeGreaterThan(labelPlaats(stukken, 0.9)!.y);
    expect(labelPlaats([], 0.5)).toBeNull();
  });

  it("kiest ronde niveaus en schaalkleuren", () => {
    expect(isothermNiveaus(0, 20)).toEqual([2, 4, 6, 8, 10, 12, 14, 16, 18]);
    expect(kleurCss(0.5)).toBe("rgb(240,239,236)");
  });
});
