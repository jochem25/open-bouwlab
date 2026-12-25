import { useTranslation } from "react-i18next";

import {
  bblRequirementFor,
  STANDARD_OCCUPANCY_DENSITIES,
  type BblFunctionKey,
  type OccupancyDensities,
} from "../../types/ventilation";
import { formatDecimals } from "../../lib/formatNumber";
import { NumberInputBare } from "../ui/NumberInputBare";

/** Invoer van m² per persoon, voor ruimten zonder ingevuld aantal personen. */
export function OccupancyDensityCard({
  functions,
  densities,
  onChange,
}: {
  functions: BblFunctionKey[];
  densities?: OccupancyDensities;
  onChange: (fn: BblFunctionKey, m2PerPerson: number | undefined) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="text-sm">
      <p className="mb-3 max-w-3xl text-on-surface-muted">
        {t("ventilation.occupancy.cardIntro")}
      </p>
      <div className="flex flex-wrap gap-x-8 gap-y-2">
        {functions.map((fn) => (
          <label key={fn} className="flex items-center gap-2">
            <span className="text-on-surface">{fn}</span>
            <NumberInputBare
              value={densities?.[fn] ?? ""}
              placeholder={String(STANDARD_OCCUPANCY_DENSITIES[fn] ?? "–")}
              onCommit={(text) => {
                const value = Number(text);
                onChange(fn, value > 0 ? value : undefined);
              }}
              className="w-16 rounded border border-primary/20 bg-surface px-1.5 py-1 text-right text-xs tabular-nums text-on-surface"
            />
            <span className="text-xs text-scaffold-gray">
              {t("ventilation.occupancy.densityUnit", {
                rate: formatDecimals(bblRequirementFor(fn).personDm3s ?? 0, 1),
              })}
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}
