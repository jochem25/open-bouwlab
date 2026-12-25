//! Afwijkende invoer: geen paniek, geen stille aannames.
//! Herkomst: review O-2026-12-24-01 deel B (H-1, H-2, H-3, M-1 t/m M-4, M-7, L-1, L-2, L-4).

use std::io::{Cursor, Write};
use std::time::Instant;

use openaec_project_shared::energy::{DhwGeneratorType, HeatGeneratorType};
use serde_json::json;
use uniec3_import::{import_uniec3, Uniec3ImportError};

fn ent(entity: &str, id: &str, props: &[(&str, &str)]) -> serde_json::Value {
    json!({
        "NTAEntityId": entity,
        "NTAEntityDataId": id,
        "Order": 100.0,
        "NTAPropertyDatas": props.iter().map(|(k, v)| json!({"NTAPropertyId": k, "Value": v})).collect::<Vec<_>>(),
    })
}
fn rel(parent: &str, child: &str) -> serde_json::Value {
    json!({"ParentId": parent, "ChildId": child})
}
fn write_entry<W: Write + std::io::Seek>(zip: &mut zip::ZipWriter<W>, name: &str, bytes: &[u8]) {
    zip.start_file(name, zip::write::SimpleFileOptions::default())
        .unwrap();
    zip.write_all(&[0xEF, 0xBB, 0xBF]).unwrap();
    zip.write_all(bytes).unwrap();
}
fn write_json<W: Write + std::io::Seek>(
    zip: &mut zip::ZipWriter<W>,
    name: &str,
    v: &serde_json::Value,
) {
    write_entry(zip, name, serde_json::to_string(v).unwrap().as_bytes());
}

/// Minimale geldige kern (UNIT/RZ/vloer/gevel+raam) waar extra entities en
/// relaties aan toegevoegd kunnen worden.
fn base_entities() -> Vec<serde_json::Value> {
    vec![
        ent("UNIT", "u1", &[("UNIT_TYPEWON", "TWON_VRIJ_K")]),
        ent(
            "UNIT-RZ",
            "ur1",
            &[("UNIT-RZAG", "50,00"), ("UNIT-RZID", "rz1")],
        ),
        ent(
            "RZ",
            "rz1",
            &[
                ("RZ_OMSCHR", "woning"),
                ("RZ_BOUWW_VL", "CONSTRM_FL_10"),
                ("RZ_BOUWW_W", "CONSTRM_W_10"),
            ],
        ),
        ent(
            "LIBCONSTRD",
            "ld1",
            &[
                ("LIBCONSTRD_TYPE", "LIBVLAK_VLOER"),
                ("LIBCONSTRD_RC", "3,50"),
            ],
        ),
        ent(
            "LIBCONSTRD",
            "ld2",
            &[
                ("LIBCONSTRD_TYPE", "LIBVLAK_GEVEL"),
                ("LIBCONSTRD_RC", "4,50"),
            ],
        ),
        ent(
            "LIBCONSTRT",
            "lt1",
            &[
                ("LIBCONSTRT_TYPE", "TRANSTYPE_RAAM"),
                ("LIBCONSTRT_U", "1,20"),
                ("LIBCONSTRT_G", "0,50"),
                ("LIBCONSTRT_AC", "2,00"),
            ],
        ),
        ent(
            "BEGR",
            "b1",
            &[
                ("BEGR_VLAK", "VLAK_VLOER"),
                ("BEGR_VLOER", "VL_MV_GRSP"),
                ("BEGR_A", "50,00"),
            ],
        ),
        ent("CONSTRD", "cd1", &[("CONSTRD_LIB", "ld1")]),
        ent("CONSTRKENMV", "kv1", &[("KENMV_OMTR_VL", "30,00")]),
        ent(
            "BEGR",
            "b2",
            &[
                ("BEGR_VLAK", "VLAK_GEVEL"),
                ("BEGR_GEVEL", "GVL_BTNL_Z"),
                ("BEGR_A", "20,00"),
                ("BEGR_HEL", "90"),
            ],
        ),
        ent("CONSTRD", "cd2", &[("CONSTRD_LIB", "ld2")]),
        ent(
            "CONSTRT",
            "ct1",
            &[
                ("CONSTRT_LIB", "lt1"),
                ("CONSTRT_AANT", "1"),
                ("CONSTRT_BESCH", "BELEMTYPE_MIN"),
                ("CONSTRT_ZONW", "ZONW_GEEN"),
                ("CONSTRT_ZNVENT", "ZOMERNVENT_NAANW"),
            ],
        ),
    ]
}
fn base_relations() -> Vec<serde_json::Value> {
    vec![
        rel("u1", "ur1"),
        rel("ur1", "b1"),
        rel("ur1", "b2"),
        rel("b1", "cd1"),
        rel("b1", "kv1"),
        rel("b2", "cd2"),
        rel("b2", "ct1"),
    ]
}
fn base_summary() -> serde_json::Value {
    json!({"GEB_OMSCHR": "repro", "GEB_TYPEGEB": "TGEB_GRWON", "EP_BENG1": "95,00"})
}
fn archive(
    entities: Vec<serde_json::Value>,
    relations: Vec<serde_json::Value>,
    summary: serde_json::Value,
) -> Vec<u8> {
    archive_buildings(entities, relations, summary, json!([{"BuildingId": 1}]))
}
fn archive_buildings(
    entities: Vec<serde_json::Value>,
    relations: Vec<serde_json::Value>,
    summary: serde_json::Value,
    buildings: serde_json::Value,
) -> Vec<u8> {
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    write_json(
        &mut zip,
        "meta.json",
        &json!({"Version": 2, "App": "NTA8800, Version=9.9.9.9"}),
    );
    write_json(&mut zip, "buildings.json", &buildings);
    write_json(&mut zip, "buildings/1/entities.json", &json!(entities));
    write_json(&mut zip, "buildings/1/relations.json", &json!(relations));
    write_json(&mut zip, "buildings/1/summary.json", &summary);
    zip.finish().unwrap().into_inner()
}

// R1 - panic op niet-ASCII data_id (byte-slice [..8] in warning-tekst)
#[test]
fn non_ascii_data_id_in_warning_path_must_not_panic() {
    // "€€€" = 9 bytes; byte-index 8 ligt midden in een char. Onbekend
    // LIBCONSTRD_TYPE forceert het warning-pad met `&e.data_id[..8]`.
    let mut e = base_entities();
    e.push(ent(
        "LIBCONSTRD",
        "\u{20ac}\u{20ac}\u{20ac}",
        &[
            ("LIBCONSTRD_TYPE", "LIBVLAK_ONBEKEND"),
            ("LIBCONSTRD_RC", "1,00"),
        ],
    ));
    let bytes = archive(e, base_relations(), base_summary());
    let r = std::panic::catch_unwind(|| import_uniec3(&bytes));
    assert!(
        r.is_ok(),
        "import_uniec3 PANICT op niet-ASCII entity-id (publieke route -> 500 i.p.v. 422)"
    );
}

#[test]
fn non_ascii_lib_ref_in_constrt_must_not_panic() {
    let mut e = base_entities();
    // CONSTRT verwijst naar niet-bestaand merk met niet-ASCII GUID -> warning-pad `&lib_id[..8]`.
    e.push(ent(
        "CONSTRT",
        "ct2",
        &[
            ("CONSTRT_LIB", "\u{20ac}\u{20ac}\u{20ac}"),
            ("CONSTRT_AANT", "1"),
        ],
    ));
    let mut r = base_relations();
    r.push(rel("b2", "ct2"));
    let bytes = archive(e, r, base_summary());
    let res = std::panic::catch_unwind(|| import_uniec3(&bytes));
    assert!(
        res.is_ok(),
        "import_uniec3 PANICT op niet-ASCII CONSTRT_LIB"
    );
}

// R2 - twee gebouwen in buildings.json: alleen het eerste, zonder waarschuwing
#[test]
fn multi_building_archive_warns() {
    let bytes = archive_buildings(
        base_entities(),
        base_relations(),
        base_summary(),
        json!([{"BuildingId": 1}, {"BuildingId": 2}]),
    );
    let r = import_uniec3(&bytes).expect("import slaagt");
    assert!(
        r.warnings
            .iter()
            .any(|w| w.to_lowercase().contains("gebouw")),
        "tweede gebouw stil genegeerd, warnings={:?}",
        r.warnings
    );
}

// R3 - twee INSTALLATIE van hetzelfde type: laatste wint stil
#[test]
fn duplicate_installation_type_warns() {
    let mut e = base_entities();
    e.extend([
        ent("INSTALLATIE", "i1", &[("INSTALL_TYPE", "INST_VERW")]),
        ent("VERW", "v1", &[]),
        ent(
            "VERW-OPWEK",
            "o1",
            &[
                ("VERW-OPWEK_POMP", "VERW-OPWEK_POMP_BUWA"),
                ("VERW-OPWEK_COP_NON", "4,00"),
            ],
        ),
        ent("INSTALLATIE", "i2", &[("INSTALL_TYPE", "INST_VERW")]),
        ent("VERW", "v2", &[]),
        ent("VERW-OPWEK", "o2", &[("VERW-OPWEK_COP_NON", "0,95")]),
    ]);
    let mut r = base_relations();
    r.extend([
        rel("i1", "v1"),
        rel("v1", "o1"),
        rel("i2", "v2"),
        rel("v2", "o2"),
    ]);
    let res = import_uniec3(&bytes_of(e, r)).unwrap();
    let h = res
        .project
        .energy
        .as_ref()
        .unwrap()
        .heating
        .as_ref()
        .unwrap();
    assert_eq!(h.generator, HeatGeneratorType::HeatPumpAir);
    assert!(
        res.warnings.iter().any(|w| w.to_lowercase().contains("install")),
        "twee INST_VERW-installaties, geen waarschuwing; laatste (ketel) overschrijft eerste (warmtepomp)"
    );
}
fn bytes_of(e: Vec<serde_json::Value>, r: Vec<serde_json::Value>) -> Vec<u8> {
    archive(e, r, base_summary())
}

// R4 - INFILUNIT_QV leeg, INFILUNIT_QV_NON gevuld: forfait gaat verloren
#[test]
fn infiltration_falls_back_to_non() {
    let mut e = base_entities();
    e.push(ent(
        "INFILUNIT",
        "if1",
        &[("INFILUNIT_QV", ""), ("INFILUNIT_QV_NON", "0,98")],
    ));
    let mut r = base_relations();
    r.push(rel("u1", "if1"));
    let res = import_uniec3(&bytes_of(e, r)).unwrap();
    assert_eq!(
        res.project.shared.q_v10_spec_dm3_s_m2,
        Some(0.98),
        "q_v10;spec forfait (_NON) niet overgenomen"
    );
}

// R5 - CONSTRT_AANT met decimaal: stil 1
#[test]
fn constrt_aant_decimal_is_not_silently_one() {
    let mut e = base_entities();
    e.retain(|x| x["NTAEntityDataId"] != "ct1");
    e.push(ent(
        "CONSTRT",
        "ct1",
        &[("CONSTRT_LIB", "lt1"), ("CONSTRT_AANT", "2,0")],
    ));
    let res = import_uniec3(&bytes_of(e, base_relations())).unwrap();
    let geo = res.project.beng_geometry.as_ref().unwrap();
    let raam = &geo.zones[0].gevels[1].ramen[0];
    assert!(
        raam.aantal == 2 || res.warnings.iter().any(|w| w.contains("AANT")),
        "CONSTRT_AANT='2,0' -> aantal={} zonder waarschuwing",
        raam.aantal
    );
}

// R7 - geen VERW-OPWEK_POMP -> HR-ketel zonder waarschuwing (VERW-OPWEK_TYPE genegeerd)
#[test]
fn unknown_heat_generator_type_without_pomp_warns() {
    let mut e = base_entities();
    e.extend([
        ent("INSTALLATIE", "i1", &[("INSTALL_TYPE", "INST_VERW")]),
        ent("VERW", "v1", &[]),
        // Fictieve code voor bv. stadsverwarming/biomassa/elektrisch: geen POMP-veld.
        ent(
            "VERW-OPWEK",
            "o1",
            &[
                ("VERW-OPWEK_TYPE", "VERW-OPWEK_TYPE_X"),
                ("VERW-OPWEK_REND_NON", "1,00"),
            ],
        ),
    ]);
    let mut r = base_relations();
    r.extend([rel("i1", "v1"), rel("v1", "o1")]);
    let res = import_uniec3(&bytes_of(e, r)).unwrap();
    let h = res
        .project
        .energy
        .as_ref()
        .unwrap()
        .heating
        .as_ref()
        .unwrap();
    assert!(
        h.generator == HeatGeneratorType::HrBoiler
            && res.warnings.iter().any(|w| w.contains("niet herkend")),
        "opwekker zonder POMP-veld wordt stil HR-ketel (VERW-OPWEK_TYPE={:?} niet gelezen)",
        "VERW-OPWEK_TYPE_X"
    );
}

// R8 - TAPW-OPWEK_REND (gebruikerswaarde) genegeerd, alleen _NON gelezen
#[test]
fn dhw_user_efficiency_wins_over_non() {
    let mut e = base_entities();
    e.extend([
        ent("INSTALLATIE", "i1", &[("INSTALL_TYPE", "INST_TAPW")]),
        ent("TAPW", "t1", &[]),
        ent(
            "TAPW-OPWEK",
            "o1",
            &[
                ("TAPW-OPWEK_TYPE", "TAPW-OPWEK_TYPE_1"),
                ("TAPW-OPWEK_REND", "0,80"),
                ("TAPW-OPWEK_REND_NON", "0,70"),
            ],
        ),
    ]);
    let mut r = base_relations();
    r.extend([rel("i1", "t1"), rel("t1", "o1")]);
    let res = import_uniec3(&bytes_of(e, r)).unwrap();
    let d = res.project.energy.as_ref().unwrap().dhw.as_ref().unwrap();
    assert_eq!(d.generator, DhwGeneratorType::HrCombiBoiler);
    assert_eq!(
        d.efficiency,
        Some(0.80),
        "gebruikers-REND 0,80 genegeerd t.g.v. _NON 0,70"
    );
}

// R9 - GEB_TYPEGEB ontbreekt -> woning zonder waarschuwing
#[test]
fn missing_geb_typegeb_warns() {
    let res = import_uniec3(&archive(
        base_entities(),
        base_relations(),
        json!({"GEB_OMSCHR": "x"}),
    ))
    .unwrap();
    assert!(
        !res.warnings.is_empty(),
        "GEB_TYPEGEB ontbreekt, stil 'woning' aangenomen"
    );
}

// R10 - WTW-gate: WARMTETERUG_WTW_NIET met gevuld REND (zoals in echte export 2176)
#[test]
fn wtw_rend_with_wtw_niet_is_dropped() {
    let mut e = base_entities();
    e.extend([
        ent("INSTALLATIE", "i1", &[("INSTALL_TYPE", "INST_VENT")]),
        ent(
            "VENT",
            "v1",
            &[
                ("VENT_VARIANT", "VARIANT_D5a"),
                ("VENT_SYS", "VENTSYS_MECHC"),
            ],
        ),
        ent(
            "WARMTETERUG",
            "w1",
            &[
                ("WARMTETERUG_WTW", "WARMTETERUG_WTW_NIET"),
                ("WARMTETERUG_REND", "0,927"),
            ],
        ),
    ]);
    let mut r = base_relations();
    r.extend([rel("i1", "v1"), rel("v1", "w1")]);
    let res = import_uniec3(&bytes_of(e, r)).unwrap();
    let v = res
        .project
        .energy
        .as_ref()
        .unwrap()
        .ventilation
        .as_ref()
        .unwrap();
    // De betekenis van WARMTETERUG_WTW is niet bevestigd: niet raden, wel melden.
    assert_eq!(v.wtw_efficiency, None);
    assert!(
        res.warnings.iter().any(|w| w.contains("WTW-rendement")),
        "{:?}",
        res.warnings
    );
}

#[test]
fn entry_boven_de_limiet_wordt_geweigerd() {
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    write_json(&mut zip, "meta.json", &json!({"Version": 2}));
    write_json(&mut zip, "buildings.json", &json!([{"BuildingId": 1}]));
    write_entry(
        &mut zip,
        "buildings/1/entities.json",
        &vec![b' '; 9 * 1024 * 1024],
    );
    let bytes = zip.finish().unwrap().into_inner();
    assert!(matches!(
        import_uniec3(&bytes),
        Err(Uniec3ImportError::EntryTooLarge { .. })
    ));
}

// R12 - cyclische relaties: geen hang
#[test]
fn cyclic_relations_do_not_hang() {
    let mut r = base_relations();
    r.extend([rel("b2", "ur1"), rel("ur1", "ur1"), rel("ct1", "b2")]);
    let t = Instant::now();
    let _ = import_uniec3(&bytes_of(base_entities(), r));
    assert!(t.elapsed().as_secs() < 5);
}

#[test]
fn punt_is_duizendtal_bij_een_komma() {
    let mut e = base_entities();
    e.retain(|x| x["NTAEntityDataId"] != "ur1");
    e.push(ent(
        "UNIT-RZ",
        "ur1",
        &[("UNIT-RZAG", "1.250,50"), ("UNIT-RZID", "rz1")],
    ));
    let res = import_uniec3(&bytes_of(e, base_relations())).unwrap();
    assert_eq!(
        res.project.beng_geometry.as_ref().unwrap().zones[0].a_g_m2,
        1250.5
    );
}

#[test]
fn bouwjaar_en_forfait_infiltratie_komen_mee() {
    let mut e = base_entities();
    e.push(ent("GEB", "g1", &[("GEB_OPLVJR", "2024")]));
    let res = import_uniec3(&bytes_of(e, base_relations())).unwrap();
    assert_eq!(res.project.shared.construction_year, Some(2024));
}
