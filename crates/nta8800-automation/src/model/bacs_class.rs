//! BACS-klassen volgens NEN-EN-ISO 52120-1 (NTA 8800 §5.5.8.2).

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

/// Klasse van een gebouwautomatiseringssysteem, van A (hoogste energieprestatie)
/// tot D (niet energie-efficiënt).
///
/// NTA 8800 gebruikt de klasse alleen voor de toets op f_BACS; er hoort geen
/// besparingsfactor per klasse bij.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "UPPERCASE")]
pub enum BacsClass {
    /// Klasse A.
    A,
    /// Klasse B.
    B,
    /// Klasse C.
    C,
    /// Klasse D.
    D,
}

impl BacsClass {
    /// Alle klassen, van beste naar slechtste.
    #[must_use]
    pub const fn all_ordered() -> [Self; 4] {
        [Self::A, Self::B, Self::C, Self::D]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serde_round_trip_all_classes() {
        assert_eq!(serde_json::to_string(&BacsClass::A).unwrap(), "\"A\"");
        for class in BacsClass::all_ordered() {
            let json = serde_json::to_string(&class).unwrap();
            assert_eq!(serde_json::from_str::<BacsClass>(&json).unwrap(), class);
        }
    }
}
