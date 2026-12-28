//! Het gevulde rooster: lijnen langs drie assen en een lambda per cel. Los van
//! de blokinvoer, zodat een ander onderdeel (IFC) het ook rechtstreeks kan
//! aanleveren.

use crate::model::{Blok, Rand, RasterInstelling};
use crate::raster::{grenzen, interval, lijnen, MAAT_TOLERANTIE};
use crate::Fout;

/// Harde grens aan het aantal roostercellen (inclusief lege), zodat het
/// geheugen van de browser niet volloopt. De schermgrens ligt lager.
pub const MAX_CELLEN: usize = 4_000_000;

/// Rooster met een lambda per cel; 0 = geen materiaal.
/// Cel (i, j, k) staat op index (k * ny + j) * nx + i.
#[derive(Debug, Clone, PartialEq)]
pub struct Rooster {
    /// Roosterlijnen [mm], oplopend; nx = x.len() - 1.
    pub x: Vec<f64>,
    pub y: Vec<f64>,
    pub z: Vec<f64>,
    pub lambda: Vec<f64>,
}

fn fout(tekst: impl Into<String>) -> Fout {
    Fout::Invoer(tekst.into())
}

impl Rooster {
    pub fn nx(&self) -> usize {
        self.x.len() - 1
    }
    pub fn ny(&self) -> usize {
        self.y.len() - 1
    }
    pub fn nz(&self) -> usize {
        self.z.len() - 1
    }
    /// Aantal cellen; verzadigt bij overloop (wasm32) zodat de grens blijft werken.
    pub fn cellen(&self) -> usize {
        self.nx()
            .checked_mul(self.ny())
            .and_then(|n| n.checked_mul(self.nz()))
            .unwrap_or(usize::MAX)
    }

    /// Controle van een aangeleverd rooster.
    pub fn controleer(&self) -> Result<(), Fout> {
        for (naam, l) in [("x", &self.x), ("y", &self.y), ("z", &self.z)] {
            if l.len() < 2 || !l.iter().all(|v| v.is_finite()) {
                return Err(fout(format!("rooster: minstens twee lijnen langs {naam}")));
            }
            if l.windows(2).any(|w| w[1] - w[0] <= MAAT_TOLERANTIE) {
                return Err(fout(format!("rooster: lijnen langs {naam} moeten stijgen")));
            }
        }
        if self.cellen() > MAX_CELLEN {
            return Err(fout(format!(
                "rooster te groot ({} cellen, maximum {MAX_CELLEN}); neem een grotere celmaat",
                self.cellen()
            )));
        }
        if self.lambda.len() != self.cellen() {
            return Err(fout(format!(
                "rooster: {} lambda-waarden voor {} cellen",
                self.lambda.len(),
                self.cellen()
            )));
        }
        if self.lambda.iter().any(|l| !l.is_finite() || *l < 0.0) {
            return Err(fout("rooster: lambda moet 0 (leeg) of groter zijn"));
        }
        if !self.lambda.iter().any(|l| *l > 0.0) {
            return Err(fout("rooster: geen cel met materiaal"));
        }
        Ok(())
    }

    /// Rooster uit blokken: elke blokgrens en elk randvlak (binnen het detail)
    /// is een roosterlijn; latere blokken liggen bovenop.
    pub fn uit_blokken(
        blokken: &[Blok],
        randen: &[Rand],
        raster: &RasterInstelling,
    ) -> Result<Self, Fout> {
        if blokken.is_empty() {
            return Err(fout("geen blokken"));
        }
        let (mut gx, mut gy, mut gz) = (Vec::new(), Vec::new(), Vec::new());
        for b in blokken {
            gx.extend([b.x, b.x + b.dx]);
            gy.extend([b.y, b.y + b.dy]);
            gz.extend([b.z, b.z + b.dz]);
        }
        let (gx0, gy0, gz0) = (
            grenzen(gx.clone()),
            grenzen(gy.clone()),
            grenzen(gz.clone()),
        );
        let binnen = |g: &[f64], v: f64| v > g[0] && v < g[g.len() - 1];
        for r in randen {
            gx.extend([r.x1, r.x2].into_iter().filter(|v| binnen(&gx0, *v)));
            gy.extend([r.y1, r.y2].into_iter().filter(|v| binnen(&gy0, *v)));
            gz.extend([r.z1, r.z2].into_iter().filter(|v| binnen(&gz0, *v)));
        }
        let (gx, gy, gz) = (grenzen(gx), grenzen(gy), grenzen(gz));

        // Schatting vooraf: voorkomt dat een grote maat het geheugen vult. Bij
        // groei 1 blijft elke cel min_cel groot, dus telt die maat (review 27-12).
        let schatting = |g: &[f64]| {
            let lengte = g[g.len() - 1] - g[0];
            let grof = lengte / raster.max_cel;
            let fijn = if raster.groei <= 1.0 {
                lengte / raster.min_cel
            } else {
                0.0
            };
            (grof.max(fijn) * f64::from(raster.verfijning)).max(1.0)
        };
        let te_groot = |n: f64| {
            fout(format!(
                "rooster te groot ({n:.0} cellen, maximum {MAX_CELLEN}); neem een grotere celmaat"
            ))
        };
        let s = schatting(&gx) * schatting(&gy) * schatting(&gz);
        if s > MAX_CELLEN as f64 {
            return Err(te_groot(s));
        }
        let (x, y, z) = (
            lijnen(&gx, raster),
            lijnen(&gy, raster),
            lijnen(&gz, raster),
        );
        let (nx, ny, nz) = (x.len() - 1, y.len() - 1, z.len() - 1);
        // Gecontroleerd product: op wasm32 (32 bits) kan nx*ny*nz anders omklappen.
        let aantal = nx
            .checked_mul(ny)
            .and_then(|n| n.checked_mul(nz))
            .unwrap_or(usize::MAX);
        if aantal > MAX_CELLEN {
            return Err(te_groot(nx as f64 * ny as f64 * nz as f64));
        }

        let mut lambda = vec![0.0; aantal];
        // Per blok het indexbereik: de blokgrenzen zijn roosterlijnen, dus de
        // cel met zijn midden in het blok ligt er helemaal in.
        let bereik = |l: &[f64], van: f64, tot: f64| -> std::ops::Range<usize> {
            let a = interval(l, van + MAAT_TOLERANTIE).unwrap_or(0);
            let b = interval(l, tot - MAAT_TOLERANTIE).map_or(0, |i| i + 1);
            a..b.max(a)
        };
        for b in blokken {
            let (rx, ry, rz) = (
                bereik(&x, b.x, b.x + b.dx),
                bereik(&y, b.y, b.y + b.dy),
                bereik(&z, b.z, b.z + b.dz),
            );
            for k in rz {
                for j in ry.clone() {
                    let rij = (k * ny + j) * nx;
                    lambda[rij + rx.start..rij + rx.end].fill(b.lambda);
                }
            }
        }
        Ok(Self { x, y, z, lambda })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn blok(p: [f64; 6], lambda: f64) -> Blok {
        Blok {
            naam: String::new(),
            x: p[0],
            y: p[1],
            z: p[2],
            dx: p[3],
            dy: p[4],
            dz: p[5],
            lambda,
        }
    }

    #[test]
    fn later_blok_ligt_bovenop_en_lege_ruimte_is_nul() {
        let r = Rooster::uit_blokken(
            &[
                blok([0.0, 0.0, 0.0, 100.0, 100.0, 100.0], 1.0),
                blok([50.0, 0.0, 0.0, 50.0, 50.0, 100.0], 2.0),
                blok([200.0, 0.0, 0.0, 10.0, 10.0, 10.0], 3.0),
            ],
            &[],
            &RasterInstelling {
                min_cel: 10.0,
                max_cel: 10.0,
                groei: 1.0,
                min_aantal: 1,
                verfijning: 1,
            },
        )
        .unwrap();
        r.controleer().unwrap();
        assert_eq!((r.nx(), r.ny(), r.nz()), (21, 10, 10));
        let cel = |i: usize, j: usize, k: usize| r.lambda[(k * r.ny() + j) * r.nx() + i];
        assert_eq!(cel(0, 0, 0), 1.0);
        assert_eq!(cel(7, 2, 9), 2.0);
        assert_eq!(cel(7, 7, 9), 1.0);
        assert_eq!(cel(15, 0, 0), 0.0);
        assert_eq!(cel(20, 0, 0), 3.0);
        assert_eq!(cel(20, 1, 0), 0.0);
    }
}
