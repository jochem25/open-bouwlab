//! Van invoer naar temperatuurveld, warmtestromen per omgeving, L3D, chi en fRsi.

use crate::model::{
    Invoer, Meetpunt, OmgevingResultaat, Oplosserinfo, Punt, Rand, RandResultaat, RasterInstelling,
    RoosterInfo, Uitvoer, Veld, Verfijning, Vlak,
};
use crate::oplosser::Stelsel;
use crate::raster::MAAT_TOLERANTIE;
use crate::ifc::Randvlak;
use crate::rooster::Rooster;
use crate::{Fout, DISCLAIMER};

/// Grootste toegestane fout in de warmtebalans (fractie van de grootste instroom).
const MAX_BALANSFOUT: f64 = 1e-4;
/// mm naar m.
const MM: f64 = 1e-3;
/// mm² naar m².
const MM2: f64 = 1e-6;

/// Zijden van een cel: as = zijde / 2 (0 = x, 1 = y, 2 = z), zijde % 2 = 0 is
/// de lage kant (west, zuid, onder), 1 de hoge kant (oost, noord, boven).
const ZIJDEN: [u8; 6] = [0, 1, 2, 3, 4, 5];

/// Uitkomst van een berekening: de JSON-uitvoer en het temperatuurveld.
#[derive(Debug, Clone, PartialEq)]
pub struct Resultaat {
    pub uitvoer: Uitvoer,
    pub veld: Veld,
}

/// Celzijde op de omtrek, met de opgegeven rand (`None` = adiabatisch).
/// Gesorteerd op (cel, zijde).
struct Omtrekzijde {
    cel: usize,
    zijde: u8,
    rand: Option<usize>,
}

/// Temperatuur en Rs van een rand met omgeving.
#[derive(Clone, Copy)]
struct Randvoorwaarde {
    t: f64,
    rs: f64,
}

struct Veld3<'a> {
    invoer: &'a Invoer,
    rooster: Rooster,
    nx: usize,
    ny: usize,
    nxy: usize,
    /// Per rand: temperatuur en Rs, of `None` bij adiabatisch.
    voorwaarden: Vec<Option<Randvoorwaarde>>,
    omtrek: Vec<Omtrekzijde>,
    t: Vec<f64>,
}

fn fout(tekst: impl Into<String>) -> Fout {
    Fout::Invoer(tekst.into())
}

fn label(naam: &str, soort: &str, nr: usize) -> String {
    if naam.is_empty() {
        format!("{soort} {}", nr + 1)
    } else {
        format!("{soort} '{naam}'")
    }
}

/// Namen van de binnen- en buitenomgeving (indices in `omgevingen`).
fn binnen_buiten(inv: &Invoer) -> Result<(usize, usize), Fout> {
    let zoek = |naam: &Option<String>, standaard: usize, rol: &str| -> Result<usize, Fout> {
        match naam {
            None => Ok(standaard),
            Some(n) => inv
                .omgevingen
                .iter()
                .position(|o| &o.naam == n)
                .ok_or_else(|| fout(format!("omgeving '{n}' ({rol}) bestaat niet"))),
        }
    };
    let warmste = (0..inv.omgevingen.len())
        .max_by(|a, b| inv.omgevingen[*a].t.total_cmp(&inv.omgevingen[*b].t))
        .unwrap_or(0);
    let koudste = (0..inv.omgevingen.len())
        .min_by(|a, b| inv.omgevingen[*a].t.total_cmp(&inv.omgevingen[*b].t))
        .unwrap_or(0);
    let binnen = zoek(&inv.binnen, warmste, "binnen")?;
    let buiten = zoek(&inv.buiten, koudste, "buiten")?;
    if binnen == buiten {
        return Err(fout(
            "binnen en buiten moeten verschillende omgevingen zijn",
        ));
    }
    Ok((binnen, buiten))
}

/// `randgeometrie`: de randen zijn rechthoeken op assenvlakken (blokken- en
/// roosterpad); `false` bij expliciete randvlakken per celzijde (IFC-pad), dan
/// tellen alleen omgeving en Rs van elke rand.
fn controleer(inv: &Invoer, met_blokken: bool, randgeometrie: bool) -> Result<(), Fout> {
    let eindig = |v: &[f64]| v.iter().all(|x| x.is_finite());
    if inv.omgevingen.len() < 2 {
        return Err(fout("minstens twee omgevingen nodig"));
    }
    for (i, o) in inv.omgevingen.iter().enumerate() {
        if o.naam.trim().is_empty() {
            return Err(fout(format!("omgeving {}: naam ontbreekt", i + 1)));
        }
        if !o.t.is_finite() {
            return Err(fout(format!(
                "omgeving '{}': geen geldige temperatuur",
                o.naam
            )));
        }
        if inv.omgevingen[..i].iter().any(|p| p.naam == o.naam) {
            return Err(fout(format!("omgeving '{}' komt twee keer voor", o.naam)));
        }
    }
    let (b, e) = binnen_buiten(inv)?;
    if (inv.omgevingen[b].t - inv.omgevingen[e].t).abs() < 1e-9 {
        return Err(fout("binnen- en buitentemperatuur moeten verschillen"));
    }
    if met_blokken {
        if inv.blokken.is_empty() {
            return Err(fout("geen blokken"));
        }
        for (i, bl) in inv.blokken.iter().enumerate() {
            let wie = label(&bl.naam, "blok", i);
            if !eindig(&[bl.x, bl.y, bl.z, bl.dx, bl.dy, bl.dz, bl.lambda]) {
                return Err(fout(format!("{wie}: geen geldig getal")));
            }
            if bl.dx <= MAAT_TOLERANTIE || bl.dy <= MAAT_TOLERANTIE || bl.dz <= MAAT_TOLERANTIE {
                return Err(fout(format!(
                    "{wie}: dx, dy en dz moeten groter dan 0 zijn"
                )));
            }
            if bl.lambda < 0.0 {
                return Err(fout(format!(
                    "{wie}: lambda moet groter dan 0 zijn (0 = uitsparing zonder materiaal)"
                )));
            }
        }
    }
    if inv.randen.is_empty() {
        return Err(fout("geen randen"));
    }
    let mut omgevingen_met_rand = vec![false; inv.omgevingen.len()];
    for (i, r) in inv.randen.iter().enumerate() {
        let wie = label(&r.naam, "rand", i);
        if !eindig(&[r.x1, r.y1, r.z1, r.x2, r.y2, r.z2]) {
            return Err(fout(format!("{wie}: geen geldig getal")));
        }
        let nul = [
            (r.x2 - r.x1).abs(),
            (r.y2 - r.y1).abs(),
            (r.z2 - r.z1).abs(),
        ]
        .iter()
        .filter(|d| **d <= MAAT_TOLERANTIE)
        .count();
        if randgeometrie && nul != 1 {
            return Err(fout(format!(
                "{wie}: moet een vlak evenwijdig aan een assenvlak zijn (precies een maat 0)"
            )));
        }
        match (&r.omgeving, r.rs) {
            (Some(naam), rs) => {
                let Some(idx) = inv.omgevingen.iter().position(|o| &o.naam == naam) else {
                    return Err(fout(format!("{wie}: omgeving '{naam}' bestaat niet")));
                };
                omgevingen_met_rand[idx] = true;
                match rs {
                    Some(rs) if rs.is_finite() && rs >= 0.0 => {}
                    Some(_) => return Err(fout(format!("{wie}: Rs moet 0 of groter zijn"))),
                    None => return Err(fout(format!("{wie}: Rs ontbreekt"))),
                }
            }
            (None, Some(rs)) if !rs.is_finite() || rs < 0.0 => {
                return Err(fout(format!("{wie}: Rs moet 0 of groter zijn")));
            }
            _ => {}
        }
    }
    if omgevingen_met_rand.iter().filter(|b| **b).count() < 2 {
        return Err(fout("minstens twee omgevingen moeten een rand hebben"));
    }
    for (i, d) in inv.delen_vlak.iter().enumerate() {
        if !eindig(&[d.u, d.oppervlak]) || d.u < 0.0 || d.oppervlak < 0.0 {
            return Err(fout(format!(
                "{}: U en oppervlak moeten 0 of groter zijn",
                label(&d.naam, "vlak deel", i)
            )));
        }
    }
    for (i, d) in inv.delen_lijn.iter().enumerate() {
        if !eindig(&[d.psi, d.lengte]) || d.lengte < 0.0 {
            return Err(fout(format!(
                "{}: psi moet een getal zijn en lengte 0 of groter",
                label(&d.naam, "lijnvormig deel", i)
            )));
        }
    }
    let r = &inv.raster;
    if !eindig(&[r.min_cel, r.max_cel, r.groei])
        || r.min_cel < 0.001
        || r.max_cel < r.min_cel
        || !(1.0..=2.0).contains(&r.groei)
        || !(1..=100).contains(&r.min_aantal)
        || !(1..=16).contains(&r.verfijning)
    {
        return Err(fout(
            "raster: 0,001 mm <= min_cel <= max_cel, groei 1 t/m 2, min_aantal 1 t/m 100, verfijning 1 t/m 16",
        ));
    }
    Ok(())
}

/// Blokken op een eigen rooster.
pub fn bereken(invoer: &Invoer) -> Result<Resultaat, Fout> {
    controleer(invoer, true, true)?;
    let rooster = Rooster::uit_blokken(&invoer.blokken, &invoer.randen, &invoer.raster)?;
    let mut res = bereken_op(invoer, rooster, None)?;
    if invoer.controle_verfijning {
        let raster = RasterInstelling {
            verfijning: invoer.raster.verfijning * 2,
            ..invoer.raster.clone()
        };
        // De controle mag het resultaat zelf niet blokkeren.
        match Rooster::uit_blokken(&invoer.blokken, &invoer.randen, &raster)
            .and_then(|r| bereken_op(invoer, r, None))
        {
            Ok(fijn) => res.uitvoer.verfijning = Some(vergelijk(&res.uitvoer, &fijn.uitvoer)),
            Err(e) => res.uitvoer.waarschuwingen.push(format!(
                "controle met verfijnd rooster niet uitgevoerd: {e}"
            )),
        }
    }
    Ok(res)
}

/// Een al gevuld rooster (bijvoorbeeld uit een IFC-model); `invoer.blokken`
/// wordt niet gebruikt en de verfijningscontrole niet uitgevoerd.
pub fn bereken_rooster(invoer: &Invoer, rooster: Rooster) -> Result<Resultaat, Fout> {
    controleer(invoer, false, true)?;
    rooster.controleer()?;
    bereken_op(invoer, rooster, None)
}

/// Een gevuld rooster met expliciete randvlakken per celzijde (IFC-pad): elke
/// `Randvlak` wijst met `rand` naar een rand in `invoer.randen`, waarvan alleen
/// omgeving en Rs tellen (de rechthoek wordt niet gebruikt). Een celzijde op
/// de omtrek zonder randvlak is adiabatisch. `invoer.blokken` blijft leeg.
pub fn bereken_rooster_vlakken(
    invoer: &Invoer,
    rooster: Rooster,
    vlakken: &[Randvlak],
) -> Result<Resultaat, Fout> {
    controleer(invoer, false, false)?;
    rooster.controleer()?;
    for f in vlakken {
        if f.rand as usize >= invoer.randen.len() {
            return Err(fout(format!(
                "randvlak verwijst naar rand {} maar er zijn {} randen",
                f.rand,
                invoer.randen.len()
            )));
        }
        if f.cel as usize >= rooster.lambda.len() || f.zijde > 5 {
            return Err(fout("randvlak buiten het rooster"));
        }
    }
    bereken_op(invoer, rooster, Some(vlakken))
}

fn vergelijk(grof: &Uitvoer, fijn: &Uitvoer) -> Verfijning {
    let rel = |a: f64, b: f64| {
        if b != 0.0 {
            Some(((b - a) / b).abs())
        } else {
            None
        }
    };
    Verfijning {
        cellen: fijn.oplosser.cellen,
        l3d: fijn.l3d,
        verschil_l3d: match (grof.l3d, fijn.l3d) {
            (Some(a), Some(b)) => rel(a, b),
            _ => None,
        },
        chi: fijn.chi,
        verschil_chi: match (grof.chi, fijn.chi) {
            (Some(a), Some(b)) => Some((b - a).abs()),
            _ => None,
        },
        f_rsi: fijn.f_rsi,
        tsi_min: fijn.tsi_min.as_ref().map(|p| p.t),
    }
}

impl<'a> Veld3<'a> {
    fn nieuw(invoer: &'a Invoer, rooster: Rooster) -> Self {
        let voorwaarden = invoer
            .randen
            .iter()
            .map(|r| {
                let naam = r.omgeving.as_ref()?;
                let o = invoer.omgevingen.iter().find(|o| &o.naam == naam)?;
                Some(Randvoorwaarde {
                    t: o.t,
                    rs: r.rs.unwrap_or(0.0),
                })
            })
            .collect();
        let (nx, ny) = (rooster.nx(), rooster.ny());
        Self {
            invoer,
            rooster,
            nx,
            ny,
            nxy: nx * ny,
            voorwaarden,
            omtrek: Vec::new(),
            t: Vec::new(),
        }
    }

    #[inline]
    fn lambda(&self, cel: usize) -> f64 {
        self.rooster.lambda[cel]
    }

    #[inline]
    fn ijk(&self, cel: usize) -> (usize, usize, usize) {
        (cel % self.nx, (cel / self.nx) % self.ny, cel / self.nxy)
    }

    /// Maten van een cel [mm].
    #[inline]
    fn maten(&self, cel: usize) -> [f64; 3] {
        let (i, j, k) = self.ijk(cel);
        let r = &self.rooster;
        [
            r.x[i + 1] - r.x[i],
            r.y[j + 1] - r.y[j],
            r.z[k + 1] - r.z[k],
        ]
    }

    /// Laagste hoek en hoogste hoek van een cel [mm].
    #[inline]
    fn hoeken(&self, cel: usize) -> ([f64; 3], [f64; 3]) {
        let (i, j, k) = self.ijk(cel);
        let r = &self.rooster;
        (
            [r.x[i], r.y[j], r.z[k]],
            [r.x[i + 1], r.y[j + 1], r.z[k + 1]],
        )
    }

    fn midden(&self, cel: usize) -> [f64; 3] {
        let (a, b) = self.hoeken(cel);
        [
            (a[0] + b[0]) / 2.0,
            (a[1] + b[1]) / 2.0,
            (a[2] + b[2]) / 2.0,
        ]
    }

    /// Buurcel met materiaal aan deze zijde.
    #[inline]
    fn buur(&self, cel: usize, zijde: u8) -> Option<usize> {
        let (i, j, k) = self.ijk(cel);
        let nz = self.rooster.nz();
        let b = match zijde {
            0 if i > 0 => cel - 1,
            1 if i + 1 < self.nx => cel + 1,
            2 if j > 0 => cel - self.nx,
            3 if j + 1 < self.ny => cel + self.nx,
            4 if k > 0 => cel - self.nxy,
            5 if k + 1 < nz => cel + self.nxy,
            _ => return None,
        };
        (self.lambda(b) > 0.0).then_some(b)
    }

    /// Oppervlakte van een celzijde [mm²].
    #[inline]
    fn oppervlak(&self, cel: usize, zijde: u8) -> f64 {
        let m = self.maten(cel);
        match zijde / 2 {
            0 => m[1] * m[2],
            1 => m[0] * m[2],
            _ => m[0] * m[1],
        }
    }

    /// Weerstand van celmidden tot zijde [K/W].
    #[inline]
    fn halve_weerstand(&self, cel: usize, zijde: u8) -> f64 {
        let m = self.maten(cel);
        let langs = m[(zijde / 2) as usize];
        (langs / 2.0 * MM) / (self.lambda(cel) * self.oppervlak(cel, zijde) * MM2)
    }

    /// Weerstand van celmidden tot omgeving [K/W].
    #[inline]
    fn weerstand_tot_omgeving(&self, cel: usize, zijde: u8, rs: f64) -> f64 {
        self.halve_weerstand(cel, zijde) + rs / (self.oppervlak(cel, zijde) * MM2)
    }

    /// Ligt de zijde van deze cel op het randvlak?
    fn ligt_op(&self, rand: &Rand, cel: usize, zijde: u8) -> bool {
        let as_ = (zijde / 2) as usize;
        let (lo, hi) = self.hoeken(cel);
        let r1 = [rand.x1, rand.y1, rand.z1];
        let r2 = [rand.x2, rand.y2, rand.z2];
        if (r1[as_] - r2[as_]).abs() > MAAT_TOLERANTIE {
            return false;
        }
        let vlak = if zijde.is_multiple_of(2) {
            lo[as_]
        } else {
            hi[as_]
        };
        if (vlak - r1[as_]).abs() > 2.0 * MAAT_TOLERANTIE {
            return false;
        }
        (0..3).filter(|a| *a != as_).all(|a| {
            let m = (lo[a] + hi[a]) / 2.0;
            m > r1[a].min(r2[a]) && m < r1[a].max(r2[a])
        })
    }

    /// Omtrek bepalen: met `vlakken` krijgt elke omtrekzijde de rand uit die
    /// lijst (anders adiabatisch); zonder wordt per rand-rechthoek gezocht.
    fn bepaal_omtrek(&mut self, vlakken: Option<&[Randvlak]>) -> Result<(), Fout> {
        let mut omtrek = Vec::new();
        let randen = &self.invoer.randen;
        let expliciet: Option<std::collections::HashMap<(usize, u8), usize>> = vlakken.map(|v| {
            v.iter()
                .map(|f| ((f.cel as usize, f.zijde), f.rand as usize))
                .collect()
        });
        for cel in (0..self.rooster.lambda.len()).filter(|c| self.lambda(*c) > 0.0) {
            for zijde in ZIJDEN {
                if self.buur(cel, zijde).is_some() {
                    continue;
                }
                let rand = match &expliciet {
                    Some(kaart) => kaart.get(&(cel, zijde)).copied(),
                    None => {
                        let mut treffers =
                            (0..randen.len()).filter(|r| self.ligt_op(&randen[*r], cel, zijde));
                        let rand = treffers.next();
                        if let (Some(a), Some(b)) = (rand, treffers.next()) {
                            let naam = |r: usize| label(&randen[r].naam, "rand", r);
                            return Err(fout(format!("{} en {} overlappen", naam(a), naam(b))));
                        }
                        rand
                    }
                };
                omtrek.push(Omtrekzijde { cel, zijde, rand });
            }
        }
        self.omtrek = omtrek;
        Ok(())
    }

    fn voorwaarde(&self, rand: Option<usize>) -> Option<Randvoorwaarde> {
        self.voorwaarden[rand?]
    }

    /// Omtrekzijde van (cel, zijde), via binair zoeken in de gesorteerde lijst.
    fn omtrekzijde(&self, cel: usize, zijde: u8) -> Option<&Omtrekzijde> {
        self.omtrek
            .binary_search_by(|o| (o.cel, o.zijde).cmp(&(cel, zijde)))
            .ok()
            .map(|i| &self.omtrek[i])
    }

    /// Elk los stuk materiaal moet aan een rand met omgeving liggen; anders is
    /// zijn temperatuur onbepaald.
    fn controleer_samenhang(&self) -> Result<(), Fout> {
        let n = self.rooster.lambda.len();
        let mut gezien = vec![false; n];
        let mut stapel: Vec<usize> = self
            .omtrek
            .iter()
            .filter(|o| self.voorwaarde(o.rand).is_some())
            .map(|o| o.cel)
            .collect();
        while let Some(cel) = stapel.pop() {
            if std::mem::replace(&mut gezien[cel], true) {
                continue;
            }
            stapel.extend(
                ZIJDEN
                    .iter()
                    .filter_map(|z| self.buur(cel, *z))
                    .filter(|b| !gezien[*b]),
            );
        }
        match (0..n).find(|c| self.lambda(*c) > 0.0 && !gezien[*c]) {
            Some(cel) => {
                let m = self.midden(cel);
                Err(fout(format!(
                    "materiaal rond x = {:.1}, y = {:.1}, z = {:.1} mm ligt los en heeft geen rand met omgeving",
                    m[0], m[1], m[2]
                )))
            }
            None => Ok(()),
        }
    }

    fn los_op(&mut self, t_referentie: f64) -> Result<(usize, f64), Fout> {
        let n = self.rooster.lambda.len();
        let mut s = Stelsel {
            nx: self.nx,
            nxy: self.nxy,
            diagonaal: vec![0.0; n],
            oost: vec![0.0; n],
            noord: vec![0.0; n],
            boven: vec![0.0; n],
            rechterlid: vec![0.0; n],
        };
        for cel in 0..n {
            if self.lambda(cel) <= 0.0 {
                s.diagonaal[cel] = 1.0;
                continue;
            }
            for (zijde, tegen) in [(1u8, 0u8), (3, 2), (5, 4)] {
                if let Some(b) = self.buur(cel, zijde) {
                    let g =
                        1.0 / (self.halve_weerstand(cel, zijde) + self.halve_weerstand(b, tegen));
                    s.diagonaal[cel] += g;
                    s.diagonaal[b] += g;
                    match zijde {
                        1 => s.oost[cel] = g,
                        3 => s.noord[cel] = g,
                        _ => s.boven[cel] = g,
                    }
                }
            }
        }
        // Rekenen ten opzichte van de buitentemperatuur: het
        // convergentiecriterium hangt dan niet af van het temperatuurnulpunt.
        for o in &self.omtrek {
            if let Some(v) = self.voorwaarde(o.rand) {
                let g = 1.0 / self.weerstand_tot_omgeving(o.cel, o.zijde, v.rs);
                s.diagonaal[o.cel] += g;
                s.rechterlid[o.cel] += g * (v.t - t_referentie);
            }
        }
        let opl = s.los_op(0.0)?;
        drop(s);
        self.t = opl.t.iter().map(|t| t + t_referentie).collect();
        Ok((opl.iteraties, opl.residu))
    }

    /// Warmtestroom door een omtrekzijde naar de omgeving [W].
    fn stroom_uit(&self, o: &Omtrekzijde) -> f64 {
        self.voorwaarde(o.rand).map_or(0.0, |v| {
            (self.t[o.cel] - v.t) / self.weerstand_tot_omgeving(o.cel, o.zijde, v.rs)
        })
    }

    /// Temperatuur op een zijde van een cel met materiaal.
    fn t_zijde(&self, cel: usize, zijde: u8) -> f64 {
        if let Some(b) = self.buur(cel, zijde) {
            let (ra, rb) = (
                self.halve_weerstand(cel, zijde),
                self.halve_weerstand(b, zijde ^ 1),
            );
            return (self.t[cel] * rb + self.t[b] * ra) / (ra + rb);
        }
        match self.omtrekzijde(cel, zijde) {
            Some(o) => self.t[cel] - self.stroom_uit(o) * self.halve_weerstand(cel, zijde),
            None => self.t[cel],
        }
    }

    /// Temperatuur in een punt van een cel, lineair uit celmidden en zijden.
    fn t_in_cel(&self, cel: usize, p: [f64; 3]) -> f64 {
        let c = self.midden(cel);
        let m = self.maten(cel);
        let tc = self.t[cel];
        let mut t = tc;
        for a in 0..3 {
            let d = p[a] - c[a];
            if d == 0.0 {
                continue;
            }
            let zijde = (2 * a + usize::from(d > 0.0)) as u8;
            t += (self.t_zijde(cel, zijde) - tc) * d.abs() / (m[a] / 2.0);
        }
        t
    }

    /// Cellen die een punt raken (hoogstens 8) langs een as.
    fn raakt(lijnen: &[f64], v: f64) -> Vec<usize> {
        let rond = lijnen.partition_point(|l| *l < v - MAAT_TOLERANTIE);
        (rond.saturating_sub(1)..=rond)
            .filter(|i| {
                i + 1 < lijnen.len()
                    && v >= lijnen[*i] - MAAT_TOLERANTIE
                    && v <= lijnen[i + 1] + MAAT_TOLERANTIE
            })
            .collect()
    }

    /// Temperatuur in een punt: gemiddelde over de aanliggende cellen met
    /// materiaal, gewogen naar lambda.
    fn t_in_punt(&self, p: [f64; 3]) -> Option<f64> {
        let (mut som, mut gewicht) = (0.0, 0.0);
        for k in Self::raakt(&self.rooster.z, p[2]) {
            for j in Self::raakt(&self.rooster.y, p[1]) {
                for i in Self::raakt(&self.rooster.x, p[0]) {
                    let cel = (k * self.ny + j) * self.nx + i;
                    let lambda = self.lambda(cel);
                    if lambda > 0.0 {
                        som += lambda * self.t_in_cel(cel, p);
                        gewicht += lambda;
                    }
                }
            }
        }
        (gewicht > 0.0).then(|| som / gewicht)
    }

    /// Hoeken en midden van een celzijde [mm].
    fn zijdepunten(&self, cel: usize, zijde: u8) -> [[f64; 3]; 5] {
        let (lo, hi) = self.hoeken(cel);
        let as_ = (zijde / 2) as usize;
        let vlak = if zijde.is_multiple_of(2) {
            lo[as_]
        } else {
            hi[as_]
        };
        let (a, b) = ((as_ + 1) % 3, (as_ + 2) % 3);
        let mut uit = [[0.0; 3]; 5];
        for (n, (pa, pb)) in [
            (lo[a], lo[b]),
            (hi[a], lo[b]),
            (lo[a], hi[b]),
            (hi[a], hi[b]),
            ((lo[a] + hi[a]) / 2.0, (lo[b] + hi[b]) / 2.0),
        ]
        .into_iter()
        .enumerate()
        {
            uit[n][as_] = vlak;
            uit[n][a] = pa;
            uit[n][b] = pb;
        }
        uit
    }

    fn veld(&self) -> Veld {
        let vlakken = self
            .omtrek
            .iter()
            .map(|o| {
                let (lo, hi) = self.hoeken(o.cel);
                let as_ = (o.zijde / 2) as usize;
                let mut a = lo;
                let mut b = hi;
                let vlak = if o.zijde % 2 == 0 { lo[as_] } else { hi[as_] };
                a[as_] = vlak;
                b[as_] = vlak;
                Vlak {
                    rand: o.rand.map(|r| r as u32),
                    x0: a[0] as f32,
                    y0: a[1] as f32,
                    z0: a[2] as f32,
                    x1: b[0] as f32,
                    y1: b[1] as f32,
                    z1: b[2] as f32,
                    t: self.t_zijde(o.cel, o.zijde) as f32,
                }
            })
            .collect();
        Veld {
            x: self.rooster.x.clone(),
            y: self.rooster.y.clone(),
            z: self.rooster.z.clone(),
            t_cel: (0..self.t.len())
                .map(|c| {
                    if self.lambda(c) > 0.0 {
                        self.t[c] as f32
                    } else {
                        f32::NAN
                    }
                })
                .collect(),
            lambda: self.rooster.lambda.iter().map(|l| *l as f32).collect(),
            vlakken,
        }
    }
}

fn bereken_op(invoer: &Invoer, rooster: Rooster, vlakken: Option<&[Randvlak]>) -> Result<Resultaat, Fout> {
    let randgeometrie = vlakken.is_none();
    let (i_binnen, i_buiten) = binnen_buiten(invoer)?;
    let (t_binnen, t_buiten) = (invoer.omgevingen[i_binnen].t, invoer.omgevingen[i_buiten].t);
    let t_laagste = invoer
        .omgevingen
        .iter()
        .map(|o| o.t)
        .fold(f64::INFINITY, f64::min);
    let t_hoogste = invoer
        .omgevingen
        .iter()
        .map(|o| o.t)
        .fold(f64::NEG_INFINITY, f64::max);
    let naam_binnen = invoer.omgevingen[i_binnen].naam.clone();
    let naam_buiten = invoer.omgevingen[i_buiten].naam.clone();

    let mut veld = Veld3::nieuw(invoer, rooster);
    veld.bepaal_omtrek(vlakken)?;
    veld.controleer_samenhang()?;
    let (iteraties, residu) = veld.los_op(t_buiten)?;

    let mut waarschuwingen = Vec::new();
    let mut randen: Vec<RandResultaat> = invoer
        .randen
        .iter()
        .enumerate()
        .map(|(i, r)| RandResultaat {
            naam: if r.naam.is_empty() {
                format!("rand {}", i + 1)
            } else {
                r.naam.clone()
            },
            omgeving: r.omgeving.clone(),
            oppervlak: 0.0,
            warmtestroom: 0.0,
            t_min: f64::INFINITY,
            t_max: f64::NEG_INFINITY,
        })
        .collect();
    let mut omgevingen: Vec<OmgevingResultaat> = invoer
        .omgevingen
        .iter()
        .map(|o| OmgevingResultaat {
            naam: o.naam.clone(),
            t: o.t,
            oppervlak: 0.0,
            warmtestroom: 0.0,
            t_opp_min: None,
            t_opp_max: None,
        })
        .collect();
    let omgeving_index: Vec<Option<usize>> = invoer
        .randen
        .iter()
        .map(|r| {
            r.omgeving
                .as_ref()
                .and_then(|n| invoer.omgevingen.iter().position(|o| &o.naam == n))
        })
        .collect();

    for o in &veld.omtrek {
        let Some(r) = o.rand else { continue };
        let Some(oi) = omgeving_index[r] else {
            continue;
        };
        let opp = veld.oppervlak(o.cel, o.zijde) * MM2;
        let stroom = -veld.stroom_uit(o);
        randen[r].oppervlak += opp;
        randen[r].warmtestroom += stroom;
        omgevingen[oi].oppervlak += opp;
        omgevingen[oi].warmtestroom += stroom;
        // Ook de hoekpunten: het koudste punt ligt vaak precies in een hoek.
        // Bij Rs = 0 is de oppervlaktetemperatuur per definitie de opgelegde
        // temperatuur (de rib naar een andere omgeving is dan singulier). Anders
        // kan de lineaire extrapolatie op zo'n rib doorschieten; de oplossing
        // zelf ligt altijd tussen de omgevingstemperaturen.
        let opgelegd = invoer.randen[r].rs.unwrap_or(0.0) <= 0.0;
        for p in veld.zijdepunten(o.cel, o.zijde) {
            let t = if opgelegd {
                invoer.omgevingen[oi].t
            } else {
                veld.t_in_cel(o.cel, p).clamp(t_laagste, t_hoogste)
            };
            let uit = &mut randen[r];
            uit.t_min = uit.t_min.min(t);
            uit.t_max = uit.t_max.max(t);
            let punt = || Punt {
                naam: uit.naam.clone(),
                x: p[0],
                y: p[1],
                z: p[2],
                t,
            };
            let om = &mut omgevingen[oi];
            if om.t_opp_min.as_ref().is_none_or(|m| t < m.t) {
                om.t_opp_min = Some(punt());
            }
            if om.t_opp_max.as_ref().is_none_or(|m| t > m.t) {
                om.t_opp_max = Some(punt());
            }
        }
    }
    for (r, uit) in invoer.randen.iter().zip(&randen) {
        if !randgeometrie {
            // Randklassen zonder rechthoek: een klasse zonder vlakken is gewoon niet aanwezig.
            continue;
        }
        let maten = [
            (r.x2 - r.x1).abs(),
            (r.y2 - r.y1).abs(),
            (r.z2 - r.z1).abs(),
        ];
        let nominaal: f64 = maten
            .iter()
            .filter(|m| **m > MAAT_TOLERANTIE)
            .product::<f64>()
            * MM2;
        if uit.oppervlak <= MAAT_TOLERANTIE * MM2 {
            return Err(fout(format!(
                "rand '{}' ligt niet op de omtrek van het detail",
                uit.naam
            )));
        }
        if nominaal - uit.oppervlak > 1e-9 {
            waarschuwingen.push(format!(
                "rand '{}' ligt voor {:.4} van {nominaal:.4} m² op de omtrek",
                uit.naam, uit.oppervlak
            ));
        }
    }

    let som_alle: f64 = omgevingen.iter().map(|o| o.warmtestroom).sum();
    let grootste = omgevingen
        .iter()
        .map(|o| o.warmtestroom.abs())
        .fold(0.0, f64::max);
    let balansfout = if grootste > 0.0 {
        som_alle.abs() / grootste
    } else {
        0.0
    };
    if balansfout.is_nan() || balansfout > MAX_BALANSFOUT {
        return Err(Fout::Convergentie(format!(
            "fout in de warmtebalans {balansfout:.1e}"
        )));
    }

    let delta = t_binnen - t_buiten;
    let warmtestroom = omgevingen[i_binnen].warmtestroom;
    // Een omgeving zonder rand doet niet mee (bijv. een vergeten derde omgeving).
    let met_rand = omgevingen.iter().filter(|o| o.oppervlak > 0.0).count();
    let l3d = if met_rand == 2
        && omgevingen[i_binnen].oppervlak > 0.0
        && omgevingen[i_buiten].oppervlak > 0.0
    {
        Some(warmtestroom / delta)
    } else {
        waarschuwingen.push(format!(
            "L3D en chi zijn alleen bepaald bij precies twee omgevingen met een rand ({met_rand} met rand, {} opgegeven); zie de warmtestroom per omgeving",
            invoer.omgevingen.len()
        ));
        None
    };
    let som_ua = invoer
        .delen_vlak
        .iter()
        .map(|d| d.u * d.oppervlak)
        .sum::<f64>();
    let som_psil = invoer
        .delen_lijn
        .iter()
        .map(|d| d.psi * d.lengte * MM)
        .sum::<f64>();
    let met_delen = !invoer.delen_vlak.is_empty() || !invoer.delen_lijn.is_empty();
    let chi = l3d.filter(|_| met_delen).map(|l| l - som_ua - som_psil);

    let tsi_min = omgevingen[i_binnen].t_opp_min.clone();
    let f_rsi = tsi_min.as_ref().map(|m| (m.t - t_buiten) / delta);

    let meetpunten = invoer
        .meetpunten
        .iter()
        .enumerate()
        .map(|(i, Meetpunt { naam, x, y, z })| {
            let t = veld.t_in_punt([*x, *y, *z]).ok_or_else(|| {
                fout(format!(
                    "{} ligt niet in het materiaal",
                    label(naam, "meetpunt", i)
                ))
            })?;
            Ok(Punt {
                naam: naam.clone(),
                x: *x,
                y: *y,
                z: *z,
                t,
            })
        })
        .collect::<Result<Vec<_>, Fout>>()?;

    let cellen = veld.rooster.lambda.iter().filter(|l| **l > 0.0).count();
    let uitvoer = Uitvoer {
        melding: DISCLAIMER.to_string(),
        binnen: naam_binnen,
        buiten: naam_buiten,
        warmtestroom,
        l3d,
        chi,
        som_ua,
        som_psil,
        tsi_min,
        f_rsi,
        omgevingen,
        randen,
        meetpunten,
        rooster: RoosterInfo {
            x: veld.rooster.x.clone(),
            y: veld.rooster.y.clone(),
            z: veld.rooster.z.clone(),
            cellen_totaal: veld.rooster.cellen(),
        },
        oplosser: Oplosserinfo {
            cellen,
            iteraties,
            residu,
            balansfout,
        },
        verfijning: None,
        waarschuwingen,
    };
    let uit_veld = veld.veld();
    Ok(Resultaat {
        uitvoer,
        veld: uit_veld,
    })
}
