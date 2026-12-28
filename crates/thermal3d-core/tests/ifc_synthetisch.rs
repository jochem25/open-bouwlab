//! Synthetische toetsen van het IFC-pad (driehoeken -> rooster -> berekening),
//! met zelfgemaakte vormen; geen klantgeometrie (O-2026-12-28-02).

use std::time::Instant;

use thermal3d_core::ifc::{
    rooster_uit_ifc, Ernst, IfcElement, IfcInvoer, IfcLaag, IfcLagenset, IfcMateriaal, IfcRooster,
    IfcSoort, SnedeInvoer, LUCHT_BINNEN, LUCHT_BUITEN, LUCHT_HOLTE, LUCHT_KIER, LUCHT_OPENING,
    RAND_BINNEN_PLAFOND, RAND_BINNEN_VLOER, RAND_BINNEN_WAND, RAND_BUITEN_BOVEN, RAND_BUITEN_ONDER,
    RAND_BUITEN_WAND, RAND_NAMEN,
};
use thermal3d_core::{
    bereken, bereken_rooster_vlakken, Blok, Invoer, Omgeving, Rand, RasterInstelling,
};

/// Balk als 12 driehoeken met naar buiten gerichte normalen.
fn doos(min: [f64; 3], max: [f64; 3]) -> (Vec<f64>, Vec<u32>) {
    let [x0, y0, z0] = min;
    let [x1, y1, z1] = max;
    let p = vec![
        x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, // 0..3 onder
        x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, // 4..7 boven
    ];
    let i = vec![
        0, 2, 1, 0, 3, 2, // onder (-z)
        4, 5, 6, 4, 6, 7, // boven (+z)
        0, 1, 5, 0, 5, 4, // zuid (-y)
        2, 3, 7, 2, 7, 6, // noord (+y)
        0, 4, 7, 0, 7, 3, // west (-x)
        1, 2, 6, 1, 6, 5, // oost (+x)
    ];
    (p, i)
}

fn element(
    id: &str,
    soort: IfcSoort,
    min: [f64; 3],
    max: [f64; 3],
    materiaal: Option<usize>,
) -> IfcElement {
    let (posities, indices) = doos(min, max);
    IfcElement {
        id: id.into(),
        naam: id.into(),
        soort,
        posities,
        indices,
        lagenset: None,
        materiaal,
        qto_volume: None,
        uitgesloten: false,
    }
}

fn ruimte(id: &str, min: [f64; 3], max: [f64; 3]) -> IfcElement {
    element(id, IfcSoort::Ruimte, min, max, None)
}

fn materialen() -> Vec<IfcMateriaal> {
    vec![
        IfcMateriaal {
            naam: "beton".into(),
            lambda: Some(2.0),
        },
        IfcMateriaal {
            naam: "isolatie".into(),
            lambda: Some(0.035),
        },
        IfcMateriaal {
            naam: "metselwerk".into(),
            lambda: Some(0.9),
        },
        IfcMateriaal {
            naam: "hout".into(),
            lambda: Some(0.13),
        },
    ]
}

fn invoer(kubus_min: [f64; 3], kubus_max: [f64; 3], elementen: Vec<IfcElement>) -> IfcInvoer {
    IfcInvoer {
        kubus_min,
        kubus_max,
        binnenpunt: None,
        elementen,
        materialen: materialen(),
        raster: RasterInstelling::default(),
        lijnen: None,
        kier_mm: 5.0,
        overlap_fractie: 0.01,
        volume_fractie: 0.02,
        lagen_tolerantie_mm: 3.0,
    }
}

/// Randklassen zoals het scherm ze levert: omgeving en Rs per klasse.
fn klassen_invoer() -> Invoer {
    let rs = [0.13, 0.17, 0.10, 0.04, 0.04, 0.04];
    Invoer {
        omgevingen: vec![
            Omgeving {
                naam: "binnen".into(),
                t: 20.0,
            },
            Omgeving {
                naam: "buiten".into(),
                t: -10.0,
            },
        ],
        binnen: None,
        buiten: None,
        blokken: vec![],
        randen: RAND_NAMEN
            .iter()
            .enumerate()
            .map(|(i, naam)| Rand {
                naam: (*naam).into(),
                omgeving: Some(if i < 3 {
                    "binnen".into()
                } else {
                    "buiten".into()
                }),
                x1: 0.0,
                y1: 0.0,
                z1: 0.0,
                x2: 0.0,
                y2: 0.0,
                z2: 0.0,
                rs: Some(rs[i]),
            })
            .collect(),
        delen_vlak: vec![],
        delen_lijn: vec![],
        meetpunten: vec![],
        raster: RasterInstelling::default(),
        controle_verfijning: false,
    }
}

fn rand(naam: &str, omgeving: &str, a: [f64; 3], b: [f64; 3], rs: f64) -> Rand {
    Rand {
        naam: naam.into(),
        omgeving: Some(omgeving.into()),
        x1: a[0],
        y1: a[1],
        z1: a[2],
        x2: b[0],
        y2: b[1],
        z2: b[2],
        rs: Some(rs),
    }
}

fn codes(inv: &IfcInvoer) -> Vec<String> {
    rooster_uit_ifc(inv)
        .unwrap()
        .bevindingen
        .iter()
        .map(|b| b.code.clone())
        .collect()
}

/// Hoek vloer-wand-wand: vloer 0..1000 x 0..1000 x 0..200, wand A (y 0..300),
/// wand B (x 0..300), ruimte erboven/ernaast; buiten eromheen.
fn hoek_elementen() -> Vec<IfcElement> {
    vec![
        element(
            "vloer",
            IfcSoort::Vloer,
            [0.0, 0.0, 0.0],
            [1000.0, 1000.0, 200.0],
            Some(0),
        ),
        element(
            "wand_a",
            IfcSoort::Wand,
            [0.0, 0.0, 200.0],
            [1000.0, 300.0, 1000.0],
            Some(2),
        ),
        element(
            "wand_b",
            IfcSoort::Wand,
            [0.0, 300.0, 200.0],
            [300.0, 1000.0, 1000.0],
            Some(1),
        ),
        ruimte("ruimte", [300.0, 300.0, 200.0], [1000.0, 1000.0, 1000.0]),
    ]
}

#[test]
fn hoek_uit_driehoeken_gelijk_aan_blokkenpad() {
    // Blokkenpad met rechthoekige randen.
    let mut blok = klassen_invoer();
    blok.blokken = vec![
        Blok {
            naam: "vloer".into(),
            x: 0.0,
            y: 0.0,
            z: 0.0,
            dx: 1000.0,
            dy: 1000.0,
            dz: 200.0,
            lambda: 2.0,
        },
        Blok {
            naam: "wand_a".into(),
            x: 0.0,
            y: 0.0,
            z: 200.0,
            dx: 1000.0,
            dy: 300.0,
            dz: 800.0,
            lambda: 0.9,
        },
        Blok {
            naam: "wand_b".into(),
            x: 0.0,
            y: 300.0,
            z: 200.0,
            dx: 300.0,
            dy: 700.0,
            dz: 800.0,
            lambda: 0.035,
        },
    ];
    blok.randen = vec![
        rand(
            "bi_a",
            "binnen",
            [300.0, 300.0, 200.0],
            [1000.0, 300.0, 1000.0],
            0.13,
        ),
        rand(
            "bi_b",
            "binnen",
            [300.0, 300.0, 200.0],
            [300.0, 1000.0, 1000.0],
            0.13,
        ),
        rand(
            "bi_vloer",
            "binnen",
            [300.0, 300.0, 200.0],
            [1000.0, 1000.0, 200.0],
            0.17,
        ),
        rand(
            "bu_x",
            "buiten",
            [0.0, 0.0, 0.0],
            [0.0, 1000.0, 1000.0],
            0.04,
        ),
        rand(
            "bu_y",
            "buiten",
            [0.0, 0.0, 0.0],
            [1000.0, 0.0, 1000.0],
            0.04,
        ),
        rand(
            "bu_z",
            "buiten",
            [0.0, 0.0, 0.0],
            [1000.0, 1000.0, 0.0],
            0.04,
        ),
    ];
    let ref_ = bereken(&blok).expect("blokkenpad");
    let ru = &ref_.uitvoer.rooster;

    // IFC-pad op dezelfde lijnen, met een extra luchtlaag van 300 mm eromheen.
    let mut inv = invoer([-300.0; 3], [1000.0; 3], hoek_elementen());
    let plak = |l: &[f64]| {
        let mut v = vec![-300.0];
        v.extend_from_slice(l);
        v
    };
    inv.lijnen = Some([plak(&ru.x), plak(&ru.y), plak(&ru.z)]);
    let r = rooster_uit_ifc(&inv).expect("ifc-rooster");
    assert!(!r.blokkerend(), "bevindingen: {:?}", r.bevindingen);
    // Randklassen aanwezig: wand binnen, vloer binnen, wand buiten, onderkant buiten.
    let heeft = |k: u8| r.vlakken.iter().any(|f| f.rand == k);
    assert!(
        heeft(RAND_BINNEN_WAND)
            && heeft(RAND_BINNEN_VLOER)
            && heeft(RAND_BUITEN_WAND)
            && heeft(RAND_BUITEN_ONDER)
    );
    assert!(!heeft(RAND_BINNEN_PLAFOND) && !heeft(RAND_BUITEN_BOVEN));
    let uit = bereken_rooster_vlakken(&klassen_invoer(), r.rooster.clone(), &r.vlakken)
        .expect("ifc-berekening");

    let (l_ref, l_ifc) = (ref_.uitvoer.l3d.unwrap(), uit.uitvoer.l3d.unwrap());
    let rel = ((l_ref - l_ifc) / l_ref).abs();
    assert!(rel < 1e-9, "L3D blokken {l_ref} ifc {l_ifc} rel {rel}");
    let (t_ref, t_ifc) = (
        ref_.uitvoer.tsi_min.as_ref().unwrap().t,
        uit.uitvoer.tsi_min.as_ref().unwrap().t,
    );
    assert!(
        (t_ref - t_ifc).abs() < 1e-9,
        "Tsi,min blokken {t_ref} ifc {t_ifc}"
    );
    assert!(
        (ref_.uitvoer.warmtestroom - uit.uitvoer.warmtestroom).abs() / ref_.uitvoer.warmtestroom
            < 1e-9
    );
    // Binnen- en buitenoppervlak gelijk aan het blokkenpad.
    let opp = |u: &thermal3d_core::Uitvoer, naam: &str| -> f64 {
        u.omgevingen
            .iter()
            .find(|o| o.naam == naam)
            .map(|o| o.oppervlak)
            .unwrap()
    };
    assert!((opp(&ref_.uitvoer, "binnen") - opp(&uit.uitvoer, "binnen")).abs() < 1e-9);
    assert!((opp(&ref_.uitvoer, "buiten") - opp(&uit.uitvoer, "buiten")).abs() < 1e-9);
}

#[test]
fn hoek_zonder_expliciete_lijnen_rekent() {
    let inv = invoer([-300.0; 3], [1000.0; 3], hoek_elementen());
    let r = rooster_uit_ifc(&inv).unwrap();
    assert!(!r.blokkerend(), "{:?}", r.bevindingen);
    assert!(r.rooster.x.iter().any(|v| (v - 300.0).abs() < 1e-9));
    assert!(r.rooster.z.iter().any(|v| (v - 200.0).abs() < 1e-9));
    let uit = bereken_rooster_vlakken(&klassen_invoer(), r.rooster.clone(), &r.vlakken).unwrap();
    assert!(uit.uitvoer.l3d.unwrap().is_finite());
    // Per element een verslag met controles.
    for e in r.elementen.iter().filter(|e| e.soort != IfcSoort::Ruimte) {
        assert!(
            e.mesh_gesloten && e.cellen > 0 && !e.controles.is_empty(),
            "{e:?}"
        );
    }
}

#[test]
fn vier_lagen_geven_vier_banden_en_dikteafwijking_wordt_gemeld() {
    let lagen = |diktes: [f64; 4]| IfcLagenset {
        as_index: None,
        lage_kant_eerst: None,
        omgedraaid: false,
        lagen: vec![
            IfcLaag {
                naam: "buitenblad".into(),
                dikte: diktes[0],
                materiaal: Some(2),
            },
            IfcLaag {
                naam: "isolatie".into(),
                dikte: diktes[1],
                materiaal: Some(1),
            },
            IfcLaag {
                naam: "binnenblad".into(),
                dikte: diktes[2],
                materiaal: Some(0),
            },
            IfcLaag {
                naam: "afwerking".into(),
                dikte: diktes[3],
                materiaal: Some(3),
            },
        ],
    };
    let mut wand = element(
        "wand",
        IfcSoort::Wand,
        [0.0, 0.0, 0.0],
        [1000.0, 400.0, 1000.0],
        None,
    );
    wand.lagenset = Some(lagen([20.0, 100.0, 200.0, 80.0]));
    let mut inv = invoer(
        [0.0, -300.0, 0.0],
        [1000.0, 1400.0, 1000.0],
        vec![
            wand,
            ruimte("ruimte", [0.0, 400.0, 0.0], [1000.0, 1400.0, 1000.0]),
        ],
    );
    inv.binnenpunt = Some([500.0, 900.0, 500.0]);
    let r = rooster_uit_ifc(&inv).unwrap();
    assert!(!r.blokkerend(), "{:?}", r.bevindingen);
    let v = &r.elementen[0];
    assert_eq!(v.lagen_as, Some(1));
    assert_eq!(
        v.lage_kant_eerst,
        Some(true),
        "eerste laag aan de buitenkant (lage y)"
    );
    // Laaggrenzen liggen op roosterlijnen (binnen 0,5 mm).
    for grens in [20.0, 120.0, 320.0] {
        assert!(
            r.rooster.y.iter().any(|l| (l - grens).abs() <= 0.5),
            "grens {grens} ontbreekt"
        );
    }
    // Elke cel in de wand heeft de lambda van de laag waarin het celmidden ligt.
    let ny = r.rooster.ny();
    let nx = r.rooster.nx();
    let lambdas = [0.9, 0.035, 2.0, 0.13];
    let mut per_laag = [0usize; 4];
    for (c, l) in r.rooster.lambda.iter().enumerate() {
        if r.cel_element[c] != 0 {
            continue;
        }
        let j = (c / nx) % ny;
        let yc = (r.rooster.y[j] + r.rooster.y[j + 1]) / 2.0;
        let laag = if yc < 20.0 {
            0
        } else if yc < 120.0 {
            1
        } else if yc < 320.0 {
            2
        } else {
            3
        };
        assert!(
            (l - lambdas[laag]).abs() < 1e-12,
            "cel {c} y {yc}: lambda {l}"
        );
        per_laag[laag] += 1;
    }
    assert!(per_laag.iter().all(|n| *n > 0));
    assert_eq!(
        v.lagen.iter().map(|l| l.cellen).collect::<Vec<_>>(),
        per_laag.to_vec()
    );
    assert!(!r
        .bevindingen
        .iter()
        .any(|b| b.code == "lagen_dikte_wijkt_af"));

    // 10 mm te weinig: gemeld; 2 mm: niet.
    inv.elementen[0].lagenset = Some(lagen([20.0, 100.0, 200.0, 70.0]));
    let c = codes(&inv);
    assert!(c.contains(&"lagen_dikte_wijkt_af".to_string()), "{c:?}");
    inv.elementen[0].lagenset = Some(lagen([20.0, 100.0, 200.0, 78.0]));
    assert!(!codes(&inv).contains(&"lagen_dikte_wijkt_af".to_string()));

    // Richting omkeren: eerste laag aan de hoge kant.
    inv.elementen[0].lagenset = Some(IfcLagenset {
        lage_kant_eerst: Some(false),
        ..lagen([20.0, 100.0, 200.0, 80.0])
    });
    let r2 = rooster_uit_ifc(&inv).unwrap();
    let c = r2.rooster.lambda.iter().enumerate().find(|(c, _)| {
        r2.cel_element[*c] == 0 && {
            let j = (c / nx) % ny;
            (r2.rooster.y[j] + r2.rooster.y[j + 1]) / 2.0 > 390.0
        }
    });
    assert!(
        (c.unwrap().1 - 0.9).abs() < 1e-12,
        "buitenblad nu aan de ruimtekant"
    );
}

/// Twee wanddelen met een kier van 3 mm ertussen, van buiten naar binnen.
fn kier_elementen(kier: f64) -> Vec<IfcElement> {
    vec![
        element(
            "wand_1",
            IfcSoort::Wand,
            [0.0, 0.0, 0.0],
            [500.0, 300.0, 1000.0],
            Some(2),
        ),
        element(
            "wand_2",
            IfcSoort::Wand,
            [500.0 + kier, 0.0, 0.0],
            [1000.0, 300.0, 1000.0],
            Some(2),
        ),
        ruimte("ruimte", [0.0, 300.0, 0.0], [1000.0, 1300.0, 1000.0]),
    ]
}

#[test]
fn kier_van_3mm_wordt_gesloten_en_gemeld() {
    let inv = invoer(
        [0.0, -300.0, 0.0],
        [1000.0, 1300.0, 1000.0],
        kier_elementen(3.0),
    );
    let r = rooster_uit_ifc(&inv).unwrap();
    assert!(!r.blokkerend(), "{:?}", r.bevindingen);
    let k = r
        .bevindingen
        .iter()
        .find(|b| b.code == "kier_gesloten")
        .expect("kier gemeld");
    assert_eq!(k.ernst, Ernst::Info);
    assert!(
        k.tekst.contains("3.0 mm") || k.tekst.contains("3,0 mm"),
        "{}",
        k.tekst
    );
    let n_kier = r.cel_lucht.iter().filter(|l| **l == LUCHT_KIER).count();
    assert!(n_kier > 0 && k.waarde == Some(3.0));
    let p = k.plaats.unwrap();
    assert!(
        (p[0] - 501.5).abs() < 1e-6 && (p[1] - 150.0).abs() < 1e-6,
        "plaats {p:?}"
    );
    // Binnen en buiten gescheiden.
    assert!(r.cel_lucht.contains(&LUCHT_BINNEN) && r.cel_lucht.contains(&LUCHT_BUITEN));
    let uit = bereken_rooster_vlakken(&klassen_invoer(), r.rooster.clone(), &r.vlakken).unwrap();
    assert!(uit.uitvoer.l3d.unwrap().is_finite());
}

#[test]
fn kier_boven_drempel_blokkeert_als_luchtpad() {
    let mut inv = invoer(
        [0.0, -300.0, 0.0],
        [1000.0, 1300.0, 1000.0],
        kier_elementen(8.0),
    );
    let r = rooster_uit_ifc(&inv).unwrap();
    assert!(r.blokkerend());
    assert!(r
        .bevindingen
        .iter()
        .any(|b| b.code == "luchtpad" && b.ernst == Ernst::Blokkerend));
    // Drempel instelbaar: op 10 mm wordt dezelfde kier gesloten.
    inv.kier_mm = 10.0;
    let r = rooster_uit_ifc(&inv).unwrap();
    assert!(!r.blokkerend(), "{:?}", r.bevindingen);
}

#[test]
fn ingesloten_holte_van_20mm_krijgt_lambda_eq() {
    // Spouw 20 mm, 800 x 800, rondom gesloten.
    let el = vec![
        element(
            "buitenblad",
            IfcSoort::Wand,
            [0.0, 0.0, 0.0],
            [1000.0, 100.0, 1000.0],
            Some(2),
        ),
        element(
            "binnenblad",
            IfcSoort::Wand,
            [0.0, 120.0, 0.0],
            [1000.0, 300.0, 1000.0],
            Some(0),
        ),
        element(
            "sluit_w",
            IfcSoort::Overig,
            [0.0, 100.0, 0.0],
            [100.0, 120.0, 1000.0],
            Some(3),
        ),
        element(
            "sluit_o",
            IfcSoort::Overig,
            [900.0, 100.0, 0.0],
            [1000.0, 120.0, 1000.0],
            Some(3),
        ),
        element(
            "sluit_onder",
            IfcSoort::Overig,
            [100.0, 100.0, 0.0],
            [900.0, 120.0, 100.0],
            Some(3),
        ),
        element(
            "sluit_boven",
            IfcSoort::Overig,
            [100.0, 100.0, 900.0],
            [900.0, 120.0, 1000.0],
            Some(3),
        ),
        ruimte("ruimte", [0.0, 300.0, 0.0], [1000.0, 1300.0, 1000.0]),
    ];
    let inv = invoer([0.0, -300.0, 0.0], [1000.0, 1300.0, 1000.0], el);
    let r = rooster_uit_ifc(&inv).unwrap();
    assert!(!r.blokkerend(), "{:?}", r.bevindingen);
    let h = r
        .bevindingen
        .iter()
        .find(|b| b.code == "holte_lambda_eq")
        .expect("holte gemeld");
    assert!(
        h.tekst.contains("bijlage F") && h.tekst.contains("F.1"),
        "{}",
        h.tekst
    );
    // d = 20 mm, d/b = 0,025 -> R tussen 0,17 (15 mm) en 0,18 (25 mm) = 0,175.
    let verwacht = 0.020 / 0.175;
    assert!(
        (h.waarde.unwrap() - verwacht).abs() < 1e-9,
        "{}",
        h.waarde.unwrap()
    );
    let holte_cellen: Vec<usize> = (0..r.rooster.lambda.len())
        .filter(|c| r.cel_lucht[*c] == LUCHT_HOLTE)
        .collect();
    assert!(!holte_cellen.is_empty());
    assert!(holte_cellen
        .iter()
        .all(|c| (r.rooster.lambda[*c] - verwacht).abs() < 1e-9));
    let g = r
        .luchtgebieden
        .iter()
        .find(|g| g.klasse == LUCHT_HOLTE)
        .unwrap();
    assert!((g.min[1] - 100.0).abs() < 1e-9 && (g.max[1] - 120.0).abs() < 1e-9);
    assert!(r
        .materialen
        .iter()
        .any(|m| m.naam.contains("holte") && m.lambda == Some(verwacht)));
    // Doorrekenen lukt.
    let uit = bereken_rooster_vlakken(&klassen_invoer(), r.rooster.clone(), &r.vlakken).unwrap();
    assert!(uit.uitvoer.l3d.unwrap() > 0.0);
}

/// Wand met een gat van 100 x 100 mm erdoor (vier delen om het gat).
fn wand_met_gat() -> Vec<IfcElement> {
    vec![
        element(
            "onder",
            IfcSoort::Wand,
            [0.0, 0.0, 0.0],
            [1000.0, 300.0, 400.0],
            Some(2),
        ),
        element(
            "boven",
            IfcSoort::Wand,
            [0.0, 0.0, 500.0],
            [1000.0, 300.0, 1000.0],
            Some(2),
        ),
        element(
            "links",
            IfcSoort::Wand,
            [0.0, 0.0, 400.0],
            [400.0, 300.0, 500.0],
            Some(2),
        ),
        element(
            "rechts",
            IfcSoort::Wand,
            [500.0, 0.0, 400.0],
            [1000.0, 300.0, 500.0],
            Some(2),
        ),
        ruimte("ruimte", [0.0, 300.0, 0.0], [1000.0, 1300.0, 1000.0]),
    ]
}

#[test]
fn gat_zonder_raam_blokkeert_met_plaats() {
    let inv = invoer([0.0, -300.0, 0.0], [1000.0, 1300.0, 1000.0], wand_met_gat());
    let r = rooster_uit_ifc(&inv).unwrap();
    assert!(r.blokkerend());
    let b = r
        .bevindingen
        .iter()
        .find(|b| b.code == "luchtpad")
        .expect("luchtpad gemeld");
    assert!(b.plaats.is_some());
    assert!(!r.bevindingen.iter().any(|b| b.code == "kier_gesloten"));
}

#[test]
fn gat_met_raam_wordt_adiabatisch_afgesloten_met_melding() {
    let mut el = wand_met_gat();
    el.push(element(
        "opening",
        IfcSoort::OpeningGevuld,
        [400.0, 0.0, 400.0],
        [500.0, 300.0, 500.0],
        None,
    ));
    let inv = invoer([0.0, -300.0, 0.0], [1000.0, 1300.0, 1000.0], el);
    let r = rooster_uit_ifc(&inv).unwrap();
    assert!(!r.blokkerend(), "{:?}", r.bevindingen);
    let k = r
        .bevindingen
        .iter()
        .find(|b| b.code == "kozijn_niet_meegerekend")
        .expect("melding kozijn");
    assert!(k.tekst.contains("niet meegerekend"));
    let n_open = r.cel_lucht.iter().filter(|l| **l == LUCHT_OPENING).count();
    assert!(n_open > 0);
    // Geen randvlak grenst aan een openingscel: dagkanten adiabatisch.
    let nx = r.rooster.nx();
    let ny = r.rooster.ny();
    for f in &r.vlakken {
        let c = f.cel as usize;
        let (i, j, k) = (c % nx, (c / nx) % ny, c / (nx * ny));
        let buur = match f.zijde {
            0 => (i - 1, j, k),
            1 => (i + 1, j, k),
            2 => (i, j - 1, k),
            3 => (i, j + 1, k),
            4 => (i, j, k - 1),
            _ => (i, j, k + 1),
        };
        let b = (buur.2 * ny + buur.1) * nx + buur.0;
        assert_ne!(r.cel_lucht[b], LUCHT_OPENING, "randvlak op dagkant");
    }
    let uit = bereken_rooster_vlakken(&klassen_invoer(), r.rooster.clone(), &r.vlakken).unwrap();
    assert!(uit.uitvoer.l3d.unwrap().is_finite());
}

#[test]
fn schuin_vlak_blokkeert_met_hoek() {
    // Wig: balk waarvan de bovenkant 30 graden helt.
    let (mut p, i) = doos([0.0, 0.0, 0.0], [1000.0, 300.0, 1000.0]);
    // bovenpunten aan de oostkant omlaag: tan(30) * 1000 = 577,35
    let dz = 1000.0 * (30.0_f64).to_radians().tan();
    for k in [5usize, 6] {
        p[3 * k + 2] -= dz;
    }
    let mut el = hoek_elementen();
    el.push(IfcElement {
        id: "wig".into(),
        naam: "wig".into(),
        soort: IfcSoort::Overig,
        posities: p,
        indices: i,
        lagenset: None,
        materiaal: Some(3),
        qto_volume: None,
        uitgesloten: false,
    });
    let inv = invoer([-300.0; 3], [1000.0; 3], el);
    let r = rooster_uit_ifc(&inv).unwrap();
    let b = r
        .bevindingen
        .iter()
        .find(|b| b.code == "schuin_vlak")
        .expect("schuin vlak gemeld");
    assert_eq!(b.ernst, Ernst::Blokkerend);
    assert!(
        (b.waarde.unwrap() - 30.0).abs() < 0.1,
        "hoek {}",
        b.waarde.unwrap()
    );
    assert!(b.tekst.contains("30.0"));
}

#[test]
fn open_mesh_onbekend_materiaal_en_overlap_worden_gemeld() {
    let mut el = hoek_elementen();
    // Open mesh: een driehoek weg uit de vloer.
    el[0].indices.truncate(33);
    // Onbekend materiaal op wand B.
    let mut inv = invoer([-300.0; 3], [1000.0; 3], el);
    inv.materialen[1].lambda = None;
    // Overlap: klein houten blok in wand A (10 % van wand A).
    inv.elementen.push(element(
        "regel",
        IfcSoort::Balk,
        [0.0, 0.0, 200.0],
        [1000.0, 300.0, 280.0],
        Some(3),
    ));
    inv.elementen[0].qto_volume = Some(1000.0 * 1000.0 * 200.0 * 1.10);
    let r = rooster_uit_ifc(&inv).unwrap();
    let c: Vec<&str> = r.bevindingen.iter().map(|b| b.code.as_str()).collect();
    for verwacht in [
        "mesh_open",
        "onbekend_materiaal",
        "overlap",
        "volume_wijkt_af",
    ] {
        assert!(c.contains(&verwacht), "{verwacht} ontbreekt in {c:?}");
    }
    let o = r.bevindingen.iter().find(|b| b.code == "overlap").unwrap();
    assert_eq!(o.ernst, Ernst::Waarschuwing);
    assert!(o.tekst.contains("kleinste element wint"));
    let onb = r
        .bevindingen
        .iter()
        .find(|b| b.code == "onbekend_materiaal")
        .unwrap();
    assert_eq!(onb.materiaal.as_deref(), Some("isolatie"));
    assert_eq!(onb.ernst, Ernst::Blokkerend);
    // Het kleine element heeft zijn cellen gekregen.
    let regel = r.elementen.iter().find(|e| e.naam == "regel").unwrap();
    assert!(regel.cellen > 0 && regel.overlap_verloren == 0);
    let wand_a = r.elementen.iter().find(|e| e.naam == "wand_a").unwrap();
    assert_eq!(wand_a.overlap_verloren, regel.cellen);
    // Weglaten van het open element haalt de blokkade van de mesh weg.
    inv.elementen[0].uitgesloten = true;
    let c = codes(&inv);
    assert!(!c.contains(&"mesh_open".to_string()) && c.contains(&"element_weggelaten".to_string()));
}

#[test]
fn te_groot_rooster_wordt_geweigerd_vooraf() {
    let mut inv = invoer([-300.0; 3], [1000.0; 3], hoek_elementen());
    inv.raster.min_cel = 0.5;
    inv.raster.max_cel = 1.0;
    let e = rooster_uit_ifc(&inv).expect_err("weigering");
    assert!(e.to_string().contains("te groot"), "{e}");
}

#[test]
fn miljoen_cellen_tegen_200_driehoeken() {
    // 17 balken = 204 driehoeken, verspreid in een kubus van 1000 mm; rooster 100^3.
    let mut el = Vec::new();
    for n in 0..16 {
        let x = (n % 4) as f64 * 250.0;
        let y = (n / 4) as f64 * 250.0;
        el.push(element(
            &format!("blok{n}"),
            IfcSoort::Overig,
            [x, y, 0.0],
            [x + 200.0, y + 200.0, 500.0],
            Some(n % 4),
        ));
    }
    el.push(element(
        "vloer",
        IfcSoort::Vloer,
        [0.0, 0.0, 500.0],
        [1000.0, 1000.0, 700.0],
        Some(0),
    ));
    el.push(ruimte(
        "ruimte",
        [0.0, 0.0, 700.0],
        [1000.0, 1000.0, 1000.0],
    ));
    let driehoeken: usize = el.iter().map(|e| e.indices.len() / 3).sum();
    assert!(driehoeken >= 200, "{driehoeken}");
    let mut inv = invoer([0.0; 3], [1000.0; 3], el);
    let lijn = |n: usize| {
        (0..=n)
            .map(|i| i as f64 * 1000.0 / n as f64)
            .collect::<Vec<_>>()
    };
    inv.lijnen = Some([lijn(100), lijn(100), lijn(100)]);
    let t0 = Instant::now();
    let r = rooster_uit_ifc(&inv).unwrap();
    let dt = t0.elapsed();
    assert_eq!(r.rooster.lambda.len(), 1_000_000);
    let gevuld = r.rooster.lambda.iter().filter(|l| **l > 0.0).count();
    // 16 x 200 x 200 x 500 + 1000 x 1000 x 200 = 320e6 + 200e6 mm3 op cellen van 1000 mm3.
    assert_eq!(gevuld, 520_000, "gevulde cellen");
    eprintln!("miljoen cellen, {driehoeken} driehoeken: {:?}", dt);
    if !cfg!(debug_assertions) {
        assert!(dt.as_secs_f64() < 2.0, "te traag: {dt:?}");
    }
}

// ------------------------------------------------------------ stap 7: 2D-snede

/// Randklassen voor de snede: zelfde Rs als `klassen_invoer`.
fn snede_randen() -> Vec<thermal2d_core::RoosterRand> {
    let rs = [0.13, 0.17, 0.10, 0.04, 0.04, 0.04];
    RAND_NAMEN
        .iter()
        .enumerate()
        .map(|(i, naam)| thermal2d_core::RoosterRand {
            naam: (*naam).into(),
            soort: if i < 3 {
                thermal2d_core::RandSoort::Binnen
            } else {
                thermal2d_core::RandSoort::Buiten
            },
            rs: Some(rs[i]),
        })
        .collect()
}

#[test]
fn snede_uit_rooster_gelijk_aan_handgetekende_2d_snede() {
    use thermal2d_core::{Deel1d, Rand as Rand2, RandSoort as Soort2, Rechthoek};
    // Handgetekende 2D-snede (x, z) door wand_b en de vloer, loodrecht op y:
    // bovenkant wand en rechterkant vloer liggen op de kubusrand (adiabatisch).
    let r2 = |naam: &str, soort: Soort2, p: [f64; 2], q: [f64; 2], rs: f64| Rand2 {
        naam: naam.into(),
        soort,
        x1: p[0],
        y1: p[1],
        x2: q[0],
        y2: q[1],
        rs: Some(rs),
    };
    let delen = vec![
        Deel1d {
            naam: "vloer".into(),
            u: 1.0 / (0.17 + 0.1 + 0.04),
            lengte: 700.0,
        },
        Deel1d {
            naam: "wand".into(),
            u: 1.0 / (0.13 + 0.3 / 0.035 + 0.04),
            lengte: 800.0,
        },
    ];
    let hand = thermal2d_core::Invoer {
        t_binnen: 20.0,
        t_buiten: -10.0,
        rechthoeken: vec![
            Rechthoek {
                naam: "vloer".into(),
                x: 0.0,
                y: 0.0,
                b: 1000.0,
                h: 200.0,
                lambda: 2.0,
            },
            Rechthoek {
                naam: "wand_b".into(),
                x: 0.0,
                y: 200.0,
                b: 300.0,
                h: 800.0,
                lambda: 0.035,
            },
        ],
        randen: vec![
            r2(
                "bi_vloer",
                Soort2::Binnen,
                [300.0, 200.0],
                [1000.0, 200.0],
                0.17,
            ),
            r2(
                "bi_wand",
                Soort2::Binnen,
                [300.0, 200.0],
                [300.0, 1000.0],
                0.13,
            ),
            r2("bu_onder", Soort2::Buiten, [0.0, 0.0], [1000.0, 0.0], 0.04),
            r2("bu_links", Soort2::Buiten, [0.0, 0.0], [0.0, 1000.0], 0.04),
        ],
        delen_1d: delen.clone(),
        meetpunten: vec![],
        raster: thermal2d_core::RasterInstelling::default(),
        controle_verdubbeling: false,
    };
    let ref_ = thermal2d_core::bereken(&hand).expect("2D-blokkenpad");

    // IFC-pad op dezelfde lijnen in x en z; y vrij (snede door y = 600).
    let mut inv = invoer([-300.0; 3], [1000.0; 3], hoek_elementen());
    let plak = |l: &[f64]| {
        let mut v = vec![-300.0];
        v.extend_from_slice(l);
        v
    };
    inv.lijnen = Some([
        plak(&ref_.veld.x),
        vec![-300.0, 0.0, 300.0, 650.0, 1000.0],
        plak(&ref_.veld.y),
    ]);
    let r = rooster_uit_ifc(&inv).expect("ifc-rooster");
    assert!(!r.blokkerend(), "{:?}", r.bevindingen);
    let sn = r
        .bereken_snede(&SnedeInvoer {
            as_index: 1,
            plaats: 600.0,
            t_binnen: 20.0,
            t_buiten: -10.0,
            randen: snede_randen(),
            delen_1d: delen.clone(),
            meetpunten: vec![],
            verfijning: 1,
        })
        .expect("snede");
    assert_eq!(sn.snede.h_as, 0);
    assert_eq!(sn.snede.v_as, 2);
    assert!((sn.snede.plaats - 475.0).abs() < 1e-9);
    let uit = &sn.uitvoer;
    let rel = |a: f64, b: f64| ((a - b) / a).abs();
    assert!(
        rel(ref_.l2d, uit.l2d) < 1e-9,
        "L2D hand {} snede {}",
        ref_.l2d,
        uit.l2d
    );
    assert!(
        rel(ref_.psi.unwrap(), uit.psi.unwrap()) < 1e-9,
        "psi hand {:?} snede {:?}",
        ref_.psi,
        uit.psi
    );
    assert!((ref_.tsi_min.as_ref().unwrap().t - uit.tsi_min.as_ref().unwrap().t).abs() < 1e-9);
    assert_eq!(ref_.oplosser.cellen, uit.oplosser.cellen);
    // Randklassen: vloer binnen 700 mm, wand binnen 800 mm, buiten onder 1000, buiten wand 1000 (x = 0).
    let lengte = |k: usize| uit.randen[k].lengte;
    assert!((lengte(RAND_BINNEN_VLOER as usize) - 700.0).abs() < 1e-9);
    assert!((lengte(RAND_BINNEN_WAND as usize) - 800.0).abs() < 1e-9);
    assert!((lengte(RAND_BUITEN_ONDER as usize) - 1000.0).abs() < 1e-9);
    assert!((lengte(RAND_BUITEN_WAND as usize) - 1000.0).abs() < 1e-9);
    assert_eq!(lengte(RAND_BINNEN_PLAFOND as usize), 0.0);
    assert_eq!(lengte(RAND_BUITEN_BOVEN as usize), 0.0);

    // Verfijning 2: vier keer zoveel cellen, zelfde randlengten, L2D binnen 0,5 % van het grove resultaat
    // en dichter bij de controle met verdubbeld raster van het 2D-blokkenpad.
    let fijn = r
        .bereken_snede(&SnedeInvoer {
            as_index: 1,
            plaats: 600.0,
            t_binnen: 20.0,
            t_buiten: -10.0,
            randen: snede_randen(),
            delen_1d: delen,
            meetpunten: vec![],
            verfijning: 2,
        })
        .expect("snede verfijnd")
        .uitvoer;
    assert_eq!(fijn.oplosser.cellen, 4 * uit.oplosser.cellen);
    assert!((fijn.randen[RAND_BINNEN_VLOER as usize].lengte - 700.0).abs() < 1e-9);
    assert!((fijn.randen[RAND_BUITEN_WAND as usize].lengte - 1000.0).abs() < 1e-9);
    assert!(
        rel(uit.l2d, fijn.l2d) < 5e-3,
        "grof {} fijn {}",
        uit.l2d,
        fijn.l2d
    );
    let mut hand2 = hand.clone();
    hand2.controle_verdubbeling = true;
    let ref2 = thermal2d_core::bereken(&hand2)
        .unwrap()
        .verdubbeling
        .unwrap();
    assert!(
        rel(ref2.l2d, fijn.l2d) < 1e-9,
        "verdubbeld 2D {} snede verfijnd {}",
        ref2.l2d,
        fijn.l2d
    );

    // Buiten het rooster en op een blokkerend rooster: fout.
    assert!(r.snede(1, 5000.0).is_err());
    assert!(r.snede(3, 0.0).is_err());
}

/// L-vormige vloer als een mesh (twee dozen aaneen): de binnengrens bij de sprong
/// moet een roosterlijn zijn, ook al ligt hij niet op de omhullende en is er geen
/// lagenset. Een extra tredevorm buiten de kubus telt niet mee.
#[test]
fn haakse_binnengrens_van_l_vorm_wordt_roosterlijn() {
    let (mut p, mut i) = doos([0.0, 0.0, 0.0], [1000.0, 1000.0, 200.0]);
    let (p2, i2) = doos([0.0, 1000.0, 0.0], [400.0, 2000.0, 200.0]);
    let n = (p.len() / 3) as u32;
    p.extend(p2);
    i.extend(i2.iter().map(|k| k + n));
    // Buiten de kubus: nog een sprong die het aantal vlakken opdrijft.
    for k in 0..20 {
        let (p3, i3) = doos(
            [k as f64 * 50.0, 2000.0, 0.0],
            [k as f64 * 50.0 + 50.0, 2100.0, 200.0],
        );
        let n = (p.len() / 3) as u32;
        p.extend(p3);
        i.extend(i3.iter().map(|m| m + n));
    }
    let vloer = IfcElement {
        id: "l".into(),
        naam: "l-vloer".into(),
        soort: IfcSoort::Vloer,
        posities: p,
        indices: i,
        lagenset: None,
        materiaal: Some(0),
        qto_volume: None,
        uitgesloten: false,
    };
    let inv = invoer(
        [-300.0, -300.0, -300.0],
        [1500.0, 1800.0, 700.0],
        vec![
            vloer,
            ruimte("r", [0.0, 0.0, 200.0], [1500.0, 1800.0, 700.0]),
        ],
    );
    let r = rooster_uit_ifc(&inv).unwrap();
    assert!(
        r.rooster.x.iter().any(|v| (v - 400.0).abs() < 1e-9),
        "x = 400 ontbreekt: {:?}",
        r.rooster.x
    );
    assert!(
        r.rooster.y.iter().any(|v| (v - 1000.0).abs() < 1e-9),
        "y = 1000 ontbreekt"
    );
    // De sprongen buiten de kubus (x = 50, 100, ...) geven geen lijnen.
    assert!(!r
        .rooster
        .x
        .iter()
        .any(|v| (v - 50.0).abs() < 1e-9 || (v - 150.0).abs() < 1e-9));
    // Volume van de cellen = volume van de L in de kubus (geen sprong die midden in een cel valt).
    let e = &r.elementen[0];
    assert!(
        (e.cel_volume - (1000.0 * 1000.0 * 200.0 + 400.0 * 800.0 * 200.0)).abs() < 1.0,
        "celvolume {}",
        e.cel_volume
    );
}

/// Twee overlappende lichamen in een element (zoals een wand met een extra
/// sweep) geven geen gat: het omwentelingsgetal telt de overlap als binnen.
#[test]
fn overlappende_lichamen_in_een_element_geven_geen_gat() {
    let (mut p, mut i) = doos([-300.0, 0.0, -300.0], [1300.0, 200.0, 1300.0]);
    let (p2, i2) = doos([300.0, 0.0, 300.0], [700.0, 200.0, 700.0]);
    let n = (p.len() / 3) as u32;
    p.extend(p2);
    i.extend(i2.iter().map(|k| k + n));
    let wand = IfcElement {
        id: "w".into(),
        naam: "wand".into(),
        soort: IfcSoort::Wand,
        posities: p,
        indices: i,
        lagenset: None,
        materiaal: Some(0),
        qto_volume: None,
        uitgesloten: false,
    };
    let mut enkel = element(
        "w",
        IfcSoort::Wand,
        [-300.0, 0.0, -300.0],
        [1300.0, 200.0, 1300.0],
        Some(0),
    );
    enkel.naam = "wand".into();
    let kubus = ([-300.0, -500.0, -300.0], [1300.0, 700.0, 1300.0]);
    let ruimte_ = ruimte("r", [-300.0, 200.0, -300.0], [1300.0, 700.0, 1300.0]);
    let r1 = rooster_uit_ifc(&invoer(kubus.0, kubus.1, vec![wand, ruimte_.clone()])).unwrap();
    let r2 = rooster_uit_ifc(&invoer(kubus.0, kubus.1, vec![enkel, ruimte_])).unwrap();
    assert!(
        !r1.blokkerend(),
        "{:?}",
        r1.bevindingen.iter().map(|b| &b.code).collect::<Vec<_>>()
    );
    // Het binnenlichaam voegt roosterlijnen toe, dus vergelijk op volume, niet op celaantal.
    let (v1, v2) = (r1.elementen[0].cel_volume, r2.elementen[0].cel_volume);
    assert!(
        (v1 - v2).abs() < 1e-6 * v2,
        "overlap mag geen gat geven: {v1} tegen {v2}"
    );
    assert!(!r1
        .bevindingen
        .iter()
        .any(|b| b.code == "luchtpad" || b.code == "holte_lambda_eq"));
}

/// Omdraaien werkt ook als de richting is afgeleid (geen IfcMaterialLayerSetUsage).
#[test]
fn omdraaien_keert_ook_afgeleide_laagrichting_om() {
    let lagenset = |omgedraaid: bool| IfcLagenset {
        as_index: None,
        lage_kant_eerst: None,
        omgedraaid,
        lagen: vec![
            IfcLaag {
                naam: "a".into(),
                dikte: 100.0,
                materiaal: Some(0),
            },
            IfcLaag {
                naam: "b".into(),
                dikte: 100.0,
                materiaal: Some(1),
            },
        ],
    };
    let maak = |omgedraaid: bool| {
        let mut wand = element(
            "w",
            IfcSoort::Wand,
            [0.0, -200.0, -200.0],
            [200.0, 1200.0, 1200.0],
            None,
        );
        wand.lagenset = Some(lagenset(omgedraaid));
        let mut inv = invoer(
            [-300.0, -200.0, -200.0],
            [700.0, 1200.0, 1200.0],
            vec![
                wand,
                ruimte("r", [200.0, -200.0, -200.0], [700.0, 1200.0, 1200.0]),
            ],
        );
        inv.materialen = vec![
            IfcMateriaal {
                naam: "a".into(),
                lambda: Some(1.0),
            },
            IfcMateriaal {
                naam: "b".into(),
                lambda: Some(0.04),
            },
        ];
        rooster_uit_ifc(&inv).unwrap()
    };
    let (r1, r2) = (maak(false), maak(true));
    assert_eq!(
        r1.elementen[0].lage_kant_eerst,
        Some(true),
        "eerste laag het verst van het binnenpunt (lage x-kant)"
    );
    assert_eq!(r2.elementen[0].lage_kant_eerst, Some(false), "omgedraaid");
    let cel_links = |r: &IfcRooster| {
        let nx = r.rooster.x.len() - 1;
        let i = r.rooster.x.iter().position(|v| *v > 50.0).unwrap() - 1;
        let j = r.rooster.y.iter().position(|v| *v > 500.0).unwrap() - 1;
        let k = r.rooster.z.iter().position(|v| *v > 500.0).unwrap() - 1;
        r.rooster.lambda[(k * (r.rooster.y.len() - 1) + j) * nx + i]
    };
    assert!((cel_links(&r1) - 1.0).abs() < 1e-12);
    assert!((cel_links(&r2) - 0.04).abs() < 1e-12);
    let b = r2
        .bevindingen
        .iter()
        .find(|b| b.code == "laagrichting_afgeleid")
        .unwrap();
    assert!(b.tekst.contains("omgedraaid"), "{}", b.tekst);
}

/// Een laatste laag van 0 mm (folie) krijgt de restcellen niet.
#[test]
fn laatste_laag_van_nul_mm_krijgt_geen_restcellen() {
    let mut wand = element(
        "w",
        IfcSoort::Wand,
        [0.0, -200.0, -200.0],
        [202.0, 1200.0, 1200.0],
        None,
    );
    wand.lagenset = Some(IfcLagenset {
        as_index: Some(0),
        lage_kant_eerst: Some(true),
        omgedraaid: false,
        lagen: vec![
            IfcLaag {
                naam: "beton".into(),
                dikte: 200.0,
                materiaal: Some(0),
            },
            IfcLaag {
                naam: "folie".into(),
                dikte: 0.0,
                materiaal: Some(1),
            },
        ],
    });
    let mut inv = invoer(
        [-300.0, -200.0, -200.0],
        [700.0, 1200.0, 1200.0],
        vec![
            wand,
            ruimte("r", [202.0, -200.0, -200.0], [700.0, 1200.0, 1200.0]),
        ],
    );
    inv.materialen = vec![
        IfcMateriaal {
            naam: "beton".into(),
            lambda: Some(2.0),
        },
        IfcMateriaal {
            naam: "folie".into(),
            lambda: Some(0.2),
        },
    ];
    let r = rooster_uit_ifc(&inv).unwrap();
    assert!(
        !r.rooster.lambda.iter().any(|l| (*l - 0.2).abs() < 1e-12),
        "folie van 0 mm mag geen cel krijgen"
    );
}

/// Elk buitengebied wordt gemeld; een gesloten kier die binnen en buiten verbond
/// is een waarschuwing.
#[test]
fn buitengebied_wordt_gemeld_en_kier_door_de_schil_waarschuwt() {
    // Wand in twee delen met een spleet van 4 mm ertussen, van binnen naar buiten.
    let w1 = element(
        "w1",
        IfcSoort::Wand,
        [0.0, -200.0, -200.0],
        [200.0, 498.0, 1200.0],
        Some(0),
    );
    let w2 = element(
        "w2",
        IfcSoort::Wand,
        [0.0, 502.0, -200.0],
        [200.0, 1200.0, 1200.0],
        Some(0),
    );
    let mut inv = invoer(
        [-300.0, -200.0, -200.0],
        [700.0, 1200.0, 1200.0],
        vec![
            w1,
            w2,
            ruimte("r", [200.0, -200.0, -200.0], [700.0, 1200.0, 1200.0]),
        ],
    );
    inv.kier_mm = 5.0;
    let r = rooster_uit_ifc(&inv).unwrap();
    assert!(
        !r.blokkerend(),
        "{:?}",
        r.bevindingen.iter().map(|b| &b.code).collect::<Vec<_>>()
    );
    assert!(r.bevindingen.iter().any(|b| b.code == "kier_gesloten"));
    let k = r
        .bevindingen
        .iter()
        .find(|b| b.code == "kier_binnen_buiten")
        .expect("kier door de schil gemeld");
    assert_eq!(k.ernst, Ernst::Waarschuwing);
    let buiten: Vec<_> = r
        .bevindingen
        .iter()
        .filter(|b| b.code == "buitenlucht_gebied")
        .collect();
    assert_eq!(buiten.len(), 1, "een buitengebied, een melding");
    assert_eq!(buiten[0].ernst, Ernst::Info);
}

/// Een smalle luchtlaag tussen twee bladen die de kubusrand raakt, telt als
/// buitenlucht (besluit kubusrand) maar krijgt een waarschuwing.
#[test]
fn spouw_die_de_kubusrand_raakt_waarschuwt() {
    let binnenblad = element(
        "b",
        IfcSoort::Wand,
        [0.0, -200.0, -200.0],
        [100.0, 1200.0, 1200.0],
        Some(0),
    );
    let buitenblad = element(
        "u",
        IfcSoort::Wand,
        [-240.0, -200.0, -200.0],
        [-140.0, 1200.0, 1200.0],
        Some(0),
    );
    let inv = invoer(
        [-500.0, -200.0, -200.0],
        [700.0, 1200.0, 1200.0],
        vec![
            binnenblad,
            buitenblad,
            ruimte("r", [100.0, -200.0, -200.0], [700.0, 1200.0, 1200.0]),
        ],
    );
    let r = rooster_uit_ifc(&inv).unwrap();
    let buiten: Vec<_> = r
        .bevindingen
        .iter()
        .filter(|b| b.code == "buitenlucht_gebied")
        .collect();
    assert_eq!(
        buiten.len(),
        2,
        "{:?}",
        buiten.iter().map(|b| &b.tekst).collect::<Vec<_>>()
    );
    assert!(buiten.iter().all(|b| b.ernst == Ernst::Waarschuwing));
    assert!(buiten.iter().any(|b| b.tekst.contains("spouw")));
}

/// Meer dan zestien haakse vlakken per as in de kubus: de extra roosterlijnen
/// vervallen, maar niet stil. Een vloer met twintig ribbels binnen de kubus
/// krijgt de waarschuwing `vlakgrenzen_begrensd` voor de x-as; de L-vorm
/// hierboven (twee vlakken) niet.
#[test]
fn meer_dan_zestien_vlakken_per_as_waarschuwt() {
    let (mut p, mut i) = doos([0.0, 0.0, 0.0], [1500.0, 1000.0, 200.0]);
    for k in 0..20 {
        let (p3, i3) = doos(
            [k as f64 * 70.0, 1000.0, 0.0],
            [k as f64 * 70.0 + 35.0, 1200.0, 200.0],
        );
        let n = (p.len() / 3) as u32;
        p.extend(p3);
        i.extend(i3.iter().map(|m| m + n));
    }
    let vloer = IfcElement {
        id: "rib".into(),
        naam: "ribbelvloer".into(),
        soort: IfcSoort::Vloer,
        posities: p,
        indices: i,
        lagenset: None,
        materiaal: Some(0),
        qto_volume: None,
        uitgesloten: false,
    };
    let inv = invoer(
        [-300.0, -300.0, -300.0],
        [1500.0, 1500.0, 700.0],
        vec![
            vloer,
            ruimte("r", [0.0, 0.0, 200.0], [1500.0, 1500.0, 700.0]),
        ],
    );
    let r = rooster_uit_ifc(&inv).unwrap();
    let w: Vec<_> = r
        .bevindingen
        .iter()
        .filter(|b| b.code == "vlakgrenzen_begrensd")
        .collect();
    assert_eq!(w.len(), 1, "{:?}", codes(&inv));
    assert_eq!(w[0].ernst, Ernst::Waarschuwing);
    assert_eq!(w[0].element, Some(0));
    assert!(w[0].tekst.contains("loodrecht op x"), "{}", w[0].tekst);
    assert!(w[0].waarde.unwrap() > 16.0);
    // De ribbelgrenzen (x = 35, 70, ...) zijn geen roosterlijn; de omhullende wel.
    assert!(!r.rooster.x.iter().any(|v| (v - 35.0).abs() < 1e-9));
    assert!(r.rooster.x.iter().any(|v| (v - 1500.0).abs() < 1e-9));
}
