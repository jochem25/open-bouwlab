//! Douchewater-warmteterugwinning (DWTW), NTA 8800:2025+C1:2026 §13.5.
//!
//! Formules 13.51 (woningbouw) en 13.52 (utiliteit), p. 562-564:
//!
//! ```text
//! Q_W;rcd = C_W;nd;sh × Q_W;nd × η_W;sh;rcd × f_prac;sh × C_W;sh;rcd;T × C_W;sh;rcd;conf
//! ```
//!
//! - `C_W;nd;sh`: aandeel douche per gebruiksfunctie, tabel 13.7 (p. 564);
//! - `η_W;sh;rcd`: thermisch rendement volgens bijlage U of het forfait uit
//!   §13.5.3 (0,40 verticaal, 0,20 horizontaal of onbekend);
//! - `f_prac;sh` = 0,95 en `C_W;sh;rcd;T` = 0,83: vaste waarden;
//! - `C_W;sh;rcd;conf`: wijze van aansluiten, tabel 13.8 (p. 565).
//!
//! Bij meer douches moet `η_W;sh;rcd` vooraf gemiddeld zijn (formule 13.53).

use nta8800_model::zoning::UsageFunction;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

use crate::errors::{DhwCalcResult, DhwError};

/// Praktijkfactor `f_prac;sh` voor de DWTW-unit (§13.5.2).
pub const F_PRAC_SH: f64 = 0.95;

/// Temperatuurcorrectie `C_W;sh;rcd;T` (§13.5.3).
pub const C_SH_RCD_T: f64 = 0.83;

/// Aandeel van de douche in de nettowarmtebehoefte `C_W;nd;sh` (tabel 13.7).
///
/// Industrie en overige gebruiksfunctie staan niet in de tabel en krijgen 0.
#[must_use]
pub const fn douche_aandeel(usage: UsageFunction) -> f64 {
    match usage {
        UsageFunction::Woonfunctie | UsageFunction::Sportfunctie => 0.80,
        UsageFunction::Logiesfunctie => 0.60,
        UsageFunction::Celfunctie | UsageFunction::Gezondheidszorgfunctie => 0.40,
        UsageFunction::Bijeenkomstfunctie
        | UsageFunction::Kantoorfunctie
        | UsageFunction::Onderwijsfunctie
        | UsageFunction::Winkelfunctie
        | UsageFunction::Industriefunctie
        | UsageFunction::OverigeGebruiksfunctie => 0.0,
    }
}

/// Wijze van aansluiten van de DWTW-unit (tabel 13.8).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum DwtwAansluiting {
    /// Op de koudepoort van de douchemengkraan én de inlaat van het toestel.
    MengkraanEnToestel,
    /// Alleen op de koudepoort van de douchemengkraan.
    AlleenMengkraan,
    /// Alleen op de inlaat van het toestel.
    AlleenToestel,
    /// Gezamenlijke opstelling of aansluitwijze onbekend.
    #[default]
    GezamenlijkOfOnbekend,
}

impl DwtwAansluiting {
    /// Correctiefactor `C_W;sh;rcd;conf`.
    #[must_use]
    pub const fn factor(self) -> f64 {
        match self {
            Self::MengkraanEnToestel => 1.0,
            Self::AlleenMengkraan => 0.85,
            Self::AlleenToestel | Self::GezamenlijkOfOnbekend => 0.75,
        }
    }
}

/// Douchewater-warmteterugwinning unit.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct DouchewtwRecovery {
    /// Thermisch rendement `η_W;sh;rcd` (bijlage U of forfait), zonder de
    /// praktijk-, temperatuur- en aansluitcorrectie.
    pub efficiency: f64,
    /// Aandeel douche in Q_W;nd (`C_W;nd;sh`), zie [`douche_aandeel`].
    pub douche_aandeel: f64,
    /// Wijze van aansluiten (tabel 13.8).
    #[serde(default)]
    pub aansluiting: DwtwAansluiting,
}

impl DouchewtwRecovery {
    /// Unit met het aandeel uit tabel 13.7 en onbekende aansluitwijze.
    #[must_use]
    pub const fn new(efficiency: f64, usage: UsageFunction) -> Self {
        Self::with_aandeel(efficiency, douche_aandeel(usage))
    }

    /// Unit met een expliciet douche-aandeel en onbekende aansluitwijze.
    #[must_use]
    pub const fn with_aandeel(efficiency: f64, douche_aandeel: f64) -> Self {
        Self {
            efficiency,
            douche_aandeel,
            aansluiting: DwtwAansluiting::GezamenlijkOfOnbekend,
        }
    }

    /// Zet de wijze van aansluiten.
    #[must_use]
    pub const fn met_aansluiting(mut self, aansluiting: DwtwAansluiting) -> Self {
        self.aansluiting = aansluiting;
        self
    }

    /// Valideert de invoer en geeft `(η_effectief, C_W;nd;sh)` terug, met
    /// `η_effectief = η_W;sh;rcd × f_prac;sh × C_T × C_conf`.
    ///
    /// # Errors
    ///
    /// [`DhwError::InvalidEfficiency`] als rendement of aandeel buiten [0, 1]
    /// valt of niet eindig is.
    pub fn validated(&self) -> DhwCalcResult<(f64, f64)> {
        if !(self.efficiency.is_finite() && self.efficiency >= 0.0 && self.efficiency <= 1.0) {
            return Err(DhwError::InvalidEfficiency {
                name: "η_W;sh;rcd (DWTW)",
                value: self.efficiency,
                upper: 1.0,
            });
        }
        if !(self.douche_aandeel.is_finite()
            && self.douche_aandeel >= 0.0
            && self.douche_aandeel <= 1.0)
        {
            return Err(DhwError::InvalidEfficiency {
                name: "C_W;nd;sh (aandeel douche)",
                value: self.douche_aandeel,
                upper: 1.0,
            });
        }
        let eta = self.efficiency * F_PRAC_SH * C_SH_RCD_T * self.aansluiting.factor();
        Ok((eta, self.douche_aandeel))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aandeel_volgt_tabel_13_7() {
        for (usage, aandeel) in [
            (UsageFunction::Woonfunctie, 0.80),
            (UsageFunction::Bijeenkomstfunctie, 0.0),
            (UsageFunction::Celfunctie, 0.40),
            (UsageFunction::Gezondheidszorgfunctie, 0.40),
            (UsageFunction::Kantoorfunctie, 0.0),
            (UsageFunction::Logiesfunctie, 0.60),
            (UsageFunction::Onderwijsfunctie, 0.0),
            (UsageFunction::Sportfunctie, 0.80),
            (UsageFunction::Winkelfunctie, 0.0),
        ] {
            let r = DouchewtwRecovery::new(0.4, usage);
            assert!((r.douche_aandeel - aandeel).abs() < 1e-12, "{usage:?}");
        }
    }

    #[test]
    fn effectief_rendement_volgt_formule_13_51() {
        // 0,40 × 0,95 × 0,83 × 0,75 = 0,23655 (aansluiting onbekend).
        let r = DouchewtwRecovery::new(0.4, UsageFunction::Woonfunctie);
        assert!((r.validated().unwrap().0 - 0.23655).abs() < 1e-12);
        let vol = r.met_aansluiting(DwtwAansluiting::MengkraanEnToestel);
        assert!((vol.validated().unwrap().0 - 0.3154).abs() < 1e-12);
    }

    #[test]
    fn validated_accepts_zero_efficiency() {
        // η=0 moet valide zijn (= geen DWTW effect).
        let (e, c) = DouchewtwRecovery::new(0.0, UsageFunction::Woonfunctie).validated().unwrap();
        assert!(e.abs() < 1e-12);
        assert!((c - 0.8).abs() < 1e-12);
    }

    #[test]
    fn validated_accepts_one_efficiency() {
        let (e, _) = DouchewtwRecovery::new(1.0, UsageFunction::Woonfunctie).validated().unwrap();
        assert!((e - 0.95 * 0.83 * 0.75).abs() < 1e-12);
    }

    #[test]
    fn validated_rejects_above_one() {
        let err = DouchewtwRecovery::new(1.1, UsageFunction::Woonfunctie).validated().unwrap_err();
        assert!(matches!(err, DhwError::InvalidEfficiency { .. }));
    }

    #[test]
    fn validated_rejects_negative() {
        let err = DouchewtwRecovery::new(-0.01, UsageFunction::Woonfunctie).validated().unwrap_err();
        assert!(matches!(err, DhwError::InvalidEfficiency { .. }));
    }

    #[test]
    fn validated_rejects_nan_aandeel() {
        let err = DouchewtwRecovery::with_aandeel(0.4, f64::NAN)
            .validated()
            .unwrap_err();
        assert!(matches!(err, DhwError::InvalidEfficiency { .. }));
    }

    #[test]
    fn serde_round_trip() {
        let r = DouchewtwRecovery::with_aandeel(0.45, 0.5);
        let json = serde_json::to_string(&r).unwrap();
        let back: DouchewtwRecovery = serde_json::from_str(&json).unwrap();
        assert_eq!(r, back);
    }
}
