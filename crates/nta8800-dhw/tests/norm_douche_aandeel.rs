//! Tapwater: douche-aandeel (tabel 13.7) en behoefte (formule 13.15-13.18).
//! Herkomst: review O-2026-12-24-01, bevinding A5-02.

use nta8800_dhw::model::recovery::douche_aandeel;
use nta8800_dhw::DhwDemand;
use nta8800_model::zoning::UsageFunction;

#[test]
fn douche_aandeel_woonfunctie_0_80() {
    assert_eq!(douche_aandeel(UsageFunction::Woonfunctie), 0.80);
}

#[test]
fn behoefte_woning_100m2() {
    // (13.15)-(13.18): A_g = 100 m2, N_woon = 1 -> N_P = 2,28;
    // Q = 856 kWh * 2,28 = 1951,68 kWh = 7026,05 MJ.
    let d = DhwDemand::forfaitair_woningbouw(100.0).unwrap();
    let annual: f64 = d.monthly_demand.as_array().iter().sum();
    assert!((annual - 856.0 * 2.28 * 3.6).abs() < 0.5, "gemeten {annual} MJ");
}
