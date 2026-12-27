/**
 * Bouwt BM Reports JSON voor het zaagplan (werkplaatsuitdraai).
 *
 * Zelfde opzet als `uwReportBuilder.ts`: template `standaard_rapport`, colofon
 * en inhoudsopgave, secties met tabellen en afbeeldingen (PNG uit de SVG's
 * van `zaagplanSvg.ts`, via `svgToPngBase64`). Geen klantdata buiten wat de
 * gebruiker zelf als projectnaam invult.
 */
import { organisatieNaam } from "../../store/organisatieStore";
import type { ZaagResultaat, ZaagVoorraad } from "../../types/zaagplan";
import { svgToPngBase64 } from "../glaserSvg";
import { effectieveMaat, gebruikteLengte1d } from "./model";
import { kleurIndexen, svgPlaat2d, svgStaaf1d } from "./zaagplanSvg";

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

export async function buildZaagplanReportData(arg: ZaagReportInput): Promise<Record<string, unknown>> {
  const today = todayIso();
  const d2 = arg.resultaat.modus === "2d";
  const title = arg.naam || (d2 ? "Zaagplan platen" : "Zaagplan latten en balken");

  const sections: Record<string, unknown>[] = [
    buildUitgangspunten(arg),
    buildSamenvatting(arg),
    await buildZaagplan(arg),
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
    toc: { enabled: true, title: "Inhoudsopgave", max_depth: 2 },
    sections,
    backcover: { enabled: true },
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
  const content: Record<string, unknown>[] = [{ type: "table", title: "Totalen", headers: ["Grootheid", "Waarde"], rows }];
  if (r.meldingen.length > 0) {
    content.push({ type: "spacer", height_mm: 3 });
    for (const m of r.meldingen) content.push({ type: "paragraph", text: `• ${m}` });
  }
  return { title: "Samenvatting", level: 1, content };
}

async function buildZaagplan(arg: ZaagReportInput): Promise<Record<string, unknown>> {
  const r = arg.resultaat;
  const d2 = r.modus === "2d";
  const kleuren = kleurIndexen(r.staven);
  const content: Record<string, unknown>[] = [];
  for (let i = 0; i < r.staven.length; i++) {
    const st = r.staven[i];
    if (!st) continue;
    const svg = d2 ? svgPlaat2d(st, r.instellingen.kerf, kleuren) : svgStaaf1d(st, r.instellingen.kerf, kleuren);
    let afbeelding: Record<string, unknown> | null = null;
    try {
      const png = await svgToPngBase64(svg, 2);
      afbeelding = {
        type: "image",
        src: { data: png, media_type: "image/png", filename: `${d2 ? "plaat" : "staaf"}-${i + 1}.png` },
        caption: `${d2 ? "Plaat" : "Staaf"} ${i + 1}: ${st.naam}, ${d2 ? `${fmt(st.lengte)} × ${fmt(st.breedte)}` : fmt(st.lengte)} mm`,
        width_mm: 170,
        alignment: "center",
      };
    } catch {
      afbeelding = null;
    }
    const rows = st.stukken.map((p) => {
      const m = effectieveMaat(p);
      return d2
        ? [String(p.nummer), p.naam, `${fmt(m.l)} × ${fmt(m.b)}`, `${fmt(p.x)}, ${fmt(p.y)}`, p.gedraaid ? "ja" : "nee"]
        : [String(p.nummer), p.naam, fmt(p.lengte), fmt(p.x)];
    });
    const rest = d2
      ? `rest ${mm2NaarM2(st.lengte * st.breedte - st.stukken.reduce((a, p) => a + p.lengte * p.breedte, 0))} m²`
      : `rest ${fmt(st.lengte - gebruikteLengte1d(st.stukken, r.instellingen.kerf))} mm`;
    content.push({ type: "heading_2", title: `${d2 ? "Plaat" : "Staaf"} ${i + 1} — ${st.naam} (${rest})` });
    if (afbeelding) content.push(afbeelding);
    content.push({
      type: "table",
      headers: d2 ? ["Nr", "Onderdeel", "Maat (mm)", "Positie x, y (mm)", "Gedraaid"] : ["Nr", "Onderdeel", "Lengte (mm)", "Positie x (mm)"],
      rows,
    });
    content.push({ type: "spacer", height_mm: 4 });
  }
  if (content.length === 0) content.push({ type: "paragraph", text: "Geen staven of platen in het resultaat." });
  return { title: d2 ? "Zaagplan per plaat" : "Zaagplan per staaf", level: 1, content };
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
  const rows = [...perOnderdeel.values()].map((e) => [e.naam, e.materiaal, e.maat, String(e.aantal), e.nummers.sort((a, b) => a - b).join(", ")]);
  return {
    title: "Stuklijst",
    level: 1,
    content: [{ type: "table", headers: ["Onderdeel", "Materiaal", d2 ? "Maat (mm)" : "Lengte (mm)", "Aantal", "Nummers in het zaagplan"], rows }],
  };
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
