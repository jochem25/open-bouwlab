//! Regeling verwarming: een betere regeling kost nooit meer energie (NTA 8800
//! §9.3.2, tabel 9.4). Herkomst: review O-2026-12-24-01, bevinding A5-03.

use nta8800_demand::{DemandBreakdown, DemandResult};
use nta8800_heating::{
    calculate_heating, ControlSystem, DistributionSystem, EmissionSystem, GenerationSystem,
    HRClass, HeatEmission, HeatingTemperatures,
};
use nta8800_model::time::{Month, MonthlyProfile};

fn demand_10gj_januari() -> DemandResult {
    let mut m = [0.0_f64; 12];
    m[0] = 10_000.0;
    DemandResult {
        monthly_heating_demand: MonthlyProfile::new(m),
        monthly_cooling_demand: MonthlyProfile::from_constant(0.0),
        annual_heating_demand: 10_000.0,
        annual_cooling_demand: 0.0,
        breakdown: DemandBreakdown {
            monthly_q_ht: MonthlyProfile::from_constant(0.0),
            monthly_q_gn: MonthlyProfile::from_constant(0.0),
            monthly_q_sol: MonthlyProfile::from_constant(0.0),
            monthly_q_int: MonthlyProfile::from_constant(0.0),
            monthly_utilization_heating: MonthlyProfile::from_constant(0.0),
            monthly_utilization_cooling: MonthlyProfile::from_constant(0.0),
            time_constant_hours: 48.0,
        },
    }
}

fn q_use_jan(control: ControlSystem) -> f64 {
    let r = calculate_heating(
        &demand_10gj_januari(),
        &HeatEmission::new(EmissionSystem::RadiatorHighTemp).with_control(control),
        &DistributionSystem::default_insulated(),
        &GenerationSystem::HRBoiler { class: HRClass::HR107 },
        &HeatingTemperatures {
            setpoint_c: 20.0,
            outdoor_c: MonthlyProfile::from_constant(0.0),
        },
    )
    .unwrap();
    r.monthly_q_h_use[Month::Januari]
}

#[test]
fn betere_regeling_kost_niet_meer_energie() {
    let kamerthermostaat = q_use_jan(ControlSystem::MainRoomThermostat);
    let individueel = q_use_jan(ControlSystem::IndividualPerRoom);
    assert!(
        individueel < kamerthermostaat,
        "individueel {individueel:.1} MJ, kamerthermostaat {kamerthermostaat:.1} MJ"
    );
    // 0,35 + 1,5 + 0,7 = 2,55 K: verlies 2,55 / 22,55.
    let verwacht = 10_000.0 * (1.0 + 2.55 / 22.55) / (0.95 * 0.95);
    assert!((individueel - verwacht).abs() < 1e-6);
}
