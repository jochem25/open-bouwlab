//! Bepaling van de correctiefactor f_BACS (NTA 8800 §5.5.8.1, p. 99-100).

use nta8800_model::zoning::UsageFunction;

use crate::model::{AutomationConfig, BacsClass, InstallationPower};
use crate::result::AutomationFactors;

/// f_BACS als het vereiste gebouwautomatiseringssysteem ontbreekt.
pub const F_BACS_INSUFFICIENT: f64 = 1.05;

/// Bepaalt f_BACS voor de energiefuncties verwarming en koeling.
///
/// De factor is 1,05 als alle drie gelden:
///
/// 1. het gebouw is utiliteitsbouw;
/// 2. een verwarmings- of koelsysteem heeft meer dan 290 kW thermisch vermogen,
///    of het vermogen is niet vast te stellen;
/// 3. er is geen gebouwautomatiseringssysteem, of het voldoet alleen aan klasse
///    D voor de regelingen, of aan klasse C of D voor het energiemanagement.
///
/// In alle andere gevallen is de factor 1,0. Tapwater, verlichting en ventilatie
/// krijgen volgens de norm geen correctie.
///
/// ```
/// use nta8800_automation::{
///     calculate_automation_factors, AutomationConfig, BacsClass, InstallationPower,
/// };
/// use nta8800_model::zoning::UsageFunction;
///
/// let f = calculate_automation_factors(
///     &AutomationConfig::uniform(BacsClass::D),
///     UsageFunction::Kantoorfunctie,
///     InstallationPower::Above290Kw,
/// );
/// assert_eq!(f.f_bacs, 1.05);
/// ```
#[must_use]
pub fn calculate_automation_factors(
    config: &AutomationConfig,
    usage_function: UsageFunction,
    power: InstallationPower,
) -> AutomationFactors {
    let in_scope = usage_function != UsageFunction::Woonfunctie
        && power != InstallationPower::UpTo290Kw;
    let sufficient = match config {
        AutomationConfig::None => false,
        AutomationConfig::Installed {
            control,
            energy_management,
        } => {
            *control != BacsClass::D
                && matches!(energy_management, BacsClass::A | BacsClass::B)
        }
    };
    if in_scope && !sufficient {
        AutomationFactors {
            f_bacs: F_BACS_INSUFFICIENT,
        }
    } else {
        AutomationFactors::unity()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn factor(config: AutomationConfig, usage: UsageFunction, power: InstallationPower) -> f64 {
        calculate_automation_factors(&config, usage, power).f_bacs
    }

    #[test]
    fn woningbouw_krijgt_nooit_een_correctie() {
        for class in BacsClass::all_ordered() {
            let f = factor(
                AutomationConfig::uniform(class),
                UsageFunction::Woonfunctie,
                InstallationPower::Above290Kw,
            );
            assert!((f - 1.0).abs() < 1e-12, "{class:?}");
        }
        let zonder = factor(
            AutomationConfig::None,
            UsageFunction::Woonfunctie,
            InstallationPower::Unknown,
        );
        assert!((zonder - 1.0).abs() < 1e-12);
    }

    #[test]
    fn utiliteit_tot_290_kw_krijgt_geen_correctie() {
        let f = factor(
            AutomationConfig::None,
            UsageFunction::Kantoorfunctie,
            InstallationPower::UpTo290Kw,
        );
        assert!((f - 1.0).abs() < 1e-12);
    }

    #[test]
    fn utiliteit_boven_290_kw_of_onbekend_volgt_de_klassen() {
        use BacsClass::{A, B, C, D};
        for power in [InstallationPower::Above290Kw, InstallationPower::Unknown] {
            for (control, energy_management, verwacht) in [
                (A, A, 1.0),
                (C, B, 1.0),
                (D, A, 1.05),
                (C, C, 1.05),
                (B, D, 1.05),
            ] {
                let f = factor(
                    AutomationConfig::Installed {
                        control,
                        energy_management,
                    },
                    UsageFunction::Winkelfunctie,
                    power,
                );
                assert!(
                    (f - verwacht).abs() < 1e-12,
                    "{control:?}/{energy_management:?} bij {power:?}: {f}"
                );
            }
            let zonder = factor(AutomationConfig::None, UsageFunction::Winkelfunctie, power);
            assert!((zonder - 1.05).abs() < 1e-12);
        }
    }
}
