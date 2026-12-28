/**
 * Model van het scherm "3D-detail": blokken met een materiaal uit de
 * materialendatabase, omgevingen, randen (rechthoeken op assenvlakken), vlak-
 * en lijnvormige delen voor chi, en de vertaling naar de rekenkern. Pure
 * functies; maten in mm, z omhoog. Indicatief, niet normatief gevalideerd.
 */
import type { T2dInvoer } from "../types/thermal2d";
import type { T3dInvoer, T3dRand, T3dUitvoer } from "../types/thermal3d";
import { getMaterialById } from "./materialsDatabase";
import { surfaceResistances } from "./rcCalculation";
import { type Detail, type DetailRechthoek, markeerRand, naarInvoer as naarInvoer2d, nieuwId, uVanSnede } from "./thermal2dModel";

export { nieuwId };

export type As = "x" | "y" | "z";
export const ASSEN: As[] = ["x", "y", "z"];

export interface Blok3d {
  id: string;
  materiaalId: string;
  /** Eigen lambda [W/(m·K)]; gaat voor de materialendatabase. 0 = uitsparing. */
  lambdaEigen: number | null;
  naam?: string;
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
}

export interface Omgeving3d {
  id: string;
  naam: string;
  t: number;
}

export interface Rand3d {
  id: string;
  naam?: string;
  omgevingId: string;
  x1: number;
  y1: number;
  z1: number;
  x2: number;
  y2: number;
  z2: number;
  rs: number;
}

export interface DeelVlak3d {
  id: string;
  naam: string;
  u: number;
  /** [m²] */
  oppervlak: number;
  /** Waar U en A vandaan komen (zichtbaar in de aftrekking). */
  bron: string;
  /** Blokken of randen zijn gewijzigd nadat dit deel is bepaald; χ wordt dan achtergehouden tot bevestiging. */
  verouderd?: boolean;
}

/** Doorsnede voor ψ uit de 2D-kern: het vlak `as` = `plaats`. */
export interface Snede {
  as: As;
  plaats: number;
}

export interface DeelLijn3d {
  id: string;
  naam: string;
  /** ψ [W/(m·K)]; null = nog niet bepaald (χ wordt dan niet getoond). */
  psi: number | null;
  /** [mm] */
  lengte: number;
  bron: string;
  /** Doorsnede waarop ψ met de 2D-kern bepaald kan worden. */
  snede: Snede | null;
  verouderd?: boolean;
}

/** Gebruiksfuncties van Bbl tabel 4.117 (geldend 2026-09-24). */
export type Gebruiksfunctie =
  | "woon"
  | "bijeenkomst"
  | "cel"
  | "gezondheidszorg"
  | "industrie"
  | "kantoor"
  | "logies"
  | "onderwijs"
  | "sport"
  | "winkel"
  | "overig"
  | "bouwwerkGeenGebouw";

export const GEBRUIKSFUNCTIES: Gebruiksfunctie[] = [
  "woon",
  "bijeenkomst",
  "cel",
  "gezondheidszorg",
  "industrie",
  "kantoor",
  "logies",
  "onderwijs",
  "sport",
  "winkel",
  "overig",
  "bouwwerkGeenGebouw",
];

/**
 * Minimale binnenoppervlaktetemperatuurfactor, Bbl artikel 4.119 lid 1 en
 * tabel 4.117 (corpus kennis-v2, bbl__afdeling-4-3-paragraaf-4-3-1-tot-4-3-9.md,
 * artikel_status geldend, toestand 2026-09-24; gelezen 27-12-2026).
 * `null` = geen eis ("–" in de tabel). De tabel eist bepaling volgens NEN 2778;
 * deze module toetst die bepalingsmethode niet.
 */
export function fEisBbl(functie: Gebruiksfunctie): number | null {
  switch (functie) {
    case "woon":
      return 0.65;
    case "overig":
    case "bouwwerkGeenGebouw":
      return null;
    default:
      return 0.5;
  }
}

export type VoorbeeldSoort = "hoekMetDak" | "balkDoorGevel" | "ankerDoorIsolatie";

export interface Voorbeeld {
  soort: VoorbeeldSoort;
  parameters: Record<string, number>;
}

export interface Raster3d {
  minCel: number;
  maxCel: number;
  groei: number;
  minAantal: number;
}

export interface Detail3d {
  titel: string;
  omgevingen: Omgeving3d[];
  binnenId: string;
  buitenId: string;
  blokken: Blok3d[];
  randen: Rand3d[];
  delenVlak: DeelVlak3d[];
  delenLijn: DeelLijn3d[];
  raster: Raster3d;
  controleVerfijning: boolean;
  gebruiksfunctie: Gebruiksfunctie;
  /** Gezet zolang het detail uit een voorbeeldgenerator komt; vervalt bij handmatig bewerken. */
  voorbeeld: Voorbeeld | null;
}

export const BESTAND_SCHEMA = "open-bouwlab/detail-3d/1";

/** Standaardraster: de drie voorbeelden blijven onder 300 k cellen. */
export const RASTER_STANDAARD: Raster3d = { minCel: 5, maxCel: 50, groei: 1.5, minAantal: 3 };
/** Boven dit aantal roostercellen laat het scherm vooraf tijd en geheugen zien. */
export const CELLEN_WAARSCHUWING = 1_000_000;
/** Harde grens van de kern (`MAX_CELLEN` in thermal3d-core). */
export const CELLEN_MAX = 4_000_000;
/** Verfijningscontrole (×8 cellen) alleen tot hier, anders loopt hij tegen de grens. */
export const CELLEN_VERFIJNING_MAX = 500_000;
/** Gemeten 27-12-2026 in een Chrome-worker: ~2,4 s en ~100 MB per miljoen cellen (100 B per cel). */
export const SECONDEN_PER_MILJOEN = 2.4;
export const BYTES_PER_CEL = 100;

const EPS = 1e-6;
const WAND = surfaceResistances("wall");
/** Rsi bij warmtestroom omhoog (plafond), NTA 8800:2025+C1:2026 tabel C.2. */
const RSI_OMHOOG = 0.1;
const RSI_OMLAAG = 0.17;

export const BINNEN_ID = "binnen";
export const BUITEN_ID = "buiten";

export function leegDetail3d(): Detail3d {
  return {
    titel: "",
    omgevingen: [
      { id: BINNEN_ID, naam: "binnen", t: 20 },
      { id: BUITEN_ID, naam: "buiten", t: 0 },
    ],
    binnenId: BINNEN_ID,
    buitenId: BUITEN_ID,
    blokken: [],
    randen: [],
    delenVlak: [],
    delenLijn: [],
    raster: { ...RASTER_STANDAARD },
    controleVerfijning: true,
    gebruiksfunctie: "woon",
    voorbeeld: null,
  };
}

/** Lambda waarmee de kern rekent; `null` = eigen lambda nodig. */
export function rekenLambda3d(b: Blok3d): number | null {
  if (b.lambdaEigen !== null) return b.lambdaEigen;
  const m = getMaterialById(b.materiaalId);
  if (!m) return null;
  if (m.rdFixed !== null) return m.rdFixed > 0 ? Math.min(b.dx, b.dy, b.dz) / 1000 / m.rdFixed : null;
  return m.lambda;
}

export function blokNaam(b: Blok3d): string {
  return b.naam ?? getMaterialById(b.materiaalId)?.name ?? "onbekend materiaal";
}

/** As loodrecht op een rand (de maat die 0 is), of null als dat er niet precies een is. */
export function randNormaal(r: Pick<Rand3d, "x1" | "y1" | "z1" | "x2" | "y2" | "z2">): As | null {
  const nul = ASSEN.filter((a) => Math.abs(r[`${a}2`] - r[`${a}1`]) <= EPS);
  return nul.length === 1 ? nul[0]! : null;
}

/** Oppervlakte van een rand [m²] (nominaal, los van de omtrek). */
export function randOppervlak(r: Rand3d): number {
  return (
    ASSEN.map((a) => Math.abs(r[`${a}2`] - r[`${a}1`]))
      .filter((d) => d > EPS)
      .reduce((p, d) => p * d, 1) * 1e-6
  );
}

/**
 * Aan welke kant van een rand de omgeving (lucht) ligt: +1 als de kant met
 * hogere coördinaat vrij is, −1 als de lagere kant vrij is, 0 als het niet te
 * bepalen is (geen asvlak, of evenveel stemmen). Gemeten op een 3×3-raster van
 * punten op de rand (een doorbreking in het midden, zoals een balk, beslist dus
 * niet). Een later gelegd blok ligt bovenop; λ = 0 is een uitsparing en telt
 * als lucht.
 */
export function randLuchtzijde(detail: Pick<Detail3d, "blokken">, r: Rand3d): 1 | -1 | 0 {
  const as = randNormaal(r);
  if (!as) return 0;
  const plaats = r[`${as}1`];
  const [h, v] = snedeAssen(as);
  const eps = 0.25;
  const materiaalOp = (p: Record<As, number>): boolean => {
    let bovenste: Blok3d | null = null;
    for (const b of detail.blokken) {
      if (p.x >= b.x && p.x <= b.x + b.dx && p.y >= b.y && p.y <= b.y + b.dy && p.z >= b.z && p.z <= b.z + b.dz) bovenste = b;
    }
    return bovenste !== null && (rekenLambda3d(bovenste) ?? 1) > 0;
  };
  // Eerst 3x3 punten; geeft dat geen uitslag (bijvoorbeeld een doorbreking die het hele
  // middenstuk van het vlak beslaat, gemeten 28-12-2026), dan 9x9.
  for (const n of [3, 9]) {
    let stemmen = 0;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const p: Record<As, number> = { x: 0, y: 0, z: 0 };
        p[h] = r[`${h}1`] + ((i + 0.5) / n) * (r[`${h}2`] - r[`${h}1`]);
        p[v] = r[`${v}1`] + ((j + 0.5) / n) * (r[`${v}2`] - r[`${v}1`]);
        const hoog = materiaalOp({ ...p, [as]: plaats + eps });
        const laag = materiaalOp({ ...p, [as]: plaats - eps });
        if (laag && !hoog) stemmen += 1;
        else if (hoog && !laag) stemmen -= 1;
      }
    }
    if (stemmen !== 0) return stemmen > 0 ? 1 : -1;
  }
  return 0;
}

/** Omhullende van alle blokken [mm]. */
export function omhullende(blokken: Blok3d[]): { min: [number, number, number]; max: [number, number, number] } | null {
  if (blokken.length === 0) return null;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const b of blokken) {
    const lo = [b.x, b.y, b.z];
    const hi = [b.x + b.dx, b.y + b.dy, b.z + b.dz];
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a]!, lo[a]!) as never;
      max[a] = Math.max(max[a]!, hi[a]!) as never;
    }
  }
  return { min, max };
}

/** Rasterlijnen per as zoals de kern ze zal leggen (zelfde regels als `raster.rs`). */
export function rasterLijnen(detail: Detail3d): Record<As, number[]> {
  const { minCel, maxCel, groei, minAantal } = detail.raster;
  const uit = {} as Record<As, number[]>;
  for (const as of ASSEN) {
    // Zelfde regel als Rooster::uit_blokken: blokgrenzen altijd, randcoördinaten alleen strikt binnen het detail.
    const blokGrenzen = detail.blokken.flatMap((b) => [b[as], b[as] + b[`d${as}`]]);
    const lo = Math.min(...blokGrenzen);
    const hi = Math.max(...blokGrenzen);
    const grenzen = [...new Set([
      ...blokGrenzen,
      ...detail.randen.flatMap((r) => [r[`${as}1`], r[`${as}2`]]).filter((v) => v > lo && v < hi),
    ])]
      .sort((a, b) => a - b)
      .filter((v, i, a) => i === 0 || v - a[i - 1]! > EPS);
    const lijnen: number[] = grenzen.length > 0 ? [grenzen[0]!] : [];
    for (let i = 0; i + 1 < grenzen.length; i++) {
      const [a, b] = [grenzen[i]!, grenzen[i + 1]!];
      lijnen.push(...verdeling(b - a, minCel, maxCel, groei, minAantal).map((f) => a + f * (b - a)));
    }
    uit[as] = lijnen;
  }
  return uit;
}

/** Fracties (0, 1] van de rasterlijnen in een interval: fijn aan beide kanten, grof in het midden. */
function verdeling(l: number, minCel: number, maxCel: number, groei: number, minAantal: number): number[] {
  // Spiegel van `verdeling` in crates/thermal3d-core/src/raster.rs.
  const maten: number[] = [];
  let cel = Math.min(minCel, maxCel, l / Math.max(1, minAantal));
  let som = 0;
  while (som + cel < l / 2 - EPS) {
    maten.push(cel);
    som += cel;
    cel = Math.min(cel * groei, maxCel);
  }
  // Resterend middenstuk tussen de twee gespiegelde reeksen, in cellen van hoogstens de huidige maat.
  const rest = l - 2 * som;
  const n = Math.max(1, Math.ceil(rest / cel - EPS));
  const alle = [...maten, ...Array.from({ length: n }, () => rest / n), ...[...maten].reverse()];
  const uit: number[] = [];
  let acc = 0;
  for (const m of alle) {
    acc += m;
    uit.push(acc / l);
  }
  if (uit.length === 0) uit.push(1);
  uit[uit.length - 1] = 1;
  return uit;
}

/** Schatting van het aantal roostercellen zonder te rekenen. */
export function schatCellen(detail: Detail3d): number {
  const l = rasterLijnen(detail);
  return Math.max(0, l.x.length - 1) * Math.max(0, l.y.length - 1) * Math.max(0, l.z.length - 1);
}

/** Vertaling naar de rekenkern. Gooit een leesbare fout bij ontbrekende lambda. */
export function naarInvoer3d(detail: Detail3d): T3dInvoer {
  const omgeving = (id: string) => detail.omgevingen.find((o) => o.id === id);
  const binnen = omgeving(detail.binnenId);
  const buiten = omgeving(detail.buitenId);
  if (!binnen || !buiten) throw new Error("Kies een binnen- en een buitenomgeving.");
  const cellen = schatCellen(detail);
  return {
    omgevingen: detail.omgevingen.map((o) => ({ naam: o.naam, t: o.t })),
    binnen: binnen.naam,
    buiten: buiten.naam,
    blokken: detail.blokken.map((b, i) => {
      const lambda = rekenLambda3d(b);
      if (lambda === null) {
        throw new Error(`Blok ${i + 1} (${blokNaam(b)}) heeft geen lambda in de materialendatabase; vul een eigen lambda in.`);
      }
      return { naam: `${i + 1} ${blokNaam(b)}`, x: b.x, y: b.y, z: b.z, dx: b.dx, dy: b.dy, dz: b.dz, lambda };
    }),
    randen: detail.randen.map((r, i): T3dRand => {
      const o = omgeving(r.omgevingId);
      if (!o) throw new Error(`Rand ${i + 1} verwijst naar een omgeving die niet bestaat.`);
      return { naam: r.naam ?? `${o.naam} ${i + 1}`, omgeving: o.naam, x1: r.x1, y1: r.y1, z1: r.z1, x2: r.x2, y2: r.y2, z2: r.z2, rs: r.rs };
    }),
    // Zolang een ψ onbepaald is gaan er geen delen mee: de kern zou anders een "χ" geven waar lijnkoudebruggen nog in zitten.
    delen_vlak: delenCompleet(detail) ? detail.delenVlak.map((d) => ({ naam: d.naam, u: d.u, oppervlak: d.oppervlak })) : [],
    delen_lijn: delenCompleet(detail) ? detail.delenLijn.map((d) => ({ naam: d.naam, psi: d.psi as number, lengte: d.lengte })) : [],
    raster: { min_cel: detail.raster.minCel, max_cel: detail.raster.maxCel, groei: detail.raster.groei, min_aantal: detail.raster.minAantal, verfijning: 1 },
    controle_verfijning: detail.controleVerfijning && cellen <= CELLEN_VERFIJNING_MAX,
  };
}

/** Termen van chi = L3D − ΣU·A − Σψ·l, elk met herkomst, voor de zichtbare aftrekking. */
export interface ChiTerm {
  label: string;
  bron: string;
  /** [W/K]; null als ψ nog niet bepaald is. */
  waarde: number | null;
  verouderd: boolean;
}

/** Alle ψ bekend? */
export const delenCompleet = (detail: Detail3d): boolean => detail.delenLijn.every((d) => d.psi !== null);
/** Is er een deel bepaald vóór een latere wijziging van blokken of randen? */
export const delenVerouderd = (detail: Detail3d): boolean => [...detail.delenVlak, ...detail.delenLijn].some((d) => d.verouderd === true);

/**
 * Termen van de aftrekking. `chi` is alleen gevuld als er delen zijn, alle ψ
 * bekend zijn en geen deel verouderd is; anders staat in `l3dMinUa` het
 * tussenresultaat L3D − Σ U·A (met de lijnkoudebruggen er nog in).
 * χ wordt hier uit L3D en de huidige delen gerekend, zodat een handmatig
 * aangepaste U of ψ direct doorwerkt zonder nieuwe 3D-berekening.
 */
export function chiTermen(detail: Detail3d, uit: T3dUitvoer): { l3d: number | null; vlak: ChiTerm[]; lijn: ChiTerm[]; chi: number | null; l3dMinUa: number | null; compleet: boolean; verouderd: boolean } {
  const vlak = detail.delenVlak.map((d) => ({ label: `${d.naam}: U ${d.u.toFixed(3)} × A ${d.oppervlak.toFixed(3)} m²`, bron: d.bron, waarde: d.u * d.oppervlak, verouderd: d.verouderd === true }));
  const lijn = detail.delenLijn.map((d) => ({
    label: d.psi === null ? `${d.naam}: ψ ? × l ${(d.lengte / 1000).toFixed(3)} m` : `${d.naam}: ψ ${d.psi.toFixed(3)} × l ${(d.lengte / 1000).toFixed(3)} m`,
    bron: d.bron,
    waarde: d.psi === null ? null : (d.psi * d.lengte) / 1000,
    verouderd: d.verouderd === true,
  }));
  const compleet = delenCompleet(detail);
  const verouderd = delenVerouderd(detail);
  const somUa = vlak.reduce((s, x) => s + x.waarde, 0);
  const somPsil = lijn.reduce((s, x) => s + (x.waarde ?? 0), 0);
  const heeftDelen = vlak.length + lijn.length > 0;
  const l3dMinUa = uit.l3d === null ? null : uit.l3d - somUa;
  const chi = uit.l3d !== null && heeftDelen && compleet && !verouderd ? uit.l3d - somUa - somPsil : null;
  return { l3d: uit.l3d, vlak, lijn, chi, l3dMinUa, compleet, verouderd };
}

/** Markeert alle delen als verouderd (na een wijziging van blokken of randen). */
export function markeerDelenVerouderd(detail: Detail3d): Detail3d {
  if (detail.delenVlak.length + detail.delenLijn.length === 0) return detail;
  return { ...detail, delenVlak: detail.delenVlak.map((d) => ({ ...d, verouderd: true })), delenLijn: detail.delenLijn.map((d) => ({ ...d, verouderd: true })) };
}

/** Gebruiker bevestigt dat de delen nog kloppen. */
export function bevestigDelen(detail: Detail3d): Detail3d {
  return { ...detail, delenVlak: detail.delenVlak.map(({ verouderd: _v, ...d }) => d), delenLijn: detail.delenLijn.map(({ verouderd: _v, ...d }) => d) };
}

// ---------------------------------------------------------------- doorsnede voor ψ (2D-kern)

/** 2D-assen van een doorsnede: `as` = normaal, (h, v) de horizontale en verticale 2D-as. */
export function snedeAssen(as: As): [As, As] {
  return as === "z" ? ["x", "y"] : as === "y" ? ["x", "z"] : ["y", "z"];
}

/**
 * Doorsnede door het detail als 2D-detail voor de 2D-kern: blokken die het vlak
 * snijden worden rechthoeken, randen die het vlak kruisen segmenten (binnen en
 * buiten; andere omgevingen en adiabatische vlakken vallen weg). De 1D-delen
 * zijn de binnenranden van de snede met de U loodrecht daarop (ongestoorde
 * opbouw), zoals in het scherm 2D-detail.
 */
export function snede2d(detail: Detail3d, snede: Snede): Detail {
  const [h, v] = snedeAssen(snede.as);
  const inSnede = detail.blokken.filter((b) => snede.plaats > b[snede.as] + EPS && snede.plaats < b[snede.as] + b[`d${snede.as}`] - EPS);
  const rechthoeken: DetailRechthoek[] = [];
  for (const b of inSnede) {
    const lambda = rekenLambda3d(b);
    if (lambda !== null && lambda <= 0) {
      // De 2D-kern kent geen uitsparingen; alleen toegestaan als de uitsparing niets wegneemt in deze snede.
      const raakt = rechthoeken.some((r) => r.x < b[h] + b[`d${h}`] - EPS && b[h] < r.x + r.b - EPS && r.y < b[v] + b[`d${v}`] - EPS && b[v] < r.y + r.h - EPS);
      if (raakt) throw new Error(`Uitsparing "${blokNaam(b)}" snijdt materiaal in deze doorsnede; de 2D-kern kan dat niet rekenen. Kies een ander snijvlak of bouw het detail zonder uitsparing op.`);
      continue;
    }
    rechthoeken.push({ id: b.id, materiaalId: b.materiaalId, naam: b.naam, x: b[h], y: b[v], b: b[`d${h}`], h: b[`d${v}`], lambdaEigen: lambda });
  }
  let d: Detail = { tBinnen: 20, tBuiten: 0, rsi: WAND.rSi, rse: WAND.rSe, rechthoeken, randen: [], delen: [] };
  const o = (id: string) => detail.omgevingen.find((x) => x.id === id);
  d.tBinnen = o(detail.binnenId)?.t ?? 20;
  d.tBuiten = o(detail.buitenId)?.t ?? 0;
  for (const r of detail.randen) {
    if (randNormaal(r) === snede.as) continue;
    const lo = Math.min(r[`${snede.as}1`], r[`${snede.as}2`]);
    const hi = Math.max(r[`${snede.as}1`], r[`${snede.as}2`]);
    if (snede.plaats <= lo + EPS || snede.plaats >= hi - EPS) continue;
    const soort = r.omgevingId === detail.binnenId ? "binnen" : r.omgevingId === detail.buitenId ? "buiten" : null;
    if (!soort) continue;
    d = markeerRand(d, { x1: r[`${h}1`], y1: r[`${v}1`], x2: r[`${h}2`], y2: r[`${v}2`] }, soort);
    const rand = d.randen[d.randen.length - 1];
    if (rand) rand.rs = r.rs;
  }
  // 1D-delen: per binnenrand de U door de ongestoorde opbouw, lengte van de rand.
  d.delen = d.randen
    .filter((r) => r.soort === "binnen")
    .flatMap((r, i) => {
      const horizontaal = Math.abs(r.y2 - r.y1) <= EPS;
      const lengte = horizontaal ? Math.abs(r.x2 - r.x1) : Math.abs(r.y2 - r.y1);
      // Snede loodrecht op de rand, op 1 mm van het verste uiteinde (ongestoord).
      const plaats = horizontaal ? Math.max(r.x1, r.x2) - 1 : Math.max(r.y1, r.y2) - 1;
      const u = uVanSnede(d, horizontaal ? "verticaal" : "horizontaal", plaats);
      if (u === null) throw new Error(`Binnenrand ${i + 1} van de snede krijgt geen U uit de opbouw (geen doorgaande snede naar buiten op ${plaats} mm); kies een ander snijvlak.`);
      return [{ id: nieuwId(), naam: `binnenrand ${i + 1}`, u, lengte }];
    });
  return d;
}

/** Invoer voor de 2D-kern van een doorsnede; `null` als er niets te snijden valt. */
export function snedeInvoer2d(detail: Detail3d, snede: Snede): T2dInvoer | null {
  const d = snede2d(detail, snede);
  if (d.rechthoeken.length === 0 || !d.randen.some((r) => r.soort === "binnen") || !d.randen.some((r) => r.soort === "buiten")) return null;
  return naarInvoer2d(d);
}

// ---------------------------------------------------------------- voorbeelden

type Lagen = { materiaalId: string; d: number }[];

function blok(materiaalId: string, p: [number, number, number], m: [number, number, number], naam?: string, lambdaEigen: number | null = null): Blok3d {
  return { id: nieuwId(), materiaalId, lambdaEigen, naam, x: p[0], y: p[1], z: p[2], dx: m[0], dy: m[1], dz: m[2] };
}

function rand(omgevingId: string, p1: [number, number, number], p2: [number, number, number], rs: number, naam?: string): Rand3d {
  return { id: nieuwId(), naam, omgevingId, x1: p1[0], y1: p1[1], z1: p1[2], x2: p2[0], y2: p2[1], z2: p2[2], rs };
}

const lambdaVan = (materiaalId: string): number => getMaterialById(materiaalId)?.lambda ?? 1;
const dikteVan = (lagen: Lagen) => lagen.reduce((s, l) => s + l.d, 0);
/** U van een vlakke opbouw [W/(m²·K)]. */
const uVan = (lagen: Lagen, rsi: number, rse: number) => 1 / (rsi + rse + lagen.reduce((s, l) => s + l.d / 1000 / lambdaVan(l.materiaalId), 0));

export const VOORBEELD_PARAMETERS: Record<VoorbeeldSoort, { sleutel: string; standaard: number; min: number }[]> = {
  hoekMetDak: [
    { sleutel: "been", standaard: 1000, min: 300 },
    { sleutel: "hoogte", standaard: 1000, min: 300 },
    { sleutel: "metselwerk", standaard: 100, min: 10 },
    { sleutel: "spouwisolatie", standaard: 150, min: 10 },
    { sleutel: "binnenblad", standaard: 100, min: 10 },
    { sleutel: "dakisolatie", standaard: 150, min: 10 },
    { sleutel: "dakplaat", standaard: 200, min: 10 },
  ],
  balkDoorGevel: [
    { sleutel: "breedteGevel", standaard: 1200, min: 300 },
    { sleutel: "hoogteGevel", standaard: 1200, min: 300 },
    { sleutel: "metselwerk", standaard: 100, min: 10 },
    { sleutel: "spouwisolatie", standaard: 150, min: 10 },
    { sleutel: "binnenblad", standaard: 100, min: 10 },
    { sleutel: "balkBreedte", standaard: 200, min: 10 },
    { sleutel: "balkHoogte", standaard: 300, min: 10 },
    { sleutel: "uitkraging", standaard: 600, min: 0 },
    { sleutel: "balkBinnen", standaard: 600, min: 10 },
  ],
  ankerDoorIsolatie: [
    { sleutel: "breedte", standaard: 600, min: 100 },
    { sleutel: "hoogte", standaard: 600, min: 100 },
    { sleutel: "binnenblad", standaard: 100, min: 10 },
    { sleutel: "spouwisolatie", standaard: 150, min: 10 },
    { sleutel: "metselwerk", standaard: 100, min: 10 },
    { sleutel: "ankerBreedte", standaard: 20, min: 1 },
    { sleutel: "ankerHoogte", standaard: 20, min: 1 },
    { sleutel: "inbindingBinnen", standaard: 50, min: 0 },
    { sleutel: "inbindingBuiten", standaard: 50, min: 0 },
  ],
};

function parameters(soort: VoorbeeldSoort, eigen?: Record<string, number>): Record<string, number> {
  const uit: Record<string, number> = {};
  for (const p of VOORBEELD_PARAMETERS[soort]) {
    const v = eigen?.[p.sleutel];
    uit[p.sleutel] = v !== undefined && Number.isFinite(v) && v >= p.min ? v : p.standaard;
  }
  return uit;
}

/**
 * Voorbeeld 1: buitenhoek van twee gevels met plat dak. De betonnen dakplaat
 * ligt op het binnenblad; buitenblad en spouwisolatie lopen door tot de
 * bovenkant van de dakisolatie (vereenvoudigd, zonder dakrand).
 * Binnenmaten `been` × `been` × `hoogte`.
 * Buiten: x = 0, y = 0 en bovenkant dak; snedevlakken x, y, onder adiabatisch.
 */
export function voorbeeldHoekMetDak(eigen?: Record<string, number>): Detail3d {
  const p = parameters("hoekMetDak", eigen);
  const wand: Lagen = [
    { materiaalId: "metselwerk-b4-gevelklinkers", d: p.metselwerk! },
    { materiaalId: "isolatie-mineraal-steenwol-hoge-dichtheid", d: p.spouwisolatie! },
    { materiaalId: "metselwerk-kalkzandsteen", d: p.binnenblad! },
  ];
  const dak: Lagen = [
    { materiaalId: "isolatie-kunststof-pir", d: p.dakisolatie! },
    { materiaalId: "beton-beton-gewapend", d: p.dakplaat! },
  ];
  const dw = dikteVan(wand);
  const dd = dikteVan(dak);
  const tot = p.been! + dw;
  const hoog = p.hoogte! + dd;
  const d = leegDetail3d();
  d.titel = "Voorbeeld: buitenhoek met plat dak";
  let o = 0;
  wand.forEach((l, i) => {
    // Het binnenblad (laatste laag) stopt onder de dakplaat; de andere lagen lopen door.
    const h = i === wand.length - 1 ? p.hoogte! : hoog;
    d.blokken.push(blok(l.materiaalId, [o, o, 0], [l.d, tot - o, h]), blok(l.materiaalId, [o, o, 0], [tot - o, l.d, h]));
    o += l.d;
  });
  const dIso = dw - wand[wand.length - 1]!.d;
  let z = hoog;
  for (const l of dak) {
    z -= l.d;
    d.blokken.push(blok(l.materiaalId, [dIso, dIso, z], [tot - dIso, tot - dIso, l.d]));
  }
  d.randen.push(
    rand(BUITEN_ID, [0, 0, 0], [0, tot, hoog], WAND.rSe, "buiten gevel A"),
    rand(BUITEN_ID, [0, 0, 0], [tot, 0, hoog], WAND.rSe, "buiten gevel B"),
    rand(BUITEN_ID, [0, 0, hoog], [tot, tot, hoog], WAND.rSe, "buiten dak"),
    rand(BINNEN_ID, [dw, dw, 0], [dw, tot, p.hoogte!], WAND.rSi, "binnen gevel A"),
    rand(BINNEN_ID, [dw, dw, 0], [tot, dw, p.hoogte!], WAND.rSi, "binnen gevel B"),
    rand(BINNEN_ID, [dw, dw, p.hoogte!], [tot, tot, p.hoogte!], RSI_OMHOOG, "binnen plafond"),
  );
  const uWand = uVan(wand, WAND.rSi, WAND.rSe);
  const uDak = uVan(dak, RSI_OMHOOG, WAND.rSe);
  const aWand = (p.been! * p.hoogte!) / 1e6;
  const aDak = (p.been! * p.been!) / 1e6;
  d.delenVlak = [
    { id: nieuwId(), naam: "gevel A", u: uWand, oppervlak: aWand, bron: `U uit de lagen (Rsi ${WAND.rSi}, Rse ${WAND.rSe}); A = binnenmaat ${p.been} × ${p.hoogte} mm` },
    { id: nieuwId(), naam: "gevel B", u: uWand, oppervlak: aWand, bron: "als gevel A" },
    { id: nieuwId(), naam: "dak", u: uDak, oppervlak: aDak, bron: `U uit de lagen (Rsi ${RSI_OMHOOG} omhoog, Rse ${WAND.rSe}); A = binnenmaat ${p.been} × ${p.been} mm` },
  ];
  const nog = "nog niet bepaald: kies 'ψ uit 2D-snede'";
  d.delenLijn = [
    { id: nieuwId(), naam: "hoek gevel A – gevel B", psi: null, lengte: p.hoogte!, bron: nog, snede: { as: "z", plaats: p.hoogte! / 2 } },
    { id: nieuwId(), naam: "gevel A – dak", psi: null, lengte: p.been!, bron: nog, snede: { as: "y", plaats: dw + p.been! / 2 } },
    { id: nieuwId(), naam: "gevel B – dak", psi: null, lengte: p.been!, bron: nog, snede: { as: "x", plaats: dw + p.been! / 2 } },
  ];
  d.voorbeeld = { soort: "hoekMetDak", parameters: p };
  return d;
}

/**
 * Voorbeeld 2: betonnen balk door een spouwmuur (uitkraging buiten, doorlopend
 * binnen). Gevelvlak y–z, buiten aan de kant x < 0. Snedevlakken van gevel en
 * binnenste balkeinde adiabatisch. Geen lijnvormige delen: de balk is een
 * puntvormige doorbreking, chi = L3D − U·A.
 */
export function voorbeeldBalkDoorGevel(eigen?: Record<string, number>): Detail3d {
  const p = parameters("balkDoorGevel", eigen);
  const wand: Lagen = [
    { materiaalId: "metselwerk-b4-gevelklinkers", d: p.metselwerk! },
    { materiaalId: "isolatie-kunststof-pir", d: p.spouwisolatie! },
    { materiaalId: "metselwerk-kalkzandsteen", d: p.binnenblad! },
  ];
  const dw = dikteVan(wand);
  const [B, H] = [p.breedteGevel!, p.hoogteGevel!];
  const [bb, hb] = [Math.min(p.balkBreedte!, B), Math.min(p.balkHoogte!, H)];
  const y0 = (B - bb) / 2;
  const z0 = (H - hb) / 2;
  const x0 = -p.uitkraging!;
  const x1 = dw + p.balkBinnen!;
  const d = leegDetail3d();
  d.titel = "Voorbeeld: betonbalk door gevel";
  let o = 0;
  for (const l of wand) {
    d.blokken.push(blok(l.materiaalId, [o, 0, 0], [l.d, B, H]));
    o += l.d;
  }
  d.blokken.push(blok("beton-beton-gewapend", [x0, y0, z0], [x1 - x0, bb, hb], "balk"));
  d.randen.push(
    rand(BUITEN_ID, [0, 0, 0], [0, B, H], WAND.rSe, "buiten gevel"),
    rand(BINNEN_ID, [dw, 0, 0], [dw, B, H], WAND.rSi, "binnen gevel"),
  );
  if (p.uitkraging! > 0) {
    d.randen.push(
      rand(BUITEN_ID, [x0, y0, z0 + hb], [0, y0 + bb, z0 + hb], WAND.rSe, "buiten balk boven"),
      rand(BUITEN_ID, [x0, y0, z0], [0, y0 + bb, z0], WAND.rSe, "buiten balk onder"),
      rand(BUITEN_ID, [x0, y0, z0], [0, y0, z0 + hb], WAND.rSe, "buiten balk zijkant 1"),
      rand(BUITEN_ID, [x0, y0 + bb, z0], [0, y0 + bb, z0 + hb], WAND.rSe, "buiten balk zijkant 2"),
      rand(BUITEN_ID, [x0, y0, z0], [x0, y0 + bb, z0 + hb], WAND.rSe, "buiten balk kop"),
    );
  }
  d.randen.push(
    // Warmte gaat van de kamer de balk in: door het bovenvlak omlaag (0,17), door het ondervlak omhoog (0,10).
    rand(BINNEN_ID, [dw, y0, z0 + hb], [x1, y0 + bb, z0 + hb], RSI_OMLAAG, "binnen balk boven"),
    rand(BINNEN_ID, [dw, y0, z0], [x1, y0 + bb, z0], RSI_OMHOOG, "binnen balk onder"),
    rand(BINNEN_ID, [dw, y0, z0], [x1, y0, z0 + hb], WAND.rSi, "binnen balk zijkant 1"),
    rand(BINNEN_ID, [dw, y0 + bb, z0], [x1, y0 + bb, z0 + hb], WAND.rSi, "binnen balk zijkant 2"),
  );
  const uWand = uVan(wand, WAND.rSi, WAND.rSe);
  d.delenVlak = [
    { id: nieuwId(), naam: "gevel", u: uWand, oppervlak: (B * H) / 1e6, bron: `U uit de lagen (Rsi ${WAND.rSi}, Rse ${WAND.rSe}); A = hele gevelmoot ${B} × ${H} mm, inclusief de plek van de balk` },
  ];
  d.voorbeeld = { soort: "balkDoorGevel", parameters: p };
  return d;
}

/**
 * Voorbeeld 3: stalen anker (of kolom) door de spouwisolatie, van het binnenblad
 * naar het buitenblad. Binnen aan de kant x = 0. chi = L3D − U·A.
 */
export function voorbeeldAnkerDoorIsolatie(eigen?: Record<string, number>): Detail3d {
  const p = parameters("ankerDoorIsolatie", eigen);
  const wand: Lagen = [
    { materiaalId: "metselwerk-kalkzandsteen", d: p.binnenblad! },
    { materiaalId: "isolatie-kunststof-eps", d: p.spouwisolatie! },
    { materiaalId: "metselwerk-b4-gevelklinkers", d: p.metselwerk! },
  ];
  const dw = dikteVan(wand);
  const [B, H] = [p.breedte!, p.hoogte!];
  const [ba, ha] = [Math.min(p.ankerBreedte!, B), Math.min(p.ankerHoogte!, H)];
  const x0 = Math.max(0, p.binnenblad! - p.inbindingBinnen!);
  const x1 = Math.min(dw, p.binnenblad! + p.spouwisolatie! + p.inbindingBuiten!);
  const d = leegDetail3d();
  d.titel = "Voorbeeld: stalen anker door de isolatie";
  let o = 0;
  for (const l of wand) {
    d.blokken.push(blok(l.materiaalId, [o, 0, 0], [l.d, B, H]));
    o += l.d;
  }
  d.blokken.push(blok("metaal-staal", [x0, (B - ba) / 2, (H - ha) / 2], [x1 - x0, ba, ha], "anker"));
  d.randen.push(rand(BINNEN_ID, [0, 0, 0], [0, B, H], WAND.rSi, "binnen"), rand(BUITEN_ID, [dw, 0, 0], [dw, B, H], WAND.rSe, "buiten"));
  const uWand = uVan(wand, WAND.rSi, WAND.rSe);
  d.delenVlak = [{ id: nieuwId(), naam: "wand", u: uWand, oppervlak: (B * H) / 1e6, bron: `U uit de lagen (Rsi ${WAND.rSi}, Rse ${WAND.rSe}); A = wandmoot ${B} × ${H} mm` }];
  d.voorbeeld = { soort: "ankerDoorIsolatie", parameters: p };
  return d;
}

export function maakVoorbeeld(soort: VoorbeeldSoort, parameters?: Record<string, number>): Detail3d {
  switch (soort) {
    case "hoekMetDak":
      return voorbeeldHoekMetDak(parameters);
    case "balkDoorGevel":
      return voorbeeldBalkDoorGevel(parameters);
    case "ankerDoorIsolatie":
      return voorbeeldAnkerDoorIsolatie(parameters);
  }
}

/** Voorbeeld opnieuw opbouwen met andere maten; ψ-waarden uit de 2D-kern blijven niet geldig en gaan op 0. */
export function metParameters(detail: Detail3d, parameters: Record<string, number>): Detail3d {
  if (!detail.voorbeeld) return detail;
  const nieuw = maakVoorbeeld(detail.voorbeeld.soort, parameters);
  return { ...nieuw, titel: detail.titel || nieuw.titel, omgevingen: detail.omgevingen, binnenId: detail.binnenId, buitenId: detail.buitenId, raster: detail.raster, controleVerfijning: detail.controleVerfijning, gebruiksfunctie: detail.gebruiksfunctie };
}

/** Handmatige wijziging: het detail is geen voorbeeld meer. */
export function losVanVoorbeeld(detail: Detail3d): Detail3d {
  return detail.voorbeeld ? { ...detail, voorbeeld: null } : detail;
}

// ---------------------------------------------------------------- bestand

export function naarBestand(detail: Detail3d): string {
  return `${JSON.stringify({ schema: BESTAND_SCHEMA, detail }, null, 2)}\n`;
}

const isGetal = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isTekst = (v: unknown): v is string => typeof v === "string";

/** Leest een opgeslagen detail; null als het geen geldig bestand is. Oude versies: velden aanvullen. */
export function herstelDetail3d(ruw: unknown): Detail3d | null {
  if (!ruw || typeof ruw !== "object") return null;
  const d = ruw as Record<string, unknown>;
  const basis = leegDetail3d();
  const omgevingen = Array.isArray(d.omgevingen)
    ? d.omgevingen.filter((o): o is Omgeving3d => !!o && typeof o === "object" && isTekst((o as Omgeving3d).id) && isTekst((o as Omgeving3d).naam) && isGetal((o as Omgeving3d).t))
    : [];
  if (omgevingen.length < 2) return null;
  const blokken = Array.isArray(d.blokken)
    ? d.blokken.filter((b): b is Blok3d => {
        const x = b as Blok3d;
        return !!x && isTekst(x.id) && isTekst(x.materiaalId) && [x.x, x.y, x.z, x.dx, x.dy, x.dz].every(isGetal) && (x.lambdaEigen === null || isGetal(x.lambdaEigen));
      })
    : [];
  const randen = Array.isArray(d.randen)
    ? d.randen.filter((r): r is Rand3d => {
        const x = r as Rand3d;
        return !!x && isTekst(x.id) && isTekst(x.omgevingId) && [x.x1, x.y1, x.z1, x.x2, x.y2, x.z2, x.rs].every(isGetal);
      })
    : [];
  const delenVlak = Array.isArray(d.delenVlak)
    ? d.delenVlak.filter((v): v is DeelVlak3d => {
        const x = v as DeelVlak3d;
        return !!x && isTekst(x.id) && isTekst(x.naam) && isGetal(x.u) && isGetal(x.oppervlak);
      }).map((v) => ({ ...v, bron: isTekst(v.bron) ? v.bron : "", ...(v.verouderd === true ? { verouderd: true } : {}) }))
    : [];
  const delenLijn = Array.isArray(d.delenLijn)
    ? d.delenLijn.filter((v): v is DeelLijn3d => {
        const x = v as DeelLijn3d;
        return !!x && isTekst(x.id) && isTekst(x.naam) && (x.psi === null || isGetal(x.psi)) && isGetal(x.lengte);
      }).map((v) => ({ ...v, bron: isTekst(v.bron) ? v.bron : "", snede: v.snede && ASSEN.includes(v.snede.as) && isGetal(v.snede.plaats) ? v.snede : null, ...(v.verouderd === true ? { verouderd: true } : {}) }))
    : [];
  const r = (d.raster ?? {}) as Partial<Raster3d>;
  const raster: Raster3d = {
    // Zelfde grenzen als de kern (berekening.rs): anders kan de schatting in de browser al vastlopen.
    minCel: isGetal(r.minCel) && r.minCel >= 0.001 ? r.minCel : basis.raster.minCel,
    maxCel: isGetal(r.maxCel) && r.maxCel > 0 ? r.maxCel : basis.raster.maxCel,
    groei: isGetal(r.groei) && r.groei >= 1 && r.groei <= 2 ? r.groei : basis.raster.groei,
    minAantal: isGetal(r.minAantal) && r.minAantal >= 1 && r.minAantal <= 100 ? Math.round(r.minAantal) : basis.raster.minAantal,
  };
  const vb = d.voorbeeld as Voorbeeld | null | undefined;
  const voorbeeld = vb && typeof vb === "object" && (["hoekMetDak", "balkDoorGevel", "ankerDoorIsolatie"] as string[]).includes(vb.soort) && vb.parameters && typeof vb.parameters === "object" ? { soort: vb.soort, parameters: parameters(vb.soort, vb.parameters) } : null;
  const binnenId = isTekst(d.binnenId) && omgevingen.some((o) => o.id === d.binnenId) ? d.binnenId : omgevingen[0]!.id;
  const buitenId = isTekst(d.buitenId) && omgevingen.some((o) => o.id === d.buitenId) && d.buitenId !== binnenId ? d.buitenId : omgevingen.find((o) => o.id !== binnenId)!.id;
  return {
    titel: isTekst(d.titel) ? d.titel : "",
    omgevingen,
    binnenId,
    buitenId,
    blokken,
    randen: randen.filter((x) => omgevingen.some((o) => o.id === x.omgevingId)),
    delenVlak,
    delenLijn,
    raster,
    controleVerfijning: typeof d.controleVerfijning === "boolean" ? d.controleVerfijning : true,
    gebruiksfunctie: GEBRUIKSFUNCTIES.includes(d.gebruiksfunctie as Gebruiksfunctie) ? (d.gebruiksfunctie as Gebruiksfunctie) : "woon",
    voorbeeld,
  };
}

export function uitBestand(tekst: string): Detail3d {
  let ruw: unknown;
  try {
    ruw = JSON.parse(tekst);
  } catch {
    throw new Error("Het bestand is geen geldige JSON.");
  }
  const o = ruw as { schema?: unknown; detail?: unknown };
  if (o?.schema !== BESTAND_SCHEMA) throw new Error(`Onbekend bestandsformaat (verwacht ${BESTAND_SCHEMA}).`);
  const detail = herstelDetail3d(o.detail);
  if (!detail) throw new Error("Het bestand bevat geen geldig 3D-detail.");
  return detail;
}
