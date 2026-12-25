//! TOjuli-noemer (NTA 8800 par. 5.7.2, formule 5.40): het raamoppervlak telt een
//! keer mee. `Construction::area_m2` is bruto, dus inclusief openingen.
//! Herkomst: review O-2026-12-24-01, bevinding A7-01.

use nta8800_cooling::{CoolingDistribution, CoolingEmission, CoolingSystem};
use nta8800_model::time::Month;
use openaec_project_shared::energy::{
    DhwGeneratorType, DhwInput, EnergyInput, HeatEmissionType, HeatGeneratorType, HeatingInput,
    VentilationInput, VentilationSystemType,
};
use openaec_project_shared::geometry::{
    BoundaryKind, Construction, ConstructionKind, Opening, OpeningKind, SharedGeometry, Space,
};
use openaec_project_shared::shared::{
    BuildingTypeShared, HeatRecovery, ResidentialType, VentilationSystemKind,
};
use openaec_project_shared::{compute_beng, compute_tojuli_full, ProjectV2, TojuliFullInputs};

const T_JULI_H: f64 = 744.0;
const MJ_PER_KWH: f64 = 3.6;

fn window(id: &str, area: f64) -> Opening {
    Opening {
        id: id.into(),
        kind: OpeningKind::Window,
        area_m2: area,
        u_value: 1.4,
        g_value: Some(0.6),
        frame_fraction: Some(0.25),
        movable_shading: None,
        obstruction: Default::default(),
    }
}

fn wall(id: &str, orientation_deg: f64, bruto_m2: f64, u: f64, openings: Vec<Opening>) -> Construction {
    Construction {
        id: id.into(),
        description: id.into(),
        kind: ConstructionKind::Wall,
        boundary: BoundaryKind::Exterior,
        area_m2: bruto_m2,
        u_value: u,
        orientation_deg: Some(orientation_deg),
        slope_deg: Some(90.0),
        openings,
        layers: vec![],
        adjacent_space_id: None,
        psi_thermal_bridge: None,
        ground_perimeter_m: None,
    }
}

/// Adiabatisch vlak (naar verwarmde buurruimte): telt in geen enkele tak mee.
fn adiabatic(id: &str, kind: ConstructionKind, area: f64) -> Construction {
    Construction {
        id: id.into(),
        description: id.into(),
        kind,
        boundary: BoundaryKind::AdjacentRoom,
        area_m2: area,
        u_value: 0.2,
        orientation_deg: None,
        slope_deg: Some(if matches!(kind, ConstructionKind::Roof) { 0.0 } else { 90.0 }),
        openings: vec![],
        layers: vec![],
        adjacent_space_id: None,
        psi_thermal_bridge: None,
        ground_perimeter_m: None,
    }
}

/// Installaties: WP-bodem + WTW-D (debieten bekend), GEEN koeling (TOjuli wordt
/// dan per orientatie bepaald), geen PV. `shared` en `energy.ventilation`
/// consistent gevuld zodat `effective_project_with_ventilation` niets wijzigt.
fn install(p: &mut ProjectV2) {
    p.shared.ventilation_system = Some(VentilationSystemKind::MechBalanced);
    p.shared.heat_recovery = Some(HeatRecovery {
        efficiency: 0.85,
        frost_protection: false,
        supply_temperature: None,
    });
    p.shared.mechanical_supply_m3_per_h = Some(150.0);
    p.shared.mechanical_exhaust_m3_per_h = Some(150.0);
    p.energy = Some(EnergyInput {
        heating: Some(HeatingInput {
            generator: HeatGeneratorType::HeatPumpGround,
            cop: Some(4.5),
            hr_class: None,
            district_factor: None,
            emission: Some(HeatEmissionType::FloorHeating),
            distribution_efficiency: None,
            control_factor: None,
            control_type: None,
            hydraulic_balancing: None,
            coverage_fraction: 1.0,
            source: None,
        }),
        dhw: Some(DhwInput {
            generator: DhwGeneratorType::HeatPump,
            efficiency: Some(2.8),
            dwtw: None,
            has_solar_boiler: false,
            solar_boiler_fraction: None,
            source: None,
        }),
        ventilation: Some(VentilationInput {
            system: VentilationSystemType::D,
            wtw_efficiency: Some(0.85),
            sfp_w_per_m3h: None,
            bypass_enabled: false,
            mechanical_supply_m3_per_h: Some(150.0),
            mechanical_exhaust_m3_per_h: Some(150.0),
            infiltration_m3_per_h: None,
            q_v10_spec_dm3_s_m2: None,
            source: None,
        }),
        cooling: None,
        pv: vec![],
        automation: None,
        system_power_above_290_kw: None,
    });
}

/// Dezelfde `TojuliFullInputs` als `compute_beng` intern bouwt voor een project
/// zonder `beng_geometry` en zonder koeling (beng/mod.rs regel 525-541:
/// SEER-default 3,5, distributie default_insulated, emissie 0,95/0,95,
/// F_sh 1,0, setpoints 20/24, thermal_mass None, internal_gains None).
fn beng_equivalent_inputs() -> TojuliFullInputs {
    TojuliFullInputs {
        system: CoolingSystem::CompressionCooling { scop_cooling: 3.5 },
        distribution: CoolingDistribution::default_insulated(),
        emission: CoolingEmission {
            efficiency: 0.95,
            regulation_factor: 0.95,
        },
        shading_factor: 1.0,
        heating_setpoint_c: 20.0,
        cooling_setpoint_c: 24.0,
        thermal_mass: None,
        internal_gains: None,
    }
}

fn round_up_001(v: f64) -> f64 {
    ((v / 0.01) - 1e-6).ceil() * 0.01
}

fn woning(name: &str) -> ProjectV2 {
    let mut p = ProjectV2::new(name);
    p.shared.building_type = BuildingTypeShared::Woning {
        subtype: ResidentialType::Terraced,
    };
    p.shared.gross_floor_area_m2 = Some(50.0);
    p.shared.num_storeys = Some(1);
    p.shared.construction_year = Some(2022);
    p
}

// ---------------------------------------------------------------------------
// A7-01: dubbeltelling raamoppervlak in A_T;or en H_C;D;juli;or (TOjuli-noemer)
// ---------------------------------------------------------------------------
//
// geometry.rs: `Construction.area_m2` = BRUTO incl. ramen; tojuli.rs
// `build_transmission_elements` trekt de ramen af. beng/mod.rs
// `build_tojuli_orientation_inputs` doet dat NIET: A_T = bruto + raam,
// H_C;D = bruto*U_opaak + raam*U_raam.
//
// Zone: zuidgevel bruto 24 m2 (U 0,20) met raam 4 m2 (U 1,4); noordgevel
// bruto 24 m2 zonder raam; vloer/dak adiabatisch. Geen grond, geen horizontaal
// vlak -> geen pro-rata-termen behalve H_ve (naar rato A_T;or).
//
// Voorspelling NORM (§5.7.2 stap A, formule 5.40):
//   A_T;Z = 24, A_T;N = 24 -> frac_Z = 0,5
//   H_C;D;Z = 20*0,20 + 4*1,4 = 9,6 W/K
//   TOjuli_Z = Q_C;nd;juli[kWh]*1000 / ((9,6 + 0,5*H_ve) * 744), opgerond 0,01
// Voorspelling CODE (dubbeltelling):
//   A_T;Z = 28, A_T;N = 24 -> frac_Z = 28/52
//   H_C;D;Z = 24*0,20 + 4*1,4 = 10,4 W/K
//   TOjuli_Z = Q*1000 / ((10,4 + 28/52*H_ve) * 744)
// Noord: geen raam -> zonwinstaandeel 0 -> TOjuli_N = 0 in beide gevallen.
#[test]
fn tojuli_noemer_telt_raam_een_keer() {
    let mut p = woning("A7-01 dubbeltelling");
    p.geometry = SharedGeometry {
        spaces: vec![Space {
            id: "s1".into(),
            name: "woning".into(),
            function: None,
            floor_area_m2: 50.0,
            height_m: 2.7,
            theta_i_winter_c: Some(20.0),
            theta_i_summer_c: Some(24.0),
            constructions: vec![
                wall("gevel-z", 180.0, 24.0, 0.20, vec![window("raam-z", 4.0)]),
                wall("gevel-n", 0.0, 24.0, 0.20, vec![]),
                adiabatic("vloer", ConstructionKind::Floor, 50.0),
                adiabatic("dak", ConstructionKind::Roof, 50.0),
            ],
        }],
        ..Default::default()
    };
    install(&mut p);

    // Whole-zone keten (identiek aan wat compute_beng intern draait).
    let tj = compute_tojuli_full(&p, &beng_equivalent_inputs()).expect("tojuli keten ok");
    let h_ve = tj.ventilation_h_v_w_per_k;
    let q_juli_kwh = tj.monthly_q_c_nd_mj[Month::Juli] / MJ_PER_KWH;
    println!("A7-01: H_T whole-zone = {:.4} W/K (verwacht 14,4 = 20*0,2 + 4*1,4 + 24*0,2)", tj.transmission_h_t_w_per_k);
    println!("A7-01: H_ve = {h_ve:.4} W/K, Q_C;nd;juli = {q_juli_kwh:.4} kWh");

    // De transmissietak zelf telt correct (ramen afgetrokken).
    assert!(
        (tj.transmission_h_t_w_per_k - 14.4).abs() < 1e-6,
        "demand-tak H_T = {} (verwacht 14,4)",
        tj.transmission_h_t_w_per_k
    );
    assert!(q_juli_kwh > 0.0, "zonder julikoudebehoefte is de toets niet onderscheidend");

    let norm = round_up_001(q_juli_kwh * 1000.0 / ((9.6 + 0.5 * h_ve) * T_JULI_H));
    let code = round_up_001(q_juli_kwh * 1000.0 / ((10.4 + (28.0 / 52.0) * h_ve) * T_JULI_H));

    let r = compute_beng(&p).expect("compute_beng ok");
    let measured = r.tojuli.max_tojuli_k;
    println!("A7-01: TOjuli gemeten = {measured:.2} K; voorspelling code = {code:.2} K; voorspelling norm = {norm:.2} K");

    assert!(!r.tojuli.actively_cooled);
    assert!(
        (measured - norm).abs() < 0.011,
        "gemeten {measured}, norm {norm} (dubbeltelling gaf {code})"
    );
}

// ---------------------------------------------------------------------------
// A7-01b: de A_T-inflatie kantelt de 3 m2-drempel (§5.7.2 stap A, OPMERKING 3)
// ---------------------------------------------------------------------------
//
// Zuidgevel bruto 2,5 m2 met raam 2,0 m2: fysiek A_T;Z = 2,5 <= 3 -> de
// orientatie blijft per norm BUITEN beschouwing. Code: A_T;Z = 4,5 > 3 ->
// wordt beoordeeld en krijgt (als enige raam-orientatie) 100 % van de
// julikoudebehoefte toegewezen. Noordgevel 30 m2 zonder raam -> TOjuli_N = 0.
// Norm-voorspelling: max TOjuli = 0 (pass). Code-voorspelling: > 0.
#[test]
fn gevel_tot_3_m2_blijft_buiten_beoordeling() {
    let mut p = woning("A7-01b drempel");
    p.geometry = SharedGeometry {
        spaces: vec![Space {
            id: "s1".into(),
            name: "woning".into(),
            function: None,
            floor_area_m2: 50.0,
            height_m: 2.7,
            theta_i_winter_c: Some(20.0),
            theta_i_summer_c: Some(24.0),
            constructions: vec![
                wall("gevel-z", 180.0, 2.5, 0.20, vec![window("raam-z", 2.0)]),
                wall("gevel-n", 0.0, 30.0, 0.20, vec![]),
                adiabatic("vloer", ConstructionKind::Floor, 50.0),
                adiabatic("dak", ConstructionKind::Roof, 50.0),
            ],
        }],
        ..Default::default()
    };
    install(&mut p);

    let tj = compute_tojuli_full(&p, &beng_equivalent_inputs()).expect("tojuli keten ok");
    let q_juli_kwh = tj.monthly_q_c_nd_mj[Month::Juli] / MJ_PER_KWH;
    let r = compute_beng(&p).expect("compute_beng ok");
    println!(
        "A7-01b: Q_C;nd;juli = {q_juli_kwh:.4} kWh; TOjuli gemeten = {:.2} K (norm: orientatie Z met A_T = 2,5 m2 niet beoordeeld -> 0)",
        r.tojuli.max_tojuli_k
    );
    assert!(q_juli_kwh > 0.0, "zonder julikoudebehoefte is de toets niet onderscheidend");
    assert!(
        r.tojuli.max_tojuli_k.abs() < 1e-9,
        "gevel met A_T = 2,5 m2 mag niet beoordeeld worden, kreeg {}",
        r.tojuli.max_tojuli_k
    );
}

