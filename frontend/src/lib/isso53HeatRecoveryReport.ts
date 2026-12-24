import type { Project } from "../types";
import { FROST_PROTECTION_LABELS } from "./constants";
import { wtwEfficiencyFraction } from "./wtwSupplyTemperature";

/** WTW, vorstbeveiliging en het deel van het rendement dat meetelt. */
export function buildHeatRecoveryBlocks(project: Project): Record<string, unknown>[] {
  const { ventilation } = project;
  if (!ventilation.has_heat_recovery) return [];
  const frost = ventilation.frost_protection ?? "unknown";
  const efficiency = ventilation.heat_recovery_efficiency;
  const counts = efficiency != null && wtwEfficiencyFraction(frost, "isso53") > 0;
  const rows = [
    [
      "WTW rendement (η_hr)",
      efficiency != null ? `${(efficiency * 100).toFixed(0)}%` : "niet ingevuld",
    ],
    ["WTW vorstbeveiliging", FROST_PROTECTION_LABELS[frost] ?? "Onbekend"],
    ventilation.supply_temperature != null
      ? ["Toevoertemperatuur (opgegeven)", `${ventilation.supply_temperature} °C`]
      : [
          "Rendement telt mee (ISSO 53 par. 4.7.3)",
          counts ? "Ja" : "Nee, toevoer op buitentemperatuur",
        ],
  ];
  const assumedEnthalpy =
    counts && ventilation.supply_temperature == null && frost.endsWith("enthalpy");
  return [
    { type: "spacer", height_mm: 4 },
    {
      type: "table",
      title: "Warmteterugwinning",
      headers: ["Parameter", "Waarde"],
      rows,
    },
    ...(assumedEnthalpy
      ? [
          {
            type: "paragraph",
            text:
              "<i>Aanname: ISSO 53 (editie 2017) par. 4.7.3 noemt de " +
              "enthalpiewisselaar niet. Het volledige rendement is " +
              "aangehouden, naar analogie met ISSO 51 bijlage C.</i>",
          },
        ]
      : []),
  ];
}
