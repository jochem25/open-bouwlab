//! # nta8800-automation
//!
//! Correctiefactor f_BACS voor gebouwautomatisering volgens
//! NTA 8800:2025+C1:2026 §5.5.8 (p. 99-100).
//!
//! De norm kent één factor: 1,05 als bij utiliteitsbouw met een verwarmings- of
//! koelsysteem boven 290 kW (of met onbekend vermogen) het vereiste systeem
//! ontbreekt, anders 1,0. Hij geldt voor verwarming, koeling en hun hulpenergie
//! (formules 5.20a, 5.20b en 5.21). Er bestaat geen factor onder 1,0 en geen
//! factor voor tapwater, verlichting of ventilatie.

#![deny(missing_docs)]
#![warn(clippy::pedantic)]
#![allow(clippy::module_name_repetitions)]
// Doc-comments bevatten veel BACS/BAC/NEN-acroniemen en tabel-nummers.
// Deze zijn standaard terminologie — backticks zouden leesbaarheid verminderen.
#![allow(clippy::doc_markdown)]

pub mod calc;
pub mod errors;
pub mod model;
pub mod references;
pub mod result;

pub use calc::calculate_automation_factors;
pub use errors::AutomationError;
pub use model::{AutomationConfig, BacsClass, InstallationPower};
pub use result::AutomationFactors;
