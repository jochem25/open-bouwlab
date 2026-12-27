/**
 * Tegenproeven uit de review van commit b99af21 (tweede model, 27-12-2026).
 * Elke test faalde vóór het herstel en moet daarna slagen.
 */
import { describe, expect, it } from "vitest";
import type { ZaagInvoer, ZaagOnderdeel, ZaagVoorraad } from "../../types/zaagplan";
import { leesZaagBestand } from "../../store/zaagplanStore";
import { controleerResultaat, optimaliseer } from "./index";
import { leesOnderdelenCsv, leesVoorraadCsv, schrijfOnderdelenCsv } from "./csv";
import { verplaats1d, verplaats2d, voegStaafToe } from "./handmatig";
import { STANDAARD_INSTELLINGEN, splitsStuk } from "./model";

function lcg(zaad: number): () => number {
  let x = zaad >>> 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4294967296;
  };
}

function invoer2d(onderdelen: Partial<ZaagOnderdeel>[], voorraad: Partial<ZaagVoorraad>[], kerf = 3): ZaagInvoer {
  return {
    modus: "2d",
    instellingen: { ...STANDAARD_INSTELLINGEN, kerf },
    voorraad: voorraad.map((v, i) => ({ id: `v${i}`, naam: "plaat", lengte: 2440, breedte: 1220, aantal: null, ...v })),
    onderdelen: onderdelen.map((o, i) => ({ id: `o${i}`, naam: `d${i}`, lengte: 300, breedte: 300, aantal: 1, materiaal: "plaat", nerf: false, ...o })),
  };
}

describe("review 1: 2D-kern houdt de zaagsnede aan alle kanten vrij", () => {
  it("vast geval uit de review: 3x 300x400 en 2x 350x700 op 2440x1220, kerf 3", () => {
    const inv = invoer2d([
      { lengte: 300, breedte: 400, aantal: 3 },
      { lengte: 350, breedte: 700, aantal: 2 },
    ], [{}]);
    const r = optimaliseer(inv);
    expect(controleerResultaat(r, inv).fouten).toEqual([]);
  });

  it("fuzz: 400 willekeurige plaatstaten zonder fouten uit controleerResultaat", () => {
    const volgende = lcg(20261227);
    const fouten: string[] = [];
    for (let geval = 0; geval < 400; geval++) {
      const raster = [1, 10, 50][geval % 3] ?? 1;
      const n = 2 + Math.floor(volgende() * 8);
      const onderdelen: Partial<ZaagOnderdeel>[] = [];
      for (let i = 0; i < n; i++) {
        const l = Math.max(raster, Math.round((100 + volgende() * 1100) / raster) * raster);
        const b = Math.max(raster, Math.round((100 + volgende() * 700) / raster) * raster);
        onderdelen.push({ lengte: l, breedte: b, aantal: 1 + Math.floor(volgende() * 3), nerf: volgende() < 0.3 });
      }
      const kerf = [0, 3, 3.2, 4][geval % 4] ?? 3;
      const inv = invoer2d(onderdelen, [{ aantal: 1 + Math.floor(volgende() * 3) }, { lengte: 3050, breedte: 1525 }], kerf);
      const r = optimaliseer(inv);
      const c = controleerResultaat(r, inv);
      if (!c.ok) fouten.push(`geval ${geval}: ${c.fouten[0] ?? "?"}`);
    }
    expect(fouten).toEqual([]);
  });
});

describe("review 2: handmatig verplaatsen respecteert het materiaal", () => {
  const inv: ZaagInvoer = {
    modus: "1d",
    instellingen: { ...STANDAARD_INSTELLINGEN, kerf: 3 },
    voorraad: [
      { id: "vl", naam: "licht", lengte: 3000, breedte: null, aantal: null },
      { id: "vz", naam: "zwaar", lengte: 3000, breedte: null, aantal: null },
    ],
    onderdelen: [
      { id: "a", naam: "A", lengte: 1000, breedte: null, aantal: 1, materiaal: "licht", nerf: false },
      { id: "b", naam: "B", lengte: 1000, breedte: null, aantal: 1, materiaal: "zwaar", nerf: false },
    ],
  };
  it("weigert een stuk op een staaf van een ander materiaal", () => {
    const r = optimaliseer(inv);
    expect(r.staven).toHaveLength(2);
    const licht = r.staven.find((s) => s.naam === "licht");
    const zwaar = r.staven.find((s) => s.naam === "zwaar");
    const stukZwaar = zwaar?.stukken[0];
    expect(licht && zwaar && stukZwaar).toBeTruthy();
    if (!licht || !stukZwaar) return;
    const u = verplaats1d(r, stukZwaar.id, licht.id, 1);
    expect(u.ok).toBe(false);
    if (!u.ok) expect(u.fout).toMatch(/materiaal/);
  });
  it("controleerResultaat meldt een stuk op het verkeerde materiaal", () => {
    const r = optimaliseer(inv);
    const licht = r.staven.find((s) => s.naam === "licht");
    const zwaar = r.staven.find((s) => s.naam === "zwaar");
    if (!licht || !zwaar) throw new Error("opzet");
    const p = zwaar.stukken.splice(0, 1)[0];
    if (!p) throw new Error("opzet");
    licht.stukken.push({ ...p, x: 1003 });
    const fout = { ...r, staven: r.staven.filter((s) => s.stukken.length > 0) };
    expect(controleerResultaat(fout, inv).fouten.some((f) => /materiaal/.test(f))).toBe(true);
  });
});

describe("review 3: herordenen binnen dezelfde staaf", () => {
  const inv: ZaagInvoer = {
    modus: "1d",
    instellingen: { ...STANDAARD_INSTELLINGEN, kerf: 0 },
    voorraad: [{ id: "v", naam: "lat", lengte: 3000, breedte: null, aantal: null }],
    onderdelen: [
      { id: "a", naam: "A", lengte: 900, breedte: null, aantal: 1, materiaal: "lat", nerf: false },
      { id: "b", naam: "B", lengte: 800, breedte: null, aantal: 1, materiaal: "lat", nerf: false },
      { id: "c", naam: "C", lengte: 700, breedte: null, aantal: 1, materiaal: "lat", nerf: false },
    ],
  };
  it("index telt zonder het gesleepte stuk: A naar het einde geeft B, C, A", () => {
    const r = optimaliseer(inv);
    const st = r.staven[0];
    if (!st) throw new Error("opzet");
    expect(st.stukken.map((p) => p.naam)).toEqual(["A", "B", "C"]);
    const a = st.stukken[0];
    if (!a) throw new Error("opzet");
    const u = verplaats1d(r, a.id, st.id, 2);
    expect(u.ok).toBe(true);
    if (u.ok) expect(u.resultaat.staven[0]?.stukken.map((p) => p.naam)).toEqual(["B", "C", "A"]);
    const u1 = verplaats1d(r, a.id, st.id, 1);
    if (u1.ok) expect(u1.resultaat.staven[0]?.stukken.map((p) => p.naam)).toEqual(["B", "A", "C"]);
  });
  it("een lege staaf blijft staan na een volgende handmatige actie en telt mee", () => {
    const r = optimaliseer(inv);
    const v = inv.voorraad[0];
    const st = r.staven[0];
    if (!v || !st) throw new Error("opzet");
    const met = voegStaafToe(r, v);
    expect(met.ok).toBe(true);
    if (!met.ok) return;
    expect(met.resultaat.staven).toHaveLength(2);
    expect(met.resultaat.samenvatting.aantalStaven).toBe(2);
    const a = st.stukken[0];
    if (!a) throw new Error("opzet");
    const na = verplaats1d(met.resultaat, a.id, st.id, 2);
    expect(na.ok).toBe(true);
    if (na.ok) {
      expect(na.resultaat.staven).toHaveLength(2);
      expect(na.resultaat.samenvatting.aantalStaven).toBe(2);
    }
    // 2D-variant: dezelfde id twee keer toevoegen mag niet botsen
    const twee = voegStaafToe(met.resultaat, v);
    if (twee.ok) expect(new Set(twee.resultaat.staven.map((s) => s.id)).size).toBe(3);
  });
});

describe("review 12: splitsen met een gebroken staaflengte", () => {
  it("geen deel langer dan de staaf", () => {
    const stuk = { id: "s#1", onderdeelId: "s", naam: "S", lengte: 5401, breedte: null, materiaal: "m", nerf: false };
    const delen = splitsStuk(stuk, 2700.5, 2, 0);
    expect(delen).not.toBeNull();
    for (const d of delen ?? []) expect(d.lengte).toBeLessThanOrEqual(2700.5 + 1e-9);
    expect((delen ?? []).reduce((a, d) => a + d.lengte, 0)).toBeCloseTo(5401, 9);
  });
});

describe("review 5 en 13: CSV meldt fouten in plaats van stil om te zetten", () => {
  const kop = "naam;lengte;aantal";
  it("dubbelzinnige duizendtallen zijn een fout, niet 2,4 mm", () => {
    const r = leesOnderdelenCsv(`${kop}\nX;2.400;1`, "1d", "m");
    expect(r.rijen).toHaveLength(0);
    expect(r.fouten[0]).toMatch(/dubbelzinnig/);
  });
  it("aantal 0 of tekst is een fout", () => {
    expect(leesOnderdelenCsv(`${kop}\nX;2400;0`, "1d", "m").fouten).toHaveLength(1);
    expect(leesOnderdelenCsv(`${kop}\nX;2400;x`, "1d", "m").fouten).toHaveLength(1);
  });
  it("voorraadaantal met tekst is een fout, niet onbeperkt", () => {
    const r = leesVoorraadCsv(`${kop}\nX;2400;12 st`, "1d");
    expect(r.rijen).toHaveLength(0);
    expect(r.fouten).toHaveLength(1);
  });
  it("lege eerste cel bij tab-scheiding schuift niet op", () => {
    const r = leesOnderdelenCsv(`naam\tlengte\taantal\n\t2400\t3`, "1d", "m");
    expect(r.rijen[0]).toMatchObject({ lengte: 2400, aantal: 3 });
  });
  it("een naam die met # begint is een gewone regel", () => {
    const r = leesOnderdelenCsv(`${kop}\n#12 stijl;2400;1`, "1d", "m");
    expect(r.rijen).toHaveLength(1);
    expect(r.rijen[0]?.naam).toBe("#12 stijl");
  });
  it("formule-achtige tekst wordt bij schrijven onschadelijk gemaakt en bij lezen hersteld", () => {
    const uit = schrijfOnderdelenCsv([{ id: "o", naam: "=HYPERLINK(1)", lengte: 100, breedte: null, aantal: 1, materiaal: "m", nerf: false }], "1d");
    expect(uit).toContain("'=HYPERLINK(1)");
    expect(leesOnderdelenCsv(uit, "1d").rijen[0]?.naam).toBe("=HYPERLINK(1)");
  });
});

describe("review 9: JSON-bestand wordt genormaliseerd", () => {
  it("een onderdeel zonder materiaal of met tekst als lengte wordt hersteld of overgeslagen", () => {
    const tekst = JSON.stringify({
      schema: "ohs-zaagplan",
      version: 1,
      naam: 7,
      d1: { onderdelen: [{ id: "a", naam: "A", lengte: 1000, aantal: 2 }, { naam: "B", lengte: "x", aantal: 1 }], voorraad: [{ naam: "lat", lengte: 3000, aantal: "3" }], resultaat: { modus: "1d" } },
    });
    const b = leesZaagBestand(tekst);
    expect(b.naam).toBe("");
    expect(b.d1.onderdelen).toHaveLength(1);
    expect(b.d1.onderdelen[0]).toMatchObject({ id: "a", materiaal: "", lengte: 1000, aantal: 2, breedte: null, nerf: false });
    expect(b.d1.voorraad[0]).toMatchObject({ lengte: 3000, aantal: 3, breedte: null });
    expect(b.d1.resultaat).toBeNull();
  });
});
