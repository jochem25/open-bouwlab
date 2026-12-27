/**
 * Zaagplan — rekenkern (puur TypeScript, in de browser).
 *
 * `optimaliseer` kiest op `invoer.modus` de 1D- of 2D-kern. Zie
 * `optimize1d.ts` en `optimize2d.ts` voor de algoritmen, `controles.ts` voor
 * de invarianten en `handmatig.ts` voor het schuiven.
 */
import type { ZaagInvoer, ZaagResultaat } from "../../types/zaagplan";
import { optimaliseer1d } from "./optimize1d";
import { optimaliseer2d } from "./optimize2d";

export function optimaliseer(invoer: ZaagInvoer): ZaagResultaat {
  return invoer.modus === "2d" ? optimaliseer2d(invoer) : optimaliseer1d(invoer);
}

export { optimaliseer1d } from "./optimize1d";
export { optimaliseer2d } from "./optimize2d";
export { controleerResultaat, zelfdeIndeling } from "./controles";
export { STANDAARD_INSTELLINGEN } from "./model";
