/**
 * 3D-warmtekern via WASM, zoals de browser hem gebruikt, plus het model, de
 * verificatiegevallen, de bestanden en de f-toets van het scherm "3D-detail".
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

import { bronHash3d } from "../../scripts/thermal3d-bronhash.mjs";
import standaardhoek2d from "../../../tests/verification/thermal2d_standaardhoek/input.json";
import type { T2dInvoer } from "../types/thermal2d";
import { laadKern as laadKern2d, type Thermal2dKern } from "./thermal2dKern";
import { bemonsterSnede, celIndex, isothermOpSnede, temperatuurOp3d } from "./thermal3dBeeld";
import { laadKern, Thermal3dFout, type Thermal3dKern } from "./thermal3dKern";
import {
  BESTAND_SCHEMA,
  CELLEN_VERFIJNING_MAX,
  type Detail3d,
  bevestigDelen,
  chiTermen,
  delenCompleet,
  fEisBbl,
  markeerDelenVerouderd,
  herstelDetail3d,
  leegDetail3d,
  losVanVoorbeeld,
  maakVoorbeeld,
  metParameters,
  naarBestand,
  naarInvoer3d,
  randNormaal,
  schatCellen,
  snede2d,
  snedeInvoer2d,
  uitBestand,
  voorbeeldAnkerDoorIsolatie,
  voorbeeldBalkDoorGevel,
  voorbeeldHoekMetDak,
} from "./thermal3dModel";
import { buildThermal3dReportData } from "./thermal3dReportBuilder";
import { GEVALLEN_3D, REKENKERN_BRONHASH_3D, toetsGeval3d } from "./thermal3dVerificatie";

const ROOT = resolve(__dirname, "../../..");
let kern: Thermal3dKern;
let kern2d: Thermal2dKern;

beforeAll(async () => {
  kern = await laadKern(readFileSync(resolve(ROOT, "frontend/src/wasm/thermal3d.wasm")));
  kern2d = await laadKern2d(readFileSync(resolve(ROOT, "frontend/src/wasm/thermal2d.wasm")));
});

describe("WASM-kern 3D", () => {
  it("is gebouwd uit de huidige Rust-bronnen", () => {
    const { sha256 } = JSON.parse(readFileSync(resolve(ROOT, "frontend/src/wasm/thermal3d.bron.json"), "utf8")) as { sha256: string };
    expect(sha256, "draai: npm run build:thermal3d").toBe(bronHash3d(ROOT));
    expect(REKENKERN_BRONHASH_3D).toMatch(/^[0-9a-f]{8}$/);
  });

  it.each(GEVALLEN_3D.map((g) => [g.id, g] as const))("verificatiegeval %s slaagt met zijn expected.json", (_id, geval) => {
    const { uitvoer } = kern.bereken(geval.invoer, false);
    const uit2d = geval.verwacht.vergelijk_2d ? kern2d(standaardhoek2d as T2dInvoer) : null;
    const toets = toetsGeval3d(geval, uitvoer, uit2d);
    const gefaald = toets.regels.filter((r) => r.ok === false).map((r) => `${r.label}: ${r.berekend} tegen ${r.verwacht} (${r.grens})`);
    expect(gefaald).toEqual([]);
    expect(toets.geslaagd).toBe(true);
    expect(toets.regels.length).toBeGreaterThan(1);
  }, 60_000);

  it("de gevallen zijn drie referenties en een regressie", () => {
    expect(GEVALLEN_3D.map((g) => g.verwacht.soort ?? "referentie")).toEqual(["referentie", "referentie", "referentie", "regressie"]);
  });

  it("geeft het veld met celtemperaturen en omtrekvlakjes terug", () => {
    const wand = GEVALLEN_3D.find((g) => g.id === "thermal3d_wand-1d")!;
    const { uitvoer, veld } = kern.bereken(wand.invoer, true);
    expect(veld).not.toBeNull();
    expect(veld!.t.length).toBe(uitvoer.rooster.cellen_totaal);
    expect(veld!.lambda.length).toBe(uitvoer.rooster.cellen_totaal);
    expect(veld!.vlakken.length % 8).toBe(0);
    // Grensvlak op x = 100 mm: temperatuur tussen binnen en buiten, 1D exact 18,384.
    const t = temperatuurOp3d(veld!, 99, 500, 500);
    expect(t).toBeGreaterThan(18.38);
    expect(t).toBeLessThan(19.1);
    expect(Number.isNaN(temperatuurOp3d(veld!, 500, 500, 500))).toBe(true);
    // Binnenvlakjes (rand 0) hebben de hoogste oppervlaktetemperatuur.
    let tBinnen = 0;
    for (let f = 0; f < veld!.vlakken.length; f += 8) if (veld!.vlakken[f] === 0) tBinnen = veld!.vlakken[f + 7]!;
    expect(tBinnen).toBeCloseTo(19.0867, 3);
    expect(kern.geheugenBytes()).toBeGreaterThan(0);
  });

  it("meldt een invoerfout leesbaar", () => {
    const inv = structuredClone(GEVALLEN_3D[0]!.invoer);
    inv.randen[0]!.rs = null;
    expect(() => kern.bereken(inv, false)).toThrow(Thermal3dFout);
    expect(() => kern.bereken(inv, false)).toThrow(/Rs ontbreekt/);
  });
});

describe("voorbeelden", () => {
  const voorbeelden: [string, () => Detail3d][] = [
    ["hoek met dak", () => voorbeeldHoekMetDak()],
    ["balk door gevel", () => voorbeeldBalkDoorGevel()],
    ["anker door isolatie", () => voorbeeldAnkerDoorIsolatie()],
  ];

  it.each(voorbeelden)("%s rekent door met een zinnige uitkomst en blijft onder 300 k cellen", (_naam, maak) => {
    const d = maak();
    expect(d.voorbeeld).not.toBeNull();
    expect(schatCellen(d)).toBeLessThan(300_000);
    const inv = naarInvoer3d({ ...d, controleVerfijning: false });
    const { uitvoer } = kern.bereken(inv, false);
    expect(uitvoer.l3d).toBeGreaterThan(0);
    expect(uitvoer.f_rsi).toBeGreaterThan(0.5);
    expect(uitvoer.f_rsi).toBeLessThan(1);
    expect(uitvoer.oplosser.balansfout).toBeLessThan(1e-6);
    expect(uitvoer.waarschuwingen.filter((w) => !w.includes("op de omtrek"))).toEqual([]);
    // De schatting van het aantal cellen klopt met het rooster van de kern.
    expect(schatCellen(d)).toBe(uitvoer.rooster.cellen_totaal);
  }, 60_000);

  it("hoek met dak: zonder bepaalde ψ geen χ, met ψ uit de 2D-snede wel (review 27-12)", () => {
    const d = voorbeeldHoekMetDak();
    expect(delenCompleet(d)).toBe(false);
    expect(d.delenLijn.every((x) => x.psi === null)).toBe(true);
    const inv = naarInvoer3d({ ...d, controleVerfijning: false });
    expect(inv.delen_vlak).toEqual([]);
    expect(inv.delen_lijn).toEqual([]);
    const { uitvoer } = kern.bereken(inv, false);
    expect(uitvoer.chi).toBeNull();
    const termen = chiTermen(d, uitvoer);
    expect(termen.chi).toBeNull();
    expect(termen.compleet).toBe(false);
    expect(termen.l3dMinUa).toBeCloseTo(uitvoer.l3d! - d.delenVlak.reduce((s, x) => s + x.u * x.oppervlak, 0), 9);
    // ψ per lijn uit de 2D-kern, daarna is χ bepaald en gelijk aan de kern met alle delen.
    const metPsi: Detail3d = { ...d, delenLijn: d.delenLijn.map((x) => ({ ...x, psi: kern2d(snedeInvoer2d(d, x.snede!)!).psi! })) };
    expect(delenCompleet(metPsi)).toBe(true);
    const uit2 = kern.bereken(naarInvoer3d({ ...metPsi, controleVerfijning: false }), false).uitvoer;
    const t2 = chiTermen(metPsi, uit2);
    expect(t2.chi).not.toBeNull();
    expect(t2.chi!).toBeCloseTo(uit2.chi!, 9);
    expect(t2.chi!).toBeGreaterThan(-0.05);
    expect(t2.chi!).toBeLessThan(0.05);
    // Blok wijzigen markeert de delen als verouderd: χ achtergehouden tot bevestiging.
    const verouderd = markeerDelenVerouderd(metPsi);
    expect(chiTermen(verouderd, uit2).chi).toBeNull();
    expect(chiTermen(verouderd, uit2).verouderd).toBe(true);
    expect(chiTermen(bevestigDelen(verouderd), uit2).chi).toBeCloseTo(uit2.chi!, 9);
    // Negatieve ψ telt op (teken in de term).
    const neg: Detail3d = { ...metPsi, delenLijn: [{ ...metPsi.delenLijn[0]!, psi: -0.05 }, ...metPsi.delenLijn.slice(1)] };
    expect(chiTermen(neg, uit2).lijn[0]!.waarde).toBeCloseTo(-0.05, 9);
  }, 120_000);

  it("balk door gevel: Rs binnen boven de balk 0,17 (warmte omlaag) en onder 0,10 (omhoog)", () => {
    const d = voorbeeldBalkDoorGevel();
    const rs = (naam: string) => d.randen.find((r) => r.naam === naam)!.rs;
    expect(rs("binnen balk boven")).toBe(0.17);
    expect(rs("binnen balk onder")).toBe(0.1);
    expect(d.randen.find((r) => r.naam === "binnen gevel")!.rs).toBe(0.13);
  });

  it("balk en anker geven een positieve chi als puntkoudebrug (geen lijnvormige delen)", () => {
    for (const maak of [voorbeeldBalkDoorGevel, voorbeeldAnkerDoorIsolatie]) {
      const d = maak();
      expect(d.delenLijn).toEqual([]);
      const { uitvoer } = kern.bereken(naarInvoer3d({ ...d, controleVerfijning: false }), false);
      const termen = chiTermen(d, uitvoer);
      expect(termen.vlak).toHaveLength(1);
      expect(uitvoer.chi).toBeGreaterThan(0);
      expect(uitvoer.chi!).toBeCloseTo(uitvoer.l3d! - termen.vlak[0]!.waarde, 9);
    }
  }, 60_000);

  it("het anker verhoogt L3D ten opzichte van de wand zonder anker", () => {
    const met = voorbeeldAnkerDoorIsolatie();
    const zonder = { ...met, blokken: met.blokken.filter((b) => b.naam !== "anker") };
    const a = kern.bereken(naarInvoer3d({ ...met, controleVerfijning: false }), false).uitvoer;
    const b = kern.bereken(naarInvoer3d({ ...zonder, controleVerfijning: false }), false).uitvoer;
    expect(a.l3d!).toBeGreaterThan(b.l3d!);
    // Zonder anker is de wand 1D: chi = 0 op afronding.
    expect(Math.abs(b.chi!)).toBeLessThan(1e-6);
  }, 60_000);

  it("parameters veranderen de maten en een handmatige wijziging maakt het een eigen detail", () => {
    const d = voorbeeldHoekMetDak();
    const groter = metParameters(d, { ...d.voorbeeld!.parameters, been: 1500 });
    expect(groter.voorbeeld!.parameters.been).toBe(1500);
    expect(Math.max(...groter.blokken.map((b) => b.x + b.dx))).toBe(1500 + 350);
    expect(groter.delenVlak[0]!.oppervlak).toBeCloseTo(1.5, 9);
    expect(losVanVoorbeeld(groter).voorbeeld).toBeNull();
    // Te kleine waarde valt terug op de standaard.
    expect(metParameters(d, { ...d.voorbeeld!.parameters, been: 10 }).voorbeeld!.parameters.been).toBe(1000);
  });

  it("de 2D-snede van de hoek met dak geeft een psi voor de hoek met de 2D-kern", () => {
    const d = voorbeeldHoekMetDak();
    const hoek = d.delenLijn[0]!;
    expect(hoek.snede).toEqual({ as: "z", plaats: 500 });
    const snede = snede2d(d, hoek.snede!);
    expect(snede.rechthoeken).toHaveLength(6);
    expect(snede.randen.filter((r) => r.soort === "binnen")).toHaveLength(2);
    expect(snede.randen.filter((r) => r.soort === "buiten")).toHaveLength(2);
    expect(snede.delen).toHaveLength(2);
    const inv = snedeInvoer2d(d, hoek.snede!)!;
    const uit = kern2d(inv);
    expect(uit.psi).not.toBeNull();
    expect(Math.abs(uit.psi!)).toBeLessThan(0.3);
    // Snede door het dak (y-vlak): gevel en dak als L-vorm.
    const dakInv = snedeInvoer2d(d, d.delenLijn[1]!.snede!)!;
    expect(dakInv.rechthoeken.length).toBeGreaterThanOrEqual(5);
    expect(dakInv.randen.some((r) => r.soort === "binnen")).toBe(true);
    // Een vlak buiten het materiaal: niets te snijden.
    expect(snedeInvoer2d(d, { as: "z", plaats: 5000 })).toBeNull();
  }, 60_000);
});

describe("model", () => {
  it("randNormaal vindt de as loodrecht op het vlak", () => {
    expect(randNormaal({ x1: 0, y1: 0, z1: 0, x2: 0, y2: 5, z2: 5 })).toBe("x");
    expect(randNormaal({ x1: 0, y1: 1, z1: 0, x2: 5, y2: 1, z2: 5 })).toBe("y");
    expect(randNormaal({ x1: 0, y1: 0, z1: 0, x2: 5, y2: 5, z2: 5 })).toBeNull();
  });

  it("f-eis volgt Bbl tabel 4.117", () => {
    expect(fEisBbl("woon")).toBe(0.65);
    expect(fEisBbl("kantoor")).toBe(0.5);
    expect(fEisBbl("sport")).toBe(0.5);
    expect(fEisBbl("overig")).toBeNull();
    expect(fEisBbl("bouwwerkGeenGebouw")).toBeNull();
  });

  it("bestand met extreme rasterinstellingen valt terug op de standaard (Ollama-review 27-12)", () => {
    const d = voorbeeldAnkerDoorIsolatie();
    const tekst = JSON.stringify({ schema: BESTAND_SCHEMA, detail: { ...d, raster: { minCel: 1e-9, maxCel: 50, groei: 1, minAantal: 1e9 } } });
    const terug = uitBestand(tekst);
    expect(terug.raster.minCel).toBe(d.raster.minCel);
    expect(terug.raster.minAantal).toBe(d.raster.minAantal);
  });

  it("rasterschatting negeert randcoördinaten buiten de blokken, zoals de kern (review 27-12)", () => {
    const d = voorbeeldAnkerDoorIsolatie();
    const groter: Detail3d = { ...d, randen: [...d.randen, { id: "extra", omgevingId: d.buitenId, x1: 0, y1: -100, z1: 0, x2: 0, y2: 700, z2: 600, rs: 0.04 }] };
    expect(schatCellen(groter)).toBe(schatCellen(d));
  });

  it("naarInvoer3d weigert een blok zonder lambda en zet de verfijning uit boven de grens", () => {
    const d = leegDetail3d();
    d.blokken.push({ id: "a", materiaalId: "bestaat-niet", lambdaEigen: null, x: 0, y: 0, z: 0, dx: 100, dy: 100, dz: 100 });
    expect(() => naarInvoer3d(d)).toThrow(/geen lambda/);
    const groot = voorbeeldHoekMetDak();
    groot.raster = { minCel: 2, maxCel: 10, groei: 1.2, minAantal: 3 };
    expect(schatCellen(groot)).toBeGreaterThan(CELLEN_VERFIJNING_MAX);
    expect(naarInvoer3d(groot).controle_verfijning).toBe(false);
    expect(naarInvoer3d(voorbeeldHoekMetDak()).controle_verfijning).toBe(true);
  });

  it("bestand: opslaan en openen geeft hetzelfde detail; onzin wordt geweigerd", () => {
    const d = voorbeeldBalkDoorGevel();
    const tekst = naarBestand(d);
    expect(JSON.parse(tekst).schema).toBe(BESTAND_SCHEMA);
    expect(uitBestand(tekst)).toEqual(d);
    expect(() => uitBestand("{")).toThrow(/JSON/);
    expect(() => uitBestand(JSON.stringify({ schema: "anders", detail: d }))).toThrow(/bestandsformaat/);
    expect(() => uitBestand(JSON.stringify({ schema: BESTAND_SCHEMA, detail: { omgevingen: [] } }))).toThrow(/geldig 3D-detail/);
    expect(herstelDetail3d(null)).toBeNull();
    // Oudere versie zonder nieuwe velden krijgt standaarden.
    const kaal = herstelDetail3d({ omgevingen: d.omgevingen, blokken: d.blokken, randen: d.randen });
    expect(kaal?.gebruiksfunctie).toBe("woon");
    expect(kaal?.raster.minCel).toBe(5);
    expect(kaal?.binnenId).toBe("binnen");
  });

  it("rapportdata bevat de aftrekking van chi en de f-toets", async () => {
    const d = voorbeeldAnkerDoorIsolatie();
    const { uitvoer } = kern.bereken(naarInvoer3d({ ...d, controleVerfijning: false }), false);
    const data = await buildThermal3dReportData({ detail: d, uitvoer, gebruiksfunctieLabel: "Woonfunctie" });
    expect(data.template).toBe("standaard_rapport");
    const secties = data.sections as { title: string; content: { type: string; title?: string; rows?: string[][] }[] }[];
    expect(secties.map((s) => s.title)).toEqual(["Invoer", "Resultaat", "Rekencontrole en status"]);
    const chi = secties[1]!.content.find((c) => c.title?.startsWith("Puntwarmte"))!;
    expect(chi.rows!.at(-1)![0]).toMatch(/^χ = L3D/);
    const f = secties[1]!.content.find((c) => c.title?.startsWith("Binnenoppervlakte"))!;
    expect(f.rows!.some((r) => r[0] === "Waarde Bbl tabel 4.117" && r[1] === "0.65")).toBe(true);
    expect(JSON.stringify(data)).toContain("NEN 2778");
  }, 60_000);
});

describe("beeld", () => {
  it("celIndex en bemonstering van een snijvlak", () => {
    expect(celIndex([0, 10, 20], 5)).toBe(0);
    expect(celIndex([0, 10, 20], 10)).toBe(1);
    expect(celIndex([0, 10, 20], 20)).toBe(1);
    expect(celIndex([0, 10, 20], 25)).toBe(-1);
    const wand = GEVALLEN_3D.find((g) => g.id === "thermal3d_wand-1d")!;
    const { veld } = kern.bereken(wand.invoer, true);
    const b = bemonsterSnede(veld!, "z", 500, 32);
    expect(b.n).toBe(32);
    // Links (x klein) warm, rechts koud; het veld beslaat precies de wand, dus overal materiaal.
    expect(b.t[0]!).toBeGreaterThan(b.t[20]!);
    expect(b.t.every((v) => Number.isFinite(v))).toBe(true);
    expect(b.h1).toBe(240);
    const lijnen = isothermOpSnede(b, 10);
    expect(lijnen.length).toBeGreaterThan(10);
    // De 10 °C-isotherm staat verticaal in een 1D-wand: constante kolom.
    const kolommen = new Set(lijnen.map((l) => Math.round(l[0] * 10)));
    expect(kolommen.size).toBeLessThanOrEqual(2);
  });
});
