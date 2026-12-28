/**
 * Lambda per IFC-materiaalnaam voor het IFC-scherm: eerst de keuze van de
 * gebruiker, dan een stellige koppeling uit `ifcMaterialMatcher` (exact of
 * trefwoord). Een heuristische of ontbrekende koppeling telt als onbekend en
 * blokkeert in de kern tot de gebruiker kiest (besluit d, 28-12-2026).
 */
import { matchIfcMaterial } from "../ifcMaterialMatcher";
import { getMaterialById } from "../materialsDatabase";
import type { MateriaalKeuze } from "../../store/ifc3dStore";

export interface MateriaalHerkomst {
  lambda: number | null;
  /** Database-id als de lambda uit de database komt. */
  materiaalId: string | null;
  bron: "keuze" | "eigen" | "koppeling" | "onbekend";
  /** Toelichting voor het scherm en het rapport. */
  omschrijving: string;
}

export function materiaalHerkomst(ifcNaam: string, keuzes: Readonly<Record<string, MateriaalKeuze>>): MateriaalHerkomst {
  const keuze = keuzes[ifcNaam];
  if (keuze) {
    if (keuze.materiaalId) {
      const m = getMaterialById(keuze.materiaalId);
      return { lambda: keuze.lambda, materiaalId: keuze.materiaalId, bron: "keuze", omschrijving: m ? `gekozen: ${m.name}` : `gekozen: ${keuze.materiaalId}` };
    }
    return { lambda: keuze.lambda, materiaalId: null, bron: "eigen", omschrijving: "eigen λ" };
  }
  const match = matchIfcMaterial(ifcNaam);
  if ((match.confidence === "exact" || match.confidence === "keyword") && match.material?.lambda != null) {
    return { lambda: match.material.lambda, materiaalId: match.material.id, bron: "koppeling", omschrijving: `automatisch gekoppeld aan ${match.material.name} (${match.confidence === "exact" ? "naam gelijk" : "trefwoord"})` };
  }
  const hint = match.material && match.confidence === "heuristic" ? `; mogelijk ${match.material.name}, bevestig de keuze` : "";
  return { lambda: null, materiaalId: null, bron: "onbekend", omschrijving: `geen stellige koppeling${hint}` };
}

/** Voorstel voor de keuzelijst bij een onbekend materiaal (heuristische koppeling). */
export function materiaalVoorstel(ifcNaam: string): string | null {
  const match = matchIfcMaterial(ifcNaam);
  return match.material?.id ?? null;
}
