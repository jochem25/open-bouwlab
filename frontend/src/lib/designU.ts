/**
 * Ontwerp-U uit het model naast de U uit de lagen.
 *
 * De berekening gebruikt altijd de U uit de lagen (of de handmatige waarde). De
 * ontwerp-U uit het IFC (`KBA_Bouwfysica`, `Pset_*Common`) staat ernaast en
 * dient als toets: wijkt hij meer dan 10 % af, dan volgt een melding.
 */
import { calculateRc } from "./rcCalculation";
import { catalogEntryToProjectConstruction, type CatalogEntry } from "./thermalImport";
import { isUnresolvedLayer } from "./unresolvedMaterials";

/** Toegestane afwijking ten opzichte van de ontwerp-U. */
export const DESIGN_U_TOLERANCE = 0.1;

/** Ontwerp-U van een opbouw; spiegel van Rust `DesignUValue`. */
export interface DesignUValue {
  u_value: number;
  /** Veld in het model, leeg als de bron het niet noemt. */
  source: string;
  surface_count: number;
}

export interface DesignUDifference {
  description: string;
  uCalculated: number;
  design: DesignUValue;
  /** Afwijking ten opzichte van de ontwerp-U: 0,25 is 25 % hoger. */
  deviation: number;
}

/** U uit de lagen, afgerond zoals de import hem overneemt; null zonder (volledige) opbouw. */
export function catalogEntryUValue(entry: CatalogEntry): number | null {
  const pc = catalogEntryToProjectConstruction(entry);
  if (pc.layers.length === 0 || pc.layers.some(isUnresolvedLayer)) return null;
  const { uValue } = calculateRc(pc.layers, pc.verticalPosition);
  return uValue > 0 ? Math.round(uValue * 1000) / 1000 : null;
}

/** De ontwerpwaarden die meer dan de tolerantie van `uCalculated` afwijken. */
export function designUDifferences(
  description: string,
  uCalculated: number | null,
  designValues: DesignUValue[] | undefined,
): DesignUDifference[] {
  if (uCalculated == null || !(uCalculated > 0)) return [];
  return (designValues ?? [])
    .filter((design) => design.u_value > 0)
    .map((design) => ({
      description,
      uCalculated,
      design,
      deviation: (uCalculated - design.u_value) / design.u_value,
    }))
    .filter((d) => Math.abs(d.deviation) > DESIGN_U_TOLERANCE + 1e-9);
}

/** Alle afwijkingen in een catalogus, vóór overname. `userUValues` gaat voor op de lagen. */
export function catalogDesignUDifferences(
  catalog: CatalogEntry[],
  userUValues?: ReadonlyMap<string, number>,
): DesignUDifference[] {
  return catalog.flatMap((e) =>
    designUDifferences(
      e.description,
      userUValues?.get(e.id) ?? catalogEntryUValue(e),
      e.design_u_values,
    ),
  );
}

const fmtU = (n: number): string =>
  n.toLocaleString("nl-NL", { minimumFractionDigits: 2, maximumFractionDigits: 3 });

export function designUText(d: DesignUDifference): string {
  const pct = Math.round(Math.abs(d.deviation) * 100);
  const source = d.design.source ? `, ${d.design.source}` : "";
  return (
    `${d.description}: berekende U ${fmtU(d.uCalculated)} is ${pct} % ` +
    `${d.deviation > 0 ? "hoger" : "lager"} dan de ontwerp-U ${fmtU(d.design.u_value)} uit het model ` +
    `(${d.design.surface_count} vlakken${source})`
  );
}
