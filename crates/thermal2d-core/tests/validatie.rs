//! Validatiegevallen uit `tests/verification/thermal2d_*` (bronnen: `bron.md`
//! per map) en controles met een gesloten oplossing.

use std::f64::consts::PI;

use serde_json::Value;
use thermal2d_core::{
    bereken, Deel1d, Fout, Invoer, Meetpunt, Rand, RandSoort, RasterInstelling, Rechthoek, Uitvoer,
};

fn lees(geval: &str, bestand: &str) -> String {
    let pad = format!(
        "{}/../../tests/verification/thermal2d_{geval}/{bestand}",
        env!("CARGO_MANIFEST_DIR")
    );
    std::fs::read_to_string(&pad).unwrap_or_else(|e| panic!("{pad}: {e}"))
}

fn invoer(geval: &str) -> Invoer {
    serde_json::from_str(&lees(geval, "input.json")).unwrap()
}

/// Rekent een geval door en toetst elke gepubliceerde waarde.
fn toets_geval(geval: &str) -> Uitvoer {
    let uit = bereken(&invoer(geval)).unwrap();
    let verwacht: Value = serde_json::from_str(&lees(geval, "expected.json")).unwrap();
    let temperaturen = verwacht["temperaturen"].as_object().unwrap();
    let tolerantie = verwacht["tolerantie_t"].as_f64().unwrap();
    assert_eq!(temperaturen.len(), uit.meetpunten.len());
    let mut grootste = 0.0_f64;
    for m in &uit.meetpunten {
        let ref_t = temperaturen[&m.naam].as_f64().unwrap();
        let verschil = (m.t - ref_t).abs();
        grootste = grootste.max(verschil);
        assert!(
            verschil <= tolerantie,
            "{}: {:.3} tegen {ref_t}",
            m.naam,
            m.t
        );
    }
    if let Some(q) = verwacht["warmtestroom"].as_f64() {
        let tol = verwacht["tolerantie_warmtestroom"].as_f64().unwrap();
        assert!(
            (uit.warmtestroom - q).abs() <= tol,
            "{} tegen {q}",
            uit.warmtestroom
        );
    }
    println!(
        "{geval}: grootste afwijking {grootste:.3} K, warmtestroom {:.4} W/m, {} cellen, {} iteraties",
        uit.warmtestroom, uit.oplosser.cellen, uit.oplosser.iteraties
    );
    uit
}

#[test]
fn geval_1_gepubliceerde_waarden() {
    toets_geval("iso10211-geval-1");
}

#[test]
fn geval_2_gepubliceerde_waarden() {
    let uit = toets_geval("iso10211-geval-2");
    for m in &uit.meetpunten {
        println!("  {} {:.3}", m.naam, m.t);
    }
}

/// Met een fijner raster loopt de warmtestroom van geval 2 naar de
/// geextrapoleerde waarde van HEAT2 (9,492 W/m, zie `bron.md`).
#[test]
fn geval_2_convergeert_naar_heat2() {
    let mut inv = invoer("iso10211-geval-2");
    let mut vorige = f64::INFINITY;
    for verfijning in [1, 2, 4] {
        inv.raster.verfijning = verfijning;
        let uit = bereken(&inv).unwrap();
        let afwijking = (uit.warmtestroom - 9.492).abs();
        println!(
            "geval 2 verfijning {verfijning}: {:.4} W/m, {} cellen, {} iteraties",
            uit.warmtestroom, uit.oplosser.cellen, uit.oplosser.iteraties
        );
        assert!(afwijking < vorige);
        vorige = afwijking;
    }
    assert!(vorige < 0.005);
}

/// Reeksoplossing voor de hele kolom (breedte b, hoogte h, boven 20, rest 0),
/// los van de gepubliceerde, afgeronde waarden.
#[test]
fn geval_1_analytisch() {
    let mut inv = invoer("iso10211-geval-1");
    inv.raster.max_cel = 10.0;
    let uit = bereken(&inv).unwrap();
    let (b, h) = (800.0, 800.0);
    for m in &uit.meetpunten {
        let t: f64 = (0..60)
            .map(|k| f64::from(2 * k + 1))
            .map(|n| {
                // sinh(a)/sinh(c) zonder overloop.
                let (a, c) = (n * PI * m.y / b, n * PI * h / b);
                let verhouding =
                    (a - c).exp() * (1.0 - (-2.0 * a).exp()) / (1.0 - (-2.0 * c).exp());
                20.0 * 4.0 / (n * PI) * (n * PI * m.x / b).sin() * verhouding
            })
            .sum();
        assert!(
            (m.t - t).abs() < 0.01,
            "{}: {:.4} tegen {t:.4}",
            m.naam,
            m.t
        );
    }
}

#[test]
fn standaardhoek_convergeert_binnen_1_procent() {
    let mut inv = invoer("standaardhoek");
    inv.controle_verdubbeling = true;
    let uit = bereken(&inv).unwrap();
    let v = uit.verdubbeling.unwrap();
    println!(
        "standaardhoek: psi {:.5} -> {:.5} ({:.3} %), cellen {} -> {}, fRsi {:.4} -> {:.4}",
        uit.psi.unwrap(),
        v.psi.unwrap(),
        100.0 * v.verschil_psi.unwrap(),
        uit.oplosser.cellen,
        v.cellen,
        uit.f_rsi.unwrap(),
        v.f_rsi.unwrap()
    );
    assert_eq!(v.cellen, 4 * uit.oplosser.cellen);
    assert!(v.verschil_psi.unwrap() < 0.01);
    assert!((uit.f_rsi.unwrap() - v.f_rsi.unwrap()).abs() < 0.002);
}

fn rand(naam: &str, soort: RandSoort, p: [f64; 4], rs: f64) -> Rand {
    Rand {
        naam: naam.into(),
        soort,
        x1: p[0],
        y1: p[1],
        x2: p[2],
        y2: p[3],
        rs: Some(rs),
    }
}

fn blok(naam: &str, p: [f64; 4], lambda: f64) -> Rechthoek {
    Rechthoek {
        naam: naam.into(),
        x: p[0],
        y: p[1],
        b: p[2],
        h: p[3],
        lambda,
    }
}

/// Wand van 1 m: binnen links, buiten rechts.
fn wand() -> Invoer {
    Invoer {
        t_binnen: 20.0,
        t_buiten: -10.0,
        rechthoeken: vec![
            blok("steen", [0.0, 0.0, 100.0, 1000.0], 1.0),
            blok("isolatie", [100.0, 0.0, 140.0, 1000.0], 0.035),
        ],
        randen: vec![
            rand("binnen", RandSoort::Binnen, [0.0, 0.0, 0.0, 1000.0], 0.13),
            rand(
                "buiten",
                RandSoort::Buiten,
                [240.0, 0.0, 240.0, 1000.0],
                0.04,
            ),
        ],
        delen_1d: vec![],
        meetpunten: vec![Meetpunt {
            naam: "grensvlak".into(),
            x: 100.0,
            y: 333.0,
        }],
        raster: RasterInstelling::default(),
        controle_verdubbeling: false,
    }
}

#[test]
fn wand_1d_is_exact() {
    let mut inv = wand();
    let r = 0.13 + 0.1 + 4.0 + 0.04;
    inv.delen_1d = vec![Deel1d {
        naam: "wand".into(),
        u: 1.0 / r,
        lengte: 1000.0,
    }];
    let uit = bereken(&inv).unwrap();
    assert!((uit.l2d - 1.0 / r).abs() < 1e-8);
    assert!(uit.psi.unwrap().abs() < 1e-8);
    let t = |rx: f64| 20.0 - 30.0 * rx / r;
    assert!((uit.meetpunten[0].t - t(0.23)).abs() < 1e-6);
    assert!((uit.tsi_min.unwrap().t - t(0.13)).abs() < 1e-6);
    assert!((uit.f_rsi.unwrap() - (1.0 - 0.13 / r)).abs() < 1e-8);
}

/// Temperaturen verschuiven of omkeren mag L2D en fRsi niet veranderen.
#[test]
fn l2d_onafhankelijk_van_temperaturen() {
    let basis = bereken(&invoer("standaardhoek")).unwrap();
    for (ti, te) in [(0.0, -20.0), (283.15, 273.15), (5.0, 25.0)] {
        let mut inv = invoer("standaardhoek");
        (inv.t_binnen, inv.t_buiten) = (ti, te);
        let uit = bereken(&inv).unwrap();
        assert!((uit.l2d - basis.l2d).abs() < 1e-7, "Ti {ti}, Te {te}");
        if ti > te {
            assert!((uit.f_rsi.unwrap() - basis.f_rsi.unwrap()).abs() < 1e-7);
        }
    }
}

#[test]
fn latere_rechthoek_ligt_bovenop() {
    let mut inv = wand();
    let zonder = bereken(&inv).unwrap().l2d;
    inv.rechthoeken
        .push(blok("doorgaand staal", [0.0, 495.0, 240.0, 10.0], 50.0));
    let met = bereken(&inv).unwrap();
    assert!(met.l2d > 2.0 * zonder);
    inv.rechthoeken.rotate_right(1);
    assert!((bereken(&inv).unwrap().l2d - zonder).abs() < 1e-8);
}

fn foutmelding(inv: &Invoer) -> String {
    match bereken(inv) {
        Err(Fout::Invoer(m)) => m,
        anders => panic!("invoerfout verwacht, kreeg {:?}", anders.map(|u| u.l2d)),
    }
}

#[test]
fn foute_invoer_geeft_een_melding() {
    let mut inv = wand();
    inv.t_buiten = 20.0;
    assert!(foutmelding(&inv).contains("verschillen"));

    let mut inv = wand();
    inv.randen[0].rs = None;
    assert!(foutmelding(&inv).contains("Rs ontbreekt"));

    let mut inv = wand();
    inv.randen[0].x1 = 50.0;
    inv.randen[0].x2 = 50.0;
    assert!(foutmelding(&inv).contains("niet op de omtrek"));

    let mut inv = wand();
    inv.randen.push(rand(
        "dubbel",
        RandSoort::Binnen,
        [0.0, 0.0, 0.0, 500.0],
        0.13,
    ));
    assert!(foutmelding(&inv).contains("overlappen"));

    let mut inv = wand();
    inv.rechthoeken
        .push(blok("eiland", [500.0, 0.0, 10.0, 10.0], 1.0));
    assert!(foutmelding(&inv).contains("ligt los"));

    let mut inv = wand();
    inv.rechthoeken[0].lambda = 0.0;
    assert!(foutmelding(&inv).contains("lambda"));

    let mut inv = wand();
    inv.meetpunten[0].x = 900.0;
    assert!(foutmelding(&inv).contains("niet in het materiaal"));

    let mut inv = wand();
    inv.rechthoeken[0].h = 1e9;
    assert!(foutmelding(&inv).contains("raster te groot"));
}

#[test]
fn schemas_zijn_actueel() {
    for (naam, actueel) in [
        ("invoer", thermal2d_core::invoer_schema()),
        ("uitvoer", thermal2d_core::uitvoer_schema()),
    ] {
        let pad = format!(
            "{}/../../schemas/v1/thermal2d-{naam}.schema.json",
            env!("CARGO_MANIFEST_DIR")
        );
        let opgeslagen = std::fs::read_to_string(&pad).unwrap().replace("\r\n", "\n");
        assert_eq!(
            opgeslagen, actueel,
            "draai: cargo run -p thermal2d-core --example gen_thermal2d_schemas"
        );
    }
}

/// Is alleen het verdubbelde raster te groot, dan blijft het resultaat staan.
#[test]
fn mislukte_verdubbeling_is_een_waarschuwing() {
    let mut inv = wand();
    inv.controle_verdubbeling = true;
    inv.raster = RasterInstelling {
        min_cel: 0.7,
        max_cel: 0.7,
        ..Default::default()
    };
    let uit = bereken(&inv).unwrap();
    assert!(uit.verdubbeling.is_none());
    assert!(uit.waarschuwingen[0].contains("raster te groot"));
}

#[test]
fn rand_buiten_de_omtrek_geeft_waarschuwing() {
    let mut inv = wand();
    inv.randen[0].y2 = 1200.0;
    let uit = bereken(&inv).unwrap();
    assert_eq!(uit.waarschuwingen.len(), 1);
    assert!((uit.randen[0].lengte - 1000.0).abs() < 1e-6);
}

/// Test d: horizontale kozijnaansluiting (dagkant) uit een detailboek, zie
/// `tests/verification/thermal2d_dagkant-h001/bron.md`. Geen externe
/// referentiewaarde; de controle is 1D (ver van het kozijn moet de wand de
/// U-waarde van de lagen geven), plausibiliteit van psi tegen de forfaitaire
/// waarde van NTA 8800 tabel I.1 en roosterconvergentie.
#[test]
fn dagkant_h001_1d_controle_psi_en_frsi() {
    let inv = invoer("dagkant-h001");
    let uit = bereken(&inv).unwrap();
    let dt = inv.t_binnen - inv.t_buiten;
    let u_wand = inv.delen_1d[0].u;

    // 1D-controle: warmtestroomdichtheid op de binnenrand ver van het kozijn.
    let ver = uit.randen.iter().find(|r| r.naam == "binnen wand ver").unwrap();
    let q_ver = ver.warmtestroom / (ver.lengte / 1000.0);
    let afwijking_u = (q_ver / dt - u_wand).abs() / u_wand;
    // Binnenoppervlaktetemperatuur ver van het kozijn tegen de 1D-waarde.
    let t_1d = inv.t_binnen - dt * u_wand * inv.randen[5].rs.unwrap();
    let m_ver = uit.meetpunten.iter().find(|m| m.naam == "wand_ver_binnen").unwrap();

    let v = uit.verdubbeling.as_ref().unwrap();
    println!(
        "dagkant H001: L2D {:.4} W/(m·K), som U·l {:.4}, psi {:.4} -> {:.4} bij verdubbeling ({:+.2} %), \
         fRsi {:.3} (Tsi,min {:.2} °C op x {:.0} y {:.0}), U ver {:.5} tegen 1D {:.5} ({:.3} %), \
         Tsi ver {:.3} tegen 1D {:.3}, cellen {} -> {}",
        uit.l2d,
        uit.som_ul,
        uit.psi.unwrap(),
        v.psi.unwrap(),
        100.0 * v.verschil_psi.unwrap(),
        uit.f_rsi.unwrap(),
        uit.tsi_min.as_ref().unwrap().t,
        uit.tsi_min.as_ref().unwrap().x,
        uit.tsi_min.as_ref().unwrap().y,
        q_ver / dt,
        u_wand,
        100.0 * afwijking_u,
        m_ver.t,
        t_1d,
        uit.oplosser.cellen,
        v.cellen
    );
    for m in &uit.meetpunten {
        println!("  {} ({}, {}): {:.3} °C", m.naam, m.x, m.y, m.t);
    }
    for r in &uit.randen {
        println!("  rand {:<24} {:>7.1} mm {:>8.4} W/m  T {:.2}..{:.2}", r.naam, r.lengte, r.warmtestroom, r.t_min, r.t_max);
    }
    assert!(afwijking_u < 0.005, "U ver van het kozijn wijkt {:.3} % af", 100.0 * afwijking_u);
    assert!((m_ver.t - t_1d).abs() < 0.02);
    assert!(uit.oplosser.balansfout < 1e-6, "balansfout {}", uit.oplosser.balansfout);
    // Plausibel: positief en niet boven de forfaitaire waarde zonder voorwaarden
    // (NTA 8800 tabel I.1, positie 6, kolom B: 0,19 W/(m·K)).
    let psi = uit.psi.unwrap();
    assert!(psi > 0.0 && psi < 0.19, "psi {psi}");
    assert!(v.verschil_psi.unwrap().abs() < 0.02);
    // fRsi alleen ter informatie en als regressie: geen toets aan Bbl art. 4.119
    // (die eis geldt voor constructies met een Rc-eis, niet voor kozijn en glas,
    // en NEN 2778 rekent met een andere Rsi; die norm staat niet in het corpus).
    // Het koudste punt ligt hier op de glasrand van het vereenvoudigde paneel.
    let f = uit.f_rsi.unwrap();
    assert!((0.65..0.75).contains(&f), "fRsi {f}");
    let dagkant = uit.meetpunten.iter().find(|m| m.naam == "kozijn_mdf").unwrap();
    assert!((14.0..14.5).contains(&dagkant.t), "dagkant {}", dagkant.t);
}

/// Test e: Febelcem-fiche S01-08 (zijaansluiting raamkozijn - spouwmuur,
/// passief) als externe psi-referentie, zie
/// `tests/verification/thermal2d_febelcem-s01-08/bron.md`. De fiche geeft
/// Q 28,79 W (20/-10 °C, 1 m gevel + 1 m raam), psi 0,040 en f 0,85; maten,
/// hulplambda's, Rs en de ligging van het raamvlak zijn aannames, vandaar de
/// vooraf vastgelegde tolerantie van 0,015 W/(m·K).
#[test]
fn febelcem_s01_08_psi_en_frsi_binnen_tolerantie() {
    let inv = invoer("febelcem-s01-08");
    let uit = bereken(&inv).unwrap();
    let dt = inv.t_binnen - inv.t_buiten;
    let u_wand = inv.delen_1d[0].u;
    let l_wand = inv.delen_1d[0].lengte / 1000.0;

    let ver = uit.randen.iter().find(|r| r.naam == "binnen wand ver").unwrap();
    let q_ver = ver.warmtestroom / (ver.lengte / 1000.0);
    let afwijking_u = (q_ver / dt - u_wand).abs() / u_wand;
    // Fiche: 1,00 m gevel; het model heeft 1,5 m, het verschil is zuiver 1D.
    let l2d_1m = uit.l2d - u_wand * (l_wand - 1.0);
    let psi = uit.psi.unwrap();
    let f = uit.f_rsi.unwrap();
    let v = uit.verdubbeling.as_ref().unwrap();
    println!(
        "Febelcem S01-08: L2D(1 m + 1 m) {:.4} tegen 0,9597 W/(m·K), Q {:.2} tegen 28,79 W, \
         psi {:.4} tegen 0,040 (verdubbeld {:.4}), f {:.3} tegen 0,847 (Tsi,min {:.2} °C), \
         U ver {:.5} tegen 1D {:.5} ({:.3} %), cellen {} -> {}",
        l2d_1m, l2d_1m * dt, psi, v.psi.unwrap(), f, uit.tsi_min.as_ref().unwrap().t,
        q_ver / dt, u_wand, 100.0 * afwijking_u, uit.oplosser.cellen, v.cellen
    );
    assert!(afwijking_u < 0.005, "U ver van het raam wijkt {:.3} % af", 100.0 * afwijking_u);
    assert!(uit.oplosser.balansfout < 1e-6, "balansfout {}", uit.oplosser.balansfout);
    assert!(v.verschil_psi.unwrap().abs() < 0.02);
    assert!((l2d_1m - 0.9597).abs() <= 0.015, "L2D {l2d_1m}");
    assert!((psi - 0.040).abs() <= 0.015, "psi {psi}");
    assert!((f - 0.847).abs() <= 0.03, "f {f}");
}
