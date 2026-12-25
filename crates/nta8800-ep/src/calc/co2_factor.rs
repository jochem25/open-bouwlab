//! CO2-emissiecoëfficiënten volgens NTA 8800:2025+C1:2026 tabel 5.3 (§5.5.6.1).
//!
//! Implementeert lookup-functie voor `KCO2` per energiedrager conform
//! [`NTA_8800_2025_TABEL_AB1`] (historische anchor-naam; de getalswaarden staan in
//! 2025+C1 in tabel 5.3, p. 96 — niet in bijlage AB, dat nu de informatieve
//! ZEB-indicator bevat). Tabel 5.3 (p. 97-98) geeft de waarden in kg CO2eq/kWh;
//! deze module rekent om naar kg CO2eq/MJ (gedeeld door 3,6).

use crate::{EnergyCarrier, EpError};

/// Omrekening van kWh naar MJ.
const MJ_PER_KWH: f64 = 3.6;

/// Elektriciteit, kg CO2eq/kWh. Tabel 5.3 zet aangeleverd, zelf gebruikt en
/// geëxporteerd op dezelfde waarde.
const KCO2_ELEKTRICITEIT: f64 = 0.268;
/// Aardgas, kg CO2eq/kWh (tabel 5.3).
const KCO2_AARDGAS: f64 = 0.218;
/// Externe warmtelevering zonder kwaliteitsverklaring, kg CO2eq/kWh (tabel 5.3).
const KCO2_EXTERNE_WARMTE: f64 = 0.09;
/// Biomassa ≤ 500 kW die aan bijlage R voldoet, kg CO2eq/kWh: 0,5 × 0,104
/// (tabel 5.3). Zelfde klasse als de primaire factor 0,5 uit tabel 5.2.
const KCO2_BIOMASSA: f64 = 0.5 * 0.104;

/// Geeft de CO2-emissiecoëfficiënt `KCO2` voor een energiedrager in kg CO2/MJ.
///
/// Waarden conform NTA 8800:2025+C1:2026 tabel 5.3 (§5.5.6.1, p. 97-98):
/// - Aardgas: 0,218 kg/kWh = 0,0606 kg/MJ
/// - Elektriciteit: 0,268 kg/kWh = 0,0744 kg/MJ
/// - Stadswarmte: 0,09 kg/kWh = 0,0250 kg/MJ (zonder kwaliteitsverklaring)
/// - Biomassa en pellets: 0,5 × 0,104 kg/kWh = 0,0144 kg/MJ (≤ 500 kW, bijlage R)
/// - Hernieuwbare elektriciteit (PV): **0,0744** kg/MJ — op eigen perceel
///   opgewekte PV die zelf-gebruikt of geëxporteerd wordt, vermijdt net-emissies
///   tegen `KCO2;pr;us;el = KCO2;exp;el = KCO2;del;el` (tabel 5.3 zet alle drie de
///   elektriciteitskolommen gelijk, 0,268/kWh). PV verlaagt dus de CO2-indicator,
///   analoog aan de primaire-energie-saldering.
///
/// **SOURCE:** NTA 8800:2025+C1:2026 tabel 5.3 (§5.5.6.1, p. 97-98)
///
/// # Errors
///
/// Retourneert [`EpError::MissingCo2Factor`] als de energiedrager niet in
/// tabel 5.3 is gedefinieerd (theoretisch onmogelijk met huidige enum).
///
/// # Voorbeeld
///
/// ```
/// # use nta8800_ep::{EnergyCarrier, calc::co2_factor::co2_factor};
/// let f_co2_gas = co2_factor(EnergyCarrier::Aardgas)?;
/// assert!((f_co2_gas - 0.218 / 3.6).abs() < 1e-9);
///
/// // PV vermijdt net-CO2 tegen de elektriciteitsfactor (tabel 5.3).
/// let f_co2_pv = co2_factor(EnergyCarrier::HernieuwbareElektriciteit)?;
/// assert!((f_co2_pv - 0.268 / 3.6).abs() < 1e-9);
/// # Ok::<(), Box<dyn std::error::Error>>(())
/// ```
#[allow(clippy::match_same_arms)] // Elektriciteit (afname) vs. PV (vermeden) — beide 0,268/kWh, semantisch verschillend
pub fn co2_factor(carrier: EnergyCarrier) -> Result<f64, EpError> {
    let per_kwh = match carrier {
        EnergyCarrier::Aardgas => KCO2_AARDGAS,
        EnergyCarrier::Elektriciteit => KCO2_ELEKTRICITEIT,
        EnergyCarrier::Stadswarmte => KCO2_EXTERNE_WARMTE,
        EnergyCarrier::Biomassa | EnergyCarrier::Pellets => KCO2_BIOMASSA,
        // PV vermeden net-emissie: KCO2;exp;el = KCO2;del;el (tabel 5.3, alle
        // elektriciteitskolommen gelijk).
        EnergyCarrier::HernieuwbareElektriciteit => KCO2_ELEKTRICITEIT,
    };

    Ok(per_kwh / MJ_PER_KWH)
}

#[cfg(test)]
mod tests {
    use super::*;
    use approx::assert_relative_eq;

    #[test]
    fn co2_factors_match_tabel_5_3() {
        assert_relative_eq!(
            co2_factor(EnergyCarrier::Aardgas).unwrap(),
            0.218 / 3.6,
            epsilon = 1e-9
        );
        assert_relative_eq!(
            co2_factor(EnergyCarrier::Elektriciteit).unwrap(),
            0.268 / 3.6,
            epsilon = 1e-9
        );
        assert_relative_eq!(
            co2_factor(EnergyCarrier::Stadswarmte).unwrap(),
            0.09 / 3.6,
            epsilon = 1e-9
        );
        assert_relative_eq!(
            co2_factor(EnergyCarrier::Biomassa).unwrap(),
            0.5 * 0.104 / 3.6,
            epsilon = 1e-9
        );
        assert_relative_eq!(
            co2_factor(EnergyCarrier::Pellets).unwrap(),
            0.5 * 0.104 / 3.6,
            epsilon = 1e-9
        );
        // PV vermijdt net-CO2 tegen KCO2;exp;el = KCO2;del;el (tabel 5.3, p. 96).
        assert_relative_eq!(
            co2_factor(EnergyCarrier::HernieuwbareElektriciteit).unwrap(),
            0.268 / 3.6,
            epsilon = 1e-9
        );
    }

    #[test]
    fn all_energy_carriers_have_co2_factor() {
        for &carrier in EnergyCarrier::all() {
            assert!(
                co2_factor(carrier).is_ok(),
                "Energiedrager {carrier:?} heeft geen CO2-beleidsfactor"
            );
        }
    }

    #[test]
    fn co2_factors_are_non_negative() {
        for &carrier in EnergyCarrier::all() {
            let factor = co2_factor(carrier).unwrap();
            assert!(
                factor >= 0.0,
                "CO2-beleidsfactor voor {carrier:?} is negatief: {factor}"
            );
        }
    }

    #[test]
    fn renewable_fuels_have_low_co2() {
        // Hernieuwbare *brandstoffen* (biomassa/pellets) hebben een lage
        // verbrandings-CO2. PV (HernieuwbareElektriciteit) valt hier bewust
        // buiten: zijn "factor" is de vermeden NET-emissie (= elektriciteits-
        // factor, tabel 5.3), geen brandstof-emissie.
        for &carrier in EnergyCarrier::all() {
            if carrier.is_renewable() && carrier != EnergyCarrier::HernieuwbareElektriciteit {
                let factor = co2_factor(carrier).unwrap();
                assert!(
                    factor <= 0.02, // Max 20 g CO2/MJ voor hernieuwbare brandstoffen
                    "Hernieuwbare brandstof {carrier:?} heeft hoge CO2-factor: {factor}"
                );
            }
        }
    }
}
