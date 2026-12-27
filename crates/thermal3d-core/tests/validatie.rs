//! Toetsing van de 3D-kern (toleranties vooraf vastgelegd in
//! `%KBA_SHARED%/uitvoer/open-bouwlab/O-2026-12-27-03-3d/toleranties.md`):
//! 1D exact, doorgetrokken 2D-detail tegen thermal2d-core, analytisch 3D,
//! spiegelsymmetrie, energiebalans en roosterverfijning. De gevallen staan in
//! `tests/verification/thermal3d_*` (zelfde bestanden als Help > Verificatie).

use std::f64::consts::PI;

use serde_json::Value;
use thermal3d_core::{
    bereken, bereken_rooster, Blok, DeelVlak, Fout, Invoer, Meetpunt, Omgeving, Rand,
    RasterInstelling, Resultaat, Rooster, Uitvoer,
};

fn lees(geval: &str, bestand: &str) -> String {
    let pad = format!(
        "{}/../../tests/verification/{geval}/{bestand}",
        env!("CARGO_MANIFEST_DIR")
    );
    std::fs::read_to_string(&pad).unwrap_or_else(|e| panic!("{pad}: {e}"))
}

fn invoer(geval: &str) -> Invoer {
    serde_json::from_str(&lees(&format!("thermal3d_{geval}"), "input.json")).unwrap()
}

fn grootheid(uit: &Uitvoer, id: &str) -> Option<f64> {
    match id {
        "l3d" => uit.l3d,
        "q" => Some(uit.warmtestroom),
        "chi" => uit.chi,
        "f_rsi" => uit.f_rsi,
        "tsi_min" => uit.tsi_min.as_ref().map(|p| p.t),
        _ => panic!("onbekende grootheid {id}"),
    }
}

/// Rekent een geval door en toetst het aan zijn `expected.json` (schema 1).
/// Dezelfde regels als `frontend/src/lib/thermal3dVerificatie.ts`.
fn toets_geval(geval: &str) -> Resultaat {
    let inv = invoer(geval);
    let res = bereken(&inv).unwrap();
    let uit = &res.uitvoer;
    let verwacht: Value =
        serde_json::from_str(&lees(&format!("thermal3d_{geval}"), "expected.json")).unwrap();
    assert_eq!(verwacht["schema"], "thermal3d-expected/1", "{geval}");
    let mut fouten: Vec<String> = Vec::new();
    println!(
        "{geval} ({}): L3D {:?} W/K, chi {:?}, fRsi {:?}, cellen {} ({} totaal), {} iteraties, balans {:.1e}",
        verwacht["soort"],
        uit.l3d,
        uit.chi,
        uit.f_rsi,
        uit.oplosser.cellen,
        uit.rooster.cellen_totaal,
        uit.oplosser.iteraties,
        uit.oplosser.balansfout
    );
    if let Some(t) = verwacht["temperaturen"]
        .as_object()
        .filter(|t| !t.is_empty())
    {
        let tol = verwacht["tolerantie_t"].as_f64().unwrap();
        assert_eq!(t.len(), uit.meetpunten.len(), "{geval}: aantal meetpunten");
        let mut grootste = 0.0_f64;
        for m in &uit.meetpunten {
            let r = t[&m.naam].as_f64().unwrap();
            grootste = grootste.max((m.t - r).abs());
            println!(
                "  {} ({}, {}, {}): {:.4} tegen {r}",
                m.naam, m.x, m.y, m.z, m.t
            );
            if (m.t - r).abs() > tol {
                fouten.push(format!("{}: {:.4} tegen {r} (±{tol})", m.naam, m.t));
            }
        }
        println!("  grootste afwijking {grootste:.4} K (grens {tol})");
    }
    for g in verwacht["grootheden"].as_array().unwrap() {
        let id = g["id"].as_str().unwrap();
        let label = g["label"].as_str().unwrap();
        let Some(w) = grootheid(uit, id) else {
            fouten.push(format!("{label}: geen waarde"));
            continue;
        };
        println!("  {label}: {w:.6}");
        if let Some(v) = g["verwacht"].as_f64() {
            let tol = g["tolerantie"].as_f64().unwrap_or(0.0);
            if (w - v).abs() > tol {
                fouten.push(format!("{label}: {w:.6} tegen {v} (±{tol})"));
            }
        }
        if let Some(min) = g["min"].as_f64() {
            if w <= min {
                fouten.push(format!("{label}: {w:.6} niet boven {min}"));
            }
        }
        if let Some(max) = g["max"].as_f64() {
            if w >= max {
                fouten.push(format!("{label}: {w:.6} niet onder {max}"));
            }
        }
    }
    let c = &verwacht["controles"];
    if let Some(b) = c["balans"].as_f64() {
        if uit.oplosser.balansfout >= b {
            fouten.push(format!("balansfout {:.1e}", uit.oplosser.balansfout));
        }
    }
    if let Some(tol) = c["tolerantie_verfijning_l3d"].as_f64() {
        let v = uit.verfijning.as_ref().expect("controle_verfijning aan");
        let d = v.verschil_l3d.unwrap();
        println!(
            "  verfijning: L3D {:.5} -> {:.5} ({:.3} %), cellen {} -> {}",
            uit.l3d.unwrap(),
            v.l3d.unwrap(),
            100.0 * d,
            uit.oplosser.cellen,
            v.cellen
        );
        if d >= tol {
            fouten.push(format!("verfijning: {:.3} % verschil in L3D", 100.0 * d));
        }
    }
    if let Some(tol) = c["tolerantie_verfijning_chi"].as_f64() {
        let v = uit.verfijning.as_ref().expect("controle_verfijning aan");
        let d = v.verschil_chi.unwrap();
        println!(
            "  verfijning: chi {:.5} -> {:.5} ({:+.5} W/K)",
            uit.chi.unwrap(),
            v.chi.unwrap(),
            d
        );
        if d >= tol {
            fouten.push(format!("verfijning: {d:.5} W/K verschil in chi"));
        }
    }
    assert!(fouten.is_empty(), "{geval}: {}", fouten.join("; "));
    res
}

fn blok(naam: &str, p: [f64; 6], lambda: f64) -> Blok {
    Blok {
        naam: naam.into(),
        x: p[0],
        y: p[1],
        z: p[2],
        dx: p[3],
        dy: p[4],
        dz: p[5],
        lambda,
    }
}

fn rand(naam: &str, omgeving: Option<&str>, p: [f64; 6], rs: f64) -> Rand {
    Rand {
        naam: naam.into(),
        omgeving: omgeving.map(Into::into),
        x1: p[0],
        y1: p[1],
        z1: p[2],
        x2: p[3],
        y2: p[4],
        z2: p[5],
        rs: Some(rs),
    }
}

fn omgevingen(binnen: f64, buiten: f64) -> Vec<Omgeving> {
    vec![
        Omgeving {
            naam: "binnen".into(),
            t: binnen,
        },
        Omgeving {
            naam: "buiten".into(),
            t: buiten,
        },
    ]
}

/// Wand van 1 m2: binnen bij x = 0, buiten bij x = 240.
fn wand() -> Invoer {
    invoer("wand-1d")
}

// ---------------------------------------------------------------- toets 1

#[test]
fn wand_1d_is_exact() {
    let res = toets_geval("wand-1d");
    let uit = &res.uitvoer;
    let r = 0.13 + 0.1 + 4.0 + 0.04;
    assert!((uit.l3d.unwrap() - 1.0 / r).abs() < 1e-8 / r);
    assert!(uit.chi.unwrap().abs() < 1e-8);
    let t = |rx: f64| 20.0 - 30.0 * rx / r;
    assert!((uit.meetpunten[0].t - t(0.23)).abs() < 1e-6);
    assert!((uit.tsi_min.as_ref().unwrap().t - t(0.13)).abs() < 1e-6);
    assert!((uit.f_rsi.unwrap() - (1.0 - 0.13 / r)).abs() < 1e-8);
    // Alle cellen in een laag hebben dezelfde temperatuur (geen dwarsstroom).
    let veld = &res.veld;
    let nx = veld.x.len() - 1;
    for c in 0..veld.t_cel.len() {
        let referentie = veld.t_cel[c % nx];
        assert!((veld.t_cel[c] - referentie).abs() < 1e-5);
    }
}

/// Rs = 0: de oppervlaktetemperatuur is de opgelegde temperatuur, ook in de
/// hoekpunten (geen doorschietende extrapolatie), en fRsi = 1 (review 27-12).
#[test]
fn rs_nul_geeft_opgelegde_oppervlaktetemperatuur() {
    let mut inv = wand();
    for r in &mut inv.randen {
        r.rs = Some(0.0);
    }
    let uit = bereken(&inv).unwrap().uitvoer;
    assert!((uit.tsi_min.as_ref().unwrap().t - 20.0).abs() < 1e-9);
    assert!((uit.f_rsi.unwrap() - 1.0).abs() < 1e-9);
    for o in &uit.omgevingen {
        let t = o.t_opp_min.as_ref().unwrap().t;
        assert!((t - o.t).abs() < 1e-9, "{}: {t} tegen {}", o.naam, o.t);
        assert!((o.t_opp_max.as_ref().unwrap().t - o.t).abs() < 1e-9);
    }
    // Zonder oppervlakteweerstanden is L3D = 1 / (0,1 + 4,0).
    assert!((uit.l3d.unwrap() - 1.0 / 4.1).abs() < 1e-8);
}

/// Een derde omgeving zonder rand telt niet mee: L3D blijft bepaald (review 27-12).
#[test]
fn omgeving_zonder_rand_telt_niet_mee() {
    let mut inv = wand();
    inv.omgevingen.push(Omgeving {
        naam: "kruipruimte".into(),
        t: 10.0,
    });
    let uit = bereken(&inv).unwrap().uitvoer;
    assert!(uit.l3d.is_some());
    assert!(uit.waarschuwingen.is_empty());
}

/// Extreme rasterinstellingen geven een fout en geen eindeloze lus (Ollama-review 27-12).
#[test]
fn extreem_raster_geeft_fout() {
    let mut inv = wand();
    inv.raster.min_cel = 0.001;
    inv.raster.groei = 1.0;
    let fout = bereken(&inv).unwrap_err().to_string();
    assert!(fout.contains("te groot"), "{fout}");
    inv.raster.min_cel = 1e-9;
    assert!(bereken(&inv).is_err());
}

/// Zelfde wand via een aangeleverd rooster geeft hetzelfde als via blokken.
#[test]
fn aangeleverd_rooster_geeft_zelfde_uitkomst() {
    let inv = wand();
    let via_blokken = bereken(&inv).unwrap();
    let rooster = Rooster::uit_blokken(&inv.blokken, &inv.randen, &inv.raster).unwrap();
    let zonder_blokken = Invoer {
        blokken: vec![],
        ..inv.clone()
    };
    let via_rooster = bereken_rooster(&zonder_blokken, rooster).unwrap();
    assert_eq!(via_blokken.uitvoer, via_rooster.uitvoer);
    assert_eq!(via_blokken.veld, via_rooster.veld);
}

// ---------------------------------------------------------------- toets 2

/// 2D-detail als 3D-blokken met diepte `diepte` (z), snedevlakken adiabatisch.
fn doorgetrokken(inv2: &thermal2d_core::Invoer, diepte: f64) -> Invoer {
    use thermal2d_core::RandSoort;
    Invoer {
        omgevingen: omgevingen(inv2.t_binnen, inv2.t_buiten),
        binnen: Some("binnen".into()),
        buiten: Some("buiten".into()),
        blokken: inv2
            .rechthoeken
            .iter()
            .map(|r| blok(&r.naam, [r.x, r.y, 0.0, r.b, r.h, diepte], r.lambda))
            .collect(),
        randen: inv2
            .randen
            .iter()
            .map(|r| {
                let omgeving = match r.soort {
                    RandSoort::Binnen => Some("binnen"),
                    RandSoort::Buiten => Some("buiten"),
                    RandSoort::Adiabatisch => None,
                };
                rand(
                    &r.naam,
                    omgeving,
                    [r.x1, r.y1, 0.0, r.x2, r.y2, diepte],
                    r.rs.unwrap_or(0.0),
                )
            })
            .collect(),
        delen_vlak: inv2
            .delen_1d
            .iter()
            .map(|d| DeelVlak {
                naam: d.naam.clone(),
                u: d.u,
                oppervlak: d.lengte * 1e-3 * diepte * 1e-3,
            })
            .collect(),
        delen_lijn: vec![],
        meetpunten: inv2
            .meetpunten
            .iter()
            .map(|m| Meetpunt {
                naam: m.naam.clone(),
                x: m.x,
                y: m.y,
                z: diepte / 2.0,
            })
            .collect(),
        raster: RasterInstelling {
            min_cel: inv2.raster.min_cel,
            max_cel: inv2.raster.max_cel,
            groei: inv2.raster.groei,
            min_aantal: inv2.raster.min_aantal,
            verfijning: inv2.raster.verfijning,
        },
        controle_verfijning: false,
    }
}

#[test]
fn doorgetrokken_2d_detail_geeft_l2d_maal_lengte() {
    let tekst = lees("thermal2d_standaardhoek", "input.json");
    let inv2: thermal2d_core::Invoer = serde_json::from_str(&tekst).unwrap();
    let uit2 = thermal2d_core::bereken(&inv2).unwrap();
    for diepte in [1000.0, 370.0] {
        let inv3 = doorgetrokken(&inv2, diepte);
        let uit3 = bereken(&inv3).unwrap().uitvoer;
        let l = diepte * 1e-3;
        println!(
            "diepte {diepte}: L3D {:.6} tegen L2D x l {:.6}; chi {:.6} tegen psi x l {:.6}; Tsi {:.6} tegen {:.6}; cellen {}",
            uit3.l3d.unwrap(),
            uit2.l2d * l,
            uit3.chi.unwrap(),
            uit2.psi.unwrap() * l,
            uit3.tsi_min.as_ref().unwrap().t,
            uit2.tsi_min.as_ref().unwrap().t,
            uit3.oplosser.cellen
        );
        assert!((uit3.l3d.unwrap() - uit2.l2d * l).abs() < 1e-6 * uit2.l2d * l);
        assert!((uit3.chi.unwrap() - uit2.psi.unwrap() * l).abs() < 1e-6 * uit2.l2d * l);
        assert!((uit3.tsi_min.as_ref().unwrap().t - uit2.tsi_min.as_ref().unwrap().t).abs() < 1e-6);
        assert!((uit3.f_rsi.unwrap() - uit2.f_rsi.unwrap()).abs() < 1e-8);
        for (r3, r2) in uit3.randen.iter().zip(&uit2.randen) {
            assert!(
                (r3.warmtestroom - r2.warmtestroom * l).abs() < 1e-6 * r2.warmtestroom.abs() * l,
                "{}",
                r3.naam
            );
            assert!(
                (r3.t_min - r2.t_min).abs() < 1e-6 && (r3.t_max - r2.t_max).abs() < 1e-6,
                "{}",
                r3.naam
            );
        }
    }
    toets_geval("hoek-doorgetrokken");
}

// ---------------------------------------------------------------- toets 3

/// Dubbele Fourierreeks, zie `tests/verification/thermal3d_analytisch-balk/bron.md`.
fn reeks(x: f64, y: f64, z: f64, a: f64, b: f64, c: f64, t0: f64) -> f64 {
    let mut som = 0.0;
    for m in (1..=199).step_by(2) {
        for n in (1..=199).step_by(2) {
            let (m, n) = (f64::from(m), f64::from(n));
            let k = PI * ((m / a).powi(2) + (n / b).powi(2)).sqrt();
            let verhouding =
                (k * (z - c)).exp() * (1.0 + (-2.0 * k * z).exp()) / (1.0 + (-2.0 * k * c).exp());
            som += 16.0 * t0 / (PI * PI * m * n)
                * (m * PI * x / a).sin()
                * (n * PI * y / b).sin()
                * verhouding;
        }
    }
    som
}

#[test]
fn analytisch_balk() {
    let res = toets_geval("analytisch-balk");
    let mut grootste = 0.0_f64;
    for m in &res.uitvoer.meetpunten {
        let t = reeks(m.x, m.y, m.z, 400.0, 400.0, 400.0, 20.0);
        grootste = grootste.max((m.t - t).abs());
        assert!(
            (m.t - t).abs() < 0.02,
            "{}: {:.4} tegen reeks {t:.4}",
            m.naam,
            m.t
        );
    }
    println!("analytisch (5 mm): grootste afwijking tegen de reeks {grootste:.4} K");
    // Grover rooster (10 mm): de fout moet met ongeveer de tweede macht van de
    // celmaat dalen (gemeten 27-12-2026: 0,0335 K op 10 mm, 0,0084 K op 5 mm).
    let mut inv = invoer("analytisch-balk");
    inv.raster.min_cel *= 2.0;
    inv.raster.max_cel *= 2.0;
    let grof = bereken(&inv).unwrap().uitvoer;
    let mut grootste_grof = 0.0_f64;
    for m in &grof.meetpunten {
        grootste_grof =
            grootste_grof.max((m.t - reeks(m.x, m.y, m.z, 400.0, 400.0, 400.0, 20.0)).abs());
    }
    println!(
        "analytisch (10 mm, {} cellen): grootste afwijking {grootste_grof:.4} K",
        grof.oplosser.cellen
    );
    assert!(
        grootste < 0.35 * grootste_grof,
        "{grootste} tegen {grootste_grof}"
    );
}

/// Convergentietabel voor het analytische geval (handmatig: `cargo test --release -- --ignored --nocapture balk_convergentie`).
#[test]
#[ignore]
fn analytisch_balk_convergentie() {
    for verfijning in [1, 2, 3] {
        let mut inv = invoer("analytisch-balk");
        inv.raster.verfijning = verfijning;
        let start = std::time::Instant::now();
        let uit = bereken(&inv).unwrap().uitvoer;
        let duur = start.elapsed();
        let mut grootste = (0.0_f64, String::new());
        for m in &uit.meetpunten {
            let t = reeks(m.x, m.y, m.z, 400.0, 400.0, 400.0, 20.0);
            let d = (m.t - t).abs();
            println!(
                "  verfijning {verfijning} {}: {:.4} tegen {t:.4} ({d:+.4})",
                m.naam, m.t
            );
            if d > grootste.0 {
                grootste = (d, m.naam.clone());
            }
        }
        println!(
            "verfijning {verfijning}: {} cellen, {} iteraties, {:.2} s, grootste afwijking {:.4} K in {}",
            uit.oplosser.cellen,
            uit.oplosser.iteraties,
            duur.as_secs_f64(),
            grootste.0,
            grootste.1
        );
    }
}

// ---------------------------------------------------------------- toets 4

fn spiegel_x(inv: &Invoer, breedte: f64) -> Invoer {
    let mut uit = inv.clone();
    for b in &mut uit.blokken {
        b.x = breedte - b.x - b.dx;
    }
    for r in &mut uit.randen {
        let (x1, x2) = (breedte - r.x2, breedte - r.x1);
        r.x1 = x1;
        r.x2 = x2;
    }
    for m in &mut uit.meetpunten {
        m.x = breedte - m.x;
    }
    uit
}

fn wissel_xy(inv: &Invoer) -> Invoer {
    let mut uit = inv.clone();
    for b in &mut uit.blokken {
        std::mem::swap(&mut b.x, &mut b.y);
        std::mem::swap(&mut b.dx, &mut b.dy);
    }
    for r in &mut uit.randen {
        std::mem::swap(&mut r.x1, &mut r.y1);
        std::mem::swap(&mut r.x2, &mut r.y2);
    }
    for m in &mut uit.meetpunten {
        std::mem::swap(&mut m.x, &mut m.y);
    }
    uit
}

fn wissel_yz(inv: &Invoer) -> Invoer {
    let mut uit = inv.clone();
    for b in &mut uit.blokken {
        std::mem::swap(&mut b.z, &mut b.y);
        std::mem::swap(&mut b.dz, &mut b.dy);
    }
    for r in &mut uit.randen {
        std::mem::swap(&mut r.z1, &mut r.y1);
        std::mem::swap(&mut r.z2, &mut r.y2);
    }
    for m in &mut uit.meetpunten {
        std::mem::swap(&mut m.z, &mut m.y);
    }
    uit
}

#[test]
fn spiegelsymmetrie_en_asverwisseling() {
    let mut basis_inv = invoer("anker");
    basis_inv.controle_verfijning = false;
    let basis = bereken(&basis_inv).unwrap().uitvoer;
    let gelijk = |naam: &str, a: f64, b: f64| {
        assert!(
            (a - b).abs() <= 1e-9 * a.abs().max(1e-12),
            "{naam}: {a} tegen {b}"
        );
    };
    for (naam, inv) in [
        ("spiegel x", spiegel_x(&basis_inv, 350.0)),
        ("wissel xy", wissel_xy(&basis_inv)),
        ("wissel yz", wissel_yz(&basis_inv)),
        ("wissel xy en yz", wissel_yz(&wissel_xy(&basis_inv))),
    ] {
        let uit = bereken(&inv).unwrap().uitvoer;
        println!(
            "{naam}: L3D {:.9} tegen {:.9}",
            uit.l3d.unwrap(),
            basis.l3d.unwrap()
        );
        gelijk(naam, uit.l3d.unwrap(), basis.l3d.unwrap());
        gelijk(naam, uit.chi.unwrap(), basis.chi.unwrap());
        gelijk(naam, uit.f_rsi.unwrap(), basis.f_rsi.unwrap());
        gelijk(
            naam,
            uit.tsi_min.as_ref().unwrap().t,
            basis.tsi_min.as_ref().unwrap().t,
        );
        for (a, b) in uit.meetpunten.iter().zip(&basis.meetpunten) {
            gelijk(naam, a.t, b.t);
        }
        assert_eq!(uit.oplosser.cellen, basis.oplosser.cellen);
    }
}

// ---------------------------------------------------------------- toets 5 en 6

#[test]
fn anker_regressie_balans_en_verfijning() {
    let res = toets_geval("anker");
    let uit = &res.uitvoer;
    // De ankerkop aan de koude kant is warmer dan het omliggende metselwerk.
    assert!(uit.chi.unwrap() > 0.0);
    // Meetpunt 0 is de ankerkop binnen, meetpunt 1 de ankerkop buiten.
    assert!(uit.meetpunten[0].t > uit.meetpunten[1].t);
    // Energiebalans: wat er bij binnen in gaat, komt er bij buiten uit.
    let binnen = uit.omgevingen.iter().find(|o| o.naam == "binnen").unwrap();
    let buiten = uit.omgevingen.iter().find(|o| o.naam == "buiten").unwrap();
    assert!((binnen.warmtestroom + buiten.warmtestroom).abs() < 1e-6 * binnen.warmtestroom);
    assert!(binnen.warmtestroom > 0.0 && buiten.warmtestroom < 0.0);
}

/// Buitenhoek van twee gevels met dak (de eerste schermvoorbeeldvorm):
/// verfijning verandert L3D minder dan 1 %.
#[test]
fn hoek_met_dak_convergeert() {
    let lagen = [(100.0, 0.9), (150.0, 0.035), (100.0, 1.0)];
    let dikte: f64 = lagen.iter().map(|l| l.0).sum();
    let been = 1000.0;
    let tot = been + dikte;
    let mut blokken = Vec::new();
    let mut o = 0.0;
    for (i, (d, lambda)) in lagen.iter().enumerate() {
        // Drie platen die elkaar in de hoek overlappen; de buitenste laag eerst.
        let n = format!("laag {}", i + 1);
        blokken.push(blok(&n, [o, o, o, *d, tot - o, tot - o], *lambda));
        blokken.push(blok(&n, [o, o, o, tot - o, *d, tot - o], *lambda));
        blokken.push(blok(&n, [o, o, o, tot - o, tot - o, *d], *lambda));
        o += d;
    }
    let inv = Invoer {
        omgevingen: omgevingen(20.0, 0.0),
        binnen: None,
        buiten: None,
        blokken,
        randen: vec![
            rand(
                "buiten x",
                Some("buiten"),
                [0.0, 0.0, 0.0, 0.0, tot, tot],
                0.04,
            ),
            rand(
                "buiten y",
                Some("buiten"),
                [0.0, 0.0, 0.0, tot, 0.0, tot],
                0.04,
            ),
            rand(
                "buiten z",
                Some("buiten"),
                [0.0, 0.0, 0.0, tot, tot, 0.0],
                0.04,
            ),
            rand(
                "binnen x",
                Some("binnen"),
                [dikte, dikte, dikte, dikte, tot, tot],
                0.13,
            ),
            rand(
                "binnen y",
                Some("binnen"),
                [dikte, dikte, dikte, tot, dikte, tot],
                0.13,
            ),
            rand(
                "binnen z",
                Some("binnen"),
                [dikte, dikte, dikte, tot, tot, dikte],
                0.13,
            ),
        ],
        delen_vlak: vec![],
        delen_lijn: vec![],
        meetpunten: vec![],
        raster: RasterInstelling {
            min_cel: 10.0,
            max_cel: 50.0,
            groei: 1.5,
            min_aantal: 3,
            verfijning: 1,
        },
        controle_verfijning: true,
    };
    let uit = bereken(&inv).unwrap().uitvoer;
    let v = uit.verfijning.as_ref().unwrap();
    println!(
        "hoek met dak: L3D {:.5} -> {:.5} ({:.3} %), cellen {} -> {}, Tsi,min {:.3} -> {:.3}, fRsi {:.4}, {} iteraties",
        uit.l3d.unwrap(),
        v.l3d.unwrap(),
        100.0 * v.verschil_l3d.unwrap(),
        uit.oplosser.cellen,
        v.cellen,
        uit.tsi_min.as_ref().unwrap().t,
        v.tsi_min.unwrap(),
        uit.f_rsi.unwrap(),
        uit.oplosser.iteraties
    );
    assert_eq!(v.cellen, 8 * uit.oplosser.cellen);
    assert!(v.verschil_l3d.unwrap() < 0.01);
    assert!((uit.tsi_min.as_ref().unwrap().t - v.tsi_min.unwrap()).abs() < 0.1);
    // Het koudste punt zit in de binnenhoek.
    let p = uit.tsi_min.as_ref().unwrap();
    assert!((p.x - dikte).abs() < 1e-6 && (p.y - dikte).abs() < 1e-6 && (p.z - dikte).abs() < 1e-6);
}

// ---------------------------------------------------------------- drie omgevingen

#[test]
fn drie_omgevingen_balans_zonder_l3d() {
    // Staaf 1 m lang, uiteinden 20 en 0 graden, middenstuk 10 graden aan de zijkant.
    let inv = Invoer {
        omgevingen: vec![
            Omgeving {
                naam: "warm".into(),
                t: 20.0,
            },
            Omgeving {
                naam: "koud".into(),
                t: 0.0,
            },
            Omgeving {
                naam: "midden".into(),
                t: 10.0,
            },
        ],
        binnen: None,
        buiten: None,
        blokken: vec![blok("staaf", [0.0, 0.0, 0.0, 1000.0, 50.0, 50.0], 1.0)],
        randen: vec![
            rand("warm", Some("warm"), [0.0, 0.0, 0.0, 0.0, 50.0, 50.0], 0.1),
            rand(
                "koud",
                Some("koud"),
                [1000.0, 0.0, 0.0, 1000.0, 50.0, 50.0],
                0.1,
            ),
            rand(
                "midden",
                Some("midden"),
                [400.0, 0.0, 50.0, 600.0, 50.0, 50.0],
                0.1,
            ),
        ],
        delen_vlak: vec![],
        delen_lijn: vec![],
        meetpunten: vec![],
        raster: RasterInstelling::default(),
        controle_verfijning: false,
    };
    let uit = bereken(&inv).unwrap().uitvoer;
    assert_eq!((uit.binnen.as_str(), uit.buiten.as_str()), ("warm", "koud"));
    assert!(uit.l3d.is_none() && uit.chi.is_none());
    assert!(uit
        .waarschuwingen
        .iter()
        .any(|w| w.contains("twee omgevingen")));
    let som: f64 = uit.omgevingen.iter().map(|o| o.warmtestroom).sum();
    assert!(som.abs() < 1e-9);
    let stroom = |n: &str| {
        uit.omgevingen
            .iter()
            .find(|o| o.naam == n)
            .unwrap()
            .warmtestroom
    };
    assert!(stroom("warm") > 0.0 && stroom("koud") < 0.0);
    // Het middenstuk op 10 graden ligt onder het gemiddelde van de staaf
    // (de warme kant levert meer dan de koude kant afvoert).
    assert!(stroom("midden").abs() < stroom("warm"));
    assert!((uit.f_rsi.unwrap() - (uit.tsi_min.as_ref().unwrap().t - 0.0) / 20.0).abs() < 1e-12);
}

// ---------------------------------------------------------------- invoer en schema

fn foutmelding(inv: &Invoer) -> String {
    match bereken(inv) {
        Err(Fout::Invoer(m)) => m,
        anders => panic!(
            "invoerfout verwacht, kreeg {:?}",
            anders.map(|u| u.uitvoer.l3d)
        ),
    }
}

#[test]
fn foute_invoer_geeft_een_melding() {
    let mut inv = wand();
    inv.omgevingen[1].t = 20.0;
    assert!(foutmelding(&inv).contains("verschillen"));

    let mut inv = wand();
    inv.randen[0].rs = None;
    assert!(foutmelding(&inv).contains("Rs ontbreekt"));

    let mut inv = wand();
    inv.randen[0].omgeving = Some("zolder".into());
    assert!(foutmelding(&inv).contains("bestaat niet"));

    let mut inv = wand();
    inv.randen[0].x1 = 50.0;
    inv.randen[0].x2 = 50.0;
    assert!(foutmelding(&inv).contains("niet op de omtrek"));

    let mut inv = wand();
    inv.randen[0].x2 = 240.0; // drie maten ongelijk nul
    assert!(foutmelding(&inv).contains("assenvlak"));

    let mut inv = wand();
    inv.randen.push(rand(
        "dubbel",
        Some("binnen"),
        [0.0, 0.0, 0.0, 0.0, 500.0, 500.0],
        0.13,
    ));
    assert!(foutmelding(&inv).contains("overlappen"));

    let mut inv = wand();
    inv.blokken
        .push(blok("eiland", [500.0, 0.0, 0.0, 10.0, 10.0, 10.0], 1.0));
    assert!(foutmelding(&inv).contains("ligt los"));

    let mut inv = wand();
    inv.blokken[0].lambda = -1.0;
    assert!(foutmelding(&inv).contains("lambda"));

    let mut inv = wand();
    inv.meetpunten[0].x = 900.0;
    assert!(foutmelding(&inv).contains("niet in het materiaal"));

    let mut inv = wand();
    inv.blokken[0].dy = 1e7;
    assert!(foutmelding(&inv).contains("rooster te groot"));

    let mut inv = wand();
    inv.binnen = Some("buiten".into());
    assert!(foutmelding(&inv).contains("verschillende omgevingen"));
}

#[test]
fn uitsparing_haalt_materiaal_weg() {
    let mut inv = wand();
    inv.controle_verfijning = false;
    let vol = bereken(&inv).unwrap().uitvoer;
    // Een gat door de hele wand: minder oppervlak, minder stroom.
    inv.blokken
        .push(blok("gat", [0.0, 400.0, 400.0, 240.0, 200.0, 200.0], 0.0));
    let met_gat = bereken(&inv).unwrap().uitvoer;
    assert!((met_gat.l3d.unwrap() / vol.l3d.unwrap() - 0.96).abs() < 1e-6);
    assert!(met_gat
        .waarschuwingen
        .iter()
        .any(|w| w.contains("op de omtrek")));
}

#[test]
fn rand_buiten_de_omtrek_geeft_waarschuwing() {
    let mut inv = wand();
    inv.randen[0].z2 = 1200.0;
    let uit = bereken(&inv).unwrap().uitvoer;
    assert_eq!(uit.waarschuwingen.len(), 1);
    assert!((uit.randen[0].oppervlak - 1.0).abs() < 1e-9);
}

#[test]
fn mislukte_verfijning_is_een_waarschuwing() {
    let mut inv = wand();
    inv.controle_verfijning = true;
    inv.raster = RasterInstelling {
        min_cel: 7.0,
        max_cel: 7.0,
        min_aantal: 1,
        ..Default::default()
    };
    let uit = bereken(&inv).unwrap().uitvoer;
    assert!(uit.verfijning.is_none());
    assert!(uit.waarschuwingen[0].contains("rooster te groot"));
}

#[test]
fn schemas_zijn_actueel() {
    for (naam, actueel) in [
        ("invoer", thermal3d_core::invoer_schema()),
        ("uitvoer", thermal3d_core::uitvoer_schema()),
    ] {
        let pad = format!(
            "{}/../../schemas/v1/thermal3d-{naam}.schema.json",
            env!("CARGO_MANIFEST_DIR")
        );
        let opgeslagen = std::fs::read_to_string(&pad).unwrap().replace("\r\n", "\n");
        assert_eq!(
            opgeslagen, actueel,
            "draai: cargo run -p thermal3d-core --example gen_thermal3d_schemas"
        );
    }
}
