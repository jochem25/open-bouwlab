//! Normwaarden hoofdstuk 7 en 17 (NTA 8800:2025+C1:2026).
//! Herkomst: review O-2026-12-24-01, bevindingen A6-01 en A6-02.

use nta8800_demand::calc::shading::{fsh_with, obstruction_g_factor, SolarBalance};
use nta8800_demand::calc::{internal_gains, monthly_balance, utilization};
use nta8800_demand::model::InternalGains;
use nta8800_model::location::{Orientation, Tilt};
use nta8800_model::time::Month;
use nta8800_model::zoning::UsageFunction;
use nta8800_model::{Obstruction, ShadingControl};

fn rel_eq(a: f64, b: f64, tol: f64) -> bool {
    (a - b).abs() <= tol * b.abs().max(1e-12)
}

// ---------------------------------------------------------------------------
// A6-01: interne warmtewinst woningbouw volgt formule 7.21-7.24 (180 W per
// bewoner, N_P;woon uit A_g), niet een vaste 3,0 W/m2.
// Bron: NTA 8800:2025+C1:2026 7.5.2.1 p. 177-178 (h7-deel1 r. 627-665).
// Invoer: 1 woonfunctie, A_g = 100 m2, januari (744 h).
// Norm: N_P = 2,28 - 1,28/70 x (100 - 100) = 2,28; Q = 180 x 1 x 2,28 x 0,001 x 744
//       = 305,3 kWh = 1099,2 MJ.  Code: 3,0 x 100 x 744 x 0,0036 = 803,5 MJ.
// ---------------------------------------------------------------------------
#[test]
fn a6_01_interne_winst_woonfunctie_100m2_januari_formule_7_21() {
    let g = InternalGains::forfaitair(UsageFunction::Woonfunctie, 100.0);
    let q = internal_gains::monthly_internal_gains(&g, 100.0);
    let norm_mj = 180.0 * 1.0 * 2.28 * 0.001 * 744.0 * 3.6;
    assert!(
        rel_eq(q[Month::Januari], norm_mj, 0.01),
        "Q_int januari: code {:.1} MJ, norm (7.21) {:.1} MJ",
        q[Month::Januari],
        norm_mj
    );
}

// ---------------------------------------------------------------------------
// A6-02: interne warmtewinst utiliteit volgt 7.25-7.27 met tabel 7.2 (q_Oc x f_tau)
// en tabel 7.3 (q_A). Kantoorfunctie: 5 x 0,30 + 4 = 5,5 W/m2 (nog zonder de
// terugwinbare verliezen van verlichting en tapwater, 7.5.3.3/7.5.3.4).
// Bron: h7-deel1 r. 667-752, p. 178-180. Invoer: A_g = 200 m2, juli (744 h).
// Norm (ondergrens): 5,5 x 200 x 744 x 0,0036 = 2946,2 MJ. Code: 4,0 -> 2142,7 MJ.
// ---------------------------------------------------------------------------
#[test]
fn a6_02_interne_winst_kantoor_200m2_juli_tabel_7_2_en_7_3() {
    let g = InternalGains::forfaitair(UsageFunction::Kantoorfunctie, 200.0);
    let q = internal_gains::monthly_internal_gains(&g, 200.0);
    let norm_min_mj = (5.0 * 0.30 + 4.0) * 200.0 * 744.0 * 0.0036;
    assert!(
        q[Month::Juli] >= norm_min_mj * 0.99,
        "Q_int juli kantoor: code {:.1} MJ, norm-ondergrens (7.26+7.27) {:.1} MJ",
        q[Month::Juli],
        norm_min_mj
    );
}

// ---------------------------------------------------------------------------
// ok: geverifieerde waarden
// ---------------------------------------------------------------------------

/// Tabel 7.7 (p. 200): handbediend woningbouw, verticaal Zuid: maart 0,68, juli 0,59.
#[test]
fn ok_tabel_7_7_handbediend_zuid_verticaal() {
    let p = fsh_with(Orientation::Zuid, Tilt::VERTICAL, ShadingControl::ManualResidential);
    assert!((p[Month::Maart] - 0.68).abs() < 1e-9);
    assert!((p[Month::Juli] - 0.59).abs() < 1e-9);
    assert!(p[Month::Januari].abs() < 1e-9);
}

/// Tabel 7.9 (p. 202): automatisch, verticaal Zuid januari 0,86; horizontaal mei 0,92.
#[test]
fn ok_tabel_7_9_automatisch() {
    let z = fsh_with(Orientation::Zuid, Tilt::VERTICAL, ShadingControl::Automatic);
    assert!((z[Month::Januari] - 0.86).abs() < 1e-9);
    let h = fsh_with(Orientation::Horizontaal, Tilt::HORIZONTAL, ShadingControl::Automatic);
    assert!((h[Month::Mei] - 0.92).abs() < 1e-9);
}

/// Tabel 17.4 (p. 708-709): minimale belemmering, warmte, Zuid verticaal:
/// januari 0,23, november 0,61, december 0,19.
#[test]
fn ok_tabel_17_4_minimale_belemmering_zuid() {
    let p = obstruction_g_factor(
        Obstruction::Minimal,
        Orientation::Zuid,
        Tilt::VERTICAL,
        SolarBalance::Heating,
    );
    assert!((p[Month::Januari] - 0.23).abs() < 1e-9);
    assert!((p[Month::November] - 0.61).abs() < 1e-9);
    assert!((p[Month::December] - 0.19).abs() < 1e-9);
}

/// Tabel 17.5 (p. 715): minimale belemmering, koude: 1,00 elke maand.
#[test]
fn ok_tabel_17_5_koude_is_een() {
    let p = obstruction_g_factor(
        Obstruction::Minimal,
        Orientation::Zuid,
        Tilt::VERTICAL,
        SolarBalance::Cooling,
    );
    for m in Month::all() {
        assert!((p[m] - 1.0).abs() < 1e-12);
    }
}

/// Tabel 17.8 (p. 722): overstek Zuid, 0,5 <= h_o < 1,0: februari 0,60, oktober 0,51.
#[test]
fn ok_tabel_17_8_overstek_zuid_klasse_midden() {
    let p = obstruction_g_factor(
        Obstruction::Overhang { h_o: 0.7 },
        Orientation::Zuid,
        Tilt::VERTICAL,
        SolarBalance::Heating,
    );
    assert!((p[Month::Februari] - 0.60).abs() < 1e-9);
    assert!((p[Month::Oktober] - 0.51).abs() < 1e-9);
}

/// Formule 7.51/7.56: a = a_0 + tau/tau_0 met a_0 = 1,0 en tau_0 = 15 h.
/// Formule 7.47/7.53: gamma = 1 -> eta = a/(a+1).
#[test]
fn ok_a_parameter_en_eta_bij_gamma_1() {
    assert!((utilization::A_0_MONTHLY - 1.0).abs() < 1e-12);
    assert!((utilization::TAU_0_MONTHLY_HOURS - 15.0).abs() < 1e-12);
    let a = utilization::a_parameter(15.0);
    assert!((a - 2.0).abs() < 1e-12);
    assert!((utilization::utilization_heating(1.0, a) - 2.0 / 3.0).abs() < 1e-12);
    assert!((utilization::utilization_cooling(1.0, a) - 2.0 / 3.0).abs() < 1e-12);
}

/// Formule 7.6: 1/gamma_C > 2,0 => Q_C;nd = 0 (poort werkt bij Q_ht/Q_gn > 2).
#[test]
fn ok_poort_formule_7_6() {
    let q = monthly_balance::cooling_demand_gated(3000.0, 1000.0, 0.5);
    assert!(q.abs() < 1e-12);
    let q2 = monthly_balance::cooling_demand_gated(1900.0, 1000.0, 0.5);
    assert!((q2 - 50.0).abs() < 1e-9);
}
