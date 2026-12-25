//! Vabi Elements `.vp` project file importer.
//!
//! This module provides functionality to import Vabi Elements project files (.vp format)
//! into ISSO 51 Project structures. A `.vp` file is a ZIP archive containing an SQLite
//! database with building, climate, and ventilation data.
//!
//! ## Usage
//!
//! ```rust,no_run
//! # #[cfg(feature = "vabi-import")]
//! use isso51_core::import::vabi::import_vabi_project;
//! use std::path::Path;
//!
//! # #[cfg(feature = "vabi-import")]
//! let project = import_vabi_project(Path::new("project.vp")).unwrap();
//! println!("Imported project: {}", project.info.name);
//! ```
//!
//! ## Supported Data
//!
//! Currently imports:
//! - Basic project information (name, number, description)
//! - Building design conditions (qv10, infiltration method, building type)
//! - Climate data (design outdoor temperature)
//! - Ventilation system configuration
//! - Room metadata (name, design temperature)
//!
//! ## Limitations
//!
//! - Alleen de actieve variant (`ProjectVersion.CurrentVariantID`) wordt gelezen
//! - Complex ventilation mappings fall back to MechanicalExhaust with TODO comment
//! - `adjacent_room_id`-koppeling (cell-coupling) ontbreekt nog; binnenwanden
//!   rekenen via het legacy `adjacent_temperature`-veld uit `BoundaryTemperatures`
//!
//! ## Warnings
//!
//! Niet-fatale afwijkingen (niet-afleidbare velden, conservatieve fallbacks)
//! komen als `Vec<String>` mee in [`mapper::VabiImportResult`] — gebruik
//! [`mapper::import_vabi_project_with_warnings`]. De legacy
//! [`mapper::import_vabi_project`] echoot ze naar stderr.

#[cfg(feature = "vabi-import")]
pub mod mapper;

#[cfg(feature = "vabi-import")]
pub mod unzip;

#[cfg(feature = "vabi-import")]
pub use mapper::{
    calculate_room_floor_area, calculate_room_height, current_variant_id, import_vabi_project,
    import_vabi_project_with_warnings, unique_room_id,
    map_building, map_building_with_warnings, map_climate, map_constructions_per_room,
    map_constructions_per_room_with_warnings, map_project_info, map_ventilation,
    VabiImportError, VabiImportResult,
};

// Re-export for public API when feature is enabled
#[cfg(feature = "vabi-import")]
pub use unzip::extract_elements_database;