/**
 * Zaagplan — vaste verificatiegevallen uit `tests/verification/zaagplan_*`.
 *
 * Dezelfde `input.json`/`expected.json` als de vitest-toets
 * (`verificatie.test.ts`), hier ook voor Help > Verificatie (live in de
 * browser). De referentie is voor 1D de oude Python-optimizer met OR-Tools
 * (ortools_optimal, hybrid, ffd) en voor 2D een handberekening; zie
 * `expected.json.bron`.
 *
 * Toets: geen fouten uit `controleerResultaat`, herhaalbaar, niet meer afval
 * dan de beste oude methode (bij één onbeperkte voorraadmaat ook niet meer
 * staven dan OR-Tools), evenveel niet geplaatst als verwacht.
 */
import type { ZaagInvoer, ZaagResultaat } from "../../types/zaagplan";
import { controleerResultaat, zelfdeIndeling } from "./controles";
import { optimaliseer } from "./index";

import deelGelijkInput from "../../../../tests/verification/zaagplan_deel-gelijk-aan-staaf/input.json";
import deelGelijkExpected from "../../../../tests/verification/zaagplan_deel-gelijk-aan-staaf/expected.json";
import exactInput from "../../../../tests/verification/zaagplan_exacte-pasvorm/input.json";
import exactExpected from "../../../../tests/verification/zaagplan_exacte-pasvorm/expected.json";
import gemengdInput from "../../../../tests/verification/zaagplan_gemengde-voorraad/input.json";
import gemengdExpected from "../../../../tests/verification/zaagplan_gemengde-voorraad/expected.json";
import grootInput from "../../../../tests/verification/zaagplan_groot-70-regels/input.json";
import grootExpected from "../../../../tests/verification/zaagplan_groot-70-regels/expected.json";
import hsbInput from "../../../../tests/verification/zaagplan_hsb-wand/input.json";
import hsbExpected from "../../../../tests/verification/zaagplan_hsb-wand/expected.json";
import kerfNulInput from "../../../../tests/verification/zaagplan_kerf-nul/input.json";
import kerfNulExpected from "../../../../tests/verification/zaagplan_kerf-nul/expected.json";
import kozijnInput from "../../../../tests/verification/zaagplan_kozijnstaat/input.json";
import kozijnExpected from "../../../../tests/verification/zaagplan_kozijnstaat/expected.json";
import staalInput from "../../../../tests/verification/zaagplan_staalprofielen/input.json";
import staalExpected from "../../../../tests/verification/zaagplan_staalprofielen/expected.json";
import teLangInput from "../../../../tests/verification/zaagplan_te-lange-delen/input.json";
import teLangExpected from "../../../../tests/verification/zaagplan_te-lange-delen/expected.json";
import teWeinigInput from "../../../../tests/verification/zaagplan_te-weinig-voorraad/input.json";
import teWeinigExpected from "../../../../tests/verification/zaagplan_te-weinig-voorraad/expected.json";
import veelKleinInput from "../../../../tests/verification/zaagplan_veel-kleine-stukken/input.json";
import veelKleinExpected from "../../../../tests/verification/zaagplan_veel-kleine-stukken/expected.json";
import voorbeeldInput from "../../../../tests/verification/zaagplan_voorbeeld-oud/input.json";
import voorbeeldExpected from "../../../../tests/verification/zaagplan_voorbeeld-oud/expected.json";
import d2VierInput from "../../../../tests/verification/zaagplan_2d-vier-panelen/input.json";
import d2VierExpected from "../../../../tests/verification/zaagplan_2d-vier-panelen/expected.json";
import d2NerfVastInput from "../../../../tests/verification/zaagplan_2d-nerf-vast/input.json";
import d2NerfVastExpected from "../../../../tests/verification/zaagplan_2d-nerf-vast/expected.json";
import d2NerfVrijInput from "../../../../tests/verification/zaagplan_2d-nerf-vrij/input.json";
import d2NerfVrijExpected from "../../../../tests/verification/zaagplan_2d-nerf-vrij/expected.json";

export interface ReferentieUitkomst {
  staven: number;
  voorraad_mm: number;
  netto_mm: number;
  afval_incl_kerf_mm: number;
  afval_pct: number;
  total_waste_oud: number | null;
  niet_geplaatst: number;
  tijd_ms: number | null;
  /** 1D: mm (standaard); 2D: mm² */
  eenheid?: "mm" | "mm2";
}

export interface ZaagVerwacht {
  schema: number;
  titel: string;
  soort: "referentie" | "regressie";
  toelichting: string;
  bron: { beschrijving: string; sha256?: string; ortools?: string; python?: string; gedraaid: string; opmerking: string; handberekening?: string };
  /** 1D: de drie oude methoden; 2D: handberekening. */
  referentie: { ortools_optimal?: ReferentieUitkomst; hybrid?: ReferentieUitkomst; ffd?: ReferentieUitkomst; handmatig?: ReferentieUitkomst };
  toets: {
    criterium: "staven_en_afval" | "afval" | "staven";
    max_staven: number | null;
    max_afval_incl_kerf_mm: number | null;
    max_niet_geplaatst: number;
    niet_geplaatst_gecorrigeerd?: boolean;
    uitleg: string;
  };
}

export interface ZaagGeval {
  id: string;
  invoer: ZaagInvoer;
  verwacht: ZaagVerwacht;
}

const g = (id: string, invoer: unknown, verwacht: unknown): ZaagGeval => ({
  id,
  invoer: invoer as ZaagInvoer,
  verwacht: verwacht as ZaagVerwacht,
});

export const GEVALLEN_ZAAGPLAN: ZaagGeval[] = [
  g("zaagplan_voorbeeld-oud", voorbeeldInput, voorbeeldExpected),
  g("zaagplan_hsb-wand", hsbInput, hsbExpected),
  g("zaagplan_kozijnstaat", kozijnInput, kozijnExpected),
  g("zaagplan_te-weinig-voorraad", teWeinigInput, teWeinigExpected),
  g("zaagplan_te-lange-delen", teLangInput, teLangExpected),
  g("zaagplan_veel-kleine-stukken", veelKleinInput, veelKleinExpected),
  g("zaagplan_gemengde-voorraad", gemengdInput, gemengdExpected),
  g("zaagplan_exacte-pasvorm", exactInput, exactExpected),
  g("zaagplan_kerf-nul", kerfNulInput, kerfNulExpected),
  g("zaagplan_staalprofielen", staalInput, staalExpected),
  g("zaagplan_deel-gelijk-aan-staaf", deelGelijkInput, deelGelijkExpected),
  g("zaagplan_groot-70-regels", grootInput, grootExpected),
  g("zaagplan_2d-vier-panelen", d2VierInput, d2VierExpected),
  g("zaagplan_2d-nerf-vast", d2NerfVastInput, d2NerfVastExpected),
  g("zaagplan_2d-nerf-vrij", d2NerfVrijInput, d2NerfVrijExpected),
];

/** De leidende referentie van een geval: OR-Tools (1D) of de handberekening (2D). */
export function referentieVan(geval: ZaagGeval): ReferentieUitkomst {
  const ref = geval.verwacht.referentie.ortools_optimal ?? geval.verwacht.referentie.handmatig;
  if (!ref) throw new Error(`${geval.id}: geen referentie in expected.json`);
  return ref;
}

export interface ToetsRegel {
  label: string;
  referentie: string;
  berekend: string;
  ok: boolean | null;
}

export interface ToetsUitkomst {
  geslaagd: boolean;
  regels: ToetsRegel[];
  resultaat: ZaagResultaat;
  fouten: string[];
}

/** Reken een geval door en toets tegen expected.json; deterministisch. */
export function toetsGeval(geval: ZaagGeval): ToetsUitkomst {
  const res = optimaliseer(geval.invoer);
  const herhaald = optimaliseer(geval.invoer);
  const controle = controleerResultaat(res, geval.invoer);
  const ref = referentieVan(geval);
  const t = geval.verwacht.toets;
  const s = res.samenvatting;
  const d2 = geval.invoer.modus === "2d";
  const eenheid = d2 ? "mm²" : "mm";
  // De afvalgrens is de beste oude methode; die kan lager liggen dan OR-Tools (dat alleen staven minimaliseert).
  const grens = t.max_afval_incl_kerf_mm;
  const afvalRef =
    grens !== null && Math.abs(grens - ref.afval_incl_kerf_mm) > 0.5
      ? `${Math.round(grens)} (beste oude methode; OR-Tools ${Math.round(ref.afval_incl_kerf_mm)})`
      : String(Math.round(ref.afval_incl_kerf_mm));
  const regels: ToetsRegel[] = [
    {
      label: d2 ? "Platen" : "Staven",
      referentie: String(ref.staven),
      berekend: String(s.aantalStaven),
      ok: t.max_staven === null ? null : s.aantalStaven <= t.max_staven,
    },
    {
      label: `Afval incl. zaagsnede (${eenheid})`,
      referentie: afvalRef,
      berekend: String(Math.round(s.afval)),
      ok: grens === null ? null : s.afval <= grens + 1e-6,
    },
    {
      label: "Afval (%)",
      referentie: ref.afval_pct.toFixed(2),
      berekend: s.afvalPct.toFixed(2),
      ok: null,
    },
    {
      label: "Niet geplaatst",
      referentie: `${t.max_niet_geplaatst}${t.niet_geplaatst_gecorrigeerd ? " (gecorrigeerd, oud meldde " + ref.niet_geplaatst + ")" : ""}`,
      berekend: String(s.nietGeplaatst),
      ok: s.nietGeplaatst === t.max_niet_geplaatst,
    },
    {
      label: "Rekentijd (ms)",
      referentie: ref.tijd_ms === null ? "-" : ref.tijd_ms.toFixed(1),
      berekend: s.rekentijdMs.toFixed(1),
      ok: null,
    },
    { label: "Controles (plaatsing, kerf, aantallen)", referentie: "0 fouten", berekend: `${controle.fouten.length} fouten`, ok: controle.ok },
    { label: "Herhaalbaar", referentie: "ja", berekend: zelfdeIndeling(res, herhaald) ? "ja" : "nee", ok: zelfdeIndeling(res, herhaald) },
  ];
  if (s.ondergrens !== null) {
    regels.push({ label: "Ondergrens staven", referentie: String(s.ondergrens), berekend: s.optimaalBewezen ? "gehaald" : "niet gehaald", ok: null });
  }
  return { geslaagd: regels.every((r) => r.ok !== false), regels, resultaat: res, fouten: controle.fouten };
}
