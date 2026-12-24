//! f_BACS volgens NTA 8800:2025+C1:2026 §5.5.8 (p. 99-100).
//! Herkomst: review O-2026-12-24-01, bevinding A5-04.

use nta8800_automation::{
    calculate_automation_factors, AutomationConfig, BacsClass, InstallationPower,
};
use nta8800_model::zoning::UsageFunction;

const POWERS: [InstallationPower; 3] = [
    InstallationPower::Above290Kw,
    InstallationPower::UpTo290Kw,
    InstallationPower::Unknown,
];

#[test]
fn woonfunctie_geen_bacs_correctie() {
    for class in BacsClass::all_ordered() {
        for power in POWERS {
            let f = calculate_automation_factors(
                &AutomationConfig::uniform(class),
                UsageFunction::Woonfunctie,
                power,
            );
            assert_eq!(f.f_bacs, 1.0, "{class:?} {power:?}");
        }
    }
}

#[test]
fn utiliteit_kent_alleen_1_0_en_1_05() {
    for class in BacsClass::all_ordered() {
        for power in POWERS {
            let f = calculate_automation_factors(
                &AutomationConfig::uniform(class),
                UsageFunction::Kantoorfunctie,
                power,
            )
            .f_bacs;
            assert!(f == 1.0 || f == 1.05, "{class:?} {power:?}: {f}");
        }
    }
}
