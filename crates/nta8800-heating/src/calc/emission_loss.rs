//! Afgifteverlies `Q_H;em;ls` (NTA 8800 §9.3.2, formules 9.11, 9.12 en 9.12a).

/// Bovengrens van het verlies als deel van de warmtebehoefte (formule 9.12a).
pub const MAX_LOSS_FRACTION: f64 = 0.15;

/// Afgifteverlies als fractie van `Q_H;nd` in één maand.
///
/// ```text
/// Q_H;em;ls / Q_H;em;out = min(Δθ_int;inc / (θ_int;set + Δθ_int;inc − θ_e;avg) ; 0,15)
/// ```
///
/// Is de buitentemperatuur niet lager dan het setpoint, dan is het verlies nul.
///
/// - `delta_k`: som van de temperatuurcorrecties in K
/// - `setpoint_c`: setpoint verwarming in °C
/// - `outdoor_c`: maandgemiddelde buitentemperatuur in °C
#[must_use]
pub fn loss_fraction(delta_k: f64, setpoint_c: f64, outdoor_c: f64) -> f64 {
    if setpoint_c - outdoor_c <= 0.0 {
        return 0.0;
    }
    (delta_k / (setpoint_c + delta_k - outdoor_c)).min(MAX_LOSS_FRACTION)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn koude_maand_volgt_de_breuk() {
        // Δθ = 2,0 K; 20 °C binnen, 0 °C buiten: 2 / 22.
        assert!((loss_fraction(2.0, 20.0, 0.0) - 2.0 / 22.0).abs() < 1e-12);
    }

    #[test]
    fn milde_maand_wordt_begrensd_op_15_procent() {
        // 3,5 / (20 + 3,5 − 10) = 0,259 → 0,15.
        assert!((loss_fraction(3.5, 20.0, 10.0) - 0.15).abs() < 1e-12);
    }

    #[test]
    fn warme_maand_geeft_nul() {
        assert!(loss_fraction(3.5, 20.0, 20.0).abs() < 1e-12);
        assert!(loss_fraction(3.5, 20.0, 25.0).abs() < 1e-12);
    }
}
