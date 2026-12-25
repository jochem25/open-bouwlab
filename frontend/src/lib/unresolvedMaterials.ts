/**
 * Lagen waarvan de warmteweerstand niet bekend is: geen databasemateriaal en
 * geen meegeleverde lambda. `calculateRc` telt zo'n laag als R = 0, dus elke
 * U-waarde die ervan afhangt is fout. De berekening wordt daarom geblokkeerd
 * tot het materiaal gekozen is.
 */
import type { ProjectConstruction } from "../components/modeller/types";
import { getProjectConstructionUValue } from "../components/modeller/projectConstructionUtils";
import type { Project } from "../types";
import { getMaterialById } from "./materialsDatabase";

type Layer = ProjectConstruction["layers"][number];

export function isUnresolvedLayer(layer: Layer): boolean {
  if (getMaterialById(layer.materialId)) return false;
  return !(layer.lambdaOverride !== undefined && layer.lambdaOverride > 0);
}

export interface UnresolvedMaterial {
  /** Materiaalnaam zoals in het model (lowercase), of "" zonder naam. */
  name: string;
  /** Betrokken vlakken in het project. */
  surfaces: number;
}

/**
 * Onbekende materialen die de uitkomst raken. Een vlak waarvan de gebruiker de
 * U-waarde zelf heeft ingevuld hangt niet meer van de lagen af en telt niet mee.
 */
export function findUnresolvedMaterials(
  rooms: Project["rooms"],
  projectConstructions: ProjectConstruction[],
): UnresolvedMaterial[] {
  const byPc = new Map<string, { names: Set<string>; uValue: number }>();
  for (const pc of projectConstructions) {
    const names = new Set(pc.layers.filter(isUnresolvedLayer).map((l) => l.materialId));
    if (names.size > 0) byPc.set(pc.id, { names, uValue: getProjectConstructionUValue(pc) });
  }
  const surfaces = new Map<string, number>();
  for (const room of rooms) {
    for (const ce of room.constructions) {
      const pc = ce.project_construction_id ? byPc.get(ce.project_construction_id) : undefined;
      if (!pc || !(ce.area > 0)) continue;
      const manualU = ce.u_value > 0 && Math.abs(ce.u_value - pc.uValue) > 0.0005;
      if (manualU) continue;
      for (const name of pc.names) surfaces.set(name, (surfaces.get(name) ?? 0) + 1);
    }
  }
  return [...surfaces]
    .map(([name, n]) => ({ name, surfaces: n }))
    .sort((a, b) => b.surfaces - a.surfaces || a.name.localeCompare(b.name));
}

const MAX_NAMES = 5;

/** Foutmelding voor de geblokkeerde berekening, of null als alles bekend is. */
export function unresolvedMaterialsError(unresolved: UnresolvedMaterial[]): string | null {
  if (unresolved.length === 0) return null;
  const names = unresolved
    .slice(0, MAX_NAMES)
    .map((u) => `${u.name || "(laag zonder materiaal)"} (${u.surfaces} vlakken)`)
    .join(", ");
  const rest = unresolved.length > MAX_NAMES ? ` en ${unresolved.length - MAX_NAMES} meer` : "";
  return (
    `Berekening geblokkeerd: materiaal nog te bepalen voor ${names}${rest}. ` +
    "Kies bij Constructies een materiaal of vul een λ in."
  );
}
