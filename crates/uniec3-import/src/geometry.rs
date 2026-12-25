//! Fase 4c — entity-graaf → [`BengGeometry`].
//!
//! Loopt het geometrie-pad `UNIT → UNIT-RZ → BEGR → CONSTRD/CONSTRT`, resolve't
//! de `LIBCONSTRD`/`LIBCONSTRT`-bibliotheken (via de `*_LIB`-GUID-properties) en
//! mapt de Uniec-enumcodes op de DTO-enums. Zie formaat-analyse §4/§5a.
//!
//! **Id-strategie:** de gegenereerde DTO-id's zijn de Uniec-instance-GUID's
//! (gegarandeerd uniek). `constructie_ref`/`kozijn_ref` gebruiken de `*_LIB`-
//! GUID, die exact de `LIBCONSTRD`/`LIBCONSTRT`-`data_id` is → referentie-
//! integriteit zonder her-mapping. De round-trip-test vergelijkt daarom op
//! wáárde (opp/U/Rc/ggl/oriëntatie), niet op id-string.

use std::collections::{HashMap, HashSet};

use openaec_project_shared::beng_geometry::{
    BblGebruiksfunctie, BengAdjacency, BengBoundary, BengGeometry, BengWindowPlacement, BengZone,
    GebruiksfunctieAandeel, KozijnType,
    OpaqueConstructionDef, RcOrU, VlakType, WindowDef,
};
use openaec_project_shared::{MovableSunShading, Obstruction, Orientation};

use crate::error::{Result, Uniec3ImportError};
use crate::parse::{kort, parse_num, Entity, EntityIndex};

/// Metadata van een `LIBCONSTRT`-kozijnmerk, los van het invoermodel.
///
/// Uniec kent twee modi: **oppervlakte-per-merk** (`LIBCONSTRT_AC` gevuld → één
/// gedeelde [`WindowDef`]) en **oppervlakte-per-raam** (`AC` leeg → het
/// oppervlak staat op de plaatsing `CONSTRT_OPP`, dus per plaatsing een eigen
/// def). `area` onderscheidt de twee.
struct LibWindow {
    kind: KozijnType,
    u: f64,
    ggl: Option<f64>,
    omschrijving: String,
    area: Option<f64>,
}

/// Werk-context die door de gevel-/raam-traversal gedeeld wordt: de resolvebare
/// def-id's en de accumulerende kozijn-bibliotheek (voor de per-raam-modus).
struct GeoCtx {
    /// `LIBCONSTRT`-GUID → merk-metadata (beide invoermodi).
    lib_windows: HashMap<String, LibWindow>,
    /// Id's van reeds opgenomen [`WindowDef`]s (per-merk up-front + per-raam
    /// gaandeweg) — voorkomt duplicaten.
    window_ids: HashSet<String>,
    /// Geldige opake-constructie-id's (voor referentie-integriteit).
    opaque_ids: HashSet<String>,
    /// De opbouwende kozijn-bibliotheek.
    window_defs: Vec<WindowDef>,
}

/// Map de geometrie van één single-unit woning naar [`BengGeometry`].
///
/// Verzamelt onbekende enumcodes/afwijkingen in `warnings` (tolerant parsen);
/// faalt alleen als er geen bruikbare rekenzone-geometrie is.
pub fn map_geometry(idx: &EntityIndex, warnings: &mut Vec<String>) -> Result<BengGeometry> {
    let opaque_defs = map_opaque_defs(idx, warnings);
    let lib_windows = index_lib_windows(idx, warnings);

    // Per-merk-defs (AC gevuld) staan vooraf in de bibliotheek — ook ongebruikte,
    // zodat de bibliotheek de Uniec-kozijnmerkenlijst spiegelt. Per-raam-defs
    // (AC leeg) komen gaandeweg de traversal binnen.
    let mut window_defs = Vec::new();
    let mut window_ids = HashSet::new();
    for (id, lib) in &lib_windows {
        if let Some(area) = lib.area {
            window_defs.push(WindowDef {
                id: id.clone(),
                omschrijving: lib.omschrijving.clone(),
                kind: lib.kind,
                u_w_per_m2k: lib.u,
                ggl: lib.ggl,
                area_m2: area,
                frame_fraction: None,
            });
            window_ids.insert(id.clone());
        }
    }

    let mut ctx = GeoCtx {
        lib_windows,
        window_ids,
        opaque_ids: opaque_defs.iter().map(|d| d.id.clone()).collect(),
        window_defs,
    };

    let zones = map_zones(idx, &mut ctx, warnings)?;

    // Deterministische volgorde (de HashMap-iteratie hierboven is willekeurig).
    ctx.window_defs.sort_by(|a, b| a.id.cmp(&b.id));

    Ok(BengGeometry {
        opaque_defs,
        window_defs: ctx.window_defs,
        zones,
        bron: None,
    })
}

// ---------------------------------------------------------------------------
// Bibliotheken
// ---------------------------------------------------------------------------

fn map_opaque_defs(idx: &EntityIndex, warnings: &mut Vec<String>) -> Vec<OpaqueConstructionDef> {
    let mut defs = Vec::new();
    for e in idx.of_type("LIBCONSTRD") {
        let kind = match e.prop("LIBCONSTRD_TYPE") {
            Some("LIBVLAK_VLOER") => VlakType::Vloer,
            Some("LIBVLAK_GEVEL") => VlakType::Gevel,
            Some("LIBVLAK_DAK") => VlakType::Dak,
            Some("LIBVLAK_KELDERWAND") => VlakType::Kelderwand,
            Some("LIBVLAK_BODEM") => VlakType::Bodem,
            Some("LIBVLAK_VLOER_BOVBUI") => VlakType::VloerBovenBuitenlucht,
            other => {
                warnings.push(format!(
                    "LIBCONSTRD {}: onbekend type {:?} → Gevel aangenomen",
                    kort(&e.data_id),
                    other
                ));
                VlakType::Gevel
            }
        };
        // Uniec voert opake constructies in als Rc (vrije invoer). Ontbreekt de
        // Rc, dan slaan we deze definitie over met een waarschuwing.
        let Some(rc) = e.num("LIBCONSTRD_RC") else {
            warnings.push(format!(
                "LIBCONSTRD {} ({}) mist LIBCONSTRD_RC → overgeslagen",
                kort(&e.data_id),
                e.prop("LIBCONSTRD_OMSCHR").unwrap_or("")
            ));
            continue;
        };
        defs.push(OpaqueConstructionDef {
            id: e.data_id.clone(),
            omschrijving: e.prop("LIBCONSTRD_OMSCHR").unwrap_or("").to_string(),
            kind,
            thermal: RcOrU::Rc(rc),
        });
    }
    defs
}

/// Indexeer de `LIBCONSTRT`-kozijnmerken op GUID met hun metadata (kind/U/ggl +
/// optioneel per-merk-oppervlak). Merken zonder U worden overgeslagen (kan geen
/// raam zijn); het oppervlak mag ontbreken (per-raam-modus, zie [`LibWindow`]).
fn index_lib_windows(idx: &EntityIndex, warnings: &mut Vec<String>) -> HashMap<String, LibWindow> {
    let mut libs = HashMap::new();
    for e in idx.of_type("LIBCONSTRT") {
        let kind = match e.prop("LIBCONSTRT_TYPE") {
            Some("TRANSTYPE_RAAM") => KozijnType::Raam,
            Some("TRANSTYPE_DEUR") => KozijnType::Deur,
            Some("TRANSTYPE_PANEEL") => KozijnType::PaneelInKozijn,
            other => {
                warnings.push(format!(
                    "LIBCONSTRT {}: onbekend type {:?} → Raam aangenomen",
                    kort(&e.data_id),
                    other
                ));
                KozijnType::Raam
            }
        };
        let Some(u) = e.num("LIBCONSTRT_U") else {
            warnings.push(format!(
                "LIBCONSTRT {} ({}) mist LIBCONSTRT_U → overgeslagen",
                kort(&e.data_id),
                e.prop("LIBCONSTRT_OMSCHR").unwrap_or("")
            ));
            continue;
        };
        libs.insert(
            e.data_id.clone(),
            LibWindow {
                kind,
                u,
                ggl: e.num("LIBCONSTRT_G"),
                omschrijving: e.prop("LIBCONSTRT_OMSCHR").unwrap_or("").to_string(),
                area: e.num("LIBCONSTRT_AC"),
            },
        );
    }
    libs
}

// ---------------------------------------------------------------------------
// Rekenzones
// ---------------------------------------------------------------------------

fn map_zones(
    idx: &EntityIndex,
    ctx: &mut GeoCtx,
    warnings: &mut Vec<String>,
) -> Result<Vec<BengZone>> {
    let units = idx.of_type("UNIT");
    if units.len() > 1 {
        return Err(Uniec3ImportError::MultiUnitUnsupported(format!(
            "{} UNIT-entiteiten (appartementen/meergezins)",
            units.len()
        )));
    }
    let unit = units
        .into_iter()
        .next()
        .ok_or_else(|| Uniec3ImportError::MissingGeometry("geen UNIT-entiteit".to_string()))?;

    // MZ-V2a: één UNIT mag N rekenzones (UNIT-RZ) dragen — elke RZ wordt een eigen
    // `BengZone`. De multi-UNIT-guard hierboven blijft (appartementen/meergezins =
    // apart pakket). De BENG-keten poolt de zones (nog) tot één rekenzone, dus het
    // resultaat is bij N > 1 indicatief; de importer markeert dat met een warning.
    let unit_rzs = idx.children_of(unit, "UNIT-RZ");
    if unit_rzs.is_empty() {
        return Err(Uniec3ImportError::MissingGeometry(
            "geen UNIT-RZ onder UNIT".to_string(),
        ));
    }
    if unit_rzs.len() > 1 {
        warnings.push(format!(
            "{} rekenzones geïmporteerd; de BENG-resultaten worden gepoold berekend \
             (indicatief) — norm-exact per-rekenzone-rekenen volgt (MZ-V2b, NTA 8800 §6.6.2)",
            unit_rzs.len()
        ));
    }

    let mut zones = Vec::with_capacity(unit_rzs.len());
    for unit_rz in unit_rzs {
        zones.push(map_zone(idx, unit, unit_rz, ctx, warnings)?);
    }
    Ok(zones)
}

/// Map één `UNIT-RZ` (rekenzone) naar een [`BengZone`]. De rekenzone-metadata
/// (bouwwijze/omschrijving) hangt op de `RZ` waar `UNIT-RZID` naar wijst; de
/// begrenzingen hangen als `BEGR`-children onder de `UNIT-RZ` zelf. `woningtype`
/// is UNIT-breed en dus voor alle zones gelijk.
fn map_zone(
    idx: &EntityIndex,
    unit: &Entity,
    unit_rz: &Entity,
    ctx: &mut GeoCtx,
    warnings: &mut Vec<String>,
) -> Result<BengZone> {
    let rz = unit_rz.prop("UNIT-RZID").and_then(|id| idx.get(id));

    let gebruiksfuncties = map_gebruiksfuncties(idx, unit_rz, warnings);
    // Woningbouw draagt A_g op de rekenzone (`UNIT-RZAG`); utiliteit per
    // gebruiksfunctie (`UNIT-RZ-GFAG`) — dan is A_g;zi de som daarvan.
    let a_g_functies: f64 = gebruiksfuncties.iter().map(|gf| gf.a_g_m2).sum();
    let a_g = unit_rz
        .num("UNIT-RZAG")
        .or((a_g_functies > 0.0).then_some(a_g_functies))
        .ok_or_else(|| {
            Uniec3ImportError::MissingGeometry(
                "UNIT-RZ mist gebruiksoppervlak (UNIT-RZAG of UNIT-RZ-GFAG)".to_string(),
            )
        })?;

    // Bouwwijze-codes met pre-3.2-terugval: als de gesplitste `_VL`/`_W` ontbreken
    // (oude exports), lees het ongesplitste `RZ_BOUWW` en dupliceer (analyse §6).
    let (bouwwijze_vloer, bouwwijze_wand) = match rz {
        Some(rz) => {
            let vl = rz.prop("RZ_BOUWW_VL").map(str::to_string);
            let wa = rz.prop("RZ_BOUWW_W").map(str::to_string);
            if vl.is_none() && wa.is_none() {
                if let Some(legacy) = rz.prop("RZ_BOUWW") {
                    warnings.push(
                        "RZ_BOUWW_VL/_W ontbreken (pre-3.2 export) → RZ_BOUWW gedupliceerd"
                            .to_string(),
                    );
                    (Some(legacy.to_string()), Some(legacy.to_string()))
                } else {
                    (None, None)
                }
            } else {
                (vl, wa)
            }
        }
        None => (None, None),
    };

    Ok(BengZone {
        id: rz.map_or_else(|| unit_rz.data_id.clone(), |r| r.data_id.clone()),
        naam: rz
            .and_then(|r| r.prop("RZ_OMSCHR"))
            .unwrap_or("")
            .to_string(),
        a_g_m2: a_g,
        bouwwijze_vloer,
        bouwwijze_wand,
        woningtype: unit.prop("UNIT_TYPEWON").map(str::to_string),
        gebruiksfuncties,
        gevels: map_boundaries(idx, unit_rz, ctx, warnings),
    })
}

/// `UNIT-RZ-GF`-children (gebruiksfunctie + gebruiksoppervlak per rekenzone)
/// → [`GebruiksfunctieAandeel`]. Onherkende codes worden overgeslagen met een
/// waarschuwing: zonder functie geen grenswaarde, geen gok.
fn map_gebruiksfuncties(
    idx: &EntityIndex,
    unit_rz: &Entity,
    warnings: &mut Vec<String>,
) -> Vec<GebruiksfunctieAandeel> {
    let mut out = Vec::new();
    for gf in idx.children_of(unit_rz, "UNIT-RZ-GF") {
        let Some(code) = gf.prop("UNIT-RZ-GFID") else {
            continue;
        };
        let Some(a_g) = gf.num("UNIT-RZ-GFAG").filter(|&a| a > 0.0) else {
            warnings.push(format!("UNIT-RZ-GF {code}: geen gebruiksoppervlak → overgeslagen"));
            continue;
        };
        match gebruiksfunctie_from_code(code) {
            Some((functie, zeker)) => {
                if !zeker {
                    warnings.push(format!(
                        "gebruiksfunctie {code} afgeleid uit de codenaam als {functie:?} → controleren"
                    ));
                }
                out.push(GebruiksfunctieAandeel { functie, a_g_m2: a_g });
            }
            None => warnings.push(format!(
                "onbekende gebruiksfunctie {code} → geen BENG-grenswaarde voor dit deel"
            )),
        }
    }
    out
}

/// Uniec-gebruiksfunctiecode → [`BblGebruiksfunctie`] plus of de code bekend
/// is (`true`) of uit de naam is afgeleid (`false`). Bekend uit een echte
/// export: `GF_BIJEENOVER`. De overige volgen het codepatroon `GF_<functie>`.
pub(crate) fn gebruiksfunctie_from_code(code: &str) -> Option<(BblGebruiksfunctie, bool)> {
    use BblGebruiksfunctie as F;
    if code == "GF_BIJEENOVER" {
        return Some((F::BijeenkomstOverig, true));
    }
    // Alleen het begin van de functienaam na `GF_` telt; een losse substring
    // elders in de code (bv. "IND" in "BINDING") mag geen functie opleveren.
    let upper = code.to_ascii_uppercase();
    let c = upper.strip_prefix("GF_").unwrap_or(&upper);
    let f = if c.starts_with("KIND") {
        F::BijeenkomstKinderopvang
    } else if c.starts_with("BIJEEN") {
        if c.contains("KIND") {
            F::BijeenkomstKinderopvang
        } else {
            F::BijeenkomstOverig
        }
    } else if c.starts_with("GEZ") {
        if c.contains("BED") {
            F::GezondheidszorgMetBedgebied
        } else {
            F::GezondheidszorgOverig
        }
    } else if c.starts_with("LOG") {
        if c.contains("GEB") {
            F::LogiesInLogiesgebouw
        } else {
            F::LogiesOverig
        }
    } else if c.starts_with("CEL") {
        F::Celfunctie
    } else if c.starts_with("IND") {
        F::Industriefunctie
    } else if c.starts_with("KANT") {
        F::Kantoorfunctie
    } else if c.starts_with("ONDERW") {
        F::Onderwijsfunctie
    } else if c.starts_with("SPORT") {
        F::Sportfunctie
    } else if c.starts_with("WINK") {
        F::Winkelfunctie
    } else if c.starts_with("WOONGEB") {
        F::Woongebouw
    } else if c.starts_with("WON") || c.starts_with("WOON") {
        F::AndereWoonfunctie
    } else {
        return None;
    };
    Some((f, false))
}

// ---------------------------------------------------------------------------
// Begrenzingen (gevels)
// ---------------------------------------------------------------------------

fn map_boundaries(
    idx: &EntityIndex,
    unit_rz: &Entity,
    ctx: &mut GeoCtx,
    warnings: &mut Vec<String>,
) -> Vec<BengBoundary> {
    let mut gevels = Vec::new();
    for begr in idx.children_of(unit_rz, "BEGR") {
        let vlak_type = match begr.prop("BEGR_VLAK") {
            Some("VLAK_VLOER") => VlakType::Vloer,
            Some("VLAK_GEVEL") => VlakType::Gevel,
            Some("VLAK_DAK") => VlakType::Dak,
            Some("VLAK_VLOER_BOVBUI") => VlakType::VloerBovenBuitenlucht,
            Some("VLAK_KELDERWAND") => VlakType::Kelderwand,
            other => {
                warnings.push(format!(
                    "BEGR {} ({}): onbekend BEGR_VLAK {:?} → overgeslagen",
                    kort(&begr.data_id),
                    begr.prop("BEGR_OMSCHR").unwrap_or(""),
                    other
                ));
                continue;
            }
        };

        // Een gewone vloer met BEGR_VLOER = VL_BTNL_ONDER (buitenlucht onder)
        // is een vloer boven buitenlucht, net als VLAK_VLOER_BOVBUI.
        let vlak_type = if vlak_type == VlakType::Vloer
            && begr.prop("BEGR_VLOER") == Some("VL_BTNL_ONDER")
        {
            VlakType::VloerBovenBuitenlucht
        } else {
            vlak_type
        };

        let Some(area) = begr.num("BEGR_A") else {
            warnings.push(format!(
                "BEGR {} mist oppervlak (BEGR_A) → overgeslagen",
                kort(&begr.data_id)
            ));
            continue;
        };

        let grenst_aan = map_adjacency(begr, vlak_type, warnings);

        // Opake constructie-referentie via CONSTRD-child → CONSTRD_LIB-GUID. Moet
        // resolven naar een opgenomen OpaqueConstructionDef (referentie-
        // integriteit); een dangling ref → gevel overslaan i.p.v. hard falen.
        let Some(constructie_ref) = idx
            .child_of(begr, "CONSTRD")
            .and_then(|c| c.prop("CONSTRD_LIB"))
            .map(str::to_string)
        else {
            warnings.push(format!(
                "BEGR {} ({}) mist CONSTRD/CONSTRD_LIB → overgeslagen",
                kort(&begr.data_id),
                begr.prop("BEGR_OMSCHR").unwrap_or("")
            ));
            continue;
        };
        if !ctx.opaque_ids.contains(&constructie_ref) {
            warnings.push(format!(
                "BEGR {} ({}): opake constructie {} niet gevonden → gevel overgeslagen",
                kort(&begr.data_id),
                begr.prop("BEGR_OMSCHR").unwrap_or(""),
                kort(&constructie_ref)
            ));
            continue;
        }

        // Omtrek P van het vloerveld uit de CONSTRKENMV-child (KENMV_OMTR_VL).
        // We lezen 'm voor élk vlak en houden alleen een positieve waarde over:
        // niet-vloervlakken dragen 0/afwezig → `None`. Zo krijgt zowel de
        // vloer-op-grond (P/A verplicht) als de vloer-op-kruipruimte (P aanwezig
        // in het bestand, optioneel voor de norm) zijn omtrek — consistent met de
        // certified capture.
        let omtrek_p_m = idx
            .child_of(begr, "CONSTRKENMV")
            .and_then(|c| c.num("KENMV_OMTR_VL"))
            .filter(|&p| p > 0.0);

        let ramen = map_windows(idx, begr, ctx, warnings);

        gevels.push(BengBoundary {
            id: begr.data_id.clone(),
            omschrijving: begr.prop("BEGR_OMSCHR").unwrap_or("").to_string(),
            vlak_type,
            grenst_aan,
            bruto_buiten_opp_m2: area,
            helling_deg: begr.num("BEGR_HEL"),
            omtrek_p_m,
            constructie_ref,
            ramen,
        });
    }
    gevels
}

/// Map de begrenzing-aangrenzing uit de `BEGR_VLOER`/`BEGR_GEVEL`/`BEGR_DAK`-
/// codes (analyse §5a). Onbekende codes → tolerante terugval + waarschuwing.
fn map_adjacency(
    begr: &crate::parse::Entity,
    vlak_type: VlakType,
    warnings: &mut Vec<String>,
) -> BengAdjacency {
    match vlak_type {
        // Vloer boven buitenlucht (`VLAK_VLOER_BOVBUI`) draagt geen BEGR_VLOER-
        // code: hij grenst per definitie aan buitenlucht, horizontaal. Zonder
        // deze tak viel hij op de grond-terugval (met verplichte omtrek P).
        VlakType::VloerBovenBuitenlucht => BengAdjacency::Buitenlucht {
            orientatie: Orientation::Horizontaal,
        },
        VlakType::Vloer | VlakType::Bodem => {
            match begr.prop("BEGR_VLOER") {
                Some("VL_MV_KR") => BengAdjacency::VloerOpMaaiveldBovenKruipruimte,
                Some("VL_MV_GRSP") => BengAdjacency::VloerOpMaaiveldBovenGrond,
                Some("VL_MV_KLDR") => BengAdjacency::VloerOpMaaiveldBovenOnverwarmdeKelder,
                Some("VL_OMV_KR") => BengAdjacency::VloerOnderMaaiveldBovenKruipruimte,
                Some("VL_OMV_GRSP") => BengAdjacency::VloerOnderMaaiveldBovenGrond,
                Some("VL_OMV_KLDR") => BengAdjacency::VloerOnderMaaiveldBovenOnverwarmdeKelder,
                // Drijvende woning: vloer grenst aan open water (geen grond-P/A,
                // dus géén omtrek-eis) — Uniec `VL_WATER`.
                Some("VL_WATER") => BengAdjacency::Water,
                other => {
                    warnings.push(format!(
                        "BEGR {}: onbekende BEGR_VLOER {:?} → vloer-op-maaiveld-boven-grond aangenomen",
                        kort(&begr.data_id),
                        other
                    ));
                    BengAdjacency::VloerOpMaaiveldBovenGrond
                }
            }
        }
        VlakType::Gevel | VlakType::Kelderwand => match begr.prop("BEGR_GEVEL") {
            // Onderwaterlijn-gevel van een drijvende woning grenst aan open water
            // — Uniec `GVL_WATER` (draagt geen kompas-oriëntatie).
            Some("GVL_WATER") => BengAdjacency::Water,
            code => match orientation_from_code(code, "GVL_BTNL_") {
                Some(o) => BengAdjacency::Buitenlucht { orientatie: o },
                // Kelderwand zonder buitenlucht-code: wand tegen grond.
                None if vlak_type == VlakType::Kelderwand => BengAdjacency::KelderwandGrond,
                None => adjacency_fallback_or_buitenlucht(begr, "gevel", warnings),
            },
        },
        VlakType::Dak => match orientation_from_code(begr.prop("BEGR_DAK"), "DAK_BTNL_") {
            Some(o) => BengAdjacency::Buitenlucht { orientatie: o },
            None => adjacency_fallback_or_buitenlucht(begr, "dak", warnings),
        },
    }
}

fn adjacency_fallback_or_buitenlucht(
    begr: &crate::parse::Entity,
    what: &str,
    warnings: &mut Vec<String>,
) -> BengAdjacency {
    warnings.push(format!(
        "BEGR {} ({}): geen buitenlucht-oriëntatiecode → noord aangenomen",
        kort(&begr.data_id),
        what
    ));
    BengAdjacency::Buitenlucht {
        orientatie: Orientation::Noord,
    }
}

/// `GVL_BTNL_N`/`DAK_BTNL_HOR` → [`Orientation`]. `prefix` is `GVL_BTNL_` of
/// `DAK_BTNL_`; het suffix is de kompas-/HOR-code.
fn orientation_from_code(code: Option<&str>, prefix: &str) -> Option<Orientation> {
    let suffix = code?.strip_prefix(prefix)?;
    Some(match suffix {
        "N" => Orientation::Noord,
        "NO" => Orientation::NoordOost,
        "O" => Orientation::Oost,
        "ZO" => Orientation::ZuidOost,
        "Z" => Orientation::Zuid,
        "ZW" => Orientation::ZuidWest,
        "W" => Orientation::West,
        "NW" => Orientation::NoordWest,
        "HOR" => Orientation::Horizontaal,
        _ => return None,
    })
}

// ---------------------------------------------------------------------------
// Ramen/deuren
// ---------------------------------------------------------------------------

/// Aantal exemplaren van een plaatsing (`CONSTRT_AANT`, "2" of "2,0").
///
/// Leeg telt als één; een waarde die geen positief geheel getal is ook, met een
/// waarschuwing.
fn window_count(constrt: &Entity, warnings: &mut Vec<String>) -> u32 {
    let Some(raw) = constrt.prop("CONSTRT_AANT") else {
        return 1;
    };
    match parse_num(raw) {
        Some(n) if (1.0..=f64::from(u16::MAX)).contains(&n) && n.fract() == 0.0 => n as u32,
        _ => {
            warnings.push(format!(
                "CONSTRT {}: CONSTRT_AANT = {raw:?} is geen aantal → 1 aangenomen",
                kort(&constrt.data_id)
            ));
            1
        }
    }
}

fn map_windows(
    idx: &EntityIndex,
    begr: &Entity,
    ctx: &mut GeoCtx,
    warnings: &mut Vec<String>,
) -> Vec<BengWindowPlacement> {
    let mut ramen = Vec::new();
    for constrt in idx.children_of(begr, "CONSTRT") {
        let Some(lib_id) = constrt.prop("CONSTRT_LIB") else {
            warnings.push(format!(
                "CONSTRT {} mist CONSTRT_LIB → overgeslagen",
                kort(&constrt.data_id)
            ));
            continue;
        };
        let aantal = window_count(constrt, warnings);

        // Resolve het kozijnmerk. Bij de per-merk-modus (AC gevuld) verwijst de
        // plaatsing naar de gedeelde WindowDef; bij de per-raam-modus (AC leeg)
        // synthetiseren we een plaatsing-eigen WindowDef uit CONSTRT_OPP.
        let Some(kozijn_ref) = resolve_window_ref(constrt, lib_id, aantal, ctx, warnings) else {
            continue;
        };

        let belemmering = map_obstruction(idx, constrt, warnings);

        let zonwering = map_shading(constrt, warnings);

        // ZOMERNVENT_NAANW = "niet aanwezig" → false; elke andere waarde → true.
        let zomernachtventilatie = matches!(constrt.prop("CONSTRT_ZNVENT"), Some(v) if v != "ZOMERNVENT_NAANW");

        ramen.push(BengWindowPlacement {
            kozijn_ref,
            aantal,
            belemmering,
            zonwering,
            zomernachtventilatie,
        });
    }
    ramen
}

/// Toegestane afwijking tussen `h_o` uit hoogte/afstand en `tan(hoek)` voordat
/// de importer waarschuwt (Uniec rondt de hoek af op hele graden).
const H_O_HOEK_TOLERANTIE: f64 = 0.03;

/// `CONSTRT_BESCH` (+ `BELEMMERING`-child) → [`Obstruction`], NTA 8800 §17.3.2.
///
/// - `BELEMTYPE_MIN` → minimale belemmering (a).
/// - `BELEMTYPE_VOLLEDIG` → volledige belemmering (e).
/// - `BELEMTYPE_CO_EN_ZIJ` (constant overstek, met eventuele zijbelemmering):
///   overstek (c) met `h_o = BELEMM_HOOGTE_OVERST / BELEMM_HOR_A_OVERST`
///   (relatieve hoogte, §17.3.1); zijn er ook zijbelemmeringen ingevuld, dan
///   overige belemmering (g) met dat overstek.
/// - `BELEMTYPE_OVERIG` → overige belemmering (g), zonder overstek.
/// - `BELEMTYPE_ZIJ*` → zijbelemmering (d) is niet gemodelleerd; benaderd als
///   minimaal (ongewijzigd t.o.v. V1), met waarschuwing.
fn map_obstruction(idx: &EntityIndex, constrt: &Entity, warnings: &mut Vec<String>) -> Obstruction {
    let short = kort(&constrt.data_id);
    match constrt.prop("CONSTRT_BESCH") {
        None | Some("n.v.t.") => Obstruction::None,
        Some("BELEMTYPE_MIN") => Obstruction::Minimal,
        Some("BELEMTYPE_VOLLEDIG") => Obstruction::Full,
        Some("BELEMTYPE_OVERIG") => Obstruction::Other { overhang_h_o: None },
        Some("BELEMTYPE_CO_EN_ZIJ") => {
            let belem = idx.child_of(constrt, "BELEMMERING");
            let h_o = belem.and_then(|b| overhang_h_o(b, &short, warnings));
            let zij = belem.is_some_and(|b| {
                ["BELEMM_HOR_A_LINKS", "BELEMM_HOR_A_RECHTS", "BELEMM_HOEK_LINKS", "BELEMM_HOEK_RECHTS"]
                    .iter()
                    .any(|k| b.num(k).is_some_and(|v| v > 0.0))
            });
            match (h_o, zij) {
                (Some(h_o), false) => Obstruction::Overhang { h_o },
                (h_o, _) => {
                    warnings.push(format!(
                        "CONSTRT {short}: overstek met zijbelemmering of zonder overstekmaten → \
                         overige belemmering (§17.3.2 g)"
                    ));
                    Obstruction::Other { overhang_h_o: h_o }
                }
            }
        }
        Some(code) if code.starts_with("BELEMTYPE_ZIJ") => {
            warnings.push(format!(
                "CONSTRT {short}: zijbelemmering {code} → benaderd als 'minimal' \
                 (§17.3.2 d / tabel 17.10-17.11 niet gemodelleerd)"
            ));
            Obstruction::Minimal
        }
        Some(other) => {
            warnings.push(format!("CONSTRT {short}: onbekende belemmering {other} → 'minimal'"));
            Obstruction::Minimal
        }
    }
}

/// Relatieve overstekhoogte `h_o` uit een `BELEMMERING`-entiteit: hoogte /
/// horizontale afstand; zonder maten `tan(BELEMM_HOEK_OVERST)`. Bij beide
/// aanwezig en strijdig volgt een waarschuwing (de maten gaan voor).
fn overhang_h_o(belem: &Entity, short: &str, warnings: &mut Vec<String>) -> Option<f64> {
    let uit_maten = match (belem.num("BELEMM_HOOGTE_OVERST"), belem.num("BELEMM_HOR_A_OVERST")) {
        // Afgerond op 0,001: de bronmaten hebben twee decimalen.
        (Some(h), Some(a)) if h > 0.0 && a > 0.0 => Some((h / a * 1000.0).round() / 1000.0),
        _ => None,
    }
    // Afronding kan een heel klein overstek op 0 zetten; h_o moet > 0 zijn.
    .filter(|&h_o| h_o > 0.0);
    let uit_hoek = belem
        .num("BELEMM_HOEK_OVERST")
        .filter(|&deg| deg > 0.0 && deg < 90.0)
        .map(|deg| deg.to_radians().tan());
    if let (Some(m), Some(h)) = (uit_maten, uit_hoek) {
        if (m - h).abs() > H_O_HOEK_TOLERANTIE {
            warnings.push(format!(
                "CONSTRT {short}: overstek h_o uit maten {m:.3} wijkt af van tan(hoek) {h:.3} → maten aangehouden"
            ));
        }
    }
    uit_maten.or(uit_hoek)
}

/// Resolve de kozijn-referentie van één plaatsing en retourneer de te gebruiken
/// `WindowDef`-id, of `None` als het merk onbruikbaar is (dangling / geen U).
///
/// - **Per-merk-modus** (`LibWindow::area` gevuld): de plaatsing hergebruikt de
///   up-front opgenomen gedeelde def; id = `LIBCONSTRT`-GUID.
/// - **Per-raam-modus** (`area` leeg): het oppervlak staat op `CONSTRT_OPP`; we
///   synthetiseren een plaatsing-eigen def (id = `CONSTRT`-GUID, oppervlak =
///   `CONSTRT_OPP / aantal`) en voegen die aan de bibliotheek toe.
fn resolve_window_ref(
    constrt: &Entity,
    lib_id: &str,
    aantal: u32,
    ctx: &mut GeoCtx,
    warnings: &mut Vec<String>,
) -> Option<String> {
    let Some(lib) = ctx.lib_windows.get(lib_id) else {
        warnings.push(format!(
            "CONSTRT {}: kozijnmerk {} niet gevonden → raam overgeslagen",
            kort(&constrt.data_id),
            kort(lib_id)
        ));
        return None;
    };

    // Per-merk-modus: de gedeelde def staat al in de bibliotheek.
    if lib.area.is_some() {
        return Some(lib_id.to_string());
    }

    // Per-raam-modus: oppervlak per exemplaar uit CONSTRT_OPP.
    let Some(opp) = constrt.num("CONSTRT_OPP") else {
        warnings.push(format!(
            "CONSTRT {}: per-raam-modus zonder CONSTRT_OPP → raam overgeslagen",
            kort(&constrt.data_id)
        ));
        return None;
    };
    let per_exemplaar = opp / f64::from(aantal.max(1));
    if per_exemplaar <= 0.0 {
        warnings.push(format!(
            "CONSTRT {}: niet-positief raamoppervlak → overgeslagen",
            kort(&constrt.data_id)
        ));
        return None;
    }
    let synth_id = constrt.data_id.clone();
    if ctx.window_ids.insert(synth_id.clone()) {
        let (kind, u, ggl, omschrijving) =
            (lib.kind, lib.u, lib.ggl, lib.omschrijving.clone());
        ctx.window_defs.push(WindowDef {
            id: synth_id.clone(),
            omschrijving,
            kind,
            u_w_per_m2k: u,
            ggl,
            area_m2: per_exemplaar,
            frame_fraction: None,
        });
    }
    Some(synth_id)
}

/// `CONSTRT_ZONW` → optionele [`MovableSunShading`]. `ZONW_GEEN`/leeg → geen
/// zonwering. Overige codes worden in V1 nog niet naar `F_c`/regime vertaald →
/// waarschuwing + `None`.
fn map_shading(
    constrt: &crate::parse::Entity,
    warnings: &mut Vec<String>,
) -> Option<MovableSunShading> {
    match constrt.prop("CONSTRT_ZONW") {
        None | Some("ZONW_GEEN") => None,
        Some(code) => {
            warnings.push(format!(
                "CONSTRT {}: zonwering {} nog niet gemapt (V1) → geen zonwering",
                kort(&constrt.data_id),
                code
            ));
            None
        }
    }
}

#[cfg(test)]
mod gebruiksfunctie_tests {
    use super::*;

    #[test]
    fn kind_wordt_geen_industrie() {
        assert_eq!(
            gebruiksfunctie_from_code("GF_KINDEROPV").map(|(f, _)| f),
            Some(BblGebruiksfunctie::BijeenkomstKinderopvang)
        );
        assert_eq!(
            gebruiksfunctie_from_code("GF_INDUSTRIE").map(|(f, _)| f),
            Some(BblGebruiksfunctie::Industriefunctie)
        );
        assert_eq!(gebruiksfunctie_from_code("GF_BIJEENOVER"), Some((BblGebruiksfunctie::BijeenkomstOverig, true)));
    }

    #[test]
    fn substring_elders_in_de_code_geeft_geen_functie() {
        // "BINDING" bevat "IND", "XKANT" bevat "KANT": geen functie.
        assert_eq!(gebruiksfunctie_from_code("GF_BINDING"), None);
        assert_eq!(gebruiksfunctie_from_code("GF_XKANT"), None);
        assert_eq!(
            gebruiksfunctie_from_code("GF_KANTOOR").map(|(f, _)| f),
            Some(BblGebruiksfunctie::Kantoorfunctie)
        );
    }
}
