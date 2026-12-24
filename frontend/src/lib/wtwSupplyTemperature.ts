import type { FrostProtectionType, VentilationConfig } from "../types/project";
import { FROST_PROTECTION_SUPPLY_TEMP } from "./constants";

/** Units die kunnen dichtvriezen, en onbekende vorstbeveiliging. */
const CAN_FREEZE: ReadonlySet<FrostProtectionType> = new Set<FrostProtectionType>([
  "unknown",
  "central_reduced_speed",
  "decentral_reduced_speed",
]);

/**
 * Deel van het WTW-rendement dat meetelt.
 * ISSO 51 bijlage C, opmerking 1 (p. 85): 0,75 als de unit kan dichtvriezen of
 * de vorstbeveiliging onbekend is. ISSO 53 par. 4.7.3 (p. 51-53): dan 0.
 */
export function wtwEfficiencyFraction(
  frost: FrostProtectionType | null | undefined,
  norm: "isso51" | "isso53",
): number {
  if (!CAN_FREEZE.has(frost ?? "unknown")) return 1;
  return norm === "isso53" ? 0 : 0.75;
}

/** Toevoertemperatuur na de WTW zoals de rekenkern die bepaalt, zonder handmatige waarde. */
export function wtwSupplyTemperature(
  ventilation: VentilationConfig,
  thetaE: number,
  thetaI: number,
  norm: "isso51" | "isso53",
): number {
  if (norm === "isso51" && ventilation.has_preheating) {
    return ventilation.preheating_temperature ?? 5;
  }
  const frost = ventilation.frost_protection ?? "unknown";
  const efficiency = ventilation.heat_recovery_efficiency;
  if (efficiency == null) {
    return norm === "isso53" ? thetaE : (FROST_PROTECTION_SUPPLY_TEMP[frost] ?? 10);
  }
  return thetaE + wtwEfficiencyFraction(frost, norm) * efficiency * (thetaI - thetaE);
}
