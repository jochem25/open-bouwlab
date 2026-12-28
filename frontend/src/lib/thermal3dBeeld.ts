/**
 * Beeldfuncties van het 3D-detail: temperatuur op een punt van het veld,
 * bemonstering van een snijvlak en isothermen daarop (marching squares, eenvoudig).
 * Pure functies, los van three.js.
 */
import { type T3dVeld, VLAK_STRIDE } from "../types/thermal3d";
import type { As } from "./thermal3dModel";

export { isothermNiveaus } from "./thermal2dBeeld";

/** Index van het interval [lijnen[i], lijnen[i+1]) met v erin; -1 buiten het rooster. */
export function celIndex(lijnen: number[], v: number): number {
  const n = lijnen.length;
  if (n < 2 || v < lijnen[0]! || v > lijnen[n - 1]!) return -1;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (lijnen[mid]! <= v) lo = mid;
    else hi = mid;
  }
  return Math.min(lo, n - 2);
}

/** Celtemperatuur op een punt; NaN buiten het materiaal. */
export function temperatuurOp3d(veld: T3dVeld, x: number, y: number, z: number): number {
  const i = celIndex(veld.x, x);
  const j = celIndex(veld.y, y);
  const k = celIndex(veld.z, z);
  if (i < 0 || j < 0 || k < 0) return NaN;
  const nx = veld.x.length - 1;
  const ny = veld.y.length - 1;
  return veld.t[(k * ny + j) * nx + i]!;
}

/** 2D-assen (horizontaal, verticaal) van een snijvlak loodrecht op `as`. */
export function snedeAssen3d(as: As): [As, As] {
  return as === "z" ? ["x", "y"] : as === "y" ? ["x", "z"] : ["y", "z"];
}

export interface Bemonstering {
  /** Rastermaat in beide richtingen. */
  n: number;
  /** Bereik van de twee vlakassen [mm]. */
  h0: number;
  h1: number;
  v0: number;
  v1: number;
  /** Temperaturen, rij voor rij (v buiten, h binnen); NaN = leeg. */
  t: Float32Array;
}

/** Bemonstert het veld op een regelmatig n×n-raster in het vlak `as` = `plaats`. */
export function bemonsterSnede(veld: T3dVeld, as: As, plaats: number, n = 192): Bemonstering {
  const [h, v] = snedeAssen3d(as);
  const bereik = (a: As) => [veld[a][0]!, veld[a][veld[a].length - 1]!] as const;
  const [h0, h1] = bereik(h);
  const [v0, v1] = bereik(v);
  const t = new Float32Array(n * n);
  const p: Record<As, number> = { x: 0, y: 0, z: 0 };
  p[as] = plaats;
  for (let r = 0; r < n; r++) {
    p[v] = v0 + ((r + 0.5) / n) * (v1 - v0);
    for (let c = 0; c < n; c++) {
      p[h] = h0 + ((c + 0.5) / n) * (h1 - h0);
      t[r * n + c] = temperatuurOp3d(veld, p.x, p.y, p.z);
    }
  }
  return { n, h0, h1, v0, v1, t };
}

/** Lijnstukken van een isotherm in rastercoördinaten (kolom, rij) van de bemonstering. */
export function isothermOpSnede(b: Bemonstering, niveau: number): [number, number, number, number][] {
  const { n, t } = b;
  const uit: [number, number, number, number][] = [];
  const kruising = (a: number, bb: number) => (a - niveau) / (a - bb);
  for (let r = 0; r + 1 < n; r++) {
    for (let c = 0; c + 1 < n; c++) {
      const v00 = t[r * n + c]!;
      const v10 = t[r * n + c + 1]!;
      const v01 = t[(r + 1) * n + c]!;
      const v11 = t[(r + 1) * n + c + 1]!;
      if ([v00, v10, v01, v11].some((x) => Number.isNaN(x))) continue;
      const punten: [number, number][] = [];
      if ((v00 - niveau) * (v10 - niveau) < 0) punten.push([c + kruising(v00, v10), r]);
      if ((v01 - niveau) * (v11 - niveau) < 0) punten.push([c + kruising(v01, v11), r + 1]);
      if ((v00 - niveau) * (v01 - niveau) < 0) punten.push([c, r + kruising(v00, v01)]);
      if ((v10 - niveau) * (v11 - niveau) < 0) punten.push([c + 1, r + kruising(v10, v11)]);
      if (punten.length === 2) uit.push([punten[0]![0], punten[0]![1], punten[1]![0], punten[1]![1]]);
      else if (punten.length === 4) {
        uit.push([punten[0]![0], punten[0]![1], punten[2]![0], punten[2]![1]], [punten[1]![0], punten[1]![1], punten[3]![0], punten[3]![1]]);
      }
    }
  }
  return uit;
}

/** Laagste en hoogste temperatuur in het veld (zonder NaN). */
export function bereik(veld: T3dVeld): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const v of veld.t) {
    if (Number.isNaN(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return Number.isFinite(min) ? [min, max] : [0, 1];
}

/**
 * Laagste en hoogste oppervlaktetemperatuur van de omtrekvlakjes; met `randen`
 * alleen de vlakjes op die randen (indexen in de invoer). null zonder vlakjes.
 */
export function bereikVlakken(veld: T3dVeld, randen: ReadonlySet<number> | null): [number, number] | null {
  let min = Infinity;
  let max = -Infinity;
  for (let o = 0; o < veld.vlakken.length; o += VLAK_STRIDE) {
    const rand = veld.vlakken[o]!;
    if (rand < 0 || (randen && !randen.has(rand))) continue;
    const t = veld.vlakken[o + 7]!;
    if (Number.isNaN(t)) continue;
    if (t < min) min = t;
    if (t > max) max = t;
  }
  return Number.isFinite(min) ? [min, max] : null;
}

/** Kleurschaalmodus: hele detail, alleen het binnenoppervlak, of eigen grenzen. */
export type SchaalModus = "detail" | "binnen" | "eigen";
export const SCHAAL_MODI: SchaalModus[] = ["detail", "binnen", "eigen"];

export interface SchaalGrenzen {
  min: number;
  max: number;
  /** De gevraagde modus. */
  modus: SchaalModus;
  /** Waar de grenzen vandaan komen; wijkt af van `modus` als die niet kon (geen binnenrand, ongeldige eigen grenzen). */
  bron: SchaalModus;
}

/**
 * Grenzen van de kleurschaal. `detail`: laagste en hoogste temperatuur van
 * cellen en omtrekvlakjes samen. `binnen`: alleen de vlakjes op de randen in
 * `binnenRanden`; zonder zulke vlakjes terugval op `detail`. `eigen`: de
 * opgegeven grenzen als die eindig zijn en min < max; anders terugval.
 */
/**
 * Kleinste spreiding [K] die als kleurschaal geldt; daaronder is het verschil
 * rekenruis (een vlakke wand zonder koudebrug) en zou de volle schaal over
 * 0,00001 K lopen met vijf gelijke getallen in de legenda.
 */
export const SPREIDING_MIN = 0.05;

export function schaalGrenzen(veld: T3dVeld, binnenRanden: ReadonlySet<number>, modus: SchaalModus, eigen: { min: number; max: number }): SchaalGrenzen {
  if (modus === "eigen" && Number.isFinite(eigen.min) && Number.isFinite(eigen.max) && eigen.min < eigen.max) {
    return { min: eigen.min, max: eigen.max, modus, bron: "eigen" };
  }
  if (modus === "binnen") {
    const b = bereikVlakken(veld, binnenRanden);
    if (b && b[1] - b[0] >= SPREIDING_MIN) return { min: b[0], max: b[1], modus, bron: "binnen" };
  }
  const [cMin, cMax] = bereik(veld);
  const v = bereikVlakken(veld, null) ?? [cMin, cMax];
  let min = Math.min(cMin, v[0]);
  let max = Math.max(cMax, v[1]);
  if (!(max - min >= SPREIDING_MIN)) {
    // Alles (vrijwel) even warm: een vast bandje rond het gemiddelde, zodat de legenda leesbaar blijft.
    const mid = (min + max) / 2;
    min = mid - SPREIDING_MIN;
    max = mid + SPREIDING_MIN;
  }
  return { min, max, modus, bron: "detail" };
}

/**
 * Ligt het punt aan de weggesneden kant van het snijvlak `as` = `plaats`?
 * `teken` is de richting van de clipnormaal (+1: alles onder `plaats` wordt
 * verborgen, −1: alles erboven), zoals het beeld hem gebruikt.
 */
export function achterSnede(p: { x: number; y: number; z: number }, as: As, plaats: number, teken: 1 | -1): boolean {
  return teken * (p[as] - plaats) < -1e-6;
}

/** Het 3D-beeld zoals het rapport het krijgt: afbeelding plus bijschrift met schaalmodus en grenzen. */
export interface BeeldVoorRapport {
  /** PNG als data-URL: het beeld met het temperatuurlabel en de legenda eronder. */
  dataUrl: string;
  /** Modus en grenzen van de kleurschaal, kleurenschaal, koudste punt. */
  bijschrift: string;
}

/** Gelijkmatige streepjes voor de legenda, van min tot en met max. */
export function legendaStreepjes(min: number, max: number, n = 5): number[] {
  if (!(n > 1) || !(max > min)) return [min];
  return Array.from({ length: n }, (_, i) => min + ((max - min) * i) / (n - 1));
}
