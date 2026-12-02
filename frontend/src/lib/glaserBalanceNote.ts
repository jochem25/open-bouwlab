/**
 * Uitleg bij het verschil tussen de Glaser-toets en de jaarlijkse vochtbalans.
 *
 * Besluit Jochem 02-12-2026 (O-2026-11-28-01 vervolg 4, punt 2): geen
 * tegenstrijdig signaal zonder uitleg. Glaser is een stationaire toets op een
 * extreme maand (ontwerpcondities, bv. θe = -10 °C / 80 %) die doet alsof die
 * maand het hele jaar aanhoudt. De maandelijkse jaarbalans (NEN-EN-ISO 13788)
 * rekent met het maandklimaat inclusief uitdrogen en bepaalt of vocht zich
 * ophoopt. Deze module levert de tekst voor scherm (RcCalculator, RcCompare)
 * en Rc-rapport, zodat beide hetzelfde zeggen.
 */

import type { YearlyMoistureResult } from "./yearlyMoistureCalculation";

/**
 * Grens waaronder opgehoopt vocht als "geen vocht" geldt [g/m²]; gelijk aan de
 * drempel in `yearlyMoistureCalculation.ts` en de badge in de Rc-calculator.
 */
export const MOISTURE_PRESENT_THRESHOLD_G_M2 = 0.1;

/** Hoe Glaser en jaarbalans zich tot elkaar verhouden. */
export type GlaserBalanceRelation =
  /** Glaser condensatie, jaarbalans geen ophoping: schijnbare tegenspraak. */
  | "glaser-only"
  /** Glaser condensatie, jaarbalans tijdelijk vocht dat uitdroogt. */
  | "glaser-balance-dries"
  /** Glaser condensatie, jaarbalans schimmelrisico / ophoping. */
  | "both-risk"
  /** Glaser geen condensatie, jaarbalans wel vocht. */
  | "balance-only"
  /** Beide geen condensatie / vocht. */
  | "both-dry"
  /** Geen jaarbalans (grenst niet aan buitenlucht). */
  | "no-balance";

export interface GlaserBalanceNote {
  relation: GlaserBalanceRelation;
  /** Korte badgetekst voor de Glaser-kop. */
  badge: string;
  /** Toon van de badge: rood alleen als de jaarbalans het risico bevestigt. */
  tone: "bad" | "warn" | "ok";
  /** Uitleg (platte tekst, zonder HTML). */
  text: string;
}

/** Vaste uitleg wat Glaser is; begint elke toelichting. */
export function glaserMethodSentence(thetaE: number, rhE: number): string {
  return (
    `Glaser is een stationaire toets op een extreme maand (ontwerpconditie θe = ${thetaE} °C, ` +
    `RV buiten ${rhE} %), alsof die maand het hele jaar aanhoudt. De maandelijkse jaarbalans ` +
    "(NEN-EN-ISO 13788) rekent met het klimaat per maand, inclusief uitdrogen, en bepaalt of " +
    "er vocht ophoopt."
  );
}

/**
 * Toelichting bij de Glaser-uitkomst in samenhang met de jaarbalans.
 *
 * @param hasGlaserCondensation uitkomst Glaser (`GlaserResult.hasCondensation`)
 * @param moisture jaarbalans, of null als die niet van toepassing is
 */
export function glaserBalanceNote(
  hasGlaserCondensation: boolean,
  moisture: YearlyMoistureResult | null,
  thetaE: number,
  rhE: number,
): GlaserBalanceNote {
  const base = glaserMethodSentence(thetaE, rhE);

  if (!moisture) {
    return hasGlaserCondensation
      ? {
          relation: "no-balance",
          badge: "Condensatie (stationair)",
          tone: "warn",
          text:
            `${base} Voor dit grenstype is geen jaarbalans van toepassing (geen buitenlucht ` +
            "aan de koude zijde); de Glaser-uitkomst is hier alleen een indicatie.",
        }
      : {
          relation: "no-balance",
          badge: "Geen condensatie",
          tone: "ok",
          text:
            `${base} Voor dit grenstype is geen jaarbalans van toepassing (geen buitenlucht ` +
            "aan de koude zijde).",
        };
  }

  const wet = moisture.maxMa > MOISTURE_PRESENT_THRESHOLD_G_M2;
  const maxMa = moisture.maxMa.toFixed(1);
  // Uitdrogen volgt uit driesOut, niet uit het aantal natte dagen (review vervolg 4).
  const dryingText = moisture.driesOut
    ? "dat binnen een jaar volledig uitdroogt"
    : "dat niet volledig uitdroogt (ophoping over de jaren)";
  // hasRisk = vocht langer dan de schimmeldrempel (yearlyMoistureCalculation.ts).
  const riskText = `${moisture.wetDays} dagen vocht, schimmelrisico`;

  if (hasGlaserCondensation) {
    if (moisture.hasRisk) {
      return {
        relation: "both-risk",
        badge: "Condensatierisico",
        tone: "bad",
        text:
          `${base} Beide wijzen dezelfde kant op: de jaarbalans toont vocht (max ${maxMa} g/m², ` +
          `${riskText}) ${dryingText}. De jaarbalans is bepalend.`,
      };
    }
    if (wet) {
      return {
        relation: "glaser-balance-dries",
        badge: "Condensatie (stationair)",
        tone: "warn",
        text:
          `${base} De jaarbalans is bepalend: vocht (max ${maxMa} g/m²) ${dryingText}, ` +
          "zonder schimmelrisico.",
      };
    }
    return {
      relation: "glaser-only",
      badge: "Condensatie (stationair)",
      tone: "warn",
      text:
        `${base} Geen tegenstrijdigheid: de condensatie hierboven ontstaat alleen bij die ` +
        "extreme, aanhoudende conditie. De jaarbalans is bepalend en geeft geen vochtophoping.",
    };
  }

  if (wet) {
    return {
      relation: "balance-only",
      badge: "Geen condensatie",
      tone: "ok",
      text:
        `${base} Glaser toont bij de ontwerpconditie geen condensatie, maar de jaarbalans ` +
        `(bepalend, ander binnenklimaat per maand) wel vocht: max ${maxMa} g/m² ${dryingText}` +
        (moisture.hasRisk ? `, ${riskText}.` : "."),
    };
  }

  return {
    relation: "both-dry",
    badge: "Geen condensatie",
    tone: "ok",
    text: `${base} Beide geven geen condensatie of vochtophoping.`,
  };
}
