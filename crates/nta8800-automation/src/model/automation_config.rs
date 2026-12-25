//! Invoer: aanwezig gebouwautomatiseringssysteem en installatievermogen.

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

use super::bacs_class::BacsClass;

/// Gebouwautomatiseringssysteem (NTA 8800 §5.5.8.1).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum AutomationConfig {
    /// Geen gebouwautomatiseringssysteem aanwezig.
    None,
    /// Systeem aanwezig; de norm kent er twee klassen aan toe.
    Installed {
        /// Klasse voor de automatische regelingen.
        control: BacsClass,
        /// Klasse voor het energiemanagement.
        energy_management: BacsClass,
    },
}

impl AutomationConfig {
    /// Dezelfde klasse voor regelingen en energiemanagement.
    #[must_use]
    pub const fn uniform(class: BacsClass) -> Self {
        Self::Installed {
            control: class,
            energy_management: class,
        }
    }
}

/// Thermisch vermogen van het grootste verwarmings- of koelsysteem ten opzichte
/// van de grens van 290 kW (§5.5.8.1).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum InstallationPower {
    /// Ten minste één systeem boven 290 kW.
    Above290Kw,
    /// Alle systemen tot en met 290 kW.
    UpTo290Kw,
    /// Niet vast te stellen; telt volgens de norm als boven 290 kW.
    #[default]
    Unknown,
}
