//! ISSO 53 par. 4.7.4: natuurlijke toevoer rekent met het maximum van
//! infiltratie en ventilatie (4.41), mechanische toevoer met de som (4.42).
//! Regressie op review O-2026-12-24-01, bevinding A3-01.

use isso53_core::calculate_from_json;
use serde_json::{json, Value};

/// Kantoor 20 m², 4 personen, gevel 20 m² met U = 1,0, 20 °C binnen, -10 °C buiten.
fn kantoor(system: &str, has_mechanical_supply: Value) -> Value {
    let project = json!({
        "info": {"name": "test"},
        "building": {
            "buildingShape": "meerlaags", "constructionYear": 2015,
            "buildingPosition": "meerlaagsOnder", "ventilationSystem": system,
            "thermalMass": "licht", "windPressureType": "meerlaagsStandaard",
            "buildingHeight": 10.0
        },
        "climate": {"thetaE": -10.0, "thetaMe": 9.0},
        "ventilation": {"systemType": system, "hasHeatRecovery": false, "hasPreheating": false},
        "rooms": [{
            "id": "r", "name": "r", "gebruiksFunctie": "kantoor", "ruimteType": "kantoorruimte",
            "floorArea": 20.0, "height": 2.7, "customTemperature": 20.0,
            "constructions": [{
                "id": "w", "description": "w", "area": 20.0, "uValue": 1.0,
                "boundaryType": "exterior", "materialType": "masonry",
                "verticalPosition": "wall", "useForfaitaireThermalBridge": false
            }],
            "bezetting": {"personen": 4.0}, "infiltrationReductionZ": 1.0,
            "hasMechanicalSupply": has_mechanical_supply
        }],
        "infiltrationMethod": {"known": {"qv10_kar_class": "From020To040"}},
        "heatingUp": {"setbackActive": false}
    });
    let result: Value =
        serde_json::from_str(&calculate_from_json(&project.to_string()).unwrap()).unwrap();
    result["rooms"][0].clone()
}

fn watt(room: &Value, key: &str) -> f64 {
    room[key].as_f64().unwrap()
}

#[test]
fn natuurlijke_toevoer_neemt_het_maximum() {
    for system in ["systemA", "systemC"] {
        let mut totals = vec![];
        // Geen mechanische toevoer is bij roosters de normale situatie.
        for supply in [Value::Null, json!(false), json!(true)] {
            let r = kantoor(system, supply);
            let (phi_v, phi_i) = (watt(&r, "phiV"), watt(&r, "phiI"));
            assert!(phi_v > phi_i && phi_i > 100.0, "{phi_v} {phi_i}");
            assert!((watt(&r, "totalHeatLoss") - (watt(&r, "phiT") + phi_v)).abs() < 1e-6);
            totals.push(watt(&r, "totalHeatLoss"));
        }
        // 600 W transmissie + 936 W ventilatie; infiltratie 453,6 W vervalt.
        assert!(totals.iter().all(|t| (t - 1536.0).abs() < 0.1), "{totals:?}");
    }
}

#[test]
fn mechanische_toevoer_telt_op() {
    for system in ["systemB", "systemD", "systemE"] {
        let r = kantoor(system, json!(true));
        let som = watt(&r, "phiT") + watt(&r, "phiV") + watt(&r, "phiI");
        assert!((watt(&r, "totalHeatLoss") - som).abs() < 1e-6, "{system}");
        assert_eq!(watt(&kantoor(system, json!(false)), "phiV"), 0.0);
    }
}
