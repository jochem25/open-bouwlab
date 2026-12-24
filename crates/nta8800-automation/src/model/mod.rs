//! Invoer-modellen voor gebouwautomatisering.

pub mod automation_config;
pub mod bacs_class;

pub use automation_config::{AutomationConfig, InstallationPower};
pub use bacs_class::BacsClass;
