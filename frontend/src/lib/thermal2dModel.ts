/**
 * Model van het scherm "2D-detail": rechthoeken met een materiaal uit de
 * materialendatabase, randen en 1D-delen, en de vertaling naar de rekenkern.
 * Pure functies; maten in mm, y loopt omhoog.
 */
import dagkantInvoer from "../../../tests/verification/thermal2d_dagkant-h001/input.json";
import type { RandSoort, T2dInvoer } from "../types/thermal2d";
import { getMaterialById } from "./materialsDatabase";
import { surfaceResistances } from "./rcCalculation";

export interface DetailRechthoek {
  id: string;
  materiaalId: string;
  x: number;
  y: number;
  b: number;
  h: number;
  /** Eigen lambda [W/(m·K)]; gaat voor de materialendatabase. */
  lambdaEigen: number | null;
  /** Eigen omschrijving (bijv. "kozijn (Uf 1,6)"); anders de materiaalnaam. */
  naam?: string;
}

export interface DetailRand {
  id: string;
  soort: Exclude<RandSoort, "adiabatisch">;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  rs: number;
}

export interface DetailDeel {
  id: string;
  naam: string;
  u: number;
  lengte: number;
}

export interface Detail {
  tBinnen: number;
  tBuiten: number;
  /** Rsi/Rse waarmee nieuwe randen worden gezet; per rand aan te passen. */
  rsi: number;
  rse: number;
  rechthoeken: DetailRechthoek[];
  randen: DetailRand[];
  delen: DetailDeel[];
}

/** Recht stuk omtrek van het materiaal. */
export interface OmtrekSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const EPS = 1e-6;

/**
 * Rsi/Rse voor horizontale warmtestroom: dezelfde waarden als de Rc-calculator.
 * NTA 8800:2025+C1:2026 tabel C.2 geeft 0,13 en 0,04 (gelezen 23-12-2026).
 */
const STANDAARD_RS = surfaceResistances("wall");

/**
 * Nieuw id. `crypto.randomUUID` bestaat alleen op een beveiligde oorsprong
 * (https, localhost); via http op een LAN-adres valt dit terug op
 * `getRandomValues`, zodat het scherm daar niet al bij het laden crasht.
 */
export const nieuwId = (): string => {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

/**
 * Lambda waarmee de kern rekent. Een materiaal met een vaste Rd (spouw) krijgt
 * d/Rd over de kleinste maat van de rechthoek; `null` = eigen lambda nodig.
 */
export function rekenLambda(r: DetailRechthoek): number | null {
  if (r.lambdaEigen !== null) return r.lambdaEigen;
  const m = getMaterialById(r.materiaalId);
  if (!m) return null;
  if (m.rdFixed !== null) {
    return m.rdFixed > 0 ? Math.min(r.b, r.h) / 1000 / m.rdFixed : null;
  }
  return m.lambda;
}

const uniek = (v: number[]): number[] =>
  [...v].sort((a, b) => a - b).filter((x, i, a) => i === 0 || x - a[i - 1]! > EPS);

const bevat = (r: DetailRechthoek, x: number, y: number): boolean =>
  x > r.x && x < r.x + r.b && y > r.y && y < r.y + r.h;

/** Bovenste rechthoek op een punt (latere rechthoeken liggen bovenop). */
export function rechthoekOp(
  rechthoeken: DetailRechthoek[],
  x: number,
  y: number,
): DetailRechthoek | undefined {
  for (let i = rechthoeken.length - 1; i >= 0; i--) {
    if (bevat(rechthoeken[i]!, x, y)) return rechthoeken[i];
  }
  return undefined;
}

/** Omtrek van alle materiaal samen, per recht stuk zo lang mogelijk. */
export function omtrek(rechthoeken: DetailRechthoek[]): OmtrekSegment[] {
  const xs = uniek(rechthoeken.flatMap((r) => [r.x, r.x + r.b]));
  const ys = uniek(rechthoeken.flatMap((r) => [r.y, r.y + r.h]));
  const vol = (i: number, j: number): boolean => {
    const [x0, x1, y0, y1] = [xs[i], xs[i + 1], ys[j], ys[j + 1]];
    if (x0 === undefined || x1 === undefined || y0 === undefined || y1 === undefined) return false;
    return rechthoekOp(rechthoeken, (x0 + x1) / 2, (y0 + y1) / 2) !== undefined;
  };
  const uit: OmtrekSegment[] = [];
  /** Loopt langs een rasterlijn en voegt aansluitende stukken aan dezelfde kant samen. */
  const langs = (
    aantal: number,
    kant: (k: number) => number,
    maak: (van: number, tot: number) => OmtrekSegment,
  ) => {
    let start = 0;
    for (let k = 0; k < aantal; k++) {
      if (kant(k) !== 0 && (k === aantal - 1 || kant(k + 1) !== kant(k))) uit.push(maak(start, k + 1));
      if (k + 1 < aantal && kant(k + 1) !== kant(k)) start = k + 1;
    }
  };
  xs.forEach((x, i) =>
    langs(
      ys.length - 1,
      (j) => Number(vol(i, j)) - Number(vol(i - 1, j)),
      (a, b) => ({ x1: x, y1: ys[a]!, x2: x, y2: ys[b]! }),
    ),
  );
  ys.forEach((y, j) =>
    langs(
      xs.length - 1,
      (i) => Number(vol(i, j)) - Number(vol(i, j - 1)),
      (a, b) => ({ x1: xs[a]!, y1: y, x2: xs[b]!, y2: y }),
    ),
  );
  return uit;
}

/** Overlappen twee segmenten over een lengte groter dan 0? */
export function overlapt(a: OmtrekSegment, b: OmtrekSegment): boolean {
  const deel = (a1: number, a2: number, b1: number, b2: number) =>
    Math.min(Math.max(a1, a2), Math.max(b1, b2)) - Math.max(Math.min(a1, a2), Math.min(b1, b2));
  const dx = deel(a.x1, a.x2, b.x1, b.x2);
  const dy = deel(a.y1, a.y2, b.y1, b.y2);
  return (Math.abs(dx) <= EPS && dy > EPS) || (Math.abs(dy) <= EPS && dx > EPS);
}

/** Zet een omtrekstuk op binnen, buiten of adiabatisch (= geen rand). */
export function markeerRand(detail: Detail, s: OmtrekSegment, soort: RandSoort): Detail {
  const randen = detail.randen.filter((r) => !overlapt(r, s));
  if (soort !== "adiabatisch") {
    randen.push({ id: nieuwId(), soort, ...s, rs: soort === "binnen" ? detail.rsi : detail.rse });
  }
  return { ...detail, randen };
}

/** Lengte [mm] waarover twee evenwijdige segmenten op dezelfde lijn elkaar overlappen. */
function overlapLengte(a: OmtrekSegment, b: OmtrekSegment): number {
  const deel = (a1: number, a2: number, b1: number, b2: number) =>
    Math.min(Math.max(a1, a2), Math.max(b1, b2)) - Math.max(Math.min(a1, a2), Math.min(b1, b2));
  const dx = deel(a.x1, a.x2, b.x1, b.x2);
  const dy = deel(a.y1, a.y2, b.y1, b.y2);
  if (Math.abs(dx) <= EPS && dy > EPS) return dy;
  if (Math.abs(dy) <= EPS && dx > EPS) return dx;
  return 0;
}

export interface DeelsGedekt {
  segment: OmtrekSegment;
  lengte: number;
  /** Lengte [mm] van het stuk dat wel een rand heeft. */
  gedekt: number;
}

/**
 * Rechte omtrekstukken die maar voor een deel een rand hebben. Het onbedekte
 * deel rekent de kern adiabatisch, zonder waarschuwing; dat gebeurt bijvoorbeeld
 * als een rechthoek groeit nadat de rand erop gezet is.
 */
export function deelsGedekt(detail: Detail): DeelsGedekt[] {
  return omtrek(detail.rechthoeken).flatMap((segment) => {
    const lengte = Math.abs(segment.x2 - segment.x1) + Math.abs(segment.y2 - segment.y1);
    const gedekt = detail.randen.reduce((som, r) => som + overlapLengte(r, segment), 0);
    return gedekt > EPS && gedekt < lengte - EPS ? [{ segment, lengte, gedekt }] : [];
  });
}

/** Verwijder randen die na een geometriewijziging niet meer op de omtrek liggen. */
export function ruimRandenOp(detail: Detail): Detail {
  const lijn = omtrek(detail.rechthoeken);
  const randen = detail.randen.filter((r) => lijn.some((s) => overlapt(r, s)));
  return randen.length === detail.randen.length ? detail : { ...detail, randen };
}

/**
 * U-waarde [W/(m²·K)] van een rechte snede door het detail: horizontaal op
 * hoogte y, of verticaal op x. `null` als de snede niet van een binnen- naar een
 * buitenrand door aaneengesloten materiaal loopt.
 */
export function uVanSnede(
  detail: Detail,
  richting: "horizontaal" | "verticaal",
  plaats: number,
): number | null {
  const hor = richting === "horizontaal";
  const grenzen = uniek(
    detail.rechthoeken.flatMap((r) => (hor ? [r.x, r.x + r.b] : [r.y, r.y + r.h])),
  );
  let r = 0;
  let eerste: number | null = null;
  let laatste: number | null = null;
  for (let i = 0; i + 1 < grenzen.length; i++) {
    const [a, b] = [grenzen[i]!, grenzen[i + 1]!];
    const m = (a + b) / 2;
    const vlak = rechthoekOp(detail.rechthoeken, hor ? m : plaats, hor ? plaats : m);
    if (!vlak) continue;
    if (laatste !== null && a - laatste > EPS) return null;
    const lambda = rekenLambda(vlak);
    if (lambda === null || lambda <= 0) return null;
    r += (b - a) / 1000 / lambda;
    eerste ??= a;
    laatste = b;
  }
  const randOp = (v: number | null) =>
    detail.randen.find((k) => {
      const [p, q, s, t] = hor ? [k.x1, k.x2, k.y1, k.y2] : [k.y1, k.y2, k.x1, k.x2];
      return (
        v !== null &&
        Math.abs(p - v) <= EPS &&
        Math.abs(q - v) <= EPS &&
        plaats > Math.min(s, t) &&
        plaats < Math.max(s, t)
      );
    });
  const [ra, rb] = [randOp(eerste), randOp(laatste)];
  if (!ra || !rb || ra.soort === rb.soort) return null;
  return 1 / (r + ra.rs + rb.rs);
}

/** Vertaling naar de rekenkern. Gooit een leesbare fout bij ontbrekende lambda. */
export function naarInvoer(detail: Detail): T2dInvoer {
  const naam = (r: DetailRechthoek) =>
    r.naam ?? getMaterialById(r.materiaalId)?.name ?? "onbekend materiaal";
  return {
    t_binnen: detail.tBinnen,
    t_buiten: detail.tBuiten,
    rechthoeken: detail.rechthoeken.map((r, i) => {
      const lambda = rekenLambda(r);
      if (lambda === null) {
        throw new Error(
          `Rechthoek ${i + 1} (${naam(r)}) heeft geen lambda in de materialendatabase; vul een eigen lambda in.`,
        );
      }
      return { naam: `${i + 1} ${naam(r)}`, x: r.x, y: r.y, b: r.b, h: r.h, lambda };
    }),
    randen: detail.randen.map((r, i) => ({
      naam: `${r.soort} ${i + 1}`,
      soort: r.soort,
      x1: r.x1,
      y1: r.y1,
      x2: r.x2,
      y2: r.y2,
      rs: r.rs,
    })),
    delen_1d: detail.delen.map((d) => ({ naam: d.naam, u: d.u, lengte: d.lengte })),
    controle_verdubbeling: true,
  };
}

export function leegDetail(): Detail {
  return {
    tBinnen: 20,
    tBuiten: 0,
    rsi: STANDAARD_RS.rSi,
    rse: STANDAARD_RS.rSe,
    rechthoeken: [],
    randen: [],
    delen: [],
  };
}

/** Voorbeeld: uitwendige hoek van twee gelijke gevels, psi op binnenmaten. */
export function voorbeeldHoek(): Detail {
  const been = 1000;
  const lagen = [
    { materiaalId: "metselwerk-b4-gevelklinkers", d: 100 },
    { materiaalId: "isolatie-kunststof-pir", d: 120 },
    { materiaalId: "metselwerk-kalkzandsteen", d: 120 },
  ];
  const dikte = lagen.reduce((s, l) => s + l.d, 0);
  const tot = been + dikte;
  let detail = leegDetail();
  let o = 0;
  for (const { materiaalId, d } of lagen) {
    const basis = { materiaalId, lambdaEigen: null, x: o, y: o };
    detail.rechthoeken.push(
      { ...basis, id: nieuwId(), b: d, h: tot - o },
      { ...basis, id: nieuwId(), x: o + d, b: tot - o - d, h: d },
    );
    o += d;
  }
  const randen: [OmtrekSegment, RandSoort][] = [
    [{ x1: 0, y1: 0, x2: 0, y2: tot }, "buiten"],
    [{ x1: 0, y1: 0, x2: tot, y2: 0 }, "buiten"],
    [{ x1: dikte, y1: dikte, x2: dikte, y2: tot }, "binnen"],
    [{ x1: dikte, y1: dikte, x2: tot, y2: dikte }, "binnen"],
  ];
  for (const [s, soort] of randen) detail = markeerRand(detail, s, soort);
  const u = uVanSnede(detail, "horizontaal", tot - 1)!;
  detail.delen = ["Gevel 1", "Gevel 2"].map((naam) => ({ id: nieuwId(), naam, u, lengte: been }));
  return detail;
}

/** Materiaal uit de database voor de kleur van een rechthoek van test d, op naam. */
const DAGKANT_MATERIAAL: [string, string][] = [
  ["metselwerk", "metselwerk-baksteen-1800-kg-m"],
  ["spouw", "spouw-spouw-niet-gevent-rd-0-17"],
  ["minerale wol", "isolatie-mineraal-steenwol-hoge-dichtheid"],
  ["beton", "beton-beton-gewapend"],
  ["stucwerk", "afwerking-stucwerk-gips"],
  ["hout", "hout-naaldhout"],
  ["compriband", "isolatie-kunststof-pur"],
  ["kitvoeg", "isolatie-kunststof-pur"],
  ["MDF", "hout-mdf"],
  ["kozijn", "folie-overig-aluminium-pure-folie"],
  ["glas", "plaatmateriaal-cellulair-glas-foamglas"],
];

/** Beginzicht van het voorbeeld dagkant: de kozijnzone, niet de hele 2 m snede. */
export const DAGKANT_STARTZICHT = { x: -150, y: 1720, b: 700, h: 650 } as const;

/**
 * Voorbeeld: dagkant (horizontale kozijnaansluiting) uit een detailboek, test d.
 * Zelfde invoer als `tests/verification/thermal2d_dagkant-h001/input.json`
 * (maten, aannames en bronnen in `bron.md` daar); elke rechthoek krijgt de
 * lambda van het bestand als eigen lambda.
 */
export function voorbeeldDagkant(): Detail {
  const inv = dagkantInvoer as T2dInvoer;
  const materiaal = (naam: string) =>
    DAGKANT_MATERIAAL.find(([sleutel]) => naam.startsWith(sleutel))?.[1] ?? "hout-naaldhout";
  return {
    ...leegDetail(),
    tBinnen: inv.t_binnen,
    tBuiten: inv.t_buiten,
    rechthoeken: inv.rechthoeken.map((r) => ({
      id: nieuwId(),
      materiaalId: materiaal(r.naam),
      naam: r.naam,
      x: r.x,
      y: r.y,
      b: r.b,
      h: r.h,
      lambdaEigen: r.lambda,
    })),
    randen: inv.randen.flatMap((r) =>
      r.soort === "adiabatisch"
        ? []
        : [{ id: nieuwId(), soort: r.soort, x1: r.x1, y1: r.y1, x2: r.x2, y2: r.y2, rs: r.rs! }],
    ),
    delen: (inv.delen_1d ?? []).map((d) => ({ id: nieuwId(), naam: d.naam, u: d.u, lengte: d.lengte })),
  };
}
