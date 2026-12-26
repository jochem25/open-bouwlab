/**
 * Verificatiegevallen van de 2D-kern: dezelfde `input.json` en `expected.json`
 * als de Rust-tests (`crates/thermal2d-core/tests/validatie.rs`), hier
 * gebruikt door Help > Verificatie (live via WASM) en door vitest.
 *
 * `expected.json` schema 1 toetst meetpunttemperaturen en warmtestroom;
 * schema 2 voegt grootheden (L2D, Q, ψ, fRsi) met tolerantie of grenzen toe,
 * de 1D-controle op een randsegment en de rasterverdubbeling.
 */
import type { T2dInvoer, T2dUitvoer } from "../types/thermal2d";
import dagkantExpected from "../../../tests/verification/thermal2d_dagkant-h001/expected.json";
import dagkantInput from "../../../tests/verification/thermal2d_dagkant-h001/input.json";
import febelcemExpected from "../../../tests/verification/thermal2d_febelcem-s01-08/expected.json";
import febelcemInput from "../../../tests/verification/thermal2d_febelcem-s01-08/input.json";
import geval1Expected from "../../../tests/verification/thermal2d_iso10211-geval-1/expected.json";
import geval1Input from "../../../tests/verification/thermal2d_iso10211-geval-1/input.json";
import geval2Expected from "../../../tests/verification/thermal2d_iso10211-geval-2/expected.json";
import geval2Input from "../../../tests/verification/thermal2d_iso10211-geval-2/input.json";
import bronHash from "../wasm/thermal2d.bron.json";

export type GevalSoort = "referentie" | "regressie";

export interface Grootheid {
  id: "l2d" | "q" | "psi" | "f_rsi";
  label: string;
  eenheid: string;
  verwacht?: number | null;
  tolerantie?: number | null;
  min?: number | null;
  max?: number | null;
}

export interface Verwacht {
  titel: string;
  /** Ontbreekt in schema 1: dan referentie. */
  soort?: GevalSoort;
  bron: string;
  urls: string[];
  licentie?: string;
  temperaturen?: Record<string, number>;
  tolerantie_t?: number | null;
  warmtestroom: number | null;
  tolerantie_warmtestroom: number | null;
  /** L2D en Q herleid naar deze gevellengte via delen_1d[0] (het model mag langer zijn). */
  lengte_gevel_m?: number | null;
  grootheden?: Grootheid[];
  controles?: { rand_1d?: string; tolerantie_u_1d?: number; tolerantie_verdubbeling?: number };
  toelichting?: string;
}

export interface Geval2d {
  id: string;
  invoer: T2dInvoer;
  verwacht: Verwacht;
}

export const GEVALLEN_2D: Geval2d[] = [
  { id: "thermal2d_iso10211-geval-1", invoer: geval1Input as T2dInvoer, verwacht: geval1Expected as Verwacht },
  { id: "thermal2d_iso10211-geval-2", invoer: geval2Input as T2dInvoer, verwacht: geval2Expected as Verwacht },
  { id: "thermal2d_febelcem-s01-08", invoer: febelcemInput as T2dInvoer, verwacht: febelcemExpected as Verwacht },
  { id: "thermal2d_dagkant-h001", invoer: dagkantInput as T2dInvoer, verwacht: dagkantExpected as Verwacht },
];

/** Korte aanduiding van de rekenkern: sha256 van de Rust-bronnen waaruit de WASM is gebouwd. */
export const REKENKERN_BRONHASH = bronHash.sha256.slice(0, 8);

export interface ToetsRegel {
  label: string;
  verwacht: string;
  berekend: string;
  grens: string;
  /** null = alleen ter informatie. */
  ok: boolean | null;
}

export interface ToetsUitkomst {
  geslaagd: boolean;
  regels: ToetsRegel[];
}

const f = (v: number | null | undefined, n = 3) => (v === null || v === undefined ? "-" : v.toFixed(n));

/** L2D van het model, herleid naar de gevellengte van de bron (1D-correctie via delen_1d[0]). */
export function l2dHerleid(verwacht: Verwacht, invoer: T2dInvoer, uit: T2dUitvoer): number {
  const gevel = invoer.delen_1d?.[0];
  const doel = verwacht.lengte_gevel_m;
  if (!gevel || doel === null || doel === undefined) return uit.l2d;
  return uit.l2d - gevel.u * (gevel.lengte / 1000 - doel);
}

function grootheidWaarde(g: Grootheid, verwacht: Verwacht, invoer: T2dInvoer, uit: T2dUitvoer): number | null {
  switch (g.id) {
    case "l2d":
      return l2dHerleid(verwacht, invoer, uit);
    case "q":
      return l2dHerleid(verwacht, invoer, uit) * (invoer.t_binnen - invoer.t_buiten);
    case "psi":
      return uit.psi;
    case "f_rsi":
      return uit.f_rsi;
  }
}

/** Toetst een doorgerekend geval aan zijn expected.json; zelfde regels als de Rust-test. */
export function toetsGeval(geval: Geval2d, uit: T2dUitvoer): ToetsUitkomst {
  const { verwacht, invoer } = geval;
  const regels: ToetsRegel[] = [];
  const dt = invoer.t_binnen - invoer.t_buiten;

  const temperaturen = verwacht.temperaturen ?? {};
  const namen = Object.keys(temperaturen);
  if (namen.length > 0) {
    const tol = verwacht.tolerantie_t ?? 0;
    const afwijking = Math.max(
      ...uit.meetpunten.map((m) => (m.naam in temperaturen ? Math.abs(m.t - temperaturen[m.naam]!) : Number.POSITIVE_INFINITY)),
    );
    regels.push({
      label: `Temperatuur, ${namen.length} punten`,
      verwacht: "zie bestand",
      berekend: `grootste afwijking ${afwijking.toFixed(3)} K`,
      grens: `${tol} K`,
      ok: afwijking <= tol && uit.meetpunten.length === namen.length,
    });
  }
  if (verwacht.warmtestroom !== null) {
    const tol = verwacht.tolerantie_warmtestroom ?? 0;
    regels.push({
      label: "Warmtestroom",
      verwacht: `${verwacht.warmtestroom} W/m`,
      berekend: `${uit.warmtestroom.toFixed(3)} W/m`,
      grens: `${tol} W/m`,
      ok: Math.abs(uit.warmtestroom - verwacht.warmtestroom) <= tol,
    });
  }
  for (const g of verwacht.grootheden ?? []) {
    const w = grootheidWaarde(g, verwacht, invoer, uit);
    const n = g.id === "q" ? 2 : g.id === "l2d" ? 4 : 3;
    const eisen: string[] = [];
    const eenheid = g.eenheid ? ` ${g.eenheid}` : "";
    let ok: boolean | null = null;
    if (g.verwacht !== null && g.verwacht !== undefined) {
      const tol = g.tolerantie ?? 0;
      eisen.push(`±${tol}`);
      ok = w !== null && Math.abs(w - g.verwacht) <= tol;
    }
    if (g.min !== null && g.min !== undefined) {
      eisen.push(`> ${g.min}`);
      ok = (ok ?? true) && w !== null && w > g.min;
    }
    if (g.max !== null && g.max !== undefined) {
      eisen.push(`< ${g.max}`);
      ok = (ok ?? true) && w !== null && w < g.max;
    }
    regels.push({
      label: g.label,
      verwacht: g.verwacht === null || g.verwacht === undefined ? "-" : `${f(g.verwacht, n)}${eenheid}`,
      berekend: `${f(w, n)}${eenheid}`,
      grens: eisen.join(", ") || "-",
      ok,
    });
  }
  const c = verwacht.controles;
  if (c?.rand_1d) {
    const rand = uit.randen.find((r) => r.naam === c.rand_1d);
    const gevel = invoer.delen_1d?.[0];
    const tol = c.tolerantie_u_1d ?? 0.005;
    const uVer = rand ? rand.warmtestroom / (rand.lengte / 1000) / dt : null;
    const afwijking = uVer !== null && gevel ? Math.abs(uVer - gevel.u) / gevel.u : null;
    regels.push({
      label: `U van de wand ver van de verstoring (1D, rand "${c.rand_1d}")`,
      verwacht: gevel ? `${gevel.u.toFixed(4)} W/(m²·K) uit de lagen` : "-",
      berekend: uVer === null ? "-" : `${uVer.toFixed(4)} W/(m²·K)${afwijking === null ? "" : ` (${(100 * afwijking).toFixed(2)} %)`}`,
      grens: `${100 * tol} %`,
      ok: afwijking !== null && afwijking < tol,
    });
  }
  if (c?.tolerantie_verdubbeling !== undefined) {
    const v = uit.verdubbeling;
    regels.push({
      label: "ψ bij verdubbeld raster",
      verwacht: `${f(uit.psi)} W/(m·K)`,
      berekend: `${f(v?.psi)} W/(m·K)${v?.verschil_psi == null ? "" : ` (${(100 * v.verschil_psi).toFixed(2)} %)`}`,
      grens: `${100 * c.tolerantie_verdubbeling} %`,
      ok: v?.verschil_psi != null && Math.abs(v.verschil_psi) < c.tolerantie_verdubbeling,
    });
  }
  return { geslaagd: regels.length > 0 && regels.every((r) => r.ok !== false), regels };
}
