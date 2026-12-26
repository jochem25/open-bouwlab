//! Opbouw van het niet-uniforme rechthoekige raster.

use crate::model::RasterInstelling;

/// Maten die minder dan dit verschillen, gelden als gelijk [mm].
pub const MAAT_TOLERANTIE: f64 = 1e-6;

/// Gesorteerde unieke grenslijnen.
pub fn grenzen(mut waarden: Vec<f64>) -> Vec<f64> {
    waarden.sort_by(f64::total_cmp);
    waarden.dedup_by(|b, a| (*b - *a).abs() <= MAAT_TOLERANTIE);
    waarden
}

/// Celmaten (relatief) voor een interval: symmetrisch, klein aan beide einden.
fn verdeling(lengte: f64, r: &RasterInstelling) -> Vec<f64> {
    let min_aantal = r.min_aantal.max(1) as usize;
    let h0 = r.min_cel.min(r.max_cel).min(lengte / min_aantal as f64);
    let mut helft = Vec::new();
    let (mut h, mut som) = (h0, 0.0);
    while som + h < lengte / 2.0 - MAAT_TOLERANTIE {
        helft.push(h);
        som += h;
        h = (h * r.groei).min(r.max_cel);
    }
    // Rest in het midden: verdelen in cellen niet groter dan de volgende maat.
    let rest = lengte - 2.0 * som;
    let n = (rest / h - MAAT_TOLERANTIE).ceil().max(1.0) as usize;
    let mut maten = helft.clone();
    maten.extend(std::iter::repeat_n(rest / n as f64, n));
    maten.extend(helft.iter().rev());
    maten
}

/// Rasterlijnen langs een as; elke grens is een rasterlijn.
pub fn lijnen(grenzen: &[f64], r: &RasterInstelling) -> Vec<f64> {
    let delen = r.verfijning.max(1);
    let mut uit = vec![grenzen[0]];
    for w in grenzen.windows(2) {
        let mut pos = w[0];
        for maat in verdeling(w[1] - w[0], r) {
            for k in 1..=delen {
                uit.push(pos + maat * f64::from(k) / f64::from(delen));
            }
            pos += maat;
        }
        // Afronding wegnemen: de grens zelf exact.
        *uit.last_mut().expect("minstens een lijn") = w[1];
    }
    uit
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lijnen_bevatten_grenzen_en_stijgen() {
        let g = grenzen(vec![0.0, 1.5, 500.0, 15.0, 1.5 + 1e-9]);
        assert_eq!(g.len(), 4);
        let r = RasterInstelling::default();
        let l = lijnen(&g, &r);
        assert!(l.windows(2).all(|w| w[1] > w[0]));
        for x in &g {
            assert!(l.contains(x), "grens {x} ontbreekt");
        }
        assert!(l.windows(2).all(|w| w[1] - w[0] <= r.max_cel + 1e-9));
    }

    #[test]
    fn verfijning_splitst_elke_cel() {
        let g = [0.0, 100.0, 130.0];
        let grof = lijnen(&g, &RasterInstelling::default());
        let fijn = lijnen(
            &g,
            &RasterInstelling {
                verfijning: 2,
                ..Default::default()
            },
        );
        assert_eq!(fijn.len() - 1, 2 * (grof.len() - 1));
    }
}
