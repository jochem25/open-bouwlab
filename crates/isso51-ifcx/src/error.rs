//! Error types for IFCX operations.

use thiserror::Error;

#[derive(Debug, Error)]
pub enum IfcxError {
    #[error("Missing required IFC entry: {0}")]
    MissingEntry(&'static str),

    #[error("Missing required attribute '{1}' on {0}")]
    MissingAttribute(&'static str, &'static str),

    /// Attribuut aanwezig, maar niet leesbaar als het verwachte type.
    #[error("Invalid attribute '{key}' on entry {path}: {detail}")]
    InvalidAttribute {
        path: String,
        key: &'static str,
        detail: String,
    },

    /// Enum-waarde die de rekenkern niet kent. Bewust een fout en geen default:
    /// een stille default rekent een ander gebouw door (review D-01).
    #[error("Unknown value for '{field}' on entry {path}: {detail}")]
    UnknownValue {
        path: String,
        field: &'static str,
        detail: String,
    },

    #[error("JSON error: {0}")]
    Json(#[from] serde_json::Error),

    #[error("Calculation error: {0}")]
    Calc(#[from] isso51_core::error::Isso51Error),
}

pub type Result<T> = std::result::Result<T, IfcxError>;
