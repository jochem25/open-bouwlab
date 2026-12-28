/**
 * Contract van de 3D-warmtekern (`crates/thermal3d-core`), zie
 * `schemas/v1/thermal3d-invoer.schema.json` en `thermal3d-uitvoer.schema.json`.
 * Maten in mm; x, y, z vormen een rechtshandig stelsel met z omhoog.
 * Indicatief: niet normatief gevalideerd (ISO 10211 niet in bezit).
 */

export interface T3dBlok {
  naam: string;
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
  /** Warmtegeleiding [W/(m·K)]; 0 = uitsparing (haalt eerder gelegd materiaal weg). */
  lambda: number;
}

export interface T3dOmgeving {
  naam: string;
  /** Luchttemperatuur [°C]. */
  t: number;
}

/** Rechthoek evenwijdig aan een assenvlak (precies een van de drie maten is 0). */
export interface T3dRand {
  naam: string;
  /** Naam van de omgeving; null = adiabatisch. */
  omgeving: string | null;
  x1: number;
  y1: number;
  z1: number;
  x2: number;
  y2: number;
  z2: number;
  /** Overgangsweerstand [m²·K/W]; verplicht bij een omgeving. */
  rs?: number | null;
}

export interface T3dDeelVlak {
  naam: string;
  /** [W/(m²·K)] */
  u: number;
  /** [m²] */
  oppervlak: number;
}

export interface T3dDeelLijn {
  naam: string;
  /** [W/(m·K)] */
  psi: number;
  /** [mm] */
  lengte: number;
}

export interface T3dMeetpunt {
  naam: string;
  x: number;
  y: number;
  z: number;
}

export interface T3dRaster {
  min_cel?: number;
  max_cel?: number;
  groei?: number;
  min_aantal?: number;
  verfijning?: number;
}

export interface T3dInvoer {
  omgevingen: T3dOmgeving[];
  /** Omgeving voor Tsi,min en fRsi; standaard de warmste. */
  binnen?: string | null;
  /** Standaard de koudste. */
  buiten?: string | null;
  blokken: T3dBlok[];
  randen: T3dRand[];
  delen_vlak?: T3dDeelVlak[];
  delen_lijn?: T3dDeelLijn[];
  meetpunten?: T3dMeetpunt[];
  raster?: T3dRaster;
  /** Reken ook met een twee keer zo fijn rooster en rapporteer het verschil. */
  controle_verfijning?: boolean;
}

export interface T3dPunt {
  naam: string;
  x: number;
  y: number;
  z: number;
  t: number;
}

export interface T3dRandResultaat {
  naam: string;
  omgeving: string | null;
  /** [m²] op de omtrek. */
  oppervlak: number;
  /** [W], positief het detail in. */
  warmtestroom: number;
  t_min: number;
  t_max: number;
}

export interface T3dOmgevingResultaat {
  naam: string;
  t: number;
  oppervlak: number;
  /** [W], positief van omgeving naar detail. */
  warmtestroom: number;
  t_opp_min: T3dPunt | null;
  t_opp_max: T3dPunt | null;
}

export interface T3dRoosterInfo {
  x: number[];
  y: number[];
  z: number[];
  cellen_totaal: number;
}

export interface T3dOplosserinfo {
  /** Cellen met materiaal. */
  cellen: number;
  iteraties: number;
  residu: number;
  balansfout: number;
}

export interface T3dVerfijning {
  cellen: number;
  l3d: number | null;
  verschil_l3d: number | null;
  chi: number | null;
  verschil_chi: number | null;
  f_rsi: number | null;
  tsi_min: number | null;
}

export interface T3dUitvoer {
  melding: string;
  binnen: string;
  buiten: string;
  /** Van binnen het detail in [W]. */
  warmtestroom: number;
  /** [W/K], alleen bij precies twee omgevingen. */
  l3d: number | null;
  /** L3D − Σ U·A − Σ ψ·l [W/K], alleen met delen. */
  chi: number | null;
  som_ua: number;
  som_psil: number;
  tsi_min: T3dPunt | null;
  f_rsi: number | null;
  omgevingen: T3dOmgevingResultaat[];
  randen: T3dRandResultaat[];
  meetpunten: T3dPunt[];
  rooster: T3dRoosterInfo;
  oplosser: T3dOplosserinfo;
  verfijning: T3dVerfijning | null;
  waarschuwingen: string[];
}

/** Temperatuurveld voor het beeld; celindex (k·ny + j)·nx + i. */
export interface T3dVeld {
  x: number[];
  y: number[];
  z: number[];
  /** Per cel [°C], NaN = leeg. */
  t: Float32Array;
  /** Per cel [W/(m·K)], 0 = leeg. */
  lambda: Float32Array;
  /** 8 getallen per omtrekvlakje: randindex (−1 = adiabatisch), x0, y0, z0, x1, y1, z1, t. */
  vlakken: Float32Array;
}

export const VLAK_STRIDE = 8;
