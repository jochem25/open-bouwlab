/**
 * Validatiegevallen voor de dynamische berekening (methode NEN-EN-ISO 13786).
 *
 * Single source of truth: `tests/verification/rc-dynamisch_<bron>_<naam>/`
 * (input.json + expected.json + bron.md). Dezelfde bestanden voeden de
 * vitest-tests (`dynamicVerification.test.ts`) en de Help-sectie
 * "Verificatie". Een nieuw geval = een nieuwe map; geen codewijziging.
 *
 * Labels: `publiek` (openbare uitwerking) of `normatief` (uit de norm zelf).
 * Het methodelabel in de UI en het rapport is AFGELEID: "conform" alleen als
 * alle rekenregels normatief zijn en er groene normatieve gevallen zijn.
 */
import {
  allRulesNormative,
  DYNAMIC_METHOD_LABEL,
  DYNAMIC_METHOD_LABEL_NORMATIVE,
  type DynamicLayer,
  type DynamicProperties,
  dynamicPropertiesOfLayers,
} from "./dynamicThermal";
import { MATERIALS_DATABASE } from "./materialsDatabase";

// ---------- Bestandsvormen ----------

interface CaseLayerJson {
  naam: string;
  d?: number;
  lambda?: number;
  rho?: number;
  c?: number;
  r?: number;
}

interface CaseInputJson {
  schema: "rc-dynamisch-case/1";
  titel: string;
  periode_h: number;
  rsi: number;
  rse: number;
  lagen_binnen_naar_buiten: CaseLayerJson[];
}

interface ExpectedValueJson {
  waarde: number;
  gepubliceerd: string;
  tolerantie: number;
}

interface CaseExpectedJson {
  schema: "rc-dynamisch-expected/1";
  label: "publiek" | "normatief";
  bron: string;
  url: string | null;
  methode_in_bron: string;
  verwacht: Partial<Record<DynamicMetric, ExpectedValueJson>>;
  opmerking?: string;
}

interface CValuesExpectedJson {
  schema: "rc-dynamisch-cwaarden/1";
  label: "publiek" | "normatief";
  bron: string;
  verwacht_c: Record<string, number | null>;
  opmerking?: string;
}

/** Grootheden die een geval kan toetsen (sleutels van DynamicProperties). */
export type DynamicMetric =
  | "uSteady"
  | "y12"
  | "timeShift12"
  | "decrementFactor"
  | "y11"
  | "timeShift11"
  | "y22"
  | "timeShift22"
  | "kappa1"
  | "kappa2";

export const DYNAMIC_METRIC_LABELS: Record<DynamicMetric, string> = {
  uSteady: "U [W/(m²·K)]",
  y12: "|Y12| [W/(m²·K)]",
  timeShift12: "faseverschuiving Y12 [h]",
  decrementFactor: "demping f [-]",
  y11: "|Y11| [W/(m²·K)]",
  timeShift11: "tijdsverschuiving Y11 [h]",
  y22: "|Y22| [W/(m²·K)]",
  timeShift22: "tijdsverschuiving Y22 [h]",
  kappa1: "κ1 [kJ/(m²·K)]",
  kappa2: "κ2 [kJ/(m²·K)]",
};

// ---------- Laden (eager, compile-time gebundeld) ----------

const inputs = import.meta.glob<CaseInputJson>(
  "../../../tests/verification/rc-dynamisch_*/input.json",
  { eager: true, import: "default" },
);
const expecteds = import.meta.glob<CaseExpectedJson | CValuesExpectedJson>(
  "../../../tests/verification/rc-dynamisch_*/expected.json",
  { eager: true, import: "default" },
);

const dirOf = (path: string) => path.split("/").slice(-2, -1)[0] ?? path;

export interface DynamicVerificationCase {
  id: string;
  input: CaseInputJson;
  expected: CaseExpectedJson;
}

export interface CValuesVerificationCase {
  id: string;
  expected: CValuesExpectedJson;
}

function collect() {
  const cases: DynamicVerificationCase[] = [];
  const cValueCases: CValuesVerificationCase[] = [];
  for (const [path, expected] of Object.entries(expecteds)) {
    const id = dirOf(path);
    if (expected.schema === "rc-dynamisch-cwaarden/1") {
      cValueCases.push({ id, expected });
      continue;
    }
    const input = inputs[path.replace("expected.json", "input.json")];
    if (!input) throw new Error(`dynamicVerification: input.json ontbreekt voor ${id}`);
    cases.push({ id, input, expected });
  }
  cases.sort((a, b) => a.id.localeCompare(b.id));
  return { cases, cValueCases };
}

const COLLECTED = collect();
export const DYNAMIC_VERIFICATION_CASES: readonly DynamicVerificationCase[] = COLLECTED.cases;
export const C_VALUE_VERIFICATION_CASES: readonly CValuesVerificationCase[] = COLLECTED.cValueCases;

// ---------- Doorrekenen en vergelijken ----------

export interface MetricRow {
  metric: DynamicMetric;
  expected: number;
  published: string;
  calculated: number;
  deviation: number;
  tolerance: number;
  pass: boolean;
}

export interface CaseResult {
  id: string;
  props: DynamicProperties;
  rows: MetricRow[];
  pass: boolean;
}

function toLayers(input: CaseInputJson): DynamicLayer[] {
  return input.lagen_binnen_naar_buiten.map((l) =>
    l.r !== undefined
      ? { kind: "resistance", name: l.naam, r: l.r }
      : { kind: "mass", name: l.naam, d: l.d!, lambda: l.lambda!, rho: l.rho!, c: l.c! },
  );
}

export function runDynamicCase(c: DynamicVerificationCase): CaseResult {
  const props = dynamicPropertiesOfLayers(toLayers(c.input), c.input.rsi, c.input.rse, c.input.periode_h * 3600);
  const rows: MetricRow[] = [];
  for (const [metric, exp] of Object.entries(c.expected.verwacht) as [DynamicMetric, ExpectedValueJson][]) {
    const calculated = props[metric];
    const deviation = calculated - exp.waarde;
    rows.push({
      metric,
      expected: exp.waarde,
      published: exp.gepubliceerd,
      calculated,
      deviation,
      tolerance: exp.tolerantie,
      pass: Math.abs(deviation) <= exp.tolerantie,
    });
  }
  return { id: c.id, props, rows, pass: rows.every((r) => r.pass) };
}

export interface CValueRow {
  id: string;
  expected: number | null;
  actual: number | null;
  pass: boolean;
}

export function runCValueCase(c: CValuesVerificationCase): { rows: CValueRow[]; pass: boolean } {
  const rows = Object.entries(c.expected.verwacht_c).map(([id, expected]) => {
    const material = MATERIALS_DATABASE.find((m) => m.id === id);
    const actual = material ? (material.c ?? null) : null;
    return { id, expected, actual, pass: material !== undefined && actual === expected };
  });
  return { rows, pass: rows.every((r) => r.pass) };
}

// ---------- Afgeleid methodelabel ----------

/** "conform" alleen als alle regels normatief zijn EN er normatieve gevallen zijn die allemaal groen zijn. */
export function deriveDynamicMethodLabel(): string {
  if (!allRulesNormative()) return DYNAMIC_METHOD_LABEL;
  const normative = DYNAMIC_VERIFICATION_CASES.filter((c) => c.expected.label === "normatief");
  if (normative.length === 0) return DYNAMIC_METHOD_LABEL;
  return normative.every((c) => runDynamicCase(c).pass) ? DYNAMIC_METHOD_LABEL_NORMATIVE : DYNAMIC_METHOD_LABEL;
}
