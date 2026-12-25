//! Strenge schemacontrole van de importdocumenten (besluit 24-12-2026).
//!
//! Een ontbrekend verplicht veld, een onbekende keuzewaarde of een verkeerd
//! type is een fout met het JSON-pad erbij, geen stille standaardwaarde.

use std::sync::LazyLock;

use isso51_core::import::{check_references, ThermalImport};
use jsonschema::Validator;
use serde_json::Value;

/// Zoveel fouten gaan er in de melding; de rest wordt geteld.
const MAX_ERRORS: usize = 5;

static THERMAL_SCHEMA: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../../schemas/v1/thermal-import.schema.json"))
        .expect("thermal-import.schema.json is JSON")
});

static THERMAL: LazyLock<Validator> = LazyLock::new(|| {
    // `format` niet toetsen: de Revit-export schrijft `exported_at` zonder
    // tijdzone, en het veld is alleen informatie.
    jsonschema::options()
        .should_validate_formats(false)
        .build(&THERMAL_SCHEMA)
        .expect("thermal-import.schema.json compileert")
});

static VENTILATION: LazyLock<Validator> = LazyLock::new(|| {
    let schema: Value =
        serde_json::from_str(include_str!("../../../schemas/v1/ventilatie-import.schema.json"))
            .expect("ventilatie-import.schema.json is JSON");
    jsonschema::options()
        .should_validate_formats(false)
        .build(&schema)
        .expect("ventilatie-import.schema.json compileert")
});

/// `/rooms/3/type` wordt `rooms[3].type`, zoals de beng-import het schrijft.
fn dotted(pointer: &str) -> String {
    let mut out = String::new();
    for part in pointer.split('/').skip(1) {
        if part.parse::<usize>().is_ok() {
            out.push_str(&format!("[{part}]"));
        } else {
            if !out.is_empty() {
                out.push('.');
            }
            out.push_str(&part.replace("~1", "/").replace("~0", "~"));
        }
    }
    if out.is_empty() {
        out.push_str("document");
    }
    out
}

fn summarize(name: &str, errors: Vec<String>) -> Result<(), String> {
    if errors.is_empty() {
        return Ok(());
    }
    let rest = errors.len().saturating_sub(MAX_ERRORS);
    let mut text = errors.into_iter().take(MAX_ERRORS).collect::<Vec<_>>().join("; ");
    if rest > 0 {
        text.push_str(&format!("; en nog {rest}"));
    }
    Err(format!("{name} klopt niet met het schema: {text}"))
}

fn schema_errors(schema: &Validator, doc: &Value) -> Vec<String> {
    schema
        .iter_errors(doc)
        .map(|e| format!("{}: {e}", dotted(&e.instance_path.to_string())))
        .collect()
}

/// Toets een ventilatie-import-document (ifc-ruimtebalans is de bron van het schema).
pub fn check_ventilation(doc: &Value) -> Result<(), String> {
    summarize("ventilatie-import", schema_errors(&VENTILATION, doc))
}

/// De lijsten in het document en hun definitie in het schema.
const LISTS: [(&str, &str); 4] = [
    ("rooms", "Room"),
    ("constructions", "Construction"),
    ("openings", "Opening"),
    ("open_connections", "OpenConnection"),
];

/// De Revit-export schrijft een leeg optioneel veld als `null`. Dat is
/// hetzelfde als weglaten; `null` in een verplicht veld blijft staan en faalt.
fn without_optional_nulls(doc: &Value) -> Value {
    fn clean(item: &mut Value, schema: &Value) {
        let required = |key: &str| {
            schema["required"]
                .as_array()
                .is_some_and(|r| r.iter().any(|k| k == key))
        };
        if let Some(fields) = item.as_object_mut() {
            fields.retain(|key, value| !value.is_null() || required(key));
        }
    }
    let definitions = &THERMAL_SCHEMA["definitions"];
    let mut doc = doc.clone();
    clean(&mut doc, &THERMAL_SCHEMA);
    for (list, definition) in LISTS {
        for item in doc.get_mut(list).and_then(Value::as_array_mut).into_iter().flatten() {
            clean(item, &definitions[definition]);
        }
    }
    doc
}

/// Toets een thermal-import-document en lees het in.
pub fn parse_thermal(doc: &Value) -> Result<ThermalImport, String> {
    let doc = without_optional_nulls(doc);
    summarize("thermal-import", schema_errors(&THERMAL, &doc))?;
    let import: ThermalImport = serde_json::from_value(doc)
        .map_err(|e| format!("thermal-import niet te lezen: {e}"))?;
    summarize("thermal-import", check_references(&import))?;
    Ok(import)
}

/// Velden die het schema niet kent. Geen fout (het contract staat ze toe),
/// maar wel een melding: een tikfout in een optioneel veld verdwijnt anders.
pub fn unknown_thermal_fields(doc: &Value) -> Vec<String> {
    let mut found: Vec<String> = Vec::new();
    let mut check = |name: &str, known: &Value, items: &[Value]| {
        for key in items.iter().filter_map(Value::as_object).flat_map(|o| o.keys()) {
            let path = format!("{name}{key}");
            if known.get(key).is_none() && !found.contains(&path) {
                found.push(path);
            }
        }
    };
    check("", &THERMAL_SCHEMA["properties"], std::slice::from_ref(doc));
    for (list, definition) in LISTS {
        let items = doc[list].as_array().map(Vec::as_slice).unwrap_or_default();
        let known = &THERMAL_SCHEMA["definitions"][definition]["properties"];
        check(&format!("{list}[]."), known, items);
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn fixture() -> Value {
        serde_json::from_str(include_str!(
            "../../../tests/fixtures/thermal-import-v12-ongelijke-hoogte.json"
        ))
        .unwrap()
    }

    fn fout(change: impl FnOnce(&mut Value)) -> String {
        let mut doc = fixture();
        change(&mut doc);
        parse_thermal(&doc).expect_err("moet geweigerd worden")
    }

    #[test]
    fn bestaande_exports_blijven_geldig() {
        for text in [
            include_str!("../../../tests/fixtures/thermal-import-sample.json"),
            include_str!("../../../tests/fixtures/thermal-import-v11-geometry.json"),
            include_str!("../../../tests/fixtures/thermal-import-v12-ongelijke-hoogte.json"),
            include_str!("../../../tests/fixtures/thermal_import_woonboot.json"),
        ] {
            let doc: Value = serde_json::from_str(text).unwrap();
            parse_thermal(&doc).unwrap();
            assert_eq!(unknown_thermal_fields(&doc), Vec::<String>::new());
        }
    }

    #[test]
    fn ontbrekend_verplicht_veld_noemt_het_pad() {
        let e = fout(|d| {
            d["constructions"][0].as_object_mut().unwrap().remove("gross_area_m2");
        });
        assert!(e.contains("constructions[0]:") && e.contains("gross_area_m2"), "{e}");
    }

    #[test]
    fn onbekende_keuzewaarde_en_verkeerd_type() {
        let e = fout(|d| d["rooms"][0]["type"] = json!("lauw"));
        assert!(e.contains("rooms[0].type") && e.contains("lauw"), "{e}");
        let e = fout(|d| d["version"] = json!("1.3"));
        assert!(e.contains("version: "), "{e}");
        let e = fout(|d| d["constructions"][0]["gross_area_m2"] = json!("12"));
        assert!(e.contains("constructions[0].gross_area_m2"), "{e}");
    }

    #[test]
    fn verwijzing_naar_iets_dat_niet_bestaat() {
        let e = fout(|d| d["constructions"][0]["room_b"] = json!("room-weg"));
        assert!(e.contains("constructions[0].room_b: ruimte 'room-weg'"), "{e}");
        let e = fout(|d| {
            d["openings"] = json!([{"id": "o", "construction_id": "weg", "type": "window",
                                    "width_mm": 1000, "height_mm": 1000}]);
        });
        assert!(e.contains("openings[0].construction_id: vlak 'weg'"), "{e}");
        let e = fout(|d| {
            let eerste = d["rooms"][0].clone();
            d["rooms"].as_array_mut().unwrap().push(eerste);
        });
        assert!(e.contains("komt meer dan een keer voor"), "{e}");
    }

    #[test]
    fn null_mag_alleen_in_een_optioneel_veld() {
        let mut doc = fixture();
        doc["constructions"][0]["compass"] = Value::Null;
        assert!(parse_thermal(&doc).is_ok());
        let e = fout(|d| d["constructions"][0]["room_b"] = Value::Null);
        assert!(e.contains("constructions[0].room_b"), "{e}");
    }

    #[test]
    fn velden_uit_het_model_zijn_bekend_en_begrensd() {
        let mut doc = fixture();
        doc["rooms"][0]["design_temperature_c"] = json!(20.0);
        doc["rooms"][0]["design_temperature_source"] = json!("KBA_Ruimte.x");
        doc["constructions"][0]["design_u_value"] = json!(0.2);
        doc["constructions"][0]["design_u_source"] = json!("KBA_Bouwfysica.u_w_m2k");
        doc["constructions"][0]["ifc_global_id"] = json!("0000000000000000000001");
        parse_thermal(&doc).unwrap();
        assert_eq!(unknown_thermal_fields(&doc), Vec::<String>::new());
        // 293 is kelvin; nul en negatief zijn geen waarde.
        let e = fout(|d| d["rooms"][0]["design_temperature_c"] = json!(293.15));
        assert!(e.contains("rooms[0].design_temperature_c"), "{e}");
        let e = fout(|d| d["constructions"][0]["design_u_value"] = json!(-0.2));
        assert!(e.contains("constructions[0].design_u_value"), "{e}");
        let e = fout(|d| d["constructions"][0]["design_u_value"] = json!("0,2"));
        assert!(e.contains("constructions[0].design_u_value"), "{e}");
        let e = fout(|d| d["constructions"][0]["ifc_global_id"] = json!(12));
        assert!(e.contains("constructions[0].ifc_global_id"), "{e}");
    }

    #[test]
    fn lange_lijst_wordt_geteld() {
        let e = fout(|d| {
            d["open_connections"] = json!(vec![Value::Null; 8]);
        });
        assert!(e.contains("en nog 3"), "{e}");
    }

    #[test]
    fn onbekend_veld_wordt_gemeld() {
        let mut doc = fixture();
        doc["constructions"][0]["desing_u_value"] = json!(0.2);
        doc["constructions"][1]["desing_u_value"] = json!(0.2);
        assert!(parse_thermal(&doc).is_ok());
        assert_eq!(unknown_thermal_fields(&doc), ["constructions[].desing_u_value"]);
    }
}
