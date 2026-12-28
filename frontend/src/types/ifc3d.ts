/**
 * Contract van het IFC-pad van de 3D-warmtekern (`crates/thermal3d-core/src/ifc.rs`).
 * Maten in mm, z omhoog; lambda in W/(m·K). Indicatief: niet normatief gevalideerd.
 */
import type { T2dUitvoer } from "./thermal2d";

export type IfcSoort = "wand" | "vloer" | "dak" | "kolom" | "balk" | "overig" | "ruimte" | "opening_gevuld";

export interface IfcLaag {
  naam: string;
  /** [mm]; 0 (folie) telt niet mee. */
  dikte: number;
  /** Index in `IfcInvoer.materialen`; null = geen materiaal gekoppeld. */
  materiaal: number | null;
}

export interface IfcLagenset {
  /** Dikte-as 0/1/2; null = afleiden (wand: dunste horizontale maat, vloer/dak: z). */
  as_index: number | null;
  /** true = eerste laag aan de lage kant; null = afleiden (eerste laag het verst van het binnenpunt). */
  lage_kant_eerst: boolean | null;
  /** Door de gebruiker omgedraaid: de kern keert de (ook afgeleide) richting om. */
  omgedraaid: boolean;
  lagen: IfcLaag[];
}

export interface IfcElementInvoer {
  id: string;
  naam: string;
  soort: IfcSoort;
  /** x, y, z, x, y, z, ... [mm]. */
  posities: number[];
  indices: number[];
  lagenset: IfcLagenset | null;
  materiaal: number | null;
  /** NetVolume uit het IFC [mm3]. */
  qto_volume: number | null;
  uitgesloten: boolean;
}

export interface IfcMateriaalInvoer {
  naam: string;
  lambda: number | null;
}

export interface IfcRasterInstelling {
  min_cel: number;
  max_cel: number;
  groei: number;
  min_aantal: number;
  verfijning: number;
}

export interface IfcInvoer {
  kubus_min: [number, number, number];
  kubus_max: [number, number, number];
  binnenpunt?: [number, number, number] | null;
  elementen: IfcElementInvoer[];
  materialen: IfcMateriaalInvoer[];
  raster?: IfcRasterInstelling;
  /** Expliciete roosterlijnen; gaat voor `raster`. */
  lijnen?: [number[], number[], number[]] | null;
  /** Kieren tot en met deze maat worden gesloten [mm] (standaard 5). */
  kier_mm?: number;
  overlap_fractie?: number;
  volume_fractie?: number;
  lagen_tolerantie_mm?: number;
}

export type Ernst = "blokkerend" | "waarschuwing" | "info";

export interface Bevinding {
  ernst: Ernst;
  code: string;
  tekst: string;
  plaats?: [number, number, number] | null;
  element?: number | null;
  materiaal?: string | null;
  waarde?: number | null;
}

export interface LaagVerslag {
  naam: string;
  dikte: number;
  materiaal: number | null;
  cellen: number;
}

export interface ElementVerslag {
  index: number;
  id: string;
  naam: string;
  soort: IfcSoort;
  cellen: number;
  overlap_verloren: number;
  mesh_volume: number;
  cel_volume: number;
  geheel_in_kubus: boolean;
  mesh_gesloten: boolean;
  qto_volume: number | null;
  controles: string[];
  lagen_as: number | null;
  lage_kant_eerst: boolean | null;
  lagen: LaagVerslag[];
  mesh_dikte: number | null;
}

export interface LuchtgebiedVerslag {
  klasse: number;
  cellen: number;
  in_ruimte: number;
  raakt_rand: boolean;
  min: [number, number, number];
  max: [number, number, number];
  lambda_eq: number | null;
}

export interface MateriaalVerslag {
  naam: string;
  lambda: number | null;
  cellen: number;
}

export interface IfcVerslag {
  x: number[];
  y: number[];
  z: number[];
  cellen_totaal: number;
  cellen_materiaal: number;
  randvlakken: number;
  randvlakken_per_klasse: number[];
  blokkerend: boolean;
  elementen: ElementVerslag[];
  luchtgebieden: LuchtgebiedVerslag[];
  materialen: MateriaalVerslag[];
  bevindingen: Bevinding[];
}

/** Luchtklassen per cel (`LUCHT_*` in ifc.rs). */
export const LUCHT = {
  materiaal: 0,
  binnen: 1,
  buiten: 2,
  holte: 3,
  opening: 4,
  onbepaald: 5,
  kier: 6,
} as const;

/** Randklassen, in de volgorde van `RAND_NAMEN` in ifc.rs. */
export const RAND_KLASSEN = [
  "binnen_wand",
  "binnen_vloer",
  "binnen_plafond",
  "buiten_wand",
  "buiten_boven",
  "buiten_onder",
] as const;
export type RandKlasse = (typeof RAND_KLASSEN)[number];

/** Plak uit het rooster (`Snede2d` in ifc.rs): h en v zijn de assen van de snede, cellen j * nh + i. */
export interface Snede2d {
  as_index: 0 | 1 | 2;
  /** Celmidden van de gekozen plak [mm]. */
  plaats: number;
  h_as: 0 | 1 | 2;
  v_as: 0 | 1 | 2;
  h: number[];
  v: number[];
  /** Lambda per cel; 0 = geen materiaal. */
  lambda: number[];
  cel_materiaal: number[];
  cel_element: number[];
  cel_lucht: number[];
  /** Randzijden: cel, zijde (0 links, 1 rechts, 2 onder, 3 boven), randklasse. */
  vlakken: { cel: number; zijde: number; rand: number }[];
  /** Randvlakken loodrecht op de snede-as die in 2D wegvallen (binnen- of buitenlucht boven of onder de plak). */
  randen_loodrecht: number;
}

/** Rand per randklasse voor de 2D-snede (`thermal2d_core::RoosterRand`). */
export interface SnedeRand {
  naam: string;
  soort: RandSoort2d;
  rs?: number;
}

export type RandSoort2d = "binnen" | "buiten" | "adiabatisch";

/** Invoer van `t3d_ifc_snede_bereken` (`SnedeInvoer` in ifc.rs). */
export interface SnedeInvoer {
  as_index: 0 | 1 | 2;
  plaats: number;
  t_binnen: number;
  t_buiten: number;
  /** Een rand per randklasse, volgorde `RAND_KLASSEN`. */
  randen: SnedeRand[];
  delen_1d?: { naam: string; u: number; lengte: number }[];
  meetpunten?: { naam: string; x: number; y: number }[];
  /** Elke cel van de plak in dit aantal delen per richting splitsen (1–8). */
  verfijning?: number;
}

export interface SnedeResultaat {
  snede: Snede2d;
  uitvoer: T2dUitvoer;
}

/** Celvelden van het IFC-rooster, index (k * ny + j) * nx + i. */
export interface IfcCellen {
  materiaal: Int32Array;
  element: Int32Array;
  lucht: Uint8Array;
}
