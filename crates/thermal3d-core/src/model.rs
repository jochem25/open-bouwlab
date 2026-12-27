//! Invoer- en uitvoermodel (JSON-contract, zie `schemas/v1/thermal3d-*.schema.json`).

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

/// Balk met een materiaal. Een later blok ligt bovenop een eerder blok.
/// Waar geen blok ligt, is geen materiaal (lucht buiten het detail).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Blok {
    #[serde(default)]
    pub naam: String,
    /// Hoek met de kleinste coordinaten [mm].
    pub x: f64,
    pub y: f64,
    /// z loopt omhoog.
    pub z: f64,
    /// Maat in x-richting [mm].
    pub dx: f64,
    pub dy: f64,
    pub dz: f64,
    /// Warmtegeleidingscoefficient [W/(m·K)]; 0 = uitsparing: haalt eerder
    /// gelegd materiaal weg (bijvoorbeeld een ruimte in een hoekdetail).
    pub lambda: f64,
}

/// Omgeving (lucht) met een temperatuur; een rand verwijst ernaar op naam.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Omgeving {
    pub naam: String,
    /// Temperatuur [graden C].
    pub t: f64,
}

/// Rechthoekig randvlak op de omtrek van het materiaal, evenwijdig aan een
/// assenvlak: precies een van de drie maten (x2 - x1, y2 - y1, z2 - z1) is 0.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Rand {
    #[serde(default)]
    pub naam: String,
    /// Naam van de omgeving; `null` = adiabatisch (geen warmtestroom). Omtrek
    /// zonder rand is ook adiabatisch.
    #[serde(default)]
    pub omgeving: Option<String>,
    pub x1: f64,
    pub y1: f64,
    pub z1: f64,
    pub x2: f64,
    pub y2: f64,
    pub z2: f64,
    /// Warmteovergangsweerstand [m²·K/W]; 0 = oppervlaktetemperatuur opgelegd.
    /// Verplicht bij een omgeving.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rs: Option<f64>,
}

/// Vlak element voor chi = L3D - som(U_i x A_i) - som(psi_j x l_j).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct DeelVlak {
    #[serde(default)]
    pub naam: String,
    /// U-waarde van het ongestoorde deel [W/(m²·K)].
    pub u: f64,
    /// Oppervlakte in het rekendetail [m²].
    pub oppervlak: f64,
}

/// Lineaire koudebrug in het rekendetail voor chi.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct DeelLijn {
    #[serde(default)]
    pub naam: String,
    /// Lineaire warmtedoorgangscoefficient [W/(m·K)].
    pub psi: f64,
    /// Lengte in het rekendetail [mm].
    pub lengte: f64,
}

/// Punt waarvan de temperatuur gevraagd wordt [mm].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Meetpunt {
    #[serde(default)]
    pub naam: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

/// Roosterverdeling tussen de materiaalgrenzen: klein bij een grens, daarna
/// groeiend tot de maximale celmaat (zelfde regels als `thermal2d-core`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields, default)]
pub struct RasterInstelling {
    /// Celmaat aan een materiaalgrens [mm].
    pub min_cel: f64,
    /// Grootste celmaat [mm].
    pub max_cel: f64,
    /// Groeifactor tussen buurcellen (1,0 tot en met 2,0).
    pub groei: f64,
    /// Kleinste aantal cellen tussen twee grenzen.
    pub min_aantal: u32,
    /// Elke cel in alle richtingen in dit aantal delen splitsen.
    pub verfijning: u32,
}

impl Default for RasterInstelling {
    fn default() -> Self {
        Self {
            min_cel: 5.0,
            max_cel: 50.0,
            groei: 1.5,
            min_aantal: 3,
            verfijning: 1,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Invoer {
    /// Minstens twee omgevingen met verschillende temperaturen.
    pub omgevingen: Vec<Omgeving>,
    /// Omgeving die als binnen geldt voor Tsi,min, fRsi en de warmtestroom;
    /// standaard de warmste.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub binnen: Option<String>,
    /// Omgeving die als buiten geldt voor fRsi; standaard de koudste.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub buiten: Option<String>,
    /// Leeg is toegestaan als het rooster al gevuld wordt aangeleverd
    /// ([`crate::bereken_rooster`]).
    #[serde(default)]
    pub blokken: Vec<Blok>,
    pub randen: Vec<Rand>,
    /// Leeg = geen chi.
    #[serde(default)]
    pub delen_vlak: Vec<DeelVlak>,
    #[serde(default)]
    pub delen_lijn: Vec<DeelLijn>,
    #[serde(default)]
    pub meetpunten: Vec<Meetpunt>,
    #[serde(default)]
    pub raster: RasterInstelling,
    /// Reken ook met een in alle richtingen verdubbeld rooster (8 x zoveel
    /// cellen) en meld het verschil.
    #[serde(default)]
    pub controle_verfijning: bool,
}

/// Punt met temperatuur [mm, graden C].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Punt {
    pub naam: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub t: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct RandResultaat {
    pub naam: String,
    pub omgeving: Option<String>,
    /// Oppervlakte waarover het vlak op de omtrek ligt [m²].
    pub oppervlak: f64,
    /// Warmtestroom [W]; positief = het detail in.
    pub warmtestroom: f64,
    /// Laagste oppervlaktetemperatuur op het vlak [graden C].
    pub t_min: f64,
    pub t_max: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct OmgevingResultaat {
    pub naam: String,
    pub t: f64,
    /// Som van de randvlakken met deze omgeving [m²].
    pub oppervlak: f64,
    /// Warmtestroom van deze omgeving het detail in [W].
    pub warmtestroom: f64,
    /// Laagste oppervlaktetemperatuur aan deze omgeving, met plaats.
    pub t_opp_min: Option<Punt>,
    pub t_opp_max: Option<Punt>,
}

/// Roosterlijnen; het temperatuurveld zelf zit in [`Veld`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct RoosterInfo {
    /// Roosterlijnen x [mm], nx + 1 stuks.
    pub x: Vec<f64>,
    pub y: Vec<f64>,
    pub z: Vec<f64>,
    /// nx * ny * nz, inclusief lege cellen.
    pub cellen_totaal: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Oplosserinfo {
    /// Aantal cellen met materiaal.
    pub cellen: usize,
    pub iteraties: usize,
    /// ||b - A·T|| / ||b||, na afloop opnieuw berekend.
    pub residu: f64,
    /// |som van alle randstromen| / grootste instroom.
    pub balansfout: f64,
}

/// Resultaat van de controle met het verfijnde rooster.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Verfijning {
    pub cellen: usize,
    pub l3d: Option<f64>,
    /// Relatieve verandering van L3D (fractie).
    pub verschil_l3d: Option<f64>,
    pub chi: Option<f64>,
    /// Absolute verandering van chi [W/K].
    pub verschil_chi: Option<f64>,
    pub f_rsi: Option<f64>,
    pub tsi_min: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Uitvoer {
    /// Vaste melding over de status van de berekening.
    pub melding: String,
    pub binnen: String,
    pub buiten: String,
    /// Warmtestroom van de binnenomgeving het detail in [W].
    pub warmtestroom: f64,
    /// Thermische koppelingscoefficient [W/K]; alleen bij precies twee omgevingen.
    pub l3d: Option<f64>,
    /// Puntvormige warmtedoorgangscoefficient [W/K]; `null` zonder delen of zonder L3D.
    pub chi: Option<f64>,
    /// som(U_i x A_i) [W/K].
    pub som_ua: f64,
    /// som(psi_j x l_j) [W/K].
    pub som_psil: f64,
    /// Laagste oppervlaktetemperatuur aan de binnenomgeving, met plaats.
    pub tsi_min: Option<Punt>,
    /// (Tsi,min - T_buiten) / (T_binnen - T_buiten).
    pub f_rsi: Option<f64>,
    pub omgevingen: Vec<OmgevingResultaat>,
    pub randen: Vec<RandResultaat>,
    pub meetpunten: Vec<Punt>,
    pub rooster: RoosterInfo,
    pub oplosser: Oplosserinfo,
    pub verfijning: Option<Verfijning>,
    pub waarschuwingen: Vec<String>,
}

/// Omtrekvlakje van een cel met zijn oppervlaktetemperatuur, voor de weergave.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Vlak {
    /// Index in `Invoer::randen`; `null` = adiabatisch.
    pub rand: Option<u32>,
    /// Hoeken [mm]; een van de drie maten is 0.
    pub x0: f32,
    pub y0: f32,
    pub z0: f32,
    pub x1: f32,
    pub y1: f32,
    pub z1: f32,
    /// Oppervlaktetemperatuur in het midden van het vlakje [graden C].
    pub t: f32,
}

/// Temperatuurveld op het rooster, cel (i, j, k) op index (k * ny + j) * nx + i.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Veld {
    pub x: Vec<f64>,
    pub y: Vec<f64>,
    pub z: Vec<f64>,
    /// Temperatuur in de celmiddens; NaN = geen materiaal.
    pub t_cel: Vec<f32>,
    /// Lambda per cel; 0 = geen materiaal.
    pub lambda: Vec<f32>,
    pub vlakken: Vec<Vlak>,
}
