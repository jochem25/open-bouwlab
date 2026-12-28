/**
 * Bouwt BM Reports JSON voor het zaagplan (werkplaatsuitdraai).
 *
 * Zelfde opzet als `uwReportBuilder.ts`: template `standaard_rapport` met
 * colofon; geen inhoudsopgave en geen achterblad (werkplaatsuitdraai, het
 * schema laat dat toe). De tekeningen komen uit `zaagplanPdf.ts` (SVG → PNG
 * via `svgToPngBase64`): 1D compact, alle staven op één schaal, gelijke staven
 * samengevoegd, zoveel per pagina als passen; 2D elke plaat op dezelfde schaal
 * en paginavullend. Geen tabel per staaf of plaat; de stuklijst blijft en
 * geeft in 2D ook de positie per stuk. Geen klantdata buiten wat de gebruiker
 * zelf als projectnaam invult.
 */
import { organisatieNaam } from "../../store/organisatieStore";
import type { ZaagResultaat, ZaagVoorraad } from "../../types/zaagplan";
import { svgToPngBase64 } from "../glaserSvg";
import { effectieveMaat } from "./model";
import { type Pagina1d, type Pagina2d, groepeerStaven, nummerBereik, paginas1d, paginas2d, schaal2d } from "./zaagplanPdf";

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Hele millimeters zonder decimaal, anders één decimaal (zoals in de tekening). */
function fmt(n: number, dec = 0): string {
  if (dec === 0) return Math.abs(n - Math.round(n)) < 1e-6 ? String(Math.round(n)) : n.toFixed(1);
  return n.toFixed(dec);
}

function mm2NaarM2(mm2: number): string {
  return (mm2 / 1e6).toFixed(3);
}

export interface ZaagReportInput {
  naam: string;
  resultaat: ZaagResultaat;
  voorraad: ZaagVoorraad[];
}

/** PNG-resolutie: 2 × 1000 eenheden op 166 mm ≈ 306 dpi. */
const PNG_SCHAAL = 2;

/** Omzetter SVG → PNG; standaard de browser-canvas, in tests vervangbaar. */
export type SvgNaarPng = (svg: string, schaal: number) => Promise<string>;

export async function buildZaagplanReportData(arg: ZaagReportInput, naarPng: SvgNaarPng = svgToPngBase64): Promise<Record<string, unknown>> {
  const today = todayIso();
  const d2 = arg.resultaat.modus === "2d";
  const title = arg.naam || (d2 ? "Zaagplan platen" : "Zaagplan latten en balken");

  const sections: Record<string, unknown>[] = [
    buildUitgangspunten(arg),
    buildSamenvatting(arg),
    await buildZaagplan(arg, naarPng),
    buildStuklijst(arg),
  ];
  if (arg.resultaat.nietGeplaatst.length > 0) sections.push(buildNietGeplaatst(arg));

  return {
    template: "standaard_rapport",
    format: "A4",
    orientation: "portrait",
    project: title,
    author: organisatieNaam(),
    date: today,
    version: "1.0",
    status: "CONCEPT",
    cover: { subtitle: d2 ? "Zaagplan plaatmateriaal voor de werkplaats" : "Zaagplan latten, balken en profielen voor de werkplaats" },
    colofon: {
      enabled: true,
      adviseur_bedrijf: organisatieNaam(),
      normen: "Geen norm; rekenkundige indeling (bin packing) met instelbare zaagsnede",
      datum: today,
      status_colofon: "CONCEPT",
      revision_history: [{ version: "1.0", date: today, author: "", description: "Eerste uitdraai" }],
    },
    // Werkplaatsuitdraai: geen inhoudsopgave en geen achterblad (schema: toc.enabled, backcover.enabled).
    toc: { enabled: false },
    sections,
    backcover: { enabled: false },
    metadata: { engine: "zaagplan", generated_at: new Date().toISOString(), strategie: arg.resultaat.strategie },
  };
}

function buildUitgangspunten(arg: ZaagReportInput): Record<string, unknown> {
  const r = arg.resultaat;
  const d2 = r.modus === "2d";
  const inst = r.instellingen;
  const instRows: string[][] = [
    ["Soort", d2 ? "Platen (2D)" : "Latten, balken en profielen (1D)"],
    ["Zaagsnede", `${fmt(inst.kerf)} mm (tussen twee stukken, niet aan de rand)`],
  ];
  if (!d2) {
    instRows.push(["Splitsen te lange delen", inst.maxDelen > 1 ? `maximaal ${inst.maxDelen} delen, overlap ${fmt(inst.overlap)} mm per verbinding` : "uit"]);
  } else {
    instRows.push(["Nerfrichting", inst.nerfAan ? "vast voor onderdelen met nerf (niet draaien)" : "vrij (alles mag draaien)"]);
  }
  const gebruikt = new Map<string, number>();
  for (const st of r.staven) gebruikt.set(st.voorraadId, (gebruikt.get(st.voorraadId) ?? 0) + 1);
  const voorraadRows = arg.voorraad.map((v) => [
    v.naam,
    d2 ? `${fmt(v.lengte)} × ${fmt(v.breedte ?? 0)}` : fmt(v.lengte),
    v.aantal === null ? "onbeperkt" : String(v.aantal),
    String(gebruikt.get(v.id) ?? 0),
  ]);
  return {
    title: "Uitgangspunten",
    level: 1,
    content: [
      { type: "table", title: "Instellingen", headers: ["Parameter", "Waarde"], rows: instRows },
      { type: "spacer", height_mm: 4 },
      {
        type: "table",
        title: "Voorraad",
        headers: ["Materiaal", d2 ? "Plaatmaat (mm)" : "Lengte (mm)", "Beschikbaar", "Gebruikt"],
        rows: voorraadRows,
      },
      {
        type: "paragraph",
        text: "Voorraadmaten zijn ingevoerd door de gebruiker en gelden als voorbeeld of eigen voorraad, niet als handelsnorm.",
      },
    ],
  };
}

function buildSamenvatting(arg: ZaagReportInput): Record<string, unknown> {
  const r = arg.resultaat;
  const s = r.samenvatting;
  const d2 = r.modus === "2d";
  const rows: string[][] = [
    [d2 ? "Aantal platen" : "Aantal staven", String(s.aantalStaven)],
    ["Aantal stukken", String(s.aantalStukken)],
    [d2 ? "Totaal plaatoppervlak" : "Totaal ingekochte lengte", d2 ? `${mm2NaarM2(s.totaalVoorraad)} m²` : `${fmt(s.totaalVoorraad)} mm`],
    ["Netto stukken", d2 ? `${mm2NaarM2(s.totaalNetto)} m²` : `${fmt(s.totaalNetto)} mm`],
    ["Afval incl. zaagsneden", `${d2 ? `${mm2NaarM2(s.afval)} m²` : `${fmt(s.afval)} mm`} (${fmt(s.afvalPct, 1)} %)`],
    ["Benutting", `${fmt(s.benuttingPct, 1)} %`],
    ["Niet geplaatst", String(s.nietGeplaatst)],
  ];
  if (s.ondergrens !== null) rows.push(["Ondergrens aantal staven", `${s.ondergrens}${s.optimaalBewezen ? " (gehaald: bewezen minimaal)" : ""}`]);
  const groepen = d2 ? [] : groepeerStaven(r.staven);
  if (!d2 && groepen.length < r.staven.length) {
    rows.push(["Verschillende zaagpatronen", `${groepen.length} (gelijke staven zijn in het zaagplan samengevoegd met aantal)`]);
  }
  const content: Record<string, unknown>[] = [{ type: "table", title: "Totalen", headers: ["Grootheid", "Waarde"], rows }];
  if (r.meldingen.length > 0) {
    content.push({ type: "spacer", height_mm: 3 });
    for (const m of r.meldingen) content.push({ type: "paragraph", text: `• ${m}` });
  }
  return { title: "Samenvatting", level: 1, content };
}

async function afbeelding(svg: string, naarPng: SvgNaarPng, bestandsnaam: string, caption: string): Promise<Record<string, unknown> | null> {
  try {
    const png = await naarPng(svg, PNG_SCHAAL);
    return {
      type: "image",
      src: { data: png, media_type: "image/png", filename: bestandsnaam },
      caption,
      width_mm: 170,
      alignment: "center",
    };
  } catch {
    return null;
  }
}

/**
 * Zaagplan: per pagina één afbeelding, `page_break` ertussen (nooit erna,
 * anders volgt een lege pagina vóór de stuklijst). De eerste afbeelding staat
 * direct onder de hoofdstuktitel; de hoogtes uit `zaagplanPdf.ts` passen daar.
 */
async function buildZaagplan(arg: ZaagReportInput, naarPng: SvgNaarPng): Promise<Record<string, unknown>> {
  const r = arg.resultaat;
  const d2 = r.modus === "2d";
  const content: Record<string, unknown>[] = [];
  const paginas: { svg: string; naam: string; caption: string }[] = d2
    ? paginas2d(r.staven).map((p: Pagina2d) => ({
        svg: p.svg,
        naam: `plaat-${p.index}.png`,
        caption: `Plaat ${p.index} van ${r.staven.length}: ${p.plaat.naam}, ${fmt(p.plaat.lengte)} × ${fmt(p.plaat.breedte)} mm, ${p.plaat.stukken.length} stukken, benutting ${p.benuttingPct.toFixed(1)} %`,
      }))
    : paginas1d(r.staven, r.instellingen.kerf).map((p: Pagina1d, i, alle) => ({
        svg: p.svg,
        naam: `zaagplan-${i + 1}.png`,
        caption: `Zaagplan pagina ${i + 1} van ${alle.length}: staven ${nummerBereik(p.nummers)}${p.groepen.length < p.nummers.length ? " (gelijke staven samengevoegd)" : ""}`,
      }));
  for (let i = 0; i < paginas.length; i++) {
    const p = paginas[i];
    if (!p) continue;
    if (i > 0) content.push({ type: "page_break" });
    const img = await afbeelding(p.svg, naarPng, p.naam, p.caption);
    if (img) content.push(img);
    else content.push({ type: "paragraph", text: `[tekening ${p.naam} kon niet worden gemaakt] ${p.caption}` });
  }
  if (content.length === 0) content.push({ type: "paragraph", text: "Geen staven of platen in het resultaat." });
  return { title: d2 ? "Zaagplan per plaat" : "Zaagplan", level: 1, content };
}

function buildStuklijst(arg: ZaagReportInput): Record<string, unknown> {
  const r = arg.resultaat;
  const d2 = r.modus === "2d";
  const perOnderdeel = new Map<string, { naam: string; materiaal: string; maat: string; aantal: number; nummers: number[] }>();
  for (const st of r.staven) {
    for (const p of st.stukken) {
      const sleutel = p.deel ? `${p.onderdeelId}/${p.deel.index}` : p.onderdeelId;
      const e = perOnderdeel.get(sleutel) ?? {
        naam: p.naam,
        materiaal: p.materiaal,
        maat: d2 ? `${fmt(p.lengte)} × ${fmt(p.breedte)}` : fmt(p.lengte),
        aantal: 0,
        nummers: [],
      };
      e.aantal++;
      e.nummers.push(p.nummer);
      perOnderdeel.set(sleutel, e);
    }
  }
  const rows = [...perOnderdeel.values()].map((e) => [e.naam, e.materiaal, e.maat, String(e.aantal), nummerBereik(e.nummers)]);
  const content: Record<string, unknown>[] = [
    { type: "table", headers: ["Onderdeel", "Materiaal", d2 ? "Maat (mm)" : "Lengte (mm)", "Aantal", "Nummers in het zaagplan"], rows },
  ];
  if (!d2 && groepeerStaven(r.staven).length < r.staven.length) {
    content.push({
      type: "paragraph",
      text: "Gelijke staven staan in het zaagplan één keer getekend met hun aantal; de nummers in de tekening zijn die van de eerste staaf van de groep.",
    });
  }
  if (d2) {
    const perStuk: string[][] = [];
    r.staven.forEach((st, i) => {
      for (const p of st.stukken) {
        const m = effectieveMaat(p);
        perStuk.push([String(p.nummer), String(i + 1), p.naam, `${fmt(m.l)} × ${fmt(m.b)}`, `${fmt(p.x)}, ${fmt(p.y)}`, p.gedraaid ? "ja" : "nee"]);
      }
    });
    content.push({ type: "spacer", height_mm: 4 });
    const gedraaid = schaal2d(r.staven).gedraaid;
    content.push({
      type: "paragraph",
      text: `Positie per stuk in mm: x langs de plaatlengte, y langs de plaatbreedte, gemeten vanaf de hoek 0,0 van de plaat. In de tekening ligt die hoek ${gedraaid ? "rechtsboven; x loopt naar beneden en y naar links" : "linksboven; x loopt naar rechts en y naar beneden"} (zie de markering 0,0 op elke plaat).`,
    });
    content.push({
      type: "table",
      title: "Positie per stuk",
      headers: ["Nr", "Plaat", "Onderdeel", "Maat (mm)", "Positie x, y (mm)", "Gedraaid"],
      rows: perStuk,
    });
  }
  return { title: "Stuklijst", level: 1, content };
}

function buildNietGeplaatst(arg: ZaagReportInput): Record<string, unknown> {
  const r = arg.resultaat;
  const d2 = r.modus === "2d";
  const rows = r.nietGeplaatst.map((n) => [n.stuk.naam, n.stuk.materiaal, d2 ? `${fmt(n.stuk.lengte)} × ${fmt(n.stuk.breedte)}` : fmt(n.stuk.lengte), n.reden]);
  return {
    title: "Niet geplaatst",
    level: 1,
    content: [
      { type: "paragraph", text: "Deze stukken staan niet in het zaagplan. Vul voorraad aan, sta splitsen toe of pas de maat aan." },
      { type: "table", headers: ["Onderdeel", "Materiaal", d2 ? "Maat (mm)" : "Lengte (mm)", "Reden"], rows },
    ],
  };
}
