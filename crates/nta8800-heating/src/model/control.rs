//! Regeling en waterzijdig inregelen als temperatuurcorrectie (NTA 8800 §9.3.2).
//!
//! NTA 8800 kent geen regelrendement. Een minder nauwkeurige regeling verhoogt
//! de equivalente binnentemperatuur, en daarmee het afgifteverlies.

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

/// Type regeling, `Δθ_ctr + Δθ_roomaut` uit tabel 9.4 (p. 297).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum ControlSystem {
    /// Alleen het hoofdvertrek heeft een ruimtethermostaat.
    MainRoomThermostat,
    /// Centrale regeling met naregeling per ruimte (thermostaatkranen).
    CentralWithRoomValves,
    /// Ieder vertrek heeft een ruimtethermostaat.
    IndividualPerRoom,
    /// Alle overige situaties en onbekend.
    #[default]
    Unknown,
}

impl ControlSystem {
    /// Temperatuurcorrectie in K.
    #[must_use]
    pub const fn delta_theta_k(self) -> f64 {
        match self {
            Self::IndividualPerRoom => 1.5,
            Self::CentralWithRoomValves => 2.0,
            Self::MainRoomThermostat | Self::Unknown => 2.5,
        }
    }
}

/// Waterzijdig inregelen, `Δθ_hydr` uit tabel 9.3 (p. 297).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum HydraulicBalancing {
    /// Niet ingeregeld, of onbekend.
    #[default]
    NoneOrUnknown,
    /// Statisch gebalanceerd.
    Static,
    /// Dynamisch gebalanceerd.
    Dynamic,
}

impl HydraulicBalancing {
    /// Temperatuurcorrectie in K.
    #[must_use]
    pub const fn delta_theta_k(self) -> f64 {
        match self {
            Self::NoneOrUnknown => 0.7,
            Self::Static => 0.4,
            Self::Dynamic => 0.2,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn regeling_volgt_tabel_9_4() {
        assert!((ControlSystem::MainRoomThermostat.delta_theta_k() - 2.5).abs() < 1e-12);
        assert!((ControlSystem::CentralWithRoomValves.delta_theta_k() - 2.0).abs() < 1e-12);
        assert!((ControlSystem::IndividualPerRoom.delta_theta_k() - 1.5).abs() < 1e-12);
        assert!((ControlSystem::default().delta_theta_k() - 2.5).abs() < 1e-12);
    }

    #[test]
    fn inregelen_volgt_tabel_9_3() {
        assert!((HydraulicBalancing::default().delta_theta_k() - 0.7).abs() < 1e-12);
        assert!((HydraulicBalancing::Static.delta_theta_k() - 0.4).abs() < 1e-12);
        assert!((HydraulicBalancing::Dynamic.delta_theta_k() - 0.2).abs() < 1e-12);
    }
}
