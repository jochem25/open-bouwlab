//! Regressietests voor de thermal-import (review O-2026-12-24-01, A2-01/02/03/05).

use isso51_core::calculate;
use isso51_core::calc::infiltration::compute_norm_qi;
use isso51_core::import::{map_thermal_import, ThermalImport};
use isso51_core::model::enums::{BoundaryType, DwellingClass, InfiltrationMethod};
use serde_json::{json, Value};

fn sample_fixture() -> ThermalImport {
    let json = include_str!("../../../tests/fixtures/thermal-import-sample.json");
    serde_json::from_str(json).expect("fixture thermal-import-sample.json")
}

fn import_json(v: Value) -> ThermalImport {
    serde_json::from_value(v).expect("thermal import json")
}

/// A2-01: openingen op een host-constructie waarvan het netto oppervlak 0 is
/// (vliesgevel of raam dat de hele wand vult) verdwijnen uit het project.
#[test]
fn a2_01_opening_op_volledig_beglaasde_wand_blijft_behouden() {
    let t = import_json(json!({
        "version": "1.1", "source": "review", "exported_at": "2026-12-24T00:00:00Z",
        "rooms": [
            { "id": "r1", "name": "Woonkamer", "type": "heated", "area_m2": 20.0, "height_m": 2.6 },
            { "id": "room-outside", "name": "Buiten", "type": "outside" }
        ],
        "constructions": [
            { "id": "w1", "room_a": "r1", "room_b": "room-outside", "orientation": "wall",
              "gross_area_m2": 6.0,
              "layers": [{ "material": "Kalkzandsteen", "thickness_mm": 100.0 }] }
        ],
        "openings": [
            { "id": "o1", "construction_id": "w1", "type": "curtain_wall",
              "width_mm": 3000.0, "height_mm": 2000.0, "u_value": 1.4 }
        ]
    }));
    let r = map_thermal_import(t);
    let room = &r.project.rooms[0];
    let opening_area: f64 = room
        .constructions
        .iter()
        .filter(|c| c.boundary_type == BoundaryType::Exterior && c.description.contains("vliesgevel"))
        .map(|c| c.area)
        .sum();
    assert!(
        (opening_area - 6.0).abs() < 1e-9,
        "verwacht een vliesgevel-element van 6,0 m2 (U=1,4) in de ruimte; gemeten {opening_area} m2 \
         (elementen: {}). De opening is samen met de 0 m2-host weggegooid.",
        room.constructions.len()
    );
}

/// A2-02: een onverwarmde ruimte uit de export wordt een gewoon te verwarmen
/// vertrek (RoomFunction::Storage, 15 C) en telt mee in het aansluitvermogen.
#[test]
fn a2_02_onverwarmde_ruimte_telt_niet_mee_in_gebouwtotaal() {
    let mut r = map_thermal_import(sample_fixture());
    for room in &mut r.project.rooms {
        for c in &mut room.constructions {
            c.u_value = 1.0;
            if let Some(g) = c.ground_params.as_mut() {
                g.u_equivalent = 0.5;
            }
        }
    }
    r.project.building.qv10 = 50.0;
    let res = calculate(&r.project).expect("berekening");
    let hal = res.rooms.iter().find(|x| x.room_id == "room-1").expect("room-1 (unheated Hal) in resultaat");
    let totaal = res.summary.connection_capacity;
    assert!(
        hal.total_heat_loss.abs() < 1e-9,
        "verwacht: een onverwarmde ruimte levert geen eigen warmteverlies (ISSO 51:2023 par. 2.5.4 \
         rekent alleen de verwarmde vertrekken, met f_k naar de onverwarmde ruimte); gemeten \
         total_heat_loss Hal = {:.1} W op theta_i = {} C, dat is {:.1} % van het gebouwtotaal {:.1} W",
        hal.total_heat_loss, hal.theta_i, 100.0 * hal.basis_heat_loss / totaal, totaal
    );
}

/// A2-02b: zelfde mechanisme, synthetisch: onverwarmde garage met 20 m2
/// buitenwand (U = 1,0) naast een verwarmde woonkamer.
#[test]
fn a2_02b_onverwarmde_garage_met_buitenwand_telt_niet_mee_in_gebouwtotaal() {
    let t = import_json(json!({
        "version": "1.1", "source": "review", "exported_at": "2026-12-24T00:00:00Z",
        "rooms": [
            { "id": "woon", "name": "Woonkamer", "type": "heated", "area_m2": 30.0, "height_m": 2.6 },
            { "id": "garage", "name": "Garage", "type": "unheated", "area_m2": 18.0, "height_m": 2.6 },
            { "id": "room-outside", "name": "Buiten", "type": "outside" }
        ],
        "constructions": [
            { "id": "w1", "room_a": "woon", "room_b": "room-outside", "orientation": "wall",
              "gross_area_m2": 20.0, "layers": [{ "material": "Kalkzandsteen", "thickness_mm": 100.0 }] },
            { "id": "w2", "room_a": "woon", "room_b": "garage", "orientation": "wall",
              "gross_area_m2": 12.0, "layers": [{ "material": "Kalkzandsteen", "thickness_mm": 100.0 }] },
            { "id": "w3", "room_a": "garage", "room_b": "room-outside", "orientation": "wall",
              "gross_area_m2": 20.0, "layers": [{ "material": "Baksteen", "thickness_mm": 100.0 }] }
        ]
    }));
    let mut r = map_thermal_import(t);
    for room in &mut r.project.rooms {
        for c in &mut room.constructions {
            c.u_value = 1.0;
        }
    }
    r.project.building.qv10 = 50.0;
    let res = calculate(&r.project).expect("berekening");
    let garage = res.rooms.iter().find(|x| x.room_id == "garage").expect("garage in resultaat");
    let totaal = res.summary.connection_capacity;
    assert!(
        garage.total_heat_loss.abs() < 1e-9 && garage.transmission.h_t_exterior.abs() < 1e-9,
        "verwacht: de onverwarmde garage levert geen eigen warmteverlies aan het gebouwtotaal; \
         gemeten total_heat_loss = {:.1} W (theta_i = {} C) en h_t_exterior = {:.2} W/K, \
         connection_capacity gebouw = {:.1} W",
        garage.total_heat_loss, garage.theta_i, garage.transmission.h_t_exterior, totaal
    );

    // Het verlies van de woonkamer via de garage telt wel mee (formule 3.10):
    // 12 m2 x 1,0 x f_k 0,5 x 32 K (22 C binnen, -10 C buiten) = 192 W.
    let woon = res.rooms.iter().find(|x| x.room_id == "woon").expect("woonkamer");
    assert_eq!(woon.theta_i, 22.0);
    r.project.building.aggregation_method =
        isso51_core::model::enums::AggregationMethod::VabiCompat;
    let vabi = calculate(&r.project).expect("berekening").summary.connection_capacity;
    assert!((totaal - vabi - 192.0).abs() < 1e-6, "verschil {:.3} W", totaal - vabi);
}

/// A2-03: een open verbinding naar een onverwarmde ruimte wordt AdjacentRoom
/// (f_ia op 15 C), terwijl de wand naar dezelfde ruimte UnheatedSpace (f_k 0,5) is.
#[test]
fn a2_03_open_verbinding_naar_onverwarmde_ruimte_is_unheated_space() {
    let r = map_thermal_import(sample_fixture());
    let room0 = r.project.rooms.iter().find(|x| x.id == "room-0").expect("room-0");
    let oc = room0
        .constructions
        .iter()
        .find(|c| c.description.starts_with("Open verbinding"))
        .expect("open verbinding room-0 -> room-1");
    let wand = room0
        .constructions
        .iter()
        .find(|c| c.adjacent_room_id.as_deref() == Some("room-1") && c.catalog_ref.is_some())
        .expect("wand room-0 -> room-1");
    assert_eq!(
        oc.boundary_type, wand.boundary_type,
        "verwacht: zelfde grenstype naar dezelfde onverwarmde buurruimte; gemeten open verbinding {:?} \
         (temperatuur van de buurruimte als vertrek, 15 C) tegenover wand {:?} (f_k 0,5)",
        oc.boundary_type, wand.boundary_type
    );
}

/// A2-05: total_floor_area uit de import telt alleen verwarmde (niet-Storage)
/// ruimten, maar de infiltratie-verdeling (VabiCompat/Nta8800Strict/
/// MeasuredQv10) deelt q_i uit over ALLE ruimten naar rato van floor_area.
#[test]
fn a2_05_infiltratie_verdeling_sommeert_tot_gebouwwaarde() {
    let mut r = map_thermal_import(sample_fixture());
    for room in &mut r.project.rooms {
        for c in &mut room.constructions {
            c.u_value = 1.0;
            if let Some(g) = c.ground_params.as_mut() {
                g.u_equivalent = 0.5;
            }
        }
    }
    r.project.building.infiltration_method = InfiltrationMethod::VabiCompat;
    r.project.building.dwelling_class = Some(DwellingClass::EengezinswoningMetKap);
    let qi_building = compute_norm_qi(&r.project.building, r.project.ventilation.system_type)
        .expect("qi gebouw");
    let res = calculate(&r.project).expect("berekening");
    let qi_rooms: f64 = res.rooms.iter().map(|x| x.infiltration.h_i / 1.2).sum();
    assert!(
        qi_rooms <= qi_building * (1.0 + 1e-9),
        "verwacht: som van de ruimte-infiltratie <= gebouwinfiltratie (ISSO 51:2023 formule E.5 op \
         gebouwniveau); gemeten som {:.3} dm3/s tegen gebouw {:.3} dm3/s (factor {:.3}) omdat \
         total_floor_area ({:.1} m2) de onverwarmde ruimte uitsluit maar de verdeling niet",
        qi_rooms, qi_building, qi_rooms / qi_building, r.project.building.total_floor_area
    );
}

/// Openingen die niet op de wand passen (fout gekoppeld in de export) blijven
/// weg, met een melding die het verloren oppervlak noemt.
#[test]
fn openingen_groter_dan_de_wand_geven_een_melding() {
    let t = import_json(json!({
        "version": "1.1", "source": "test", "exported_at": "2026-12-24T00:00:00Z",
        "rooms": [
            { "id": "r1", "name": "Woonkamer", "type": "heated", "area_m2": 20.0, "height_m": 2.6 },
            { "id": "room-outside", "name": "Buiten", "type": "outside" }
        ],
        "constructions": [
            { "id": "w1", "room_a": "r1", "room_b": "room-outside", "orientation": "wall",
              "gross_area_m2": 0.66,
              "layers": [{ "material": "Kalkzandsteen", "thickness_mm": 100.0 }] }
        ],
        "openings": [
            { "id": "o1", "construction_id": "w1", "type": "window",
              "width_mm": 3000.0, "height_mm": 2000.0, "u_value": 1.4 }
        ]
    }));
    let r = map_thermal_import(t);
    assert!(r.project.rooms[0].constructions.is_empty());
    assert!(
        r.warnings.iter().any(|w| w.contains("w1") && w.contains("6.00 m² openingen")),
        "{:?}",
        r.warnings
    );
}
