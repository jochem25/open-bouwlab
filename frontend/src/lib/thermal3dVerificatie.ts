/**
 * Verificatiegevallen van de 3D-kern: dezelfde `input.json` en `expected.json`
 * als de Rust-tests (`crates/thermal3d-core/tests/validatie.rs`), hier
 * gebruikt door Help > Verificatie (live via WASM) en door vitest.
 *
 * `expected.json` (schema `thermal3d-expected/1`) toetst meetpunttemperaturen,
 * grootheden (L3D, chi, fRsi, Tsi,min) met tolerantie of grenzen, de
 * energiebalans en de roosterverfijning; `vergelijk_2d` zet het geval naast de
 * 2D-kern op dezelfde doorsnede (L3D = L2D × l).
 */
import ankerExpected from "../../../tests/verification/thermal3d_anker/expected.json";
import ankerInput from "../../../tests/verification/thermal3d_anker/input.json";
import balkExpected from "../../../tests/verification/thermal3d_analytisch-balk/expected.json";
import balkInput from "../../../tests/verification/thermal3d_analytisch-balk/input.json";
import hoekExpected from "../../../tests/verification/thermal3d_hoek-doorgetrokken/expected.json";
import hoekInput from "../../../tests/verification/thermal3d_hoek-doorgetrokken/input.json";
import wandExpected from "../../../tests/verification/thermal3d_wand-1d/expected.json";
import wandInput from "../../../tests/verification/thermal3d_wand-1d/input.json";
import type { T2dUitvoer } from "../types/thermal2d";
import type { T3dInvoer, T3dUitvoer } from "../types/thermal3d";
import bronHash from "../wasm/thermal3d.bron.json";
import type { ToetsRegel, ToetsUitkomst } from "./thermal2dVerificatie";

export type { ToetsRegel, ToetsUitkomst };

export type GevalSoort3d = "referentie" | "regressie";

export interface Grootheid3d {
  id: "l3d" | "q" | "chi" | "f_rsi" | "tsi_min";
  label: string;
  eenheid: string;
  verwacht?: number | null;
  tolerantie?: number | null;
  min?: number | null;
  max?: number | null;
}

export interface Verwacht3d {
  schema: "thermal3d-expected/1";
  titel: string;
  soort?: GevalSoort3d;
  bron: string;
  urls: string[];
  temperaturen?: Record<string, number>;
  tolerantie_t?: number | null;
  grootheden?: Grootheid3d[];
  vergelijk_2d?: { geval: string; lengte_mm: number; tolerantie_relatief: number; tolerantie_t: number };
  controles?: { balans?: number; tolerantie_verfijning_l3d?: number; tolerantie_verfijning_chi?: number };
  toelichting?: string;
}

export interface Geval3d {
  id: string;
  invoer: T3dInvoer;
  verwacht: Verwacht3d;
}

export const GEVALLEN_3D: Geval3d[] = [
  { id: "thermal3d_wand-1d", invoer: wandInput as T3dInvoer, verwacht: wandExpected as Verwacht3d },
  { id: "thermal3d_hoek-doorgetrokken", invoer: hoekInput as T3dInvoer, verwacht: hoekExpected as Verwacht3d },
  { id: "thermal3d_analytisch-balk", invoer: balkInput as T3dInvoer, verwacht: balkExpected as Verwacht3d },
  { id: "thermal3d_anker", invoer: ankerInput as T3dInvoer, verwacht: ankerExpected as Verwacht3d },
];

/** Korte aanduiding van de rekenkern: sha256 van de Rust-bronnen waaruit de WASM is gebouwd. */
export const REKENKERN_BRONHASH_3D = bronHash.sha256.slice(0, 8);

const getal = (v: number, n = 4) => (Number(v.toFixed(n)) + 0).toFixed(n);

function grootheid(uit: T3dUitvoer, id: Grootheid3d["id"]): number | null {
  switch (id) {
    case "l3d":
      return uit.l3d;
    case "q":
      return uit.warmtestroom;
    case "chi":
      return uit.chi;
    case "f_rsi":
      return uit.f_rsi;
    case "tsi_min":
      return uit.tsi_min?.t ?? null;
  }
}

/**
 * Toetst een uitkomst aan `expected.json`; dezelfde regels als de Rust-test.
 * `uit2d` is de uitkomst van de 2D-kern op het geval uit `vergelijk_2d`
 * (alleen nodig als dat veld bestaat).
 */
export function toetsGeval3d(geval: Geval3d, uit: T3dUitvoer, uit2d?: T2dUitvoer | null): ToetsUitkomst {
  const v = geval.verwacht;
  const regels: ToetsRegel[] = [];

  if (v.temperaturen && Object.keys(v.temperaturen).length > 0) {
    const tol = v.tolerantie_t ?? 0;
    let grootste = 0;
    let ok = uit.meetpunten.length === Object.keys(v.temperaturen).length;
    for (const m of uit.meetpunten) {
      const r = v.temperaturen[m.naam];
      if (r === undefined) {
        ok = false;
        continue;
      }
      grootste = Math.max(grootste, Math.abs(m.t - r));
      if (Math.abs(m.t - r) > tol) ok = false;
    }
    regels.push({
      label: `Temperatuur, ${uit.meetpunten.length} punten (grootste afwijking)`,
      verwacht: "zie bestand",
      berekend: `${getal(grootste)} K`,
      grens: `${tol} K`,
      ok,
    });
  }

  for (const g of v.grootheden ?? []) {
    const w = grootheid(uit, g.id);
    const eenheid = g.eenheid ? ` ${g.eenheid}` : "";
    const grenzen = [
      g.tolerantie != null ? `±${g.tolerantie}` : "",
      g.min != null ? `> ${g.min}` : "",
      g.max != null ? `< ${g.max}` : "",
    ]
      .filter(Boolean)
      .join(", ");
    let ok: boolean | null = null;
    if (w === null) ok = false;
    else {
      if (g.verwacht != null) ok = Math.abs(w - g.verwacht) <= (g.tolerantie ?? 0);
      if (g.min != null) ok = (ok ?? true) && w > g.min;
      if (g.max != null) ok = (ok ?? true) && w < g.max;
    }
    regels.push({
      label: g.label,
      verwacht: g.verwacht == null ? "-" : `${g.verwacht}${eenheid}`,
      berekend: w === null ? "-" : `${getal(w, 6)}${eenheid}`,
      grens: grenzen || "-",
      ok,
    });
  }

  if (v.vergelijk_2d) {
    const c = v.vergelijk_2d;
    const l = c.lengte_mm / 1000;
    if (!uit2d) {
      regels.push({ label: "L3D tegen L2D × l (2D-kern)", verwacht: "-", berekend: "2D-kern niet beschikbaar", grens: `${c.tolerantie_relatief} rel.`, ok: false });
    } else {
      const rel = (a: number | null, b: number) => (a === null ? Infinity : Math.abs(a - b) / Math.abs(b));
      regels.push({
        label: "L3D tegen L2D × l",
        verwacht: `${getal(uit2d.l2d * l, 6)} W/K`,
        berekend: `${uit.l3d === null ? "-" : getal(uit.l3d, 6)} W/K`,
        grens: `${c.tolerantie_relatief} rel.`,
        ok: rel(uit.l3d, uit2d.l2d * l) <= c.tolerantie_relatief,
      });
      if (uit2d.psi !== null) {
        regels.push({
          label: "chi tegen ψ × l",
          verwacht: `${getal(uit2d.psi * l, 6)} W/K`,
          berekend: `${uit.chi === null ? "-" : getal(uit.chi, 6)} W/K`,
          grens: `${c.tolerantie_relatief} rel. op L3D`,
          ok: uit.chi !== null && Math.abs(uit.chi - uit2d.psi * l) <= c.tolerantie_relatief * uit2d.l2d * l,
        });
      }
      const t2 = uit2d.tsi_min?.t ?? null;
      const t3 = uit.tsi_min?.t ?? null;
      regels.push({
        label: "Tsi,min tegen 2D",
        verwacht: t2 === null ? "-" : `${getal(t2)} °C`,
        berekend: t3 === null ? "-" : `${getal(t3)} °C`,
        grens: `${c.tolerantie_t} K`,
        ok: t2 !== null && t3 !== null && Math.abs(t2 - t3) <= c.tolerantie_t,
      });
    }
  }

  const ctl = v.controles ?? {};
  if (ctl.balans != null) {
    regels.push({
      label: "Fout in warmtebalans",
      verwacht: "-",
      berekend: uit.oplosser.balansfout.toExponential(1),
      grens: `< ${ctl.balans}`,
      ok: uit.oplosser.balansfout < ctl.balans,
    });
  }
  if (ctl.tolerantie_verfijning_l3d != null) {
    const d = uit.verfijning?.verschil_l3d ?? null;
    regels.push({
      label: "L3D bij verfijnd rooster (×8 cellen)",
      verwacht: "-",
      berekend: d === null ? "-" : `${(100 * d).toFixed(3)} %`,
      grens: `< ${100 * ctl.tolerantie_verfijning_l3d} %`,
      ok: d !== null && d < ctl.tolerantie_verfijning_l3d,
    });
  }
  if (ctl.tolerantie_verfijning_chi != null) {
    const d = uit.verfijning?.verschil_chi ?? null;
    regels.push({
      label: "chi bij verfijnd rooster",
      verwacht: "-",
      berekend: d === null ? "-" : `${getal(d, 5)} W/K`,
      grens: `< ${ctl.tolerantie_verfijning_chi} W/K`,
      ok: d !== null && d < ctl.tolerantie_verfijning_chi,
    });
  }
  regels.push({
    label: "Rooster",
    verwacht: "-",
    berekend: `${uit.oplosser.cellen} cellen, ${uit.oplosser.iteraties} iteraties`,
    grens: "-",
    ok: null,
  });

  return { geslaagd: regels.every((r) => r.ok !== false), regels };
}
