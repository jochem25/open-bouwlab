/**
 * Werkplaats-PDF: paginaopbouw (zaagplanPdf.ts) en rapport-JSON (zaagplanReportBuilder.ts).
 * Eis (planner 27-12): 1D-voorbeeld van 19 staven op hoogstens 5 pagina's, vaste
 * schaal, gelijke staven samengevoegd, tekst leesbaar op A4; 2D elke plaat op
 * dezelfde schaal; geen lege pagina; geen inhoudsopgave of achterblad.
 */
import { describe, expect, it } from "vitest";
import type { ZaagInvoer, ZaagStaaf } from "../../types/zaagplan";
import { voorbeeld } from "../../store/zaagplanStore";
import { optimaliseer } from "./index";
import { buildZaagplanReportData } from "./zaagplanReportBuilder";
import {
  PDF_BREEDTE,
  PDF_HOOGTE_EERSTE,
  PDF_HOOGTE_VERVOLG,
  groepeerStaven,
  kiesLabel,
  nummerBereik,
  paginas1d,
  paginas2d,
  pastTekst,
  reeksenOnder,
  rijenPerPagina,
  schaal1d,
  schaal2d,
  tekstBreedte,
  verdeelInPaginas,
} from "./zaagplanPdf";

function invoerVan(modus: "1d" | "2d"): ZaagInvoer {
  const v = voorbeeld(modus);
  return { modus, voorraad: v.voorraad, onderdelen: v.onderdelen, instellingen: v.instellingen };
}

function svgHoogte(svg: string): number {
  return Number(/height="(\d+)"/.exec(svg)?.[1] ?? 0);
}

const naarPngNep = async (svg: string): Promise<string> => `png:${svgHoogte(svg)}`;

describe("1D-pagina's", () => {
  const inv = invoerVan("1d");
  const r = optimaliseer(inv);

  it("voorbeeld van 19 staven: hoogstens 5 pagina's, elke pagina past zonder verkleinen", () => {
    expect(r.staven.length).toBe(19);
    const p = paginas1d(r.staven, r.instellingen.kerf);
    expect(p.length).toBeGreaterThan(0);
    expect(p.length).toBeLessThanOrEqual(5);
    p.forEach((pg, i) => {
      const h = svgHoogte(pg.svg);
      expect(h).toBeLessThanOrEqual(i === 0 ? PDF_HOOGTE_EERSTE : PDF_HOOGTE_VERVOLG);
      expect(pg.svg).toContain(`width="${PDF_BREEDTE}"`);
    });
    // elke staaf precies één keer op een pagina (via de groepen)
    const nummers = p.flatMap((pg) => pg.nummers).sort((a, b) => a - b);
    expect(nummers).toEqual(r.staven.map((_, i) => i + 1));
  });

  it("gelijke staven zijn samengevoegd met aantal en bereik", () => {
    const groepen = groepeerStaven(r.staven);
    expect(groepen.length).toBeLessThan(r.staven.length);
    expect(groepen.reduce((a, g) => a + g.nummers.length, 0)).toBe(r.staven.length);
    const meervoud = groepen.find((g) => g.nummers.length > 1);
    expect(meervoud).toBeDefined();
    const p = paginas1d(r.staven, r.instellingen.kerf);
    expect(p[0]?.svg).toMatch(/\d+ × · staven/);
  });

  it("vaste schaal: de langste staaf vult de breedte, kortere staven naar rato", () => {
    const staven: ZaagStaaf[] = [
      { id: "a", voorraadId: "v1", naam: "lang", lengte: 5400, breedte: 0, stukken: [] },
      { id: "b", voorraadId: "v2", naam: "kort", lengte: 2700, breedte: 0, stukken: [] },
    ];
    const s = schaal1d(staven);
    expect(s * 5400).toBeCloseTo(PDF_BREEDTE - 16, 6);
    const p = paginas1d(staven, 3);
    expect(p[0]?.svg).toContain(`width="${(2700 * s).toFixed(2)}"`);
  });

  it("tekst in de tekening is minstens 13 eenheden (≈ 2,2 mm op A4) behalve nummers van smalle stukken", () => {
    const p = paginas1d(r.staven, r.instellingen.kerf);
    const maten = [...(p[0]?.svg.matchAll(/font-size="(\d+)"/g) ?? [])].map((m) => Number(m[1]));
    expect(Math.min(...maten)).toBeGreaterThanOrEqual(10);
    expect(maten.filter((m) => m >= 13).length).toBeGreaterThan(maten.length / 2);
  });

  it("nummerBereik en verdeelInPaginas", () => {
    expect(nummerBereik([3, 4, 5, 6, 7, 8])).toBe("3–8");
    expect(nummerBereik([9, 3, 5, 10, 11])).toBe("3, 5, 9–11");
    expect(nummerBereik([1, 2])).toBe("1, 2");
    expect(rijenPerPagina(PDF_HOOGTE_EERSTE)).toBe(16);
    expect(rijenPerPagina(PDF_HOOGTE_VERVOLG)).toBe(17);
    const v = verdeelInPaginas(Array.from({ length: 40 }, (_, i) => i), 16, 17);
    expect(v.map((x) => x.length)).toEqual([16, 17, 7]);
  });

  it("kiesLabel: rijk waar het past, nummer eronder als het stuk te smal is", () => {
    const p = { id: "o#1", onderdeelId: "o", naam: "Stijl", lengte: 2400, breedte: null, materiaal: "m", nerf: false, nummer: 7, x: 0, y: 0, gedraaid: false };
    expect(kiesLabel(p, "1d", 300, 46)).toEqual({ regels: ["7. Stijl", "2400"], fs: 13, onder: false });
    expect(kiesLabel(p, "1d", 45, 46).regels).toEqual(["7", "2400"]);
    expect(kiesLabel(p, "1d", 20, 46)).toEqual({ regels: ["7"], fs: 13, onder: false });
    expect(kiesLabel(p, "1d", 8, 46).onder).toBe(true);
    expect(pastTekst("2400", 13, 36)).toBe(true);
    expect(pastTekst("2400", 13, 30)).toBe(false);
  });
});

describe("2D-pagina's", () => {
  const inv = invoerVan("2d");
  const r = optimaliseer(inv);

  it("elke plaat op dezelfde schaal, paginavullend, één afbeelding per plaat", () => {
    const p = paginas2d(r.staven);
    expect(p.length).toBe(r.staven.length);
    const s = schaal2d(r.staven);
    for (const pg of p) {
      const h = svgHoogte(pg.svg);
      expect(h).toBeLessThanOrEqual(PDF_HOOGTE_EERSTE);
      // plaatrechthoek: breedte = (gedraaid ? breedte : lengte) × schaal
      const verwacht = ((s.gedraaid ? pg.plaat.breedte : pg.plaat.lengte) * s.schaal).toFixed(2);
      expect(pg.svg).toContain(`width="${verwacht}"`);
    }
    // 2440 × 1220 op A4 staand: gedraaid tekenen geeft de grootste schaal
    expect(s.gedraaid).toBe(true);
    expect(s.schaal * 2440).toBeLessThanOrEqual(PDF_HOOGTE_EERSTE);
  });

  it("gedraaid tekenen draait, spiegelt niet: linkerbovenhoek van de plaat komt rechtsboven", () => {
    const plaat: ZaagStaaf = {
      id: "p",
      voorraadId: "v",
      naam: "plaat",
      lengte: 2000,
      breedte: 1000,
      stukken: [{ id: "a#1", onderdeelId: "a", naam: "A", lengte: 500, breedte: 300, materiaal: "plaat", nerf: false, nummer: 1, x: 0, y: 0, gedraaid: false }],
    };
    const p = paginas2d([plaat])[0];
    const s = schaal2d([plaat]);
    expect(s.gedraaid).toBe(true);
    // stuk op (0,0) met b=300: X = marge + (1000 − 0 − 300) × schaal
    const x = (8 + 700 * s.schaal).toFixed(2);
    expect(p?.svg).toContain(`<rect x="${x}" y="20.00" width="${(300 * s.schaal).toFixed(2)}" height="${(500 * s.schaal).toFixed(2)}"`);
  });

  it("liggende platen (breder dan hoog op de pagina) worden niet gedraaid", () => {
    const plaat: ZaagStaaf = { id: "p", voorraadId: "v", naam: "plaat", lengte: 1000, breedte: 1000, stukken: [] };
    expect(schaal2d([plaat]).gedraaid).toBe(false);
  });
});

describe("rapport-JSON", () => {
  it("1D: één afbeelding per pagina met page_break ertussen en nooit erna, geen tabel per staaf, geen toc of achterblad", async () => {
    const inv = invoerVan("1d");
    const r = optimaliseer(inv);
    const data = await buildZaagplanReportData({ naam: "Test", resultaat: r, voorraad: inv.voorraad }, naarPngNep);
    expect(data.toc).toEqual({ enabled: false });
    expect(data.backcover).toEqual({ enabled: false });
    const secties = data.sections as { title: string; content: { type: string }[] }[];
    const zaag = secties.find((s) => s.title === "Zaagplan");
    expect(zaag).toBeDefined();
    const types = zaag?.content.map((c) => c.type) ?? [];
    expect(types[0]).toBe("image");
    expect(types[types.length - 1]).toBe("image");
    expect(types.filter((t) => t === "table")).toHaveLength(0);
    expect(types.filter((t) => t === "page_break")).toHaveLength(types.filter((t) => t === "image").length - 1);
    expect(types.filter((t) => t === "image").length).toBeLessThanOrEqual(5);
    expect(secties.map((s) => s.title)).toEqual(["Uitgangspunten", "Samenvatting", "Zaagplan", "Stuklijst"]);
  });

  it("2D: één afbeelding per plaat, stuklijst met positie per stuk", async () => {
    const inv = invoerVan("2d");
    const r = optimaliseer(inv);
    const data = await buildZaagplanReportData({ naam: "Test", resultaat: r, voorraad: inv.voorraad }, naarPngNep);
    const secties = data.sections as { title: string; content: { type: string; title?: string; rows?: string[][] }[] }[];
    const zaag = secties.find((s) => s.title === "Zaagplan per plaat");
    const types = zaag?.content.map((c) => c.type) ?? [];
    expect(types.filter((t) => t === "image")).toHaveLength(r.staven.length);
    expect(types[types.length - 1]).toBe("image");
    const stuklijst = secties.find((s) => s.title === "Stuklijst");
    const posities = stuklijst?.content.find((c) => c.type === "table" && c.title?.startsWith("Positie per stuk"));
    expect(posities?.rows).toHaveLength(r.samenvatting.aantalStukken);
    // review Opus 27-12 #1: bij een gedraaide tekening ligt de oorsprong rechtsboven; dat staat in de tabeltitel en in de tekening
    expect(schaal2d(r.staven).gedraaid).toBe(true);
    const uitleg = stuklijst?.content.find((c) => c.type === "paragraph" && (c as { text?: string }).text?.startsWith("Positie per stuk")) as { text?: string } | undefined;
    expect(uitleg?.text).toContain("rechtsboven; x loopt naar beneden en y naar links");
    // de markering staat na de stukken in de SVG, anders ligt een stuk op 0,0 eroverheen
    const svg = paginas2d(r.staven)[1]?.svg ?? "";
    expect(svg).toContain("0,0 · x ↓ · y ←");
    expect(svg.lastIndexOf("<rect")).toBeLessThan(svg.indexOf("0,0 · x ↓ · y ←"));
  });
});

describe("reviewherstel 27-12 (Opus)", () => {
  const stuk = (nummer: number, naam: string, lengte: number, breedte: number | null, x: number, onderdeelId = "o") => ({
    id: `${onderdeelId}#${nummer}`,
    onderdeelId,
    naam,
    lengte,
    breedte,
    materiaal: "m",
    nerf: false,
    nummer,
    x,
    y: 0,
    gedraaid: false,
  });

  it("#2 2D: een strook van 600 × 150 op een gedraaide plaat krijgt naam en maat op een kleinere letter, niet alleen het nummer", () => {
    // tekenvlak 75,6 breed × 302 hoog (schaal 0,504 van 2440 × 1220 op A4); op 18 past "7. Strook" niet, op 13 wel
    const l = kiesLabel(stuk(7, "Strook", 600, 150, 0), "2d", 75.6, 302, 18);
    expect(l.regels).toEqual(["7. Strook", "600 × 150"]);
    expect(l.fs).toBeGreaterThanOrEqual(13);
    expect(l.fs).toBeLessThan(18);
  });

  it("#3 1D: zestig klossen van 40 mm krijgen één bereik onder de balk in plaats van zestig overlappende nummers", () => {
    const kerf = 3;
    const stukken = Array.from({ length: 60 }, (_, i) => stuk(i + 1, "Klos", 40, null, i * (40 + kerf)));
    const staaf: ZaagStaaf = { id: "s1", voorraadId: "v", naam: "lat", lengte: 5400, breedte: 0, stukken };
    const svg = paginas1d([staaf], kerf)[0]?.svg ?? "";
    expect(svg).toContain(">1–60<");
    expect(svg).not.toContain(">10<");
    expect(svg).not.toContain(">59<");
  });

  it("#3 1D: losse smalle stukken van verschillende onderdelen: een nummer dat het vorige zou raken vervalt", () => {
    const onder = [
      { p: stuk(10, "a", 40, null, 0, "a"), x: 8, bw: 7.3 },
      { p: stuk(11, "b", 40, null, 43, "b"), x: 15.8, bw: 7.3 },
      { p: stuk(12, "c", 40, null, 400, "c"), x: 80, bw: 7.3 },
    ];
    expect(reeksenOnder(onder).map((r) => r.label)).toEqual(["10", "12"]);
  });

  it("#4 1D: het lengtelabel naast een staaf die bijna zo lang is als de langste wordt weggelaten", () => {
    const staven: ZaagStaaf[] = [
      { id: "a", voorraadId: "v1", naam: "lang", lengte: 5400, breedte: 0, stukken: [] },
      { id: "b", voorraadId: "v2", naam: "bijna", lengte: 5390, breedte: 0, stukken: [] },
      { id: "c", voorraadId: "v3", naam: "kort", lengte: 2700, breedte: 0, stukken: [] },
    ];
    const svg = paginas1d(staven, 3)[0]?.svg ?? "";
    expect(svg).not.toContain(">5390<");
    expect(svg).toContain(">2700<");
  });

  it("#5 hoofdletters tellen zwaarder in de breedteschatting", () => {
    expect(tekstBreedte("BOVENREGEL", 13)).toBeGreaterThan(tekstBreedte("bovenregel", 13));
    expect(tekstBreedte("BOVENREGEL", 13)).toBeCloseTo(10 * 0.72 * 13 + 6, 6);
  });
});
