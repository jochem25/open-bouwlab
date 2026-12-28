//! Stationaire 2D-warmtegeleiding voor bouwkundige details (O-2026-12-23-14).
//!
//! Methode: eindige volumes op een niet-uniform rechthoekig raster, een
//! materiaal per cel, warmtegeleiding tussen celmiddens als serieschakeling van
//! halve cellen. Randen: binnen (Ti, Rsi), buiten (Te, Rse) of adiabatisch.
//! Het stelsel wordt opgelost met PCG en een MIC(0)-voorconditionering.
//!
//! **Status: indicatief, niet normatief gevalideerd** (ISO 10211 niet in bezit).
//! Rsi, Rse en de temperaturen zijn invoer; de kern kent geen normwaarden.
//!
//! Eenheden: mm voor afmetingen, W/(m·K) voor lambda, m²·K/W voor
//! overgangsweerstanden, graden Celsius, W/m voor warmtestromen (per meter
//! diepte), W/(m·K) voor L2D en psi.
//!
//! Puur: geen I/O, geen klok, geen randomness.
#![forbid(unsafe_code)]

mod berekening;
mod model;
mod oplosser;
mod raster;

pub use berekening::{bereken, bereken_rooster};
pub use model::{
    Deel1d, Invoer, Meetpunt, MeetpuntResultaat, Oplosserinfo, Rand, RandResultaat, RandSoort,
    RasterInstelling, Rasterveld, Rechthoek, RoosterInvoer, RoosterRand, Roostervlak, Uitvoer,
    Verdubbeling,
};

/// Vaste melding bij elk resultaat.
pub const DISCLAIMER: &str = "Indicatief, niet normatief gevalideerd (ISO 10211 niet in bezit)";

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

/// Invoer-JSON in, uitvoer-JSON uit.
pub fn bereken_from_json(json: &str) -> Result<String, Fout> {
    let invoer: Invoer = serde_json::from_str(json)?;
    Ok(serde_json::to_string(&bereken(&invoer)?)?)
}
