/**
 * Versie van de rekenregels achter een opgeslagen resultaat. Verhoog dit getal
 * bij elke wijziging in de rekenkern die uitkomsten verschuift.
 */
export const RESULT_REVISION = 1;

/** Hoort het opgeslagen resultaat bij oudere invoer of oudere rekenregels? */
export function storedResultIsStale(
  stale: boolean | undefined,
  revision: number | undefined,
): boolean {
  return stale === true || revision !== RESULT_REVISION;
}
