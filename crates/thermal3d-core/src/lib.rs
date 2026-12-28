//! Stationaire 3D-warmtegeleiding voor bouwkundige details (O-2026-12-27-03).
//!
//! Methode: eindige volumes op een niet-uniform rechthoekig rooster, een
//! materiaal per cel, warmtegeleiding tussen celmiddens als serieschakeling van
//! halve cellen (zelfde discretisatie als `thermal2d-core`, een richting erbij).
//! Randen: een vlak op de omtrek met een omgeving (temperatuur) en een
//! overgangsweerstand Rs, of adiabatisch (symmetrie- of snedevlak). Meer dan
//! twee omgevingen zijn toegestaan (ISO 10211 geval 3 vraagt er drie).
//! Het stelsel wordt opgelost met PCG en een MIC(0)-voorconditionering.
//!
//! **Status: indicatief, niet normatief gevalideerd** (ISO 10211 niet in bezit).
//! Rs en de temperaturen zijn invoer; de kern kent geen normwaarden.
//!
//! Twee ingangen:
//! - [`bereken`]: blokken met materiaal (latere blokken liggen bovenop) worden
//!   op een rooster gelegd dat de kern zelf maakt;
//! - [`bereken_rooster`]: een al gevuld [`Rooster`] (bijvoorbeeld uit een
//!   IFC-model) met dezelfde randen en omgevingen.
//!
//! Eenheden: mm voor afmetingen, W/(m·K) voor lambda, m²·K/W voor
//! overgangsweerstanden, graden Celsius, W voor warmtestromen, W/K voor L3D en
//! chi, m² voor oppervlakten van 1D-delen.
//!
//! Puur: geen I/O, geen klok, geen randomness.
#![forbid(unsafe_code)]

mod berekening;
pub mod ifc;
mod model;
mod oplosser;
mod raster;
mod rooster;

pub use berekening::{bereken, bereken_rooster, bereken_rooster_vlakken, Resultaat};
pub use model::{
    Blok, DeelLijn, DeelVlak, Invoer, Meetpunt, Omgeving, OmgevingResultaat, Oplosserinfo, Punt,
    Rand, RandResultaat, RasterInstelling, RoosterInfo, Uitvoer, Veld, Verfijning, Vlak,
};
pub use rooster::{Rooster, MAX_CELLEN};

/// Vaste melding bij elk resultaat.
pub const DISCLAIMER: &str =
    "Indicatief, niet normatief gevalideerd (ISO 10211 niet in bezit); 3D-module";

#[derive(Debug, thiserror::Error)]
pub enum Fout {
    #[error("ongeldige invoer-JSON: {0}")]
    Json(#[from] serde_json::Error),
    #[error("ongeldige invoer: {0}")]
    Invoer(String),
    /// De oplosser haalt het convergentiecriterium niet; er is dan geen resultaat.
    #[error("berekening niet geconvergeerd: {0}")]
    Convergentie(String),
}

fn schema<T: schemars::JsonSchema>() -> String {
    serde_json::to_string_pretty(&schemars::schema_for!(T)).expect("schema is JSON") + "\n"
}

/// JSON-schema van [`Invoer`].
pub fn invoer_schema() -> String {
    schema::<Invoer>()
}

/// JSON-schema van [`Uitvoer`].
pub fn uitvoer_schema() -> String {
    schema::<Uitvoer>()
}

/// Invoer-JSON in, uitvoer-JSON uit (zonder het temperatuurveld; dat levert
/// [`bereken`] apart als [`Veld`], voor de WASM-schil als binaire buffers).
pub fn bereken_from_json(json: &str) -> Result<String, Fout> {
    let invoer: Invoer = serde_json::from_str(json)?;
    Ok(serde_json::to_string(&bereken(&invoer)?.uitvoer)?)
}
