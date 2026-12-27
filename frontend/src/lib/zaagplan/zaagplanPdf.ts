/**
 * Zaagplan — paginaopbouw voor de werkplaats-PDF (pure functies, SVG als string).
 *
 * Eenheden: SVG-eenheden, 1000 per afbeeldingsbreedte. In het
 * `standaard_rapport` van BM Reports is de contentbreedte 166 mm (470,5 pt),
 * dus 1 eenheid ≈ 0,166 mm en tekst van 13 eenheden ≈ 2,2 mm (≈ 6 pt): de
 * ondergrens voor leesbaarheid op A4. De renderer verkleint een afbeelding die
 * hoger is dan de resterende pagina; de hoogtes hier blijven daaronder
 * (gemeten 27-12-2026 met de KBA-tenant: 600 pt beschikbaar na een
 * hoofdstuktitel, 636 pt na een page_break, bij 470,5 pt breedte).
 *
 * 1D: alle staven op één vaste schaal (langste voorraadmaat = volle breedte),
 * gelijke staven samengevoegd met aantal, zoveel rijen per pagina als passen.
 * 2D: elke plaat op dezelfde schaal, paginavullend; de tekening wordt gedraaid
 * als de plaat daarmee groter op de pagina komt (lengte van boven naar beneden).
 */
import type { ZaagPlaatsing, ZaagStaaf } from "../../types/zaagplan";
import { effectieveMaat, gebruikteLengte1d } from "./model";
import { KLEUR, kleurIndexen, stukKleur, stukLabel } from "./zaagplanSvg";

export const PDF_BREEDTE = 1000;
const MARGE = 8;
const TEKEN_B = PDF_BREEDTE - 2 * MARGE;
/** Hoogte (eenheden) die na een hoofdstuktitel resp. na een page_break past zonder verkleinen. */
export const PDF_HOOGTE_EERSTE = 1260;
export const PDF_HOOGTE_VERVOLG = 1340;
const KOP_H = 20;
/** 1D-rij: titelregel, balk, regel eronder voor nummers van smalle stukken. */
const RIJ_H = 76;
const BALK_Y = 16;
const BALK_H = 46;
const ONDER_Y = 72;
const FS = 13;
const FS_KLEIN = 10;
const FONT = "Helvetica, Arial, sans-serif";
/** Contentbreedte van het rapport in mm; voor de schaalvermelding. */
const PAPIER_BREEDTE_MM = 166;

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function fmt(n: number): string {
  return Math.abs(n - Math.round(n)) < 1e-6 ? String(Math.round(n)) : n.toFixed(1);
}

/** Geschatte tekstbreedte (Helvetica, gemiddeld 0,56 em per teken) past in `breedte`. */
export function pastTekst(tekst: string, fontSize: number, breedte: number): boolean {
  return tekst.length * fontSize * 0.56 + 6 <= breedte;
}

function tekst(x: number, y: number, inhoud: string, fs: number, opties: { anchor?: string; bold?: boolean; kleur?: string } = {}): string {
  return `<text x="${x.toFixed(2)}" y="${y.toFixed(2)}"${opties.anchor ? ` text-anchor="${opties.anchor}"` : ""} font-family="${FONT}" font-size="${fs}"${opties.bold ? ' font-weight="bold"' : ""} fill="${opties.kleur ?? KLEUR.tekst}">${esc(inhoud)}</text>`;
}

function arcering(id: string): string {
  return `<defs><pattern id="${esc(id)}" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="8" stroke="${KLEUR.restArcering}" stroke-width="2"/></pattern></defs>`;
}

/**
 * Label in een vlak van `bw` × `bh` eenheden: zo rijk als past. Geeft de
 * regels terug (één of twee) en de fontgrootte; `onder` = nummer past niet
 * in het vlak en komt eronder (alleen 1D).
 */
export function kiesLabel(p: ZaagPlaatsing, modus: "1d" | "2d", bw: number, bh: number, fs = FS): { regels: string[]; fs: number; onder: boolean } {
  const lbl = stukLabel(p, modus);
  const nr = String(p.nummer);
  const tweeRegels = bh >= 2 * fs + 6;
  if (tweeRegels && pastTekst(lbl.regel1, fs, bw) && pastTekst(lbl.regel2, fs, bw)) return { regels: [lbl.regel1, lbl.regel2], fs, onder: false };
  if (tweeRegels && pastTekst(nr, fs, bw) && pastTekst(lbl.regel2, fs, bw)) return { regels: [nr, lbl.regel2], fs, onder: false };
  if (pastTekst(nr, fs, bw) && bh >= fs + 4) return { regels: [nr], fs, onder: false };
  if (pastTekst(nr, FS_KLEIN, bw) && bh >= FS_KLEIN + 3) return { regels: [nr], fs: FS_KLEIN, onder: false };
  return { regels: [nr], fs: FS_KLEIN, onder: true };
}

// ---------------------------------------------------------------- 1D

export interface StaafGroep {
  /** Representant (eerste staaf van de groep); de stuknummers in de tekening zijn de hare. */
  staaf: ZaagStaaf;
  /** Staafnummers (1-gebaseerd, volgorde van het resultaat) van alle staven in de groep. */
  nummers: number[];
}

function handtekening(st: ZaagStaaf): string {
  return `${st.voorraadId}|${st.naam}|${st.lengte}|${st.stukken.map((p) => `${p.onderdeelId}#${p.deel?.index ?? 0}:${p.lengte}`).join(",")}`;
}

/** Gelijke staven (zelfde voorraad en dezelfde reeks stukken) samenvoegen, volgorde van eerste voorkomen. */
export function groepeerStaven(staven: ZaagStaaf[]): StaafGroep[] {
  const map = new Map<string, StaafGroep>();
  staven.forEach((st, i) => {
    const h = handtekening(st);
    const g = map.get(h);
    if (g) g.nummers.push(i + 1);
    else map.set(h, { staaf: st, nummers: [i + 1] });
  });
  return [...map.values()];
}

/** "3–8", "3, 5, 9–11" */
export function nummerBereik(nummers: number[]): string {
  const s = [...nummers].sort((a, b) => a - b);
  const delen: string[] = [];
  let i = 0;
  while (i < s.length) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === (s[j] ?? 0) + 1) j++;
    delen.push(j > i + 1 ? `${s[i]}–${s[j]}` : j === i + 1 ? `${s[i]}, ${s[j]}` : `${s[i]}`);
    i = j + 1;
  }
  return delen.join(", ");
}

export function rijenPerPagina(hoogte: number): number {
  return Math.max(1, Math.floor((hoogte - KOP_H) / RIJ_H));
}

/** Verdeel groepen over pagina's: de eerste pagina (na de hoofdstuktitel) is lager dan de volgende. */
export function verdeelInPaginas<T>(items: T[], eerste = rijenPerPagina(PDF_HOOGTE_EERSTE), vervolg = rijenPerPagina(PDF_HOOGTE_VERVOLG)): T[][] {
  const paginas: T[][] = [];
  let i = 0;
  while (i < items.length) {
    const n = paginas.length === 0 ? eerste : vervolg;
    paginas.push(items.slice(i, i + n));
    i += n;
  }
  return paginas;
}

export interface Pagina1d {
  svg: string;
  groepen: StaafGroep[];
  /** Staafnummers op deze pagina (voor het bijschrift). */
  nummers: number[];
}

/** Schaal (eenheden per mm) voor alle 1D-staven: de langste staaf vult de breedte. */
export function schaal1d(staven: ZaagStaaf[]): number {
  const maxL = Math.max(1, ...staven.map((s) => s.lengte));
  return TEKEN_B / maxL;
}

function rij1d(g: StaafGroep, y: number, schaal: number, kerf: number, kleuren: Map<string, number>, maxL: number): string {
  const st = g.staaf;
  const d: string[] = [];
  const rest = st.lengte - gebruikteLengte1d(st.stukken, kerf);
  const aantal = g.nummers.length;
  const titel = `${aantal > 1 ? `${aantal} × · ` : ""}${aantal > 1 ? "staven" : "staaf"} ${nummerBereik(g.nummers)} · ${st.naam} ${fmt(st.lengte)} mm · rest ${fmt(rest)} mm`;
  d.push(tekst(MARGE, y + 12, titel, FS, { bold: aantal > 1 }));
  const bw0 = st.lengte * schaal;
  const by = y + BALK_Y;
  d.push(arcering(`arc-${st.id}`));
  d.push(`<rect x="${MARGE}" y="${by}" width="${bw0.toFixed(2)}" height="${BALK_H}" fill="url(#arc-${esc(st.id)})" stroke="${KLEUR.rand}" stroke-width="1"/>`);
  if (st.lengte < maxL - 1e-6) {
    d.push(tekst(MARGE + bw0 + 6, by + BALK_H / 2 + 4, `${fmt(st.lengte)}`, FS_KLEIN, { kleur: KLEUR.tekstMuted }));
  }
  for (const p of st.stukken) {
    const x = MARGE + p.x * schaal;
    const bw = p.lengte * schaal;
    const kleur = stukKleur(kleuren.get(p.onderdeelId) ?? 0);
    d.push(`<rect x="${x.toFixed(2)}" y="${by}" width="${bw.toFixed(2)}" height="${BALK_H}" fill="${kleur}" stroke="${KLEUR.stukRand}" stroke-width="0.8"/>`);
    if (kerf > 0 && p.x + p.lengte < st.lengte - 1e-6) {
      d.push(`<rect x="${(x + bw).toFixed(2)}" y="${by}" width="${Math.max(0.6, kerf * schaal).toFixed(2)}" height="${BALK_H}" fill="${KLEUR.kerf}"/>`);
    }
    const lbl = kiesLabel(p, "1d", bw, BALK_H);
    const cx = x + bw / 2;
    if (lbl.onder) {
      d.push(tekst(cx, y + ONDER_Y, lbl.regels[0] ?? "", lbl.fs, { anchor: "middle" }));
    } else if (lbl.regels.length === 2) {
      d.push(tekst(cx, by + 19, lbl.regels[0] ?? "", lbl.fs, { anchor: "middle", bold: true }));
      d.push(tekst(cx, by + 37, lbl.regels[1] ?? "", lbl.fs, { anchor: "middle" }));
    } else {
      d.push(tekst(cx, by + BALK_H / 2 + lbl.fs / 2 - 1, lbl.regels[0] ?? "", lbl.fs, { anchor: "middle", bold: true }));
    }
  }
  return d.join("");
}

/**
 * Pagina's met staven voor de PDF. `kleuren` komt uit `kleurIndexen` van alle
 * staven, zodat de kleur per onderdeel op elke pagina gelijk is.
 */
export function paginas1d(staven: ZaagStaaf[], kerf: number): Pagina1d[] {
  if (staven.length === 0) return [];
  const kleuren = kleurIndexen(staven);
  const groepen = groepeerStaven(staven);
  const schaal = schaal1d(staven);
  const maxL = Math.max(...staven.map((s) => s.lengte));
  const mmPapierPerM = (1000 * schaal * PAPIER_BREEDTE_MM) / PDF_BREEDTE;
  const verdeeld = verdeelInPaginas(groepen);
  return verdeeld.map((gr, pi) => {
    const h = KOP_H + gr.length * RIJ_H;
    const d: string[] = [];
    d.push(`<rect x="0" y="0" width="${PDF_BREEDTE}" height="${h}" fill="${KLEUR.achtergrond}"/>`);
    const kop = `Zaagplan · pagina ${pi + 1} van ${verdeeld.length} · ${groepen.length < staven.length ? "gelijke staven samengevoegd, nummers van de eerste staaf · " : ""}schaal: 1 m = ${mmPapierPerM.toFixed(1)} mm op papier (langste staaf ${fmt(maxL)} mm = volle breedte)`;
    d.push(tekst(MARGE, 13, kop, FS_KLEIN, { kleur: KLEUR.tekstMuted }));
    gr.forEach((g, i) => d.push(rij1d(g, KOP_H + i * RIJ_H, schaal, kerf, kleuren, maxL)));
    return {
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${PDF_BREEDTE}" height="${h}" viewBox="0 0 ${PDF_BREEDTE} ${h}">${d.join("")}</svg>`,
      groepen: gr,
      nummers: gr.flatMap((g) => g.nummers),
    };
  });
}

// ---------------------------------------------------------------- 2D

/** Beschikbare tekenhoogte voor een plaat (eenheden): past na een hoofdstuktitel én na een page_break. */
const PLAAT_H_MAX = PDF_HOOGTE_EERSTE - KOP_H - MARGE - 2;

export interface Schaal2d {
  /** eenheden per mm */
  schaal: number;
  /** tekening gedraaid: plaatlengte van boven naar beneden */
  gedraaid: boolean;
}

/** Eén schaal voor alle platen, paginavullend; gedraaid als dat duidelijk groter is. */
export function schaal2d(platen: ZaagStaaf[]): Schaal2d {
  const maxL = Math.max(1, ...platen.map((p) => p.lengte));
  const maxB = Math.max(1, ...platen.map((p) => p.breedte));
  const liggend = Math.min(TEKEN_B / maxL, PLAAT_H_MAX / maxB);
  const staand = Math.min(TEKEN_B / maxB, PLAAT_H_MAX / maxL);
  return staand > liggend * 1.05 ? { schaal: staand, gedraaid: true } : { schaal: liggend, gedraaid: false };
}

export interface Pagina2d {
  svg: string;
  plaat: ZaagStaaf;
  index: number;
  benuttingPct: number;
}

/** Eén plaat als pagina-afbeelding. */
export function paginaPlaat2d(plaat: ZaagStaaf, index: number, totaal: number, s: Schaal2d, kleuren: Map<string, number>): Pagina2d {
  const L = plaat.lengte;
  const B = plaat.breedte;
  const k = s.schaal;
  const tekenB = (s.gedraaid ? B : L) * k;
  const tekenH = (s.gedraaid ? L : B) * k;
  const h = Math.ceil(KOP_H + tekenH + MARGE);
  // Plaatcoördinaat (x langs lengte, y langs breedte) → tekening. Gedraaid = 90° rechtsom:
  // de lengte loopt naar beneden, de breedte van rechts naar links (geen spiegeling).
  const rechthoek = (x: number, y: number, l: number, b: number): { X: number; Y: number; W: number; H: number } =>
    s.gedraaid
      ? { X: MARGE + (B - y - b) * k, Y: KOP_H + x * k, W: b * k, H: l * k }
      : { X: MARGE + x * k, Y: KOP_H + y * k, W: l * k, H: b * k };
  const netto = plaat.stukken.reduce((a, p) => a + p.lengte * p.breedte, 0);
  const benutting = L * B > 0 ? (100 * netto) / (L * B) : 0;
  const d: string[] = [];
  d.push(`<rect x="0" y="0" width="${PDF_BREEDTE}" height="${h}" fill="${KLEUR.achtergrond}"/>`);
  d.push(tekst(MARGE, 13, `Plaat ${index} van ${totaal} · ${plaat.naam} ${fmt(L)} × ${fmt(B)} mm · benutting ${benutting.toFixed(1)} %${s.gedraaid ? " · lengte van boven naar beneden" : ""}`, FS, { bold: true }));
  d.push(arcering(`arc-${plaat.id}`));
  d.push(`<rect x="${MARGE}" y="${KOP_H}" width="${tekenB.toFixed(2)}" height="${tekenH.toFixed(2)}" fill="url(#arc-${esc(plaat.id)})" stroke="${KLEUR.rand}" stroke-width="1.2"/>`);
  for (const p of plaat.stukken) {
    const m = effectieveMaat(p);
    const r = rechthoek(p.x, p.y, m.l, m.b);
    const kleur = stukKleur(kleuren.get(p.onderdeelId) ?? 0);
    d.push(`<rect x="${r.X.toFixed(2)}" y="${r.Y.toFixed(2)}" width="${r.W.toFixed(2)}" height="${r.H.toFixed(2)}" fill="${kleur}" stroke="${KLEUR.stukRand}" stroke-width="0.9"/>`);
    if (p.nerf) {
      // Nerf langs de lengte van het stuk: in plaatcoördinaten langs x (niet gedraaid stuk) of langs y (gedraaid stuk).
      const n = 3;
      for (let i = 1; i <= n; i++) {
        const langsX = !p.gedraaid;
        const a = langsX ? rechthoek(p.x + 3 / k, p.y + (m.b * i) / (n + 1), m.l - 6 / k, 0) : rechthoek(p.x + (m.l * i) / (n + 1), p.y + 3 / k, 0, m.b - 6 / k);
        d.push(`<line x1="${a.X.toFixed(2)}" y1="${a.Y.toFixed(2)}" x2="${(a.X + a.W).toFixed(2)}" y2="${(a.Y + a.H).toFixed(2)}" stroke="${KLEUR.stukRand}" stroke-opacity="0.3" stroke-width="0.8"/>`);
      }
    }
    const fs = Math.max(FS, Math.min(18, Math.min(r.W, r.H) / 4));
    const lbl = kiesLabel(p, "2d", r.W, r.H, fs);
    const cx = r.X + r.W / 2;
    const cy = r.Y + r.H / 2;
    if (lbl.onder) continue; // te klein voor tekst; staat in de stuklijst
    if (lbl.regels.length === 2) {
      d.push(tekst(cx, cy - 2, lbl.regels[0] ?? "", lbl.fs, { anchor: "middle", bold: true }));
      d.push(tekst(cx, cy + lbl.fs + 1, lbl.regels[1] ?? "", lbl.fs, { anchor: "middle" }));
    } else {
      d.push(tekst(cx, cy + lbl.fs / 2 - 1, lbl.regels[0] ?? "", lbl.fs, { anchor: "middle", bold: true }));
    }
  }
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${PDF_BREEDTE}" height="${h}" viewBox="0 0 ${PDF_BREEDTE} ${h}">${d.join("")}</svg>`,
    plaat,
    index,
    benuttingPct: benutting,
  };
}

export function paginas2d(platen: ZaagStaaf[]): Pagina2d[] {
  if (platen.length === 0) return [];
  const kleuren = kleurIndexen(platen);
  const s = schaal2d(platen);
  return platen.map((p, i) => paginaPlaat2d(p, i + 1, platen.length, s, kleuren));
}
