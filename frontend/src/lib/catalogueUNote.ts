/**
 * Melding catalogus-U (besluit planner msg_7fe52b0a2763, punt 3, O-2026-11-28-01).
 *
 * De constructiecatalogus heeft een VASTE U-waarde per opbouw. Die waarde wordt
 * in de warmteverliesberekening gebruikt (element.u_value) en komt NIET uit de
 * lagen. De Rc-calculator rekent wel uit de lagen (ISO 6946) en kan dus een
 * andere U tonen, bijvoorbeeld na een correctie van lambda in de
 * materialendatabase. De catalogus blijft zo; deze module levert de tekst en
 * de vergelijking voor app en rapport.
 */

import type { CatalogueEntry } from "./constructionCatalogue";
import { calculateRc, roundUValue } from "./rcCalculation";

/** Korte tekst voor app (lijst, picker) en rapport. */
export const CATALOGUE_U_NOTE =
  "De U-waarde in de catalogus is een vaste waarde en komt niet uit de lagen. " +
  "De Rc-calculator rekent uit de lagen (NEN-EN-ISO 6946) en kan daarvan afwijken.";

/**
 * Afwijking waarboven we een verschil melden [W/(m2.K)]. De catalogus-U staat op
 * 2 decimalen; een verschil kleiner dan een halve eenheid daarvan is afronding.
 */
export const CATALOGUE_U_TOLERANCE = 0.005;

/**
 * U uit de lagen van een catalogusopbouw, afgerond zoals elders in de app.
 * null als er geen lagen zijn of de berekening faalt (onbekend materiaal).
 */
export function catalogueLayerU(
  entry: Pick<CatalogueEntry, "layers" | "verticalPosition" | "boundaryType">,
): number | null {
  if (!entry.layers || entry.layers.length === 0) return null;
  try {
    const u = calculateRc(entry.layers, entry.verticalPosition, entry.boundaryType).uValue;
    return Number.isFinite(u) ? roundUValue(u) : null;
  } catch {
    return null;
  }
}

/** True als de vaste catalogus-U afwijkt van de U uit de lagen. */
export function uDiffers(fixedU: number, layerU: number | null): boolean {
  return layerU != null && Math.abs(fixedU - layerU) >= CATALOGUE_U_TOLERANCE;
}
