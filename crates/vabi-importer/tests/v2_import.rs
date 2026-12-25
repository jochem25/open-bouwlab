use std::path::Path;
use vabi_importer::{extract_elements_database, import_vabi_project_v2};

/// Reference `.vp` files in `tests/references/` are gitignored (klantdata,
/// publieke repo) en bestaan alleen op dev-machines. Skip de test netjes als
/// het bestand ontbreekt (bv. in CI); faal hard op importfouten als het er wél is.
fn reference_exists(vp_path: &Path) -> bool {
    if vp_path.exists() {
        true
    } else {
        eprintln!(
            "SKIPPED: reference file ontbreekt (gitignored, alleen lokaal): {}",
            vp_path.display()
        );
        false
    }
}

#[test]
fn tr03_houtfabriek_imports_to_v2() {
    let vp_path = Path::new("../../tests/references/TR03 - Houtfabriek.vp.zip");
    if !reference_exists(vp_path) {
        return;
    }
    let (db_path, _temp) = extract_elements_database(vp_path).expect("zip extract should succeed");

    let project = import_vabi_project_v2(&db_path).expect("V2 import should succeed");

    assert_eq!(project.schema_version, 2, "schema_version moet 2 zijn");
    // Vier varianten in het bestand: elke ruimte telt één keer.
    assert_eq!(project.geometry.spaces.len(), 65);
    assert!(
        project.shared.gross_floor_area_m2.unwrap_or(0.0) > 100.0,
        "totaal vloeroppervlak moet substantieel zijn, kreeg {:?}",
        project.shared.gross_floor_area_m2
    );
    assert!(
        project.geometry.spaces.iter().all(|s| s.floor_area_m2 > 0.0),
        "alle spaces moeten positieve floor_area hebben"
    );
}

#[test]
fn vabi_24221_opdc_imports_to_v2() {
    let vp_path = Path::new("../../tests/references/24221-20250618.vp");
    if !reference_exists(vp_path) {
        return;
    }
    let (db_path, _temp) = extract_elements_database(vp_path).expect("zip extract should succeed");

    let project = import_vabi_project_v2(&db_path).expect("V2 import should succeed");

    assert_eq!(project.schema_version, 2);
    let spaces = &project.geometry.spaces;
    assert_eq!(spaces.len(), 106);
    let ids: std::collections::BTreeSet<_> = spaces.iter().map(|s| &s.id).collect();
    assert_eq!(ids.len(), 106, "elke ruimte heeft een eigen id");
    assert!(spaces.iter().all(|s| s.floor_area_m2 > 0.0));

    // Vabi-rapport: ruimte 00.01 is 53 m². De verdiepingsvloer erboven telt niet mee.
    let lokaal = spaces.iter().find(|s| s.id == "00.01").expect("ruimte 00.01");
    assert!((lokaal.floor_area_m2 - 53.22).abs() < 0.01, "{}", lokaal.floor_area_m2);

    // qv10 = 0,60 en geen bedrijfsbeperking komen uit het bestand.
    let legacy = &project.calcs.isso53.as_ref().expect("ISSO 53-invoer").legacy;
    assert_eq!(legacy["infiltrationMethod"]["known"]["qv10_kar_class"], "From060To080");
    assert_eq!(legacy["heatingUp"]["setbackActive"], false);

    assert!(project.shared.ventilation_system.is_some());
    let wtw = project.shared.heat_recovery.as_ref().expect("WTW uit Vabi");
    assert!((wtw.efficiency - 0.5).abs() < 1e-9);
}
