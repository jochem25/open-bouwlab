//! Van invoer naar temperatuurveld, warmtestromen, L2D, psi en fRsi.

use crate::model::{
    Invoer, Meetpunt, MeetpuntResultaat, Oplosserinfo, Rand, RandResultaat, RandSoort,
    RasterInstelling, Rasterveld, RoosterInvoer, Uitvoer, Verdubbeling,
};
use crate::oplosser::Stelsel;
use crate::raster::{grenzen, lijnen, MAAT_TOLERANTIE};
use crate::{Fout, DISCLAIMER};

/// Grens aan het aantal rastercellen, zodat de browser bruikbaar blijft.
const MAX_CELLEN: usize = 1_000_000;
/// Grootste toegestane fout in de warmtebalans (fractie van de ingaande stroom).
const MAX_BALANSFOUT: f64 = 1e-4;
/// mm naar m.
const MM: f64 = 1e-3;

/// Zijden van een cel; de volgorde is die van `Veld::zijden`.
const WEST: usize = 0;
const OOST: usize = 1;
const ZUID: usize = 2;
const NOORD: usize = 3;

/// Celzijde op de omtrek, met de opgegeven rand (`None` = adiabatisch).
struct Omtrekzijde {
    cel: usize,
    zijde: usize,
    rand: Option<usize>,
}

struct Veld<'a> {
    invoer: &'a Invoer,
    x: Vec<f64>,
    y: Vec<f64>,
    nx: usize,
    ny: usize,
    lambda: Vec<Option<f64>>,
    omtrek: Vec<Omtrekzijde>,
    t: Vec<f64>,
    /// Temperatuur op west-, oost-, zuid- en noordzijde per cel.
    zijden: Vec<[f64; 4]>,
}

pub fn bereken(invoer: &Invoer) -> Result<Uitvoer, Fout> {
    controleer(invoer)?;
    let mut uitvoer = bereken_op_raster(invoer, &invoer.raster)?;
    if invoer.controle_verdubbeling {
        let raster = RasterInstelling {
            verfijning: invoer.raster.verfijning * 2,
            ..invoer.raster.clone()
        };
        // De controle mag het resultaat zelf niet blokkeren.
        match bereken_op_raster(invoer, &raster) {
            Ok(fijn) => uitvoer.verdubbeling = Some(vergelijk(&uitvoer, &fijn)),
            Err(e) => uitvoer.waarschuwingen.push(format!(
                "controle met verdubbeld raster niet uitgevoerd: {e}"
            )),
        }
    }
    Ok(uitvoer)
}

/// Berekening op een voorgebouwd rooster (zie [`RoosterInvoer`]): dezelfde
/// discretisatie, oplosser en nabewerking als [`bereken`], alleen komen de
/// rasterlijnen, de lambda per cel en de randvlakken van buiten. Een rand
/// zonder vlakken telt niet mee (geen fout, lengte 0 in de uitvoer).
pub fn bereken_rooster(inv: &RoosterInvoer) -> Result<Uitvoer, Fout> {
    controleer_rooster(inv)?;
    let invoer = Invoer {
        t_binnen: inv.t_binnen,
        t_buiten: inv.t_buiten,
        rechthoeken: vec![],
        randen: inv
            .randen
            .iter()
            .map(|r| Rand {
                naam: r.naam.clone(),
                soort: r.soort,
                x1: 0.0,
                y1: 0.0,
                x2: 0.0,
                y2: 0.0,
                rs: r.rs,
            })
            .collect(),
        delen_1d: inv.delen_1d.clone(),
        meetpunten: inv.meetpunten.clone(),
        raster: RasterInstelling::default(),
        controle_verdubbeling: false,
    };
    let mut veld = Veld::van_rooster(&invoer, inv)?;
    veld.controleer_samenhang()?;
    let (iteraties, residu) = veld.los_op()?;
    uitvoer_van(&veld, iteraties, residu, false)
}

fn controleer_rooster(inv: &RoosterInvoer) -> Result<(), Fout> {
    let eindig = |v: &[f64]| v.iter().all(|x| x.is_finite());
    if !eindig(&[inv.t_binnen, inv.t_buiten]) || (inv.t_binnen - inv.t_buiten).abs() < 1e-9 {
        return Err(fout("binnen- en buitentemperatuur moeten verschillen"));
    }
    for (naam, l) in [("x", &inv.x), ("y", &inv.y)] {
        if l.len() < 2 || !eindig(l) || l.windows(2).any(|w| w[1] - w[0] <= MAAT_TOLERANTIE) {
            return Err(fout(format!(
                "rasterlijnen {naam}: minstens twee, stijgend"
            )));
        }
    }
    let (nx, ny) = (inv.x.len() - 1, inv.y.len() - 1);
    if nx * ny > MAX_CELLEN {
        return Err(fout(format!(
            "raster te groot ({} cellen, maximum {MAX_CELLEN})",
            nx * ny
        )));
    }
    if inv.lambda.len() != nx * ny {
        return Err(fout(format!(
            "lambda heeft {} waarden, het raster {} cellen",
            inv.lambda.len(),
            nx * ny
        )));
    }
    if inv.lambda.iter().any(|l| !l.is_finite() || *l < 0.0) {
        return Err(fout("lambda moet 0 (geen materiaal) of groter zijn"));
    }
    if !inv.lambda.iter().any(|l| *l > 0.0) {
        return Err(fout("geen materiaal in het rooster"));
    }
    for (i, r) in inv.randen.iter().enumerate() {
        let wie = label(&r.naam, "rand", i);
        match r.rs {
            Some(rs) if !rs.is_finite() || rs < 0.0 => {
                return Err(fout(format!("{wie}: Rs moet 0 of groter zijn")));
            }
            None if r.soort != RandSoort::Adiabatisch => {
                return Err(fout(format!("{wie}: Rs ontbreekt")));
            }
            _ => {}
        }
    }
    for f in &inv.vlakken {
        if f.cel as usize >= nx * ny || f.zijde > 3 {
            return Err(fout("randvlak buiten het rooster"));
        }
        if f.rand as usize >= inv.randen.len() {
            return Err(fout(format!(
                "randvlak verwijst naar rand {} maar er zijn {} randen",
                f.rand,
                inv.randen.len()
            )));
        }
    }
    for soort in [RandSoort::Binnen, RandSoort::Buiten] {
        if !inv
            .vlakken
            .iter()
            .any(|f| inv.randen[f.rand as usize].soort == soort)
        {
            return Err(fout("minstens een binnenrand en een buitenrand nodig"));
        }
    }
    for (i, d) in inv.delen_1d.iter().enumerate() {
        if !eindig(&[d.u, d.lengte]) || d.u < 0.0 || d.lengte < 0.0 {
            return Err(fout(format!(
                "{}: U en lengte moeten 0 of groter zijn",
                label(&d.naam, "1D-deel", i)
            )));
        }
    }
    Ok(())
}

fn vergelijk(grof: &Uitvoer, fijn: &Uitvoer) -> Verdubbeling {
    let verschil = |a: f64, b: f64| ((b - a) / b).abs();
    Verdubbeling {
        cellen: fijn.oplosser.cellen,
        l2d: fijn.l2d,
        verschil_l2d: verschil(grof.l2d, fijn.l2d),
        psi: fijn.psi,
        verschil_psi: match (grof.psi, fijn.psi) {
            (Some(a), Some(b)) if b != 0.0 => Some(verschil(a, b)),
            _ => None,
        },
        f_rsi: fijn.f_rsi,
    }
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

fn controleer(inv: &Invoer) -> Result<(), Fout> {
    let eindig = |v: &[f64]| v.iter().all(|x| x.is_finite());
    if !eindig(&[inv.t_binnen, inv.t_buiten]) || (inv.t_binnen - inv.t_buiten).abs() < 1e-9 {
        return Err(fout("binnen- en buitentemperatuur moeten verschillen"));
    }
    if inv.rechthoeken.is_empty() {
        return Err(fout("geen rechthoeken"));
    }
    for (i, r) in inv.rechthoeken.iter().enumerate() {
        let wie = label(&r.naam, "rechthoek", i);
        if !eindig(&[r.x, r.y, r.b, r.h, r.lambda]) {
            return Err(fout(format!("{wie}: geen geldig getal")));
        }
        if r.b <= MAAT_TOLERANTIE || r.h <= MAAT_TOLERANTIE {
            return Err(fout(format!(
                "{wie}: breedte en hoogte moeten groter dan 0 zijn"
            )));
        }
        if r.lambda <= 0.0 {
            return Err(fout(format!("{wie}: lambda moet groter dan 0 zijn")));
        }
    }
    for (i, r) in inv.randen.iter().enumerate() {
        let wie = label(&r.naam, "rand", i);
        if !eindig(&[r.x1, r.y1, r.x2, r.y2]) {
            return Err(fout(format!("{wie}: geen geldig getal")));
        }
        let (dx, dy) = ((r.x2 - r.x1).abs(), (r.y2 - r.y1).abs());
        if (dx <= MAAT_TOLERANTIE) == (dy <= MAAT_TOLERANTIE) {
            return Err(fout(format!(
                "{wie}: moet horizontaal of verticaal zijn, met lengte"
            )));
        }
        match r.rs {
            Some(rs) if !rs.is_finite() || rs < 0.0 => {
                return Err(fout(format!("{wie}: Rs moet 0 of groter zijn")));
            }
            None if r.soort != RandSoort::Adiabatisch => {
                return Err(fout(format!("{wie}: Rs ontbreekt")));
            }
            _ => {}
        }
    }
    for soort in [RandSoort::Binnen, RandSoort::Buiten] {
        if !inv.randen.iter().any(|r| r.soort == soort) {
            return Err(fout("minstens een binnenrand en een buitenrand nodig"));
        }
    }
    for (i, d) in inv.delen_1d.iter().enumerate() {
        if !eindig(&[d.u, d.lengte]) || d.u < 0.0 || d.lengte < 0.0 {
            return Err(fout(format!(
                "{}: U en lengte moeten 0 of groter zijn",
                label(&d.naam, "1D-deel", i)
            )));
        }
    }
    let r = &inv.raster;
    if !eindig(&[r.min_cel, r.max_cel, r.groei])
        || r.min_cel <= 0.0
        || r.max_cel < r.min_cel
        || !(1.0..=2.0).contains(&r.groei)
        || !(1..=100).contains(&r.min_aantal)
        || !(1..=16).contains(&r.verfijning)
    {
        return Err(fout(
            "raster: 0 < min_cel <= max_cel, groei 1 t/m 2, min_aantal 1 t/m 100, verfijning 1 t/m 16",
        ));
    }
    Ok(())
}

impl<'a> Veld<'a> {
    fn nieuw(invoer: &'a Invoer, raster: &RasterInstelling) -> Result<Self, Fout> {
        let mut gx = Vec::new();
        let mut gy = Vec::new();
        for r in &invoer.rechthoeken {
            gx.extend([r.x, r.x + r.b]);
            gy.extend([r.y, r.y + r.h]);
        }
        let (gx0, gy0) = (grenzen(gx.clone()), grenzen(gy.clone()));
        // Randeinden zijn ook rasterlijnen, voor zover binnen het detail.
        let binnen = |g: &[f64], v: f64| v > g[0] && v < g[g.len() - 1];
        for r in &invoer.randen {
            gx.extend([r.x1, r.x2].into_iter().filter(|v| binnen(&gx0, *v)));
            gy.extend([r.y1, r.y2].into_iter().filter(|v| binnen(&gy0, *v)));
        }
        let (gx, gy) = (grenzen(gx), grenzen(gy));

        // Schatting vooraf: voorkomt dat een grote maat het geheugen vult.
        let schatting =
            |g: &[f64]| (g[g.len() - 1] - g[0]) / raster.max_cel * f64::from(raster.verfijning);
        let te_groot = |n: f64| {
            fout(format!(
                "raster te groot ({n:.0} cellen, maximum {MAX_CELLEN}); neem een grotere celmaat"
            ))
        };
        let (sx, sy) = (schatting(&gx), schatting(&gy));
        if sx.max(1.0) * sy.max(1.0) > MAX_CELLEN as f64 {
            return Err(te_groot(sx.max(1.0) * sy.max(1.0)));
        }
        let (x, y) = (lijnen(&gx, raster), lijnen(&gy, raster));
        let (nx, ny) = (x.len() - 1, y.len() - 1);
        if nx * ny > MAX_CELLEN {
            return Err(te_groot((nx * ny) as f64));
        }

        let mut lambda = vec![None; nx * ny];
        for j in 0..ny {
            let yc = (y[j] + y[j + 1]) / 2.0;
            for i in 0..nx {
                let xc = (x[i] + x[i + 1]) / 2.0;
                lambda[j * nx + i] = invoer
                    .rechthoeken
                    .iter()
                    .rev()
                    .find(|r| xc > r.x && xc < r.x + r.b && yc > r.y && yc < r.y + r.h)
                    .map(|r| r.lambda);
            }
        }
        Ok(Self {
            invoer,
            x,
            y,
            nx,
            ny,
            lambda,
            omtrek: Vec::new(),
            t: Vec::new(),
            zijden: Vec::new(),
        })
    }

    /// Veld uit een voorgebouwd rooster; de omtrek volgt uit de vlakken.
    fn van_rooster(invoer: &'a Invoer, inv: &RoosterInvoer) -> Result<Self, Fout> {
        let (nx, ny) = (inv.x.len() - 1, inv.y.len() - 1);
        let mut veld = Self {
            invoer,
            x: inv.x.clone(),
            y: inv.y.clone(),
            nx,
            ny,
            lambda: inv
                .lambda
                .iter()
                .map(|l| (*l > 0.0).then_some(*l))
                .collect(),
            omtrek: Vec::new(),
            t: Vec::new(),
            zijden: Vec::new(),
        };
        let mut rand_van = vec![[None::<usize>; 4]; nx * ny];
        for f in &inv.vlakken {
            let (cel, zijde) = (f.cel as usize, f.zijde as usize);
            let (i, j) = (cel % nx, cel / nx);
            let wie = || format!("randvlak op cel ({i}, {j}) zijde {zijde}");
            if veld.lambda[cel].is_none() || veld.buur(cel, zijde).is_some() {
                return Err(fout(format!("{} ligt niet op de omtrek", wie())));
            }
            if rand_van[cel][zijde].is_some() {
                return Err(fout(format!("{} is dubbel", wie())));
            }
            rand_van[cel][zijde] = Some(f.rand as usize);
        }
        let mut omtrek = Vec::new();
        for cel in (0..veld.lambda.len()).filter(|c| veld.lambda[*c].is_some()) {
            for zijde in [WEST, OOST, ZUID, NOORD] {
                if veld.buur(cel, zijde).is_none() {
                    omtrek.push(Omtrekzijde {
                        cel,
                        zijde,
                        rand: rand_van[cel][zijde],
                    });
                }
            }
        }
        veld.omtrek = omtrek;
        Ok(veld)
    }

    fn maten(&self, cel: usize) -> (f64, f64) {
        let (i, j) = (cel % self.nx, cel / self.nx);
        (self.x[i + 1] - self.x[i], self.y[j + 1] - self.y[j])
    }

    fn midden(&self, cel: usize) -> (f64, f64) {
        let (i, j) = (cel % self.nx, cel / self.nx);
        (
            (self.x[i] + self.x[i + 1]) / 2.0,
            (self.y[j] + self.y[j + 1]) / 2.0,
        )
    }

    /// Buurcel met materiaal aan deze zijde.
    fn buur(&self, cel: usize, zijde: usize) -> Option<usize> {
        let (i, j) = (cel % self.nx, cel / self.nx);
        let b = match zijde {
            WEST if i > 0 => cel - 1,
            OOST if i + 1 < self.nx => cel + 1,
            ZUID if j > 0 => cel - self.nx,
            NOORD if j + 1 < self.ny => cel + self.nx,
            _ => return None,
        };
        self.lambda[b].map(|_| b)
    }

    /// Weerstand van celmidden tot zijde, per m diepte en gedeeld door de
    /// zijdelengte [m·K/W].
    fn halve_weerstand(&self, cel: usize, zijde: usize) -> f64 {
        let (dx, dy) = self.maten(cel);
        let (langs, dwars) = if zijde <= OOST { (dx, dy) } else { (dy, dx) };
        let lambda = self.lambda[cel].expect("cel met materiaal");
        langs / 2.0 / (lambda * dwars)
    }

    fn zijdelengte(&self, cel: usize, zijde: usize) -> f64 {
        let (dx, dy) = self.maten(cel);
        if zijde <= OOST {
            dy
        } else {
            dx
        }
    }

    /// Eindpunten van een celzijde [mm].
    fn zijdepunten(&self, cel: usize, zijde: usize) -> [(f64, f64); 2] {
        let (i, j) = (cel % self.nx, cel / self.nx);
        let (x0, x1, y0, y1) = (self.x[i], self.x[i + 1], self.y[j], self.y[j + 1]);
        match zijde {
            WEST => [(x0, y0), (x0, y1)],
            OOST => [(x1, y0), (x1, y1)],
            ZUID => [(x0, y0), (x1, y0)],
            _ => [(x0, y1), (x1, y1)],
        }
    }

    fn ligt_op(&self, rand: &Rand, cel: usize, zijde: usize) -> bool {
        let [a, b] = self.zijdepunten(cel, zijde);
        let (mx, my) = ((a.0 + b.0) / 2.0, (a.1 + b.1) / 2.0);
        let tussen = |v: f64, p: f64, q: f64| v > p.min(q) && v < p.max(q);
        if zijde <= OOST {
            (rand.x1 - rand.x2).abs() <= MAAT_TOLERANTIE
                && (mx - rand.x1).abs() <= 2.0 * MAAT_TOLERANTIE
                && tussen(my, rand.y1, rand.y2)
        } else {
            (rand.y1 - rand.y2).abs() <= MAAT_TOLERANTIE
                && (my - rand.y1).abs() <= 2.0 * MAAT_TOLERANTIE
                && tussen(mx, rand.x1, rand.x2)
        }
    }

    fn bepaal_omtrek(&mut self) -> Result<(), Fout> {
        let mut omtrek = Vec::new();
        for cel in (0..self.lambda.len()).filter(|c| self.lambda[*c].is_some()) {
            for zijde in [WEST, OOST, ZUID, NOORD] {
                if self.buur(cel, zijde).is_some() {
                    continue;
                }
                let mut treffers = (0..self.invoer.randen.len())
                    .filter(|r| self.ligt_op(&self.invoer.randen[*r], cel, zijde));
                let rand = treffers.next();
                if let (Some(a), Some(b)) = (rand, treffers.next()) {
                    let naam = |r: usize| label(&self.invoer.randen[r].naam, "rand", r);
                    return Err(fout(format!("{} en {} overlappen", naam(a), naam(b))));
                }
                omtrek.push(Omtrekzijde { cel, zijde, rand });
            }
        }
        self.omtrek = omtrek;
        Ok(())
    }

    /// Temperatuur en weerstand van een rand; `None` = adiabatisch.
    fn randvoorwaarde(&self, rand: Option<usize>) -> Option<(f64, f64)> {
        let r = &self.invoer.randen[rand?];
        let t = match r.soort {
            RandSoort::Binnen => self.invoer.t_binnen,
            RandSoort::Buiten => self.invoer.t_buiten,
            RandSoort::Adiabatisch => return None,
        };
        Some((t, r.rs.unwrap_or(0.0)))
    }

    /// Weerstand van celmidden tot omgeving [m·K/W].
    fn weerstand_tot_omgeving(&self, o: &Omtrekzijde, rs: f64) -> f64 {
        self.halve_weerstand(o.cel, o.zijde) + rs / (self.zijdelengte(o.cel, o.zijde) * MM)
    }

    /// Elk los stuk materiaal moet aan een binnen- of buitenrand liggen; anders
    /// is zijn temperatuur onbepaald.
    fn controleer_samenhang(&self) -> Result<(), Fout> {
        let mut gezien = vec![false; self.lambda.len()];
        let mut stapel: Vec<usize> = self
            .omtrek
            .iter()
            .filter(|o| self.randvoorwaarde(o.rand).is_some())
            .map(|o| o.cel)
            .collect();
        while let Some(cel) = stapel.pop() {
            if std::mem::replace(&mut gezien[cel], true) {
                continue;
            }
            stapel.extend(
                (0..4)
                    .filter_map(|z| self.buur(cel, z))
                    .filter(|b| !gezien[*b]),
            );
        }
        match (0..gezien.len()).find(|c| self.lambda[*c].is_some() && !gezien[*c]) {
            Some(cel) => {
                let (x, y) = self.midden(cel);
                Err(fout(format!(
                    "materiaal rond x = {x:.1}, y = {y:.1} mm ligt los en heeft geen binnen- of buitenrand"
                )))
            }
            None => Ok(()),
        }
    }

    fn los_op(&mut self) -> Result<(usize, f64), Fout> {
        let n = self.lambda.len();
        let mut s = Stelsel {
            nx: self.nx,
            diagonaal: vec![0.0; n],
            oost: vec![0.0; n],
            noord: vec![0.0; n],
            rechterlid: vec![0.0; n],
        };
        for cel in 0..n {
            if self.lambda[cel].is_none() {
                s.diagonaal[cel] = 1.0;
                continue;
            }
            for (zijde, tegen) in [(OOST, WEST), (NOORD, ZUID)] {
                if let Some(b) = self.buur(cel, zijde) {
                    let g =
                        1.0 / (self.halve_weerstand(cel, zijde) + self.halve_weerstand(b, tegen));
                    s.diagonaal[cel] += g;
                    s.diagonaal[b] += g;
                    if zijde == OOST {
                        s.oost[cel] = g;
                    } else {
                        s.noord[cel] = g;
                    }
                }
            }
        }
        // Rekenen ten opzichte van Te: het convergentiecriterium hangt dan niet
        // af van het temperatuurnulpunt.
        let te = self.invoer.t_buiten;
        for o in &self.omtrek {
            if let Some((t, rs)) = self.randvoorwaarde(o.rand) {
                let g = 1.0 / self.weerstand_tot_omgeving(o, rs);
                s.diagonaal[o.cel] += g;
                s.rechterlid[o.cel] += g * (t - te);
            }
        }
        let opl = s.los_op(0.0)?;
        self.t = opl.t.iter().map(|t| t + te).collect();

        self.zijden = vec![[0.0; 4]; n];
        for cel in (0..n).filter(|c| self.lambda[*c].is_some()) {
            for (zijde, tegen) in [(OOST, WEST), (NOORD, ZUID)] {
                if let Some(b) = self.buur(cel, zijde) {
                    let (ra, rb) = (
                        self.halve_weerstand(cel, zijde),
                        self.halve_weerstand(b, tegen),
                    );
                    let t = (self.t[cel] * rb + self.t[b] * ra) / (ra + rb);
                    self.zijden[cel][zijde] = t;
                    self.zijden[b][tegen] = t;
                }
            }
        }
        for k in 0..self.omtrek.len() {
            let o = &self.omtrek[k];
            let (cel, zijde) = (o.cel, o.zijde);
            self.zijden[cel][zijde] =
                self.t[cel] - self.stroom_uit(o) * self.halve_weerstand(cel, zijde);
        }
        Ok((opl.iteraties, opl.residu))
    }

    /// Warmtestroom door een omtrekzijde naar de omgeving [W/m].
    fn stroom_uit(&self, o: &Omtrekzijde) -> f64 {
        self.randvoorwaarde(o.rand).map_or(0.0, |(t, rs)| {
            (self.t[o.cel] - t) / self.weerstand_tot_omgeving(o, rs)
        })
    }

    /// Temperatuur in een punt van een cel, lineair uit celmidden en zijden.
    fn t_in_cel(&self, cel: usize, x: f64, y: f64) -> f64 {
        let (xc, yc) = self.midden(cel);
        let (dx, dy) = self.maten(cel);
        let z = &self.zijden[cel];
        let tc = self.t[cel];
        let deel = |d: f64, maat: f64, laag: f64, hoog: f64| {
            let zijde = if d < 0.0 { laag } else { hoog };
            (zijde - tc) * d.abs() / (maat / 2.0)
        };
        tc + deel(x - xc, dx, z[WEST], z[OOST]) + deel(y - yc, dy, z[ZUID], z[NOORD])
    }

    /// Temperatuur in een punt: gemiddelde over de aanliggende cellen met
    /// materiaal, gewogen naar lambda. In een knoop waar goed en slecht
    /// geleidend materiaal samenkomen, volgt de temperatuur het goed geleidende.
    fn t_in_punt(&self, x: f64, y: f64) -> Option<f64> {
        let raakt = |lijnen: &[f64], v: f64| -> Vec<usize> {
            let rond = lijnen.partition_point(|l| *l < v - MAAT_TOLERANTIE);
            (rond.saturating_sub(1)..=rond)
                .filter(|i| {
                    i + 1 < lijnen.len()
                        && v >= lijnen[*i] - MAAT_TOLERANTIE
                        && v <= lijnen[i + 1] + MAAT_TOLERANTIE
                })
                .collect()
        };
        let (mut som, mut gewicht) = (0.0, 0.0);
        for j in raakt(&self.y, y) {
            for i in raakt(&self.x, x) {
                let cel = j * self.nx + i;
                if let Some(lambda) = self.lambda[cel] {
                    som += lambda * self.t_in_cel(cel, x, y);
                    gewicht += lambda;
                }
            }
        }
        (gewicht > 0.0).then(|| som / gewicht)
    }

    fn rasterveld(&self) -> Rasterveld {
        let rond = |t: f64| (t * 1e4).round() / 1e4;
        let mut t_knoop = Vec::with_capacity(self.x.len() * self.y.len());
        for y in &self.y {
            for x in &self.x {
                t_knoop.push(self.t_in_punt(*x, *y).map(rond));
            }
        }
        Rasterveld {
            x: self.x.clone(),
            y: self.y.clone(),
            t_cel: (0..self.t.len())
                .map(|c| self.lambda[c].map(|_| rond(self.t[c])))
                .collect(),
            t_knoop,
        }
    }
}

fn bereken_op_raster(invoer: &Invoer, raster: &RasterInstelling) -> Result<Uitvoer, Fout> {
    let mut veld = Veld::nieuw(invoer, raster)?;
    veld.bepaal_omtrek()?;
    veld.controleer_samenhang()?;
    let (iteraties, residu) = veld.los_op()?;
    uitvoer_van(&veld, iteraties, residu, true)
}

/// Nabewerking van een opgelost veld. `toets_dekking`: elke rand moet op de
/// omtrek liggen (blokkenpad); bij een voorgebouwd rooster is een rand zonder
/// vlakken gewoon leeg.
fn uitvoer_van(
    veld: &Veld,
    iteraties: usize,
    residu: f64,
    toets_dekking: bool,
) -> Result<Uitvoer, Fout> {
    let invoer = veld.invoer;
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
            soort: r.soort,
            lengte: 0.0,
            warmtestroom: 0.0,
            t_min: f64::INFINITY,
            t_max: f64::NEG_INFINITY,
        })
        .collect();
    let mut tsi_min: Option<MeetpuntResultaat> = None;
    for o in &veld.omtrek {
        let Some(r) = o.rand else { continue };
        let uit = &mut randen[r];
        uit.lengte += veld.zijdelengte(o.cel, o.zijde);
        uit.warmtestroom -= veld.stroom_uit(o);
        // Ook de eindpunten: het koudste punt ligt vaak precies in een hoek.
        let [a, b] = veld.zijdepunten(o.cel, o.zijde);
        for (x, y) in [a, ((a.0 + b.0) / 2.0, (a.1 + b.1) / 2.0), b] {
            let t = veld.t_in_cel(o.cel, x, y);
            uit.t_min = uit.t_min.min(t);
            uit.t_max = uit.t_max.max(t);
            if uit.soort == RandSoort::Binnen && tsi_min.as_ref().is_none_or(|m| t < m.t) {
                tsi_min = Some(MeetpuntResultaat {
                    naam: uit.naam.clone(),
                    x,
                    y,
                    t,
                });
            }
        }
    }
    for (r, uit) in invoer.randen.iter().zip(&randen) {
        if !toets_dekking {
            break;
        }
        let lengte = (r.x2 - r.x1).abs() + (r.y2 - r.y1).abs();
        if uit.lengte <= MAAT_TOLERANTIE {
            return Err(fout(format!(
                "rand '{}' ligt niet op de omtrek van het detail",
                uit.naam
            )));
        }
        if lengte - uit.lengte > 1e-3 {
            waarschuwingen.push(format!(
                "rand '{}' ligt voor {:.1} van {lengte:.1} mm op de omtrek",
                uit.naam, uit.lengte
            ));
        }
    }

    let stroom = |soort: RandSoort| -> f64 {
        randen
            .iter()
            .filter(|r| r.soort == soort)
            .map(|r| r.warmtestroom)
            .sum()
    };
    let (binnen, buiten) = (stroom(RandSoort::Binnen), stroom(RandSoort::Buiten));
    let grootste = binnen.abs().max(buiten.abs());
    let balansfout = if grootste > 0.0 {
        (binnen + buiten).abs() / grootste
    } else {
        0.0
    };
    if balansfout.is_nan() || balansfout > MAX_BALANSFOUT {
        return Err(Fout::Convergentie(format!(
            "fout in de warmtebalans {balansfout:.1e}"
        )));
    }

    let delta = invoer.t_binnen - invoer.t_buiten;
    let l2d = binnen / delta;
    let som_ul = invoer
        .delen_1d
        .iter()
        .map(|d| d.u * d.lengte * MM)
        .sum::<f64>();

    let meetpunten = invoer
        .meetpunten
        .iter()
        .enumerate()
        .map(|(i, Meetpunt { naam, x, y })| {
            let t = veld.t_in_punt(*x, *y).ok_or_else(|| {
                fout(format!(
                    "{} ligt niet in het materiaal",
                    label(naam, "meetpunt", i)
                ))
            })?;
            Ok(MeetpuntResultaat {
                naam: naam.clone(),
                x: *x,
                y: *y,
                t,
            })
        })
        .collect::<Result<Vec<_>, Fout>>()?;

    Ok(Uitvoer {
        melding: DISCLAIMER.to_string(),
        warmtestroom: binnen,
        l2d,
        psi: (!invoer.delen_1d.is_empty()).then_some(l2d - som_ul),
        som_ul,
        f_rsi: tsi_min.as_ref().map(|m| (m.t - invoer.t_buiten) / delta),
        tsi_min,
        randen,
        meetpunten,
        veld: veld.rasterveld(),
        oplosser: Oplosserinfo {
            cellen: veld.lambda.iter().flatten().count(),
            iteraties,
            residu,
            balansfout,
        },
        verdubbeling: None,
        waarschuwingen,
    })
}
