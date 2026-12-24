//! Resultaat: correctiefactor voor gebouwautomatisering.

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

/// Correctiefactor f_BACS (NTA 8800 §5.5.8), voor verwarming en koeling samen.
///
/// Toepassing volgens formules 5.20a, 5.20b en 5.21: op E_H, E_C en de
/// hulpenergie van verwarming en koeling.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, JsonSchema)]
pub struct AutomationFactors {
    /// 1,0 of 1,05.
    pub f_bacs: f64,
}

impl AutomationFactors {
    /// Geen correctie (f_BACS = 1,0).
    #[must_use]
    pub const fn unity() -> Self {
        Self { f_bacs: 1.0 }
    }
}
