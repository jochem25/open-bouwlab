//! `bereken_rooster` (voorgebouwd rooster, O-2026-12-28-02 stap 7): op dezelfde
//! rasterlijnen gelijk aan het blokkenpad, 1D-controle en invoerfouten.

use thermal2d_core::{
    bereken, bereken_rooster, Deel1d, Invoer, Rand, RandSoort, RasterInstelling, Rechthoek,
    RoosterInvoer, RoosterRand, Roostervlak, Uitvoer,
};

fn rechthoek(naam: &str, x: f64, y: f64, b: f64, h: f64, lambda: f64) -> Rechthoek {
    Rechthoek {
        naam: naam.into(),
        x,
        y,
        b,
        h,
        lambda,
    }
}

fn rand(naam: &str, soort: RandSoort, p: [f64; 2], q: [f64; 2], rs: f64) -> Rand {
    Rand {
        naam: naam.into(),
        soort,
        x1: p[0],
        y1: p[1],
        x2: q[0],
        y2: q[1],
        rs: Some(rs),
    }
}

/// Hoek vloer-wand met 1D-delen voor psi.
fn hoek() -> Invoer {
    Invoer {
        t_binnen: 20.0,
        t_buiten: -10.0,
        rechthoeken: vec![
            rechthoek("vloer", 0.0, 0.0, 1000.0, 200.0, 2.0),
            rechthoek("wand", 0.0, 200.0, 300.0, 800.0, 0.035),
        ],
        randen: vec![
            rand(
                "bi_vloer",
                RandSoort::Binnen,
                [300.0, 200.0],
                [1000.0, 200.0],
                0.17,
            ),
            rand(
                "bi_wand",
                RandSoort::Binnen,
                [300.0, 200.0],
                [300.0, 1000.0],
                0.13,
            ),
            rand(
                "bu_onder",
                RandSoort::Buiten,
                [0.0, 0.0],
                [1000.0, 0.0],
                0.04,
            ),
            rand(
                "bu_links",
                RandSoort::Buiten,
                [0.0, 0.0],
                [0.0, 1000.0],
                0.04,
            ),
            rand(
                "bu_boven",
                RandSoort::Buiten,
                [0.0, 1000.0],
                [300.0, 1000.0],
                0.04,
            ),
            rand(
                "bu_rechts",
                RandSoort::Buiten,
                [1000.0, 0.0],
                [1000.0, 200.0],
                0.04,
            ),
        ],
        delen_1d: vec![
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
        ],
        meetpunten: vec![],
        raster: RasterInstelling::default(),
        controle_verdubbeling: false,
    }
}

/// Bouwt uit een blokkeninvoer en het raster van zijn uitkomst een `RoosterInvoer`,
/// onafhankelijk van de kern: lambda uit de laatste rechthoek om het celmidden,
/// randvlakken uit de randsegmenten die het midden van een omtrekzijde bevatten.
fn rooster_van(inv: &Invoer, uit: &Uitvoer) -> RoosterInvoer {
    let (x, y) = (uit.veld.x.clone(), uit.veld.y.clone());
    let (nx, ny) = (x.len() - 1, y.len() - 1);
    let lambda_op = |xc: f64, yc: f64| -> f64 {
        inv.rechthoeken
            .iter()
            .rev()
            .find(|r| xc > r.x && xc < r.x + r.b && yc > r.y && yc < r.y + r.h)
            .map_or(0.0, |r| r.lambda)
    };
    let mut lambda = vec![0.0; nx * ny];
    for j in 0..ny {
        for i in 0..nx {
            lambda[j * nx + i] = lambda_op((x[i] + x[i + 1]) / 2.0, (y[j] + y[j + 1]) / 2.0);
        }
    }
    let op_segment = |r: &Rand, mx: f64, my: f64| -> bool {
        let tussen = |v: f64, p: f64, q: f64| v > p.min(q) && v < p.max(q);
        if (r.x1 - r.x2).abs() < 1e-9 {
            (mx - r.x1).abs() < 1e-9 && tussen(my, r.y1, r.y2)
        } else {
            (my - r.y1).abs() < 1e-9 && tussen(mx, r.x1, r.x2)
        }
    };
    let mut vlakken = Vec::new();
    for j in 0..ny {
        for i in 0..nx {
            let c = j * nx + i;
            if lambda[c] == 0.0 {
                continue;
            }
            let buur = |di: isize, dj: isize| -> bool {
                let (ii, jj) = (i as isize + di, j as isize + dj);
                ii >= 0
                    && jj >= 0
                    && (ii as usize) < nx
                    && (jj as usize) < ny
                    && lambda[jj as usize * nx + ii as usize] > 0.0
            };
            let (xm, ym) = ((x[i] + x[i + 1]) / 2.0, (y[j] + y[j + 1]) / 2.0);
            let zijden = [
                (0u8, (-1, 0), (x[i], ym)),
                (1, (1, 0), (x[i + 1], ym)),
                (2, (0, -1), (xm, y[j])),
                (3, (0, 1), (xm, y[j + 1])),
            ];
            for (zijde, (di, dj), (mx, my)) in zijden {
                if buur(di, dj) {
                    continue;
                }
                if let Some(k) = inv.randen.iter().position(|r| op_segment(r, mx, my)) {
                    vlakken.push(Roostervlak {
                        cel: c as u32,
                        zijde,
                        rand: k as u8,
                    });
                }
            }
        }
    }
    RoosterInvoer {
        t_binnen: inv.t_binnen,
        t_buiten: inv.t_buiten,
        x,
        y,
        lambda,
        randen: inv
            .randen
            .iter()
            .map(|r| RoosterRand {
                naam: r.naam.clone(),
                soort: r.soort,
                rs: r.rs,
            })
            .collect(),
        vlakken,
        delen_1d: inv.delen_1d.clone(),
        meetpunten: vec![],
    }
}

#[test]
fn rooster_op_dezelfde_lijnen_gelijk_aan_blokkenpad() {
    let inv = hoek();
    let blok = bereken(&inv).expect("blokkenpad");
    let ri = rooster_van(&inv, &blok);
    assert!(ri.vlakken.len() > 20);
    let uit = bereken_rooster(&ri).expect("roosterpad");

    let rel = |a: f64, b: f64| ((a - b) / a).abs();
    assert!(
        rel(blok.l2d, uit.l2d) < 1e-9,
        "L2D blok {} rooster {}",
        blok.l2d,
        uit.l2d
    );
    assert!(
        rel(blok.psi.unwrap(), uit.psi.unwrap()) < 1e-9,
        "psi blok {:?} rooster {:?}",
        blok.psi,
        uit.psi
    );
    let (ta, tb) = (
        blok.tsi_min.as_ref().unwrap(),
        uit.tsi_min.as_ref().unwrap(),
    );
    assert!((ta.t - tb.t).abs() < 1e-9 && (ta.x - tb.x).abs() < 1e-9 && (ta.y - tb.y).abs() < 1e-9);
    assert_eq!(blok.oplosser.cellen, uit.oplosser.cellen);
    for (a, b) in blok.randen.iter().zip(&uit.randen) {
        assert_eq!(a.naam, b.naam);
        assert!(
            (a.lengte - b.lengte).abs() < 1e-9,
            "{}: lengte {} tegen {}",
            a.naam,
            a.lengte,
            b.lengte
        );
        assert!(
            (a.warmtestroom - b.warmtestroom).abs() < 1e-9 * blok.warmtestroom,
            "{}: stroom",
            a.naam
        );
    }
    assert_eq!(blok.veld.x, uit.veld.x);
    assert!(blok
        .veld
        .t_cel
        .iter()
        .zip(&uit.veld.t_cel)
        .all(|(a, b)| match (a, b) {
            (Some(a), Some(b)) => (a - b).abs() < 1e-3,
            (None, None) => true,
            _ => false,
        }));
    assert!(uit.waarschuwingen.is_empty());
}

fn plaat() -> RoosterInvoer {
    // Plaat 1000 x 200 mm, lambda 2, binnen boven (Rsi 0,13), buiten onder (Rse 0,04).
    let x = vec![0.0, 250.0, 500.0, 750.0, 1000.0];
    let y = vec![0.0, 50.0, 100.0, 150.0, 200.0];
    let (nx, ny) = (x.len() - 1, y.len() - 1);
    let mut vlakken = Vec::new();
    for i in 0..nx {
        vlakken.push(Roostervlak {
            cel: i as u32,
            zijde: 2,
            rand: 1,
        });
        vlakken.push(Roostervlak {
            cel: ((ny - 1) * nx + i) as u32,
            zijde: 3,
            rand: 0,
        });
    }
    RoosterInvoer {
        t_binnen: 20.0,
        t_buiten: 0.0,
        x,
        y,
        lambda: vec![2.0; nx * ny],
        randen: vec![
            RoosterRand {
                naam: "binnen".into(),
                soort: RandSoort::Binnen,
                rs: Some(0.13),
            },
            RoosterRand {
                naam: "buiten".into(),
                soort: RandSoort::Buiten,
                rs: Some(0.04),
            },
        ],
        vlakken: vec![],
        delen_1d: vec![],
        meetpunten: vec![],
    }
    .with_vlakken(vlakken)
}

trait MetVlakken {
    fn with_vlakken(self, v: Vec<Roostervlak>) -> Self;
}
impl MetVlakken for RoosterInvoer {
    fn with_vlakken(mut self, v: Vec<Roostervlak>) -> Self {
        self.vlakken = v;
        self
    }
}

#[test]
fn plaat_1d_klopt_met_de_hand() {
    let uit = bereken_rooster(&plaat()).unwrap();
    let verwacht = 1.0 / (0.13 + 0.2 / 2.0 + 0.04);
    assert!(
        ((uit.l2d - verwacht) / verwacht).abs() < 1e-9,
        "L2D {} verwacht {verwacht}",
        uit.l2d
    );
    let tsi = 20.0 - 20.0 * 0.13 * verwacht;
    assert!((uit.tsi_min.unwrap().t - tsi).abs() < 1e-6);
    assert!(uit.randen.iter().all(|r| (r.lengte - 1000.0).abs() < 1e-9));
    assert!(uit.psi.is_none());
}

#[test]
fn rand_zonder_vlakken_is_leeg_geen_fout() {
    let mut inv = plaat();
    inv.randen.push(RoosterRand {
        naam: "ongebruikt".into(),
        soort: RandSoort::Buiten,
        rs: Some(0.04),
    });
    let uit = bereken_rooster(&inv).unwrap();
    assert_eq!(uit.randen[2].lengte, 0.0);
    assert!(uit.waarschuwingen.is_empty());
}

#[test]
fn invoerfouten_worden_gemeld() {
    let fout = |inv: &RoosterInvoer| bereken_rooster(inv).unwrap_err().to_string();
    // Vlak op een zijde met een buur.
    let mut inv = plaat();
    inv.vlakken.push(Roostervlak {
        cel: 0,
        zijde: 1,
        rand: 0,
    });
    assert!(
        fout(&inv).contains("ligt niet op de omtrek"),
        "{}",
        fout(&inv)
    );
    // Dubbel vlak.
    let mut inv = plaat();
    inv.vlakken.push(Roostervlak {
        cel: 0,
        zijde: 2,
        rand: 0,
    });
    assert!(fout(&inv).contains("dubbel"));
    // Rs ontbreekt.
    let mut inv = plaat();
    inv.randen[0].rs = None;
    assert!(fout(&inv).contains("Rs ontbreekt"));
    // Geen binnenrand.
    let mut inv = plaat();
    inv.vlakken.retain(|f| f.rand != 0);
    assert!(fout(&inv).contains("binnenrand"));
    // Lambda-lengte klopt niet.
    let mut inv = plaat();
    inv.lambda.pop();
    assert!(fout(&inv).contains("lambda"));
    // Vlak buiten het rooster.
    let mut inv = plaat();
    inv.vlakken.push(Roostervlak {
        cel: 999,
        zijde: 0,
        rand: 0,
    });
    assert!(fout(&inv).contains("buiten het rooster"));
}
