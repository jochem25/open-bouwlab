/**
 * Zaagplan — typen voor de 1D- (latten, balken, profielen) en 2D-module (platen).
 *
 * Eenheden: mm; oppervlakten in mm². Een onderdeel hoort bij een voorraad via
 * `materiaal` (= `ZaagVoorraad.naam`, hoofdletterongevoelig, getrimd). De
 * rekenkern (`lib/zaagplan/`) is puur en kent geen store; deze typen zijn ook
 * het opslagformaat van `store/zaagplanStore.ts` en van het JSON-bestand.
 */

export type ZaagModus = "1d" | "2d";

/** Voorraadmaat: staaf (1D, `breedte` null) of plaat (2D). `aantal` null = onbeperkt. */
export interface ZaagVoorraad {
  id: string;
  naam: string;
  lengte: number;
  breedte: number | null;
  aantal: number | null;
}

/** Te zagen onderdeel; `aantal` exemplaren. `nerf` = nerfrichting vast (alleen 2D). */
export interface ZaagOnderdeel {
  id: string;
  naam: string;
  lengte: number;
  breedte: number | null;
  aantal: number;
  materiaal: string;
  nerf: boolean;
}

export interface ZaagInstellingen {
  /** Zaagsnede in mm, verlies tussen twee stukken (niet aan de rand). */
  kerf: number;
  /** Maximaal aantal delen waarin een te lang onderdeel gesplitst mag worden; 1 = niet splitsen. */
  maxDelen: number;
  /** Extra lengte per verbinding bij splitsen (overlap/las), mm. */
  overlap: number;
  /** 2D: nerfrichting afdwingen voor onderdelen met `nerf: true`. */
  nerfAan: boolean;
}

/** Eén exemplaar van een onderdeel (na uitklappen van `aantal` en eventueel splitsen). */
export interface ZaagStuk {
  id: string;
  onderdeelId: string;
  naam: string;
  materiaal: string;
  /** Eigen maat (ongedraaid). 1D: `breedte` 0. */
  lengte: number;
  breedte: number;
  nerf: boolean;
  /** Gevuld wanneer dit een deel is van een gesplitst onderdeel. */
  deel?: { index: number; totaal: number; origineleLengte: number };
}

/** Geplaatst stuk. Effectieve maat op de staaf/plaat: gedraaid ? breedte×lengte : lengte×breedte. */
export interface ZaagPlaatsing extends ZaagStuk {
  nummer: number;
  x: number;
  y: number;
  gedraaid: boolean;
}

/** Eén gebruikte staaf (1D) of plaat (2D). */
export interface ZaagStaaf {
  id: string;
  voorraadId: string;
  naam: string;
  lengte: number;
  /** 1D: 0. */
  breedte: number;
  stukken: ZaagPlaatsing[];
}

export interface ZaagNietGeplaatst {
  stuk: ZaagStuk;
  reden: string;
}

export interface ZaagSamenvatting {
  aantalStaven: number;
  aantalStukken: number;
  /** Som van de gebruikte voorraad: mm (1D) of mm² (2D). */
  totaalVoorraad: number;
  /** Netto som van de geplaatste stukken: mm of mm². */
  totaalNetto: number;
  /** Verlies inclusief zaagsneden: totaalVoorraad − totaalNetto. */
  afval: number;
  afvalPct: number;
  benuttingPct: number;
  nietGeplaatst: number;
  rekentijdMs: number;
  /**
   * 1D: ondergrens voor het aantal staven (alle materialen met één onbeperkte
   * voorraadlengte: ceil(Σ(l+kerf)/(L+kerf))). null als niet te bepalen.
   */
  ondergrens: number | null;
  /** Waar: het aantal staven is gelijk aan de ondergrens, dus bewezen minimaal. */
  optimaalBewezen: boolean;
}

export interface ZaagResultaat {
  modus: ZaagModus;
  instellingen: ZaagInstellingen;
  staven: ZaagStaaf[];
  nietGeplaatst: ZaagNietGeplaatst[];
  samenvatting: ZaagSamenvatting;
  /** Meldingen voor de gebruiker (splitsingen, te weinig voorraad, ...). */
  meldingen: string[];
  /** Naam van de gekozen strategie (voor Help > Verificatie en debuggen). */
  strategie: string;
}

export interface ZaagInvoer {
  modus: ZaagModus;
  voorraad: ZaagVoorraad[];
  onderdelen: ZaagOnderdeel[];
  instellingen: ZaagInstellingen;
}
