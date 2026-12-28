//! Roosterlijnen langs een as (overgenomen van `thermal2d-core/src/raster.rs`,
//! zodat 2D en 3D dezelfde verdeling geven; die crate houdt de functies prive).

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
    let rest = lengte - 2.0 * som;
    let n = (rest / h - MAAT_TOLERANTIE).ceil().max(1.0) as usize;
    let mut maten = helft.clone();
    maten.extend(std::iter::repeat_n(rest / n as f64, n));
    maten.extend(helft.iter().rev());
    maten
}

/// Roosterlijnen langs een as; elke grens is een roosterlijn.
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
        *uit.last_mut().expect("minstens een lijn") = w[1];
    }
    uit
}

/// Index van het interval [lijnen[i], lijnen[i+1]) waarin `v` ligt.
pub fn interval(lijnen: &[f64], v: f64) -> Option<usize> {
    if lijnen.len() < 2
        || v < lijnen[0] - MAAT_TOLERANTIE
        || v > lijnen[lijnen.len() - 1] + MAAT_TOLERANTIE
    {
        return None;
    }
    let i = lijnen.partition_point(|l| *l <= v);
    Some(i.saturating_sub(1).min(lijnen.len() - 2))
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
    fn interval_vindt_de_cel() {
        let l = [0.0, 10.0, 25.0, 100.0];
        assert_eq!(interval(&l, 0.0), Some(0));
        assert_eq!(interval(&l, 9.999), Some(0));
        assert_eq!(interval(&l, 10.0), Some(1));
        assert_eq!(interval(&l, 99.0), Some(2));
        assert_eq!(interval(&l, 100.0), Some(2));
        assert_eq!(interval(&l, 101.0), None);
        assert_eq!(interval(&l, -1.0), None);
    }
}
