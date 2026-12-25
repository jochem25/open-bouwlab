//! Interne warmtelast Φ_int (NTA 8800:2025+C1:2026 §7.5).
//!
//! - Woningbouw: formules 7.21-7.24 (§7.5.2.1, p. 177-178), 180 W per bewoner;
//!   het aantal bewoners volgt uit de gebruiksoppervlakte per woning.
//! - Utiliteit: formules 7.26 en 7.27 met tabel 7.2 (personen, p. 179) en
//!   tabel 7.3 (apparatuur, p. 180): `q_Oc · f_τ + q_A`.
//!
//! | Gebruiksfunctie | q_Oc | f_τ | q_A | Φ_int (W/m²) |
//! |---|---:|---:|---:|---:|
//! | Bijeenkomst, kinderopvang | 10 | 0,30 | 1 | 4,0 |
//! | Bijeenkomst, overig | 10 | 0,15 | 1 | 2,5 |
//! | Cel | 3 | 0,80 | 2 | 4,4 |
//! | Gezondheidszorg met bedgebied | 5 | 0,80 | 4 | 8,0 |
//! | Gezondheidszorg overig | 5 | 0,30 | 3 | 4,5 |
//! | Kantoor | 5 | 0,30 | 4 | 5,5 |
//! | Logies | 3 | 0,40 | 2 | 3,2 |
//! | Onderwijs | 10 | 0,30 | 2 | 5,0 |
//! | Sport | 3 | 0,30 | 1 | 1,9 |
//! | Winkel | 3 | 0,40 | 3 | 4,2 |
//!
//! **Niet meegenomen:** terugwinbare verliezen van verlichting (7.28) en
//! tapwater (7.29). Ventilatie en processen zijn volgens de norm nul.

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

use nta8800_model::time::MonthlyProfile;
use nta8800_model::zoning::UsageFunction;

use crate::errors::{DemandCalcResult, DemandError};

/// Warmteproductie per bewoner in W, personen en apparatuur (formule 7.21).
const HEAT_PER_OCCUPANT_W: f64 = 180.0;

/// Projectwaarde in W/m² voor functies zonder rij in tabel 7.2/7.3 (industrie,
/// overig). Geen normwaarde; voor deze functies geldt ook geen BENG-eis.
pub const FLUX_WITHOUT_NORM_VALUE: f64 = 3.5;

/// Gemiddeld aantal bewoners per woonfunctie `N_P;woon` bij `x = A_g/N_woon`
/// (formules 7.22-7.24, p. 177-178).
#[must_use]
pub fn n_p_woon(area_per_dwelling_m2: f64) -> f64 {
    let x = area_per_dwelling_m2;
    if x <= 30.0 {
        1.0
    } else if x <= 100.0 {
        2.28 - (1.28 / 70.0) * (100.0 - x)
    } else {
        1.28 + 0.01 * x
    }
}

/// Gebruiksfuncties met een eigen rij in tabel 7.2 en 7.3.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[allow(missing_docs)] // de namen volgen de tabelrijen
pub enum InternalLoadFunction {
    BijeenkomstKinderopvang,
    BijeenkomstOverig,
    Cel,
    ZorgMetBedgebied,
    ZorgOverig,
    Kantoor,
    Logies,
    Onderwijs,
    Sport,
    Winkel,
}

impl InternalLoadFunction {
    /// `(q_Oc, f_τ, q_A)` uit tabel 7.2 en 7.3 in W/m², -, W/m².
    #[must_use]
    pub const fn table_values(self) -> (f64, f64, f64) {
        match self {
            Self::BijeenkomstKinderopvang => (10.0, 0.30, 1.0),
            Self::BijeenkomstOverig => (10.0, 0.15, 1.0),
            Self::Cel => (3.0, 0.80, 2.0),
            Self::ZorgMetBedgebied => (5.0, 0.80, 4.0),
            Self::ZorgOverig => (5.0, 0.30, 3.0),
            Self::Kantoor => (5.0, 0.30, 4.0),
            Self::Logies => (3.0, 0.40, 2.0),
            Self::Onderwijs => (10.0, 0.30, 2.0),
            Self::Sport => (3.0, 0.30, 1.0),
            Self::Winkel => (3.0, 0.40, 3.0),
        }
    }

    /// Personen + apparatuur in W/m² (formules 7.26 en 7.27).
    #[must_use]
    pub fn flux_w_per_m2(self) -> f64 {
        let (q_oc, f_tau, q_a) = self.table_values();
        q_oc * f_tau + q_a
    }
}

/// Interne warmtelast-flux per m² vloeroppervlak, per maand.
///
/// Eenheid: W/m² (= J/(s·m²)). De conversie naar MJ/maand gebeurt in
/// [`crate::calc::internal_gains::monthly_internal_gains`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct InternalGains {
    /// Maandelijks profiel van de interne warmtelast `Φ_int` in W/m².
    pub heat_flux_per_m2: MonthlyProfile<f64>,
}

impl InternalGains {
    /// Construct met expliciet maandprofiel.
    ///
    /// # Errors
    /// - [`DemandError::InvalidInternalHeatFlux`] als een maand-waarde negatief
    ///   of niet-eindig is.
    pub fn new(profile: MonthlyProfile<f64>) -> DemandCalcResult<Self> {
        for (_, &v) in profile.iter() {
            if !v.is_finite() || v < 0.0 {
                return Err(DemandError::InvalidInternalHeatFlux { flux_w_per_m2: v });
            }
        }
        Ok(Self {
            heat_flux_per_m2: profile,
        })
    }

    /// Woningbouw: formule 7.21 als constante flux `180 · N_woon · N_P / A_g`.
    ///
    /// De maandlengte valt weg, dus deze flux geeft formule 7.21 exact terug.
    /// Een oppervlakte of aantal ≤ 0 geeft nul.
    #[must_use]
    pub fn woningbouw(floor_area_m2: f64, n_woon: f64) -> Self {
        let flux = if floor_area_m2 > 0.0 && n_woon > 0.0 {
            HEAT_PER_OCCUPANT_W * n_woon * n_p_woon(floor_area_m2 / n_woon) / floor_area_m2
        } else {
            0.0
        };
        Self {
            heat_flux_per_m2: MonthlyProfile::from_constant(flux),
        }
    }

    /// Utiliteit: personen + apparatuur voor één functie (tabel 7.2 en 7.3).
    #[must_use]
    pub fn utiliteit(functie: InternalLoadFunction) -> Self {
        Self {
            heat_flux_per_m2: MonthlyProfile::from_constant(functie.flux_w_per_m2()),
        }
    }

    /// Interne warmtelast bij alleen een globale gebruiksfunctie.
    ///
    /// Woonfunctie rekent met één woning van `floor_area_m2`. Zonder subtype
    /// gelden bijeenkomst en gezondheidszorg als "overig". Industrie en overige
    /// gebruiksfunctie staan niet in tabel 7.2/7.3 en houden
    /// [`FLUX_WITHOUT_NORM_VALUE`].
    #[must_use]
    pub fn forfaitair(usage: UsageFunction, floor_area_m2: f64) -> Self {
        use InternalLoadFunction as F;
        let functie = match usage {
            UsageFunction::Woonfunctie => return Self::woningbouw(floor_area_m2, 1.0),
            UsageFunction::Bijeenkomstfunctie => F::BijeenkomstOverig,
            UsageFunction::Celfunctie => F::Cel,
            UsageFunction::Gezondheidszorgfunctie => F::ZorgOverig,
            UsageFunction::Kantoorfunctie => F::Kantoor,
            UsageFunction::Logiesfunctie => F::Logies,
            UsageFunction::Onderwijsfunctie => F::Onderwijs,
            UsageFunction::Sportfunctie => F::Sport,
            UsageFunction::Winkelfunctie => F::Winkel,
            UsageFunction::Industriefunctie | UsageFunction::OverigeGebruiksfunctie => {
                return Self {
                    heat_flux_per_m2: MonthlyProfile::from_constant(FLUX_WITHOUT_NORM_VALUE),
                }
            }
        };
        Self::utiliteit(functie)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use nta8800_model::time::Month;

    #[test]
    fn woonfunctie_volgt_formule_7_21() {
        // 100 m²: N_P = 2,28 → 180 · 2,28 / 100 = 4,104 W/m².
        let g = InternalGains::forfaitair(UsageFunction::Woonfunctie, 100.0);
        assert!((g.heat_flux_per_m2[Month::Januari] - 4.104).abs() < 1e-9);
        // 30 m²: één bewoner → 6 W/m²; 150 m²: N_P = 2,78 → 3,336 W/m².
        let klein = InternalGains::woningbouw(30.0, 1.0);
        assert!((klein.heat_flux_per_m2[Month::Juli] - 6.0).abs() < 1e-9);
        let groot = InternalGains::woningbouw(150.0, 1.0);
        assert!((groot.heat_flux_per_m2[Month::Juli] - 3.336).abs() < 1e-9);
        // Twee woningen van 100 m² geven dezelfde flux als één.
        let twee = InternalGains::woningbouw(200.0, 2.0);
        assert!((twee.heat_flux_per_m2[Month::Juli] - 4.104).abs() < 1e-9);
    }

    #[test]
    fn utiliteit_volgt_tabel_7_2_en_7_3() {
        use InternalLoadFunction as F;
        for (functie, verwacht) in [
            (F::BijeenkomstKinderopvang, 4.0),
            (F::BijeenkomstOverig, 2.5),
            (F::Cel, 4.4),
            (F::ZorgMetBedgebied, 8.0),
            (F::ZorgOverig, 4.5),
            (F::Kantoor, 5.5),
            (F::Logies, 3.2),
            (F::Onderwijs, 5.0),
            (F::Sport, 1.9),
            (F::Winkel, 4.2),
        ] {
            assert!((functie.flux_w_per_m2() - verwacht).abs() < 1e-9, "{functie:?}");
        }
    }

    #[test]
    fn forfaitair_alle_functies_positief() {
        for usage in [
            UsageFunction::Woonfunctie,
            UsageFunction::Bijeenkomstfunctie,
            UsageFunction::Celfunctie,
            UsageFunction::Gezondheidszorgfunctie,
            UsageFunction::Industriefunctie,
            UsageFunction::Kantoorfunctie,
            UsageFunction::Logiesfunctie,
            UsageFunction::Onderwijsfunctie,
            UsageFunction::Sportfunctie,
            UsageFunction::Winkelfunctie,
            UsageFunction::OverigeGebruiksfunctie,
        ] {
            let g = InternalGains::forfaitair(usage, 100.0);
            for (_m, &v) in g.heat_flux_per_m2.iter() {
                assert!(v > 0.0, "{usage:?}: Φ_int ≤ 0");
                assert!(v < 10.0, "{usage:?}: Φ_int > 10 W/m² is onrealistisch");
            }
        }
    }

    #[test]
    fn new_rejects_negative_flux() {
        let profile =
            MonthlyProfile::new([3.0, 3.0, 3.0, 3.0, 3.0, 3.0, 3.0, 3.0, 3.0, 3.0, 3.0, -1.0]);
        let err = InternalGains::new(profile).unwrap_err();
        assert!(matches!(err, DemandError::InvalidInternalHeatFlux { .. }));
    }

    #[test]
    fn serde_round_trip() {
        let g = InternalGains::forfaitair(UsageFunction::Kantoorfunctie, 100.0);
        let json = serde_json::to_string(&g).unwrap();
        let back: InternalGains = serde_json::from_str(&json).unwrap();
        assert_eq!(g, back);
    }
}
