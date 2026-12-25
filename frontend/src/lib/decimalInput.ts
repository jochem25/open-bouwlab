/**
 * Gedeelde tekst-naar-getal-regels voor numerieke invoervelden.
 *
 * Regel: een leeg of onvolledig veld is GEEN nul. Leeg betekent "geen
 * waarde" (de aanroeper kiest: standaardwaarde terug of oude waarde houden);
 * een los teken zoals "-" of "," wordt niet doorgegeven.
 */
import { evaluateNumericInput } from "./expressionInput";

/** Vervang de eerste komma door een punt zodat `Number(...)` deze parst. */
export function normalizeDecimal(raw: string): string {
  return raw.trim().replace(",", ".");
}

/** Mag deze tussenstand tijdens het typen in het veld staan? */
export function isPartialDecimal(raw: string): boolean {
  if (raw === "") return true;
  return /^-?(\d+([.,]\d*)?|[.,]\d*|)$/.test(raw);
}

/**
 * Waarde die doorgegeven mag worden: `""` bij een leeg veld, de
 * genormaliseerde tekst bij een geldig getal, `null` bij een onvolledige
 * tussenstand ("-", ",", "-.").
 */
export function committableDecimal(draft: string): string | null {
  const normalized = normalizeDecimal(draft);
  if (normalized === "") return "";
  return Number.isFinite(Number(normalized)) ? normalized : null;
}

export type CellCommit =
  | { kind: "none" }
  | { kind: "revert" }
  | { kind: "clear" }
  | { kind: "value"; value: string };

/** Bepaal wat een numerieke tabelcel doet bij blur/Enter. */
export function resolveNumericCell(draft: string, current: string | number): CellCommit {
  if (draft.trim() === "") {
    return String(current).trim() === "" ? { kind: "none" } : { kind: "clear" };
  }
  const result = evaluateNumericInput(draft);
  if (result === null) return { kind: "revert" };
  const value = String(result);
  return value === String(current) ? { kind: "none" } : { kind: "value", value };
}

/** Getal groter dan nul uit celtekst, anders `null` (niet overnemen). */
export function positiveOrNull(raw: string): number | null {
  const n = Number(raw);
  return raw.trim() !== "" && Number.isFinite(n) && n > 0 ? n : null;
}
