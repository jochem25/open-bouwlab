//! WTW en vorstbeveiliging, ISSO 51:2023 bijlage C, formule C.1 en opmerking 1
//! (p. 85): θ_t = f_vv · η · (θ_r − θ_e) + θ_e.

use isso51_core::model::{enums::*, VentilationConfig};

fn supply_temperature(efficiency: Option<f64>, frost: Option<FrostProtectionType>) -> f64 {
    VentilationConfig {
        system_type: VentilationSystemType::SystemD,
        has_heat_recovery: true,
        heat_recovery_efficiency: efficiency,
        frost_protection: frost,
        supply_temperature: None,
        has_preheating: false,
        preheating_temperature: None,
    }
    .effective_supply_temperature(-10.0, 20.0)
}

#[test]
fn unknown_or_freezing_unit_gets_75_percent_of_the_efficiency() {
    use FrostProtectionType::*;
    for frost in [None, Some(Unknown), Some(CentralReducedSpeed), Some(DecentralReducedSpeed)] {
        let theta_t = supply_temperature(Some(0.8), frost);
        assert!((theta_t - 8.0).abs() < 1e-9, "{frost:?}: {theta_t}");
    }
}

#[test]
fn preheating_and_enthalpy_get_the_full_efficiency() {
    use FrostProtectionType::*;
    for frost in [
        CentralPreheating,
        DecentralPreheating,
        ElectricPreheating,
        CentralEnthalpy,
        DecentralEnthalpy,
    ] {
        let theta_t = supply_temperature(Some(0.8), Some(frost));
        assert!((theta_t - 14.0).abs() < 1e-9, "{frost:?}: {theta_t}");
    }
}

#[test]
fn without_efficiency_table_2_14_applies() {
    assert_eq!(supply_temperature(None, None), 10.0);
    assert_eq!(supply_temperature(None, Some(FrostProtectionType::CentralPreheating)), 16.0);
}
