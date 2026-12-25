//! Hulpwaarde B' van de begane grond uit de ruimtecontouren (IfcSpace).

use super::thermal::{
    ThermalImport, ThermalOrientation, ThermalRoom, ThermalRoomType,
};

/// Zo ver achter een rand wordt naar een volgende verwarmde ruimte gezocht (m).
/// Moet groter zijn dan de dikste binnenwand; contouren liggen op het wandvlak.
const NEIGHBOUR_REACH_M: f64 = 0.8;
/// Stapgrootte langs een rand (m).
const SAMPLE_STEP_M: f64 = 0.1;
/// Kleiner is een meetfout in de contour, geen rand (m).
const MIN_EDGE_M: f64 = 1e-6;

type Point = [f64; 2];

/// Vloer op de grond van het hele gebouw.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GroundFootprint {
    /// Vloeroppervlak A_vl op de grond in m².
    pub area_m2: f64,
    /// Lengte O langs buitenlucht of onverwarmd in m.
    pub perimeter_m: f64,
}

impl GroundFootprint {
    /// `B' = 2·A_vl/O` (ISSO 51:2023 par. 2.5.5, ISSO 53 par. 4.6), nog zonder
    /// de grenzen 2 en 50; die legt de rekenkern op.
    pub fn b_prime(&self) -> f64 {
        2.0 * self.area_m2 / self.perimeter_m
    }
}

/// Bepaal A_vl en O over alle verwarmde ruimten met een vloer op de grond.
///
/// Een stuk contour telt als buitenrand als er haaks erop binnen
/// [`NEIGHBOUR_REACH_M`] geen andere verwarmde ruimte op dezelfde bouwlaag ligt.
/// Een gat in het model telt dus als buiten: O te groot, B' te klein, verlies aan
/// de hoge kant. `None` als er geen vloer op de grond is, of als een van die
/// ruimten geen bruikbare contour heeft.
pub fn ground_footprint(input: &ThermalImport) -> Option<GroundFootprint> {
    let room_type = |id: &str| input.rooms.iter().find(|r| r.id == id).map(|r| &r.room_type);
    let mut area_m2 = 0.0;
    let mut on_ground: Vec<&ThermalRoom> = Vec::new();
    for c in input.constructions.iter().filter(|c| c.orientation == ThermalOrientation::Floor) {
        if room_type(&c.room_b) != Some(&ThermalRoomType::Ground) {
            continue;
        }
        let Some(room) = input
            .rooms
            .iter()
            .find(|r| r.id == c.room_a && r.room_type == ThermalRoomType::Heated)
        else {
            continue;
        };
        area_m2 += c.gross_area_m2;
        if !on_ground.iter().any(|r| r.id == room.id) {
            on_ground.push(room);
        }
    }

    let contours: Vec<(&ThermalRoom, &[Point])> = input
        .rooms
        .iter()
        .filter(|r| r.room_type == ThermalRoomType::Heated)
        .filter_map(|r| Some((r, r.boundary_polygon.as_deref()?)))
        .collect();

    let mut perimeter_m = 0.0;
    for room in on_ground {
        let contour = room.boundary_polygon.as_deref().filter(|p| p.len() >= 3)?;
        let turn = signed_area(contour).signum();
        let neighbours: Vec<&[Point]> = contours
            .iter()
            .filter(|(r, _)| r.id != room.id && r.level == room.level)
            .map(|(_, p)| *p)
            .filter(|p| boxes_within(contour, p, NEIGHBOUR_REACH_M))
            .collect();
        for (a, b) in edges(contour) {
            let length = (b[0] - a[0]).hypot(b[1] - a[1]);
            if length < MIN_EDGE_M {
                continue;
            }
            let along = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
            let outward = [along[1] * turn, -along[0] * turn];
            let samples = (length / SAMPLE_STEP_M).ceil().max(1.0);
            for i in 0..samples as usize {
                let t = (i as f64 + 0.5) / samples * length;
                let from = [a[0] + along[0] * t, a[1] + along[1] * t];
                let enclosed = neighbours
                    .iter()
                    .any(|p| edges(p).any(|(c, d)| ray_hits(from, outward, c, d)));
                if !enclosed {
                    perimeter_m += length / samples;
                }
            }
        }
    }
    (area_m2 > 0.0 && perimeter_m > 0.0).then_some(GroundFootprint { area_m2, perimeter_m })
}

fn edges(p: &[Point]) -> impl Iterator<Item = (Point, Point)> + '_ {
    p.iter().copied().zip(p.iter().copied().cycle().skip(1))
}

/// Oppervlak met teken: positief bij een contour tegen de klok in.
fn signed_area(p: &[Point]) -> f64 {
    edges(p).map(|(a, b)| a[0] * b[1] - b[0] * a[1]).sum::<f64>() / 2.0
}

fn boxes_within(p: &[Point], q: &[Point], reach: f64) -> bool {
    let range = |pts: &[Point], axis: usize| {
        pts.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), v| {
            (lo.min(v[axis]), hi.max(v[axis]))
        })
    };
    (0..2).all(|axis| {
        let (p_lo, p_hi) = range(p, axis);
        let (q_lo, q_hi) = range(q, axis);
        q_lo <= p_hi + reach && p_lo <= q_hi + reach
    })
}

/// Raakt de straal van `from` in `direction` het lijnstuk `c`-`d` binnen bereik?
/// Afstand 0 telt mee: ruimten zonder wand ertussen delen hun rand.
fn ray_hits(from: Point, direction: Point, c: Point, d: Point) -> bool {
    let edge = [d[0] - c[0], d[1] - c[1]];
    let cross = direction[0] * edge[1] - direction[1] * edge[0];
    if cross.abs() < 1e-12 {
        return false;
    }
    let w = [c[0] - from[0], c[1] - from[1]];
    let distance = (w[0] * edge[1] - w[1] * edge[0]) / cross;
    let position = (w[0] * direction[1] - w[1] * direction[0]) / cross;
    (-MIN_EDGE_M..=NEIGHBOUR_REACH_M).contains(&distance) && (0.0..=1.0).contains(&position)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    fn rect(x0: f64, y0: f64, x1: f64, y1: f64) -> Value {
        json!([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])
    }

    fn import(rooms: &[(&str, &str, Value)]) -> ThermalImport {
        let mut list: Vec<Value> = rooms
            .iter()
            .map(|(id, kind, polygon)| {
                json!({"id": id, "name": id, "type": kind, "level": "0",
                       "boundary_polygon": polygon})
            })
            .collect();
        list.push(json!({"id": "grond", "name": "grond", "type": "ground"}));
        let floors: Vec<Value> = rooms
            .iter()
            .map(|(id, _, _)| {
                json!({"id": format!("v-{id}"), "room_a": id, "room_b": "grond",
                       "orientation": "floor", "gross_area_m2": 50.0, "layers": []})
            })
            .collect();
        serde_json::from_value(json!({
            "version": "1.2", "source": "ifc", "exported_at": "2026-12-25T12:00:00Z",
            "rooms": list, "constructions": floors
        }))
        .unwrap()
    }

    fn perimeter(rooms: &[(&str, &str, Value)]) -> f64 {
        ground_footprint(&import(rooms)).unwrap().perimeter_m
    }

    #[test]
    fn free_standing_room_has_its_full_contour() {
        let f = ground_footprint(&import(&[("a", "heated", rect(0.0, 0.0, 10.0, 5.0))])).unwrap();
        assert!((f.perimeter_m - 30.0).abs() < 1e-9);
        assert!((f.b_prime() - 100.0 / 30.0).abs() < 1e-9);
    }

    #[test]
    fn edge_to_a_heated_neighbour_does_not_count() {
        for gap in [0.0, 0.1, 0.4] {
            let b = rect(10.0 + gap, 0.0, 20.0 + gap, 5.0);
            let o = perimeter(&[("a", "heated", rect(0.0, 0.0, 10.0, 5.0)), ("b", "heated", b)]);
            assert!((o - 50.0).abs() < 1e-9, "wand {gap}: {o}");
        }
    }

    #[test]
    fn unheated_or_distant_room_counts_as_outside() {
        let a = || rect(0.0, 0.0, 10.0, 5.0);
        let garage = [("a", "heated", a()), ("g", "unheated", rect(10.1, 0.0, 20.0, 5.0))];
        assert!((perimeter(&garage) - 30.0).abs() < 1e-9);
        let ver = [("a", "heated", a()), ("b", "heated", rect(12.0, 0.0, 22.0, 5.0))];
        assert!((perimeter(&ver) - 60.0).abs() < 1e-9);
    }

    #[test]
    fn winding_direction_does_not_matter() {
        let clockwise = json!([[0.0, 0.0], [0.0, 5.0], [10.0, 5.0], [10.0, 0.0]]);
        let rooms = [("a", "heated", clockwise), ("b", "heated", rect(10.1, 0.0, 20.1, 5.0))];
        assert!((perimeter(&rooms) - 50.0).abs() < 1e-9);
    }

    #[test]
    fn import_puts_the_b_prime_on_every_ground_floor() {
        let rooms = [
            ("a", "heated", rect(0.0, 0.0, 10.0, 5.0)),
            ("b", "heated", rect(10.1, 0.0, 20.1, 5.0)),
        ];
        let result = super::super::map_thermal_import(import(&rooms));
        for room in &result.project.rooms {
            let ground = room.constructions[0].ground_params.as_ref().unwrap();
            // 2 x 100 m² / 50 m
            assert!((ground.b_prime.unwrap() - 4.0).abs() < 1e-9);
        }
        assert!(result.warnings.iter().any(|w| w.contains("B' = 4.00 m")));
    }

    #[test]
    fn no_result_without_contour_or_ground_floor() {
        assert_eq!(ground_footprint(&import(&[("a", "heated", Value::Null)])), None);
        assert_eq!(ground_footprint(&import(&[("a", "unheated", rect(0.0, 0.0, 1.0, 1.0))])), None);
    }
}
