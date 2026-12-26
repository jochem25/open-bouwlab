//! Bronverlies van vloer-, wand- en plafondverwarming (ISSO 53 par. 3.8 en 5.1.2).
//!
//! Een verwarmd vlak heeft in de transmissie factor 0 (par. 4.2, 4.4, 4.5, 4.6): het
//! vertrek verliest daar geen warmte. De opwekker levert die warmte wel. Dat deel is
//! Φ_verlies uit formule 5.6 (en 3.30) en telt alleen in het aansluitvermogen, niet in
//! Φ_HL,i (formule 4.1).

use crate::model::{BoundaryType, ConstructionElement, Room, VerticalPosition};
use crate::tables::temperature::is_outside_envelope;

/// Grens tussen een geïsoleerd en een overig vlak: R_c in m²K/W.
const RC_INSULATED: f64 = 3.0;

/// Aandeel van Φ_HL,i: (R_c ≥ 3, overig).
type Fractions = (f64, f64);

/// Vloer in de vertrekmethode, par. 5.1.2.
pub const FLOOR_ROOM_METHOD: Fractions = (0.2, 0.5);
/// Vloer in de schilmethode, par. 3.8. De norm geeft hier andere waarden dan in 5.1.2.
pub const FLOOR_SHELL_METHOD: Fractions = (0.15, 0.4);
/// Wand en plafond, par. 3.8. Par. 5.1.2 noemt ze wel, maar geeft geen eigen waarde.
const WALL_AND_CEILING: Fractions = (0.2, 0.5);

/// Verliest dit verwarmde vlak warmte die de opwekker extra moet leveren?
///
/// - Tussen verwarmde vertrekken blijft de warmte in het gebouw. Een buurruimte buiten
///   de thermische schil (garage) telt als buiten.
/// - Voor vloerverwarming boven een ander gebouw geeft par. 5.1.2 nul.
/// - Een wand of plafond naar een onverwarmde ruimte noemt de norm alleen bij de
///   factor 0 (par. 4.4) en niet bij het bronverlies. Hij telt hier mee: anders
///   verdwijnt het verlies uit het aansluitvermogen.
fn loses_source_heat(element: &ConstructionElement, all_rooms: &[Room]) -> bool {
    element.has_embedded_heating
        && match element.boundary_type {
            BoundaryType::Exterior | BoundaryType::Ground | BoundaryType::Unheated => true,
            BoundaryType::AdjacentBuilding => element.vertical_position != VerticalPosition::Floor,
            BoundaryType::AdjacentRoom => all_rooms.iter().any(|r| {
                Some(r.id.as_str()) == element.adjacent_room_id.as_deref() && is_outside_envelope(r)
            }),
            BoundaryType::Water => false,
        }
}

/// R_c = 1/U − R_si − R_se, zelfde overgangsweerstanden als in isso51-core.
fn rc(element: &ConstructionElement) -> f64 {
    if element.u_value <= 0.0 {
        return 0.0;
    }
    let r_si = match element.vertical_position {
        VerticalPosition::Floor => 0.17,
        VerticalPosition::Wall => 0.13,
        VerticalPosition::Ceiling => 0.10,
    };
    let r_se = if element.boundary_type == BoundaryType::Ground { 0.0 } else { 0.04 };
    1.0 / element.u_value - r_si - r_se
}

/// Som van de fracties voor vloer, wand en plafond (formule 3.30), te
/// vermenigvuldigen met Φ_HL,i. Bij meer vlakken van dezelfde soort telt de soort
/// één keer, met de slechtst geïsoleerde.
pub fn source_loss_fraction(room: &Room, all_rooms: &[Room], floor: Fractions) -> f64 {
    [
        (VerticalPosition::Floor, floor),
        (VerticalPosition::Wall, WALL_AND_CEILING),
        (VerticalPosition::Ceiling, WALL_AND_CEILING),
    ]
    .into_iter()
    .filter_map(|(position, (insulated, other))| {
        room.constructions
            .iter()
            .filter(|e| e.vertical_position == position && loses_source_heat(e, all_rooms))
            .map(rc)
            .reduce(f64::min)
            // Marge voor afronding: U uit R_c = 3 geeft terug 2,9999999.
            .map(|rc| if rc >= RC_INSULATED - 1e-6 { insulated } else { other })
    })
    .sum()
}
