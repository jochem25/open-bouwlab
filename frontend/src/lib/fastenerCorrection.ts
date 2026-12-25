/**
 * Toeslag voor bevestigingsmiddelen volgens NTA 8800:2025+C1:2026
 * par. 8.2.2.2.2.3 (ontleend aan NEN-EN-ISO 6946:2017 F.3.2).
 *
 * Berekent de toeslag ΔU_fa voor mechanische bevestigingsmiddelen
 * die door de isolatielaag gaan (spouwankers, schroeven, etc.).
 */

import type { FastenerConfig } from "./rcCalculation";

/** Correctiefactor α voor volledig doorsnijdend bevestigingsmiddel. */
const ALPHA_FULL = 0.8;

/**
 * Bereken de toeslag ΔU_fa voor bevestigingsmiddelen.
 *
 *   ΔU_fa = α_fa × (R_1/R_T)²                                      (8.11)
 *   α_fa  = (0,8 × d_fa/d_iso) × (n_fa × λ_fa × A_fa) / d_iso      (8.12)
 *
 * - volledig doorsnijdend (penetrationDepth ≥ insulationThickness): d_fa = d_iso
 * - Geen correctie bij λ_f < 1.0 W/(m·K) (kunststof bevestigingsmiddelen)
 *
 * @param config Bevestigingsmiddel configuratie
 * @param insulationThicknessMm Totale isolatielaagdikte [mm]
 * @param rInsulation R_1: weerstand van de doorbroken isolatielaag [m²·K/W]
 * @param rTotal R_T: totale weerstand zonder correctie, volgens (C.3) [m²·K/W]
 * @returns ΔU_fa [W/(m²·K)]; de 3 %-regel past `calculateRc` toe
 */
export function calculateFastenerCorrection(
  config: FastenerConfig,
  insulationThicknessMm: number,
  rInsulation: number,
  rTotal: number,
): number {
  // Geen correctie voor kunststof bevestigingsmiddelen
  if (config.lambdaFastener < 1.0) return 0;

  // Geen correctie als er geen bevestigingsmiddelen zijn
  if (config.countPerM2 <= 0 || config.crossSection <= 0) return 0;

  const d0 = insulationThicknessMm / 1000; // isolatiedikte [m]
  if (d0 <= 0 || rTotal <= 0) return 0;

  const d1 = config.penetrationDepth / 1000; // doorsnijdingsdiepte [m]

  // A_f in m² (invoer is mm²)
  const aF = config.crossSection / 1_000_000;

  // α: correctiefactor
  const alpha = d1 >= d0 ? ALPHA_FULL : ALPHA_FULL * (d1 / d0);

  const alphaFa = (alpha * (config.lambdaFastener * aF * config.countPerM2)) / d0;
  return alphaFa * (rInsulation / rTotal) ** 2;
}

/** Voorgedefinieerde bevestigingsmiddelmaterialen. */
export const FASTENER_MATERIALS = [
  { label: "Staal", lambdaFastener: 50 },
  { label: "RVS", lambdaFastener: 17 },
  { label: "Kunststof", lambdaFastener: 0.5 },
] as const;

/**
 * Bereken doorsnede-oppervlak uit diameter [mm].
 * A = π × (d/2)²
 */
export function diameterToCrossSection(diameterMm: number): number {
  return Math.PI * (diameterMm / 2) ** 2;
}
