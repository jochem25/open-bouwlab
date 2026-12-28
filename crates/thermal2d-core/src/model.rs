//! Invoer- en uitvoermodel (JSON-contract, zie `schemas/v1/thermal2d-*.schema.json`).

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

/// Rechthoek met een materiaal. Een latere rechthoek ligt bovenop een eerdere.
/// Waar geen rechthoek ligt, is geen materiaal (lucht buiten het detail).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Rechthoek {
    #[serde(default)]
    pub naam: String,
    /// Linkerkant [mm].
    pub x: f64,
    /// Onderkant [mm]; y loopt omhoog.
    pub y: f64,
    /// Breedte [mm].
    pub b: f64,
    /// Hoogte [mm].
    pub h: f64,
    /// Warmtegeleidingscoefficient [W/(m·K)].
    pub lambda: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum RandSoort {
    /// Temperatuur `t_binnen`, weerstand `rs` (Rsi).
    Binnen,
    /// Temperatuur `t_buiten`, weerstand `rs` (Rse).
    Buiten,
    /// Geen warmtestroom (symmetrie- of snedevlak). Ook de standaard voor
    /// omtrek waar geen rand is opgegeven.
    Adiabatisch,
}

/// Recht randsegment (horizontaal of verticaal) op de omtrek van het materiaal.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Rand {
    #[serde(default)]
    pub naam: String,
    pub soort: RandSoort,
    pub x1: f64,
    pub y1: f64,
    pub x2: f64,
    pub y2: f64,
    /// Warmteovergangsweerstand [m²·K/W]; 0 = oppervlaktetemperatuur opgelegd.
    /// Verplicht bij binnen en buiten.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rs: Option<f64>,
}

/// 1D-deel voor psi = L2D - som(U_i * l_i).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Deel1d {
    #[serde(default)]
    pub naam: String,
    /// U-waarde van het ongestoorde deel [W/(m²·K)].
    pub u: f64,
    /// Referentielengte [mm].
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
}

/// Rasterverdeling tussen de materiaalgrenzen: klein bij een grens, daarna
/// groeiend tot de maximale celmaat.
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
    /// Elke cel in beide richtingen in dit aantal delen splitsen.
    pub verfijning: u32,
}

impl Default for RasterInstelling {
    fn default() -> Self {
        Self {
            min_cel: 2.0,
            max_cel: 25.0,
            groei: 1.4,
            min_aantal: 4,
            verfijning: 1,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Invoer {
    /// Binnentemperatuur [graden C].
    pub t_binnen: f64,
    /// Buitentemperatuur [graden C].
    pub t_buiten: f64,
    pub rechthoeken: Vec<Rechthoek>,
    pub randen: Vec<Rand>,
    /// Leeg = geen psi.
    #[serde(default)]
    pub delen_1d: Vec<Deel1d>,
    #[serde(default)]
    pub meetpunten: Vec<Meetpunt>,
    #[serde(default)]
    pub raster: RasterInstelling,
    /// Reken ook met een in beide richtingen verdubbeld raster en meld het verschil.
    #[serde(default)]
    pub controle_verdubbeling: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct RandResultaat {
    pub naam: String,
    pub soort: RandSoort,
    /// Lengte waarover het segment op de omtrek ligt [mm].
    pub lengte: f64,
    /// Warmtestroom [W/m]; positief = het detail in.
    pub warmtestroom: f64,
    /// Laagste oppervlaktetemperatuur op het segment [graden C].
    pub t_min: f64,
    /// Hoogste oppervlaktetemperatuur op het segment [graden C].
    pub t_max: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct MeetpuntResultaat {
    pub naam: String,
    pub x: f64,
    pub y: f64,
    pub t: f64,
}

/// Temperatuurveld op het raster; rijen van onder naar boven, per rij van links
/// naar rechts. `null` = geen materiaal.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Rasterveld {
    /// Rasterlijnen x [mm], nx + 1 stuks.
    pub x: Vec<f64>,
    /// Rasterlijnen y [mm], ny + 1 stuks.
    pub y: Vec<f64>,
    /// Temperatuur in de celmiddens, nx * ny.
    pub t_cel: Vec<Option<f64>>,
    /// Temperatuur op de rasterknopen, (nx + 1) * (ny + 1); voor isothermen.
    pub t_knoop: Vec<Option<f64>>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Oplosserinfo {
    /// Aantal cellen met materiaal.
    pub cellen: usize,
    pub iteraties: usize,
    /// ||b - A·T|| / ||b||, na afloop opnieuw berekend.
    pub residu: f64,
    /// |som van alle randstromen| / ingaande warmtestroom.
    pub balansfout: f64,
}

/// Resultaat van de controle met het verdubbelde raster.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Verdubbeling {
    pub cellen: usize,
    pub l2d: f64,
    /// Relatieve verandering van L2D (fractie).
    pub verschil_l2d: f64,
    pub psi: Option<f64>,
    /// Relatieve verandering van psi (fractie); `null` zonder psi of bij psi = 0.
    pub verschil_psi: Option<f64>,
    pub f_rsi: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Uitvoer {
    /// Vaste melding over de status van de berekening.
    pub melding: String,
    /// Warmtestroom van binnen naar buiten [W/m].
    pub warmtestroom: f64,
    /// Thermische koppelingscoefficient [W/(m·K)].
    pub l2d: f64,
    /// Lineaire warmtedoorgangscoefficient [W/(m·K)]; `null` zonder 1D-delen.
    pub psi: Option<f64>,
    /// som(U_i * l_i) [W/(m·K)].
    pub som_ul: f64,
    /// Laagste oppervlaktetemperatuur op de binnenranden [graden C] met plaats.
    pub tsi_min: Option<MeetpuntResultaat>,
    /// (Tsi,min - Te) / (Ti - Te).
    pub f_rsi: Option<f64>,
    pub randen: Vec<RandResultaat>,
    pub meetpunten: Vec<MeetpuntResultaat>,
    pub veld: Rasterveld,
    pub oplosser: Oplosserinfo,
    pub verdubbeling: Option<Verdubbeling>,
    pub waarschuwingen: Vec<String>,
}

// ------------------------------------------------- voorgebouwd rooster (2D-snede)

/// Rand op een voorgebouwd rooster: alleen soort en Rs; waar hij ligt, zeggen
/// de `Roostervlak`ken van `RoosterInvoer`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RoosterRand {
    #[serde(default)]
    pub naam: String,
    pub soort: RandSoort,
    /// Warmteovergangsweerstand [m²·K/W]; verplicht bij binnen en buiten.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rs: Option<f64>,
}

/// Celzijde op de omtrek met een rand. Zijde: 0 = west (x laag), 1 = oost,
/// 2 = zuid (y laag), 3 = noord. `rand` wijst in `RoosterInvoer::randen`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Roostervlak {
    pub cel: u32,
    pub zijde: u8,
    pub rand: u8,
}

/// Invoer op een kant-en-klaar rooster (bijvoorbeeld een plak uit een 3D-rooster):
/// rasterlijnen, lambda per cel en randvlakken per celzijde. Een celzijde op de
/// omtrek zonder randvlak is adiabatisch.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RoosterInvoer {
    pub t_binnen: f64,
    pub t_buiten: f64,
    /// Rasterlijnen x [mm], stijgend, nx + 1 stuks.
    pub x: Vec<f64>,
    /// Rasterlijnen y [mm], stijgend, ny + 1 stuks.
    pub y: Vec<f64>,
    /// Lambda per cel [W/(m·K)], index j * nx + i; 0 = geen materiaal.
    pub lambda: Vec<f64>,
    pub randen: Vec<RoosterRand>,
    pub vlakken: Vec<Roostervlak>,
    #[serde(default)]
    pub delen_1d: Vec<Deel1d>,
    #[serde(default)]
    pub meetpunten: Vec<Meetpunt>,
}
