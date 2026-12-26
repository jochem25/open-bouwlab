//! Vloer-, wand- en plafondverwarming in ISSO 53: factor 0 op het verwarmde vlak
//! (par. 4.2, 4.4, 4.5, 4.6) samen met het bronverlies (formule 5.6 en 3.30).

use serde_json::{json, Value};

const DT: f64 = 30.0; // 20 - (-10)

fn vlak(boundary: &str, position: &str, u: f64, heated: bool) -> Value {
    let mut v = json!({
        "id": format!("{boundary}-{position}"), "description": "vlak", "area": 10.0, "uValue": u,
        "boundaryType": boundary, "materialType": "masonry", "verticalPosition": position,
        "useForfaitaireThermalBridge": true, "hasEmbeddedHeating": heated,
    });
    match boundary {
        "ground" => v["groundParams"] = json!({ "uEquivalent": 0.2, "groundWaterFactor": 1.0 }),
        "unheated" => v["temperatureFactor"] = json!(0.8),
        _ => {}
    }
    v
}

/// Een kantoor van 20 m2 met een onverwarmde gevel en het vlak onder toets.
fn project(vlakken: Vec<Value>) -> Value {
    let mut constructions = vec![vlak("exterior", "wall", 0.3, false)];
    constructions[0]["id"] = json!("gevel");
    constructions.extend(vlakken);
    json!({
        "info": { "name": "verwarmde vlakken" },
        "building": { "buildingShape": "meerlaags", "constructionYear": 2020,
            "buildingPosition": "meerlaagsTussen", "ventilationSystem": "systemD",
            "thermalMass": "gemiddeld", "windPressureType": "meerlaagsStandaard" },
        "climate": { "thetaE": -10.0 },
        "ventilation": { "systemType": "systemD", "hasHeatRecovery": false },
        "heatingUp": { "setbackActive": false },
        "infiltrationMethod": { "known": { "qv10_kar_class": "From040To060" } },
        "rooms": [{ "id": "r1", "name": "Kantoor", "gebruiksFunctie": "kantoor",
            "ruimteType": "verblijfsruimte", "floorArea": 20.0, "height": 2.8,
            "customTemperature": 20.0, "constructions": constructions, "bezetting": {},
            "ventilationQVEstablished": 0.02 }]
    })
}

fn bereken(project: &Value) -> Value {
    let uit = isso53_core::calculate_from_json(&project.to_string()).expect("rekent");
    serde_json::from_str(&uit).unwrap()
}

fn reken(vlakken: Vec<Value>) -> Value {
    bereken(&project(vlakken))
}

fn ruimte(r: &Value, veld: &str) -> f64 {
    r["rooms"][0][veld].as_f64().unwrap()
}
fn gebouw(r: &Value, veld: &str) -> f64 {
    r["summary"][veld].as_f64().unwrap()
}
fn gelijk(a: f64, b: f64) {
    assert!((a - b).abs() < 1e-6, "{a} is niet {b}");
}

#[test]
fn verwarmd_vlak_heeft_factor_nul_naar_buiten_onverwarmd_en_buurpand() {
    for (boundary, veld) in [
        ("exterior", "hTExterior"),
        ("unheated", "hTUnheated"),
        ("adjacentBuilding", "hTAdjacentBuildings"),
    ] {
        for position in ["wall", "floor", "ceiling"] {
            let basis = ruimte(&reken(vec![]), veld);
            let koud = ruimte(&reken(vec![vlak(boundary, position, 0.2, false)]), veld);
            let warm = ruimte(&reken(vec![vlak(boundary, position, 0.2, true)]), veld);
            assert!(koud > basis + 0.1, "{boundary} {position}: onverwarmd vlak verliest warmte");
            gelijk(warm, basis);
        }
    }
}

#[test]
fn bronverlies_is_20_of_50_procent_van_het_vertrekvermogen() {
    // Par. 5.1.2 (vloer) en 3.8 (wand, plafond): Rc >= 3 geeft 0,2, anders 0,5.
    for (boundary, position) in [
        ("ground", "floor"), ("unheated", "floor"), ("exterior", "floor"),
        ("exterior", "wall"), ("ground", "wall"), ("adjacentBuilding", "wall"), ("unheated", "wall"),
        ("exterior", "ceiling"), ("adjacentBuilding", "ceiling"),
    ] {
        for (u, fractie) in [(0.2, 0.2), (1.0, 0.5)] {
            let r = reken(vec![vlak(boundary, position, u, true)]);
            gelijk(ruimte(&r, "phiSystem"), fractie * ruimte(&r, "totalHeatLoss"));
        }
    }
}

#[test]
fn geen_bronverlies_waar_de_norm_nul_geeft() {
    // Zonder verwarming, en vloerverwarming boven een ander gebouw (par. 5.1.2).
    gelijk(ruimte(&reken(vec![vlak("ground", "floor", 0.2, false)]), "phiSystem"), 0.0);
    gelijk(ruimte(&reken(vec![vlak("adjacentBuilding", "floor", 0.2, true)]), "phiSystem"), 0.0);
}

#[test]
fn vloer_en_wand_tellen_op_en_gelijke_vlakken_niet_dubbel() {
    let mut tweede = vlak("ground", "floor", 0.2, true);
    tweede["id"] = json!("vloer-2");
    let r = reken(vec![vlak("ground", "floor", 0.2, true), tweede, vlak("exterior", "wall", 0.2, true)]);
    gelijk(ruimte(&r, "phiSystem"), 0.4 * ruimte(&r, "totalHeatLoss"));
}

#[test]
fn bronverlies_zit_in_het_aansluitvermogen_en_niet_in_het_vertrekvermogen() {
    let r = reken(vec![vlak("ground", "floor", 0.2, true)]);
    let som = ruimte(&r, "phiT") + ruimte(&r, "phiV") + ruimte(&r, "phiI") + ruimte(&r, "phiHu");
    gelijk(ruimte(&r, "totalHeatLoss"), som); // formule 4.1 kent geen systeemverlies
    let phi_system = ruimte(&r, "phiSystem");
    assert!(phi_system > 0.0);
    gelijk(gebouw(&r, "totalSystemLosses"), phi_system);

    let z = gebouw(&r, "infiltrationReductionFactorZ");
    let zonder = (ruimte(&r, "hTExterior") + z * ruimte(&r, "hI") + ruimte(&r, "hV")) * DT
        + ruimte(&r, "phiHu");
    gelijk(gebouw(&r, "connectionCapacityIndividual"), zonder + phi_system); // formule 5.1
    gelijk(gebouw(&r, "connectionCapacityCollective"), zonder + phi_system); // formule 5.9
}

#[test]
fn schilmethode_telt_vloerverlies_met_15_of_40_procent() {
    // Par. 3.8. De verwarmde vloer zelf verliest niets, dus zonder vloer is de basis gelijk.
    let basis = gebouw(&reken(vec![]), "shellHeatLoss");
    for (u, fractie) in [(0.2, 0.15), (1.0, 0.4)] {
        let warm = gebouw(&reken(vec![vlak("ground", "floor", u, true)]), "shellHeatLoss");
        gelijk(warm, basis * (1.0 + fractie));
    }
}

/// Twee ruimten: het kantoor met `vlak`, en een buurruimte `b` van het gegeven type.
fn met_buur(vlak: Value, ruimte_type: &str) -> Value {
    let mut p = project(vec![vlak]);
    let mut b = p["rooms"][0].clone();
    b["id"] = json!("b");
    b["name"] = json!("Buur");
    b["ruimteType"] = json!(ruimte_type);
    b.as_object_mut().unwrap().remove("customTemperature");
    b["constructions"].as_array_mut().unwrap().truncate(1); // alleen de gevel
    p["rooms"].as_array_mut().unwrap().push(b);
    bereken(&p)
}

#[test]
fn verwarmde_vloer_boven_garage_levert_bronverlies_boven_vertrek_niet() {
    for factor in [Value::Null, json!(1.0)] {
        let mut vloer = vlak("adjacentRoom", "floor", 0.2, true);
        vloer["adjacentRoomId"] = json!("b");
        vloer["temperatureFactor"] = factor;
        let garage = met_buur(vloer.clone(), "garage");
        gelijk(ruimte(&garage, "hTAdjacentRooms"), 0.0); // par. 4.3, ook met een eigen factor
        gelijk(ruimte(&garage, "phiSystem"), 0.2 * ruimte(&garage, "totalHeatLoss"));
        gelijk(ruimte(&met_buur(vloer, "verblijfsruimte"), "phiSystem"), 0.0);
    }
}

#[test]
fn laagste_rc_en_de_grens_bij_drie() {
    let u = |rc: f64| 1.0 / (rc + 0.17); // vloer op grond: R_si 0,17
    for (vloeren, fractie) in [
        (vec![0.2, 1.0], 0.5),
        (vec![1.0, 0.2], 0.5),
        (vec![u(3.0)], 0.2),
        (vec![u(2.99)], 0.5),
    ] {
        let r = reken(vloeren.iter().map(|&u| vlak("ground", "floor", u, true)).collect());
        gelijk(ruimte(&r, "phiSystem"), fractie * ruimte(&r, "totalHeatLoss"));
    }
}

#[test]
fn schilmethode_rekent_het_aandeel_per_vertrek() {
    // Het tweede vertrek is kleiner en niet verwarmd: alleen het eerste krijgt 15 %.
    let mut p = project(vec![vlak("ground", "floor", 0.2, true)]);
    let mut b = p["rooms"][0].clone();
    b["id"] = json!("b");
    b["floorArea"] = json!(8.0);
    b["constructions"].as_array_mut().unwrap().truncate(1); // alleen de gevel
    let een = gebouw(&bereken(&p), "shellHeatLoss");
    let mut alleen_b = p.clone();
    alleen_b["rooms"] = json!([b.clone()]);
    let twee = gebouw(&bereken(&alleen_b), "shellHeatLoss");
    for volgorde in [[0, 1], [1, 0]] {
        let kamers = [p["rooms"][0].clone(), b.clone()];
        let mut beide = p.clone();
        beide["rooms"] = json!([kamers[volgorde[0]], kamers[volgorde[1]]]);
        gelijk(gebouw(&bereken(&beide), "shellHeatLoss"), een + twee);
    }
    p["rooms"][0]["constructions"][1] = vlak("exterior", "ceiling", 0.2, true);
    gelijk(gebouw(&bereken(&p), "shellHeatLoss"), een / 1.15 * 1.2);
}
