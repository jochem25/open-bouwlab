//! Thermal bridge correction values (ΔU_TB).
//! ISSO 51 — forfaitaire methode.

/// ΔU_TB voor "overige situaties" (ISSO 51:2023 tabel 2.2, p.29), de waarde als
/// het project geen `thermal_bridge_situation` kiest. De andere rijen staan in
/// [`ThermalBridgeSituation`](crate::model::enums::ThermalBridgeSituation).
pub const DELTA_U_TB_FORFAITAIRE: f64 = 0.1;

/// Returns the thermal bridge correction ΔU_TB in W/(m²·K)
/// for a given construction element.
///
/// Een projectkeuze uit tabel 2.2 is dan al als `custom_value` ingevuld, zie
/// [`crate::calculate`].
pub fn delta_u_tb(use_forfaitaire: bool, custom_value: Option<f64>) -> f64 {
    if let Some(custom) = custom_value {
        return custom;
    }
    if use_forfaitaire {
        DELTA_U_TB_FORFAITAIRE
    } else {
        0.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_forfaitaire_default() {
        assert_eq!(delta_u_tb(true, None), 0.1);
    }

    #[test]
    fn test_no_thermal_bridge() {
        assert_eq!(delta_u_tb(false, None), 0.0);
    }

    #[test]
    fn test_custom_value() {
        assert_eq!(delta_u_tb(true, Some(0.05)), 0.05);
    }
}
