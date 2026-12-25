/**
 * Ψ_g-spacertabel: forfaitaire lineaire warmtedoorgangscoëfficiënt van de
 * beglazingsrand voor de samengestelde raam-U-waarde (U_w).
 *
 * Bron: NTA 8800:2025+C1:2026 bijlage L (normatief), kolom beglazing met
 * lage-emissiecoating:
 * - tabel L.1: afstandhouders van aluminium of (roestvast) staal;
 * - tabel L.2: thermisch verbeterde afstandhouders, Σ(d·λ) ≤ 0,007 W/K.
 *
 * Een fabrikantwaarde volgens NEN-EN-ISO 10077-2 kan lager zijn; die hoort in
 * de handmatige Ψ_g-invoer. Pure data + lookup, geen React, geen store.
 */

import type { FrameType, Spacer } from "../types/project";

/** Tabel L.1, beglazing met lage-emissiecoating [W/(m·K)]. */
const PSI_G_METAL_SPACER: Record<FrameType, number> = {
  wood_pvc: 0.08,
  metal_thermal_break: 0.11,
  metal_no_break: 0.05,
};

/** Tabel L.2, beglazing met lage-emissiecoating [W/(m·K)]. */
const PSI_G_IMPROVED_SPACER: Record<FrameType, number> = {
  wood_pvc: 0.06,
  metal_thermal_break: 0.08,
  metal_no_break: 0.04,
};

/** Ψ_g [W/(m·K)] per afstandhouder en kozijnmateriaal. */
export const SPACER_PSI_G: Record<Spacer, Record<FrameType, number>> = {
  aluminium: PSI_G_METAL_SPACER,
  stainless: PSI_G_METAL_SPACER,
  warm_edge_polymer: PSI_G_IMPROVED_SPACER,
  warm_edge_foam: PSI_G_IMPROVED_SPACER,
};

/** Kozijnmateriaal als het (in oudere bestanden) niet is vastgelegd. */
export const DEFAULT_FRAME_TYPE: FrameType = "wood_pvc";

/** Geordende lijst van kozijnmaterialen voor de keuzelijst. */
export const FRAME_TYPE_ORDER: readonly FrameType[] = [
  "wood_pvc",
  "metal_thermal_break",
  "metal_no_break",
];

/** Nederlandse labels voor het rapport. */
export const FRAME_TYPE_LABELS_NL: Record<FrameType, string> = {
  wood_pvc: "hout of kunststof",
  metal_thermal_break: "metaal, thermisch onderbroken",
  metal_no_break: "metaal, niet onderbroken",
};

/** Nederlandse labels voor de spacer-dropdown in de UI. */
export const SPACER_LABELS_NL: Record<Spacer, string> = {
  aluminium: "Aluminium",
  stainless: "RVS",
  warm_edge_polymer: "Warm edge — kunststof",
  warm_edge_foam: "Warm edge — schuim",
};

/** Geordende lijst van alle spacer-types — stabiele dropdown-volgorde. */
export const SPACER_ORDER: readonly Spacer[] = [
  "aluminium",
  "stainless",
  "warm_edge_polymer",
  "warm_edge_foam",
];

/**
 * Kozijnmateriaal uit de profielcatalogus. De metalen systemen in de
 * catalogus zijn thermisch onderbroken.
 */
export function frameTypeForMaterial(material: string): FrameType {
  return material === "aluminium" || material === "staal"
    ? "metal_thermal_break"
    : "wood_pvc";
}

/**
 * Tabel-Ψ_g voor een afstandhouder in een kozijnmateriaal [W/(m·K)].
 * `null` (volledig handmatige Ψ_g) → `undefined`.
 */
export function spacerPsiG(
  spacer: Spacer | null | undefined,
  frameType: FrameType | null | undefined = DEFAULT_FRAME_TYPE,
): number | undefined {
  if (spacer === null || spacer === undefined) return undefined;
  return SPACER_PSI_G[spacer][frameType ?? DEFAULT_FRAME_TYPE];
}
