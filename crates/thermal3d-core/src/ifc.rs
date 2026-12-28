//! Van IFC-geometrie (driehoeken per element, lagensets, materialen) naar een
//! gevuld [`Rooster`] met luchtclassificatie en randvlakken (O-2026-12-28-02).
//!
//! Stappen, in deze volgorde:
//! 1. roosterlijnen: kubusgrenzen, omhullende van elk element, de laaggrenzen en
//!    de haakse vlakken van elementen met weinig vlakken (L-vormen, sparingen)
//!    van asgerichte lagensets, verdeeld met de groeiregel van [`crate::raster`];
//! 2. pariteit per rij: voor elke (y, z)-rij een straal langs +x door alle
//!    driehoeken van het element, snijpunten gesorteerd, cellen met hun midden
//!    in een oneven interval horen bij het element. De straal krijgt een kleine
//!    irrationele verschuiving in y en z zodat hij nooit precies over een ribbe
//!    loopt (les skill ifc-werkwijze);
//! 3. overlap: elementen van groot naar klein, zodat het kleinste element wint;
//!    het verloren volume per element wordt geteld en gemeld;
//! 4. lagen: per cel de laag uit de projectie op de dikte-as van de lagenset;
//! 5. lucht: samenhangende luchtgebieden (6-buren) worden binnen (in een
//!    IfcSpace), buiten (raakt de kubusrand, niet in een ruimte), kier (dunner
//!    dan de drempel: gesloten met het buurmateriaal), holte (ingesloten:
//!    lambda_eq uit NTA 8800 bijlage F, tabel F.1) of onbepaald (deels in een
//!    ruimte: mogelijk luchtpad van binnen naar buiten, blokkeert);
//! 6. randvlakken: elke celzijde tussen materiaal en binnen- of buitenlucht
//!    krijgt een randklasse naar omgeving en orientatie; zijden op de kubusrand
//!    en naar een afgesloten opening zijn adiabatisch.
//!
//! Alleen rechte hoeken (versie 1): een element met een vlak dat niet
//! evenwijdig aan een assenvlak ligt geeft een blokkerende bevinding met de hoek.
//! De kern kent geen normwaarden: lambda's komen uit de invoer; alleen tabel F.1
//! van NTA 8800 bijlage F staat hier als opzoektabel, met vindplaats.

use std::collections::HashMap;

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

use crate::model::RasterInstelling;
use crate::raster::{grenzen, lijnen, MAAT_TOLERANTIE};
use crate::rooster::{Rooster, MAX_CELLEN};
use crate::Fout;

/// Soort element; bepaalt de dikte-as zonder lagensetrichting en de rol in de
/// luchtclassificatie.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum IfcSoort {
    Wand,
    Vloer,
    Dak,
    Kolom,
    Balk,
    Overig,
    /// IfcSpace: bepaalt welke lucht binnen is; geen materiaal.
    Ruimte,
    /// IfcOpeningElement met een raam of deur erin: lucht die niet meedoet, de
    /// dagkanten worden adiabatisch (kozijn niet meegerekend, versie 1).
    OpeningGevuld,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct IfcLaag {
    #[serde(default)]
    pub naam: String,
    /// Dikte [mm]; 0 (folie) telt niet mee.
    pub dikte: f64,
    /// Index in `IfcInvoer::materialen`; `null` = geen materiaal gekoppeld.
    pub materiaal: Option<usize>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct IfcLagenset {
    /// Dikte-as (0 = x, 1 = y, 2 = z); `null` = afleiden uit de omhullende
    /// (wand: de dunste horizontale maat, vloer en dak: z).
    #[serde(default)]
    pub as_index: Option<u8>,
    /// `true` = de eerste laag ligt aan de lage kant van de as; `null` = afleiden:
    /// de eerste laag (buitenafwerking) aan de kant die het verst van het
    /// binnenpunt ligt.
    #[serde(default)]
    pub lage_kant_eerst: Option<bool>,
    /// Gebruiker heeft de richting omgedraaid: keert `lage_kant_eerst` om, ook
    /// als die is afgeleid.
    #[serde(default)]
    pub omgedraaid: bool,
    pub lagen: Vec<IfcLaag>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct IfcElement {
    pub id: String,
    #[serde(default)]
    pub naam: String,
    pub soort: IfcSoort,
    /// Hoekpunten x, y, z, x, y, z, ... [mm], z omhoog.
    pub posities: Vec<f64>,
    /// Drie indices per driehoek.
    pub indices: Vec<u32>,
    #[serde(default)]
    pub lagenset: Option<IfcLagenset>,
    /// Materiaal zonder lagenset (index in `materialen`).
    #[serde(default)]
    pub materiaal: Option<usize>,
    /// NetVolume uit het IFC (Qto) [mm3], voor de volumetoets.
    #[serde(default)]
    pub qto_volume: Option<f64>,
    /// Door de gebruiker weggelaten (na een bevinding); telt niet mee.
    #[serde(default)]
    pub uitgesloten: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct IfcMateriaal {
    pub naam: String,
    /// [W/(m·K)]; `null` = onbekend, blokkeert de berekening.
    pub lambda: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct IfcInvoer {
    /// Kubus [mm], hoek met de kleinste coordinaten.
    pub kubus_min: [f64; 3],
    pub kubus_max: [f64; 3],
    /// Referentiepunt binnen, voor de laagrichting zonder ruimten [mm].
    #[serde(default)]
    pub binnenpunt: Option<[f64; 3]>,
    pub elementen: Vec<IfcElement>,
    pub materialen: Vec<IfcMateriaal>,
    #[serde(default)]
    pub raster: RasterInstelling,
    /// Expliciete roosterlijnen (tests); gaat voor `raster`.
    #[serde(default)]
    pub lijnen: Option<[Vec<f64>; 3]>,
    /// Kieren tot en met deze maat worden gesloten [mm].
    #[serde(default = "standaard_kier")]
    pub kier_mm: f64,
    /// Overlapverlies boven deze fractie van een element is een bevinding.
    #[serde(default = "standaard_overlap")]
    pub overlap_fractie: f64,
    /// Toegestane afwijking meshvolume tegen Qto (fractie).
    #[serde(default = "standaard_volume")]
    pub volume_fractie: f64,
    /// Toegestane afwijking som laagdikten tegen meshdikte [mm].
    #[serde(default = "standaard_lagen")]
    pub lagen_tolerantie_mm: f64,
}

fn standaard_kier() -> f64 {
    5.0
}
fn standaard_overlap() -> f64 {
    0.01
}
fn standaard_volume() -> f64 {
    0.02
}
fn standaard_lagen() -> f64 {
    3.0
}

/// Ernst van een bevinding.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Ernst {
    /// Berekening niet toegestaan tot de gebruiker het oplost.
    Blokkerend,
    /// Berekening mag; de melding blijft zichtbaar in scherm en rapport
    /// (ook als de gebruiker haar niet weglaat).
    Waarschuwing,
    Info,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Bevinding {
    pub ernst: Ernst,
    /// Vaste code, bijvoorbeeld `onbekend_materiaal`, `schuin_vlak`, `kier_gesloten`.
    pub code: String,
    pub tekst: String,
    /// Plaats om naartoe te springen [mm].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub plaats: Option<[f64; 3]>,
    /// Index in `IfcInvoer::elementen`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub element: Option<usize>,
    /// Naam van het materiaal (bij onbekend materiaal).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub materiaal: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub waarde: Option<f64>,
}

/// Classificatie van een cel zonder materiaal uit een element.
pub const LUCHT_MATERIAAL: u8 = 0;
pub const LUCHT_BINNEN: u8 = 1;
pub const LUCHT_BUITEN: u8 = 2;
/// Ingesloten holte, met lambda_eq gevuld.
pub const LUCHT_HOLTE: u8 = 3;
/// Afgesloten opening (kozijn niet meegerekend).
pub const LUCHT_OPENING: u8 = 4;
/// Niet te classificeren (deels in een ruimte).
pub const LUCHT_ONBEPAALD: u8 = 5;
/// Kier, gesloten met het buurmateriaal.
pub const LUCHT_KIER: u8 = 6;

/// Randklassen; de aanroeper levert per klasse omgeving en Rs.
pub const RAND_BINNEN_WAND: u8 = 0;
/// Binnenlucht boven het materiaal (vloeroppervlak, warmtestroom omlaag).
pub const RAND_BINNEN_VLOER: u8 = 1;
/// Binnenlucht onder het materiaal (plafond, warmtestroom omhoog).
pub const RAND_BINNEN_PLAFOND: u8 = 2;
pub const RAND_BUITEN_WAND: u8 = 3;
/// Buitenlucht boven het materiaal (dak).
pub const RAND_BUITEN_BOVEN: u8 = 4;
/// Buitenlucht onder het materiaal (vloer boven buiten).
pub const RAND_BUITEN_ONDER: u8 = 5;
pub const RAND_KLASSEN: usize = 6;
pub const RAND_NAMEN: [&str; RAND_KLASSEN] = [
    "binnen_wand",
    "binnen_vloer",
    "binnen_plafond",
    "buiten_wand",
    "buiten_boven",
    "buiten_onder",
];

/// Celzijde op de omtrek met een randklasse (zijde als in `berekening.rs`:
/// as = zijde / 2, even = lage kant).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
pub struct Randvlak {
    pub cel: u32,
    pub zijde: u8,
    pub rand: u8,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct LaagVerslag {
    pub naam: String,
    pub dikte: f64,
    pub materiaal: Option<usize>,
    pub cellen: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct ElementVerslag {
    pub index: usize,
    pub id: String,
    pub naam: String,
    pub soort: IfcSoort,
    pub cellen: usize,
    /// Cellen aan een kleiner element verloren.
    pub overlap_verloren: usize,
    /// Volume uit de driehoeken (divergentiestelling) [mm3].
    pub mesh_volume: f64,
    /// Volume van de toegekende cellen [mm3] (binnen de kubus).
    pub cel_volume: f64,
    /// Ligt het element helemaal in de kubus (dan is cel_volume met mesh_volume te vergelijken)?
    pub geheel_in_kubus: bool,
    /// Elke ribbe wordt door precies twee driehoeken gedeeld.
    pub mesh_gesloten: bool,
    pub qto_volume: Option<f64>,
    /// Welke controles er liepen.
    pub controles: Vec<String>,
    /// Dikte-as en richting van de lagen, van buiten naar binnen, zoals toegepast.
    pub lagen_as: Option<u8>,
    pub lage_kant_eerst: Option<bool>,
    /// Van buiten (eerste) naar binnen (laatste), met het aantal cellen.
    pub lagen: Vec<LaagVerslag>,
    /// Maat van de mesh langs de dikte-as [mm].
    pub mesh_dikte: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct LuchtgebiedVerslag {
    pub klasse: u8,
    pub cellen: usize,
    pub in_ruimte: usize,
    pub raakt_rand: bool,
    pub min: [f64; 3],
    pub max: [f64; 3],
    pub lambda_eq: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct MateriaalVerslag {
    pub naam: String,
    pub lambda: Option<f64>,
    pub cellen: usize,
}

/// Gevuld rooster met alles wat het scherm en de berekening nodig hebben.
#[derive(Debug, Clone, PartialEq)]
pub struct IfcRooster {
    pub rooster: Rooster,
    /// Per cel de elementindex, -1 = geen.
    pub cel_element: Vec<i32>,
    /// Per cel de materiaalindex (in `materialen` van het verslag), -1 = geen.
    pub cel_materiaal: Vec<i32>,
    /// Per cel de luchtklasse (`LUCHT_*`).
    pub cel_lucht: Vec<u8>,
    pub vlakken: Vec<Randvlak>,
    pub elementen: Vec<ElementVerslag>,
    pub luchtgebieden: Vec<LuchtgebiedVerslag>,
    /// Materialen uit de invoer, aangevuld met holtes (lambda_eq) en kieren.
    pub materialen: Vec<MateriaalVerslag>,
    pub bevindingen: Vec<Bevinding>,
}

/// Alles van [`IfcRooster`] behalve de celvelden; voor JSON naar het scherm.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct IfcVerslag {
    pub x: Vec<f64>,
    pub y: Vec<f64>,
    pub z: Vec<f64>,
    pub cellen_totaal: usize,
    pub cellen_materiaal: usize,
    pub randvlakken: usize,
    /// Randvlakken per randklasse (index `RAND_*`).
    pub randvlakken_per_klasse: Vec<usize>,
    pub blokkerend: bool,
    pub elementen: Vec<ElementVerslag>,
    pub luchtgebieden: Vec<LuchtgebiedVerslag>,
    pub materialen: Vec<MateriaalVerslag>,
    pub bevindingen: Vec<Bevinding>,
}

impl IfcRooster {
    pub fn blokkerend(&self) -> bool {
        self.bevindingen
            .iter()
            .any(|b| b.ernst == Ernst::Blokkerend)
    }

    pub fn verslag(&self) -> IfcVerslag {
        let mut per_klasse = vec![0usize; RAND_KLASSEN];
        for f in &self.vlakken {
            if let Some(n) = per_klasse.get_mut(f.rand as usize) {
                *n += 1;
            }
        }
        IfcVerslag {
            x: self.rooster.x.clone(),
            y: self.rooster.y.clone(),
            z: self.rooster.z.clone(),
            cellen_totaal: self.rooster.lambda.len(),
            cellen_materiaal: self.rooster.lambda.iter().filter(|l| **l > 0.0).count(),
            randvlakken: self.vlakken.len(),
            randvlakken_per_klasse: per_klasse,
            blokkerend: self.blokkerend(),
            elementen: self.elementen.clone(),
            luchtgebieden: self.luchtgebieden.clone(),
            materialen: self.materialen.clone(),
            bevindingen: self.bevindingen.clone(),
        }
    }
}

fn fout(tekst: impl Into<String>) -> Fout {
    Fout::Invoer(tekst.into())
}

/// Tabel F.1 van NTA 8800:2025+C1:2026 bijlage F (normatief), pagina 815
/// (corpus kennis-v2, nen/nta-8800__bijlage-f-i--f.md): warmteweerstand
/// [m2·K/W] van niet-geventileerde luchtlagen en buisvormige holten in
/// constructieonderdelen met U < 1,0 W/(m2·K). Rijen: d [mm]; kolommen: d/b =
/// 10, 5, 3, 2, 1, 0,5, 0,3, <= 0,1. De laatste rij geldt voor 25 tot 500 mm.
const F1_D: [f64; 6] = [2.0, 5.0, 7.0, 10.0, 15.0, 25.0];
const F1_DB: [f64; 8] = [10.0, 5.0, 3.0, 2.0, 1.0, 0.5, 0.3, 0.1];
const F1_R: [[f64; 8]; 6] = [
    [0.07, 0.07, 0.07, 0.07, 0.06, 0.06, 0.06, 0.06],
    [0.14, 0.14, 0.13, 0.13, 0.13, 0.12, 0.12, 0.11],
    [0.17, 0.17, 0.17, 0.16, 0.15, 0.14, 0.14, 0.13],
    [0.21, 0.21, 0.20, 0.20, 0.18, 0.17, 0.16, 0.15],
    [0.26, 0.25, 0.24, 0.24, 0.22, 0.20, 0.19, 0.17],
    [0.29, 0.28, 0.27, 0.26, 0.24, 0.22, 0.20, 0.18],
];
/// Boven deze maat is een luchtruimte een vertrek (opmerking 2 bij tabel F.1).
pub const HOLTE_MAX_MM: f64 = 500.0;

/// Warmteweerstand uit tabel F.1, lineair geinterpoleerd in d en in d/b;
/// buiten de tabel de dichtstbijzijnde waarde. `None` voor d >= 500 mm.
pub fn weerstand_f1(d_mm: f64, b_mm: f64) -> Option<f64> {
    if d_mm <= 0.0 || b_mm <= 0.0 || d_mm.is_nan() || b_mm.is_nan() || d_mm >= HOLTE_MAX_MM {
        return None;
    }
    let db = d_mm / b_mm;
    // kolom: d/b daalt in de tabel
    let kol = |rij: &[f64; 8]| -> f64 {
        if db >= F1_DB[0] {
            return rij[0];
        }
        if db <= F1_DB[7] {
            return rij[7];
        }
        for c in 0..7 {
            if db <= F1_DB[c] && db >= F1_DB[c + 1] {
                let f = (F1_DB[c] - db) / (F1_DB[c] - F1_DB[c + 1]);
                return rij[c] + f * (rij[c + 1] - rij[c]);
            }
        }
        rij[7]
    };
    if d_mm <= F1_D[0] {
        return Some(kol(&F1_R[0]));
    }
    if d_mm >= F1_D[5] {
        return Some(kol(&F1_R[5]));
    }
    for r in 0..5 {
        if d_mm >= F1_D[r] && d_mm <= F1_D[r + 1] {
            let f = (d_mm - F1_D[r]) / (F1_D[r + 1] - F1_D[r]);
            return Some(kol(&F1_R[r]) + f * (kol(&F1_R[r + 1]) - kol(&F1_R[r])));
        }
    }
    Some(kol(&F1_R[5]))
}

/// Equivalente warmtegeleidingscoefficient van een holte: d / R(d, d/b) met d de
/// kleinste maat (richting van de warmtestroom) en b de kleinste van de andere
/// twee: de breedte van de holte haaks op de warmtestroom in de doorsnede
/// (figuur F.1); bij een buisvormige holte is dat de dwarsmaat, niet de lengte.
/// Aannamen: horizontale warmtestroom (opmerking 2 bij tabel F.1) en U < 1,0
/// W/(m2·K); voor U > 1,0 gelden de tabellen F.2 en F.3, die hier niet zijn
/// opgenomen.
pub fn lambda_eq_holte(maten_mm: [f64; 3]) -> Option<f64> {
    let mut m = maten_mm;
    m.sort_by(f64::total_cmp);
    let (d, b) = (m[0], m[1]);
    weerstand_f1(d, b).map(|r| d / 1000.0 / r)
}

// --------------------------------------------------------------------- hulpjes

#[derive(Clone, Copy)]
struct Doos {
    min: [f64; 3],
    max: [f64; 3],
}

impl Doos {
    fn van(posities: &[f64]) -> Option<Self> {
        if posities.len() < 3 {
            return None;
        }
        let mut min = [f64::INFINITY; 3];
        let mut max = [f64::NEG_INFINITY; 3];
        for p in posities.as_chunks::<3>().0 {
            for a in 0..3 {
                min[a] = min[a].min(p[a]);
                max[a] = max[a].max(p[a]);
            }
        }
        Some(Self { min, max })
    }
    fn snijdt(&self, b: &Doos) -> bool {
        (0..3).all(|a| {
            self.min[a] < b.max[a] - MAAT_TOLERANTIE && self.max[a] > b.min[a] + MAAT_TOLERANTIE
        })
    }
    fn omvat(&self, b: &Doos) -> bool {
        (0..3).all(|a| {
            self.min[a] <= b.min[a] + MAAT_TOLERANTIE && self.max[a] >= b.max[a] - MAAT_TOLERANTIE
        })
    }
    fn maten(&self) -> [f64; 3] {
        [
            self.max[0] - self.min[0],
            self.max[1] - self.min[1],
            self.max[2] - self.min[2],
        ]
    }
}

fn kruis(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
fn min3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn lengte(a: [f64; 3]) -> f64 {
    (a[0] * a[0] + a[1] * a[1] + a[2] * a[2]).sqrt()
}

/// Verschuiving van de straal zodat hij nooit precies over een ribbe of door een
/// hoekpunt loopt [mm]: kleiner dan elke celmaat, irrationele verhoudingen.
const EPS_X: f64 = 1e-4 * 0.236_067_977_499_79; // sqrt(5) - 2
const EPS_Y: f64 = 1e-4 * 0.414_213_562_373_095; // sqrt(2) - 1
const EPS_Z: f64 = 1e-4 * 0.732_050_807_568_877; // sqrt(3) - 1

/// Een driehoek staat loodrecht op een as als zijn hoekpunten op die as minder
/// dan dit verschillen [mm].
const VLAK_TOLERANTIE: f64 = 0.01;
/// Meer haakse vlakken per as dan dit geeft geen extra roosterlijnen (alleen de
/// omhullende): houdt het rooster klein bij fijn gefacetteerde meshes.
/// Buitengebied dunner dan dit en aan beide kanten door materiaal begrensd: verdacht als spouw.
const SPOUW_VERDACHT_MM: f64 = 500.0;
const MAX_VLAKGRENZEN: usize = 16;

struct Mesh<'a> {
    p: &'a [f64],
    idx: &'a [u32],
}

impl Mesh<'_> {
    fn punt(&self, i: u32) -> [f64; 3] {
        let o = i as usize * 3;
        [self.p[o], self.p[o + 1], self.p[o + 2]]
    }
    fn driehoeken(&self) -> usize {
        self.idx.len() / 3
    }
    fn driehoek(&self, t: usize) -> [[f64; 3]; 3] {
        [
            self.punt(self.idx[3 * t]),
            self.punt(self.idx[3 * t + 1]),
            self.punt(self.idx[3 * t + 2]),
        ]
    }
    /// Vlakken van de mesh die loodrecht op een as staan en in de kubus liggen:
    /// per as de coordinaten (op 0,5 mm samengevoegd). Geeft `None` voor een as
    /// met meer dan `MAX_VLAKGRENZEN` vlakken (gebogen of fijn gefacetteerde
    /// mesh): daar tellen alleen de omhullende en de laaggrenzen als roosterlijn,
    /// en `Err` draagt het aantal vlakken zodat de aanroeper dat kan melden.
    fn vlakgrenzen(&self, kubus: &Doos) -> [Result<Vec<f64>, usize>; 3] {
        let mut per_as: [Vec<f64>; 3] = [Vec::new(), Vec::new(), Vec::new()];
        for t in 0..self.driehoeken() {
            let [a, b, c] = self.driehoek(t);
            // Alleen driehoeken die de kubus raken: een vloer met veel sparingen
            // elders houdt zo zijn binnengrenzen hier.
            let raakt = (0..3).all(|k| {
                a[k].min(b[k]).min(c[k]) <= kubus.max[k] + MAAT_TOLERANTIE
                    && a[k].max(b[k]).max(c[k]) >= kubus.min[k] - MAAT_TOLERANTIE
            });
            if !raakt {
                continue;
            }
            for (as_, lijst) in per_as.iter_mut().enumerate() {
                let m = (a[as_] + b[as_] + c[as_]) / 3.0;
                if (a[as_] - b[as_]).abs() <= VLAK_TOLERANTIE
                    && (a[as_] - c[as_]).abs() <= VLAK_TOLERANTIE
                    && m > kubus.min[as_] + MAAT_TOLERANTIE
                    && m < kubus.max[as_] - MAAT_TOLERANTIE
                {
                    lijst.push(m);
                }
            }
        }
        per_as.map(|mut v| {
            v.sort_by(f64::total_cmp);
            let mut uit: Vec<f64> = Vec::new();
            for c in v {
                if let Some(l) = uit.last() {
                    if c - *l < 0.5 {
                        continue;
                    }
                }
                uit.push(c);
            }
            if uit.len() <= MAX_VLAKGRENZEN {
                Ok(uit)
            } else {
                Err(uit.len())
            }
        })
    }
    /// Volume via de divergentiestelling [mm3], absoluut.
    fn volume(&self) -> f64 {
        let mut v = 0.0;
        for t in 0..self.driehoeken() {
            let [a, b, c] = self.driehoek(t);
            let n = kruis(b, c);
            v += a[0] * n[0] + a[1] * n[1] + a[2] * n[2];
        }
        (v / 6.0).abs()
    }
    /// Gesloten: elke ribbe (na samenvoegen van hoekpunten op 0,01 mm) komt
    /// precies twee keer voor, in tegengestelde richting.
    fn gesloten(&self) -> bool {
        let mut knoop: HashMap<[i64; 3], u32> = HashMap::new();
        let mut nummer = |p: [f64; 3]| -> u32 {
            let k = [
                (p[0] * 100.0).round() as i64,
                (p[1] * 100.0).round() as i64,
                (p[2] * 100.0).round() as i64,
            ];
            let n = knoop.len() as u32;
            *knoop.entry(k).or_insert(n)
        };
        let mut ribben: HashMap<(u32, u32), i32> = HashMap::new();
        for t in 0..self.driehoeken() {
            let d = self.driehoek(t);
            let k = [nummer(d[0]), nummer(d[1]), nummer(d[2])];
            if k[0] == k[1] || k[1] == k[2] || k[0] == k[2] {
                continue;
            }
            for e in 0..3 {
                let (a, b) = (k[e], k[(e + 1) % 3]);
                let (sleutel, teken) = if a < b { ((a, b), 1) } else { ((b, a), -1) };
                *ribben.entry(sleutel).or_insert(0) += teken;
            }
        }
        !ribben.is_empty() && ribben.values().all(|v| *v == 0)
    }
    /// Grootste hoek [graden] van een vlak met een assenvlak, over driehoeken met
    /// oppervlak > 1 mm2 die de kubus raken; 0 als alles recht is.
    fn schuinste_hoek(&self, kubus: &Doos) -> (f64, Option<[f64; 3]>) {
        let mut ergste = 0.0_f64;
        let mut plaats = None;
        for t in 0..self.driehoeken() {
            let d = self.driehoek(t);
            let doos = Doos::van(&[d[0], d[1], d[2]].concat()).expect("drie punten");
            if !doos.snijdt(kubus) && !kubus.omvat(&doos) {
                continue;
            }
            let n = kruis(min3(d[1], d[0]), min3(d[2], d[0]));
            let l = lengte(n);
            if l < 2.0 {
                continue; // oppervlak <= 1 mm2
            }
            let grootste = n.iter().map(|c| c.abs() / l).fold(0.0, f64::max);
            let hoek = grootste.clamp(-1.0, 1.0).acos().to_degrees();
            if hoek > ergste {
                ergste = hoek;
                plaats = Some([
                    (d[0][0] + d[1][0] + d[2][0]) / 3.0,
                    (d[0][1] + d[1][1] + d[2][1]) / 3.0,
                    (d[0][2] + d[1][2] + d[2][2]) / 3.0,
                ]);
            }
        }
        (ergste, plaats)
    }
}

struct Grid<'a> {
    x: &'a [f64],
    y: &'a [f64],
    z: &'a [f64],
    nx: usize,
    ny: usize,
    nz: usize,
}

impl Grid<'_> {
    fn cel(&self, i: usize, j: usize, k: usize) -> usize {
        (k * self.ny + j) * self.nx + i
    }
    fn ijk(&self, cel: usize) -> (usize, usize, usize) {
        (
            cel % self.nx,
            (cel / self.nx) % self.ny,
            cel / (self.nx * self.ny),
        )
    }
    fn midden(&self, cel: usize) -> [f64; 3] {
        let (i, j, k) = self.ijk(cel);
        [
            (self.x[i] + self.x[i + 1]) / 2.0,
            (self.y[j] + self.y[j + 1]) / 2.0,
            (self.z[k] + self.z[k + 1]) / 2.0,
        ]
    }
    fn volume(&self, cel: usize) -> f64 {
        let (i, j, k) = self.ijk(cel);
        (self.x[i + 1] - self.x[i]) * (self.y[j + 1] - self.y[j]) * (self.z[k + 1] - self.z[k])
    }
    /// Indexbereik van cellen waarvan het midden in [lo, hi] ligt.
    fn bereik(l: &[f64], lo: f64, hi: f64) -> std::ops::Range<usize> {
        let n = l.len() - 1;
        let mut a = 0;
        while a < n && (l[a] + l[a + 1]) / 2.0 < lo {
            a += 1;
        }
        let mut b = a;
        while b < n && (l[b] + l[b + 1]) / 2.0 <= hi {
            b += 1;
        }
        a..b
    }
    fn buur(&self, cel: usize, zijde: u8) -> Option<usize> {
        let (i, j, k) = self.ijk(cel);
        Some(match zijde {
            0 if i > 0 => cel - 1,
            1 if i + 1 < self.nx => cel + 1,
            2 if j > 0 => cel - self.nx,
            3 if j + 1 < self.ny => cel + self.nx,
            4 if k > 0 => cel - self.nx * self.ny,
            5 if k + 1 < self.nz => cel + self.nx * self.ny,
            _ => return None,
        })
    }
}

/// Cellen (indices) waarvan het midden in de mesh ligt, per rij met een
/// straal langs +x. Telt met het teken van de doorsnijding (omwentelingsgetal),
/// zodat twee overlappende lichamen in een element geen gat geven; een rij
/// waarvan de som niet op nul uitkomt (mesh ter plaatse niet gesloten of
/// inconsistent georienteerd) valt terug op even/oneven.
fn cellen_in_mesh(mesh: &Mesh, doos: &Doos, g: &Grid, uit: &mut Vec<usize>) {
    let ry = Grid::bereik(g.y, doos.min[1], doos.max[1]);
    let rz = Grid::bereik(g.z, doos.min[2], doos.max[2]);
    let rx = Grid::bereik(g.x, doos.min[0], doos.max[0]);
    if ry.is_empty() || rz.is_empty() || rx.is_empty() {
        return;
    }
    // Driehoeken vooraf: (y-bereik, z-bereik) om rijen snel over te slaan.
    struct Tri {
        a: [f64; 3],
        e1: [f64; 3],
        e2: [f64; 3],
        ymin: f64,
        ymax: f64,
        zmin: f64,
        zmax: f64,
        det: f64,
    }
    let mut tris: Vec<Tri> = Vec::with_capacity(mesh.driehoeken());
    for t in 0..mesh.driehoeken() {
        let [a, b, c] = mesh.driehoek(t);
        let e1 = min3(b, a);
        let e2 = min3(c, a);
        // 2D-determinant in het (y, z)-vlak; 0 = evenwijdig aan de straal.
        let det = e1[1] * e2[2] - e1[2] * e2[1];
        if det.abs() < 1e-12 {
            continue;
        }
        tris.push(Tri {
            a,
            e1,
            e2,
            ymin: a[1].min(b[1]).min(c[1]),
            ymax: a[1].max(b[1]).max(c[1]),
            zmin: a[2].min(b[2]).min(c[2]),
            zmax: a[2].max(b[2]).max(c[2]),
            det,
        });
    }
    let mut snij: Vec<(f64, i32)> = Vec::new();
    for k in rz.clone() {
        let zc = (g.z[k] + g.z[k + 1]) / 2.0 + EPS_Z;
        for j in ry.clone() {
            let yc = (g.y[j] + g.y[j + 1]) / 2.0 + EPS_Y;
            snij.clear();
            for t in &tris {
                if yc < t.ymin || yc > t.ymax || zc < t.zmin || zc > t.zmax {
                    continue;
                }
                // Oplossen a + u*e1 + v*e2 = (x, yc, zc) in y en z.
                let py = yc - t.a[1];
                let pz = zc - t.a[2];
                let u = (py * t.e2[2] - pz * t.e2[1]) / t.det;
                let v = (t.e1[1] * pz - t.e1[2] * py) / t.det;
                if u < 0.0 || v < 0.0 || u + v > 1.0 {
                    continue;
                }
                // Normaal met -x-component: de straal gaat het lichaam in.
                let teken = if t.det < 0.0 { 1 } else { -1 };
                snij.push((t.a[0] + u * t.e1[0] + v * t.e2[0], teken));
            }
            if snij.len() < 2 {
                continue;
            }
            snij.sort_by(|a, b| a.0.total_cmp(&b.0));
            let gesloten = snij.iter().map(|s| s.1).sum::<i32>() == 0;
            let rij = g.cel(0, j, k);
            let mut tel = 0i32;
            let mut binnen = false;
            let mut s = 0usize;
            for i in rx.clone() {
                let xc = (g.x[i] + g.x[i + 1]) / 2.0 + EPS_X;
                while s < snij.len() && snij[s].0 < xc {
                    tel += snij[s].1;
                    binnen = !binnen;
                    s += 1;
                }
                let in_mesh = if gesloten { tel != 0 } else { binnen };
                if in_mesh {
                    uit.push(rij + i);
                }
            }
        }
    }
}

/// Dikte-as van een element zonder opgegeven as.
fn dikte_as(soort: IfcSoort, doos: &Doos) -> u8 {
    let m = doos.maten();
    match soort {
        IfcSoort::Vloer | IfcSoort::Dak => 2,
        _ => {
            if m[0] <= m[1] {
                0
            } else {
                1
            }
        }
    }
}

/// Bouwt het rooster uit IFC-elementen.
pub fn rooster_uit_ifc(inv: &IfcInvoer) -> Result<IfcRooster, Fout> {
    let kubus = Doos {
        min: inv.kubus_min,
        max: inv.kubus_max,
    };
    for a in 0..3 {
        if !kubus.min[a].is_finite()
            || !kubus.max[a].is_finite()
            || kubus.max[a] - kubus.min[a] < 1.0
        {
            return Err(fout("kubus: elke maat minstens 1 mm en eindig"));
        }
    }
    if inv.kier_mm < 0.0 || !inv.kier_mm.is_finite() {
        return Err(fout("kierdrempel moet 0 of groter zijn"));
    }
    for (i, m) in inv.materialen.iter().enumerate() {
        if let Some(l) = m.lambda {
            if !l.is_finite() || l <= 0.0 {
                return Err(fout(format!(
                    "materiaal {} ('{}'): lambda moet groter dan 0 zijn",
                    i + 1,
                    m.naam
                )));
            }
        }
    }
    let mut bevindingen: Vec<Bevinding> = Vec::new();

    // Elementen die de kubus raken, met omhullende en mesh.
    struct Actief {
        index: usize,
        doos: Doos,
        volume: f64,
        as_: Option<u8>,
        laaggrenzen: Vec<f64>,
        /// Haakse vlakken van de mesh per as (binnen de kubus), als extra roosterlijnen.
        vlakgrenzen: [Option<Vec<f64>>; 3],
    }
    let mut actief: Vec<Actief> = Vec::new();
    let mut verslagen: Vec<ElementVerslag> = Vec::new();
    for (ei, e) in inv.elementen.iter().enumerate() {
        if e.indices.len() % 3 != 0
            || e.indices
                .iter()
                .any(|i| (*i as usize) * 3 + 2 >= e.posities.len())
        {
            return Err(fout(format!(
                "element {} ('{}'): indices passen niet bij de posities",
                e.id, e.naam
            )));
        }
        if e.posities.iter().any(|v| !v.is_finite()) {
            return Err(fout(format!(
                "element {} ('{}'): geen geldig getal in de posities",
                e.id, e.naam
            )));
        }
        let Some(doos) = Doos::van(&e.posities) else {
            continue;
        };
        if !doos.snijdt(&kubus) {
            continue;
        }
        let mesh = Mesh {
            p: &e.posities,
            idx: &e.indices,
        };
        let mut verslag = ElementVerslag {
            index: ei,
            id: e.id.clone(),
            naam: e.naam.clone(),
            soort: e.soort,
            cellen: 0,
            overlap_verloren: 0,
            mesh_volume: mesh.volume(),
            cel_volume: 0.0,
            geheel_in_kubus: kubus.omvat(&doos),
            mesh_gesloten: mesh.gesloten(),
            qto_volume: e.qto_volume,
            controles: Vec::new(),
            lagen_as: None,
            lage_kant_eerst: None,
            lagen: Vec::new(),
            mesh_dikte: None,
        };
        let is_materiaal = !matches!(e.soort, IfcSoort::Ruimte | IfcSoort::OpeningGevuld);
        if e.uitgesloten {
            verslag
                .controles
                .push("weggelaten door de gebruiker".into());
            bevindingen.push(Bevinding {
                ernst: Ernst::Info,
                code: "element_weggelaten".into(),
                tekst: format!(
                    "Element '{}' is weggelaten; de ruimte ervan geldt als lucht.",
                    e.naam
                ),
                plaats: Some(midden_doos(&doos)),
                element: Some(ei),
                materiaal: None,
                waarde: None,
            });
            verslagen.push(verslag);
            continue;
        }
        if is_materiaal {
            // Rechte hoeken (versie 1).
            let (hoek, plaats) = mesh.schuinste_hoek(&kubus);
            if hoek > 0.5 {
                bevindingen.push(Bevinding {
                    ernst: Ernst::Blokkerend,
                    code: "schuin_vlak".into(),
                    tekst: format!(
                        "Element '{}' heeft een vlak onder {hoek:.1} graden met het assenstelsel; versie 1 rekent alleen rechte hoeken. Kies een ander punt of een kleinere kubus, of laat het element weg.",
                        e.naam
                    ),
                    plaats,
                    element: Some(ei),
                    materiaal: None,
                    waarde: Some(hoek),
                });
            }
            // Mesh-controles.
            verslag.controles.push("mesh gesloten".into());
            if !verslag.mesh_gesloten {
                bevindingen.push(Bevinding {
                    ernst: Ernst::Blokkerend,
                    code: "mesh_open".into(),
                    tekst: format!(
                        "Element '{}': de geometrie is niet gesloten (ribben zonder tweede vlak); de vulling kan fout zijn. Laat het element weg of herstel het model.",
                        e.naam
                    ),
                    plaats: Some(midden_doos(&doos)),
                    element: Some(ei),
                    materiaal: None,
                    waarde: None,
                });
            }
            if let Some(q) = e.qto_volume {
                verslag.controles.push("volume tegen Qto".into());
                if q > 0.0 && verslag.mesh_volume > 0.0 {
                    let afw = (verslag.mesh_volume - q).abs() / q;
                    if afw > inv.volume_fractie {
                        bevindingen.push(Bevinding {
                            ernst: Ernst::Waarschuwing,
                            code: "volume_wijkt_af".into(),
                            tekst: format!(
                                "Element '{}': volume uit de geometrie {:.4} m3 wijkt {:.1} % af van NetVolume {:.4} m3 in het IFC.",
                                e.naam,
                                verslag.mesh_volume * 1e-9,
                                afw * 100.0,
                                q * 1e-9
                            ),
                            plaats: Some(midden_doos(&doos)),
                            element: Some(ei),
                            materiaal: None,
                            waarde: Some(afw),
                        });
                    }
                }
            }
        }
        // Lagen: as, richting en grenzen.
        let mut as_ = None;
        let mut laaggrenzen = Vec::new();
        if is_materiaal {
            if let Some(ls) = &e.lagenset {
                let a = ls.as_index.unwrap_or_else(|| dikte_as(e.soort, &doos));
                if a > 2 {
                    return Err(fout(format!(
                        "element '{}': as_index moet 0, 1 of 2 zijn",
                        e.naam
                    )));
                }
                let a = a as usize;
                let dikte_mesh = doos.max[a] - doos.min[a];
                verslag.mesh_dikte = Some(dikte_mesh);
                let som: f64 = ls.lagen.iter().map(|l| l.dikte.max(0.0)).sum();
                verslag
                    .controles
                    .push("som laagdikten tegen meshdikte".into());
                if (som - dikte_mesh).abs() > inv.lagen_tolerantie_mm {
                    bevindingen.push(Bevinding {
                        ernst: Ernst::Waarschuwing,
                        code: "lagen_dikte_wijkt_af".into(),
                        tekst: format!(
                            "Element '{}': de lagen tellen op tot {som:.0} mm, de geometrie is {dikte_mesh:.0} mm dik langs de {}-as. Cellen buiten de lagen krijgen de laatste laag.",
                            e.naam,
                            ["x", "y", "z"][a]
                        ),
                        plaats: Some(midden_doos(&doos)),
                        element: Some(ei),
                        materiaal: None,
                        waarde: Some(som - dikte_mesh),
                    });
                }
                let lage_kant_eerst = ls.omgedraaid
                    ^ match ls.lage_kant_eerst {
                        Some(v) => v,
                        None => {
                            // Eerste laag aan de kant die het verst van het binnenpunt ligt.
                            let ref_ = inv
                                .binnenpunt
                                .map(|p| p[a])
                                .unwrap_or((kubus.min[a] + kubus.max[a]) / 2.0);
                            let midden = (doos.min[a] + doos.max[a]) / 2.0;
                            let lage = ref_ >= midden;
                            let volgorde: Vec<&str> =
                                ls.lagen.iter().map(|l| l.naam.as_str()).collect();
                            bevindingen.push(Bevinding {
                            ernst: Ernst::Info,
                            code: "laagrichting_afgeleid".into(),
                            tekst: format!(
                                "Element '{}': het IFC geeft geen laagrichting (geen IfcMaterialLayerSetUsage); afgeleid: eerste laag aan de {} {}-kant, van buiten naar binnen: {}.{}",
                                e.naam,
                                if lage ^ ls.omgedraaid { "lage" } else { "hoge" },
                                ["x", "y", "z"][a],
                                volgorde.join(" > "),
                                if ls.omgedraaid {
                                    " Door de gebruiker omgedraaid."
                                } else {
                                    " Draai om als dit niet klopt."
                                }
                            ),
                            plaats: Some(midden_doos(&doos)),
                            element: Some(ei),
                            materiaal: None,
                            waarde: None,
                        });
                            lage
                        }
                    };
                verslag.lagen_as = Some(a as u8);
                verslag.lage_kant_eerst = Some(lage_kant_eerst);
                let mut t = 0.0;
                for l in &ls.lagen {
                    t += l.dikte.max(0.0);
                    let c = if lage_kant_eerst {
                        doos.min[a] + t
                    } else {
                        doos.max[a] - t
                    };
                    if c > doos.min[a] + MAAT_TOLERANTIE && c < doos.max[a] - MAAT_TOLERANTIE {
                        laaggrenzen.push(c);
                    }
                    verslag.lagen.push(LaagVerslag {
                        naam: l.naam.clone(),
                        dikte: l.dikte,
                        materiaal: l.materiaal,
                        cellen: 0,
                    });
                }
                as_ = Some(a as u8);
            }
        }
        let vlakgrenzen = mesh.vlakgrenzen(&kubus);
        for (as_i, r) in vlakgrenzen.iter().enumerate() {
            if let Err(n) = r {
                bevindingen.push(Bevinding {
                    ernst: Ernst::Waarschuwing,
                    code: "vlakgrenzen_begrensd".into(),
                    tekst: format!(
                        "Element '{}' heeft {n} haakse vlakken loodrecht op {} in de kubus, meer dan {MAX_VLAKGRENZEN}: die binnengrenzen krijgen geen roosterlijn (alleen omhullende en laaggrenzen) en kunnen midden in een cel vallen. Verfijn het raster of vereenvoudig het element.",
                        e.naam,
                        ["x", "y", "z"][as_i]
                    ),
                    plaats: Some(midden_doos(&doos)),
                    element: Some(ei),
                    materiaal: None,
                    waarde: Some(*n as f64),
                });
            }
        }
        actief.push(Actief {
            index: ei,
            doos,
            volume: verslag.mesh_volume,
            as_,
            laaggrenzen,
            vlakgrenzen: vlakgrenzen.map(Result::ok),
        });
        verslagen.push(verslag);
    }

    // Roosterlijnen.
    let (x, y, z) = match &inv.lijnen {
        Some([lx, ly, lz]) => (lx.clone(), ly.clone(), lz.clone()),
        None => {
            let mut g = [
                vec![kubus.min[0], kubus.max[0]],
                vec![kubus.min[1], kubus.max[1]],
                vec![kubus.min[2], kubus.max[2]],
            ];
            for a in &actief {
                for (as_, lijst) in g.iter_mut().enumerate() {
                    for c in [a.doos.min[as_], a.doos.max[as_]] {
                        if c > kubus.min[as_] + MAAT_TOLERANTIE
                            && c < kubus.max[as_] - MAAT_TOLERANTIE
                        {
                            lijst.push(c);
                        }
                    }
                }
                if let Some(as_) = a.as_ {
                    for c in &a.laaggrenzen {
                        if *c > kubus.min[as_ as usize] + MAAT_TOLERANTIE
                            && *c < kubus.max[as_ as usize] - MAAT_TOLERANTIE
                        {
                            g[as_ as usize].push(*c);
                        }
                    }
                }
                // Haakse vlakken van niet-doosvormige elementen (L-vormige vloer,
                // sparing): anders valt zo'n binnengrens midden in een cel.
                for (as_, lijst) in g.iter_mut().enumerate() {
                    if let Some(vl) = &a.vlakgrenzen[as_] {
                        for c in vl {
                            if *c > kubus.min[as_] + MAAT_TOLERANTIE
                                && *c < kubus.max[as_] - MAAT_TOLERANTIE
                            {
                                lijst.push(*c);
                            }
                        }
                    }
                }
            }
            // Lijnen dichter dan 0,5 mm op elkaar samenvoegen (modelleerruis).
            let samen = |mut v: Vec<f64>| -> Vec<f64> {
                v = grenzen(v);
                let mut uit: Vec<f64> = Vec::with_capacity(v.len());
                for c in v {
                    if let Some(l) = uit.last() {
                        if c - *l < 0.5 {
                            continue;
                        }
                    }
                    uit.push(c);
                }
                uit
            };
            let [gx, gy, gz] = g.map(samen);
            // Schatting vooraf.
            let schat = |g: &[f64]| -> f64 {
                let lengte = g[g.len() - 1] - g[0];
                let grof = lengte / inv.raster.max_cel;
                let fijn = if inv.raster.groei <= 1.0 {
                    lengte / inv.raster.min_cel
                } else {
                    0.0
                };
                (grof.max(fijn) + g.len() as f64 * inv.raster.min_aantal.max(1) as f64).max(1.0)
            };
            let s = schat(&gx) * schat(&gy) * schat(&gz);
            if s > 4.0 * MAX_CELLEN as f64 {
                return Err(fout(format!(
                    "rooster te groot (schatting {s:.0} cellen, maximum {MAX_CELLEN}); neem een kleinere kubus of een grotere celmaat"
                )));
            }
            (
                lijnen(&gx, &inv.raster),
                lijnen(&gy, &inv.raster),
                lijnen(&gz, &inv.raster),
            )
        }
    };
    let (nx, ny, nz) = (x.len() - 1, y.len() - 1, z.len() - 1);
    if x.len() < 2 || y.len() < 2 || z.len() < 2 {
        return Err(fout("rooster: minstens twee lijnen per as"));
    }
    let aantal = nx
        .checked_mul(ny)
        .and_then(|n| n.checked_mul(nz))
        .unwrap_or(usize::MAX);
    if aantal > MAX_CELLEN {
        return Err(fout(format!(
            "rooster te groot ({} cellen, maximum {MAX_CELLEN}); neem een kleinere kubus of een grotere celmaat",
            nx as f64 * ny as f64 * nz as f64
        )));
    }
    let g = Grid {
        x: &x,
        y: &y,
        z: &z,
        nx,
        ny,
        nz,
    };

    let mut cel_element: Vec<i32> = vec![-1; aantal];
    let mut cel_materiaal: Vec<i32> = vec![-1; aantal];
    let mut cel_lucht: Vec<u8> = vec![LUCHT_MATERIAAL; aantal];
    let mut in_ruimte: Vec<bool> = vec![false; aantal];
    let mut opening: Vec<bool> = vec![false; aantal];
    let mut lambda: Vec<f64> = vec![0.0; aantal];
    let mut materialen: Vec<MateriaalVerslag> = inv
        .materialen
        .iter()
        .map(|m| MateriaalVerslag {
            naam: m.naam.clone(),
            lambda: m.lambda,
            cellen: 0,
        })
        .collect();
    let mut onbekend: HashMap<String, (usize, Option<usize>)> = HashMap::new();
    let mut cellen: Vec<usize> = Vec::new();

    // Ruimten en openingen eerst (maskers), dan materiaal van groot naar klein.
    let mut volgorde: Vec<usize> = (0..actief.len()).collect();
    volgorde.sort_by(|a, b| {
        let (ea, eb) = (
            &inv.elementen[actief[*a].index],
            &inv.elementen[actief[*b].index],
        );
        let rang = |s: IfcSoort| match s {
            IfcSoort::Ruimte => 0,
            IfcSoort::OpeningGevuld => 1,
            _ => 2,
        };
        rang(ea.soort)
            .cmp(&rang(eb.soort))
            .then(actief[*b].volume.total_cmp(&actief[*a].volume))
    });
    let mut overlap: HashMap<(usize, usize), usize> = HashMap::new();
    for ai in volgorde {
        let a = &actief[ai];
        let e = &inv.elementen[a.index];
        let mesh = Mesh {
            p: &e.posities,
            idx: &e.indices,
        };
        cellen.clear();
        cellen_in_mesh(&mesh, &a.doos, &g, &mut cellen);
        let vi = verslagen
            .iter()
            .position(|v| v.index == a.index)
            .expect("verslag");
        match e.soort {
            IfcSoort::Ruimte => {
                for &c in &cellen {
                    in_ruimte[c] = true;
                }
                verslagen[vi].cellen = cellen.len();
                continue;
            }
            IfcSoort::OpeningGevuld => {
                for &c in &cellen {
                    opening[c] = true;
                }
                verslagen[vi].cellen = cellen.len();
                if !cellen.is_empty() {
                    bevindingen.push(Bevinding {
                        ernst: Ernst::Info,
                        code: "kozijn_niet_meegerekend".into(),
                        tekst: format!(
                            "Opening '{}' met raam of deur ligt in de kubus: afgesloten als adiabatisch vlak aan de dagkant, het kozijn is niet meegerekend. De uitkomst is geen psi of chi van een kozijnaansluiting.",
                            e.naam
                        ),
                        plaats: Some(midden_doos(&a.doos)),
                        element: Some(a.index),
                        materiaal: None,
                        waarde: None,
                    });
                }
                continue;
            }
            _ => {}
        }
        let mut cel_volume = 0.0;
        for &c in &cellen {
            let vorige = cel_element[c];
            if vorige >= 0 {
                *overlap.entry((vorige as usize, a.index)).or_insert(0) += 1;
                let vv = verslagen
                    .iter()
                    .position(|v| v.index == vorige as usize)
                    .expect("verslag");
                verslagen[vv].overlap_verloren += 1;
                verslagen[vv].cellen -= 1;
                verslagen[vv].cel_volume -= g.volume(c);
                if cel_materiaal[c] >= 0 {
                    materialen[cel_materiaal[c] as usize].cellen -= 1;
                }
            }
            cel_element[c] = a.index as i32;
            cel_volume += g.volume(c);
            // Materiaal van deze cel.
            let mat: Option<usize> = match (&e.lagenset, a.as_) {
                (Some(ls), Some(as_)) if !ls.lagen.is_empty() => {
                    let li = laag_index(
                        ls,
                        verslagen[vi].lage_kant_eerst == Some(true),
                        &a.doos,
                        as_,
                        g.midden(c),
                    );
                    ls.lagen[li].materiaal
                }
                (Some(_), _) => None,
                _ => e.materiaal,
            };
            match mat.and_then(|m| inv.materialen.get(m).map(|x| (m, x))) {
                Some((m, x)) => {
                    cel_materiaal[c] = m as i32;
                    materialen[m].cellen += 1;
                    lambda[c] = x.lambda.unwrap_or(1.0);
                    if x.lambda.is_none() {
                        let ent = onbekend.entry(x.naam.clone()).or_insert((0, Some(a.index)));
                        ent.0 += 1;
                    }
                }
                None => {
                    lambda[c] = 1.0;
                    let naam = format!("(geen materiaal: {})", e.naam);
                    let ent = onbekend.entry(naam).or_insert((0, Some(a.index)));
                    ent.0 += 1;
                }
            }
        }
        verslagen[vi].cellen = cellen.len();
        verslagen[vi].cel_volume = cel_volume;
    }
    // Cellen per laag, na de overlapregel.
    for (c, &ei) in cel_element.iter().enumerate() {
        if ei < 0 {
            continue;
        }
        let Some(a) = actief.iter().find(|a| a.index == ei as usize) else {
            continue;
        };
        let Some(as_) = a.as_ else { continue };
        let Some(ls) = &inv.elementen[a.index].lagenset else {
            continue;
        };
        if ls.lagen.is_empty() {
            continue;
        }
        let vi = verslagen
            .iter()
            .position(|v| v.index == a.index)
            .expect("verslag");
        let li = laag_index(
            ls,
            verslagen[vi].lage_kant_eerst == Some(true),
            &a.doos,
            as_,
            g.midden(c),
        );
        verslagen[vi].lagen[li].cellen += 1;
    }
    for (naam, (n, el)) in onbekend {
        let plaats = el
            .and_then(|i| actief.iter().find(|a| a.index == i))
            .map(|a| midden_doos(&a.doos));
        bevindingen.push(Bevinding {
            ernst: Ernst::Blokkerend,
            code: "onbekend_materiaal".into(),
            tekst: format!("Materiaal '{naam}' heeft geen lambda ({n} cellen); kies een materiaal uit de database of vul een lambda in."),
            plaats,
            element: el,
            materiaal: Some(naam),
            waarde: Some(n as f64),
        });
    }
    // Overlap per paar.
    let mut paren: Vec<_> = overlap.into_iter().collect();
    paren.sort_by_key(|((a, b), _)| (*a, *b));
    for ((groot, klein), n) in paren {
        let vk = verslagen
            .iter()
            .find(|v| v.index == klein)
            .expect("verslag");
        let vg = verslagen
            .iter()
            .find(|v| v.index == groot)
            .expect("verslag");
        let totaal_groot = vg.cellen + vg.overlap_verloren;
        let fractie = if totaal_groot > 0 {
            n as f64 / totaal_groot as f64
        } else {
            0.0
        };
        let plaats = actief
            .iter()
            .find(|a| a.index == klein)
            .map(|a| midden_doos(&a.doos));
        bevindingen.push(Bevinding {
            ernst: if fractie > inv.overlap_fractie {
                Ernst::Waarschuwing
            } else {
                Ernst::Info
            },
            code: "overlap".into(),
            tekst: format!(
                "'{}' en '{}' overlappen in {n} cellen ({:.1} % van '{}'); het kleinste element wint.",
                vg.naam,
                vk.naam,
                fractie * 100.0,
                vg.naam
            ),
            plaats,
            element: Some(klein),
            materiaal: None,
            waarde: Some(fractie),
        });
    }
    // Volume van de cellen tegen de mesh (alleen elementen geheel in de kubus).
    for v in verslagen.iter_mut() {
        if !matches!(v.soort, IfcSoort::Ruimte | IfcSoort::OpeningGevuld)
            && v.geheel_in_kubus
            && v.mesh_volume > 0.0
            && v.overlap_verloren == 0
        {
            v.controles.push("celvolume tegen meshvolume".into());
            let nominaal = v.cel_volume;
            let afw = (nominaal - v.mesh_volume).abs() / v.mesh_volume;
            // Celfout: een rooster met celmaat h benadert een blok tot op de halve cel per vlak.
            if afw > 0.10 {
                bevindingen.push(Bevinding {
                    ernst: Ernst::Waarschuwing,
                    code: "celvolume_wijkt_af".into(),
                    tekst: format!(
                        "Element '{}': de cellen beslaan {:.4} m3 tegen {:.4} m3 uit de geometrie ({:.0} % verschil); het rooster volgt de vorm hier slecht.",
                        v.naam,
                        nominaal * 1e-9,
                        v.mesh_volume * 1e-9,
                        afw * 100.0
                    ),
                    plaats: None,
                    element: Some(v.index),
                    materiaal: None,
                    waarde: Some(afw),
                });
            }
        }
        if v.controles.is_empty() && !matches!(v.soort, IfcSoort::Ruimte | IfcSoort::OpeningGevuld)
        {
            bevindingen.push(Bevinding {
                ernst: Ernst::Waarschuwing,
                code: "geen_controle".into(),
                tekst: format!(
                    "Element '{}': geen enkele geometriecontrole kon worden uitgevoerd.",
                    v.naam
                ),
                plaats: None,
                element: Some(v.index),
                materiaal: None,
                waarde: None,
            });
        }
    }

    // Kieren: een loop van luchtcellen langs een as, aan beide kanten begrensd
    // door materiaal en niet dikker dan de drempel, wordt gesloten met het
    // materiaal dat er het meest aan grenst. Dit gaat voor de gebiedsindeling,
    // omdat een kier tussen twee wanden anders binnen en buiten verbindt.
    let mut kier: Vec<bool> = vec![false; aantal];
    if inv.kier_mm > 0.0 {
        let lijnen = [&x, &y, &z];
        let n = [nx, ny, nz];
        for as_ in 0..3 {
            let (a1, a2) = ((as_ + 1) % 3, (as_ + 2) % 3);
            for p in 0..n[a1] {
                for q in 0..n[a2] {
                    let mut ijk = [0usize; 3];
                    ijk[a1] = p;
                    ijk[a2] = q;
                    let cel_op = |i: usize, ijk: &mut [usize; 3]| {
                        ijk[as_] = i;
                        g.cel(ijk[0], ijk[1], ijk[2])
                    };
                    let mut i = 0;
                    while i < n[as_] {
                        let c = cel_op(i, &mut ijk);
                        if cel_element[c] >= 0 || opening[c] {
                            i += 1;
                            continue;
                        }
                        let start = i;
                        while i < n[as_] {
                            let cc = cel_op(i, &mut ijk);
                            if cel_element[cc] >= 0 || opening[cc] {
                                break;
                            }
                            i += 1;
                        }
                        let einde = i;
                        if start > 0 && einde < n[as_] {
                            let cb = cel_op(start - 1, &mut ijk);
                            let ce = cel_op(einde, &mut ijk);
                            let dikte = lijnen[as_][einde] - lijnen[as_][start];
                            if cel_element[cb] >= 0
                                && cel_element[ce] >= 0
                                && dikte <= inv.kier_mm + MAAT_TOLERANTIE
                            {
                                for r in start..einde {
                                    kier[cel_op(r, &mut ijk)] = true;
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    let mut gebied: Vec<i32> = vec![-1; aantal];
    let mut stapel: Vec<usize> = Vec::new();
    let mut leden: Vec<usize> = Vec::new();
    {
        // Kiergebieden krijgen nummers vanaf -2 in `gebied` (-1 = nog vrij).
        let mut kier_nr = -1;
        for start in 0..aantal {
            if !kier[start] || gebied[start] != -1 {
                continue;
            }
            kier_nr -= 1;
            stapel.clear();
            leden.clear();
            stapel.push(start);
            gebied[start] = kier_nr;
            let mut min = [f64::INFINITY; 3];
            let mut max = [f64::NEG_INFINITY; 3];
            let mut tel: HashMap<i32, usize> = HashMap::new();
            while let Some(c) = stapel.pop() {
                leden.push(c);
                let (i, j, k) = g.ijk(c);
                min[0] = min[0].min(x[i]);
                min[1] = min[1].min(y[j]);
                min[2] = min[2].min(z[k]);
                max[0] = max[0].max(x[i + 1]);
                max[1] = max[1].max(y[j + 1]);
                max[2] = max[2].max(z[k + 1]);
                for zijde in 0..6u8 {
                    if let Some(b) = g.buur(c, zijde) {
                        if kier[b] {
                            if gebied[b] == -1 {
                                gebied[b] = kier_nr;
                                stapel.push(b);
                            }
                        } else if cel_materiaal[b] >= 0 {
                            *tel.entry(cel_materiaal[b]).or_insert(0) += 1;
                        }
                    }
                }
            }
            let n = leden.len();
            let maten = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
            let centrum = [
                (min[0] + max[0]) / 2.0,
                (min[1] + max[1]) / 2.0,
                (min[2] + max[2]) / 2.0,
            ];
            let dunste = maten.iter().cloned().fold(f64::INFINITY, f64::min);
            match tel
                .into_iter()
                .max_by_key(|(m, n)| (*n, -*m))
                .map(|(m, _)| m)
            {
                Some(m) => {
                    let l = lambda_van(&inv.materialen, m as usize);
                    for &c in &leden {
                        lambda[c] = l;
                        cel_materiaal[c] = m;
                        cel_lucht[c] = LUCHT_KIER;
                    }
                    materialen[m as usize].cellen += n;
                    bevindingen.push(Bevinding {
                        ernst: Ernst::Info,
                        code: "kier_gesloten".into(),
                        tekst: format!(
                            "Kier van {dunste:.1} mm ({n} cellen, {:.0} x {:.0} x {:.0} mm) gesloten met '{}' (drempel {} mm).",
                            maten[0], maten[1], maten[2], inv.materialen[m as usize].naam, inv.kier_mm
                        ),
                        plaats: Some(centrum),
                        element: None,
                        materiaal: None,
                        waarde: Some(dunste),
                    });
                }
                None => {
                    for &c in &leden {
                        kier[c] = false;
                        gebied[c] = -1;
                    }
                }
            }
        }
    }

    // Luchtgebieden.
    let mut luchtgebieden: Vec<LuchtgebiedVerslag> = Vec::new();
    let mut buiten_gebieden: Vec<([f64; 3], [f64; 3], usize, bool)> = Vec::new();
    for start in 0..aantal {
        if cel_element[start] >= 0 || gebied[start] >= 0 || opening[start] || kier[start] {
            continue;
        }
        let nr = luchtgebieden.len() as i32;
        stapel.clear();
        leden.clear();
        stapel.push(start);
        gebied[start] = nr;
        let mut n_ruimte = 0;
        let mut raakt = false;
        // Rand geraakt door een cel buiten een ruimte: dan kan het gebied doorlopen naar buiten.
        let mut raakt_buiten_ruimte = false;
        let mut vol_ruimte = 0.0;
        let mut vol = 0.0;
        let mut min = [f64::INFINITY; 3];
        let mut max = [f64::NEG_INFINITY; 3];
        while let Some(c) = stapel.pop() {
            leden.push(c);
            let (i, j, k) = g.ijk(c);
            let v = (x[i + 1] - x[i]) * (y[j + 1] - y[j]) * (z[k + 1] - z[k]);
            vol += v;
            if in_ruimte[c] {
                n_ruimte += 1;
                vol_ruimte += v;
            }
            let op_rand = i == 0 || j == 0 || k == 0 || i + 1 == nx || j + 1 == ny || k + 1 == nz;
            if op_rand {
                raakt = true;
                if !in_ruimte[c] {
                    raakt_buiten_ruimte = true;
                }
            }
            min[0] = min[0].min(x[i]);
            min[1] = min[1].min(y[j]);
            min[2] = min[2].min(z[k]);
            max[0] = max[0].max(x[i + 1]);
            max[1] = max[1].max(y[j + 1]);
            max[2] = max[2].max(z[k + 1]);
            for zijde in 0..6u8 {
                if let Some(b) = g.buur(c, zijde) {
                    if cel_element[b] < 0 && gebied[b] < 0 && !opening[b] && !kier[b] {
                        gebied[b] = nr;
                        stapel.push(b);
                    }
                }
            }
        }
        let n = leden.len();
        // Aandeel in een ruimte op volume, niet op celaantal: fijne cellen bij een
        // gat wegen anders zwaarder dan de grove cellen in het vertrek.
        let fractie = if vol > 0.0 { vol_ruimte / vol } else { 0.0 };
        let maten = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
        let centrum = [
            (min[0] + max[0]) / 2.0,
            (min[1] + max[1]) / 2.0,
            (min[2] + max[2]) / 2.0,
        ];
        let mut lambda_eq = None;
        let klasse = if fractie >= 0.9 {
            LUCHT_BINNEN
        } else if fractie <= 0.1 && raakt {
            LUCHT_BUITEN
        } else if fractie <= 0.1 {
            let dunste = maten.iter().cloned().fold(f64::INFINITY, f64::min);
            if dunste <= inv.kier_mm + MAAT_TOLERANTIE {
                LUCHT_KIER
            } else {
                LUCHT_HOLTE
            }
        } else {
            LUCHT_ONBEPAALD
        };
        match klasse {
            LUCHT_KIER => {
                // Sluiten met het materiaal dat het vaakst aan het gebied grenst.
                let mut tel: HashMap<i32, usize> = HashMap::new();
                for &c in &leden {
                    for zijde in 0..6u8 {
                        if let Some(b) = g.buur(c, zijde) {
                            if cel_materiaal[b] >= 0 {
                                *tel.entry(cel_materiaal[b]).or_insert(0) += 1;
                            }
                        }
                    }
                }
                let keuze = tel
                    .into_iter()
                    .max_by_key(|(m, n)| (*n, -*m))
                    .map(|(m, _)| m);
                match keuze {
                    Some(m) if m >= 0 => {
                        let l = lambda_van(&inv.materialen, m as usize);
                        for &c in &leden {
                            lambda[c] = l;
                            cel_materiaal[c] = m;
                            cel_lucht[c] = LUCHT_KIER;
                        }
                        materialen[m as usize].cellen += n;
                        let dunste = maten.iter().cloned().fold(f64::INFINITY, f64::min);
                        bevindingen.push(Bevinding {
                            ernst: Ernst::Info,
                            code: "kier_gesloten".into(),
                            tekst: format!(
                                "Kier van {dunste:.1} mm ({n} cellen, {:.0} x {:.0} x {:.0} mm) gesloten met '{}' (drempel {} mm).",
                                maten[0], maten[1], maten[2], inv.materialen[m as usize].naam, inv.kier_mm
                            ),
                            plaats: Some(centrum),
                            element: None,
                            materiaal: None,
                            waarde: Some(dunste),
                        });
                    }
                    _ => {
                        for &c in &leden {
                            cel_lucht[c] = LUCHT_ONBEPAALD;
                        }
                        bevindingen.push(Bevinding {
                            ernst: Ernst::Blokkerend,
                            code: "kier_zonder_buur".into(),
                            tekst: format!(
                                "Kier ({n} cellen) zonder aangrenzend materiaal; niet te sluiten."
                            ),
                            plaats: Some(centrum),
                            element: None,
                            materiaal: None,
                            waarde: None,
                        });
                    }
                }
            }
            LUCHT_HOLTE => match lambda_eq_holte(maten) {
                Some(leq) => {
                    lambda_eq = Some(leq);
                    let mi = materialen.len() as i32;
                    materialen.push(MateriaalVerslag {
                        naam: format!(
                            "holte lambda_eq (bijlage F, tabel F.1) {:.0}x{:.0}x{:.0} mm",
                            maten[0], maten[1], maten[2]
                        ),
                        lambda: Some(leq),
                        cellen: n,
                    });
                    for &c in &leden {
                        lambda[c] = leq;
                        cel_materiaal[c] = mi;
                        cel_lucht[c] = LUCHT_HOLTE;
                    }
                    let mut m = maten;
                    m.sort_by(f64::total_cmp);
                    bevindingen.push(Bevinding {
                        ernst: Ernst::Info,
                        code: "holte_lambda_eq".into(),
                        tekst: format!(
                            "Ingesloten holte van {:.0} x {:.0} x {:.0} mm ({n} cellen): lambda_eq {leq:.3} W/(m.K) uit NTA 8800:2025+C1:2026 bijlage F tabel F.1 (d = {:.0} mm, d/b = {:.2} met b de kleinste maat haaks op de warmtestroom; aannamen: horizontale warmtestroom, U < 1,0 W/(m2.K), niet geventileerd).",
                            maten[0], maten[1], maten[2], m[0], m[0] / m[1]
                        ),
                        plaats: Some(centrum),
                        element: None,
                        materiaal: None,
                        waarde: Some(leq),
                    });
                }
                None => {
                    for &c in &leden {
                        cel_lucht[c] = LUCHT_ONBEPAALD;
                    }
                    bevindingen.push(Bevinding {
                        ernst: Ernst::Blokkerend,
                        code: "luchtruimte_te_groot".into(),
                        tekst: format!(
                            "Ingesloten luchtruimte van {:.0} x {:.0} x {:.0} mm ({n} cellen) is groter dan {HOLTE_MAX_MM:.0} mm en geldt als vertrek (NTA 8800 bijlage F, opmerking bij tabel F.1), maar ligt in geen IfcSpace.",
                            maten[0], maten[1], maten[2]
                        ),
                        plaats: Some(centrum),
                        element: None,
                        materiaal: None,
                        waarde: None,
                    });
                }
            },
            LUCHT_ONBEPAALD => {
                for &c in &leden {
                    cel_lucht[c] = LUCHT_ONBEPAALD;
                }
                bevindingen.push(Bevinding {
                    ernst: Ernst::Blokkerend,
                    code: "luchtpad".into(),
                    tekst: format!(
                        "Luchtgebied van {n} cellen ligt voor {:.0} % in een ruimte en raakt {}: mogelijk een luchtpad van binnen naar buiten (gat zonder raam of deur, kier breder dan {} mm) of een ontbrekende IfcSpace. Pas de kubus aan of herstel het model.",
                        fractie * 100.0,
                        if raakt { "de kubusrand" } else { "de kubusrand niet" },
                        inv.kier_mm
                    ),
                    plaats: Some(centrum),
                    element: None,
                    materiaal: None,
                    waarde: Some(fractie),
                });
            }
            LUCHT_BUITEN => {
                for &c in &leden {
                    cel_lucht[c] = LUCHT_BUITEN;
                }
                // Dunner dan 500 mm en in die richting aan beide kanten begrensd
                // binnen de kubus (niet door de kubusrand): dat lijkt op een
                // spouw of niet-gemodelleerde ruimte die de kubusrand toevallig
                // raakt, geen buitenlucht.
                let dunste_as = (0..3)
                    .min_by(|a, b| maten[*a].total_cmp(&maten[*b]))
                    .unwrap_or(0);
                let tussen_materiaal = maten[dunste_as] < SPOUW_VERDACHT_MM
                    && min[dunste_as] > kubus.min[dunste_as] + MAAT_TOLERANTIE
                    && max[dunste_as] < kubus.max[dunste_as] - MAAT_TOLERANTIE;
                buiten_gebieden.push((centrum, maten, n, tussen_materiaal));
            }
            LUCHT_BINNEN if raakt_buiten_ruimte => {
                for &c in &leden {
                    cel_lucht[c] = LUCHT_BINNEN;
                }
                bevindingen.push(Bevinding {
                    ernst: Ernst::Waarschuwing,
                    code: "binnenlucht_raakt_rand".into(),
                    tekst: format!(
                        "Binnenluchtgebied van {n} cellen ({:.0} % van het volume in een ruimte) raakt de kubusrand met cellen buiten de IfcSpace: mogelijk loopt het via een gat of kier door naar buiten. Controleer de plaats; maak de kubus zo nodig groter.",
                        fractie * 100.0
                    ),
                    plaats: Some(centrum),
                    element: None,
                    materiaal: None,
                    waarde: Some(fractie),
                });
            }
            k => {
                for &c in &leden {
                    cel_lucht[c] = k;
                }
            }
        }
        luchtgebieden.push(LuchtgebiedVerslag {
            klasse,
            cellen: n,
            in_ruimte: n_ruimte,
            raakt_rand: raakt,
            min,
            max,
            lambda_eq,
        });
    }
    // Elk buitengebied wordt gemeld: lucht buiten een IfcSpace die de kubusrand
    // raakt, geldt als buitenlucht, ook een buurvertrek zonder IfcSpace, een
    // kruipruimte of de grond. Meer dan een gebied, of een gebied dat op een
    // spouw lijkt, is een waarschuwing.
    let meerdere_buiten = buiten_gebieden.len() > 1;
    for (centrum, maten, n, tussen_materiaal) in &buiten_gebieden {
        let (ernst, toelichting) = if *tussen_materiaal {
            (Ernst::Waarschuwing, format!(" Het gebied is dunner dan {SPOUW_VERDACHT_MM:.0} mm en in die richting aan beide kanten door materiaal begrensd: dat kan een spouw of een niet-gemodelleerde ruimte zijn die alleen door de kubusrand 'buiten' wordt. Laat het element ernaast weg, verplaats de kubus of modelleer de ruimte als IfcSpace."))
        } else if meerdere_buiten {
            (Ernst::Waarschuwing, format!(" Er zijn {} buitengebieden; controleer of elk gebied echt buitenlucht is (geen buurvertrek, kruipruimte of grond zonder IfcSpace).", buiten_gebieden.len()))
        } else {
            (Ernst::Info, String::new())
        };
        bevindingen.push(Bevinding {
            ernst,
            code: "buitenlucht_gebied".into(),
            tekst: format!(
                "Buitenluchtgebied van {n} cellen, {:.0} x {:.0} x {:.0} mm, rekent met buitentemperatuur en Rse: lucht buiten een IfcSpace die de kubusrand raakt.{toelichting}",
                maten[0], maten[1], maten[2]
            ),
            plaats: Some(*centrum),
            element: None,
            materiaal: None,
            waarde: None,
        });
    }
    // Een gesloten kier die zowel binnen- als buitenlucht raakte, was een
    // luchtpad: sluiten volgt de aanname, maar het mag niet stil gebeuren.
    for start in 0..aantal {
        if cel_lucht[start] != LUCHT_KIER || gebied[start] >= -1 {
            continue;
        }
        let nr = gebied[start];
        stapel.clear();
        leden.clear();
        stapel.push(start);
        gebied[start] = -1;
        let (mut raakt_binnen, mut raakt_buiten) = (false, false);
        let mut min = [f64::INFINITY; 3];
        let mut max = [f64::NEG_INFINITY; 3];
        while let Some(c) = stapel.pop() {
            leden.push(c);
            let (i, j, k) = g.ijk(c);
            min[0] = min[0].min(x[i]);
            min[1] = min[1].min(y[j]);
            min[2] = min[2].min(z[k]);
            max[0] = max[0].max(x[i + 1]);
            max[1] = max[1].max(y[j + 1]);
            max[2] = max[2].max(z[k + 1]);
            for zijde in 0..6u8 {
                if let Some(b) = g.buur(c, zijde) {
                    if gebied[b] == nr && cel_lucht[b] == LUCHT_KIER {
                        gebied[b] = -1;
                        stapel.push(b);
                    } else if cel_element[b] < 0 {
                        match cel_lucht[b] {
                            LUCHT_BINNEN => raakt_binnen = true,
                            LUCHT_BUITEN => raakt_buiten = true,
                            _ => {}
                        }
                    }
                }
            }
        }
        if raakt_binnen && raakt_buiten {
            bevindingen.push(Bevinding {
                ernst: Ernst::Waarschuwing,
                code: "kier_binnen_buiten".into(),
                tekst: format!(
                    "Gesloten kier van {} cellen ({:.0} x {:.0} x {:.0} mm) verbond binnen- en buitenlucht: in het model is dit een luchtpad door de schil. Het is gesloten met het materiaal ernaast (drempel {} mm); controleer of dat klopt of verlaag de drempel.",
                    leden.len(),
                    max[0] - min[0],
                    max[1] - min[1],
                    max[2] - min[2],
                    inv.kier_mm
                ),
                plaats: Some([(min[0] + max[0]) / 2.0, (min[1] + max[1]) / 2.0, (min[2] + max[2]) / 2.0]),
                element: None,
                materiaal: None,
                waarde: None,
            });
        }
    }
    for c in 0..aantal {
        if opening[c] && cel_element[c] < 0 {
            cel_lucht[c] = LUCHT_OPENING;
        }
    }
    if !lambda.iter().any(|l| *l > 0.0) {
        bevindingen.push(Bevinding {
            ernst: Ernst::Blokkerend,
            code: "geen_materiaal".into(),
            tekst: "Geen enkel element met materiaal in de kubus.".into(),
            plaats: None,
            element: None,
            materiaal: None,
            waarde: None,
        });
    }

    // Randvlakken.
    let mut vlakken: Vec<Randvlak> = Vec::new();
    let mut heeft_binnen = false;
    let mut heeft_buiten = false;
    for c in 0..aantal {
        if lambda[c] <= 0.0 {
            continue;
        }
        for zijde in 0..6u8 {
            let Some(b) = g.buur(c, zijde) else { continue };
            if lambda[b] > 0.0 {
                continue;
            }
            let klasse = match cel_lucht[b] {
                LUCHT_BINNEN => {
                    heeft_binnen = true;
                    match zijde {
                        5 => RAND_BINNEN_VLOER,
                        4 => RAND_BINNEN_PLAFOND,
                        _ => RAND_BINNEN_WAND,
                    }
                }
                LUCHT_BUITEN => {
                    heeft_buiten = true;
                    match zijde {
                        5 => RAND_BUITEN_BOVEN,
                        4 => RAND_BUITEN_ONDER,
                        _ => RAND_BUITEN_WAND,
                    }
                }
                _ => continue, // opening, onbepaald: adiabatisch
            };
            vlakken.push(Randvlak {
                cel: c as u32,
                zijde,
                rand: klasse,
            });
        }
    }
    if !heeft_binnen {
        bevindingen.push(Bevinding {
            ernst: Ernst::Blokkerend,
            code: "geen_binnenlucht".into(),
            tekst: "Geen binnenlucht in de kubus: geen enkel luchtgebied ligt in een IfcSpace. Kies een punt bij een ruimte of controleer of het IFC ruimten bevat.".into(),
            plaats: None,
            element: None,
            materiaal: None,
            waarde: None,
        });
    }
    if !heeft_buiten {
        bevindingen.push(Bevinding {
            ernst: Ernst::Blokkerend,
            code: "geen_buitenlucht".into(),
            tekst: "Geen buitenlucht in de kubus: geen luchtgebied raakt de kubusrand buiten een ruimte. Vergroot de kubus tot buiten de schil.".into(),
            plaats: None,
            element: None,
            materiaal: None,
            waarde: None,
        });
    }

    let rooster = Rooster { x, y, z, lambda };
    Ok(IfcRooster {
        rooster,
        cel_element,
        cel_materiaal,
        cel_lucht,
        vlakken,
        elementen: verslagen,
        luchtgebieden,
        materialen,
        bevindingen,
    })
}

/// Laag waarin een celmidden valt: afstand vanaf de eerste-laagkant langs de
/// dikte-as; buiten de som van de lagen geldt de laatste laag met dikte > 0
/// (een folie van 0 mm als laatste laag krijgt de restcellen niet).
fn laag_index(
    ls: &IfcLagenset,
    lage_kant_eerst: bool,
    doos: &Doos,
    as_: u8,
    midden: [f64; 3],
) -> usize {
    let a = as_ as usize;
    let t = if lage_kant_eerst {
        midden[a] - doos.min[a]
    } else {
        doos.max[a] - midden[a]
    };
    let mut grens = 0.0;
    for (li, l) in ls.lagen.iter().enumerate() {
        grens += l.dikte.max(0.0);
        if t < grens {
            return li;
        }
    }
    ls.lagen
        .iter()
        .rposition(|l| l.dikte > 0.0)
        .unwrap_or(ls.lagen.len() - 1)
}

fn lambda_van(materialen: &[IfcMateriaal], m: usize) -> f64 {
    materialen.get(m).and_then(|x| x.lambda).unwrap_or(1.0)
}

fn midden_doos(d: &Doos) -> [f64; 3] {
    [
        (d.min[0] + d.max[0]) / 2.0,
        (d.min[1] + d.max[1]) / 2.0,
        (d.min[2] + d.max[2]) / 2.0,
    ]
}

// ----------------------------------------------------------------- 2D-snede

/// Plak uit het rooster langs een as, als 2D-rooster voor `thermal2d-core`:
/// lijnen h en v, lambda per cel (rij v, kolom h) en randzijden met klasse.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct Snede2d {
    /// As loodrecht op de snede (0 = x, 1 = y, 2 = z).
    pub as_index: u8,
    /// Plaats langs die as [mm] (celmidden van de gekozen plak).
    pub plaats: f64,
    /// Horizontale en verticale as van de snede (indices 0, 1, 2).
    pub h_as: u8,
    pub v_as: u8,
    pub h: Vec<f64>,
    pub v: Vec<f64>,
    /// Lambda per cel, index j * nh + i; 0 = geen materiaal.
    pub lambda: Vec<f64>,
    pub cel_materiaal: Vec<i32>,
    pub cel_element: Vec<i32>,
    pub cel_lucht: Vec<u8>,
    /// Randzijden: cel, zijde (0 = links/h laag, 1 = rechts, 2 = onder/v laag, 3 = boven), randklasse.
    pub vlakken: Vec<Randvlak>,
    /// Randvlakken van de plak loodrecht op de snede-as (boven of onder de plak
    /// ligt binnen- of buitenlucht): die vallen in 2D weg als adiabatisch, en
    /// dan is L2D niet representatief voor die plek.
    #[serde(default)]
    pub randen_loodrecht: u32,
}

impl IfcRooster {
    /// Snede loodrecht op `as_index` door de cel waarin `plaats` valt.
    pub fn snede(&self, as_index: u8, plaats: f64) -> Result<Snede2d, Fout> {
        let r = &self.rooster;
        let (nx, ny, nz) = (r.nx(), r.ny(), r.nz());
        let lijnen = [&r.x, &r.y, &r.z];
        let a = as_index as usize;
        if a > 2 {
            return Err(fout("snede: as_index moet 0, 1 of 2 zijn"));
        }
        let l = lijnen[a];
        let idx = crate::raster::interval(l, plaats)
            .ok_or_else(|| fout("snede: plaats ligt buiten het rooster"))?;
        let (h_as, v_as) = match a {
            2 => (0usize, 1usize),
            1 => (0, 2),
            _ => (1, 2),
        };
        let h = lijnen[h_as].clone();
        let v = lijnen[v_as].clone();
        let (nh, nv) = (h.len() - 1, v.len() - 1);
        let cel3 = |i: usize, j: usize| -> usize {
            let mut ijk = [0usize; 3];
            ijk[a] = idx;
            ijk[h_as] = i;
            ijk[v_as] = j;
            (ijk[2] * ny + ijk[1]) * nx + ijk[0]
        };
        let _ = nz;
        let mut lambda = vec![0.0; nh * nv];
        let mut cel_materiaal = vec![-1; nh * nv];
        let mut cel_element = vec![-1; nh * nv];
        let mut cel_lucht = vec![0u8; nh * nv];
        for j in 0..nv {
            for i in 0..nh {
                let c = cel3(i, j);
                let c2 = j * nh + i;
                lambda[c2] = r.lambda[c];
                cel_materiaal[c2] = self.cel_materiaal[c];
                cel_element[c2] = self.cel_element[c];
                cel_lucht[c2] = self.cel_lucht[c];
            }
        }
        // Randzijden in de plak: zijden langs h en v; de 3D-zijde langs `a` valt weg (adiabatisch in 2D).
        let zijde2d = |zijde3: u8| -> Option<u8> {
            let as3 = (zijde3 / 2) as usize;
            let kant = zijde3 % 2;
            if as3 == h_as {
                Some(kant)
            } else if as3 == v_as {
                Some(2 + kant)
            } else {
                None
            }
        };
        let mut vlakken = Vec::new();
        let mut randen_loodrecht = 0u32;
        for f in &self.vlakken {
            let c = f.cel as usize;
            let i = c % nx;
            let j = (c / nx) % ny;
            let k = c / (nx * ny);
            let ijk = [i, j, k];
            if ijk[a] != idx {
                continue;
            }
            let Some(z2) = zijde2d(f.zijde) else {
                randen_loodrecht += 1;
                continue;
            };
            vlakken.push(Randvlak {
                cel: (ijk[v_as] * nh + ijk[h_as]) as u32,
                zijde: z2,
                rand: f.rand,
            });
        }
        Ok(Snede2d {
            as_index,
            plaats: (l[idx] + l[idx + 1]) / 2.0,
            h_as: h_as as u8,
            v_as: v_as as u8,
            h,
            v,
            lambda,
            cel_materiaal,
            cel_element,
            cel_lucht,
            vlakken,
            randen_loodrecht,
        })
    }
}

/// Invoer voor een 2D-berekening op een snede: de randklassen (volgorde
/// `RAND_NAMEN`) met soort en Rs, temperaturen en eventueel 1D-delen voor psi.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct SnedeInvoer {
    pub as_index: u8,
    pub plaats: f64,
    pub t_binnen: f64,
    pub t_buiten: f64,
    /// Een rand per randklasse, in de volgorde van `RAND_NAMEN`.
    pub randen: Vec<thermal2d_core::RoosterRand>,
    #[serde(default)]
    pub delen_1d: Vec<thermal2d_core::Deel1d>,
    #[serde(default)]
    pub meetpunten: Vec<thermal2d_core::Meetpunt>,
    /// Elke cel van de plak in dit aantal delen per richting splitsen (1 tot en
    /// met 8): fijner 2D-raster op dezelfde geometrie, goedkoop vergeleken met
    /// een fijner 3D-rooster.
    #[serde(default = "standaard_verfijning")]
    pub verfijning: u32,
}

fn standaard_verfijning() -> u32 {
    1
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct SnedeResultaat {
    pub snede: Snede2d,
    pub uitvoer: thermal2d_core::Uitvoer,
}

impl Snede2d {
    /// De snede als invoer voor `thermal2d_core::bereken_rooster`: h wordt x,
    /// v wordt y; de zijden loodrecht op de snede vallen weg (adiabatisch).
    pub fn naar_rooster_invoer(&self, inv: &SnedeInvoer) -> thermal2d_core::RoosterInvoer {
        let n = inv.verfijning.clamp(1, 8) as usize;
        let (nh, nv) = (self.h.len() - 1, self.v.len() - 1);
        let splits = |l: &[f64]| -> Vec<f64> {
            let mut uit = Vec::with_capacity((l.len() - 1) * n + 1);
            for w in l.windows(2) {
                for k in 0..n {
                    uit.push(w[0] + (w[1] - w[0]) * k as f64 / n as f64);
                }
            }
            uit.push(l[l.len() - 1]);
            uit
        };
        let x = splits(&self.h);
        let y = splits(&self.v);
        let nx = nh * n;
        let mut lambda = vec![0.0; nx * nv * n];
        for j in 0..nv {
            for i in 0..nh {
                let l = self.lambda[j * nh + i];
                for dj in 0..n {
                    for di in 0..n {
                        lambda[(j * n + dj) * nx + i * n + di] = l;
                    }
                }
            }
        }
        let mut vlakken = Vec::with_capacity(self.vlakken.len() * n);
        for f in &self.vlakken {
            let (i, j) = ((f.cel as usize) % nh, (f.cel as usize) / nh);
            for k in 0..n {
                // Zijde 0/1: de n deelcellen langs v aan de linker/rechterkant; 2/3: langs h onder/boven.
                let (di, dj) = match f.zijde {
                    0 => (0, k),
                    1 => (n - 1, k),
                    2 => (k, 0),
                    _ => (k, n - 1),
                };
                vlakken.push(thermal2d_core::Roostervlak {
                    cel: ((j * n + dj) * nx + i * n + di) as u32,
                    zijde: f.zijde,
                    rand: f.rand,
                });
            }
        }
        thermal2d_core::RoosterInvoer {
            t_binnen: inv.t_binnen,
            t_buiten: inv.t_buiten,
            x,
            y,
            lambda,
            randen: inv.randen.clone(),
            vlakken,
            delen_1d: inv.delen_1d.clone(),
            meetpunten: inv.meetpunten.clone(),
        }
    }
}

impl IfcRooster {
    /// Stap 7: 2D-berekening op een plak uit dit rooster met `thermal2d_core::bereken_rooster`.
    pub fn bereken_snede(&self, inv: &SnedeInvoer) -> Result<SnedeResultaat, Fout> {
        if inv.randen.len() != RAND_NAMEN.len() {
            return Err(fout(format!(
                "snede: {} randen opgegeven, {} randklassen verwacht",
                inv.randen.len(),
                RAND_NAMEN.len()
            )));
        }
        if self.blokkerend() {
            return Err(fout(
                "het rooster heeft blokkerende bevindingen; los die eerst op",
            ));
        }
        let snede = self.snede(inv.as_index, inv.plaats)?;
        let uitvoer =
            thermal2d_core::bereken_rooster(&snede.naar_rooster_invoer(inv)).map_err(|e| {
                let tekst = match e {
                    thermal2d_core::Fout::Invoer(t) | thermal2d_core::Fout::Convergentie(t) => t,
                    e => e.to_string(),
                };
                fout(format!("snede: {tekst}"))
            })?;
        Ok(SnedeResultaat { snede, uitvoer })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tabel_f1_randen_en_interpolatie() {
        // Hoekpunten van de tabel.
        assert!((weerstand_f1(2.0, 0.2).unwrap() - 0.07).abs() < 1e-12); // d/b = 10
        assert!((weerstand_f1(25.0, 250.0).unwrap() - 0.18).abs() < 1e-12); // d/b = 0,1
        assert!((weerstand_f1(100.0, 1000.0).unwrap() - 0.18).abs() < 1e-12); // 25 tot 500: zelfde rij
                                                                              // Tussen 10 en 15 mm bij d/b = 1: 0,18 -> 0,22, halverwege 0,20.
        assert!((weerstand_f1(12.5, 12.5).unwrap() - 0.20).abs() < 1e-12);
        assert_eq!(weerstand_f1(500.0, 1000.0), None);
        // lambda_eq = d / R: 20 mm holte, 200 breed: d/b = 0,1 -> R tussen 0,17 (15) en 0,18 (25): 0,175.
        let leq = lambda_eq_holte([200.0, 20.0, 300.0]).unwrap();
        assert!((leq - 0.02 / 0.175).abs() < 1e-9, "{leq}");
        // Buisvormige holte 50 x 50 x 2000: b is de dwarsmaat 50 (d/b = 1), niet de lengte.
        let buis = lambda_eq_holte([2000.0, 50.0, 50.0]).unwrap();
        assert!((buis - lambda_eq_holte([50.0, 50.0, 50.0]).unwrap()).abs() < 1e-12);
        assert!(buis < lambda_eq_holte([50.0, 2000.0, 2000.0]).unwrap());
    }
}
