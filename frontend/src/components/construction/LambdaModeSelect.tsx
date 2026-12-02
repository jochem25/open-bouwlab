/**
 * Keuze per laag voor de rekenwaarde lambda: automatisch (grenstype-regel,
 * standaard), nat (lambda_nat) of droog (lambda). Besluit Jochem 02-12-2026,
 * msg_49309d90d4ca punt 5. De regel zelf staat in `lib/layerLambda.ts`.
 */

import {
  LAMBDA_MODES,
  LAMBDA_MODE_LABELS,
  type LambdaCondition,
  type LambdaMode,
} from "../../lib/layerLambda";

/** Korte weergave van de gebruikte rekenwaarde. */
export const LAMBDA_CONDITION_LABELS: Record<LambdaCondition, string> = {
  binnen: "droog",
  buiten: "nat",
  "buiten-zonder-nat": "droog (geen nat)",
  override: "eigen λ",
  "handmatig-nat": "nat (handmatig)",
  "handmatig-droog": "droog (handmatig)",
};

const SELECT_BASE_CLASS =
  "rounded border bg-transparent px-1 py-0.5 text-xs focus:border-primary focus:outline-none";
const SELECT_AUTO_CLASS = "border-[var(--oaec-border)] text-on-surface-secondary";
const SELECT_MANUAL_CLASS = "border-[var(--theme-accent)] text-[var(--theme-accent)]";
const SELECT_WARNING_CLASS = "border-amber-500 text-amber-600";

interface LambdaModeSelectProps {
  value: LambdaMode | undefined;
  /** Gebruikte rekenwaarde na de keuze (uit calculateRc). */
  condition?: LambdaCondition;
  /** True als handmatig droog de regel (lambda_nat) overrulet. */
  warning?: boolean;
  onChange: (mode: LambdaMode) => void;
  disabled?: boolean;
}

export function LambdaModeSelect({
  value,
  condition,
  warning = false,
  onChange,
  disabled = false,
}: LambdaModeSelectProps) {
  const mode = value ?? "auto";
  const used = condition ? LAMBDA_CONDITION_LABELS[condition] : undefined;
  const title =
    (used ? `Gerekend: ${used}. ` : "") +
    "Automatisch = volgens grenstype (buiten, grond, water, onverwarmd: lagen buiten de " +
    "isolatie nat). Nat/droog = handmatig, wordt in uitvoer en rapport gemeld." +
    (warning ? " Waarschuwing: handmatig droog waar automatisch nat geldt." : "");
  return (
    <div className="flex flex-col items-end">
      <select
        value={mode}
        onChange={(e) => onChange(e.target.value as LambdaMode)}
        disabled={disabled}
        title={title}
        aria-label="Rekenwaarde lambda: automatisch, nat of droog"
        data-testid="lambda-mode-select"
        className={`${SELECT_BASE_CLASS} ${
          warning ? SELECT_WARNING_CLASS : mode === "auto" ? SELECT_AUTO_CLASS : SELECT_MANUAL_CLASS
        }`}
      >
        {LAMBDA_MODES.map((m) => (
          <option key={m} value={m}>
            {LAMBDA_MODE_LABELS[m]}
          </option>
        ))}
      </select>
      {used && mode === "auto" && (
        <span className="text-[10px] text-on-surface-muted">{used}</span>
      )}
      {warning && <span className="text-[10px] text-amber-600">onderschatting</span>}
    </div>
  );
}
