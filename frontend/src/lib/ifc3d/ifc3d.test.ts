/**
 * IFC-scherm: zuivere functies (kubus, randklassen, herstel, voxels, materiaal)
 * en de kern via WASM op zelfgemaakte vormen (geen klantmodel in de repo).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

import { RAND_KLASSEN, type IfcCellen, type IfcInvoer, type IfcVerslag } from "../../types/ifc3d";
import { laadKern, type Thermal3dKern } from "../thermal3dKern";
import { bouwVoxels, materiaalKleur } from "./ifc3dBron";
import { materiaalHerkomst } from "./ifc3dMateriaal";
import { herstelIfc3d, kubusVan, leegIfc3d, naarInvoerRandklassen, naarSnedeInvoer, randklassenStandaard, snedePlaats, snijvlakTeDichtbij } from "./ifc3dModel";
import { aannamesIfc3d, buildIfc3dReportData } from "./ifc3dReportBuilder";

const WASM = resolve(__dirname, "../../wasm/thermal3d.wasm");

/** Doos als 12 driehoeken met de normaal naar buiten (zelfde helper als de Rust-tests). */
function doos(min: [number, number, number], max: [number, number, number]): { posities: number[]; indices: number[] } {
  const [x0, y0, z0] = min;
  const [x1, y1, z1] = max;
  const posities = [x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1];
  const indices = [
    0, 2, 1, 0, 3, 2, // onder (-z)
    4, 5, 6, 4, 6, 7, // boven (+z)
    0, 1, 5, 0, 5, 4, // -y
    2, 3, 7, 2, 7, 6, // +y
    0, 4, 7, 0, 7, 3, // -x
    1, 2, 6, 1, 6, 5, // +x
  ];
  return { posities, indices };
}

describe("ifc3dModel", () => {
  it("kubus rond het punt en de 1 m-waarschuwing", () => {
    const s = { ...leegIfc3d(), punt: [100, 200, 300] as [number, number, number], kubusMaat: 2000 };
    expect(kubusVan(s)).toEqual({ min: [-900, -800, -700], max: [1100, 1200, 1300] });
    expect(kubusVan({ punt: null, kubusMaat: 2000 })).toBeNull();
    expect(snijvlakTeDichtbij({ kubusMaat: 2000 })).toBe(false);
    expect(snijvlakTeDichtbij({ kubusMaat: 1500 })).toBe(true);
  });

  it("randklassen uit tabel C.2 en de kern-invoer in de vaste volgorde", () => {
    const r = randklassenStandaard();
    expect(r.binnen_wand.rs).toBe(0.13);
    expect(r.binnen_vloer.rs).toBe(0.17);
    expect(r.binnen_plafond.rs).toBe(0.1);
    expect(r.buiten_wand.rs).toBe(0.04);
    const s = leegIfc3d();
    s.randklassen.buiten_onder.rol = "adiabatisch";
    const inv = naarInvoerRandklassen(s);
    expect(inv.randen.map((x) => x.naam)).toEqual([...RAND_KLASSEN]);
    expect(inv.randen[0]!.omgeving).toBe("binnen");
    expect(inv.randen[3]!.omgeving).toBe("buiten");
    expect(inv.randen[5]!.omgeving).toBeNull();
    expect(inv.randen[5]!.rs).toBeNull();
    expect(inv.blokken).toEqual([]);
    expect(inv.controle_verfijning).toBe(false);
  });

  it("herstelt de snede-instellingen en vervangt onzin door de standaard", () => {
    const h = herstelIfc3d({ snede: { as: 2, plaats: 150, delen: [{ naam: "wand", u: 0.2, lengte: 900 }, { naam: "kapot" }, null] } })!;
    expect(h.snede).toEqual({ as: 2, plaats: 150, delen: [{ naam: "wand", u: 0.2, lengte: 900 }], verfijning: 2 });
    expect(herstelIfc3d({ snede: { as: 7, plaats: "x", verfijning: 99 } })!.snede).toEqual({ as: 1, plaats: null, delen: [], verfijning: 2 });
    expect(herstelIfc3d({})!.snede).toEqual(leegIfc3d().snede);
  });

  it("herstelt bewaarde instellingen en vervangt onzin door de standaard", () => {
    expect(herstelIfc3d(null)).toBeNull();
    const h = herstelIfc3d({ punt: [1, 2, "x"], kubusMaat: 99999, kierMm: 3, randklassen: { binnen_wand: { rol: "adiabatisch", rs: 99 } }, raster: { groei: 5 } })!;
    expect(h.punt).toBeNull();
    expect(h.kubusMaat).toBe(2000);
    expect(h.kierMm).toBe(3);
    expect(h.randklassen.binnen_wand.rol).toBe("adiabatisch");
    expect(h.randklassen.binnen_wand.rs).toBe(0.13);
    expect(h.raster.groei).toBe(1.5);
  });
});

describe("ifc3dMateriaal", () => {
  it("keuze gaat voor, onbekende naam blokkeert", () => {
    expect(materiaalHerkomst("volstrekt onbekend xyzzy", {}).lambda).toBeNull();
    expect(materiaalHerkomst("volstrekt onbekend xyzzy", {}).bron).toBe("onbekend");
    const eigen = materiaalHerkomst("volstrekt onbekend xyzzy", { "volstrekt onbekend xyzzy": { materiaalId: null, lambda: 0.5 } });
    expect(eigen.lambda).toBe(0.5);
    expect(eigen.bron).toBe("eigen");
  });
});

describe("voxelbeeld", () => {
  it("telt alleen zichtbare celzijden", () => {
    const verslag = { x: [0, 10, 20], y: [0, 10], z: [0, 10] } as unknown as IfcVerslag;
    const een: IfcCellen = { materiaal: Int32Array.from([0, -1]), element: Int32Array.from([0, -1]), lucht: Uint8Array.from([0, 2]) };
    expect(bouwVoxels(verslag, een, materiaalKleur, null, false).vlakken).toBe(6);
    const twee: IfcCellen = { materiaal: Int32Array.from([0, 0]), element: Int32Array.from([0, 0]), lucht: Uint8Array.from([0, 0]) };
    expect(bouwVoxels(verslag, twee, materiaalKleur, null, false).vlakken).toBe(10);
    const anders: IfcCellen = { materiaal: Int32Array.from([0, 1]), element: Int32Array.from([0, 1]), lucht: Uint8Array.from([0, 0]) };
    expect(bouwVoxels(verslag, anders, materiaalKleur, null, false).vlakken).toBe(12);
  });
});

describe("kern via WASM op een zelfgemaakte vloer", () => {
  let kern: Thermal3dKern;
  beforeAll(async () => {
    kern = await laadKern(readFileSync(WASM));
  });

  /** Vloerplaat 1 × 1 m, 200 mm beton (λ 2,0) met een ruimte erboven; eronder buitenlucht tot de kubusrand. */
  function vloer(): IfcInvoer {
    const plaat = doos([0, 0, 0], [1000, 1000, 200]);
    const ruimte = doos([0, 0, 200], [1000, 1000, 700]);
    return {
      kubus_min: [0, 0, -500],
      kubus_max: [1000, 1000, 700],
      elementen: [
        { id: "plaat", naam: "vloer", soort: "vloer", posities: plaat.posities, indices: plaat.indices, lagenset: null, materiaal: 0, qto_volume: 1000 * 1000 * 200, uitgesloten: false },
        { id: "r", naam: "ruimte", soort: "ruimte", posities: ruimte.posities, indices: ruimte.indices, lagenset: null, materiaal: null, qto_volume: null, uitgesloten: false },
      ],
      materialen: [{ naam: "beton", lambda: 2.0 }],
      raster: { min_cel: 10, max_cel: 100, groei: 1.5, min_aantal: 3, verfijning: 1 },
      kier_mm: 5,
    };
  }

  it("rooster: geen blokkade, randvlakken binnen_vloer en buiten_onder, cellen per klasse", () => {
    const v = kern.ifcRooster(vloer());
    expect(v.blokkerend).toBe(false);
    expect(v.bevindingen.filter((b) => b.ernst === "blokkerend")).toEqual([]);
    expect(v.randvlakken_per_klasse[RAND_KLASSEN.indexOf("binnen_vloer")]).toBeGreaterThan(0);
    expect(v.randvlakken_per_klasse[RAND_KLASSEN.indexOf("buiten_onder")]).toBeGreaterThan(0);
    expect(v.randvlakken_per_klasse[RAND_KLASSEN.indexOf("binnen_wand")]).toBe(0);
    expect(v.elementen[0]!.controles.length).toBeGreaterThan(0);
    const c = kern.ifcCellen();
    expect(c.materiaal.length).toBe(v.cellen_totaal);
    expect(c.lucht.length).toBe(v.cellen_totaal);
    let mat = 0;
    for (const m of c.materiaal) if (m >= 0) mat++;
    expect(mat).toBe(v.cellen_materiaal);
    const beeld = bouwVoxels(v, c, materiaalKleur, null, true);
    expect(beeld.overgeslagen).toBe(false);
    expect(beeld.vlakken).toBeGreaterThan(0);
    kern.ifcWis();
  });

  it("berekening: 1D-vloer geeft L3D = A / (Rsi + d/λ + Rse) binnen 0,1 %", () => {
    kern.ifcRooster(vloer());
    const stand = leegIfc3d();
    const { uitvoer, veld } = kern.ifcBereken(naarInvoerRandklassen(stand), true);
    const verwacht = 1 / (0.17 + 0.2 / 2.0 + 0.04);
    expect(uitvoer.l3d).not.toBeNull();
    expect(Math.abs(uitvoer.l3d! / verwacht - 1)).toBeLessThan(1e-3);
    expect(uitvoer.omgevingen.find((o) => o.naam === "binnen")!.oppervlak).toBeCloseTo(1, 6);
    expect(uitvoer.omgevingen.find((o) => o.naam === "buiten")!.oppervlak).toBeCloseTo(1, 6);
    expect(uitvoer.randen.find((r) => r.naam === "binnen_vloer")!.oppervlak).toBeCloseTo(1, 6);
    expect(uitvoer.randen.find((r) => r.naam === "binnen_wand")!.oppervlak).toBe(0);
    // Tsi = Ti − q·Rsi met q = U·ΔT
    expect(uitvoer.tsi_min!.t).toBeCloseTo(20 - verwacht * 20 * 0.17, 2);
    expect(veld).not.toBeNull();
    expect(veld!.vlakken.length % 8).toBe(0);
    kern.ifcWis();
  });

  it("berekening geweigerd zolang een bevinding blokkeert (onbekend materiaal)", () => {
    const inv = vloer();
    inv.materialen[0]!.lambda = null;
    const v = kern.ifcRooster(inv);
    expect(v.blokkerend).toBe(true);
    expect(v.bevindingen.some((b) => b.code === "onbekend_materiaal")).toBe(true);
    expect(() => kern.ifcBereken(naarInvoerRandklassen(leegIfc3d()), false)).toThrow();
    kern.ifcWis();
  });

  it("2D-snede (stap 7): plak uit het rooster, 1D-vloer geeft L2D = 1 / (Rsi + d/λ + Rse) per m", () => {
    kern.ifcRooster(vloer());
    const sn = kern.ifcSnede({ as_index: 1, plaats: 500 });
    expect(sn.h_as).toBe(0);
    expect(sn.v_as).toBe(2);
    expect(sn.lambda.length).toBe((sn.h.length - 1) * (sn.v.length - 1));
    expect(sn.vlakken.some((f) => f.rand === RAND_KLASSEN.indexOf("binnen_vloer"))).toBe(true);
    expect(sn.vlakken.some((f) => f.rand === RAND_KLASSEN.indexOf("buiten_onder"))).toBe(true);
    const stand = { ...leegIfc3d(), punt: [500, 500, 100] as [number, number, number] };
    stand.snede = { as: 1, plaats: null, delen: [{ naam: "vloer", u: 1 / (0.17 + 0.1 + 0.04), lengte: 1000 }], verfijning: 1 };
    expect(snedePlaats(stand)).toBe(500);
    const { snede, uitvoer } = kern.ifcSnedeBereken(naarSnedeInvoer(stand, 500));
    expect(snede.plaats).toBeCloseTo(sn.plaats, 9);
    const verwacht = 1 / (0.17 + 0.2 / 2.0 + 0.04); // per m breedte; de snede is 1000 mm breed
    expect(Math.abs(uitvoer.l2d / verwacht - 1)).toBeLessThan(1e-3);
    // psi = L2D − U·l met hetzelfde U: nul binnen de rasterfout.
    expect(Math.abs(uitvoer.psi!)).toBeLessThan(1e-3 * verwacht);
    expect(uitvoer.randen.find((r) => r.naam === "binnen_vloer")!.lengte).toBeCloseTo(1000, 6);
    expect(uitvoer.randen.find((r) => r.naam === "binnen_wand")!.lengte).toBe(0);
    expect(uitvoer.tsi_min!.t).toBeCloseTo(20 - verwacht * 20 * 0.17, 2);
    expect(uitvoer.veld.x).toEqual(snede.h);
    // Verfijning 2: vier keer zoveel cellen, zelfde L2D binnen 0,1 %.
    const fijn = kern.ifcSnedeBereken({ ...naarSnedeInvoer(stand, 500), verfijning: 2 }).uitvoer;
    expect(fijn.oplosser.cellen).toBe(4 * uitvoer.oplosser.cellen);
    expect(Math.abs(fijn.l2d / verwacht - 1)).toBeLessThan(1e-3);
    // Buiten het rooster: fout met melding.
    expect(() => kern.ifcSnede({ as_index: 1, plaats: 5000 })).toThrow(/buiten het rooster/);
    kern.ifcWis();
  });

  it("2D-snede: adiabatische randklasse krijgt geen Rs en de berekening blijft lopen", () => {
    kern.ifcRooster(vloer());
    const stand = leegIfc3d();
    stand.randklassen.buiten_onder = { rol: "adiabatisch", rs: 0.04 };
    const inv = naarSnedeInvoer(stand, 500);
    expect(inv.randen[RAND_KLASSEN.indexOf("buiten_onder")]).toEqual({ naam: "buiten_onder", soort: "adiabatisch" });
    // Zonder buitenrand weigert de 2D-kern (zelfde regel als het 2D-detail).
    expect(() => kern.ifcSnedeBereken(inv)).toThrow(/buitenrand/);
    kern.ifcWis();
  });

  it("rapportblad noemt model, punt, aannames en alle bevindingen", async () => {
    const v = kern.ifcRooster(vloer());
    const { uitvoer } = kern.ifcBereken(naarInvoerRandklassen(leegIfc3d()), false);
    const stand = { ...leegIfc3d(), punt: [500, 500, 100] as [number, number, number] };
    const data = await buildIfc3dReportData({
      stand,
      modelNaam: "proef.ifc",
      projectNaam: "Proef",
      verslag: v,
      uitvoer,
      bevindingen: [{ ernst: "info", code: "geen_controle", element: "vloer", tekst: "test", plaats: "–", gezien: "" }],
      materialen: v.materialen.map((m) => ({ ...m, herkomst: "eigen λ" })),
      lagen: [],
      weggelaten: [],
      voorbehoud: [],
      erkendAantal: 0,
      kozijnen: [],
      gebruiksfunctieLabel: "woonfunctie",
    });
    const tekst = JSON.stringify(data);
    expect(tekst).toContain("proef.ifc");
    expect(tekst).toContain("500, 500, 100");
    expect(tekst).toContain("geen_controle");
    for (const a of aannamesIfc3d(stand)) expect(tekst).toContain(JSON.stringify(a).slice(1, 40));
    expect((data.sections as { title: string }[]).map((s) => s.title)).toEqual(["Invoer", "Bevindingen", "Resultaat", "Controle"]);
    const sn = kern.ifcSnedeBereken(naarSnedeInvoer({ ...stand, snede: { as: 1, plaats: null, delen: [{ naam: "vloer", u: 3.2, lengte: 1000 }], verfijning: 2 } }, 500));
    const metSnede = await buildIfc3dReportData({
      stand,
      modelNaam: "proef.ifc",
      projectNaam: "Proef",
      verslag: v,
      uitvoer,
      bevindingen: [],
      materialen: [],
      lagen: [],
      weggelaten: [],
      voorbehoud: [],
      erkendAantal: 0,
      kozijnen: [],
      gebruiksfunctieLabel: "woonfunctie",
      snede: { as: "y", plaats: sn.snede.plaats, hAs: "x", vAs: "z", uitvoer: sn.uitvoer, delen: [{ naam: "vloer", u: 3.2, lengte: 1000 }] },
    });
    expect((metSnede.sections as { title: string }[]).map((s) => s.title)).toEqual(["Invoer", "Bevindingen", "Resultaat", "2D-snede", "Controle"]);
    expect(JSON.stringify(metSnede)).toContain("ψ = L2D − Σ U·l");
    kern.ifcWis();
  });
});
