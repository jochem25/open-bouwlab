//! Verwarming-keten orkestrator.
//!
//! Combineert afgifte (met regeling), distributie en opwekking tot een
//! maandelijks en jaarlijks eindenergiegebruik Q_H;use.
//!
//! ## Formule
//!
//! ```text
//! Q_H;em;in;mi = Q_H;nd;mi + Q_H;em;ls;mi            [MJ]  (9.9, 9.12a)
//! Q_H;use;mi   = Q_H;em;in;mi / (η_dist × η_gen)     [MJ]
//! Q_H;use;an   = Σ Q_H;use;mi                        [MJ]
//! ```
//!
//! Voor een warmtepomp is η_gen de SCOP; Q_H;use (elektriciteit) is dan lager dan
//! Q_H;nd (warmte).

pub mod distribution_loss;
pub mod emission_loss;
pub mod generation_efficiency;
pub mod monthly_use;

use nta8800_model::time::{Month, MonthlyProfile};
use nta8800_model::units::{Energy, Temperature};

use nta8800_demand::DemandResult;

use crate::errors::{HeatingCalcResult, HeatingError};
use crate::model::{DistributionSystem, GenerationSystem, HeatEmission};
use crate::result::{HeatingBreakdown, HeatingResult};

/// Temperaturen voor het afgifteverlies (formule 9.12a).
#[derive(Debug, Clone, PartialEq)]
pub struct HeatingTemperatures {
    /// Setpoint verwarming `θ_int;H;set` in °C.
    pub setpoint_c: Temperature,
    /// Maandgemiddelde buitentemperatuur `θ_e;avg` in °C (§17.2).
    pub outdoor_c: MonthlyProfile<Temperature>,
}

/// Bereken maandelijks en jaarlijks Q_H;use voor verwarming conform NTA 8800
/// H.9.
///
/// # Argumenten
///
/// - `demand` — [`DemandResult`] uit `nta8800-demand` (levert Q_H;nd per maand in MJ).
/// - `emission` — afgiftesysteem met regeling en waterzijdige inregeling.
/// - `distribution` — distributie-systeem met η_dist ∈ (0, 1].
/// - `generation` — opwekkings-systeem (HR-ketel, warmtepomp, elektr.
///   weerstand of stadsverwarming).
/// - `temperatures` — setpoint en maandgemiddelde buitentemperaturen.
///
/// # Returns
///
/// [`HeatingResult`] met `energy_carrier`, maandprofiel + jaartotaal Q_H;use
/// en breakdown.
///
/// # Errors
///
/// - [`HeatingError::InvalidTemperatureCorrection`] bij een ongeldige Δθ
/// - [`HeatingError::InvalidEfficiency`] bij η_dist buiten (0, 1]
/// - [`HeatingError::InvalidScop`] bij warmtepomp SCOP ≤ 0 of niet-eindig
/// - [`HeatingError::InvalidDistrictHeatingFactor`] bij stadswarmte-factor ≤ 0 of > 1
pub fn calculate_heating(
    demand: &DemandResult,
    emission: &HeatEmission,
    distribution: &DistributionSystem,
    generation: &GenerationSystem,
    temperatures: &HeatingTemperatures,
) -> HeatingCalcResult<HeatingResult> {
    // ---- Validatie ----
    let delta_k = emission.delta_theta_int_inc()?;
    let eta_dist = distribution.validated()?;
    let eta_gen = generation.efficiency()?;

    let eta_after_emission = eta_dist * eta_gen;
    if !eta_after_emission.is_finite() || eta_after_emission <= 0.0 {
        return Err(HeatingError::InvalidEfficiency {
            name: "η_dist × η_gen",
            value: eta_after_emission,
            upper: f64::INFINITY,
        });
    }

    // ---- Maandlus: Q_H;use = (Q_H;nd + Q_H;em;ls) / (η_dist × η_gen) ----
    let mut out_q_use = [0.0_f64; 12];
    let mut annual_q_nd = 0.0;
    let mut annual_q_em_in = 0.0;
    for month in Month::all() {
        let q_nd: Energy = demand.monthly_heating_demand[month];
        let loss = emission_loss::loss_fraction(
            delta_k,
            temperatures.setpoint_c,
            temperatures.outdoor_c[month],
        );
        let q_em_in = q_nd * (1.0 + loss);
        annual_q_nd += q_nd;
        annual_q_em_in += q_em_in;
        out_q_use[month.index()] = monthly_use::monthly_q_h_use(q_em_in, eta_after_emission);
    }
    let monthly_q_h_use = MonthlyProfile::new(out_q_use);
    let annual_q_h_use: Energy = out_q_use.iter().sum();
    let eta_em = if annual_q_em_in > 0.0 {
        annual_q_nd / annual_q_em_in
    } else {
        1.0
    };

    Ok(HeatingResult {
        energy_carrier: generation.energy_carrier(),
        monthly_q_h_use,
        annual_q_h_use,
        breakdown: HeatingBreakdown {
            emission_efficiency: eta_em,
            delta_theta_int_inc_k: delta_k,
            distribution_efficiency: eta_dist,
            generation_efficiency: eta_gen,
            total_efficiency: eta_em * eta_after_emission,
            monthly_q_h_nd: demand.monthly_heating_demand.clone(),
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{ControlSystem, EmissionSystem, EnergyCarrier, HRClass};

    /// 20 °C binnen en 0 °C buiten, elke maand.
    fn nul_graden() -> HeatingTemperatures {
        HeatingTemperatures {
            setpoint_c: 20.0,
            outdoor_c: MonthlyProfile::from_constant(0.0),
        }
    }

    fn sample_demand(monthly_mj: [f64; 12]) -> DemandResult {
        DemandResult {
            monthly_heating_demand: MonthlyProfile::new(monthly_mj),
            monthly_cooling_demand: MonthlyProfile::from_constant(0.0),
            annual_heating_demand: monthly_mj.iter().sum(),
            annual_cooling_demand: 0.0,
            breakdown: nta8800_demand::DemandBreakdown {
                monthly_q_ht: MonthlyProfile::from_constant(0.0),
                monthly_q_gn: MonthlyProfile::from_constant(0.0),
                monthly_q_sol: MonthlyProfile::from_constant(0.0),
                monthly_q_int: MonthlyProfile::from_constant(0.0),
                monthly_utilization_heating: MonthlyProfile::from_constant(0.0),
                monthly_utilization_cooling: MonthlyProfile::from_constant(0.0),
                time_constant_hours: 48.0,
            },
        }
    }

    /// Synthetische winter-dominante vraag: 10 000 MJ januari, aflopend.
    fn winter_dominant_demand() -> DemandResult {
        sample_demand([
            10_000.0, 8_500.0, 6_500.0, 3_500.0, 1_000.0, 100.0, 0.0, 50.0, 800.0, 3_000.0,
            6_000.0, 9_000.0,
        ])
    }

    #[test]
    fn hr107_ht_radiator_realistic() {
        // 10 GJ januari, HR107 (0,95), distributie 0,95, radiator met onbekende
        // regeling en inregeling: Δθ = 0,35 + 2,5 + 0,7 = 3,55 K.
        // Verlies = 3,55 / 23,55 = 0,1507 → begrensd op 0,15.
        // Q_H;use jan = 10_000 × 1,15 / 0,9025 = 12_742 MJ gas
        let demand = winter_dominant_demand();
        let r = calculate_heating(
            &demand,
            &HeatEmission::new(EmissionSystem::RadiatorHighTemp),
            &DistributionSystem::default_insulated(),
            &GenerationSystem::HRBoiler {
                class: HRClass::HR107,
            },
            &nul_graden(),
        )
        .unwrap();
        assert_eq!(r.energy_carrier, EnergyCarrier::Gas);
        let jan = r.monthly_q_h_use[Month::Januari];
        assert!(
            (jan - 10_000.0 * 1.15 / 0.9025).abs() < 1e-6,
            "Q_H;use januari: {jan} (verwacht 12_742)"
        );
        let expected_total = 0.9025 / 1.15;
        assert!((r.breakdown.total_efficiency - expected_total).abs() < 1e-9);
    }

    #[test]
    fn heat_pump_scop_4_approximates_quarter() {
        // Q_H;nd = 12 000 MJ per maand constant.
        // SCOP = 4, vloerverwarming Δθ = 3,5 K → verlies 3,5/23,5; η_dist = 0.95
        // Q_H;use (elek) = 12_000 × 1,1489 / 3,8 ≈ 3_628 MJ
        let demand = sample_demand([12_000.0; 12]);
        let r = calculate_heating(
            &demand,
            &HeatEmission::new(EmissionSystem::FloorHeating),
            &DistributionSystem::default_insulated(),
            &GenerationSystem::HeatPump { scop: 4.0 },
            &nul_graden(),
        )
        .unwrap();
        assert_eq!(r.energy_carrier, EnergyCarrier::Electricity);
        let expected = 12_000.0 * (1.0 + 3.5 / 23.5) / (0.95 * 4.0);
        let jan = r.monthly_q_h_use[Month::Januari];
        assert!(
            (jan - expected).abs() < 1e-6,
            "Q_H;use januari: {jan} (verwacht {expected})"
        );
        // Sanity: Q_H;use moet ongeveer een kwart van Q_H;nd zijn
        // (SCOP=4 domineert de keten).
        assert!(jan > 3_000.0 && jan < 3_700.0);
    }

    #[test]
    fn electric_resistance_plain() {
        // Q_H;nd = 1 000 MJ, afgifteverlies 15 %, η_dist = 0.95, η_gen = 1.0
        // Q_H;use = 1000 × 1,15 / 0,95 ≈ 1 211 MJ
        let demand = sample_demand([1_000.0; 12]);
        let r = calculate_heating(
            &demand,
            &HeatEmission::new(EmissionSystem::RadiatorLowTemp),
            &DistributionSystem::default_insulated(),
            &GenerationSystem::ElectricResistance,
            &nul_graden(),
        )
        .unwrap();
        assert_eq!(r.energy_carrier, EnergyCarrier::Electricity);
        let expected = 1_000.0 * 1.15 / 0.95;
        let jan = r.monthly_q_h_use[Month::Januari];
        assert!((jan - expected).abs() < 1e-6);
    }

    #[test]
    fn scop_1_equals_electric_resistance() {
        // Sanity: SCOP = 1 maakt warmtepomp thermisch identiek aan weerstand.
        let demand = sample_demand([5_000.0; 12]);
        let r_hp = calculate_heating(
            &demand,
            &HeatEmission::new(EmissionSystem::RadiatorHighTemp),
            &DistributionSystem::default_insulated(),
            &GenerationSystem::HeatPump { scop: 1.0 },
            &nul_graden(),
        )
        .unwrap();
        let r_el = calculate_heating(
            &demand,
            &HeatEmission::new(EmissionSystem::RadiatorHighTemp),
            &DistributionSystem::default_insulated(),
            &GenerationSystem::ElectricResistance,
            &nul_graden(),
        )
        .unwrap();
        for m in Month::all() {
            assert!((r_hp.monthly_q_h_use[m] - r_el.monthly_q_h_use[m]).abs() < 1e-9);
        }
        assert!(
            (r_hp.annual_q_h_use - r_el.annual_q_h_use).abs()
                <= 1e-9 * r_hp.annual_q_h_use.abs().max(1.0)
        );
    }

    #[test]
    fn district_heating_carrier() {
        let demand = sample_demand([2_000.0; 12]);
        let r = calculate_heating(
            &demand,
            &HeatEmission::new(EmissionSystem::FloorHeating),
            &DistributionSystem::default_insulated(),
            &GenerationSystem::DistrictHeating { factor: 0.9 },
            &nul_graden(),
        )
        .unwrap();
        assert_eq!(r.energy_carrier, EnergyCarrier::DistrictHeat);
    }

    #[test]
    fn annual_is_sum_of_monthly() {
        let demand = winter_dominant_demand();
        let r = calculate_heating(
            &demand,
            &HeatEmission::new(EmissionSystem::RadiatorLowTemp),
            &DistributionSystem::default_insulated(),
            &GenerationSystem::HRBoiler {
                class: HRClass::HR104,
            },
            &nul_graden(),
        )
        .unwrap();
        let sum_monthly: f64 = Month::all().iter().map(|m| r.monthly_q_h_use[*m]).sum();
        assert!(
            (r.annual_q_h_use - sum_monthly).abs() < 1e-9,
            "annual != Σ monthly"
        );
    }

    #[test]
    fn winter_exceeds_summer() {
        let demand = winter_dominant_demand();
        let r = calculate_heating(
            &demand,
            &HeatEmission::new(EmissionSystem::RadiatorHighTemp),
            &DistributionSystem::default_insulated(),
            &GenerationSystem::HRBoiler {
                class: HRClass::HR107,
            },
            &nul_graden(),
        )
        .unwrap();
        assert!(r.monthly_q_h_use[Month::Januari] > r.monthly_q_h_use[Month::Juli]);
    }

    #[test]
    fn zero_demand_gives_zero_use() {
        let demand = sample_demand([0.0; 12]);
        let r = calculate_heating(
            &demand,
            &HeatEmission::new(EmissionSystem::RadiatorHighTemp),
            &DistributionSystem::default_insulated(),
            &GenerationSystem::HRBoiler {
                class: HRClass::HR100,
            },
            &nul_graden(),
        )
        .unwrap();
        assert!((r.annual_q_h_use - 0.0).abs() < 1e-12);
        for m in Month::all() {
            assert!((r.monthly_q_h_use[m] - 0.0).abs() < 1e-12);
        }
    }

    #[test]
    fn invalid_scop_propagates() {
        let demand = sample_demand([1.0; 12]);
        let err = calculate_heating(
            &demand,
            &HeatEmission::new(EmissionSystem::RadiatorHighTemp),
            &DistributionSystem::default_insulated(),
            &GenerationSystem::HeatPump { scop: -2.0 },
            &nul_graden(),
        )
        .unwrap_err();
        assert!(matches!(err, HeatingError::InvalidScop { .. }));
    }

    #[test]
    fn invalid_distribution_propagates() {
        let demand = sample_demand([1.0; 12]);
        let err = calculate_heating(
            &demand,
            &HeatEmission::new(EmissionSystem::RadiatorHighTemp),
            &DistributionSystem { efficiency: 0.0 },
            &GenerationSystem::HRBoiler {
                class: HRClass::HR107,
            },
            &nul_graden(),
        )
        .unwrap_err();
        assert!(matches!(err, HeatingError::InvalidEfficiency { .. }));
    }

    #[test]
    fn breakdown_includes_q_h_nd_input() {
        let demand = winter_dominant_demand();
        let r = calculate_heating(
            &demand,
            &HeatEmission::new(EmissionSystem::RadiatorHighTemp),
            &DistributionSystem::default_insulated(),
            &GenerationSystem::HRBoiler {
                class: HRClass::HR107,
            },
            &nul_graden(),
        )
        .unwrap();
        for m in Month::all() {
            assert!(
                (r.breakdown.monthly_q_h_nd[m] - demand.monthly_heating_demand[m]).abs() < 1e-12
            );
        }
    }

    #[test]
    fn serde_round_trip_heating_result() {
        let demand = winter_dominant_demand();
        let r = calculate_heating(
            &demand,
            &HeatEmission::new(EmissionSystem::FloorHeating),
            &DistributionSystem::moderate(),
            &GenerationSystem::HeatPump { scop: 4.5 },
            &nul_graden(),
        )
        .unwrap();
        let json = serde_json::to_string(&r).unwrap();
        let back: HeatingResult = serde_json::from_str(&json).unwrap();
        // JSON float round-trip kan laatste ULP verliezen; vergelijk numeriek
        // binnen ULP-tolerantie. Structuur moet exact kloppen.
        assert_eq!(r.energy_carrier, back.energy_carrier);
        for m in Month::all() {
            let a = r.monthly_q_h_use[m];
            let b = back.monthly_q_h_use[m];
            assert!((a - b).abs() <= 1e-9 * a.abs().max(1.0), "Q_H;use {m:?}");
        }
        assert!(
            (r.annual_q_h_use - back.annual_q_h_use).abs()
                <= 1e-9 * r.annual_q_h_use.abs().max(1.0)
        );
        assert!((r.breakdown.total_efficiency - back.breakdown.total_efficiency).abs() < 1e-12);
    }

    #[test]
    fn hr107_beter_dan_hr100() {
        // Bij zelfde afgifte/distributie/regeling moet HR-107 minder Q_H;use
        // vragen dan HR-100 (hogere η_gen = lager gasverbruik).
        let demand = winter_dominant_demand();
        let r100 = calculate_heating(
            &demand,
            &HeatEmission::new(EmissionSystem::RadiatorHighTemp),
            &DistributionSystem::default_insulated(),
            &GenerationSystem::HRBoiler {
                class: HRClass::HR100,
            },
            &nul_graden(),
        )
        .unwrap();
        let r107 = calculate_heating(
            &demand,
            &HeatEmission::new(EmissionSystem::RadiatorHighTemp),
            &DistributionSystem::default_insulated(),
            &GenerationSystem::HRBoiler {
                class: HRClass::HR107,
            },
            &nul_graden(),
        )
        .unwrap();
        assert!(r107.annual_q_h_use < r100.annual_q_h_use);
    }

    #[test]
    fn betere_regeling_verlaagt_het_gebruik() {
        let gebruik = |control| {
            calculate_heating(
                &winter_dominant_demand(),
                &HeatEmission::new(EmissionSystem::FloorHeating).with_control(control),
                &DistributionSystem::default_insulated(),
                &GenerationSystem::HeatPump { scop: 4.0 },
                &nul_graden(),
            )
            .unwrap()
            .annual_q_h_use
        };
        let kamer = gebruik(ControlSystem::MainRoomThermostat);
        let kranen = gebruik(ControlSystem::CentralWithRoomValves);
        let individueel = gebruik(ControlSystem::IndividualPerRoom);
        assert!(individueel < kranen && kranen < kamer);
    }
}
