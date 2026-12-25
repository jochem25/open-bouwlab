//! Norm-identifier constanten voor `nta8800-automation`.
//!
//! Conventie: zie [`nta8800_model::references`].

/// §5.5.8 Correctiefactor voor BACS (p. 99-100): de rekenregel voor f_BACS.
pub const NTA_8800_2025_PARAG5_5_8: &str = "nta_8800_2025_parag5_5_8";

/// §15.3 BACS: verwijst voor de rekenregel naar §5.5.8.
pub const NTA_8800_2025_PARAG15_3: &str = "nta_8800_2025_parag15_3";

/// NEN-EN-ISO 52120-1: definitie van de klassen A tot en met D.
pub const NEN_EN_ISO_52120_1: &str = "nen_en_iso_52120_1";

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    const ALL: &[&str] = &[
        NTA_8800_2025_PARAG5_5_8,
        NTA_8800_2025_PARAG15_3,
        NEN_EN_ISO_52120_1,
    ];

    #[test]
    fn canonical_strings_are_unique() {
        let set: HashSet<&&str> = ALL.iter().collect();
        assert_eq!(
            set.len(),
            ALL.len(),
            "Dubbele canonieke string in references.rs"
        );
    }

    #[test]
    fn all_constants_have_prefix() {
        for id in ALL {
            // Norm-verwijzingen hebben eigen prefix
            let valid_prefixes = ["nta_8800_2025_", "nen_en_", "nen_iso_"];
            assert!(
                valid_prefixes.iter().any(|prefix| id.starts_with(prefix)),
                "Constante {id:?} heeft geen geldige prefix"
            );
        }
    }

    #[test]
    fn no_whitespace_in_canonical_strings() {
        for id in ALL {
            assert!(
                !id.chars().any(char::is_whitespace),
                "Constante {id:?} bevat whitespace"
            );
        }
    }
}