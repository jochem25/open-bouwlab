/**
 * Contract van het IFC-pad van de 3D-warmtekern (`crates/thermal3d-core/src/ifc.rs`).
 * Maten in mm, z omhoog; lambda in W/(m·K). Indicatief: niet normatief gevalideerd.
 */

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

/** Celvelden van het IFC-rooster, index (k * ny + j) * nx + i. */
export interface IfcCellen {
  materiaal: Int32Array;
  element: Int32Array;
  lucht: Uint8Array;
}
