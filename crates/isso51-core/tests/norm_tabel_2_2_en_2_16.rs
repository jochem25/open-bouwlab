//! ISSO 51:2023 tabel 2.2 (koudebrugtoeslag), tabel 2.16 (c_z) en afb. 2.6
//! (afkoeling bestaande bouw), getoetst via `calculate`.

use isso51_core::calculate;
use isso51_core::model::enums::{BuildingType, SecurityClass, ThermalBridgeSituation};
use isso51_core::model::Project;

fn portiekwoning() -> Project {
    serde_json::from_str(include_str!("../../../tests/fixtures/portiekwoning.json"))
        .expect("fixture portiekwoning.json")
}

/// H_T,iaBE van de woonkamer: wand 18,09 m² × 2,08, plafond en vloer
/// 28,20 m² × 2,5, met f_b 5/30, 7/30 en 4/30 (θ_b = 15 °C).
fn h_t_ib(project: &Project) -> f64 {
    calculate(project).unwrap().rooms[0].transmission.h_t_adjacent_buildings
}

#[test]
fn c_z_volgt_de_ligging_en_het_woningtype() {
    let wand = 18.09 * 2.08 * 5.0 / 30.0;
    let plafond = 28.2 * 2.5 * 7.0 / 30.0;
    let vloer = 28.2 * 2.5 * 4.0 / 30.0;

    let mut p = portiekwoning();
    assert!((h_t_ib(&p) - (0.67 * wand + 0.5 * plafond)).abs() < 1e-9);

    // Klasse a uit een ouder project (voorheen c_z = 0) rekent gelijk.
    p.building.security_class = SecurityClass::A;
    assert!((h_t_ib(&p) - (0.67 * wand + 0.5 * plafond)).abs() < 1e-9);

    p.building.building_type = BuildingType::Terraced;
    assert!((h_t_ib(&p) - (wand + 0.5 * plafond)).abs() < 1e-9);

    // Niet-woningen: c_z = 1 voor elke ligging (par. 2.8.2).
    p.building.security_class = SecurityClass::C;
    assert!((h_t_ib(&p) - (wand + plafond + vloer)).abs() < 1e-9);
}

/// Het gebouw rekent met c_z uit tabel 2.15, niet met de som van de vertrekken.
#[test]
fn c_z_op_gebouwniveau_volgt_tabel_2_15() {
    let mut p = portiekwoning();
    for c in p.rooms.iter_mut().flat_map(|r| &mut r.constructions) {
        c.vertical_position = isso51_core::model::enums::VerticalPosition::Wall;
    }
    for (woningtype, c_z_vertrek, c_z_gebouw) in [
        (BuildingType::Terraced, 1.0, 0.5),
        (BuildingType::EndOfTerrace, 1.0, 0.67),
        (BuildingType::SemiDetached, 1.0, 0.67),
        (BuildingType::Gallery, 0.67, 0.67),
    ] {
        p.building.building_type = woningtype;
        let r = calculate(&p).unwrap();
        let vertrekken: f64 = r
            .rooms
            .iter()
            .map(|x| x.transmission.h_t_adjacent_buildings * (x.theta_i - p.climate.theta_e))
            .sum();
        assert!(vertrekken > 0.0);
        let verwacht = vertrekken * c_z_gebouw / c_z_vertrek;
        assert!((r.summary.phi_t_iabe_building - verwacht).abs() < 1e-6, "{woningtype:?}");
    }
}

#[test]
fn koudebrugtoeslag_volgt_de_projectkeuze() {
    let mut p = portiekwoning();
    for c in p.rooms.iter_mut().flat_map(|r| &mut r.constructions) {
        c.use_forfaitaire_thermal_bridge = true;
        c.custom_delta_u_tb = None;
    }
    let h_t_ie = |p: &Project| calculate(p).unwrap().rooms[0].transmission.h_t_exterior;
    let area: f64 = p.rooms[0]
        .constructions
        .iter()
        .filter(|c| c.boundary_type == isso51_core::model::enums::BoundaryType::Exterior)
        .map(|c| c.area * c.temperature_factor.unwrap_or(1.0))
        .sum();
    p.building.thermal_bridge_situation = Some(ThermalBridgeSituation::IncludedInU);
    let zonder = h_t_ie(&p);
    for (situation, delta_u) in [
        (None, 0.10),
        (Some(ThermalBridgeSituation::NewWithProvisions), 0.02),
        (Some(ThermalBridgeSituation::NewBuilding), 0.05),
        (Some(ThermalBridgeSituation::InternalInsulation), 0.15),
        (Some(ThermalBridgeSituation::Other), 0.10),
    ] {
        p.building.thermal_bridge_situation = situation;
        let verschil = h_t_ie(&p) - zonder;
        assert!((verschil - area * delta_u).abs() < 1e-9, "{situation:?}: {verschil}");
    }
}

#[test]
fn bestaande_bouw_met_nachtverlaging_rekent_met_3_kelvin() {
    let mut p = portiekwoning();
    p.building.built_after_2015 = false;
    // 3 K, zwaar, 2 uur opwarmen: P = 33 W/m² (tabel 2.10).
    assert_eq!(calculate(&p).unwrap().rooms[0].heating_up.p, 33.0);
}
