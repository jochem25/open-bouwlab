//! PCG met MIC(0)-voorconditionering voor de symmetrische 5-puntsmatrix.

use crate::Fout;

/// Relatief residu waarbij de oplossing als geconvergeerd geldt.
pub const TOLERANTIE: f64 = 1e-11;
/// Bovengrens op het achteraf herberekende residu (afronding meegerekend).
const TOLERANTIE_CONTROLE: f64 = 1e-8;
const MAX_ITERATIES: usize = 20_000;
/// Aandeel van de weggelaten invulling dat op de diagonaal wordt gecompenseerd.
const MIC_TAU: f64 = 0.97;
/// Vangnet tegen een spil rond 0. Klein houden: op uitgerekte cellen zijn kleine
/// spillen normaal, en een te hoge grens schakelt de voorconditionering daar uit.
const MIC_SIGMA: f64 = 0.001;

/// Matrix met koppelingen naar oost en noord (geleidingen, positief). Cellen
/// zonder materiaal hebben diagonaal 1 en geen koppelingen.
pub struct Stelsel {
    pub nx: usize,
    pub diagonaal: Vec<f64>,
    pub oost: Vec<f64>,
    pub noord: Vec<f64>,
    pub rechterlid: Vec<f64>,
}

pub struct Oplossing {
    pub t: Vec<f64>,
    pub iteraties: usize,
    pub residu: f64,
}

fn inproduct(a: &[f64], b: &[f64]) -> f64 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}

impl Stelsel {
    fn vermenigvuldig(&self, v: &[f64], uit: &mut [f64]) {
        let (n, nx) = (v.len(), self.nx);
        for i in 0..n {
            let mut s = self.diagonaal[i] * v[i];
            // oost[i] is 0 in de laatste kolom, dus i + 1 springt niet over een rij.
            if i + 1 < n {
                s -= self.oost[i] * v[i + 1];
            }
            if i >= 1 {
                s -= self.oost[i - 1] * v[i - 1];
            }
            if i + nx < n {
                s -= self.noord[i] * v[i + nx];
            }
            if i >= nx {
                s -= self.noord[i - nx] * v[i - nx];
            }
            uit[i] = s;
        }
    }

    /// Inverse wortel van de spillen van de MIC(0)-factorisatie.
    fn mic0(&self) -> Vec<f64> {
        let (n, nx) = (self.diagonaal.len(), self.nx);
        let mut p = vec![0.0; n];
        for i in 0..n {
            let d = self.diagonaal[i];
            let mut e = d;
            if i >= 1 {
                let (a, q) = (self.oost[i - 1], p[i - 1]);
                e -= (a * q).powi(2) + MIC_TAU * a * self.noord[i - 1] * q * q;
            }
            if i >= nx {
                let (a, q) = (self.noord[i - nx], p[i - nx]);
                e -= (a * q).powi(2) + MIC_TAU * a * self.oost[i - nx] * q * q;
            }
            if e < MIC_SIGMA * d {
                e = d;
            }
            p[i] = 1.0 / e.sqrt();
        }
        p
    }

    fn voorconditioneer(&self, p: &[f64], r: &[f64], z: &mut [f64]) {
        let (n, nx) = (r.len(), self.nx);
        for i in 0..n {
            let mut s = r[i];
            if i >= 1 {
                s += self.oost[i - 1] * p[i - 1] * z[i - 1];
            }
            if i >= nx {
                s += self.noord[i - nx] * p[i - nx] * z[i - nx];
            }
            z[i] = s * p[i];
        }
        for i in (0..n).rev() {
            let mut s = z[i];
            if i + 1 < n {
                s += self.oost[i] * p[i] * z[i + 1];
            }
            if i + nx < n {
                s += self.noord[i] * p[i] * z[i + nx];
            }
            z[i] = s * p[i];
        }
    }

    pub fn los_op(&self, start: f64) -> Result<Oplossing, Fout> {
        let n = self.diagonaal.len();
        let mut t = vec![start; n];
        let mut q = vec![0.0; n];
        self.vermenigvuldig(&t, &mut q);
        let mut r: Vec<f64> = self.rechterlid.iter().zip(&q).map(|(b, a)| b - a).collect();
        // Referentie los van het temperatuurnulpunt: het grootste van b en het
        // startresidu (b is 0 als alle randen 0 graden zijn).
        let schaal = inproduct(&self.rechterlid, &self.rechterlid)
            .max(inproduct(&r, &r))
            .sqrt();
        if schaal == 0.0 {
            return Ok(Oplossing {
                t,
                iteraties: 0,
                residu: 0.0,
            });
        }

        let p = self.mic0();
        let mut z = vec![0.0; n];
        self.voorconditioneer(&p, &r, &mut z);
        let mut s = z.clone();
        let mut rz = inproduct(&r, &z);
        let mut iteraties = 0;
        while inproduct(&r, &r).sqrt() > TOLERANTIE * schaal {
            if iteraties == MAX_ITERATIES {
                return Err(Fout::Convergentie(format!(
                    "relatief residu {:.1e} na {MAX_ITERATIES} iteraties",
                    inproduct(&r, &r).sqrt() / schaal
                )));
            }
            iteraties += 1;
            self.vermenigvuldig(&s, &mut q);
            let alfa = rz / inproduct(&s, &q);
            for i in 0..n {
                t[i] += alfa * s[i];
                r[i] -= alfa * q[i];
            }
            self.voorconditioneer(&p, &r, &mut z);
            let rz_nieuw = inproduct(&r, &z);
            let beta = rz_nieuw / rz;
            rz = rz_nieuw;
            for i in 0..n {
                s[i] = z[i] + beta * s[i];
            }
        }

        // Het residu uit de recursie kan afdrijven: opnieuw uit T berekenen.
        self.vermenigvuldig(&t, &mut q);
        let residu = self
            .rechterlid
            .iter()
            .zip(&q)
            .map(|(b, a)| (b - a).powi(2))
            .sum::<f64>()
            .sqrt()
            / schaal;
        if residu.is_nan() || residu > TOLERANTIE_CONTROLE {
            return Err(Fout::Convergentie(format!(
                "herberekend residu {residu:.1e}"
            )));
        }
        Ok(Oplossing {
            t,
            iteraties,
            residu,
        })
    }
}
