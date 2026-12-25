//! OBL-3 (O-2026-12-24-06), bevindingen D-01, D-16 en H-4 uit de review van
//! 24-12-2026: enum-waarden komen ongewijzigd door de roundtrip, onbekende
//! waarden geven een fout en constructies houden volgorde en id.
use isso51_ifcx::error::IfcxError;
use isso51_ifcx::namespace::ns;
use isso51_ifcx::{calculate_ifcx, compose, project_from_ifcx, project_from_ifcx_with_warnings, project_to_ifcx, IfcxDocument};
use isso51_core::model::*;
use isso51_core::model::construction::ConstructionElement;

fn el(id: &str, desc: &str, bt: BoundaryType) -> ConstructionElement {
    ConstructionElement {
        id: id.to_string(),
        description: desc.to_string(),
        area: 10.0,
        u_value: 0.2,
        boundary_type: bt,
        material_type: MaterialType::Masonry,
        temperature_factor: None,
        adjacent_room_id: None,
        adjacent_temperature: None,
        vertical_position: VerticalPosition::Wall,
        use_forfaitaire_thermal_bridge: false,
        custom_delta_u_tb: None,
        ground_params: None,
        has_embedded_heating: false,
        catalog_ref: None,
        uw_breakdown: None,
    }
}

fn project_met(constructions: Vec<ConstructionElement>) -> Project {
    let mut project = Project {
        info: ProjectInfo { name: "Review D".into(), project_number: None, address: None,
            client: None, date: None, engineer: None, notes: None },
        building: Building { building_type: BuildingType::Detached, qv10: 100.0,
            total_floor_area: 120.0, security_class: SecurityClass::B, has_night_setback: false,
            warmup_time: 2.0, building_height: None, num_floors: 2,
            infiltration_method: InfiltrationMethod::PerExteriorArea, dwelling_class: None,
            construction_variant: None, construction_year: None,
            aggregation_method: Default::default(), heating_control_type: Default::default(),
            c_eff: None, built_after_2015: true, all_floor_heating: false,
            thermal_bridge_situation: None },
        climate: DesignConditions::default(),
        ventilation: VentilationConfig { system_type: VentilationSystemType::SystemC,
            has_heat_recovery: false, heat_recovery_efficiency: None, frost_protection: None,
            supply_temperature: None, has_preheating: false, preheating_temperature: None },
        rooms: vec![],
    };
    let room = Room {
        id: "r1".into(),
        name: "Kamer".into(),
        function: RoomFunction::LivingRoom,
        custom_temperature: None,
        floor_area: 20.0,
        height: 2.6,
        constructions,
        heating_system: HeatingSystem::RadiatorLt,
        ventilation_rate: None,
        has_mechanical_exhaust: false,
        has_mechanical_supply: false,
        fraction_outside_air: 1.0,
        unheated: false,
        supply_air_temperature: None,
        air_source_room_id: None,
        internal_air_temperature: None,
        clamp_positive: true,
    };
    project.rooms = vec![room];
    project
}

fn vijf_grenstypen() -> Vec<ConstructionElement> {
    vec![
        el("c1", "gevel", BoundaryType::Exterior),
        el("c2", "vloer grond", BoundaryType::Ground),
        el("c3", "wand buurpand", BoundaryType::AdjacentBuilding),
        el("c4", "wand onverwarmd", BoundaryType::UnheatedSpace),
        el("c5", "wand water", BoundaryType::Water),
    ]
}

/// Document waarin een attribuutveld door een andere waarde is vervangen.
fn met_veld(class: &str, key: &str, veld: &str, waarde: serde_json::Value) -> IfcxDocument {
    let mut doc = project_to_ifcx(&project_met(vec![el("c1", "gevel", BoundaryType::Exterior)]));
    let entry = doc
        .data
        .iter_mut()
        .find(|e| e.ifc_class() == Some(class))
        .expect("entry");
    entry.attributes.get_mut(key).expect("attribuut")[veld] = waarde;
    doc
}

#[test]
fn volgorde_ids_en_grenstypen_overleven_de_roundtrip() {
    let bron = vijf_grenstypen();
    let verwacht: Vec<_> = bron
        .iter()
        .map(|c| (c.id.clone(), c.description.clone(), c.boundary_type))
        .collect();
    let doc = project_to_ifcx(&project_met(bron));
    // Ook na serialisatie: dat is het pad van /calculate/ifcx.
    let json = serde_json::to_string(&doc).unwrap();
    let doc: IfcxDocument = serde_json::from_str(&json).unwrap();
    let back = project_from_ifcx(&doc).expect("roundtrip");
    let gekregen: Vec<_> = back.rooms[0]
        .constructions
        .iter()
        .map(|c| (c.id.clone(), c.description.clone(), c.boundary_type))
        .collect();
    assert_eq!(gekregen, verwacht);
}

#[test]
fn verwarming_en_infiltratie_overleven_de_roundtrip() {
    for heating in [
        HeatingSystem::IrPanelWall,
        HeatingSystem::IrPanelCeiling,
        HeatingSystem::FloorHeatingWithRadiatorHt,
        HeatingSystem::FloorHeatingWithRadiatorLt,
        HeatingSystem::FloorAndWallHeating,
    ] {
        let mut p = project_met(vijf_grenstypen());
        p.rooms[0].heating_system = heating;
        let back = project_from_ifcx(&project_to_ifcx(&p)).unwrap();
        assert_eq!(back.rooms[0].heating_system, heating);
    }
    for methode in [
        InfiltrationMethod::VabiCompat,
        InfiltrationMethod::Nta8800Strict,
        InfiltrationMethod::MeasuredQv10,
    ] {
        let mut p = project_met(vijf_grenstypen());
        p.building.infiltration_method = methode;
        let back = project_from_ifcx(&project_to_ifcx(&p)).unwrap();
        assert_eq!(back.building.infiltration_method, methode);
    }
}

#[test]
fn onbekende_enumwaarde_is_een_fout_met_veldnaam() {
    for (class, key, veld) in [
        ("IfcWall", ns::CONSTRUCTION, "boundary_type"),
        ("IfcWall", ns::CONSTRUCTION, "material_type"),
        ("IfcWall", ns::CONSTRUCTION, "vertical_position"),
        ("IfcSpace", ns::ROOM, "function"),
        ("IfcSpace", ns::ROOM, "heating_system"),
        ("IfcBuilding", ns::BUILDING, "building_type"),
        ("IfcBuilding", ns::BUILDING, "security_class"),
        ("IfcBuilding", ns::BUILDING, "infiltration_method"),
        ("IfcProject", ns::VENTILATION, "system_type"),
    ] {
        let doc = met_veld(class, key, veld, "bestaat_niet".into());
        match project_from_ifcx(&doc) {
            Err(e @ IfcxError::UnknownValue { .. }) => {
                let tekst = e.to_string();
                assert!(tekst.contains(veld) && tekst.contains("bestaat_niet"), "{tekst}");
            }
            anders => panic!("{veld}: verwacht UnknownValue, kreeg {anders:?}"),
        }
    }
}

#[test]
fn onbekende_vorstbeveiliging_geeft_een_melding() {
    let doc = met_veld("IfcProject", ns::VENTILATION, "frost_protection", "bestaat_niet".into());
    let (project, meldingen) = project_from_ifcx_with_warnings(&doc).unwrap();
    assert!(project.ventilation.frost_protection.is_none());
    assert_eq!(meldingen.len(), 1);
    assert!(meldingen[0].contains("frost_protection") && meldingen[0].contains("bestaat_niet"));

    // Zichtbaar in het antwoord van /calculate/ifcx.
    let overlay = calculate_ifcx(&doc).unwrap();
    let op_project: Vec<Vec<String>> =
        overlay.data.iter().filter_map(|e| e.get_attr(ns::CALC_WARNINGS)).collect();
    assert_eq!(op_project, vec![meldingen]);
}

#[test]
fn bekende_vorstbeveiliging_geeft_geen_melding() {
    let doc = met_veld("IfcProject", ns::VENTILATION, "frost_protection", "central_enthalpy".into());
    let (project, meldingen) = project_from_ifcx_with_warnings(&doc).unwrap();
    assert_eq!(project.ventilation.frost_protection, Some(FrostProtectionType::CentralEnthalpy));
    assert!(meldingen.is_empty());
    let overlay = calculate_ifcx(&doc).unwrap();
    assert!(overlay.data.iter().all(|e| !e.attributes.contains_key(ns::CALC_WARNINGS)));
}

#[test]
fn onleesbare_constructie_verdwijnt_niet_stil() {
    let doc = met_veld("IfcWall", ns::CONSTRUCTION, "area", "tien".into());
    assert!(matches!(
        project_from_ifcx(&doc),
        Err(IfcxError::InvalidAttribute { .. })
    ));
}

#[test]
fn gelijke_omschrijvingen_blijven_aparte_kinderen() {
    let mut p = project_met(vec![
        el("c1", "Buitenwand", BoundaryType::Exterior),
        el("c2", "Buitenwand", BoundaryType::Exterior),
    ]);
    let kopie = p.rooms[0].clone();
    p.rooms.push(Room { id: "r2".into(), ..kopie });
    let doc = project_to_ifcx(&p);
    assert_eq!(doc.find_by_class("IfcBuilding")[0].children.len(), 2);
    let back = project_from_ifcx(&doc).unwrap();
    assert_eq!(back.rooms[0].constructions.len(), 2);
}

#[test]
fn compose_houdt_documentvolgorde() {
    let doc = project_to_ifcx(&project_met(vijf_grenstypen()));
    let paden: Vec<_> = compose(&[&doc, &doc]).into_iter().map(|e| e.path).collect();
    let bron: Vec<_> = doc.data.iter().map(|e| e.path.clone()).collect();
    assert_eq!(paden, bron);
}

/// `/calculate/ifcx` moet hetzelfde vermogen geven als de kern op het
/// oorspronkelijke project, ook met een vloer aan open water.
#[test]
fn vermogen_met_watergrens_is_gelijk_na_de_roundtrip() {
    let mut vloer = el("c2", "vloer op water", BoundaryType::Water);
    vloer.vertical_position = VerticalPosition::Floor;
    vloer.area = 20.0;
    let p = project_met(vec![el("c1", "gevel", BoundaryType::Exterior), vloer]);
    let back = project_from_ifcx(&project_to_ifcx(&p)).unwrap();
    let direct = isso51_core::calculate(&p).unwrap().summary.connection_capacity;
    let via_ifcx = isso51_core::calculate(&back).unwrap().summary.connection_capacity;
    assert!(
        (direct - via_ifcx).abs() < 1e-6,
        "direct {direct:.1} W, via IFCX {via_ifcx:.1} W"
    );
}
