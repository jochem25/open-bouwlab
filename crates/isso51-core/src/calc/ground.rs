//! Warmteverlies naar de grond, ISSO 51:2023 par. 2.5.5 (formule 2.26 t/m 2.29).

use crate::model::construction::ConstructionElement;
use crate::model::enums::VerticalPosition;
use crate::tables::thermal_bridge;

/// Jaargemiddelde buitentemperatuur θ_me voor Nederland in °C (par. 2.5.5).
pub const THETA_ME: f64 = 10.5;

/// `H_T,ig = 1,45 × A × U_equiv × f_gw × f_ig` van een grondvlak in W/K.
///
/// Is `ground_params.u_equivalent` groter dan 0, dan gelden de opgegeven
/// waarden. Ontbreekt hij (0 of geen `ground_params`), dan rekent de kern zelf:
/// - vloer: formule 2.29 met z = 0 en `b_prime`. Is die er niet, dan B' = 2: de
///   ondergrens geeft de hoogste U_equiv;
/// - wand: U_equiv = U_k + ΔU_TB, want de diepte z is niet bekend;
/// - f_ig volgens formule 2.27 (wand) of 2.28 (vloer), 0 bij een verwarmd vlak.
///
/// Een vlak zonder U-waarde blijft 0 W/K; dat meldt de importcontrole.
pub fn h_t_ground_element(
    element: &ConstructionElement,
    theta_i: f64,
    theta_e: f64,
    delta_2: f64,
) -> f64 {
    let given = element.ground_params.as_ref();
    let f_gw = given.map_or(1.0, |gp| gp.ground_water_factor);
    if let Some(gp) = given.filter(|gp| gp.u_equivalent > 0.0) {
        return 1.45 * f_gw * element.area * gp.fg2 * gp.u_equivalent;
    }

    let denom = theta_i - theta_e;
    if element.has_embedded_heating || element.u_value <= 0.0 || denom.abs() < 1e-9 {
        return 0.0;
    }
    let u_k = element.u_value
        + thermal_bridge::delta_u_tb(
            element.use_forfaitaire_thermal_bridge,
            element.custom_delta_u_tb,
        );
    let is_wall = element.vertical_position == VerticalPosition::Wall;
    let (u_equivalent, delta) = if is_wall {
        (u_k, 0.0)
    } else {
        let b_prime = given
            .and_then(|gp| gp.b_prime)
            .filter(|b| b.is_finite() && *b > 0.0)
            .unwrap_or(B_PRIME_MIN);
        // A = 1 en O = 2/B' geven B' = 2·A/O; begrensd op 2 tot en met 50.
        let u_e = u_equivalent_ground_floor(1.0, 2.0 / b_prime, u_k).unwrap_or(u_k);
        (u_e, delta_2)
    };
    let f_ig = ((theta_i + delta - THETA_ME) / denom).max(0.0);
    1.45 * f_gw * element.area * u_equivalent * f_ig
}

/// Ondergrens voor de equivalente warmtedoorgangscoëfficiënt U_e,k.
/// ISSO 53 §4.6 — `U_equiv,k ≥ 0,1 W/(m²·K)` (zelfde grondmodel als
/// ISSO 51:2023 Figuur 4.2).
const U_EQUIV_MIN: f64 = 0.1;

/// Clamp-grenzen voor de geometrische hulpwaarde B' = 2·A/O.
/// ISSO 53 §4.6: `2 ≤ B' ≤ 50`.
pub const B_PRIME_MIN: f64 = 2.0;
const B_PRIME_MAX: f64 = 50.0;

/// Equivalente U-waarde U_e voor een grondvloer op maaiveld (z = 0).
///
/// Norm-vorm van ISSO 53 formule 4.24 / tabel 4.3 (vloer-parameterset),
/// PDF p.44 — visueel geverifieerd (PM-verificatie 2026-06-10):
///
/// ```text
/// U_e = a / ( b + (c₁ + B')^n₁ + (c₂ + z)^n₂ + (c₃ + U_k)^n₃ ) + d
/// ```
///
/// Zelfde implementatie als `crates/isso53-core/src/calc/ground.rs`
/// (`calculate_u_equivalent`); ISSO 51 en ISSO 53 delen hetzelfde grondmodel
/// (`H_T,ig = 1,45 × …`, formule 4.18 resp. 4.21 / Figuur 4.2,
/// [`crate::formulas::ISSO_51_2023_FIGUUR4_2`]). Norm-ijkpunten (zie tests):
/// schilvoorbeeld ISSO 53 p.59 (B' = 14,29, U_k = 0,36954 → 0,181) en
/// detailvoorbeeld p.65 (B' = 12,07, U_k = 0,31 → 0,177).
///
/// `z = 0` omdat de geparste Vabi-structuren geen vloerdiepte onder maaiveld
/// bevatten; voor een reguliere grondvloer is dat de norm-aanname. De z-term
/// reduceert dan tot de constante `c₂^n₂`.
///
/// # Arguments
/// * `area` — vloeroppervlak A in m²
/// * `perimeter` — omtrek O in m
/// * `u_construction` — U_k inclusief ΔU_TB in W/(m²·K)
///
/// # Returns
/// `Some(U_e)` (geclampt op minimaal 0,1), of `None` bij ongeldige invoer.
pub fn u_equivalent_ground_floor(area: f64, perimeter: f64, u_construction: f64) -> Option<f64> {
    if area <= 0.0 || perimeter <= 0.0 || u_construction <= 0.0 {
        return None;
    }

    let b_prime = (2.0 * area / perimeter).clamp(B_PRIME_MIN, B_PRIME_MAX);

    // Vloer-parameterset (ISSO 53 tabel 4.3, PDF p.44) — letterlijk.
    const A: f64 = 0.9671;
    const B: f64 = -7.455;
    const C1: f64 = 10.76;
    const N1: f64 = 0.5532;
    const C2: f64 = 9.773;
    const N2: f64 = 0.6027;
    const C3: f64 = 0.0265;
    const N3: f64 = -0.9296;
    const D: f64 = -0.0203;

    // Norm-vorm 4.24 met z = 0: noemer b + (c₁+B')^n₁ + c₂^n₂ + (c₃+U_k)^n₃.
    let denom =
        B + (C1 + b_prime).powf(N1) + C2.powf(N2) + (C3 + u_construction).powf(N3);
    if denom <= 1e-9 {
        // Buiten het geldigheidsdomein (alleen bij fysisch onzinnige invoer);
        // voor de import-context: geen U_e bepaalbaar → caller-fallback U_k.
        return None;
    }

    Some((A / denom + D).max(U_EQUIV_MIN))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn element(extra: serde_json::Value) -> ConstructionElement {
        let mut v = json!({
            "id": "v", "description": "vloer", "area": 18.65, "u_value": 0.24,
            "boundary_type": "ground", "material_type": "masonry",
            "vertical_position": "floor", "use_forfaitaire_thermal_bridge": true,
        });
        v.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
        serde_json::from_value(v).unwrap()
    }

    fn placeholder() -> serde_json::Value {
        json!({ "u_equivalent": 0.0, "ground_water_factor": 1.0, "fg2": 1.0 })
    }

    /// G-30: U_k 0,34 en B' 2 geven U_equiv 0,289; f_ig = (20 - 1 - 10,5) / 30.
    #[test]
    fn floor_without_u_equivalent_is_calculated() {
        let expected = 1.45 * 18.65 * 0.2888 * 8.5 / 30.0;
        for e in [element(json!({ "ground_params": placeholder() })), element(json!({}))] {
            let h = h_t_ground_element(&e, 20.0, -10.0, -1.0);
            assert!((h - expected).abs() < 0.01, "{h} != {expected}");
        }
    }

    /// ISSO 53 par. 6: B' 12,07 en U_k 0,31 geven U_equiv 0,177.
    #[test]
    fn floor_uses_the_b_prime_of_the_building() {
        let h = |b_prime: serde_json::Value| {
            let e = element(json!({ "u_value": 0.21, "ground_params":
                { "u_equivalent": 0.0, "b_prime": b_prime } }));
            h_t_ground_element(&e, 20.0, -10.0, -1.0)
        };
        let expected = 1.45 * 18.65 * 0.1774 * 8.5 / 30.0;
        assert!((h(json!(12.07)) - expected).abs() < 0.01, "{}", h(json!(12.07)));
        assert_eq!(h(json!(0.0)), h(json!(null)));
        assert_eq!(h(json!(1.0)), h(json!(2.0)));
        assert!(h(json!(12.07)) < h(json!(2.0)));
    }

    #[test]
    fn given_parameters_win() {
        let e = element(json!({ "ground_params":
            { "u_equivalent": 0.2, "ground_water_factor": 1.15, "fg2": 0.5 } }));
        let h = h_t_ground_element(&e, 20.0, -10.0, -1.0);
        assert!((h - 1.45 * 1.15 * 18.65 * 0.5 * 0.2).abs() < 1e-9);
    }

    #[test]
    fn wall_uses_its_own_u_and_no_stratification() {
        let e = element(json!({ "vertical_position": "wall" }));
        let h = h_t_ground_element(&e, 20.0, -10.0, -1.0);
        assert!((h - 1.45 * 18.65 * 0.34 * 9.5 / 30.0).abs() < 1e-9);
    }

    #[test]
    fn heated_or_unknown_floor_and_cold_room_give_zero() {
        let h = |e, theta_i| h_t_ground_element(&e, theta_i, -10.0, 0.0);
        assert_eq!(h(element(json!({ "has_embedded_heating": true })), 20.0), 0.0);
        assert_eq!(h(element(json!({ "u_value": 0.0 })), 20.0), 0.0);
        assert_eq!(h(element(json!({})), 8.0), 0.0);
    }
}
