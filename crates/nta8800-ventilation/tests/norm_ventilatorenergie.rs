//! Ventilatorenergie volgens NTA 8800:2025+C1:2026 formule 11.132.
//! Herkomst: review O-2026-12-24-01, bevinding A5-01.

use nta8800_ventilation::calc::fan_energy::fan_energy_mj;

/// (11.132): E_V;el = P_eff * t_mi / f_prac;vent / 1000 kWh, f_prac;vent = 0,9
/// (h11-deel3, 11.4.2.2, p. 512-513, normatief).
const F_PRAC_VENT: f64 = 0.9;

#[test]
fn norm_fan_energy_met_fprac_vent_0_9() {
    // Normconform: 100,44 / 0,9 = 111,6 MJ.
    let w = fan_energy_mj(0.125, 2.0, 150.0, 744.0);
    let norm = 0.125 * 2.0 * 150.0 * 744.0 * 3600.0 / 1e6 / F_PRAC_VENT;
    assert!(
        (w - norm).abs() < 1e-6,
        "A5-01: fan_energy_mj = {w} MJ, norm (11.132) met f_prac;vent 0,9 = {norm} MJ (code 10 % te laag)"
    );
}

