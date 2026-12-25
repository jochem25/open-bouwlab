//! Afgiftesysteem en zijn temperatuurcorrectie (NTA 8800 §9.3.2, tabel 9.2).

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

use super::control::{ControlSystem, HydraulicBalancing};
use crate::errors::{HeatingCalcResult, HeatingError};

/// Type warmteafgifte in het hoofdvertrek.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum EmissionSystem {
    /// Radiatoren en/of convectoren, hoge temperatuur.
    RadiatorHighTemp,
    /// Radiatoren en/of convectoren, lage temperatuur.
    RadiatorLowTemp,
    /// Vloerverwarming.
    FloorHeating,
    /// Luchtverwarming (distributie via luchtkanalen).
    AirHeating,
    /// Stralingspanelen: geen eigen rij in tabel 9.2, dus "overige situaties".
    RadiantPanel,
    /// Eigen waarde voor `Δθ_str + Δθ_emb + Δθ_rad + Δθ_im`.
    Custom {
        /// Temperatuurcorrectie in K.
        delta_theta_k: f64,
    },
}

impl EmissionSystem {
    /// `Δθ_str + Δθ_emb + Δθ_rad + Δθ_im` in K (tabel 9.2, p. 296).
    #[must_use]
    pub const fn delta_theta_k(self) -> f64 {
        match self {
            Self::RadiatorHighTemp | Self::RadiatorLowTemp | Self::RadiantPanel => 0.35,
            Self::FloorHeating => 0.3,
            Self::AirHeating => 0.0,
            Self::Custom { delta_theta_k } => delta_theta_k,
        }
    }
}

/// Afgiftesysteem met regeling en waterzijdige inregeling.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct HeatEmission {
    /// Type warmteafgifte (tabel 9.2).
    pub system: EmissionSystem,
    /// Type regeling (tabel 9.4).
    pub control: ControlSystem,
    /// Waterzijdig inregelen (tabel 9.3).
    pub balancing: HydraulicBalancing,
}

impl HeatEmission {
    /// Afgiftesysteem met onbekende regeling en inregeling.
    #[must_use]
    pub const fn new(system: EmissionSystem) -> Self {
        Self {
            system,
            control: ControlSystem::Unknown,
            balancing: HydraulicBalancing::NoneOrUnknown,
        }
    }

    /// Zet het type regeling.
    #[must_use]
    pub const fn with_control(mut self, control: ControlSystem) -> Self {
        self.control = control;
        self
    }

    /// Zet de waterzijdige inregeling.
    #[must_use]
    pub const fn with_balancing(mut self, balancing: HydraulicBalancing) -> Self {
        self.balancing = balancing;
        self
    }

    /// Som van de temperatuurcorrecties `Δθ_int;inc` in K (formule 9.12).
    ///
    /// Bij luchtverwarming vervalt `Δθ_hydr` (tabel 9.3, voetnoot a).
    ///
    /// # Errors
    ///
    /// [`HeatingError::InvalidTemperatureCorrection`] als de som niet eindig of
    /// negatief is.
    pub fn delta_theta_int_inc(&self) -> HeatingCalcResult<f64> {
        let hydr = if matches!(self.system, EmissionSystem::AirHeating) {
            0.0
        } else {
            self.balancing.delta_theta_k()
        };
        let delta_k = self.system.delta_theta_k() + self.control.delta_theta_k() + hydr;
        if delta_k.is_finite() && delta_k >= 0.0 {
            Ok(delta_k)
        } else {
            Err(HeatingError::InvalidTemperatureCorrection { delta_k })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn afgifte_volgt_tabel_9_2() {
        for (system, verwacht) in [
            (EmissionSystem::RadiatorHighTemp, 0.35),
            (EmissionSystem::RadiatorLowTemp, 0.35),
            (EmissionSystem::FloorHeating, 0.3),
            (EmissionSystem::AirHeating, 0.0),
            (EmissionSystem::RadiantPanel, 0.35),
        ] {
            assert!((system.delta_theta_k() - verwacht).abs() < 1e-12, "{system:?}");
        }
    }

    #[test]
    fn som_volgens_formule_9_12() {
        // Vloerverwarming, onbekende regeling, niet ingeregeld: 0,3 + 2,5 + 0,7.
        let vloer = HeatEmission::new(EmissionSystem::FloorHeating);
        assert!((vloer.delta_theta_int_inc().unwrap() - 3.5).abs() < 1e-12);
        let beste = vloer
            .with_control(ControlSystem::IndividualPerRoom)
            .with_balancing(HydraulicBalancing::Dynamic);
        assert!((beste.delta_theta_int_inc().unwrap() - 2.0).abs() < 1e-12);
        // Luchtverwarming: geen waterzijdige inregeling.
        let lucht = HeatEmission::new(EmissionSystem::AirHeating);
        assert!((lucht.delta_theta_int_inc().unwrap() - 2.5).abs() < 1e-12);
    }

    #[test]
    fn ongeldige_eigen_waarde_geeft_fout() {
        for delta_theta_k in [f64::NAN, -10.0] {
            let e = HeatEmission::new(EmissionSystem::Custom { delta_theta_k });
            assert!(e.delta_theta_int_inc().is_err());
        }
    }

    #[test]
    fn serde_round_trip() {
        for system in [
            EmissionSystem::FloorHeating,
            EmissionSystem::Custom { delta_theta_k: 0.1 },
        ] {
            let json = serde_json::to_string(&system).unwrap();
            assert_eq!(serde_json::from_str::<EmissionSystem>(&json).unwrap(), system);
        }
    }
}
