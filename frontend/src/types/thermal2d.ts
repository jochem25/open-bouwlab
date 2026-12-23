/**
 * Contract van de 2D-warmtekern (`crates/thermal2d-core`), zie
 * `schemas/v1/thermal2d-invoer.schema.json` en `thermal2d-uitvoer.schema.json`.
 * Maten in mm, y loopt omhoog.
 */

export type RandSoort = "binnen" | "buiten" | "adiabatisch";

export interface T2dRechthoek {
  naam: string;
  x: number;
  y: number;
  b: number;
  h: number;
  /** Warmtegeleiding [W/(m·K)]. */
  lambda: number;
}

export interface T2dRand {
  naam: string;
  soort: RandSoort;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Overgangsweerstand [m²·K/W]; verplicht bij binnen en buiten. */
  rs?: number;
}

export interface T2dDeel1d {
  naam: string;
  /** [W/(m²·K)] */
  u: number;
  /** Referentielengte [mm]. */
  lengte: number;
}

export interface T2dRaster {
  min_cel?: number;
  max_cel?: number;
  groei?: number;
  min_aantal?: number;
  verfijning?: number;
}

export interface T2dInvoer {
  t_binnen: number;
  t_buiten: number;
  rechthoeken: T2dRechthoek[];
  randen: T2dRand[];
  delen_1d?: T2dDeel1d[];
  meetpunten?: { naam: string; x: number; y: number }[];
  raster?: T2dRaster;
  controle_verdubbeling?: boolean;
}

export interface T2dPuntResultaat {
  naam: string;
  x: number;
  y: number;
  t: number;
}

export interface T2dVeld {
  x: number[];
  y: number[];
  t_cel: (number | null)[];
  t_knoop: (number | null)[];
}

export interface T2dUitvoer {
  melding: string;
  /** Van binnen naar buiten [W/m]. */
  warmtestroom: number;
  l2d: number;
  psi: number | null;
  som_ul: number;
  tsi_min: T2dPuntResultaat | null;
  f_rsi: number | null;
  randen: {
    naam: string;
    soort: RandSoort;
    lengte: number;
    warmtestroom: number;
    t_min: number;
    t_max: number;
  }[];
  meetpunten: T2dPuntResultaat[];
  veld: T2dVeld;
  oplosser: { cellen: number; iteraties: number; residu: number; balansfout: number };
  verdubbeling: {
    cellen: number;
    l2d: number;
    verschil_l2d: number;
    psi: number | null;
    verschil_psi: number | null;
    f_rsi: number | null;
  } | null;
  waarschuwingen: string[];
}
