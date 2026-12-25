//! Gebruiksfunctie uit het IFC naar `RoomFunction` (OBL-3 stap 5, D-04).

use std::collections::BTreeMap;

use isso51_core::import::thermal::{
    map_thermal_import, room_function_from_term, ThermalImport,
};
use isso51_core::model::RoomFunction;
use serde_json::json;

fn import(rooms: serde_json::Value) -> ThermalImport {
    serde_json::from_value(json!({
        "version": "1.2", "source": "ifc", "exported_at": "2026-12-24T12:00:00Z",
        "rooms": rooms, "constructions": []
    }))
    .unwrap()
}

#[test]
fn termen_gelijk_aan_de_frontend() {
    let terms: BTreeMap<String, Option<RoomFunction>> =
        serde_json::from_str(include_str!("../../../tests/fixtures/room_function_terms.json"))
            .unwrap();
    for (term, expected) in terms {
        assert_eq!(room_function_from_term(&term), expected, "{term:?}");
    }
}

#[test]
fn functie_uit_het_model_bepaalt_de_temperatuur() {
    let result = map_thermal_import(import(json!([
        {"id": "a", "name": "3. wc", "type": "heated", "area_m2": 2.0, "height_m": 2.5, "function": "toiletruimte"},
        {"id": "b", "name": "4. gang", "type": "heated", "area_m2": 8.0, "height_m": 2.5, "function": "Verkeersruimte"},
        {"id": "c", "name": "5. mk", "type": "heated", "area_m2": 3.0, "height_m": 2.5, "function": "meterruimte"},
        {"id": "d", "name": "6. zaal", "type": "heated", "area_m2": 30.0, "height_m": 2.5, "function": "bijeenkomstfunctie"},
        {"id": "e", "name": "7. hok", "type": "heated", "area_m2": 4.0, "height_m": 2.5},
        {"id": "f", "name": "8. garage", "type": "unheated", "area_m2": 20.0, "height_m": 2.5, "function": "woonkamer"}
    ])));
    let temps: Vec<f64> = result
        .project
        .rooms
        .iter()
        .map(|r| r.function.design_temperature())
        .collect();
    assert_eq!(temps, [18.0, 20.0, 15.0, 22.0, 22.0, 15.0]);
    let melding: Vec<_> = result
        .warnings
        .iter()
        .filter(|w| w.contains("zonder herkende ruimtefunctie"))
        .collect();
    assert_eq!(melding.len(), 1);
    assert!(melding[0].starts_with("2 verwarmde"), "{}", melding[0]);
    assert!(melding[0].contains("6. zaal (bijeenkomstfunctie)") && melding[0].contains("7. hok"));
    // De verwarmde meterkast telt mee in het vloeroppervlak, de garage niet.
    assert_eq!(result.project.building.total_floor_area, 47.0);
}

/// G-13: de ontwerptemperatuur uit het model gaat voor die van de functie.
#[test]
fn ontwerptemperatuur_uit_het_model_gaat_voor_de_functie() {
    let result = map_thermal_import(import(json!([
        {"id": "a", "name": "techniek", "type": "heated", "area_m2": 2.0, "height_m": 2.5,
         "function": "technische ruimte", "design_temperature_c": 10.0},
        {"id": "b", "name": "gang", "type": "heated", "area_m2": 8.0, "height_m": 2.5,
         "function": "verkeersruimte"},
        {"id": "c", "name": "garage", "type": "unheated", "area_m2": 20.0, "height_m": 2.5,
         "design_temperature_c": 5.0}
    ])));
    let temps: Vec<Option<f64>> =
        result.project.rooms.iter().map(|r| r.custom_temperature).collect();
    assert_eq!(temps, [Some(10.0), None, None]);
}
