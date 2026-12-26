//! Transmission heat loss calculation for ISSO 53.

use crate::error::Result;
use crate::model::{BoundaryType, ConstructionElement, DesignConditions, Room, Building};
use crate::model::enums::{HeatingSystem, VerticalPosition};
use crate::tables::thermal_bridge::DELTA_U_TB_DEFAULT;
use crate::tables::adjacent_unheated::f_k;
use crate::tables::temperature::{is_outside_envelope, resolve_theta_i};
use crate::tables::temperature_stratification::{delta_theta_1_corrected, delta_theta_2};
use super::ground::calculate_h_t_ground;

/// Gelaagdheidscorrectie van de eigen ruimte bij een vlak (ISSO 53 tabel 2.3):
/// Δθ₂ onder in het vertrek (vloer), Δθ₁ bovenin (plat dak, plafond), niets bij
/// een wand. De vide-correctie ×(h/4) geldt alleen voor Δθ₁ (voetnoot 2).
fn own_stratification(element: &ConstructionElement, system: HeatingSystem, room_height: f64) -> f64 {
    match element.vertical_position {
        VerticalPosition::Wall => 0.0,
        VerticalPosition::Floor => delta_theta_2(system),
        VerticalPosition::Ceiling => delta_theta_1_corrected(system, room_height),
    }
}

/// ((θ_i + Δθ) − θ_x) / (θ_i − θ_e), met Δθ uit [`own_stratification`] en θ_x de
/// temperatuur aan de andere zijde. 0 als θ_i gelijk is aan θ_e, en 0 voor een vlak
/// met vloer-, wand- of plafondverwarming (par. 4.2 t/m 4.5).
fn factor_to_temperature(
    element: &ConstructionElement,
    theta_i: f64,
    theta_x: f64,
    theta_e: f64,
    system: HeatingSystem,
    room_height: f64,
) -> f64 {
    let delta_t = theta_i - theta_e;
    if element.has_embedded_heating || delta_t.abs() < 0.001 {
        return 0.0;
    }
    (theta_i + own_stratification(element, system, room_height) - theta_x) / delta_t
}

/// Calculate transmission heat losses for a room.
/// ISSO 53 formules 4.2: Φ_T,i = (H_T,ie + H_T,ia + H_T,iae + H_T,iaBE + H_T,ig) × (θ_i - θ_e)
pub fn calculate_transmission(
    room: &Room,
    all_rooms: &[Room], // For adjacent room resolution
    building: &Building,
    climate: &DesignConditions,
) -> Result<TransmissionResult> {
    // Group elements by boundary type for calculations
    let mut exterior_elements = Vec::new();
    let mut unheated_elements = Vec::new();
    let mut adjacent_building_elements = Vec::new();
    let mut adjacent_room_elements: Vec<&ConstructionElement> = Vec::new();
    let mut ground_elements = Vec::new();

    for element in &room.constructions {
        match element.boundary_type {
            BoundaryType::Exterior => exterior_elements.push(element),
            BoundaryType::Unheated => unheated_elements.push(element),
            BoundaryType::AdjacentBuilding => adjacent_building_elements.push(element),
            BoundaryType::Ground => ground_elements.push(element),
            BoundaryType::AdjacentRoom => adjacent_room_elements.push(element),
            _ => {} // Water, etc. not in scope for this batch
        }
    }

    // Get design temperature θ_i for this room.
    // Vervangt de exterieur-sentinel (garage e.d.) door θ_e, zodat die
    // nooit als f64::MIN in de verlies-berekening lekt.
    let theta_i: f64 = resolve_theta_i(room, climate.theta_e);

    // Stratificatie-context (ISSO 53 tabel 2.3).
    let heating_system = building.heating_system;
    let room_height = room.height;

    // Calculate individual H_T components
    let h_t_exterior =
        calculate_h_t_exterior(&exterior_elements, theta_i, climate.theta_e, heating_system, room_height)?;
    let h_t_unheated =
        calculate_h_t_unheated(&unheated_elements, theta_i, climate.theta_e, heating_system, room_height)?;
    let h_t_adjacent_buildings =
        calculate_h_t_adjacent_buildings(&adjacent_building_elements, theta_i, climate.theta_e, heating_system, room_height)?;
    let h_t_adjacent_rooms =
        calculate_h_t_adjacent_rooms(&adjacent_room_elements, room, all_rooms, theta_i, climate.theta_e, heating_system)?;
    let h_t_ground = calculate_h_t_ground(&ground_elements, theta_i, climate, building.heating_system)?;

    // Calculate total transmission heat loss: Φ_T,i = H_T,total × (θ_i - θ_e)
    let h_t_total = h_t_exterior + h_t_adjacent_rooms + h_t_unheated + h_t_adjacent_buildings + h_t_ground;
    let phi_t = h_t_total * (theta_i - climate.theta_e);

    Ok(TransmissionResult {
        phi_t,
        h_t_exterior,
        h_t_adjacent_rooms,
        h_t_unheated,
        h_t_adjacent_buildings,
        h_t_ground,
    })
}

/// Calculate H_T,ie to exterior air.
/// ISSO 53 formule 4.3, PDF p.38: H_T,ie = Σ(A_k × (U_k + ΔU_TB) × f_k)
///
/// - wand: f_k = 1,0;
/// - vloer boven buitenlucht (4.5): f_k = (θ_i + Δθ₂ − θ_e) / (θ_i − θ_e);
/// - plat dak (4.6): f_k = (θ_i + Δθ₁ − θ_e) / (θ_i − θ_e).
pub fn calculate_h_t_exterior(
    elements: &[&ConstructionElement],
    theta_i: f64,
    theta_e: f64,
    heating_system: HeatingSystem,
    room_height: f64,
) -> Result<f64> {
    let mut h_t_ie = 0.0;
    let delta_t = theta_i - theta_e;

    for element in elements {
        // Get thermal bridge correction ΔU_TB.
        // Voorkeursvolgorde: expliciete custom-waarde > forfaitaire default > 0.
        let delta_u_tb = element.custom_delta_u_tb
            .unwrap_or(if element.use_forfaitaire_thermal_bridge {
                DELTA_U_TB_DEFAULT
            } else {
                0.0
            });

        let f_k = if delta_t.abs() > 0.001 || element.has_embedded_heating {
            factor_to_temperature(element, theta_i, theta_e, theta_e, heating_system, room_height)
        } else {
            1.0
        };

        h_t_ie += element.area * (element.u_value + delta_u_tb) * f_k;
    }

    Ok(h_t_ie)
}

/// f_k voor een vlak naar een onverwarmde ruimte (ISSO 53 par. 4.4): tabel 4.2,
/// anders een opgegeven factor, anders formule 4.14 t/m 4.16 met de bekende
/// temperatuur van de ruimte. `None` als geen van drieën is ingevuld.
///
/// De eerste twee zijn forfaitair en krijgen geen Δθ. Een verwarmd vlak heeft altijd
/// f_k = 0.
pub(crate) fn unheated_factor(
    element: &ConstructionElement,
    theta_i: f64,
    theta_e: f64,
    heating_system: HeatingSystem,
    room_height: f64,
) -> Option<f64> {
    if element.has_embedded_heating {
        return Some(0.0);
    }
    element.unheated_space.map(f_k).or(element.temperature_factor).or_else(|| {
        element.adjacent_temperature.map(|theta_a| {
            factor_to_temperature(element, theta_i, theta_a, theta_e, heating_system, room_height)
        })
    })
}

/// Calculate H_T,iae to unheated spaces.
/// ISSO 53 formule 4.13, PDF p.40: H_T,iae = Σ(A_k × U_k × f_k), f_k uit
/// [`unheated_factor`].
pub fn calculate_h_t_unheated(
    elements: &[&ConstructionElement],
    theta_i: f64,
    theta_e: f64,
    heating_system: HeatingSystem,
    room_height: f64,
) -> Result<f64> {
    let mut h_t_iae = 0.0;

    for element in elements {
        let f_k_value = unheated_factor(element, theta_i, theta_e, heating_system, room_height)
            .ok_or_else(|| crate::error::Isso53Error::InvalidInput(format!(
                "element {} (boundary=Unheated): vereist unheated_space, temperature_factor of adjacent_temperature",
                element.id
            )))?;

        h_t_iae += element.area * element.u_value * f_k_value;
    }

    Ok(h_t_iae)
}

/// Ligt aan de andere kant van dit vlak vloer- of plafondverwarming?
///
/// Het tegenvlak staat bij de buurruimte: haar vloer boven ons plafond, of haar
/// plafond onder onze vloer, met een verwijzing terug naar deze ruimte. Is maar een
/// deel daarvan verwarmd, dan is niet te zien welk deel tegenover ons vlak ligt en
/// telt het verlies wel mee.
fn opposite_side_is_heated(element: &ConstructionElement, room: &Room, neighbour: &Room) -> bool {
    let opposite = match element.vertical_position {
        VerticalPosition::Floor => VerticalPosition::Ceiling,
        VerticalPosition::Ceiling => VerticalPosition::Floor,
        VerticalPosition::Wall => VerticalPosition::Wall,
    };
    let mut facing = neighbour
        .constructions
        .iter()
        .filter(|c| {
            c.vertical_position == opposite
                && c.adjacent_room_id.as_deref() == Some(room.id.as_str())
        })
        .peekable();
    facing.peek().is_some() && facing.all(|c| c.has_embedded_heating)
}

/// Calculate H_T,ia to adjacent heated rooms (within same building).
/// ISSO 53 formule 4.9, par. 4.3 (p.40): H_T,ia = Σ(A_k × U_k × f_ia,k)
///
/// | Vlak | f_ia,k | Formule |
/// |---|---|---|
/// | wand | (θ_i − θ_a) / (θ_i − θ_e) | 4.10 |
/// | vloer naar ondergelegen vertrek | ((θ_i + Δθ₂) − (θ_a + Δθ_a1)) / (θ_i − θ_e) | 4.11 |
/// | plafond naar bovengelegen vertrek | ((θ_i + Δθ₁) − (θ_a + Δθ_a2)) / (θ_i − θ_e) | 4.12 |
/// | verwarmd vlak, ook aan de andere zijde | 0 | par. 4.3 |
///
/// Tussen twee ruimten van gelijke temperatuur verliest het plafond dus warmte en
/// wint de vloer erboven evenveel. Δθ komt uit tabel 2.3. Het verwarmingssysteem
/// staat in ISSO 53-projecten op gebouwniveau, dus Δθ_a volgt uit hetzelfde
/// systeem; de vide-correctie op Δθ_a1 gebruikt de hoogte van de buurruimte.
///
/// Geen thermische brug correctie (interne elementen).
///
/// f_ia,k resolution (M4a):
/// 0. Een verwarmd vlak heeft altijd f_ia,k = 0.
/// 1. If `element.temperature_factor` is expliciet gezet → gebruik die DIRECT
///    als f_ia,k. Dekt gepubliceerde tussenvloer-/plafondfactoren die niet uit
///    een ΔT afgeleid zijn (bv. ISSO 53 voorbeeld 6.2: fiak=0,105 naar een
///    gelijk-temperatuur bovenmoduul — een pure ΔT-afleiding zou hier 0
///    opleveren). Analoog aan het `Unheated`-pad in `calculate_h_t_unheated`,
///    waar `temperature_factor` ook al voorrang krijgt.
/// 2. Anders: leid θ_adjacent af — eerst via `adjacent_room_id` (lookup in
///    `all_rooms`, resolve via `resolve_theta_i`), dan via
///    `element.adjacent_temperature` — en bereken f_ia,k = (θ_i-θ_adj)/(θ_i-θ_e).
/// 3. Error als geen van drieën (temperature_factor, adjacent_room_id,
///    adjacent_temperature) gezet is.
///
/// Een buurruimte buiten de thermische schil (garage) heeft θ_a = θ_e en krijgt
/// geen Δθ_a. Is alleen `adjacent_temperature` bekend, dan geldt voor de buur de
/// tabelwaarde zonder vide-correctie.
pub fn calculate_h_t_adjacent_rooms(
    elements: &[&ConstructionElement],
    room: &Room,
    all_rooms: &[Room],
    theta_i: f64,
    theta_e: f64,
    heating_system: HeatingSystem,
) -> Result<f64> {
    let mut h_t_ia = 0.0;
    for element in elements {
        // M4a: een expliciete temperature_factor wint van een ΔT-afgeleide
        // f_ia,k — geen θ_adj nodig in dat geval.
        let f_ia_k = if element.has_embedded_heating {
            0.0 // par. 4.3, gaat voor op een eigen factor
        } else if let Some(factor) = element.temperature_factor {
            factor
        } else {
            let mut neighbour: Option<&Room> = None;
            let theta_adj = if let Some(adjacent_room_id) = &element.adjacent_room_id {
                // Lookup adjacent room by ID
                let adjacent_room = all_rooms
                    .iter()
                    .find(|r| &r.id == adjacent_room_id)
                    .ok_or_else(|| crate::error::Isso53Error::InvalidInput(format!(
                        "Adjacent room '{}' not found for element '{}'",
                        adjacent_room_id, element.id
                    )))?;

                neighbour = Some(adjacent_room);
                // θ van de buurruimte via resolve_theta_i: custom wint, anders
                // tabel 2.2, en de garage-sentinel TEMPERATURE_IS_EXTERIOR wordt
                // vervangen door θ_e (f_ia,k = 1 → telt als buitenschil).
                resolve_theta_i(adjacent_room, theta_e)
            } else if let Some(temp) = element.adjacent_temperature {
                // Fallback to explicit temperature on element
                temp
            } else {
                return Err(crate::error::Isso53Error::InvalidInput(format!(
                    "Element '{}' (boundary=AdjacentRoom): vereist temperature_factor, adjacent_room_id of adjacent_temperature",
                    element.id
                )));
            };

            let heated = neighbour.is_some_and(|n| opposite_side_is_heated(element, room, n));
            if heated || (theta_i - theta_e).abs() < 0.001 {
                0.0
            } else {
                let outside = neighbour.is_some_and(is_outside_envelope);
                let delta_adj = match element.vertical_position {
                    _ if outside => 0.0,
                    VerticalPosition::Wall => 0.0,
                    VerticalPosition::Floor => {
                        delta_theta_1_corrected(heating_system, neighbour.map_or(0.0, |n| n.height))
                    }
                    VerticalPosition::Ceiling => delta_theta_2(heating_system),
                };
                factor_to_temperature(
                    element, theta_i, theta_adj + delta_adj, theta_e, heating_system, room.height,
                )
            }
        };
        h_t_ia += element.area * element.u_value * f_ia_k;
    }
    Ok(h_t_ia)
}

/// Calculate H_T,iaBE to adjacent buildings.
/// ISSO 53 formule 4.17, PDF p.42: H_T,iaBE = Σ(A_k × U_k × f_ia,k)
///
/// f_ia,k volgens 4.18 (wand), 4.19 (vloer, Δθ₂) en 4.20 (plafond, Δθ₁). De norm
/// corrigeert hier alleen de eigen ruimte, niet θ_b. Zonder opgegeven temperatuur
/// geldt θ_b = 15 °C (par. 4.5).
pub fn calculate_h_t_adjacent_buildings(
    elements: &[&ConstructionElement],
    theta_i: f64,
    theta_e: f64,
    heating_system: HeatingSystem,
    room_height: f64,
) -> Result<f64> {
    let mut h_t_iabe = 0.0;

    for element in elements {
        let theta_b = element.adjacent_temperature.unwrap_or(15.0);
        let f_ia_k =
            factor_to_temperature(element, theta_i, theta_b, theta_e, heating_system, room_height);
        h_t_iabe += element.area * element.u_value * f_ia_k;
    }

    Ok(h_t_iabe)
}

/// Results from transmission calculation.
#[derive(Debug, Clone, PartialEq)]
pub struct TransmissionResult {
    /// Total transmission heat loss Φ_T,i in W.
    pub phi_t: f64,
    /// Heat loss coefficient to exterior H_T,ie in W/K.
    pub h_t_exterior: f64,
    /// Heat loss coefficient to adjacent heated rooms H_T,ia in W/K.
    pub h_t_adjacent_rooms: f64,
    /// Heat loss coefficient to unheated spaces H_T,iae in W/K.
    pub h_t_unheated: f64,
    /// Heat loss coefficient to adjacent buildings H_T,iaBE in W/K.
    pub h_t_adjacent_buildings: f64,
    /// Heat loss coefficient to ground H_T,ig in W/K.
    pub h_t_ground: f64,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{ConstructionElement, MaterialType, VerticalPosition, BoundaryType};

    #[test]
    fn test_h_t_exterior_smoke() {
        // 1 element A=10 m², U=0.3, exterior, use_forfaitaire_thermal_bridge=true
        // Expected: H_T,ie = 10 × (0.3 + 0.1) × 1.0 = 4.0 W/K
        let element = ConstructionElement {
            id: "wall1".to_string(),
            description: "Test wall".to_string(),
            area: 10.0,
            u_value: 0.3,
            boundary_type: BoundaryType::Exterior,
            material_type: MaterialType::Masonry,
            temperature_factor: None,
            adjacent_room_id: None,
            adjacent_temperature: None,
            vertical_position: VerticalPosition::Wall,
            use_forfaitaire_thermal_bridge: true,
            custom_delta_u_tb: None,
            ground_params: None,
            has_embedded_heating: false,
            unheated_space: None,
        };

        // Wall (verticaal) → geen Δθ₁, f_k = 1,0.
        let result = calculate_h_t_exterior(
            &[&element],
            21.0,
            -10.0,
            HeatingSystem::RadiatorenConvHtEnLuchtverwarming,
            3.0,
        );
        assert!(result.is_ok());
        let h_t_ie = result.unwrap();
        assert!((h_t_ie - 4.0).abs() < 0.001, "Expected 4.0, got {}", h_t_ie);
    }

    #[test]
    fn test_h_t_adjacent_rooms_smoke() {
        // 1 element A=20 m², U=0.5, adjacent_temperature=18°C, θ_i=21°C, θ_e=-10°C
        // f_ia,k = (21 - 18) / (21 - (-10)) = 3 / 31 ≈ 0.0968
        // Expected: H_T,ia = 20 × 0.5 × 0.0968 ≈ 0.968 W/K
        let element = ConstructionElement {
            id: "wall_adj".to_string(),
            description: "Adjacent room wall".to_string(),
            area: 20.0,
            u_value: 0.5,
            boundary_type: BoundaryType::AdjacentRoom,
            material_type: MaterialType::Masonry,
            temperature_factor: None,
            adjacent_room_id: None,
            adjacent_temperature: Some(18.0),
            vertical_position: VerticalPosition::Wall,
            use_forfaitaire_thermal_bridge: false,
            custom_delta_u_tb: None,
            ground_params: None,
            has_embedded_heating: false,
            unheated_space: None,
        };

        // Empty rooms list - should fallback to adjacent_temperature
        let rooms: Vec<Room> = vec![];

        let theta_i = 21.0;
        let theta_e = -10.0;
        let result = calculate_h_t_adjacent_rooms(&[&element], &own_room(), &rooms, theta_i, theta_e, LT);
        assert!(result.is_ok(), "Error: {:?}", result);
        let h_t_ia = result.unwrap();
        let expected = 20.0 * 0.5 * (3.0 / 31.0); // ≈ 0.968
        assert!((h_t_ia - expected).abs() < 0.001, "Expected {:.3}, got {:.3}", expected, h_t_ia);
    }

    /// M4a: expliciete temperature_factor wint DIRECT als f_ia,k, ook al is
    /// er ook een adjacent_temperature gezet (regressie voor ISSO 53
    /// voorbeeld 6.2: plafond-fiak=0,105 naar een gelijk-temperatuur
    /// bovenmoduul — een ΔT-afleiding zou hier ten onrechte 0 opleveren).
    /// A=18,7 m², U=2,43, factor=0,105 → HT,ia = 18,7 × 2,43 × 0,105 ≈ 4,7713.
    #[test]
    fn test_h_t_adjacent_rooms_temperature_factor_wins_over_delta_t() {
        let element = ConstructionElement {
            id: "plafond".to_string(),
            description: "Plafond naar bovenliggend moduul".to_string(),
            area: 18.7,
            u_value: 2.43,
            boundary_type: BoundaryType::AdjacentRoom,
            material_type: MaterialType::Masonry,
            temperature_factor: Some(0.105),
            adjacent_room_id: None,
            // Zelfde temperatuur als de eigen ruimte → een ΔT-afleiding zou
            // f_ia,k = 0 geven. temperature_factor moet dit overrulen.
            adjacent_temperature: Some(20.0),
            vertical_position: VerticalPosition::Ceiling,
            use_forfaitaire_thermal_bridge: false,
            custom_delta_u_tb: None,
            ground_params: None,
            has_embedded_heating: false,
            unheated_space: None,
        };
        let rooms: Vec<Room> = vec![];

        let h_t_ia = calculate_h_t_adjacent_rooms(&[&element], &own_room(), &rooms, 20.0, -8.5, LT).unwrap();
        let expected = 18.7 * 2.43 * 0.105;
        assert!(
            (h_t_ia - expected).abs() < 1e-9,
            "Expected {expected}, got {h_t_ia}"
        );
        // Sanity: zonder de M4a-fix zou dit 0 zijn (θ_i == θ_adj).
        assert!(h_t_ia > 0.0, "temperature_factor moet voorrang krijgen boven ΔT=0");
    }

    /// M4a: een adjacentRoom-element met ALLEEN temperature_factor (zonder
    /// adjacent_room_id of adjacent_temperature) moet geldig zijn — de
    /// validatie-herstructurering mag dit niet meer als fout afkeuren.
    #[test]
    fn test_h_t_adjacent_rooms_temperature_factor_only_is_valid() {
        let element = ConstructionElement {
            id: "plafond_alleen_factor".to_string(),
            description: "Plafond, alleen temperature_factor".to_string(),
            area: 10.0,
            u_value: 1.0,
            boundary_type: BoundaryType::AdjacentRoom,
            material_type: MaterialType::Masonry,
            temperature_factor: Some(0.2),
            adjacent_room_id: None,
            adjacent_temperature: None,
            vertical_position: VerticalPosition::Ceiling,
            use_forfaitaire_thermal_bridge: false,
            custom_delta_u_tb: None,
            ground_params: None,
            has_embedded_heating: false,
            unheated_space: None,
        };
        let rooms: Vec<Room> = vec![];

        let result = calculate_h_t_adjacent_rooms(&[&element], &own_room(), &rooms, 20.0, -10.0, LT);
        assert!(result.is_ok(), "temperature_factor-only element moet geldig zijn: {:?}", result);
        let expected = 10.0 * 1.0 * 0.2;
        assert!((result.unwrap() - expected).abs() < 1e-9);
    }

    /// M4a-regressie: zonder temperature_factor, adjacent_room_id ÉN
    /// adjacent_temperature moet de functie nog steeds een duidelijke fout
    /// geven (geen van drieën aanwezig).
    #[test]
    fn test_h_t_adjacent_rooms_no_resolution_data_errors() {
        let element = ConstructionElement {
            id: "onvolledig".to_string(),
            description: "Geen enkele resolutie-bron".to_string(),
            area: 10.0,
            u_value: 1.0,
            boundary_type: BoundaryType::AdjacentRoom,
            material_type: MaterialType::Masonry,
            temperature_factor: None,
            adjacent_room_id: None,
            adjacent_temperature: None,
            vertical_position: VerticalPosition::Wall,
            use_forfaitaire_thermal_bridge: false,
            custom_delta_u_tb: None,
            ground_params: None,
            has_embedded_heating: false,
            unheated_space: None,
        };
        let rooms: Vec<Room> = vec![];

        let result = calculate_h_t_adjacent_rooms(&[&element], &own_room(), &rooms, 20.0, -10.0, LT);
        assert!(result.is_err());
        let err = result.unwrap_err().to_string();
        assert!(err.contains("temperature_factor"));
        assert!(err.contains("adjacent_room_id"));
        assert!(err.contains("adjacent_temperature"));
    }

    #[test]
    fn test_h_t_adjacent_rooms_missing_temperature() {
        // Element zonder adjacent_temperature en room not found moet error geven
        let element = ConstructionElement {
            id: "wall_adj_bad".to_string(),
            description: "Adjacent room wall without temp".to_string(),
            area: 10.0,
            u_value: 0.3,
            boundary_type: BoundaryType::AdjacentRoom,
            material_type: MaterialType::Masonry,
            temperature_factor: None,
            adjacent_room_id: Some("room2".to_string()),
            adjacent_temperature: None, // Missing!
            vertical_position: VerticalPosition::Wall,
            use_forfaitaire_thermal_bridge: false,
            custom_delta_u_tb: None,
            ground_params: None,
            has_embedded_heating: false,
            unheated_space: None,
        };

        // Empty rooms list - should error because room2 not found and no adjacent_temperature
        let rooms: Vec<Room> = vec![];

        let result = calculate_h_t_adjacent_rooms(&[&element], &own_room(), &rooms, 21.0, -10.0, LT);
        assert!(result.is_err());
        let err = result.unwrap_err();
        assert!(err.to_string().contains("room2"));
        assert!(err.to_string().contains("not found"));
    }

    /// Helper: horizontaal dak-element (Ceiling) naar buiten.
    fn roof_element(area: f64, u: f64) -> ConstructionElement {
        ConstructionElement {
            id: "roof".to_string(),
            description: "Plat dak".to_string(),
            area,
            u_value: u,
            boundary_type: BoundaryType::Exterior,
            material_type: MaterialType::Masonry,
            temperature_factor: None,
            adjacent_room_id: None,
            adjacent_temperature: None,
            vertical_position: VerticalPosition::Ceiling,
            use_forfaitaire_thermal_bridge: false,
            custom_delta_u_tb: None,
            ground_params: None,
            has_embedded_heating: false,
            unheated_space: None,
        }
    }

    /// A5: plat dak (horizontaal) krijgt Δθ₁ → f_k = (θ_i + Δθ₁ − θ_e)/(θ_i − θ_e).
    /// radi-ht Δθ₁=3, θ_i=20, θ_e=−10 → f = 33/30 = 1,1 (+10%). A=10, U=0,3.
    #[test]
    fn test_h_t_exterior_horizontal_gets_delta_theta_1() {
        let roof = roof_element(10.0, 0.3);
        let h = calculate_h_t_exterior(
            &[&roof],
            20.0,
            -10.0,
            HeatingSystem::RadiatorenConvHtEnLuchtverwarming,
            3.0,
        )
        .unwrap();
        let expected = 10.0 * 0.3 * (33.0 / 30.0);
        assert!((h - expected).abs() < 1e-9, "Expected {expected}, got {h}");
        // +10% boven de stratificatie-loze waarde (10×0.3×1.0 = 3.0).
        assert!((h - 3.3).abs() < 1e-9);
    }

    /// Δθ₁=0 systeem (vloerverwarming-hoofd / betonkern) → geen verschuiving.
    #[test]
    fn test_h_t_exterior_horizontal_zero_delta() {
        let roof = roof_element(10.0, 0.3);
        let h = calculate_h_t_exterior(&[&roof], 20.0, -10.0, HeatingSystem::Vloerverwarming, 3.0)
            .unwrap();
        assert!((h - 3.0).abs() < 1e-9, "Δθ₁=0 → f_k=1,0; got {h}");
    }

    /// Vide-correctie: h=8 m → Δθ₁ ×2. radi-ht Δθ₁=3 → 6; f = 36/30 = 1,2.
    #[test]
    fn test_h_t_exterior_vide_correction() {
        let roof = roof_element(10.0, 0.3);
        let h = calculate_h_t_exterior(
            &[&roof],
            20.0,
            -10.0,
            HeatingSystem::RadiatorenConvHtEnLuchtverwarming,
            8.0,
        )
        .unwrap();
        let expected = 10.0 * 0.3 * (36.0 / 30.0); // 3.6
        assert!((h - expected).abs() < 1e-9, "Expected {expected}, got {h}");
    }

    /// Verticale buitenwand krijgt GEEN Δθ₁ (form. 4.3), ook bij ht-systeem.
    #[test]
    fn test_h_t_exterior_wall_no_delta() {
        let mut wall = roof_element(10.0, 0.3);
        wall.vertical_position = VerticalPosition::Wall;
        let h = calculate_h_t_exterior(
            &[&wall],
            20.0,
            -10.0,
            HeatingSystem::LokaleVerwarming, // Δθ₁=4 — mag NIET toegepast worden
            3.0,
        )
        .unwrap();
        assert!((h - 3.0).abs() < 1e-9, "Wand mag geen Δθ₁ krijgen; got {h}");
    }

    const LT: HeatingSystem = HeatingSystem::RadiatorenConvLt; // Δθ₁ = 2, Δθ₂ = −1

    fn test_room(id: &str, constructions: Vec<ConstructionElement>) -> Room {
        serde_json::from_value(serde_json::json!({
            "id": id, "name": id, "gebruiksFunctie": "kantoor", "ruimteType": "verblijfsruimte",
            "floorArea": 20.0, "height": 3.0, "customTemperature": 20.0, "bezetting": {},
            "constructions": serde_json::to_value(constructions).unwrap(),
        }))
        .unwrap()
    }

    fn own_room() -> Room {
        test_room("eigen", vec![])
    }

    /// Tussenvloer van 18,7 m² met U 2,43 (ISSO 53 par. 6.2) naar ruimte `to`.
    fn slab(position: VerticalPosition, to: &str) -> ConstructionElement {
        let mut slab = roof_element(18.7, 2.43);
        slab.boundary_type = BoundaryType::AdjacentRoom;
        slab.vertical_position = position;
        slab.adjacent_room_id = Some(to.to_string());
        slab
    }

    fn h_t_ia(element: &ConstructionElement, neighbour: Room, system: HeatingSystem) -> f64 {
        calculate_h_t_adjacent_rooms(&[element], &own_room(), &[neighbour], 20.0, -8.5, system).unwrap()
    }

    /// Formule 4.12 en 4.11 op het voorbeeld van par. 6.2: beide ruimten 20 °C,
    /// θ_e −8,5, lt-radiatoren. Plafond (22 − 19)/28,5 = 0,105 geeft 4,77 W/K;
    /// de vloer van de ruimte erboven −4,77 W/K.
    #[test]
    fn slab_between_equal_temperatures_matches_isso53_example() {
        let up = h_t_ia(&slab(VerticalPosition::Ceiling, "buur"), test_room("buur", vec![]), LT);
        let down = h_t_ia(&slab(VerticalPosition::Floor, "buur"), test_room("buur", vec![]), LT);
        assert!((up - 18.7 * 2.43 * 3.0 / 28.5).abs() < 1e-9, "{up}");
        assert!((up - 4.77).abs() < 0.02, "{up}");
        assert!((up + down).abs() < 1e-9, "{up} en {down}");
    }

    #[test]
    fn slab_with_only_a_neighbour_temperature_is_stratified() {
        let mut ceiling = slab(VerticalPosition::Ceiling, "");
        ceiling.adjacent_room_id = None;
        ceiling.adjacent_temperature = Some(18.0);
        let h = calculate_h_t_adjacent_rooms(&[&ceiling], &own_room(), &[], 20.0, -10.0, LT).unwrap();
        // (20 + 2) − (18 − 1) = 5 K
        assert!((h - 18.7 * 2.43 * 5.0 / 30.0).abs() < 1e-9, "{h}");
    }

    #[test]
    fn wall_between_equal_temperatures_stays_zero() {
        let h = h_t_ia(&slab(VerticalPosition::Wall, "buur"), test_room("buur", vec![]), LT);
        assert_eq!(h, 0.0);
    }

    /// Tabel 2.3 voetnoot 2: de hoogte van de ruimte eronder telt voor Δθ_a1.
    #[test]
    fn floor_uses_the_height_of_the_room_below() {
        let mut hall = test_room("buur", vec![]);
        hall.height = 8.0;
        let h = h_t_ia(&slab(VerticalPosition::Floor, "buur"), hall, LT);
        // (20 − 1) − (20 + 2 × 8/4) = −5 K
        assert!((h - 18.7 * 2.43 * -5.0 / 28.5).abs() < 1e-9, "{h}");
    }

    /// Par. 4.3: f_ia = 0 voor verwarmde vlakken, ook als de andere zijde verwarmd is.
    #[test]
    fn heated_slab_has_no_loss_on_either_side() {
        let system = HeatingSystem::VloerverwarmingPlusHtRadi; // Δθ₁ = 3, Δθ₂ = 0
        let mut floor_above = slab(VerticalPosition::Floor, "eigen");
        floor_above.has_embedded_heating = true;
        let ceiling = slab(VerticalPosition::Ceiling, "buur");
        assert_eq!(h_t_ia(&ceiling, test_room("buur", vec![floor_above.clone()]), system), 0.0);
        assert!(h_t_ia(&ceiling, test_room("buur", vec![]), system) > 0.0);
        // Deels verwarmd: het verlies telt mee.
        let mut unheated_part = floor_above.clone();
        unheated_part.has_embedded_heating = false;
        let partly = test_room("buur", vec![floor_above.clone(), unheated_part]);
        assert!(h_t_ia(&ceiling, partly, system) > 0.0);
        floor_above.adjacent_room_id = Some("buur".to_string());
        assert_eq!(h_t_ia(&floor_above, test_room("buur", vec![]), system), 0.0);
    }

    /// Een garage rekent als buitenlucht en heeft geen eigen gelaagdheid.
    #[test]
    fn neighbour_outside_the_envelope_has_no_stratification() {
        let mut garage = test_room("buur", vec![]);
        garage.custom_temperature = None;
        garage.ruimte_type = crate::model::enums::RuimteType::Garage;
        let h = h_t_ia(&slab(VerticalPosition::Ceiling, "buur"), garage, LT);
        assert!((h - 18.7 * 2.43 * 30.5 / 28.5).abs() < 1e-9, "{h}");
    }

    /// Formule 4.5: een vloer boven buitenlucht rekent met Δθ₂, ook in een hoge
    /// ruimte (de vide-correctie geldt alleen voor Δθ₁).
    #[test]
    fn floor_above_outside_air_uses_delta_theta_2() {
        let mut floor = roof_element(10.0, 0.3);
        floor.vertical_position = VerticalPosition::Floor;
        for height in [3.0, 8.0] {
            let h = calculate_h_t_exterior(&[&floor], 20.0, -10.0, LT, height).unwrap();
            assert!((h - 10.0 * 0.3 * 29.0 / 30.0).abs() < 1e-9, "{h}");
        }
    }

    /// Vloer, plafond en wand naar 15 °C, θ_i 20, θ_e −10: (20 + Δθ − 15) / 30.
    fn towards_15_degrees(boundary: BoundaryType) -> Vec<(ConstructionElement, f64)> {
        [
            (VerticalPosition::Wall, 5.0),
            (VerticalPosition::Floor, 4.0),
            (VerticalPosition::Ceiling, 7.0),
        ]
        .into_iter()
        .map(|(position, delta)| {
            let mut element = roof_element(10.0, 0.6);
            element.boundary_type = boundary;
            element.vertical_position = position;
            element.adjacent_temperature = Some(15.0);
            (element, 10.0 * 0.6 * delta / 30.0)
        })
        .collect()
    }

    /// Formule 4.18, 4.19 en 4.20.
    #[test]
    fn adjacent_building_is_stratified() {
        for (element, expected) in towards_15_degrees(BoundaryType::AdjacentBuilding) {
            let h = calculate_h_t_adjacent_buildings(&[&element], 20.0, -10.0, LT, 3.0).unwrap();
            assert!((h - expected).abs() < 1e-9, "{:?}: {h}", element.vertical_position);
        }
    }

    /// Formule 4.14, 4.15 en 4.16; een opgegeven factor gaat voor en blijft kaal.
    #[test]
    fn unheated_space_with_known_temperature_is_stratified() {
        for (mut element, expected) in towards_15_degrees(BoundaryType::Unheated) {
            let h = calculate_h_t_unheated(&[&element], 20.0, -10.0, LT, 3.0).unwrap();
            assert!((h - expected).abs() < 1e-9, "{:?}: {h}", element.vertical_position);
            element.temperature_factor = Some(0.5);
            let h = calculate_h_t_unheated(&[&element], 20.0, -10.0, LT, 3.0).unwrap();
            assert!((h - 3.0).abs() < 1e-9, "{h}");
            element.temperature_factor = None;
            element.adjacent_temperature = None;
            assert!(calculate_h_t_unheated(&[&element], 20.0, -10.0, LT, 3.0).is_err());
        }
    }
}
