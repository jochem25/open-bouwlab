//! Thermal import handler.
//!
//! Accepts a Revit thermal export JSON, maps it to an ISSO 51 Project,
//! and returns the result with warnings and construction layer info.

use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::Json;

use isso51_core::import::map_thermal_import;

use crate::schema_check::{parse_thermal, unknown_thermal_fields};

/// `POST /import/thermal`: thermal-import naar een ISSO 51-project.
///
/// - 200: `ThermalImportResult` (project, waarschuwingen, catalogus, geometrie,
///   herkomst per element);
/// - 400: geen geldige JSON;
/// - 422: het document klopt niet met `schemas/v1/thermal-import.schema.json`
///   of verwijst naar iets dat er niet in staat, met het JSON-pad.
pub async fn thermal_import_handler(body: String) -> impl IntoResponse {
    // Parse on a blocking thread (may be CPU-bound for large models).
    let result = tokio::task::spawn_blocking(move || {
        let doc: serde_json::Value = serde_json::from_str(&body)
            .map_err(|e| (StatusCode::BAD_REQUEST, "json_parse_error", e.to_string()))?;
        let import = parse_thermal(&doc)
            .map_err(|e| (StatusCode::UNPROCESSABLE_ENTITY, "import_error", e))?;
        let mut mapped = map_thermal_import(import);
        let unknown = unknown_thermal_fields(&doc);
        if !unknown.is_empty() {
            mapped.warnings.push(format!(
                "Onbekende velden in het importbestand, niet gelezen: {}",
                unknown.join(", ")
            ));
        }
        Ok(mapped)
    })
    .await;

    match result {
        Ok(Ok(mapped)) => (StatusCode::OK, Json(mapped)).into_response(),
        Ok(Err((status, error, detail))) => (
            status,
            Json(serde_json::json!({ "error": error, "detail": detail })),
        )
            .into_response(),
        Err(join_err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({
                "error": "internal_error",
                "detail": join_err.to_string()
            })),
        )
            .into_response(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    async fn call(body: String) -> (StatusCode, Value) {
        let resp = thermal_import_handler(body).await.into_response();
        let status = resp.status();
        let bytes = axum::body::to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        (status, serde_json::from_slice(&bytes).unwrap())
    }

    fn doc() -> Value {
        let layers = json!([{"material": "baksteen", "thickness_mm": 100}]);
        json!({
            "version": "1.2", "source": "ifc", "exported_at": "2026-12-24T12:00:00Z",
            "rooms": [
                {"id": "room-a", "name": "a", "type": "heated", "area_m2": 10, "height_m": 2.6},
                {"id": "room-outside", "name": "buiten", "type": "outside"}
            ],
            "constructions": [
                {"id": "c1", "room_a": "room-a", "room_b": "room-outside", "orientation": "wall",
                 "gross_area_m2": 8, "layers": layers, "ifc_global_id": "0000000000000000000001",
                 "design_u_value": 0.2, "design_u_source": "KBA_Bouwfysica.u_w_m2k"},
                {"id": "c2", "room_a": "room-a", "room_b": "room-outside", "orientation": "wall",
                 "gross_area_m2": 5, "layers": layers, "ifc_global_id": "0000000000000000000002",
                 "design_u_value": 0.2, "design_u_source": "KBA_Bouwfysica.u_w_m2k"}
            ],
            "openings": [{"id": "o1", "construction_id": "c1", "type": "window",
                          "width_mm": 1000, "height_mm": 1000,
                          "ifc_global_id": "0000000000000000000003"}]
        })
    }

    #[tokio::test]
    async fn elk_element_wijst_naar_zijn_ifc_elementen() {
        let (status, r) = call(doc().to_string()).await;
        assert_eq!(status, StatusCode::OK, "{r}");
        let sources = r["element_sources"].as_array().unwrap();
        let elements = r["project"]["rooms"][0]["constructions"].as_array().unwrap();
        assert_eq!(sources.len(), elements.len());
        for e in elements {
            assert!(sources.iter().any(|s| s["element_id"] == e["id"]), "{e}");
        }
        // Twee gelijke wanden worden een element, met beide GlobalIds.
        let wand = sources.iter().find(|s| s["source_ids"] == json!(["c1", "c2"])).unwrap();
        assert_eq!(
            wand["ifc_global_ids"],
            json!(["0000000000000000000001", "0000000000000000000002"])
        );
        let raam = sources.iter().find(|s| s["source_ids"] == json!(["o1"])).unwrap();
        assert_eq!(raam["ifc_global_ids"], json!(["0000000000000000000003"]));
        assert_eq!(
            r["construction_catalog"][0]["design_u_values"],
            json!([{"u_value": 0.2, "source": "KBA_Bouwfysica.u_w_m2k", "surface_count": 2}])
        );
    }

    #[tokio::test]
    async fn geen_ontwerp_u_tussen_twee_verwarmde_ruimten() {
        for (kind, verwacht) in [("heated", 0), ("unheated", 1), ("outside", 1)] {
            let mut d = doc();
            d["rooms"][1]["type"] = json!(kind);
            let (status, r) = call(d.to_string()).await;
            assert_eq!(status, StatusCode::OK, "{r}");
            let values = r["construction_catalog"][0]["design_u_values"].as_array();
            assert_eq!(values.map_or(0, Vec::len), verwacht, "{kind}: {r}");
        }
    }

    #[tokio::test]
    async fn schemafout_is_422_met_pad_en_kapotte_json_400() {
        let mut fout = doc();
        fout["constructions"][0]["orientation"] = json!("scheef");
        let (status, r) = call(fout.to_string()).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
        assert!(r["detail"].as_str().unwrap().contains("constructions[0].orientation"), "{r}");
        assert_eq!(call("{".into()).await.0, StatusCode::BAD_REQUEST);
    }

    #[tokio::test]
    async fn onbekend_veld_staat_in_de_waarschuwingen() {
        let mut d = doc();
        d["rooms"][0]["funtion"] = json!("toiletruimte");
        let (status, r) = call(d.to_string()).await;
        assert_eq!(status, StatusCode::OK);
        assert!(r["warnings"].to_string().contains("rooms[].funtion"), "{r}");
    }
}
