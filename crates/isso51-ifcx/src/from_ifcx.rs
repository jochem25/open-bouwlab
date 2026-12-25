//! Convert an IFCX document to an isso51-core `Project`.
//!
//! Reads the `isso51::` namespace attributes from IfcSpace, IfcBuilding,
//! and IfcProject entries and maps them to the isso51-core domain model.

use std::collections::HashMap;

use serde::de::DeserializeOwned;

use isso51_core::model::{
    Building, ConstructionElement, DesignConditions, Project, ProjectInfo, Room,
    VentilationConfig,
};

use crate::document::{ifc_class, IfcxDataEntry, IfcxDocument};
use crate::error::{IfcxError, Result};
use crate::namespace::{
    ns, Isso51Building, Isso51Conditions, Isso51Construction, Isso51GroundParams,
    Isso51ProjectInfo, Isso51Room, Isso51Ventilation,
};

/// Extract an isso51-core `Project` from an IFCX document.
///
/// The document must contain:
/// - One IfcProject entry with `isso51::conditions` (design climate)
/// - One IfcBuilding entry with `isso51::building` (building properties)
/// - One or more IfcSpace entries with `isso51::room` (room properties)
/// - Construction elements as children of IfcSpace with `isso51::construction`
pub fn project_from_ifcx(doc: &IfcxDocument) -> Result<Project> {
    project_from_ifcx_with_warnings(doc).map(|(project, _)| project)
}

/// Als [`project_from_ifcx`], met de meldingen over waarden die niet zijn
/// overgenomen en waarvoor de rekenkern een voorzichtige aanname heeft.
pub fn project_from_ifcx_with_warnings(doc: &IfcxDocument) -> Result<(Project, Vec<String>)> {
    let mut warnings = Vec::new();
    // Find the project entry
    let project_entries = doc.find_by_class(ifc_class::PROJECT);
    let project_entry = project_entries
        .first()
        .ok_or(IfcxError::MissingEntry("IfcProject"))?;

    // Find the building entry
    let building_entries = doc.find_by_class(ifc_class::BUILDING);
    let building_entry = building_entries
        .first()
        .ok_or(IfcxError::MissingEntry("IfcBuilding"))?;

    // Extract conditions from project
    let conditions: Isso51Conditions = project_entry
        .try_attr(ns::CONDITIONS)?
        .ok_or(IfcxError::MissingAttribute(
            "IfcProject",
            ns::CONDITIONS,
        ))?;

    // Extract building data
    let building_data: Isso51Building = building_entry
        .try_attr(ns::BUILDING)?
        .ok_or(IfcxError::MissingAttribute(
            "IfcBuilding",
            ns::BUILDING,
        ))?;

    // Extract ventilation config from project or building
    let (ventilation_entry, ventilation_data): (_, Isso51Ventilation) =
        match project_entry.try_attr(ns::VENTILATION)? {
            Some(data) => Some((project_entry, data)),
            None => building_entry
                .try_attr(ns::VENTILATION)?
                .map(|data| (building_entry, data)),
        }
        .ok_or(IfcxError::MissingAttribute(
            "IfcProject|IfcBuilding",
            ns::VENTILATION,
        ))?;

    // Build path→entry index for resolving children
    let entry_map: HashMap<&str, &IfcxDataEntry> =
        doc.data.iter().map(|e| (e.path.as_str(), e)).collect();

    // Find all IfcSpace entries
    let space_entries = doc.find_by_class(ifc_class::SPACE);
    if space_entries.is_empty() {
        return Err(IfcxError::MissingEntry("IfcSpace"));
    }

    // Convert spaces to rooms
    let mut rooms = Vec::with_capacity(space_entries.len());
    for (i, space) in space_entries.iter().enumerate() {
        let room = space_to_room(space, &entry_map, i)?;
        rooms.push(room);
    }

    // Second pass: resolve adjacent_room_path → adjacent_room_id.
    // Build a lookup from space path → assigned room id (owned Strings to avoid borrow conflict).
    let space_path_to_room_id: HashMap<String, String> = space_entries
        .iter()
        .zip(rooms.iter())
        .map(|(space, room)| (space.path.clone(), room.id.clone()))
        .collect();

    // Collect pending updates: (room_idx, constr_idx, adjacent_room_id).
    let mut updates: Vec<(usize, usize, String)> = Vec::new();
    for (room_idx, space) in space_entries.iter().enumerate() {
        let mut constr_idx = 0;
        for child_path in space.children.values() {
            if let Some(child_entry) = entry_map.get(child_path.as_str()) {
                if let Some(constr) =
                    child_entry.try_attr::<Isso51Construction>(ns::CONSTRUCTION)?
                {
                    if let Some(ref adj_path) = constr.adjacent_room_path {
                        if let Some(adj_room_id) = space_path_to_room_id.get(adj_path) {
                            updates.push((room_idx, constr_idx, adj_room_id.clone()));
                        }
                    }
                    constr_idx += 1;
                }
            }
        }
    }

    // Apply updates.
    for (room_idx, constr_idx, adj_room_id) in updates {
        if constr_idx < rooms[room_idx].constructions.len() {
            rooms[room_idx].constructions[constr_idx].adjacent_room_id = Some(adj_room_id);
        }
    }

    // Extract optional project info metadata.
    let project_info_data: Option<Isso51ProjectInfo> =
        project_entry.try_attr(ns::PROJECT_INFO)?;

    // Map to isso51-core types
    let project = Project {
        info: ProjectInfo {
            name: project_entry
                .ifc_prop("Name")
                .and_then(|v| v.as_str())
                .unwrap_or("IFCX Import")
                .to_string(),
            project_number: project_info_data
                .as_ref()
                .and_then(|pi| pi.project_number.clone()),
            address: project_info_data
                .as_ref()
                .and_then(|pi| pi.address.clone()),
            client: project_info_data
                .as_ref()
                .and_then(|pi| pi.client.clone()),
            date: project_info_data
                .as_ref()
                .and_then(|pi| pi.date.clone()),
            engineer: project_info_data
                .as_ref()
                .and_then(|pi| pi.engineer.clone()),
            notes: project_info_data
                .as_ref()
                .and_then(|pi| pi.notes.clone()),
        },
        building: map_building(&building_data, &building_entry.path)?,
        climate: map_conditions(&conditions),
        ventilation: map_ventilation(&ventilation_data, &ventilation_entry.path, &mut warnings)?,
        rooms,
    };

    Ok((project, warnings))
}

fn space_to_room(
    space: &IfcxDataEntry,
    entry_map: &HashMap<&str, &IfcxDataEntry>,
    index: usize,
) -> Result<Room> {
    let room_data: Isso51Room = space
        .try_attr(ns::ROOM)?
        .ok_or(IfcxError::MissingAttribute("IfcSpace", ns::ROOM))?;

    let name = space
        .ifc_prop("Name")
        .and_then(|v| v.as_str())
        .unwrap_or("Ruimte")
        .to_string();

    let id = format!("r{}", index + 1);

    // Collect construction elements from children
    let mut constructions = Vec::new();
    for (child_name, child_path) in &space.children {
        if let Some(child_entry) = entry_map.get(child_path.as_str()) {
            if let Some(constr) = child_entry.try_attr::<Isso51Construction>(ns::CONSTRUCTION)? {
                constructions.push(map_construction(
                    &constr,
                    child_name,
                    constructions.len(),
                    child_entry,
                )?);
            }
        }
    }

    Ok(Room {
        id,
        name,
        function: parse_enum(&space.path, "room.function", &room_data.function)?,
        custom_temperature: room_data.custom_temperature,
        floor_area: room_data.floor_area,
        height: room_data.height,
        constructions,
        heating_system: parse_enum_opt(
            &space.path,
            "room.heating_system",
            room_data.heating_system.as_deref(),
        )?
        .unwrap_or(isso51_core::model::HeatingSystem::RadiatorLt),
        ventilation_rate: room_data.ventilation_rate,
        has_mechanical_exhaust: room_data.has_mechanical_exhaust,
        has_mechanical_supply: room_data.has_mechanical_supply,
        fraction_outside_air: room_data.fraction_outside_air,
        supply_air_temperature: None,
        air_source_room_id: None,
        internal_air_temperature: None,
        clamp_positive: true,
        unheated: room_data.unheated,
    })
}

fn map_construction(
    constr: &Isso51Construction,
    name: &str,
    index: usize,
    child_entry: &IfcxDataEntry,
) -> Result<ConstructionElement> {
    use isso51_core::model::enums::VerticalPosition;

    let path = child_entry.path.as_str();

    // Read ground params from separate namespace key if present.
    let ground_params = child_entry
        .try_attr::<Isso51GroundParams>(ns::GROUND)?
        .map(|gp| isso51_core::model::construction::GroundParameters {
            u_equivalent: gp.u_equivalent,
            ground_water_factor: gp.ground_water_factor,
            fg2: gp.fg2,
            b_prime: gp.b_prime,
        });

    Ok(ConstructionElement {
        id: format!("c{}", index + 1),
        description: if constr.description.is_empty() {
            name.to_string()
        } else {
            constr.description.clone()
        },
        area: constr.area,
        u_value: constr.u_value,
        boundary_type: parse_enum(path, "construction.boundary_type", &constr.boundary_type)?,
        material_type: parse_enum(path, "construction.material_type", &constr.material_type)?,
        temperature_factor: constr.temperature_factor,
        adjacent_room_id: None, // resolved by path in a second pass if needed
        adjacent_temperature: constr.adjacent_temperature,
        vertical_position: parse_enum_opt(
            path,
            "construction.vertical_position",
            constr.vertical_position.as_deref(),
        )?
        .unwrap_or(VerticalPosition::Wall),
        use_forfaitaire_thermal_bridge: constr.use_forfaitaire_thermal_bridge,
        custom_delta_u_tb: constr.custom_delta_u_tb,
        ground_params,
        has_embedded_heating: constr.has_embedded_heating,
        catalog_ref: None,
        uw_breakdown: None,
    })
}

fn map_building(data: &Isso51Building, path: &str) -> Result<Building> {
    Ok(Building {
        building_type: parse_enum(path, "building.building_type", &data.building_type)?,
        qv10: data.qv10,
        total_floor_area: data.total_floor_area,
        security_class: parse_enum(path, "building.security_class", &data.security_class)?,
        has_night_setback: data.has_night_setback,
        warmup_time: data.warmup_time,
        building_height: None,
        num_floors: data.num_floors.unwrap_or(1),
        infiltration_method: parse_enum_opt(
            path,
            "building.infiltration_method",
            data.infiltration_method.as_deref(),
        )?
        .unwrap_or_default(),
        dwelling_class: None,
        construction_variant: None,
        construction_year: None,
        aggregation_method: Default::default(),
        heating_control_type: Default::default(),
        c_eff: None,
        built_after_2015: true,
        all_floor_heating: false,
        thermal_bridge_situation: data.thermal_bridge_situation,
    })
}

fn map_conditions(data: &Isso51Conditions) -> DesignConditions {
    let mut dc = DesignConditions::default();
    dc.theta_e = data.theta_e;
    if let Some(tb) = data.theta_b_residential {
        dc.theta_b_residential = tb;
    }
    dc
}

fn map_ventilation(
    data: &Isso51Ventilation,
    path: &str,
    warnings: &mut Vec<String>,
) -> Result<VentilationConfig> {
    // Onbekend is hier geen fout: de kern kent "type onbekend" en rekent dan met
    // de laagste toevoertemperatuur. Het mag alleen niet stil gebeuren.
    let frost_protection =
        parse_enum_opt(path, "ventilation.frost_protection", data.frost_protection.as_deref())
            .unwrap_or_else(|e| {
                warnings.push(format!("{e}. Gerekend met onbekende vorstbeveiliging."));
                None
            });
    Ok(VentilationConfig {
        system_type: parse_enum(path, "ventilation.system_type", &data.system_type)?,
        has_heat_recovery: data.has_heat_recovery,
        heat_recovery_efficiency: data.heat_recovery_efficiency,
        frost_protection,
        supply_temperature: None,
        has_preheating: false,
        preheating_temperature: None,
    })
}

// ---------------------------------------------------------------------------
// String → enum (snake_case from IFCX JSON)
// ---------------------------------------------------------------------------

/// Lees een enum-waarde via de serde-namen van de kern, zodat schrijven
/// (`to_ifcx`) en lezen dezelfde lijst delen. Een onbekende waarde is een fout,
/// nooit een stille default (review D-01).
fn parse_enum<T: DeserializeOwned>(path: &str, field: &'static str, value: &str) -> Result<T> {
    serde_json::from_value(serde_json::Value::String(value.to_string())).map_err(|e| {
        IfcxError::UnknownValue {
            path: path.to_string(),
            field,
            detail: e.to_string(),
        }
    })
}

/// Als [`parse_enum`], voor een optioneel veld: afwezig blijft `None`.
fn parse_enum_opt<T: DeserializeOwned>(
    path: &str,
    field: &'static str,
    value: Option<&str>,
) -> Result<Option<T>> {
    value.map(|v| parse_enum(path, field, v)).transpose()
}
