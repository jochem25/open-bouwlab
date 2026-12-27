/**
 * Zaagplan — vaste verificatiegevallen uit `tests/verification/zaagplan_*`.
 *
 * Dezelfde `input.json`/`expected.json` als de vitest-toets
 * (`verificatie.test.ts`), hier ook voor Help > Verificatie (live in de
 * browser). De referentie is de oude Python-optimizer met OR-Tools
 * (ortools_optimal, hybrid, ffd); zie `expected.json.bron`.
 *
 * Toets: geen fouten uit `controleerResultaat`, herhaalbaar, en niet meer
 * afval dan de OR-Tools-referentie (bij één onbeperkte voorraadmaat ook niet
 * meer staven), evenveel niet geplaatst als verwacht.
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

export interface ReferentieUitkomst {
  staven: number;
  voorraad_mm: number;
  netto_mm: number;
  afval_incl_kerf_mm: number;
  afval_pct: number;
  total_waste_oud: number;
  niet_geplaatst: number;
  tijd_ms: number;
}

export interface ZaagVerwacht {
  schema: number;
  titel: string;
  soort: "referentie" | "regressie";
  toelichting: string;
  bron: { beschrijving: string; sha256: string; ortools: string; python: string; gedraaid: string; opmerking: string };
  referentie: { ortools_optimal: ReferentieUitkomst; hybrid: ReferentieUitkomst; ffd: ReferentieUitkomst };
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
];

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
  const ref = geval.verwacht.referentie.ortools_optimal;
  const t = geval.verwacht.toets;
  const s = res.samenvatting;
  const regels: ToetsRegel[] = [
    {
      label: "Staven",
      referentie: String(ref.staven),
      berekend: String(s.aantalStaven),
      ok: t.max_staven === null ? null : s.aantalStaven <= t.max_staven,
    },
    {
      label: "Afval incl. zaagsnede (mm)",
      referentie: String(Math.round(ref.afval_incl_kerf_mm)),
      berekend: String(Math.round(s.afval)),
      ok: t.max_afval_incl_kerf_mm === null ? null : s.afval <= t.max_afval_incl_kerf_mm + 1e-6,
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
      referentie: ref.tijd_ms.toFixed(1),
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
