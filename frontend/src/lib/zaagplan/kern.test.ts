/**
 * Zaagplan-kern: invarianten op kleine, met de hand narekenbare gevallen.
 * De vaste gevallen uit tests/verification/zaagplan_* staan in verificatie.test.ts.
 */
import { describe, expect, it } from "vitest";

import type { ZaagInvoer, ZaagOnderdeel, ZaagVoorraad } from "../../types/zaagplan";
import { controleerResultaat, optimaliseer, zelfdeIndeling } from "./index";
import { STANDAARD_INSTELLINGEN, splitsStuk } from "./model";
import { leesOnderdelenCsv, leesVoorraadCsv, schrijfOnderdelenCsv } from "./csv";
import { draai2d, parkeer, verplaats1d, verplaats2d } from "./handmatig";

function v(naam: string, lengte: number, aantal: number | null = null, breedte: number | null = null): ZaagVoorraad {
  return { id: `v-${naam}-${lengte}x${breedte ?? 0}`, naam, lengte, breedte, aantal };
}
function o(naam: string, lengte: number, aantal: number, materiaal: string, breedte: number | null = null, nerf = false): ZaagOnderdeel {
  return { id: `o-${naam}`, naam, lengte, breedte, aantal, materiaal, nerf };
}

describe("1D-kern", () => {
  it("twee stukken van 1200 passen met kerf 3 op 2403, niet op 2402", () => {
    const basis: ZaagInvoer = {
      modus: "1d",
      voorraad: [v("lat", 2403)],
      onderdelen: [o("A", 1200, 2, "lat")],
      instellingen: { ...STANDAARD_INSTELLINGEN, kerf: 3 },
    };
    const r1 = optimaliseer(basis);
    expect(r1.staven).toHaveLength(1);
    expect(controleerResultaat(r1, basis).fouten).toEqual([]);
    const r2 = optimaliseer({ ...basis, voorraad: [v("lat", 2402)] });
    expect(r2.staven).toHaveLength(2);
    expect(r2.samenvatting.ondergrens).toBe(2);
    expect(r2.samenvatting.optimaalBewezen).toBe(true);
  });

  it("haalt de ondergrens op het voorbeeld uit de oude optimizer (A3 B5 C8 D4 op 4000)", () => {
    const invoer: ZaagInvoer = {
      modus: "1d",
      voorraad: [v("lat", 4000)],
      onderdelen: [o("A", 1200, 3, "lat"), o("B", 800, 5, "lat"), o("C", 450, 8, "lat"), o("D", 300, 4, "lat")],
      instellingen: { ...STANDAARD_INSTELLINGEN, kerf: 3 },
    };
    const r = optimaliseer(invoer);
    // Σ(l+kerf) = 3·1203 + 5·803 + 8·453 + 4·303 = 3609+4015+3624+1212 = 12460; /4003 → 4 staven.
    expect(r.samenvatting.ondergrens).toBe(4);
    expect(r.staven.length).toBe(4);
    expect(controleerResultaat(r, invoer).ok).toBe(true);
  });

  it("gebruikt per materiaal alleen de eigen voorraad en meldt een ontbrekend materiaal", () => {
    const invoer: ZaagInvoer = {
      modus: "1d",
      voorraad: [v("KVH 60x120", 5000, 10), v("Lat 40x60", 4000, 20)],
      onderdelen: [o("Stijl", 2400, 8, "KVH 60x120"), o("Regel", 980, 8, "Lat 40x60"), o("Plint", 2000, 2, "Plint 25x140")],
      instellingen: STANDAARD_INSTELLINGEN,
    };
    const r = optimaliseer(invoer);
    expect(r.nietGeplaatst).toHaveLength(2);
    expect(r.nietGeplaatst[0]?.reden).toContain("geen voorraad");
    for (const st of r.staven) {
      const materialen = new Set(st.stukken.map((p) => p.materiaal));
      expect(materialen.size).toBe(1);
      expect(materialen.has(st.naam)).toBe(true);
    }
    expect(controleerResultaat(r, invoer).ok).toBe(true);
  });

  it("respecteert aantallen en meldt te weinig voorraad", () => {
    const invoer: ZaagInvoer = {
      modus: "1d",
      voorraad: [v("lat", 3000, 2)],
      onderdelen: [o("A", 1400, 6, "lat")],
      instellingen: { ...STANDAARD_INSTELLINGEN, kerf: 3 },
    };
    const r = optimaliseer(invoer);
    expect(r.staven).toHaveLength(2);
    expect(r.nietGeplaatst).toHaveLength(2);
    expect(r.meldingen.join()).toContain("te weinig voorraad");
    expect(controleerResultaat(r, invoer).ok).toBe(true);
  });

  it("splitst te lange delen met overlap en kapt niets af", () => {
    const stuk = { id: "x#1", onderdeelId: "x", naam: "Ligger", materiaal: "m", lengte: 7000, breedte: 0, nerf: false };
    const delen = splitsStuk(stuk, 4000, 2, 100);
    expect(delen).not.toBeNull();
    expect(delen).toHaveLength(2);
    const som = (delen ?? []).reduce((a, d) => a + d.lengte, 0);
    expect(som).toBe(7100);
    expect(Math.max(...(delen ?? []).map((d) => d.lengte))).toBeLessThanOrEqual(4000);
    expect(splitsStuk(stuk, 3000, 2, 0)).toBeNull();
    expect(splitsStuk(stuk, 3000, 3, 0)).toHaveLength(3);
  });

  it("kiest bij gemengde voorraad op minste totale lengte, niet op minste staven", () => {
    const invoer: ZaagInvoer = {
      modus: "1d",
      voorraad: [v("lat", 6000), v("lat", 2500)],
      onderdelen: [o("A", 2400, 4, "lat")],
      instellingen: { ...STANDAARD_INSTELLINGEN, kerf: 3 },
    };
    const r = optimaliseer(invoer);
    // 4 × 2500 = 10000 mm tegen 2 × 6000 = 12000 mm.
    expect(r.samenvatting.totaalVoorraad).toBe(10000);
    expect(r.staven).toHaveLength(4);
    expect(controleerResultaat(r, invoer).ok).toBe(true);
  });

  it("is herhaalbaar", () => {
    const invoer: ZaagInvoer = {
      modus: "1d",
      voorraad: [v("lat", 5100), v("lat", 4000, 5)],
      onderdelen: [o("A", 1234, 7, "lat"), o("B", 877, 11, "lat"), o("C", 2310, 3, "lat"), o("D", 455, 9, "lat")],
      instellingen: { ...STANDAARD_INSTELLINGEN, kerf: 4 },
    };
    expect(zelfdeIndeling(optimaliseer(invoer), optimaliseer(invoer))).toBe(true);
  });
});

describe("2D-kern", () => {
  const invoer: ZaagInvoer = {
    modus: "2d",
    voorraad: [v("Multiplex 18", 2440, 3, 1220), v("MDF 12", 2440, 2, 1220)],
    onderdelen: [
      o("Zijwand", 800, 4, "Multiplex 18", 400, true),
      o("Bodem", 760, 1, "Multiplex 18", 500),
      o("Bovenkant", 800, 1, "Multiplex 18", 520, true),
      o("Plank", 740, 4, "Multiplex 18", 380),
      o("Achterwand", 780, 1, "MDF 12", 600),
    ],
    instellingen: { ...STANDAARD_INSTELLINGEN, kerf: 3, nerfAan: true },
  };

  it("plaatst alles zonder overlap, binnen de rand en met zaagsnede", () => {
    const r = optimaliseer(invoer);
    expect(r.nietGeplaatst).toEqual([]);
    expect(controleerResultaat(r, invoer).fouten).toEqual([]);
    // 4×800×400 + 760×500 + 800×520 + 4×740×380 = 1.28+0.38+0.416+1.1248 = 3.2008 m² < 2.9768 m²? nee: 2440×1220 = 2.9768 m² → 2 platen multiplex nodig.
    const multiplex = r.staven.filter((s) => s.naam === "Multiplex 18");
    expect(multiplex.length).toBe(2);
    expect(r.staven.filter((s) => s.naam === "MDF 12").length).toBe(1);
  });

  it("draait nerfgebonden stukken niet wanneer nerf aan staat, wel wanneer uit", () => {
    const smal: ZaagInvoer = {
      modus: "2d",
      voorraad: [v("plaat", 1000, 1, 300)],
      onderdelen: [o("Strook", 290, 1, "plaat", 900, true)],
      instellingen: { ...STANDAARD_INSTELLINGEN, nerfAan: true },
    };
    expect(optimaliseer(smal).nietGeplaatst).toHaveLength(1);
    const los = optimaliseer({ ...smal, instellingen: { ...smal.instellingen, nerfAan: false } });
    expect(los.nietGeplaatst).toHaveLength(0);
    expect(los.staven[0]?.stukken[0]?.gedraaid).toBe(true);
  });

  it("is herhaalbaar", () => {
    expect(zelfdeIndeling(optimaliseer(invoer), optimaliseer(invoer))).toBe(true);
  });
});

describe("handmatig schuiven", () => {
  it("1D: verplaatsen naar een volle staaf wordt geweigerd, parkeren en terugzetten werkt", () => {
    const invoer: ZaagInvoer = {
      modus: "1d",
      voorraad: [v("lat", 2500)],
      onderdelen: [o("A", 1200, 3, "lat")],
      instellingen: { ...STANDAARD_INSTELLINGEN, kerf: 3 },
    };
    const r = optimaliseer(invoer);
    expect(r.staven).toHaveLength(2);
    const vol = r.staven.find((s) => s.stukken.length === 2);
    const half = r.staven.find((s) => s.stukken.length === 1);
    expect(vol && half).toBeTruthy();
    const stuk = half?.stukken[0]?.id ?? "";
    const weiger = verplaats1d(r, stuk, vol?.id ?? "", 2);
    expect(weiger.ok).toBe(false);
    const gep = parkeer(r, stuk);
    expect(gep.ok).toBe(true);
    if (gep.ok) {
      expect(gep.resultaat.nietGeplaatst).toHaveLength(1);
      // De leeggehaalde staaf blijft staan tot de gebruiker hem weghaalt (review 27-12).
      expect(gep.resultaat.staven).toHaveLength(2);
      expect(gep.resultaat.staven.filter((s) => s.stukken.length === 0)).toHaveLength(1);
      expect(controleerResultaat(gep.resultaat, invoer, { legeStavenToegestaan: true }).ok).toBe(true);
    }
  });

  it("2D: verplaatsen met overlap wordt geweigerd, snap tegen een buur werkt, draaien controleert nerf", () => {
    const invoer: ZaagInvoer = {
      modus: "2d",
      voorraad: [v("plaat", 1000, 1, 600)],
      onderdelen: [o("A", 400, 1, "plaat", 300, true), o("B", 400, 1, "plaat", 300)],
      instellingen: { ...STANDAARD_INSTELLINGEN, kerf: 3 },
    };
    const r = optimaliseer(invoer);
    expect(r.staven).toHaveLength(1);
    const plaat = r.staven[0];
    const a = plaat?.stukken.find((p) => p.naam === "A");
    const b = plaat?.stukken.find((p) => p.naam === "B");
    expect(a && b).toBeTruthy();
    // B boven op A zetten: overlap.
    const bots = verplaats2d(r, b?.id ?? "", plaat?.id ?? "", a?.x ?? 0, a?.y ?? 0, false, 0);
    expect(bots.ok).toBe(false);
    // B net rechts van A (binnen snapafstand): snapt op x = a.x + 400 + kerf.
    const snap = verplaats2d(r, b?.id ?? "", plaat?.id ?? "", (a?.x ?? 0) + 408, a?.y ?? 0, false, 10);
    expect(snap.ok).toBe(true);
    if (snap.ok) {
      const nb = snap.resultaat.staven[0]?.stukken.find((p) => p.naam === "B");
      expect(nb?.x).toBe((a?.x ?? 0) + 403);
      expect(controleerResultaat(snap.resultaat, invoer).ok).toBe(true);
    }
    expect(draai2d(r, a?.id ?? "").ok).toBe(false);
    expect(draai2d(r, b?.id ?? "").ok).toBe(true);
  });
});

describe("CSV", () => {
  it("leest ; en , met decimale komma en synoniemen, en schrijft terug", () => {
    const tekst = "Name,Length,Width,Qty,Material,Grain\nZijwand,800,\"400\",2,Multiplex 18,ja\nFout,,300,1,Multiplex 18,nee\n";
    const r = leesOnderdelenCsv(tekst, "2d");
    expect(r.rijen).toHaveLength(1);
    expect(r.fouten).toHaveLength(1);
    expect(r.rijen[0]).toMatchObject({ naam: "Zijwand", lengte: 800, breedte: 400, aantal: 2, materiaal: "Multiplex 18", nerf: true });
    const v2 = leesVoorraadCsv("naam;lengte;aantal\nKVH 60x120;5000;\nLat 40x60;4.000,5;20\n", "1d");
    expect(v2.rijen.map((x) => [x.lengte, x.aantal])).toEqual([
      [5000, null],
      [4000.5, 20],
    ]);
    const uit = schrijfOnderdelenCsv(r.rijen, "2d");
    expect(leesOnderdelenCsv(uit, "2d").rijen[0]).toMatchObject({ lengte: 800, breedte: 400, nerf: true });
  });
  it("CSV getallen: decimale komma, duizendtallen in beide conventies", () => {
    const lees = (waarde: string) => leesOnderdelenCsv(`naam;lengte;aantal\nX;${waarde};1`, "1d", "m").rijen[0]?.lengte;
    expect(lees("1234,5")).toBe(1234.5);
    expect(lees("1.234,5")).toBe(1234.5);
    expect(lees('"1,234.5"')).toBe(1234.5);
    expect(lees("1234.5")).toBe(1234.5);
    expect(lees("2 400")).toBe(2400);
  });

});
