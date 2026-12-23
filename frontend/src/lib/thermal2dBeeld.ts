/** Kleurschaal en isothermen voor het temperatuurveld van het 2D-detail. */
import type { T2dVeld } from "../types/thermal2d";

/** Tweezijdige schaal: koud - neutraal - warm. */
const KOUD = [33, 102, 172] as const;
const NEUTRAAL = [240, 239, 236] as const;
const WARM = [178, 48, 43] as const;

/** Kleur voor een fractie tussen koudste (0) en warmste (1) temperatuur. */
export function kleur(f: number): [number, number, number] {
  const g = Math.min(1, Math.max(0, f));
  const [a, b, k] = g < 0.5 ? [KOUD, NEUTRAAL, g * 2] : [NEUTRAAL, WARM, g * 2 - 1];
  const meng = (i: 0 | 1 | 2) => Math.round(a[i] + (b[i] - a[i]) * k);
  return [meng(0), meng(1), meng(2)];
}

export const kleurCss = (f: number): string => `rgb(${kleur(f).join(",")})`;

/** Index van het interval waarin v ligt, of -1. */
function interval(lijnen: number[], v: number): number {
  if (!(v >= lijnen[0]! && v <= lijnen[lijnen.length - 1]!)) return -1;
  let [laag, hoog] = [0, lijnen.length - 2];
  while (laag < hoog) {
    const m = (laag + hoog + 1) >> 1;
    if (lijnen[m]! <= v) laag = m;
    else hoog = m - 1;
  }
  return laag;
}

/** Temperatuur op een punt, bilineair uit de knopen; `null` buiten het materiaal. */
export function temperatuurOp(veld: T2dVeld, x: number, y: number): number | null {
  const i = interval(veld.x, x);
  const j = interval(veld.y, y);
  const nx = veld.x.length - 1;
  if (i < 0 || j < 0 || veld.t_cel[j * nx + i] == null) return null;
  const t = (di: number, dj: number) => veld.t_knoop[(j + dj) * (nx + 1) + i + di]!;
  const fx = (x - veld.x[i]!) / (veld.x[i + 1]! - veld.x[i]!);
  const fy = (y - veld.y[j]!) / (veld.y[j + 1]! - veld.y[j]!);
  return (
    (t(0, 0) * (1 - fx) + t(1, 0) * fx) * (1 - fy) + (t(0, 1) * (1 - fx) + t(1, 1) * fx) * fy
  );
}

/** Ronde stap (1, 2, 5, 10 ...) voor hoogstens ongeveer tien isothermen. */
export function isothermNiveaus(min: number, max: number): number[] {
  const ruw = (max - min) / 10;
  if (!(ruw > 0)) return [];
  const macht = 10 ** Math.floor(Math.log10(ruw));
  const stap = [1, 2, 5, 10].map((m) => m * macht).find((s) => s >= ruw * 0.999)!;
  const uit: number[] = [];
  for (let k = Math.floor(min / stap) + 1; k * stap < max - 1e-9; k++) {
    uit.push(Number((k * stap).toPrecision(6)));
  }
  return uit;
}

export type Lijnstuk = [x1: number, y1: number, x2: number, y2: number];

/** Isotherm als losse lijnstukken: per cel twee driehoeken, zonder zadelpunt-gevallen. */
export function isotherm(veld: T2dVeld, niveau: number): Lijnstuk[] {
  const nx = veld.x.length - 1;
  const uit: Lijnstuk[] = [];
  veld.t_cel.forEach((cel, c) => {
    if (cel === null) return;
    const i = c % nx;
    const j = Math.floor(c / nx);
    const knoop = (di: number, dj: number) => ({
      x: veld.x[i + di]!,
      y: veld.y[j + dj]!,
      t: veld.t_knoop[(j + dj) * (nx + 1) + i + di]!,
    });
    const [a, b, d, e] = [knoop(0, 0), knoop(1, 0), knoop(1, 1), knoop(0, 1)];
    for (const driehoek of [
      [a, b, d],
      [a, d, e],
    ]) {
      const p: number[] = [];
      for (let k = 0; k < 3; k++) {
        const [u, v] = [driehoek[k]!, driehoek[(k + 1) % 3]!];
        if (u.t < niveau === v.t < niveau) continue;
        const f = (niveau - u.t) / (v.t - u.t);
        p.push(u.x + f * (v.x - u.x), u.y + f * (v.y - u.y));
      }
      if (p.length === 4) uit.push(p as Lijnstuk);
    }
  });
  return uit;
}
