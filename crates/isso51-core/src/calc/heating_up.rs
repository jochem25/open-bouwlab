//! Heating-up allowance (opwarmtoeslag) calculation.
//! ISSO 51:2023 §2.5.8 (Formule 2.45) + §4.3 (Formule 4.15).
//!
//! De opwarmtoeslag compenseert het extra vermogen dat nodig is om een ruimte
//! na nachtverlaging weer op ontwerptemperatuur te brengen. De 2023-norm
//! berekent dit als `Φ_hu = P × A_g` (vloeroppervlak), met `P` [W/m²] uit
//! Tabel 2.10 — niet meer via het 2017-model `f_RH × ΣA_metselwerk`.
//!
//! Afkoeling volgens Afb. 2.6 en 2.7 (p.44), zie [`cooling_k`]. De
//! kamerthermostaat-y-methode (§4.3.3) is een gemarkeerde follow-up.

use crate::error::{Isso51Error, Result};
use crate::model::building::Building;
use crate::model::enums::{
    BoundaryType, BuildingType, HeatingControlType, ThermalMass, VerticalPosition,
};
use crate::model::room::Room;
use crate::tables::heating_up as table;

/// Afkoeling [K] na 8 uur nachtverlaging (ISSO 51:2023 Afb. 2.6 en 2.7, p.44).
///
/// - niet na 2015 gebouwd → **3 K** (Afb. 2.6, rechtertak);
/// - `Ū ≤ 0,50 W/(m²·K)` → **1 K** (onderschrift Afb. 2.7);
/// - anders Afb. 2.7 naar woningtype, zonder / met WTW:
///   tussenwoning 2 / 1,5 K, vrijstaand, hoek en twee-onder-een-kap 3 / 2 K.
///
/// Bij gestapelde bouw hangt de waarde af van de plek in het gebouw: met een
/// woning boven en onder ten hoogste 2 / 1,5 K, anders ten hoogste 3 / 2 K. Of
/// een woning opzij is ingesloten (1,5 / 1 K) of tussen buren op de begane
/// grond ligt (2 / 1,5 K) staat niet in het model; dan geldt de hoogste waarde.
///
/// # Arguments
/// * `building` - Woningtype en bouwperiode.
/// * `between_neighbors` - Woningen boven en onder, zie [`is_between_neighbors`].
/// * `has_heat_recovery` - Ventilatie met warmteterugwinning.
/// * `u_bar` - Oppervlakte-gewogen gemiddelde U-waarde Ū [W/(m²·K)].
pub fn cooling_k(
    building: &Building,
    between_neighbors: bool,
    has_heat_recovery: bool,
    u_bar: f64,
) -> f64 {
    if !building.built_after_2015 {
        return 3.0;
    }
    if u_bar <= 0.50 {
        return 1.0;
    }
    let sheltered = match building.building_type {
        BuildingType::Terraced => true,
        BuildingType::Porch | BuildingType::Gallery | BuildingType::Stacked => between_neighbors,
        BuildingType::Detached | BuildingType::SemiDetached | BuildingType::EndOfTerrace => false,
    };
    match (sheltered, has_heat_recovery) {
        (true, false) => 2.0,
        (true, true) => 1.5,
        (false, false) => 3.0,
        (false, true) => 2.0,
    }
}

/// Ligt de woning tussen een boven- en een onderbuur? Waar als er plafonds en
/// vloeren naar aangrenzende panden zijn, en geen dak of vloer aan buitenlucht,
/// grond of water.
pub fn is_between_neighbors(rooms: &[Room]) -> bool {
    let borders = |position: VerticalPosition, boundaries: &[BoundaryType]| {
        rooms
            .iter()
            .flat_map(|r| &r.constructions)
            .any(|c| c.vertical_position == position && boundaries.contains(&c.boundary_type))
    };
    let outside = [
        BoundaryType::Exterior,
        BoundaryType::Ground,
        BoundaryType::Water,
    ];
    [VerticalPosition::Ceiling, VerticalPosition::Floor]
        .into_iter()
        .all(|p| borders(p, &[BoundaryType::AdjacentBuilding]) && !borders(p, &outside))
}

/// Bepaal de gebouwzwaarte voor Tabel 2.10 uit `building.c_eff`.
///
/// `c_eff ≤ 70 Wh/K` → `ZL+L+M` ([`ThermalMass::Light`]), anders → `Z`
/// ([`ThermalMass::Heavy`]). Bij ontbrekende `c_eff` → conservatief `Z`
/// (default van [`ThermalMass`]).
pub fn building_thermal_mass(building: &Building) -> ThermalMass {
    match building.c_eff {
        Some(c) => ThermalMass::from_c_eff(c),
        None => ThermalMass::default(),
    }
}

/// Bereken de opwarmtoeslag `Φ_hu` voor één vertrek volgens ISSO 51:2023.
///
/// Implementeert `Φ_hu,i = P × A_g` (Formule 4.15) met `P` uit Tabel 2.10,
/// inclusief de regeltype-takken uit §4.3:
/// - `PerZone` (§4.3.1) → `P × A_g`;
/// - `SelfLearning` (§4.3.2) → `0`;
/// - vloerverwarming in alle vertrekken (`all_floor_heating == true`) → `0`
///   (p.70). Wordt door de aanroeper afgeleid uit `room.heating_system`;
///   `building.all_floor_heating` is hiervoor gedeprecateerd en genegeerd;
/// - `RoomThermostat` (§4.3.3, bestaande bouw, buiten scope) → **harde error**.
///
/// De afkoeling en zwaarte worden door de aanroeper bepaald
/// (gebouwbreed constant) en hier alleen toegepast op `floor_area`.
///
/// # Arguments
/// * `building` - Gebouw-config (regeltype, opwarmtijd, nachtverlaging).
/// * `floor_area` - `A_g` voor dit vertrek/verblijfsgebied [m²].
/// * `cooling_k` - Afkoeling [K] (uit [`cooling_k`]).
/// * `mass` - Gebouwzwaarte (uit [`building_thermal_mass`]).
/// * `all_floor_heating` - Of ELK vertrek vloerverwarming heeft (gebouwbreed
///   afgeleid uit `room.heating_system`). Zo ja → `Φ_hu = 0` (p.70). Vervangt
///   het gedeprecateerde `building.all_floor_heating`-vlag.
///
/// # Returns
/// `Ok((Φ_hu [W], P [W/m²]))` — `0` als de tak geen toeslag geeft.
///
/// # Errors
/// [`Isso51Error::InvalidInput`] bij `heating_control_type == RoomThermostat`:
/// de y-procentmethode (§4.3.3) is niet geïmplementeerd. Bewust een expliciete
/// error i.p.v. een gegokte fallback, zodat een third-party client geen
/// stilzwijgend niet-norm-conforme waarde krijgt.
pub fn calculate_heating_up(
    building: &Building,
    floor_area: f64,
    cooling_k: f64,
    mass: ThermalMass,
    all_floor_heating: bool,
) -> Result<(f64, f64)> {
    // Geen nachtverlaging → geen opwarmtoeslag (p.69).
    if !building.has_night_setback || building.warmup_time < 0.01 {
        return Ok((0.0, 0.0));
    }

    // Vloerverwarming in alle vertrekken → traag systeem, nachtverlaging niet
    // zinvol → Φ_hu = 0 (p.70). Afgeleid uit `room.heating_system` door de
    // aanroeper; `building.all_floor_heating` is hiervoor gedeprecateerd.
    if all_floor_heating {
        return Ok((0.0, 0.0));
    }

    match building.heating_control_type {
        // §4.3.1 — regeling per verblijfsgebied: Φ_hu = P × A_g (Formule 4.15).
        HeatingControlType::PerZone => {
            let p = table::specific_heating_up_allowance(cooling_k, mass, building.warmup_time);
            let phi_hu = (p * floor_area).max(0.0);
            Ok((phi_hu, p))
        }
        // §4.3.2 — zelflerende regeling: Φ_hu = 0 (p.70).
        HeatingControlType::SelfLearning => Ok((0.0, 0.0)),
        // §4.3.3 — kamerthermostaat (y-procentmethode 4.16/4.17).
        // TODO Ronde 5-vervolg: §4.3.3 kamerthermostaat y-methode (4.16/4.17,
        // bestaande bouw). De y-procentmethode verdeelt Φ_hu over de vertrekken
        // naar rato van een hoofdruimte-percentage en hoort bij de bestaande-
        // bouw afkoeling (Afb. 2.7). Geen benadering/fallback: expliciete error
        // zodat een caller die dit regeltype kiest het bewust moet oplossen.
        HeatingControlType::RoomThermostat => Err(Isso51Error::InvalidInput(
            "Kamerthermostaat-regeling (ISSO 51 §4.3.3, y-procentmethode) is niet \
             geïmplementeerd in de nieuwbouw-scope. Kies regeling per verblijfsgebied \
             (§4.3.1) of zelflerende regeling (§4.3.2)."
                .to_string(),
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::building::Building;
    use crate::model::enums::{
        AggregationMethod, BuildingType, InfiltrationMethod, SecurityClass,
    };

    /// Minimale nieuwbouw-building met nachtverlaging aan, opwarmtijd 2 h.
    fn newbuild_building() -> Building {
        Building {
            building_type: BuildingType::Terraced,
            qv10: 100.0,
            total_floor_area: 100.0,
            security_class: SecurityClass::B,
            has_night_setback: true,
            warmup_time: 2.0,
            building_height: None,
            num_floors: 1,
            infiltration_method: InfiltrationMethod::PerExteriorArea,
            dwelling_class: None,
            construction_variant: None,
            construction_year: None,
            aggregation_method: AggregationMethod::default(),
            heating_control_type: HeatingControlType::PerZone,
            c_eff: None,
            built_after_2015: true,
            all_floor_heating: false,
            thermal_bridge_situation: None,
        }
    }

    #[test]
    fn test_per_a_g_core_2k_heavy() {
        // Nieuwbouw, afkoeling 2 K, zwaar (default), opwarmtijd 2 h.
        // P = 22 W/m² (Tabel 2.10, 2K/Z/2h). A_g = 20 m² → Φ_hu = 440 W.
        let b = newbuild_building();
        let (phi_hu, p) = calculate_heating_up(&b, 20.0, 2.0, ThermalMass::Heavy, false).unwrap();
        assert_eq!(p, 22.0);
        assert!((phi_hu - 440.0).abs() < 1e-9, "Φ_hu = {phi_hu}");
    }

    #[test]
    fn test_per_a_g_core_2k_light() {
        // 2K/ZL+L+M/2h → P = 13. A_g = 20 → Φ_hu = 260.
        let mut b = newbuild_building();
        b.c_eff = Some(50.0); // ≤ 70 → Light
        let mass = building_thermal_mass(&b);
        assert_eq!(mass, ThermalMass::Light);
        let (phi_hu, p) = calculate_heating_up(&b, 20.0, 2.0, mass, false).unwrap();
        assert_eq!(p, 13.0);
        assert!((phi_hu - 260.0).abs() < 1e-9, "Φ_hu = {phi_hu}");
    }

    /// Afb. 2.6/2.7 (p.44): woningtype, WTW, bouwperiode en de 1 K-grens.
    #[test]
    fn test_cooling_follows_figures_2_6_and_2_7() {
        let mut b = newbuild_building();
        for (building_type, zonder_wtw, met_wtw) in [
            (BuildingType::Detached, 3.0, 2.0),
            (BuildingType::SemiDetached, 3.0, 2.0),
            (BuildingType::EndOfTerrace, 3.0, 2.0),
            (BuildingType::Terraced, 2.0, 1.5),
            (BuildingType::Porch, 3.0, 2.0),
            (BuildingType::Gallery, 3.0, 2.0),
            (BuildingType::Stacked, 3.0, 2.0),
        ] {
            b.building_type = building_type;
            b.built_after_2015 = true;
            assert_eq!(cooling_k(&b, false, false, 0.51), zonder_wtw, "{building_type:?}");
            assert_eq!(cooling_k(&b, false, true, 0.51), met_wtw, "{building_type:?} WTW");
            assert_eq!(cooling_k(&b, false, false, 0.50), 1.0, "{building_type:?} Ū 0,50");
            b.built_after_2015 = false;
            assert_eq!(cooling_k(&b, false, true, 0.30), 3.0, "{building_type:?} bestaand");
        }
        // Gestapeld met een woning boven en onder.
        b.built_after_2015 = true;
        b.building_type = BuildingType::Porch;
        assert_eq!(cooling_k(&b, true, false, 0.51), 2.0);
        assert_eq!(cooling_k(&b, true, true, 0.51), 1.5);
    }

    /// Goed geïsoleerd: 1K/Z/2h = P = 11 W/m².
    #[test]
    fn test_one_kelvin_gives_p_11() {
        let b = newbuild_building();
        let (phi_hu, p) =
            calculate_heating_up(&b, 20.0, cooling_k(&b, false, false, 0.40), ThermalMass::Heavy, false)
                .unwrap();
        assert_eq!(p, 11.0);
        assert!((phi_hu - 220.0).abs() < 1e-9);
    }

    #[test]
    fn test_self_learning_is_zero() {
        // §4.3.2 zelflerende regeling → Φ_hu = 0 ongeacht A_g / P.
        let mut b = newbuild_building();
        b.heating_control_type = HeatingControlType::SelfLearning;
        let (phi_hu, p) = calculate_heating_up(&b, 20.0, 2.0, ThermalMass::Heavy, false).unwrap();
        assert_eq!(phi_hu, 0.0);
        assert_eq!(p, 0.0);
    }

    #[test]
    fn test_no_night_setback_is_zero() {
        // Geen nachtverlaging → Φ_hu = 0 (golden-fixture-pad).
        let mut b = newbuild_building();
        b.has_night_setback = false;
        let (phi_hu, _) = calculate_heating_up(&b, 20.0, 2.0, ThermalMass::Heavy, false).unwrap();
        assert_eq!(phi_hu, 0.0);
    }

    #[test]
    fn test_all_floor_heating_is_zero() {
        // Vloerverwarming in alle vertrekken (all_floor_heating=true, afgeleid
        // uit room.heating_system) → Φ_hu = 0 (p.70). Het gedeprecateerde
        // building.all_floor_heating-vlag speelt geen rol meer.
        let b = newbuild_building();
        let (phi_hu, p) = calculate_heating_up(&b, 20.0, 2.0, ThermalMass::Heavy, true).unwrap();
        assert_eq!(phi_hu, 0.0);
        assert_eq!(p, 0.0);

        // Tegenproef: zelfde building, all_floor_heating=false → Φ_hu > 0.
        let (phi_hu_nonzero, _) =
            calculate_heating_up(&b, 20.0, 2.0, ThermalMass::Heavy, false).unwrap();
        assert!(phi_hu_nonzero > 0.0, "Φ_hu moet > 0 zonder all_floor_heating");
    }

    #[test]
    fn test_legacy_building_flag_is_ignored() {
        // Het gedeprecateerde building.all_floor_heating-vlag mag de berekening
        // NIET meer beïnvloeden: ook met building.all_floor_heating=true blijft
        // Φ_hu > 0 zolang het afgeleide all_floor_heating-argument false is.
        let mut b = newbuild_building();
        b.all_floor_heating = true; // legacy vlag — moet genegeerd worden
        let (phi_hu, _) = calculate_heating_up(&b, 20.0, 2.0, ThermalMass::Heavy, false).unwrap();
        assert!(
            phi_hu > 0.0,
            "legacy building.all_floor_heating mag Φ_hu niet meer op 0 forceren"
        );
    }

    /// Bestaande bouw met nachtverlaging: 3K/Z/2h = P = 33 W/m² (Afb. 2.6).
    #[test]
    fn test_existing_building_with_setback_uses_3k() {
        let mut b = newbuild_building();
        b.built_after_2015 = false;
        let (phi_hu, p) =
            calculate_heating_up(&b, 20.0, cooling_k(&b, false, false, 0.40), ThermalMass::Heavy, false)
                .unwrap();
        assert_eq!(p, 33.0);
        assert!((phi_hu - 660.0).abs() < 1e-9);
    }

    #[test]
    fn test_existing_building_without_setback_is_ok_zero() {
        // Bestaande bouw ZONDER nachtverlaging → Φ_hu = 0, GÉÉN error. De
        // night-setback-short-circuit staat vóór de bestaande-bouw-guard, zodat
        // de Vabi-fixtures (night_setback=false) niet breken.
        let mut b = newbuild_building();
        b.built_after_2015 = false;
        b.has_night_setback = false;
        let (phi_hu, p) = calculate_heating_up(&b, 20.0, 2.0, ThermalMass::Heavy, false).unwrap();
        assert_eq!(phi_hu, 0.0);
        assert_eq!(p, 0.0);
    }

    #[test]
    fn test_room_thermostat_errors() {
        // §4.3.3 kamerthermostaat = bestaande bouw, buiten nieuwbouw-scope →
        // expliciete error, GEEN gegokte fallback (third-party stille-fout-gate).
        let mut b = newbuild_building();
        b.heating_control_type = HeatingControlType::RoomThermostat;
        let err = calculate_heating_up(&b, 20.0, 2.0, ThermalMass::Heavy, false).unwrap_err();
        assert!(
            matches!(err, Isso51Error::InvalidInput(_)),
            "verwacht InvalidInput, kreeg {err:?}"
        );
        // Boodschap moet de §4.3.3-context + de twee in-scope alternatieven noemen.
        let msg = err.to_string();
        assert!(msg.contains("§4.3.3"), "error mist §4.3.3-context: {msg}");
        assert!(msg.contains("§4.3.1"), "error mist §4.3.1-alternatief: {msg}");
        assert!(msg.contains("§4.3.2"), "error mist §4.3.2-alternatief: {msg}");
    }
}
