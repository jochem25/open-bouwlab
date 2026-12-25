//! IFC-analyse handler: pure doorgifte naar de private sidecar-service
//! (`ifc-ruimtebalans`). Geen engine-code in deze crate.
//!
//! De upload wordt als multipart doorgezet naar `{IFC_ANALYSE_URL}/analyse`;
//! het JSON-resultaat gaat terug naar de client, aangevuld met
//! `source_filename`.

use std::time::Duration;

use axum::extract::{Multipart, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::auth::AuthClaims;
use crate::state::AppState;

/// Maximum upload size: 100 MB.
const MAX_FILE_SIZE: usize = 100 * 1024 * 1024;

/// Toegestane upload-extensies voor de analyse (lowercase).
const ALLOWED_ANALYSE_EXTENSIONS: &[&str] = &["ifc", "ifczip"];

/// Pad van het analyse-endpoint op de sidecar.
const SIDECAR_ANALYSE_PATH: &str = "/analyse";

/// Naam van het multipart-veld (zowel inkomend als richting sidecar).
const FILE_FIELD: &str = "file";

/// Veldnaam waarin wij de originele clientbestandsnaam teruggeven.
const SOURCE_FILENAME_FIELD: &str = "source_filename";

/// Maximale lengte (tekens) van `source_filename`.
const MAX_SOURCE_FILENAME_CHARS: usize = 255;

/// Maximale lengte (tekens) van een doorgegeven sidecar-foutmelding.
const MAX_DETAIL_CHARS: usize = 500;

/// Standaard `Retry-After` (seconden) als de sidecar bij BEZET geen header meestuurt.
const DEFAULT_RETRY_AFTER_S: u64 = 30;

/// Sidecar-foutcode bij een lopende analyse (HTTP 503).
const SIDECAR_BUSY_CODE: &str = "BEZET";

/// Multipart-veld met de gevraagde uitvoer (sidecar: `uitvoer`).
const UITVOER_FIELD: &str = "uitvoer";

/// Toegestane niet-default uitvoer. `beng` geeft beng-import v1 en het
/// BENG-schilmodel (`beng`, `beng_ifc`), `ventilatie` geeft ventilatie-import v1.
/// Zonder veld vraagt de sidecar alleen thermal.
const UITVOER_THERMAL_BENG: &str = "thermal,beng";
const UITVOER_THERMAL_VENTILATIE: &str = "thermal,ventilatie";
const UITVOER_ALLES: &str = "thermal,beng,ventilatie";

/// Naam van de ventilatie-uitvoer: in `uitvoer` en als veld in de respons.
const VENTILATIE: &str = "ventilatie";

/// Multipart-veld met de projectwaarden (JSON, zie [`ProjectContext`]).
const PROJECT_FIELD: &str = "project";

/// Maximale omvang van het projectveld (bytes); gelijk aan de sidecar.
const MAX_PROJECT_BYTES: usize = 64 * 1024;

/// Fallback-bestandsnaam als de client er geen meestuurt.
const DEFAULT_CLIENT_FILENAME: &str = "upload.ifc";

#[derive(Serialize)]
struct ErrorBody {
    error: String,
    detail: String,
}

/// Projectwaarden die met de analyse mee mogen: een gesloten lijst. Een
/// onbekend veld is een fout, zodat niemand via deze weg toleranties of paden
/// van de engine verzet. De grenzen van de waarden toetst de sidecar.
#[derive(Debug, Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct ProjectContext {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    maaiveld_m: Option<f64>,
    /// Maaiveld ten opzichte van peil; de engine weigert hem naast `maaiveld_m`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    maaiveld_tov_peil_m: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    vloer_op_maaiveld: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    true_north_deg: Option<f64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    rekenzones: Vec<ProjectZone>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    constructies: Vec<ProjectConstructie>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    kozijnen: Vec<ProjectKozijn>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct ProjectZone {
    id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    naam: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    ruimten: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    rest: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    gebruiksfunctie: Option<String>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct ProjectConstructie {
    patroon: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    kind: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    rc: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    u: Option<f64>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct ProjectKozijn {
    patroon: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    soort: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    u_w: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    ggl: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    frame_fraction: Option<f64>,
}

/// Lees het optionele projectveld: genormaliseerde JSON, of `None` als er geen
/// enkele waarde in staat.
fn parse_project(raw: Option<&str>) -> Result<Option<String>, String> {
    let Some(raw) = raw.map(str::trim).filter(|r| !r.is_empty()) else {
        return Ok(None);
    };
    if raw.len() > MAX_PROJECT_BYTES {
        return Err("projectwaarden zijn te groot".to_string());
    }
    // serde leest een struct ook uit een lijst (velden op volgorde); dat is hier
    // altijd een vergissing.
    if !raw.starts_with('{') {
        return Err("projectwaarden ongeldig: geen object".to_string());
    }
    let context: ProjectContext = serde_json::from_str(raw)
        .map_err(|e| truncate_chars(&format!("projectwaarden ongeldig: {e}"), MAX_DETAIL_CHARS))?;
    let json = serde_json::to_string(&context).map_err(|e| e.to_string())?;
    Ok((json != "{}").then_some(json))
}

/// Heeft de sidecar alle meegestuurde projectwaarden gebruikt?
///
/// Een oudere sidecar kent het veld niet en slaat het stil over; de uitkomst
/// zou dan zonder maaiveld en Rc zijn terwijl de gebruiker die invulde.
fn project_applied(sent: &str, body: &Map<String, Value>) -> bool {
    let Ok(Value::Object(sent)) = serde_json::from_str::<Value>(sent) else {
        return false;
    };
    let Some(applied) = body
        .get("project_context")
        .and_then(|c| c.get("applied"))
        .and_then(Value::as_array)
    else {
        return false;
    };
    sent.keys().all(|k| applied.iter().any(|a| a == k))
}

fn error_response(status: StatusCode, error: &str, detail: impl Into<String>) -> Response {
    let body = ErrorBody {
        error: error.to_string(),
        detail: detail.into(),
    };
    (status, Json(body)).into_response()
}

/// Map de (untrusted) client-bestandsnaam naar een vaste, veilige tempnaam.
///
/// De naamcomponent van de upload wordt volledig genegeerd; alleen de
/// extensie telt en die moet op `allowed` staan (lowercase, zonder punt).
/// Geen extensie (of geen bestandsnaam) -> default `upload.ifc`.
/// Onbekende extensie -> `Err` met een client-veilige melding (geen interne
/// paden).
fn safe_upload_filename_in(
    client_filename: &str,
    allowed: &[&str],
) -> Result<String, String> {
    let extension = std::path::Path::new(client_filename)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase());

    match extension {
        None => Ok("upload.ifc".to_string()),
        Some(ext) if allowed.contains(&ext.as_str()) => Ok(format!("upload.{ext}")),
        Some(ext) => {
            let toegestaan = allowed
                .iter()
                .map(|e| format!(".{e}"))
                .collect::<Vec<_>>()
                .join(", ");
            Err(format!(
                "Bestandstype '.{ext}' niet ondersteund — toegestaan: {toegestaan}"
            ))
        }
    }
}

fn unavailable() -> Response {
    error_response(
        StatusCode::SERVICE_UNAVAILABLE,
        "analyse_unavailable",
        "IFC-analyse niet beschikbaar",
    )
}

/// `POST /ifc/analyse` — Geef een IFC-upload door aan de analyse-sidecar.
///
/// Vereist een geauthenticeerde caller. Statuscodes: 200 (resultaat),
/// 400 (ontbrekend bestand / extensie), 413 (te groot), 422 (sidecar wijst
/// bestand af), 502 (sidecar-fout), 503 (niet beschikbaar), 504 (timeout).
///
/// NB: hier komt later de module-gating (entitlement-middleware); nu alleen
/// authenticatie.
pub async fn analyse_ifc(
    State(state): State<AppState>,
    AuthClaims(_claims): AuthClaims,
    mut multipart: Multipart,
) -> Response {
    // Eerst de configuratie checken, nog vóór de body gelezen wordt.
    let Some(base_url) = state.ifc_analyse_url.as_deref() else {
        return unavailable();
    };

    let mut file_data: Option<(String, bytes::Bytes)> = None;
    let mut uitvoer_raw: Option<String> = None;
    let mut project_raw: Option<String> = None;
    loop {
        let field = match multipart.next_field().await {
            Ok(Some(f)) => f,
            Ok(None) => break,
            Err(e) => return upload_error(&e),
        };
        match field.name() {
            Some(FILE_FIELD) if file_data.is_none() => {
                let filename = field
                    .file_name()
                    .unwrap_or(DEFAULT_CLIENT_FILENAME)
                    .to_string();
                match field.bytes().await {
                    Ok(bytes) => file_data = Some((filename, bytes)),
                    Err(e) => return upload_error(&e),
                }
            }
            Some(UITVOER_FIELD) => match field.text().await {
                Ok(t) => uitvoer_raw = Some(t),
                Err(e) => return upload_error(&e),
            },
            Some(PROJECT_FIELD) => match field.text().await {
                Ok(t) => project_raw = Some(t),
                Err(e) => return upload_error(&e),
            },
            _ => continue,
        }
    }

    let uitvoer = match parse_uitvoer(uitvoer_raw.as_deref()) {
        Ok(u) => u,
        Err(detail) => {
            return error_response(StatusCode::BAD_REQUEST, "invalid_uitvoer", detail)
        }
    };

    let project = match parse_project(project_raw.as_deref()) {
        Ok(p) => p,
        Err(detail) => {
            return error_response(StatusCode::BAD_REQUEST, "invalid_project", detail)
        }
    };

    let Some((filename, data)) = file_data else {
        return error_response(
            StatusCode::BAD_REQUEST,
            "missing_file",
            "Geen 'file' veld in multipart upload",
        );
    };

    if data.len() > MAX_FILE_SIZE {
        return too_large(data.len());
    }

    let safe_name = match safe_upload_filename_in(&filename, ALLOWED_ANALYSE_EXTENSIONS) {
        Ok(n) => n,
        Err(detail) => return error_response(StatusCode::BAD_REQUEST, "invalid_extension", detail),
    };

    // Richting sidecar gaat de opgeschoonde basename (geen pad, geen
    // stuurtekens; extensie hierboven gecontroleerd): de engine leidt er
    // `thermal.project_name` van af. Wij schrijven niets naar schijf, dus
    // het path-traversal-argument van `/ifc/import` speelt hier niet.
    let source_name = sanitize_source_filename(&filename);
    let upload_name = if source_name.is_empty() { safe_name } else { source_name.clone() };

    forward_to_sidecar(
        &state.http_client,
        base_url,
        state.ifc_analyse_timeout,
        &source_name,
        &upload_name,
        data,
        state.ifc_analyse_token.as_deref(),
        uitvoer,
        project.as_deref(),
    )
    .await
}

/// Lees het optionele `uitvoer`-veld. Leeg of `thermal` = default (niets
/// doorsturen); `beng` en `ventilatie` (komma of spatie, met of zonder
/// `thermal`) geven een van de vaste sets hierboven. Al het andere is een 400: wij sturen alleen
/// bekende waarden door.
fn parse_uitvoer(raw: Option<&str>) -> Result<Option<&'static str>, String> {
    let Some(raw) = raw else { return Ok(None) };
    let (mut beng, mut ventilatie) = (false, false);
    for deel in raw
        .split(|c: char| c == ',' || c.is_whitespace())
        .filter(|d| !d.is_empty())
    {
        match deel.to_ascii_lowercase().as_str() {
            "thermal" => {}
            "beng" => beng = true,
            VENTILATIE => ventilatie = true,
            _ => {
                return Err(format!(
                    "uitvoer kent alleen thermal, beng en ventilatie, kreeg '{}'",
                    truncate_chars(deel, MAX_SOURCE_FILENAME_CHARS)
                ))
            }
        }
    }
    Ok(match (beng, ventilatie) {
        (false, false) => None,
        (true, false) => Some(UITVOER_THERMAL_BENG),
        (false, true) => Some(UITVOER_THERMAL_VENTILATIE),
        (true, true) => Some(UITVOER_ALLES),
    })
}

fn too_large(len: usize) -> Response {
    error_response(
        StatusCode::PAYLOAD_TOO_LARGE,
        "file_too_large",
        format!(
            "Bestand is te groot ({:.1} MB, max {} MB)",
            len as f64 / 1_048_576.0,
            MAX_FILE_SIZE / 1_048_576
        ),
    )
}

fn upload_error(e: &axum::extract::multipart::MultipartError) -> Response {
    if e.status() == StatusCode::PAYLOAD_TOO_LARGE {
        return error_response(
            StatusCode::PAYLOAD_TOO_LARGE,
            "file_too_large",
            format!("Bestand is te groot (max {} MB)", MAX_FILE_SIZE / 1_048_576),
        );
    }
    error_response(
        StatusCode::BAD_REQUEST,
        "upload_error",
        format!("Bestand lezen mislukt: {e}"),
    )
}

/// Reduceer een client-bestandsnaam tot de basename (zonder pad), max
/// [`MAX_SOURCE_FILENAME_CHARS`] tekens.
fn sanitize_source_filename(client_filename: &str) -> String {
    client_filename
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("")
        .chars()
        .filter(|c| !c.is_control())
        .take(MAX_SOURCE_FILENAME_CHARS)
        .collect()
}

fn truncate_chars(s: &str, max: usize) -> String {
    s.chars().take(max).collect()
}

/// Geef de bytes door aan `{base_url}/analyse` en vertaal het antwoord.
///
/// Losgekoppeld van de extractors zodat het zonder auth te testen is.
/// `source_filename` wordt in het resultaat gezet (overschrijft sidecar-veld);
/// `upload_name` is de veilige bestandsnaam richting sidecar. Is `token`
/// gezet, dan gaat het als `Authorization: Bearer` mee (nooit gelogd).
///
/// Er worden bewust GEEN extra multipart-velden meegestuurd (`profile`,
/// `surfaces_ifc`, `exported_at`): de sidecar hanteert dan zijn eigen
/// defaults (profiel `kba`, geen vlakken-IFC). Uitzonderingen: `uitvoer`, alleen
/// als de client BENG of ventilatie vraagt (zie [`parse_uitvoer`]), en `project`, de
/// projectwaarden (zie [`ProjectContext`]). Bevestigt de sidecar die niet, dan is
/// dat een 502 en geen uitkomst zonder die waarden.
///
/// Timeout: de caller geeft de waarde uit `IFC_ANALYSE_TIMEOUT_S` (default
/// 300 s). Ter referentie: een middelgroot utiliteitsmodel duurt ca. 46 s lokaal; de harde grens
/// van de sidecar zelf is 600 s.
///
/// Foutmapping sidecar naar API: 400/422 naar 422 `analyse_failed`; 413 naar
/// 413 `file_too_large`; 503 `BEZET` naar 503 `analyse_busy` (+ `Retry-After`);
/// 504 naar 504 `analyse_timeout`; 401, 500 en overige statussen naar 502
/// `analyse_error`. `stderr` van de sidecar gaat nooit naar de client.
#[allow(clippy::too_many_arguments)]
async fn forward_to_sidecar(
    client: &reqwest::Client,
    base_url: &str,
    timeout: Duration,
    source_filename: &str,
    upload_name: &str,
    data: bytes::Bytes,
    token: Option<&str>,
    uitvoer: Option<&str>,
    project: Option<&str>,
) -> Response {
    let url = format!("{}{SIDECAR_ANALYSE_PATH}", base_url.trim_end_matches('/'));
    let size = data.len();

    let part = reqwest::multipart::Part::stream(data).file_name(upload_name.to_string());
    let mut form = reqwest::multipart::Form::new().part(FILE_FIELD, part);
    if let Some(u) = uitvoer {
        form = form.text(UITVOER_FIELD, u.to_string());
    }
    if let Some(p) = project {
        form = form.text(PROJECT_FIELD, p.to_string());
    }

    tracing::info!(size_bytes = size, "IFC-analyse: doorgifte naar sidecar");

    let mut request = client.post(&url).multipart(form).timeout(timeout);
    if let Some(token) = token {
        request = request.bearer_auth(token);
    }

    let result = async {
        let resp = request.send().await?;
        let status = resp.status();
        let retry_after = resp
            .headers()
            .get(reqwest::header::RETRY_AFTER)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.trim().parse::<u64>().ok());
        let body = resp.bytes().await?;
        Ok::<_, reqwest::Error>((status, retry_after, body))
    }
    .await;

    let (status, retry_after, body) = match result {
        Ok(r) => r,
        Err(e) if e.is_timeout() => {
            tracing::error!("IFC-analyse: sidecar timeout na {timeout:?}");
            return error_response(
                StatusCode::GATEWAY_TIMEOUT,
                "analyse_timeout",
                format!(
                    "IFC-analyse duurde te lang (max {} seconden)",
                    timeout.as_secs()
                ),
            );
        }
        Err(e) => {
            let is_connect = e.is_connect();
            let melding = e.without_url().to_string();
            tracing::error!(
                is_connect,
                "IFC-analyse: sidecar niet bereikbaar: {melding}"
            );
            return unavailable();
        }
    };

    let json: Option<Value> = serde_json::from_slice(&body).ok();

    if status.is_success() {
        return match json {
            Some(Value::Object(map)) if project.is_some_and(|p| !project_applied(p, &map)) => {
                tracing::error!("IFC-analyse: sidecar bevestigt de projectwaarden niet (oudere versie?)");
                bad_gateway("De analyse-service heeft de projectwaarden niet verwerkt")
            }
            Some(Value::Object(mut map)) => {
                if let Err(detail) = check_documents(&map) {
                    tracing::error!("IFC-analyse: sidecar-antwoord afgekeurd: {detail}");
                    return bad_gateway(&truncate_chars(&detail, MAX_DETAIL_CHARS));
                }
                map.insert(
                    SOURCE_FILENAME_FIELD.to_string(),
                    Value::String(source_filename.to_string()),
                );
                Json(Value::Object(map)).into_response()
            }
            _ => {
                tracing::error!(%status, "IFC-analyse: sidecar gaf geen JSON-object");
                bad_gateway("Sidecar gaf geen geldig JSON-resultaat")
            }
        };
    }

    // Detail uit het sidecar-foutobject, anders de body-tekst; altijd ingekort.
    let detail = json
        .as_ref()
        .and_then(extract_detail)
        .unwrap_or_else(|| truncate_chars(String::from_utf8_lossy(&body).trim(), MAX_DETAIL_CHARS));
    let code = json
        .as_ref()
        .and_then(|v| v.get("error"))
        .and_then(Value::as_str)
        .unwrap_or("");

    match status.as_u16() {
        400 | 422 => {
            tracing::warn!(%status, "IFC-analyse: sidecar wijst upload af");
            error_response(StatusCode::UNPROCESSABLE_ENTITY, "analyse_failed", detail)
        }
        413 => {
            tracing::warn!("IFC-analyse: sidecar vindt bestand te groot");
            error_response(StatusCode::PAYLOAD_TOO_LARGE, "file_too_large", detail)
        }
        503 if code == SIDECAR_BUSY_CODE => {
            tracing::warn!("IFC-analyse: sidecar bezet");
            let mut resp = error_response(StatusCode::SERVICE_UNAVAILABLE, "analyse_busy", detail);
            resp.headers_mut().insert(
                axum::http::header::RETRY_AFTER,
                retry_after_value(retry_after),
            );
            resp
        }
        504 => {
            tracing::error!("IFC-analyse: sidecar meldt timeout");
            error_response(StatusCode::GATEWAY_TIMEOUT, "analyse_timeout", detail)
        }
        other => {
            // 500 bevat `exit_code` en `stderr`: alleen ingekort loggen, nooit doorgeven.
            let stderr = json
                .as_ref()
                .and_then(|v| v.get("stderr"))
                .and_then(Value::as_str)
                .map(|s| truncate_chars(s, MAX_DETAIL_CHARS))
                .unwrap_or_default();
            tracing::error!(status = other, stderr = %stderr, "IFC-analyse: sidecar-fout");
            bad_gateway(&detail)
        }
    }
}

/// `Retry-After`-waarde: die van de sidecar, anders [`DEFAULT_RETRY_AFTER_S`].
fn retry_after_value(seconds: Option<u64>) -> axum::http::HeaderValue {
    axum::http::HeaderValue::from(seconds.unwrap_or(DEFAULT_RETRY_AFTER_S))
}

/// Haal `detail` (anders `error`) als tekst uit een sidecar-foutobject.
fn extract_detail(v: &Value) -> Option<String> {
    let map: &Map<String, Value> = v.as_object()?;
    ["detail", "error"].iter().find_map(|k| match map.get(*k)? {
        Value::String(s) => Some(truncate_chars(s, MAX_DETAIL_CHARS)),
        Value::Null => None,
        other => Some(truncate_chars(&other.to_string(), MAX_DETAIL_CHARS)),
    })
}

/// Toets de importdocumenten in het sidecar-antwoord tegen hun contract, zodat
/// een afwijkende engineversie hier stopt en niet half in een project belandt.
fn check_documents(map: &Map<String, Value>) -> Result<(), String> {
    if let Some(thermal) = map.get("thermal").filter(|v| !v.is_null()) {
        crate::schema_check::parse_thermal(thermal)?;
    }
    if let Some(beng) = map.get("beng").filter(|v| !v.is_null()) {
        openaec_project_shared::beng_import::import_beng(beng)
            .map_err(|e| format!("beng-import: {e}"))?;
    }
    if let Some(ventilatie) = map.get(VENTILATIE).filter(|v| !v.is_null()) {
        crate::schema_check::check_ventilation(ventilatie)?;
    }
    Ok(())
}

fn bad_gateway(detail: &str) -> Response {
    error_response(StatusCode::BAD_GATEWAY, "analyse_error", detail)
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::routing::post;
    use axum::Router;
    use serde_json::json;

    const TEST_TIMEOUT: Duration = Duration::from_secs(5);

    /// Start een nep-sidecar op een vrije poort en geef de basis-URL terug.
    async fn spawn_sidecar(router: Router) -> String {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, router).await.unwrap();
        });
        format!("http://{addr}")
    }

    async fn call(base: &str, timeout: Duration) -> (StatusCode, Value) {
        let (status, _, body) = call_full(base, timeout, None).await;
        (status, body)
    }

    async fn call_full(
        base: &str,
        timeout: Duration,
        token: Option<&str>,
    ) -> (StatusCode, axum::http::HeaderMap, Value) {
        call_uitvoer(base, timeout, token, None).await
    }

    async fn call_project(base: &str, project: &str) -> (StatusCode, Value) {
        let project = parse_project(Some(project)).unwrap();
        let resp = forward_to_sidecar(
            &reqwest::Client::new(),
            base,
            TEST_TIMEOUT,
            "model.ifc",
            "upload.ifc",
            bytes::Bytes::from_static(b"ISO-10303-21;"),
            None,
            None,
            project.as_deref(),
        )
        .await;
        let status = resp.status();
        let body = axum::body::to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        (status, serde_json::from_slice(&body).unwrap_or(Value::Null))
    }

    async fn call_uitvoer(
        base: &str,
        timeout: Duration,
        token: Option<&str>,
        uitvoer: Option<&str>,
    ) -> (StatusCode, axum::http::HeaderMap, Value) {
        let resp = forward_to_sidecar(
            &reqwest::Client::new(),
            base,
            timeout,
            "model.ifc",
            "upload.ifc",
            bytes::Bytes::from_static(b"ISO-10303-21;"),
            token,
            uitvoer,
            None,
        )
        .await;
        let status = resp.status();
        let headers = resp.headers().clone();
        let body = axum::body::to_bytes(resp.into_body(), usize::MAX)
            .await
            .unwrap();
        (
            status,
            headers,
            serde_json::from_slice(&body).unwrap_or(Value::Null),
        )
    }

    /// Nep-sidecar die altijd met `status` en JSON-body antwoordt.
    async fn sidecar_with(
        status: StatusCode,
        body: Value,
        retry_after: Option<&'static str>,
    ) -> String {
        let app = Router::new().route(
            "/analyse",
            post(move || {
                let body = body.clone();
                async move {
                    let mut resp = (status, Json(body)).into_response();
                    if let Some(v) = retry_after {
                        resp.headers_mut()
                            .insert("retry-after", axum::http::HeaderValue::from_static(v));
                    }
                    resp
                }
            }),
        );
        spawn_sidecar(app).await
    }

    #[tokio::test]
    async fn bezet_wordt_503_analyse_busy_met_retry_after() {
        let base = sidecar_with(
            StatusCode::SERVICE_UNAVAILABLE,
            json!({"error": "BEZET", "detail": "Er loopt al een analyse"}),
            Some("12"),
        )
        .await;
        let (status, headers, body) = call_full(&base, TEST_TIMEOUT, None).await;
        assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(body["error"], "analyse_busy");
        assert_eq!(body["detail"], "Er loopt al een analyse");
        assert_eq!(headers["retry-after"], "12");
    }

    #[tokio::test]
    async fn bezet_zonder_retry_after_krijgt_default_30() {
        let base = sidecar_with(
            StatusCode::SERVICE_UNAVAILABLE,
            json!({"error": "BEZET", "detail": "bezet"}),
            None,
        )
        .await;
        let (_, headers, _) = call_full(&base, TEST_TIMEOUT, None).await;
        assert_eq!(headers["retry-after"], "30");
    }

    #[tokio::test]
    async fn sidecar_413_wordt_413_file_too_large() {
        let base = sidecar_with(
            StatusCode::PAYLOAD_TOO_LARGE,
            json!({"error": "TE_GROOT", "detail": "Boven 200 MB"}),
            None,
        )
        .await;
        let (status, body) = call(&base, TEST_TIMEOUT).await;
        assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
        assert_eq!(body["error"], "file_too_large");
        assert_eq!(body["detail"], "Boven 200 MB");
    }

    #[tokio::test]
    async fn sidecar_504_wordt_504_analyse_timeout() {
        let base = sidecar_with(
            StatusCode::GATEWAY_TIMEOUT,
            json!({"error": "TIME_OUT", "detail": "Boven 600 s"}),
            None,
        )
        .await;
        let (status, body) = call(&base, TEST_TIMEOUT).await;
        assert_eq!(status, StatusCode::GATEWAY_TIMEOUT);
        assert_eq!(body["error"], "analyse_timeout");
    }

    #[tokio::test]
    async fn sidecar_422_ifc_onleesbaar_wordt_422() {
        let base = sidecar_with(
            StatusCode::UNPROCESSABLE_ENTITY,
            json!({"error": "IFC_ONLEESBAAR", "detail": "Kan IFC niet lezen"}),
            None,
        )
        .await;
        let (status, body) = call(&base, TEST_TIMEOUT).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(body["error"], "analyse_failed");
        assert_eq!(body["detail"], "Kan IFC niet lezen");
    }

    #[tokio::test]
    async fn sidecar_401_wordt_502() {
        let base = sidecar_with(
            StatusCode::UNAUTHORIZED,
            json!({"error": "GEEN_TOEGANG", "detail": "Token ontbreekt"}),
            None,
        )
        .await;
        let (status, body) = call(&base, TEST_TIMEOUT).await;
        assert_eq!(status, StatusCode::BAD_GATEWAY);
        assert_eq!(body["error"], "analyse_error");
    }

    #[tokio::test]
    async fn sidecar_500_lekt_geen_stderr_of_exit_code() {
        let base = sidecar_with(
            StatusCode::INTERNAL_SERVER_ERROR,
            json!({
                "error": "ENGINE_FOUT",
                "detail": "Engine stopte",
                "exit_code": 3,
                "stderr": "Traceback GEHEIM-PAD C:\\intern"
            }),
            None,
        )
        .await;
        let resp = forward_to_sidecar(
            &reqwest::Client::new(),
            &base,
            TEST_TIMEOUT,
            "m.ifc",
            "upload.ifc",
            bytes::Bytes::from_static(b"x"),
            None,
            None,
            None,
        )
        .await;
        assert_eq!(resp.status(), StatusCode::BAD_GATEWAY);
        let raw = axum::body::to_bytes(resp.into_body(), usize::MAX)
            .await
            .unwrap();
        let tekst = String::from_utf8_lossy(&raw);
        assert!(tekst.contains("analyse_error"));
        assert!(tekst.contains("Engine stopte"));
        assert!(!tekst.contains("GEHEIM"));
        assert!(!tekst.contains("stderr"));
        assert!(!tekst.contains("exit_code"));
    }

    #[tokio::test]
    async fn token_wordt_als_bearer_meegestuurd() {
        let app = Router::new().route(
            "/analyse",
            post(|headers: axum::http::HeaderMap| async move {
                let auth = headers
                    .get("authorization")
                    .and_then(|v| v.to_str().ok())
                    .unwrap_or("")
                    .to_string();
                Json(json!({"auth": auth}))
            }),
        );
        let base = spawn_sidecar(app).await;
        let (_, _, met) = call_full(&base, TEST_TIMEOUT, Some("geheim123")).await;
        assert_eq!(met["auth"], "Bearer geheim123");
        let (_, _, zonder) = call_full(&base, TEST_TIMEOUT, None).await;
        assert_eq!(zonder["auth"], "");
    }

    /// Nep-sidecar die de ontvangen multipart-veldnamen en `uitvoer` teruggeeft.
    async fn sidecar_echo_velden() -> String {
        let app = Router::new().route(
            "/analyse",
            post(|mut mp: Multipart| async move {
                let mut velden = Vec::new();
                let mut uitvoer = Value::Null;
                while let Ok(Some(f)) = mp.next_field().await {
                    let naam = f.name().unwrap_or("").to_string();
                    if naam == UITVOER_FIELD {
                        uitvoer = Value::String(f.text().await.unwrap());
                    } else {
                        let _ = f.bytes().await;
                    }
                    velden.push(naam);
                }
                Json(json!({"velden": velden, "uitvoer": uitvoer}))
            }),
        );
        spawn_sidecar(app).await
    }

    #[tokio::test]
    async fn uitvoer_beng_gaat_mee_naar_sidecar() {
        let base = sidecar_echo_velden().await;
        let (status, _, v) =
            call_uitvoer(&base, TEST_TIMEOUT, None, Some(UITVOER_THERMAL_BENG)).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(v["uitvoer"], "thermal,beng");
        assert_eq!(v["velden"], json!(["file", "uitvoer"]));
    }

    #[tokio::test]
    async fn zonder_uitvoer_alleen_het_bestand() {
        let base = sidecar_echo_velden().await;
        let (_, _, v) = call_uitvoer(&base, TEST_TIMEOUT, None, None).await;
        assert_eq!(v["velden"], json!(["file"]));
        assert_eq!(v["uitvoer"], Value::Null);
    }

    #[tokio::test]
    async fn projectwaarden_gaan_mee_en_moeten_bevestigd_worden() {
        let app = Router::new().route(
            "/analyse",
            post(|mut mp: Multipart| async move {
                let mut project = Value::Null;
                while let Ok(Some(f)) = mp.next_field().await {
                    if f.name() == Some(PROJECT_FIELD) {
                        project = serde_json::from_str(&f.text().await.unwrap()).unwrap();
                    } else {
                        let _ = f.bytes().await;
                    }
                }
                let applied: Vec<String> = project
                    .as_object()
                    .map(|o| o.keys().cloned().collect())
                    .unwrap_or_default();
                Json(json!({"project": project, "project_context": {"applied": applied}}))
            }),
        );
        let base = spawn_sidecar(app).await;
        let (status, v) = call_project(
            &base,
            r#"{"maaiveld_tov_peil_m": -0.5, "kozijnen": [{"patroon": ".", "u_w": 1.2}], "rekenzones": []}"#,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(
            v["project"],
            json!({"maaiveld_tov_peil_m": -0.5, "kozijnen": [{"patroon": ".", "u_w": 1.2}]})
        );

        // Een oudere sidecar zwijgt over de projectwaarden: geen stille uitkomst.
        let oud = sidecar_with(StatusCode::OK, json!({"rooms_extra": {}}), None).await;
        let (status, v) = call_project(&oud, r#"{"maaiveld_m": 1.0}"#).await;
        assert_eq!(status, StatusCode::BAD_GATEWAY);
        assert_eq!(v["error"], "analyse_error");
        // Zonder waarden is er niets te bevestigen.
        let (status, _) = call_project(&oud, "{}").await;
        assert_eq!(status, StatusCode::OK);
    }

    #[tokio::test]
    async fn sidecar_antwoord_wordt_tegen_het_schema_getoetst() {
        let goed: Value = serde_json::from_str(include_str!(
            "../../../../tests/fixtures/thermal-import-v12-ongelijke-hoogte.json"
        ))
        .unwrap();
        let base = sidecar_with(StatusCode::OK, json!({"thermal": goed}), None).await;
        assert_eq!(call(&base, TEST_TIMEOUT).await.0, StatusCode::OK);

        let mut fout = goed.clone();
        fout["rooms"][0]["type"] = json!("lauw");
        let base = sidecar_with(StatusCode::OK, json!({"thermal": fout}), None).await;
        let (status, v) = call(&base, TEST_TIMEOUT).await;
        assert_eq!(status, StatusCode::BAD_GATEWAY);
        assert!(v["detail"].as_str().unwrap().contains("rooms[0].type"), "{v}");

        let base =
            sidecar_with(StatusCode::OK, json!({"thermal": goed, "beng": {"format": "x"}}), None)
                .await;
        let (status, v) = call(&base, TEST_TIMEOUT).await;
        assert_eq!(status, StatusCode::BAD_GATEWAY);
        assert!(v["detail"].as_str().unwrap().contains("beng-import"), "{v}");
    }

    #[tokio::test]
    async fn ventilatie_wordt_tegen_het_schema_getoetst() {
        let mut doc: Value = serde_json::from_str(include_str!(
            "../../../../tests/fixtures/ventilatie-import-v1.json"
        ))
        .unwrap();
        let base = sidecar_with(StatusCode::OK, json!({"ventilatie": doc}), None).await;
        let (status, v) = call(&base, TEST_TIMEOUT).await;
        assert_eq!(status, StatusCode::OK, "{v}");
        assert_eq!(v["ventilatie"], doc);

        doc["ruimten"][0]["qv_toevoer_dm3s"] = json!("21");
        let base = sidecar_with(StatusCode::OK, json!({"ventilatie": doc}), None).await;
        let (status, v) = call(&base, TEST_TIMEOUT).await;
        assert_eq!(status, StatusCode::BAD_GATEWAY);
        let detail = v["detail"].as_str().unwrap();
        assert!(detail.contains("ventilatie-import"), "{detail}");
        assert!(detail.contains("ruimten[0].qv_toevoer_dm3s"), "{detail}");
    }

    #[test]
    fn parse_project_is_een_gesloten_lijst() {
        assert_eq!(parse_project(None), Ok(None));
        assert_eq!(parse_project(Some(" ")), Ok(None));
        assert_eq!(parse_project(Some(r#"{"kozijnen": []}"#)), Ok(None));
        for fout in [
            "{",
            "[1]",
            r#"{"toleranties": {}}"#,
            r#"{"maaiveld_m": "4,56"}"#,
            r#"{"kozijnen": [{"patroon": ".", "uw": 1}]}"#,
        ] {
            assert!(parse_project(Some(fout)).is_err(), "{fout}");
        }
        assert!(parse_project(Some(&"x".repeat(MAX_PROJECT_BYTES + 1))).is_err());
    }

    #[test]
    fn parse_uitvoer_is_een_gesloten_lijst() {
        assert_eq!(parse_uitvoer(Some("ventilatie")), Ok(Some(UITVOER_THERMAL_VENTILATIE)));
        assert_eq!(parse_uitvoer(Some("ventilatie,beng,thermal")), Ok(Some(UITVOER_ALLES)));
        assert_eq!(parse_uitvoer(None), Ok(None));
        assert_eq!(parse_uitvoer(Some("")), Ok(None));
        assert_eq!(parse_uitvoer(Some("thermal")), Ok(None));
        assert_eq!(parse_uitvoer(Some("beng")), Ok(Some(UITVOER_THERMAL_BENG)));
        assert_eq!(parse_uitvoer(Some("thermal, BENG")), Ok(Some(UITVOER_THERMAL_BENG)));
        assert_eq!(parse_uitvoer(Some("thermal beng")), Ok(Some(UITVOER_THERMAL_BENG)));
        let fout = parse_uitvoer(Some("beng,rapport")).unwrap_err();
        assert!(fout.contains("rapport"), "{fout}");
    }

    #[tokio::test]
    async fn doorgifte_200_injecteert_source_filename() {
        let app = Router::new().route(
            "/analyse",
            post(|mut mp: Multipart| async move {
                let f = mp.next_field().await.unwrap().unwrap();
                assert_eq!(f.name(), Some("file"));
                assert_eq!(f.file_name(), Some("upload.ifc"));
                let n = f.bytes().await.unwrap().len();
                Json(json!({"rooms": 3, "bytes": n, "source_filename": "sidecar.ifc"}))
            }),
        );
        let base = spawn_sidecar(app).await;
        // Trailing slash moet getrimd worden.
        let (status, body) = call(&format!("{base}/"), TEST_TIMEOUT).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["rooms"], 3);
        assert_eq!(body["bytes"], 13);
        assert_eq!(body["source_filename"], "model.ifc");
    }

    #[tokio::test]
    async fn sidecar_4xx_wordt_422_met_detail() {
        let app = Router::new().route(
            "/analyse",
            post(|| async {
                (
                    StatusCode::BAD_REQUEST,
                    Json(json!({"detail": "geen IfcSpace"})),
                )
            }),
        );
        let (status, body) = call(&spawn_sidecar(app).await, TEST_TIMEOUT).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(body["error"], "analyse_failed");
        assert_eq!(body["detail"], "geen IfcSpace");
    }

    #[tokio::test]
    async fn sidecar_4xx_platte_tekst_wordt_ingekort() {
        let app = Router::new().route(
            "/analyse",
            post(|| async { (StatusCode::UNPROCESSABLE_ENTITY, "x".repeat(900)) }),
        );
        let (status, body) = call(&spawn_sidecar(app).await, TEST_TIMEOUT).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(body["detail"].as_str().unwrap().len(), MAX_DETAIL_CHARS);
    }

    #[tokio::test]
    async fn sidecar_5xx_wordt_502() {
        let app = Router::new().route(
            "/analyse",
            post(|| async { (StatusCode::INTERNAL_SERVER_ERROR, "boem") }),
        );
        let (status, body) = call(&spawn_sidecar(app).await, TEST_TIMEOUT).await;
        assert_eq!(status, StatusCode::BAD_GATEWAY);
        assert_eq!(body["error"], "analyse_error");
    }

    #[tokio::test]
    async fn sidecar_2xx_zonder_json_object_wordt_502() {
        let app = Router::new().route("/analyse", post(|| async { Json(json!([1, 2])) }));
        let (status, body) = call(&spawn_sidecar(app).await, TEST_TIMEOUT).await;
        assert_eq!(status, StatusCode::BAD_GATEWAY);
        assert_eq!(body["error"], "analyse_error");
    }

    #[tokio::test]
    async fn timeout_wordt_504() {
        let app = Router::new().route(
            "/analyse",
            post(|| async {
                tokio::time::sleep(Duration::from_secs(3)).await;
                Json(json!({}))
            }),
        );
        let (status, body) = call(&spawn_sidecar(app).await, Duration::from_millis(200)).await;
        assert_eq!(status, StatusCode::GATEWAY_TIMEOUT);
        assert_eq!(body["error"], "analyse_timeout");
    }

    #[tokio::test]
    async fn verbinding_geweigerd_wordt_503() {
        // Bind, noteer poort, sluit weer: niemand luistert meer.
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        drop(listener);
        let (status, body) = call(&format!("http://{addr}"), TEST_TIMEOUT).await;
        assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(body["error"], "analyse_unavailable");
    }

    #[test]
    fn unavailable_heeft_vaste_melding() {
        let resp = unavailable();
        assert_eq!(resp.status(), StatusCode::SERVICE_UNAVAILABLE);
    }

    #[test]
    fn source_filename_wordt_basename_en_afgekapt() {
        assert_eq!(sanitize_source_filename("../../etc/model.ifc"), "model.ifc");
        assert_eq!(sanitize_source_filename("C:\\tmp\\a b.ifc"), "a b.ifc");
        let lang = format!("{}.ifc", "a".repeat(400));
        assert_eq!(
            sanitize_source_filename(&lang).chars().count(),
            MAX_SOURCE_FILENAME_CHARS
        );
    }

    fn safe_upload_filename(name: &str) -> Result<String, String> {
        safe_upload_filename_in(name, ALLOWED_ANALYSE_EXTENSIONS)
    }

    #[test]
    fn normal_ifc_filename_maps_to_fixed_temp_name() {
        assert_eq!(safe_upload_filename("model.ifc").unwrap(), "upload.ifc");
        assert_eq!(safe_upload_filename("Model V2.IFC").unwrap(), "upload.ifc");
        assert_eq!(safe_upload_filename("a.ifczip").unwrap(), "upload.ifczip");
    }

    #[test]
    fn traversal_filenames_never_escape_the_temp_name() {
        // Relatieve traversal — naamcomponent wordt genegeerd.
        assert_eq!(
            safe_upload_filename("../../../etc/evil.ifc").unwrap(),
            "upload.ifc"
        );
        // Absolute paden (POSIX en Windows).
        assert_eq!(safe_upload_filename("/etc/passwd.ifc").unwrap(), "upload.ifc");
        assert_eq!(
            safe_upload_filename("C:\\Windows\\evil.ifc").unwrap(),
            "upload.ifc"
        );
        // Backslash-traversal.
        assert_eq!(
            safe_upload_filename("..\\..\\evil.ifc").unwrap(),
            "upload.ifc"
        );
    }

    #[test]
    fn non_whitelisted_extensions_are_rejected() {
        assert!(safe_upload_filename("script.sh").is_err());
        assert!(safe_upload_filename("../../cron.d/job.txt").is_err());
        assert!(safe_upload_filename("authorized_keys.pub").is_err());
        // ifcxml hoort niet bij de analyse-whitelist.
        assert!(safe_upload_filename("a.ifcxml").is_err());
        // Foutmelding lekt geen interne paden.
        let err = safe_upload_filename("evil.exe").unwrap_err();
        assert!(err.contains(".exe"));
        assert!(!err.contains('/') && !err.contains('\\'));
    }

    #[test]
    fn missing_extension_defaults_to_upload_ifc() {
        assert_eq!(safe_upload_filename("upload").unwrap(), "upload.ifc");
        assert_eq!(safe_upload_filename("").unwrap(), "upload.ifc");
        // Traversal zonder extensie valt ook terug op de vaste naam.
        assert_eq!(safe_upload_filename("../../evil").unwrap(), "upload.ifc");
    }
}
