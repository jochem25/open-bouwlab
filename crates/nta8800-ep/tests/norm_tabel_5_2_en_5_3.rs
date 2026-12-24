//! Review O-2026-12-24-01 DEEL A, deelreviewer rev-nta-demand-ep.
//! Repro-tests tegen NTA 8800:2025+C1:2026 tabel 5.2/5.3 (h5-deel1) en Bbl
//! tabel 4.148A / art. 4.149b (kennis-v2/wet/bbl__afdeling-4-4.md, editie 2026-09-24/0).
//!
//! `a6_xx_` en `ok_` toetsen beide de normwaarde.

use nta8800_ep::calc::co2_factor::co2_factor;
use nta8800_ep::calc::primary_energy::primary_factor;
use nta8800_ep::{tojuli_zone, BblGebruiksfunctie, BengLimits, EnergyCarrier};

const MJ_PER_KWH: f64 = 3.6;

// ---------------------------------------------------------------------------
// A6-05: f_P;del voor externe warmtelevering zonder kwaliteitsverklaring is 0,9
// (tabel 5.2, p. 94-95, h5-deel1 r. 1420-1500), niet 0,0.
// ---------------------------------------------------------------------------
#[test]
fn a6_05_primaire_factor_externe_warmte_forfait_tabel_5_2() {
    let f = primary_factor(EnergyCarrier::Stadswarmte).expect("factor");
    assert!(
        (f - 0.9).abs() < 1e-9,
        "f_P;del;dh forfait: norm 0,9 (tabel 5.2), code {f}"
    );
}

// ---------------------------------------------------------------------------
// A6-06: K_CO2 per energiedrager uit tabel 5.3 (p. 97-98, kg CO2eq/kWh):
// elektriciteit 0,268; aardgas 0,218; externe warmte 0,09. Code werkt in kg/MJ,
// dus delen door 3,6. Verwacht: 0,0744 / 0,0606 / 0,0250. Code: 0,0900 / 0,0506 / 0,0270.
// ---------------------------------------------------------------------------
#[test]
fn a6_06_co2_factor_elektriciteit_tabel_5_3() {
    let k = co2_factor(EnergyCarrier::Elektriciteit).expect("factor");
    let norm = 0.268 / MJ_PER_KWH;
    assert!((k - norm).abs() < 1e-3, "K_CO2 el: norm {norm:.4} kg/MJ, code {k:.4}");
}

#[test]
fn a6_06_co2_factor_aardgas_tabel_5_3() {
    let k = co2_factor(EnergyCarrier::Aardgas).expect("factor");
    let norm = 0.218 / MJ_PER_KWH;
    assert!((k - norm).abs() < 1e-3, "K_CO2 gas: norm {norm:.4} kg/MJ, code {k:.4}");
}

#[test]
fn a6_06_co2_factor_externe_warmte_tabel_5_3() {
    let k = co2_factor(EnergyCarrier::Stadswarmte).expect("factor");
    let norm = 0.09 / MJ_PER_KWH;
    assert!((k - norm).abs() < 1e-3, "K_CO2 dh: norm {norm:.4} kg/MJ, code {k:.4}");
}

// ---------------------------------------------------------------------------
// ok: Bbl tabel 4.148A (editie 2026-09-24/0) en art. 4.149b
// ---------------------------------------------------------------------------

#[test]
fn ok_bbl_4_148a_woongebouw() {
    let l = BengLimits::for_bbl_functie(BblGebruiksfunctie::Woongebouw, 1.83).unwrap();
    assert!((l.beng1_max_kwh_per_m2 - 65.0).abs() < 1e-9);
    assert!((l.beng2_max_kwh_per_m2 - 50.0).abs() < 1e-9);
    assert!((l.beng3_min_pct - 40.0).abs() < 1e-9);
    let l2 = BengLimits::for_bbl_functie(BblGebruiksfunctie::Woongebouw, 2.0).unwrap();
    assert!((l2.beng1_max_kwh_per_m2 - 70.0).abs() < 1e-9); // 55 + 30 x 0,5
    let l3 = BengLimits::for_bbl_functie(BblGebruiksfunctie::Woongebouw, 3.5).unwrap();
    assert!((l3.beng1_max_kwh_per_m2 - 125.0).abs() < 1e-9); // 100 + 50 x 0,5
}

#[test]
fn ok_bbl_4_148a_andere_woonfunctie() {
    let l = BengLimits::for_bbl_functie(BblGebruiksfunctie::AndereWoonfunctie, 1.5).unwrap();
    assert!((l.beng1_max_kwh_per_m2 - 55.0).abs() < 1e-9);
    assert!((l.beng2_max_kwh_per_m2 - 30.0).abs() < 1e-9);
    assert!((l.beng3_min_pct - 50.0).abs() < 1e-9);
}

#[test]
fn ok_bbl_4_148a_utiliteit() {
    let k = BengLimits::for_bbl_functie(BblGebruiksfunctie::Kantoorfunctie, 2.3).unwrap();
    assert!((k.beng1_max_kwh_per_m2 - 105.0).abs() < 1e-9); // 90 + 30 x 0,5
    assert!((k.beng2_max_kwh_per_m2 - 40.0).abs() < 1e-9);
    assert!((k.beng3_min_pct - 30.0).abs() < 1e-9);
    let c = BengLimits::for_bbl_functie(BblGebruiksfunctie::Celfunctie, 2.8).unwrap();
    assert!((c.beng1_max_kwh_per_m2 - 195.0).abs() < 1e-9); // 160 + 35 x 1,0
    assert!((c.beng2_max_kwh_per_m2 - 120.0).abs() < 1e-9);
    let z = BengLimits::for_bbl_functie(BblGebruiksfunctie::GezondheidszorgMetBedgebied, 5.0)
        .unwrap();
    assert!((z.beng1_max_kwh_per_m2 - 350.0).abs() < 1e-9);
    assert!((z.beng2_max_kwh_per_m2 - 130.0).abs() < 1e-9);
    let s = BengLimits::for_bbl_functie(BblGebruiksfunctie::Sportfunctie, 2.8).unwrap();
    assert!((s.beng1_max_kwh_per_m2 - 55.0).abs() < 1e-9); // 40 + 15 x 1,0
    assert!((s.beng2_max_kwh_per_m2 - 90.0).abs() < 1e-9);
    let o = BengLimits::for_bbl_functie(BblGebruiksfunctie::Onderwijsfunctie, 1.0).unwrap();
    assert!((o.beng1_max_kwh_per_m2 - 190.0).abs() < 1e-9);
    assert!((o.beng2_max_kwh_per_m2 - 70.0).abs() < 1e-9);
    assert!((o.beng3_min_pct - 40.0).abs() < 1e-9);
}

#[test]
fn ok_bbl_4_149b_tojuli_1_20_en_gto_450() {
    let zone = tojuli_zone(&[], 744.0, false);
    assert!((zone.limit_k - 1.20).abs() < 1e-12);
    assert!((zone.gto_limit_hours - 450.0).abs() < 1e-12);
}

#[test]
fn ok_tabel_5_2_elektriciteit_en_aardgas() {
    assert!((primary_factor(EnergyCarrier::Elektriciteit).unwrap() - 1.45).abs() < 1e-9);
    assert!((primary_factor(EnergyCarrier::Aardgas).unwrap() - 1.0).abs() < 1e-9);
}
