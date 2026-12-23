//! Axum HTTP router and REST API handlers for NaTexR.

use std::collections::HashSet;
use std::fs;
use std::net::SocketAddr;
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, OnceLock, RwLock};
use std::time::{Duration, UNIX_EPOCH};

use axum::body::Body;
use axum::extract::{ConnectInfo, DefaultBodyLimit, Extension, Path as AxumPath, Query, Request, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Redirect, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use natex_core::{
    apply_template, create_file_or_folder, create_project, delete_asset, delete_file,
    export_project_zip, get_local_ip, get_snapshot_content, import_project_zip,
    list_gallery_images, list_projects, list_projects_details, list_snapshots, list_templates,
    load_project, move_file, rename_asset, rename_file, resolve_safe_project_path, save_file,
    save_snapshot, save_user_template, upload_base64, CoreError, EngineKind, LatexCompiler,
    ProjectMeta, RuntimeState,
};
use natex_latex::{
    compile_latex_full, detect_available_engines, detect_compile_target, find_tlmgr,
    forward_search, inverse_search, LatexCompileOptions,
};
use natex_typst::{compile_typst, resolve_typst_exe};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::sync::Semaphore;
use walkdir::WalkDir;

use crate::{ai, tunnel, updater};

const NO_CACHE_VALUE: &str = "no-cache, no-store, must-revalidate";
const DEFAULT_CSP: &str = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; object-src 'self' blob:; frame-src 'self' blob:; connect-src 'self'";
const ASSET_SANDBOX_CSP: &str = "default-src 'none'; sandbox";
const MAX_PROJECT_NAME_CHARS: usize = 120;
const MAX_FILE_PATH_CHARS: usize = 220;
const MAX_SNAPSHOT_BYTES: usize = 5 * 1024 * 1024;
const MAX_SEARCH_QUERY_CHARS: usize = 200;
const MAX_VIRTUAL_FOLDER_CHARS: usize = 256;
const MAX_VIRTUAL_FOLDER_DEPTH: usize = 8;
const MAX_COPY_DEPTH: usize = 16;
const MAX_COPY_FILES: usize = 5000;
const MAX_COPY_BYTES: u64 = 500 * 1024 * 1024;
const MAX_CONFIG_MAP_ENTRIES: usize = 64;
const MAX_CONFIG_ENTRY_CHARS: usize = 64;
const INLINE_SAFE_ASSET_EXTS: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "pdf"];
const HOST_COOKIE_NAME: &str = "natex_host";

/// Request extension indicating whether the caller is an untrusted/external guest.
#[derive(Clone, Copy, Debug)]
pub struct IsGuest(pub bool);

/// Request extension holding the TCP peer socket address when supplied by Axum.
#[derive(Clone, Copy, Debug)]
pub struct PeerAddr(pub Option<SocketAddr>);

/// Shared application state passed to all Axum handlers.
#[derive(Clone)]
pub struct AppState {
    pub runtime: RuntimeState,
    pub http_client: reqwest::Client,
    pub update_state: updater::SharedUpdateState,
    pub host_token: String,
    pub compile_semaphore: Arc<Semaphore>,
}

impl AppState {
    pub fn new(runtime: RuntimeState, host_token: String) -> Self {
        Self {
            runtime,
            http_client: reqwest::Client::new(),
            update_state: Arc::new(RwLock::new(updater::UpdateDownloadState::default())),
            host_token,
            compile_semaphore: Arc::new(Semaphore::new(3)),
        }
    }
}

/// Builds the complete Axum router matching NaTex v1.3.1 + Typst/Engine endpoints.
pub fn build_router(state: AppState) -> Router {
    let mw_state = state.clone();
    Router::new()
        .route("/__natex_init", get(get_natex_init))
        .route("/", get(serve_index))
        .route("/index.html", get(serve_index))
        .route("/voice", get(serve_voice))
        .route("/voice.html", get(serve_voice))
        .route("/preview", get(serve_preview))
        .route("/preview.html", get(serve_preview))
        .route("/static/*path", get(serve_static))
        .route("/api/projects", get(get_projects))
        .route("/api/projects/details", get(get_projects_details))
        .route("/api/project/load", get(get_project_load))
        .route("/api/project/check_update", get(get_project_check_update))
        .route("/api/project/save", post(post_project_save))
        .route("/api/project/create", post(post_project_create))
        .route("/api/project/compile", post(post_project_compile))
        .route("/api/typst/live_preview", post(post_typst_live_preview))
        .route("/api/project/engine", get(get_project_engine).post(post_project_engine))
        .route("/api/project/tags", post(post_project_tags))
        .route("/api/project/path", get(get_project_path))
        .route("/api/project/open_folder", post(post_project_open_folder))
        .route("/api/project/rename", post(post_project_rename))
        .route("/api/project/duplicate", post(post_project_duplicate))
        .route("/api/project/delete", post(post_project_delete))
        .route("/api/project/folders/create", post(post_folder_create))
        .route("/api/project/folders/rename", post(post_folder_rename))
        .route("/api/project/folders/delete", post(post_folder_delete))
        .route("/api/project/move_folder", post(post_project_move_folder))
        .route("/api/engines", get(get_engines))
        .route("/api/project/file/create", post(post_file_create))
        .route("/api/project/file/delete", post(post_file_delete))
        .route("/api/project/file/rename", post(post_file_rename))
        .route("/api/project/file/move", post(post_file_move))
        .route("/api/project/search", get(get_project_search))
        .route("/api/project/outline", get(get_project_outline))
        .route("/api/project/snapshot", post(post_project_snapshot))
        .route("/api/project/history", get(get_project_history))
        .route("/api/project/history_content", get(get_project_history_content))
        .route("/api/project/asset", get(get_project_asset))
        .route("/api/project/upload_base64", post(post_upload_base64))
        .route("/api/project/asset/delete", post(post_asset_delete))
        .route("/api/project/asset/rename", post(post_asset_rename))
        .route("/api/project/download_tex", get(get_download_tex))
        .route("/api/project/export_zip", get(get_export_zip))
        .route("/api/project/import_zip", post(post_import_zip))
        .route("/api/pdf", get(get_pdf))
        .route("/api/gallery/all", get(get_gallery_all))
        .route("/api/templates", get(get_templates))
        .route("/api/templates/apply", post(post_templates_apply))
        .route("/api/templates/save", post(post_templates_save))
        .route("/api/synctex/forward", get(get_synctex_forward))
        .route("/api/synctex/inverse", get(get_synctex_inverse))
        .route("/api/config", get(get_config).post(post_config))
        .route("/api/gemini", post(post_ai_chat))
        .route("/api/ai/chat", post(post_ai_chat))
        .route("/api/voice/status", get(get_voice_status))
        .route("/api/voice/process", post(post_voice_process))
        .route("/api/tunnel/start", get(get_tunnel_start))
        .route("/api/tunnel/status", get(get_tunnel_status))
        .route("/api/tunnel/restart", get(get_tunnel_restart))
        .route("/api/system/heartbeat", get(get_system_heartbeat))
        .route("/api/system/goodbye", post(post_system_goodbye))
        .route("/api/system/focus", get(get_system_focus))
        .route("/api/system/popout_preview", post(post_system_popout_preview))
        .route("/api/system/close_preview", post(post_system_close_preview))
        .route("/api/system/open_browser", get(get_system_open_browser))
        .route("/api/system/check_update", get(get_system_check_update))
        .route("/api/system/apply_update", post(post_system_apply_update))
        .route(
            "/api/system/download_and_install_update",
            post(post_system_download_and_install_update),
        )
        .route("/api/system/update_status", get(get_system_update_status))
        .layer(middleware::from_fn_with_state(
            mw_state,
            security_and_guest_middleware,
        ))
        .layer(DefaultBodyLimit::max(64 * 1024 * 1024))
        .with_state(state)
}

async fn security_and_guest_middleware(
    State(state): State<AppState>,
    mut req: Request,
    next: Next,
) -> Response {
    let peer = req.extensions().get::<ConnectInfo<SocketAddr>>().map(|ci| ci.0);
    let guest = is_external_guest(req.headers(), peer, &state.host_token);
    req.extensions_mut().insert(PeerAddr(peer));
    req.extensions_mut().insert(IsGuest(guest));

    let mut resp = next.run(req).await;
    let headers = resp.headers_mut();
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("same-origin"),
    );
    headers.insert(
        header::X_FRAME_OPTIONS,
        HeaderValue::from_static("SAMEORIGIN"),
    );
    if !headers.contains_key(header::CONTENT_SECURITY_POLICY) {
        headers.insert(
            header::CONTENT_SECURITY_POLICY,
            HeaderValue::from_static(DEFAULT_CSP),
        );
    }
    resp
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn has_proxy_headers(headers: &HeaderMap) -> bool {
    for name in ["cf-connecting-ip", "cf-ray", "x-forwarded-for", "forwarded"] {
        if let Some(val) = headers.get(name).and_then(|v| v.to_str().ok()) {
            if !val.trim().is_empty() {
                return true;
            }
        }
    }
    false
}

fn extract_host_name(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Some(after_open) = trimmed.strip_prefix('[') {
        if let Some((ipv6, rest)) = after_open.split_once(']') {
            if rest.is_empty() || rest.starts_with(':') {
                return ipv6.trim().to_ascii_lowercase();
            }
            return String::new();
        }
        return String::new();
    }
    if trimmed.matches(':').count() > 1 {
        return trimmed.to_ascii_lowercase();
    }
    trimmed
        .split(':')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase()
}

fn is_loopback_host(headers: &HeaderMap) -> bool {
    let host = headers
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
        .map(extract_host_name)
        .unwrap_or_default();
    host == "localhost" || host == "127.0.0.1" || host == "::1"
}

fn is_loopback_peer(peer: Option<SocketAddr>) -> bool {
    peer.map(|addr| addr.ip().is_loopback()).unwrap_or(false)
}

fn is_loopback_direct(headers: &HeaderMap, peer: Option<SocketAddr>) -> bool {
    !has_proxy_headers(headers) && is_loopback_peer(peer) && is_loopback_host(headers)
}

fn extract_cookie_token(headers: &HeaderMap) -> Option<&str> {
    for val in headers.get_all(header::COOKIE) {
        if let Ok(raw) = val.to_str() {
            for part in raw.split(';') {
                let kv = part.trim();
                if let Some((k, v)) = kv.split_once('=') {
                    if k.trim() == HOST_COOKIE_NAME {
                        return Some(v.trim());
                    }
                }
            }
        }
    }
    None
}

fn has_valid_host_token(headers: &HeaderMap, host_token: &str) -> bool {
    if host_token.is_empty() {
        return false;
    }
    if let Some(hdr_tok) = headers
        .get("x-natex-token")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
    {
        if constant_time_eq(hdr_tok.as_bytes(), host_token.as_bytes()) {
            return true;
        }
    }
    if let Some(cookie_tok) = extract_cookie_token(headers) {
        if constant_time_eq(cookie_tok.as_bytes(), host_token.as_bytes()) {
            return true;
        }
    }
    false
}

/// Returns `true` when the request should be treated as an untrusted/external guest.
pub fn is_external_guest(headers: &HeaderMap, peer: Option<SocketAddr>, host_token: &str) -> bool {
    has_proxy_headers(headers)
        || !is_loopback_peer(peer)
        || !is_loopback_host(headers)
        || !has_valid_host_token(headers, host_token)
}

fn is_hidden_project_meta_path(raw: &str) -> bool {
    let normalized = raw.replace('\\', "/");
    for seg in normalized.split('/') {
        let s = seg.trim();
        if s.is_empty() || s == "." {
            continue;
        }
        if s == ".." || s.starts_with('.') {
            return true;
        }
    }
    false
}

fn is_windows_reserved_name(name: &str) -> bool {
    let base = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_uppercase();
    matches!(
        base.as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    )
}

fn is_disallowed_metadata_ip(ip: std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(v4) => v4.is_link_local() || v4.is_unspecified(),
        std::net::IpAddr::V6(v6) => {
            v6.is_unspecified()
                || (v6.segments()[0] & 0xffc0) == 0xfe80
                || v6
                    .to_ipv4_mapped()
                    .is_some_and(|v4| v4.is_link_local() || v4.is_unspecified())
        }
    }
}

fn validate_custom_api_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    let parsed = url::Url::parse(trimmed)
        .map_err(|_| "URL de API personalizada inválida.".to_string())?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("La URL de API personalizada debe usar http:// o https://.".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("La URL de API personalizada no debe incluir credenciales.".to_string());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "La URL de API personalizada debe incluir un host válido.".to_string())?;
    let host_lower = host.to_ascii_lowercase();
    if host_lower == "metadata.google.internal" || host_lower == "169.254.169.254" {
        return Err("Host de metadatos no permitido en custom_api_url.".to_string());
    }
    let bare = host_lower.trim_start_matches('[').trim_end_matches(']');
    if let Ok(ip) = bare.parse::<std::net::IpAddr>() {
        if is_disallowed_metadata_ip(ip) {
            return Err("Dirección IP no permitida en custom_api_url.".to_string());
        }
    }
    Ok(parsed.to_string())
}

fn is_allowed_open_browser_url(target: &str, port: u16) -> Option<String> {
    if target.is_empty()
        || target.chars().any(|c| {
            c.is_control() || c.is_whitespace() || c == '"' || c == '\'' || c == '`'
        })
    {
        return None;
    }

    if target.starts_with('/') && !target.starts_with("//") {
        let candidate = format!("http://127.0.0.1:{port}{target}");
        let parsed = url::Url::parse(&candidate).ok()?;
        if !parsed.username().is_empty() || parsed.password().is_some() {
            return None;
        }
        if parsed.host_str() != Some("127.0.0.1") || parsed.port() != Some(port) {
            return None;
        }
        return Some(parsed.to_string());
    }

    let parsed = url::Url::parse(target).ok()?;
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return None;
    }

    let host = parsed.host_str().map(|h| h.to_ascii_lowercase())?;
    if (parsed.scheme() == "http" || parsed.scheme() == "https")
        && (host == "localhost" || host == "127.0.0.1")
    {
        return Some(parsed.to_string());
    }

    if parsed.scheme() == "https" && host == "github.com" {
        let raw_path_lower = parsed.path().to_ascii_lowercase();
        if raw_path_lower.contains("..") || raw_path_lower.contains("%2e") {
            return None;
        }
        let segments: Vec<&str> = parsed.path_segments()?.collect();
        if segments.first().copied() == Some("NachoFari")
            && !segments.iter().any(|s| *s == ".." || *s == ".")
        {
            return Some(parsed.to_string());
        }
    }

    None
}

fn guest_project_forbidden(is_guest: bool, state: &RuntimeState, proj: &str) -> bool {
    is_guest && proj != state.get_shared_project()
}

fn status_for_core_error(err: &CoreError) -> StatusCode {
    match err {
        CoreError::InvalidPath(_) | CoreError::InvalidInput(_) | CoreError::Base64(_) | CoreError::Zip(_) => {
            StatusCode::BAD_REQUEST
        }
        CoreError::NotFound(_) => StatusCode::NOT_FOUND,
        CoreError::AlreadyExists(_) => StatusCode::CONFLICT,
        CoreError::Forbidden(_) => StatusCode::FORBIDDEN,
        CoreError::Io(_) => StatusCode::INTERNAL_SERVER_ERROR,
    }
}

fn json_err(msg: impl Into<String>) -> Json<Value> {
    Json(json!({ "success": false, "error": msg.into() }))
}

fn json_err_status(status: StatusCode, msg: impl Into<String>) -> Response {
    (status, Json(json!({ "success": false, "error": msg.into() }))).into_response()
}

fn serve_bytes_response(
    bytes: Vec<u8>,
    content_type: &str,
    content_disposition: Option<&str>,
) -> Response {
    let mut builder = Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::CACHE_CONTROL, NO_CACHE_VALUE)
        .header(header::CONTENT_LENGTH, bytes.len());

    if let Some(disp) = content_disposition {
        if let Ok(val) = HeaderValue::from_str(disp) {
            builder = builder.header(header::CONTENT_DISPOSITION, val);
        }
    }

    builder
        .body(Body::from(bytes))
        .unwrap_or_else(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Response build error").into_response())
}

fn serve_file_from_disk(path: &Path, content_type: &str, content_disposition: Option<&str>) -> Response {
    match fs::read(path) {
        Ok(bytes) => serve_bytes_response(bytes, content_type, content_disposition),
        Err(_) => (StatusCode::NOT_FOUND, "Archivo no encontrado").into_response(),
    }
}

fn file_mtime_secs(path: &Path) -> f64 {
    fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs_f64())
        .unwrap_or(0.0)
}

fn percent_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char);
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

fn sanitize_rel_static_path(raw: &str) -> Option<PathBuf> {
    let mut out = PathBuf::new();
    for comp in Path::new(raw).components() {
        match comp {
            Component::Normal(seg) => out.push(seg),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    Some(out)
}

// ---------------------------------------------------------------------------
// Static & HTML pages
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
struct InitQuery {
    t: Option<String>,
    p: Option<String>,
}

async fn get_natex_init(
    State(state): State<AppState>,
    Extension(PeerAddr(peer)): Extension<PeerAddr>,
    headers: HeaderMap,
    Query(q): Query<InitQuery>,
) -> Response {
    let token = q.t.as_deref().unwrap_or("").trim();
    if !is_loopback_direct(&headers, peer)
        || state.host_token.is_empty()
        || !constant_time_eq(token.as_bytes(), state.host_token.as_bytes())
    {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }

    let redirect_target = match q.p.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(proj)
            if proj.chars().count() <= MAX_PROJECT_NAME_CHARS
                && !proj.chars().any(|c| c.is_control())
                && !is_hidden_project_meta_path(proj)
                && resolve_safe_project_path(&state.runtime.paths.projects_dir, proj, None)
                    .is_ok() =>
        {
            format!("/?p={}", percent_encode(proj))
        }
        _ => "/".to_string(),
    };

    let cookie = format!(
        "{HOST_COOKIE_NAME}={}; HttpOnly; SameSite=Strict; Path=/",
        state.host_token
    );
    let mut resp = Redirect::to(&redirect_target).into_response();
    if let Ok(cookie_val) = HeaderValue::from_str(&cookie) {
        resp.headers_mut().insert(header::SET_COOKIE, cookie_val);
    }
    resp
}

#[derive(Deserialize)]
struct IndexQuery {
    p: Option<String>,
}

async fn serve_index(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Query(q): Query<IndexQuery>,
) -> Response {
    if is_guest {
        let shared = state.runtime.get_shared_project();
        if q.p.as_deref() != Some(shared.as_str()) {
            let target = format!("/?p={}", percent_encode(&shared));
            return Redirect::to(&target).into_response();
        }
    }

    let path = state.runtime.paths.static_dir.join("index.html");
    serve_file_from_disk(&path, "text/html; charset=utf-8", None)
}

async fn serve_voice(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
) -> Response {
    if is_guest {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }
    let path = state.runtime.paths.static_dir.join("voice.html");
    serve_file_from_disk(&path, "text/html; charset=utf-8", None)
}

async fn serve_static(
    State(state): State<AppState>,
    AxumPath(rel_path): AxumPath<String>,
) -> Response {
    let Some(clean_rel) = sanitize_rel_static_path(&rel_path) else {
        return (StatusCode::FORBIDDEN, "Acceso denegado").into_response();
    };
    let full = state.runtime.paths.static_dir.join(clean_rel);
    let Ok(canon_static) = fs::canonicalize(&state.runtime.paths.static_dir) else {
        return (StatusCode::NOT_FOUND, "Archivo no encontrado").into_response();
    };
    let Ok(canon_full) = fs::canonicalize(&full) else {
        return (StatusCode::NOT_FOUND, "Archivo no encontrado").into_response();
    };
    if !canon_full.starts_with(&canon_static) || !canon_full.is_file() {
        return (StatusCode::FORBIDDEN, "Acceso denegado").into_response();
    }
    let mime = mime_guess::from_path(&canon_full)
        .first_or_octet_stream()
        .essence_str()
        .to_string();
    serve_file_from_disk(&canon_full, &mime, None)
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

async fn get_projects(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
) -> Response {
    if is_guest {
        let shared = state.runtime.get_shared_project();
        return Json(json!({ "projects": [shared], "current": shared })).into_response();
    }

    let projects = list_projects(&state.runtime.paths.projects_dir).unwrap_or_default();
    let current = state
        .runtime
        .config
        .read()
        .map(|c| c.last_project.clone())
        .unwrap_or_else(|_| "Mi_Primer_Documento".to_string());

    Json(json!({ "projects": projects, "current": current })).into_response()
}

async fn get_projects_details(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
) -> Response {
    let mut details = list_projects_details(&state.runtime.paths.projects_dir).unwrap_or_default();
    let current = if is_guest {
        let shared = state.runtime.get_shared_project();
        details.retain(|d| d.name == shared);
        shared
    } else {
        state
            .runtime
            .config
            .read()
            .map(|c| c.last_project.clone())
            .unwrap_or_else(|_| "Mi_Primer_Documento".to_string())
    };

    let folders = if is_guest {
        Vec::new()
    } else {
        collect_all_project_folders(&state, &details)
    };

    Json(json!({ "projects": details, "current": current, "folders": folders })).into_response()
}

#[derive(Deserialize)]
struct LoadProjectQuery {
    name: Option<String>,
    file: Option<String>,
}

async fn get_project_load(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Query(q): Query<LoadProjectQuery>,
) -> Response {
    let proj = q
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado al proyecto").into_response();
    }
    if let Some(ref f) = q.file {
        if is_hidden_project_meta_path(f) {
            return (StatusCode::FORBIDDEN, "Acceso no autorizado al archivo").into_response();
        }
    }

    match load_project(&state.runtime.paths.projects_dir, &proj, q.file.as_deref()) {
        Ok(loaded) => {
            if !is_guest {
                if let Ok(mut cfg) = state.runtime.config.write() {
                    cfg.last_project = proj;
                }
                let _ = state.runtime.persist_config();
            }
            Json(loaded).into_response()
        }
        Err(err) => (status_for_core_error(&err), err.to_string()).into_response(),
    }
}

#[derive(Deserialize)]
struct CheckUpdateQuery {
    name: Option<String>,
    since: Option<f64>,
    file: Option<String>,
}

async fn get_project_check_update(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Query(q): Query<CheckUpdateQuery>,
) -> Response {
    let proj = q
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return (StatusCode::FORBIDDEN, "Acceso denegado").into_response();
    }

    let since = q.since.unwrap_or(0.0);
    let req_file = q.file.as_deref().unwrap_or("main.tex");
    if is_hidden_project_meta_path(req_file) {
        return (StatusCode::FORBIDDEN, "Acceso denegado").into_response();
    }

    let target = match resolve_safe_project_path(
        &state.runtime.paths.projects_dir,
        &proj,
        Some(req_file),
    ) {
        Ok((_, Some(p))) => Some(p),
        _ => resolve_safe_project_path(&state.runtime.paths.projects_dir, &proj, Some("main.tex"))
            .ok()
            .and_then(|(_, p)| p),
    };

    if let Some(path) = target {
        if path.is_file() {
            let current_mtime = file_mtime_secs(&path);
            if current_mtime > since + 0.05 {
                let bytes = fs::read(&path).unwrap_or_default();
                let code = String::from_utf8_lossy(&bytes).into_owned();
                return Json(json!({
                    "updated": true,
                    "mtime": current_mtime,
                    "code": code
                }))
                .into_response();
            }
        }
    }

    Json(json!({ "updated": false })).into_response()
}

#[derive(Deserialize)]
struct SaveProjectBody {
    name: Option<String>,
    file: Option<String>,
    code: Option<String>,
}

async fn post_project_save(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<SaveProjectBody>,
) -> Response {
    let proj = body
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado a este proyecto");
    }
    if proj.chars().count() > MAX_PROJECT_NAME_CHARS {
        return json_err_status(
            StatusCode::BAD_REQUEST,
            "Nombre de proyecto demasiado largo (máx. 120 caracteres)",
        );
    }

    let req_file = body.file.as_deref().unwrap_or("");
    if req_file.chars().count() > MAX_FILE_PATH_CHARS {
        return json_err_status(
            StatusCode::BAD_REQUEST,
            "Ruta de archivo demasiado larga (máx. 220 caracteres)",
        );
    }
    if is_hidden_project_meta_path(req_file) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado al archivo");
    }
    let code = body.code.as_deref().unwrap_or("");

    match save_file(&state.runtime.paths.projects_dir, &proj, req_file, code) {
        Ok((final_file, mtime)) => {
            Json(json!({ "success": true, "mtime": mtime, "file": final_file })).into_response()
        }
        Err(err) => json_err_status(status_for_core_error(&err), err.to_string()),
    }
}

#[derive(Deserialize)]
struct CreateProjectBody {
    name: Option<String>,
    template: Option<String>,
    engine: Option<EngineKind>,
    compiler: Option<LatexCompiler>,
    latex_compiler: Option<LatexCompiler>,
}

async fn post_project_create(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<CreateProjectBody>,
) -> Response {
    if is_guest {
        return json_err_status(
            StatusCode::FORBIDDEN,
            "Invitados no tienen permiso para crear proyectos",
        );
    }

    let name = body.name.as_deref().unwrap_or("").trim();
    if name.is_empty() {
        return json_err_status(StatusCode::BAD_REQUEST, "Nombre de proyecto vacío");
    }
    if name.chars().count() > MAX_PROJECT_NAME_CHARS {
        return json_err_status(
            StatusCode::BAD_REQUEST,
            "Nombre de proyecto demasiado largo (máx. 120 caracteres)",
        );
    }
    if is_hidden_project_meta_path(name) || is_windows_reserved_name(name) {
        return json_err_status(StatusCode::BAD_REQUEST, "Nombre de proyecto inválido");
    }
    let engine = body.engine.unwrap_or(EngineKind::Latex);
    let compiler = body
        .latex_compiler
        .or(body.compiler)
        .unwrap_or(LatexCompiler::Auto);

    match create_project(
        &state.runtime.paths,
        name,
        engine,
        body.template.as_deref(),
        compiler,
    ) {
        Ok(created_name) => Json(json!({ "success": true, "name": created_name })).into_response(),
        Err(err) => json_err_status(status_for_core_error(&err), err.to_string()),
    }
}

#[derive(Deserialize)]
struct CompileBody {
    name: Option<String>,
    code: Option<String>,
    file: Option<String>,
    #[serde(default)]
    allow_shell_escape: bool,
    #[serde(default)]
    confirm_shell_escape: bool,
}

async fn post_project_compile(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<CompileBody>,
) -> Response {
    let proj = body
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado a este proyecto");
    }

    let (proj_dir, _) = match resolve_safe_project_path(&state.runtime.paths.projects_dir, &proj, None) {
        Ok(res) => res,
        Err(err) => return json_err_status(status_for_core_error(&err), err.to_string()),
    };

    let _permit = match tokio::time::timeout(
        Duration::from_secs(20),
        state.compile_semaphore.acquire(),
    )
    .await
    {
        Ok(Ok(p)) => p,
        _ => {
            return json_err_status(
                StatusCode::TOO_MANY_REQUESTS,
                "Demasiadas compilaciones concurrentes. Intenta nuevamente en unos segundos.",
            );
        }
    };

    let mut meta = ProjectMeta::load(&proj_dir);
    let req_file = body
        .file
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| meta.engine.main_file())
        .to_string();
    if is_hidden_project_meta_path(&req_file) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado al archivo");
    }
    let code = body.code.unwrap_or_default();

    let use_typst = meta.engine == EngineKind::Typst || req_file.to_lowercase().ends_with(".typ");

    if use_typst {
        let res = compile_typst(&state.runtime.paths, &proj_dir, &req_file, &code).await;
        if res.success {
            let snap_target = res.compiled_file.as_deref().unwrap_or(&req_file);
            save_snapshot(&proj_dir, snap_target, &code, "Compilación exitosa");
        }
        let pdf_url = res.pdf_file.as_ref().map(|pf| {
            format!(
                "/api/pdf?name={}&file={}",
                percent_encode(&proj),
                percent_encode(pf)
            )
        });
        return Json(json!({
            "success": res.success,
            "pdf_file": res.pdf_file,
            "pdf_url": pdf_url,
            "compiled_file": res.compiled_file.unwrap_or(req_file),
            "engine_used": "typst",
            "has_warnings": res.has_warnings,
            "warning_log": res.warning_log,
            "log": res.log,
            "error_line": res.error_line,
            "hint": Value::Null,
        }))
        .into_response();
    }

    let paths = state.runtime.paths.clone();
    let dir_clone = proj_dir.clone();
    let req_clone = req_file.clone();
    let code_clone = code.clone();
    let preferred = meta.latex_compiler;
    let cached_engine = meta.auto_resolved_engine;
    const MAX_AUTO_PROBES: u8 = 2;
    let can_probe = meta.auto_probe_count < MAX_AUTO_PROBES;

    let (auto_install_packages, auto_bibtex_multipass) = state
        .runtime
        .config
        .read()
        .map(|c| (c.auto_install_packages, c.auto_bibtex_multipass))
        .unwrap_or((true, true));
    let compile_opts = LatexCompileOptions {
        allow_shell_escape: !is_guest && body.allow_shell_escape && body.confirm_shell_escape,
        auto_install_packages: !is_guest && auto_install_packages,
        auto_bibtex_multipass,
    };

    let outcome = tokio::task::spawn_blocking(move || {
        compile_latex_full(
            &paths,
            &dir_clone,
            &req_clone,
            &code_clone,
            preferred,
            compile_opts,
            cached_engine,
            can_probe,
        )
    })
    .await
    .unwrap_or_else(|e| natex_latex::AutoCompileOutcome {
        result: natex_latex::CompileResult {
            success: false,
            log: format!("Error interno al compilar LaTeX: {e}"),
            ..Default::default()
        },
        resolved_engine: None,
        did_probe: false,
    });

    if preferred == LatexCompiler::Auto {
        let mut meta_dirty = false;
        if outcome.did_probe {
            meta.auto_probe_count = meta.auto_probe_count.saturating_add(1);
            meta_dirty = true;
        }
        if outcome.resolved_engine.is_some() && outcome.resolved_engine != meta.auto_resolved_engine {
            meta.auto_resolved_engine = outcome.resolved_engine;
            meta_dirty = true;
        }
        if meta_dirty {
            let _ = meta.save(&proj_dir);
        }
    }

    let res = outcome.result;

    if res.success {
        let snap_target = if res.compiled_file.is_empty() {
            req_file.as_str()
        } else {
            res.compiled_file.as_str()
        };
        save_snapshot(&proj_dir, snap_target, &code, "Compilación exitosa");
    }

    let pdf_url = res.pdf_file.as_ref().map(|pf| {
        format!(
            "/api/pdf?name={}&file={}",
            percent_encode(&proj),
            percent_encode(pf)
        )
    });

    let mut payload = serde_json::to_value(&res).unwrap_or_else(|_| json!({}));
    if let Some(obj) = payload.as_object_mut() {
        obj.insert("pdf_url".to_string(), json!(pdf_url));
    }
    Json(payload).into_response()
}

async fn post_typst_live_preview(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<CompileBody>,
) -> Response {
    let proj = body
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado a este proyecto");
    }

    let (proj_dir, _) = match resolve_safe_project_path(&state.runtime.paths.projects_dir, &proj, None) {
        Ok((d, _)) => (d, ()),
        Err(err) => return json_err_status(status_for_core_error(&err), err.to_string()),
    };

    let _permit = match tokio::time::timeout(
        Duration::from_secs(15),
        state.compile_semaphore.acquire(),
    )
    .await
    {
        Ok(Ok(p)) => p,
        _ => {
            return json_err_status(
                StatusCode::TOO_MANY_REQUESTS,
                "Demasiadas vistas previas concurrentes. Intenta en un momento.",
            );
        }
    };

    let req_file = body
        .file
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "main.typ".to_string());
    if is_hidden_project_meta_path(&req_file) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado al archivo");
    }
    let code = body.code.unwrap_or_default();

    let res = natex_typst::compile_typst_svg(&state.runtime.paths, &proj_dir, &req_file, &code).await;
    Json(res).into_response()
}

// ---------------------------------------------------------------------------
// Project engine & available engines
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
struct ProjectNameQuery {
    name: Option<String>,
}

async fn get_project_engine(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Query(q): Query<ProjectNameQuery>,
) -> Response {
    let proj = q
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }

    let (proj_dir, _) = match resolve_safe_project_path(&state.runtime.paths.projects_dir, &proj, None) {
        Ok(res) => res,
        Err(err) => return (status_for_core_error(&err), err.to_string()).into_response(),
    };

    let meta = ProjectMeta::load(&proj_dir);
    Json(json!({
        "success": true,
        "engine": meta.engine,
        "latex_compiler": meta.latex_compiler,
        "compiler": meta.latex_compiler
    }))
    .into_response()
}

#[derive(Deserialize)]
struct SetEngineBody {
    name: Option<String>,
    engine: Option<EngineKind>,
    compiler: Option<LatexCompiler>,
    latex_compiler: Option<LatexCompiler>,
}

async fn post_project_engine(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<SetEngineBody>,
) -> Response {
    if is_guest {
        return json_err_status(
            StatusCode::FORBIDDEN,
            "Invitados no pueden cambiar el motor del proyecto",
        );
    }
    let proj = body
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    let (proj_dir, _) = match resolve_safe_project_path(&state.runtime.paths.projects_dir, &proj, None) {
        Ok(res) => res,
        Err(err) => return json_err_status(status_for_core_error(&err), err.to_string()),
    };

    let mut meta = ProjectMeta::load(&proj_dir);
    if let Some(engine) = body.engine {
        meta.engine = engine;
    }
    if let Some(compiler) = body.latex_compiler.or(body.compiler) {
        if meta.latex_compiler != compiler {
            meta.latex_compiler = compiler;
            meta.auto_resolved_engine = None;
            meta.auto_probe_count = 0;
        }
    }

    if let Err(err) = meta.save(&proj_dir) {
        return json_err(format!("No se pudo guardar .natex.json: {err}")).into_response();
    }

    Json(json!({
        "success": true,
        "engine": meta.engine,
        "latex_compiler": meta.latex_compiler,
        "compiler": meta.latex_compiler
    }))
    .into_response()
}

async fn post_project_tags(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<ProjectTagsBody>,
) -> Response {
    if is_guest {
        return json_err_status(StatusCode::FORBIDDEN, "Invitados no pueden editar etiquetas")
            .into_response();
    }
    let proj = body.name.trim();
    if proj.is_empty() {
        return json_err_status(StatusCode::BAD_REQUEST, "Nombre de proyecto vacío").into_response();
    }
    let (proj_dir, _) = match resolve_safe_project_path(&state.runtime.paths.projects_dir, proj, None) {
        Ok(res) => res,
        Err(err) => return json_err_status(status_for_core_error(&err), err.to_string()).into_response(),
    };
    if !proj_dir.is_dir() {
        return json_err_status(StatusCode::NOT_FOUND, "Proyecto no encontrado").into_response();
    }

    let mut clean_tags: Vec<String> = Vec::new();
    for raw in body.tags {
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed.chars().count() > 24 {
            continue;
        }
        if !clean_tags.iter().any(|t| t.eq_ignore_ascii_case(trimmed)) && clean_tags.len() < 12 {
            clean_tags.push(trimmed.to_string());
        }
    }

    let mut meta = ProjectMeta::load(&proj_dir);
    meta.tags = clean_tags.clone();
    if let Err(err) = meta.save(&proj_dir) {
        return json_err_status(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()).into_response();
    }
    Json(json!({ "success": true, "name": proj, "tags": clean_tags })).into_response()
}

#[derive(Deserialize)]
struct ProjectTagsBody {
    name: String,
    #[serde(default)]
    tags: Vec<String>,
}

async fn get_engines(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
) -> Response {
    let compiler_dir = state.runtime.paths.compiler_dir.clone();
    let (latex, typst_path, has_tlmgr) = tokio::task::spawn_blocking(move || {
        let latex = detect_available_engines(&compiler_dir);
        let typst = resolve_typst_exe(&compiler_dir);
        let tlmgr = find_tlmgr(&compiler_dir).is_some();
        (latex, typst, tlmgr)
    })
    .await
    .unwrap_or_default();

    let typst_path_out = if is_guest {
        String::new()
    } else {
        typst_path
            .as_ref()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default()
    };

    Json(json!({
        "success": true,
        "latex": {
            "any": latex.has_any_engine(),
            "tectonic": latex.tectonic.is_some(),
            "pdflatex": latex.pdflatex.is_some(),
            "xelatex": latex.xelatex.is_some(),
            "lualatex": latex.lualatex.is_some(),
            "latexmk": latex.latexmk.is_some(),
            "bibtex": latex.bibtex.is_some(),
            "biber": latex.biber.is_some(),
            "makeindex": latex.makeindex.is_some(),
            "tlmgr": has_tlmgr,
        },
        "typst": {
            "available": typst_path.is_some(),
            "path": typst_path_out
        }
    }))
    .into_response()
}

// ---------------------------------------------------------------------------
// Project files & history
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
struct FileCreateBody {
    name: Option<String>,
    filename: Option<String>,
    is_folder: Option<bool>,
}

async fn post_file_create(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<FileCreateBody>,
) -> Response {
    let proj = body
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado");
    }

    let filename = body.filename.as_deref().unwrap_or("").trim();
    if filename.chars().count() > MAX_FILE_PATH_CHARS {
        return json_err_status(StatusCode::BAD_REQUEST, "Ruta de archivo demasiado larga");
    }
    if is_hidden_project_meta_path(filename) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado al archivo");
    }
    let is_folder = body.is_folder.unwrap_or(false);

    match create_file_or_folder(&state.runtime.paths.projects_dir, &proj, filename, is_folder) {
        Ok(created) => Json(json!({ "success": true, "filename": created })).into_response(),
        Err(err) => json_err(err.to_string()).into_response(),
    }
}

#[derive(Deserialize)]
struct FileDeleteBody {
    name: Option<String>,
    filename: Option<String>,
}

async fn post_file_delete(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<FileDeleteBody>,
) -> Response {
    let proj = body
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado");
    }

    let filename = body.filename.as_deref().unwrap_or("").trim();
    if is_hidden_project_meta_path(filename) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado al archivo");
    }
    match delete_file(&state.runtime.paths.projects_dir, &proj, filename) {
        Ok(()) => Json(json!({ "success": true })).into_response(),
        Err(err) => json_err(err.to_string()).into_response(),
    }
}

#[derive(Deserialize)]
struct FileRenameBody {
    name: Option<String>,
    old_filename: Option<String>,
    new_filename: Option<String>,
}

async fn post_file_rename(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<FileRenameBody>,
) -> Response {
    let proj = body
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado");
    }

    let old_name = body.old_filename.as_deref().unwrap_or("").trim();
    let new_name = body.new_filename.as_deref().unwrap_or("").trim();
    if new_name.chars().count() > MAX_FILE_PATH_CHARS {
        return json_err_status(StatusCode::BAD_REQUEST, "Nombre de archivo demasiado largo");
    }
    if is_hidden_project_meta_path(old_name) || is_hidden_project_meta_path(new_name) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado al archivo");
    }
    match rename_file(&state.runtime.paths.projects_dir, &proj, old_name, new_name) {
        Ok(renamed) => Json(json!({ "success": true, "new_filename": renamed })).into_response(),
        Err(err) => json_err(err.to_string()).into_response(),
    }
}

#[derive(Deserialize)]
struct FileMoveBody {
    name: Option<String>,
    src: Option<String>,
    dest_folder: Option<String>,
}

async fn post_file_move(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<FileMoveBody>,
) -> Response {
    let proj = body
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado");
    }

    let src = body.src.as_deref().unwrap_or("").trim();
    let dest = body.dest_folder.as_deref().unwrap_or("").trim();
    if is_hidden_project_meta_path(src) || is_hidden_project_meta_path(dest) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado al archivo");
    }
    match move_file(&state.runtime.paths.projects_dir, &proj, src, dest) {
        Ok(new_path) => Json(json!({ "success": true, "new_path": new_path })).into_response(),
        Err(err) => json_err(err.to_string()).into_response(),
    }
}

#[derive(Deserialize)]
struct SnapshotBody {
    name: Option<String>,
    file: Option<String>,
    code: Option<String>,
    label: Option<String>,
}

async fn post_project_snapshot(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<SnapshotBody>,
) -> Response {
    let proj = body
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado");
    }

    let req_file = body
        .file
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("main.tex");
    if is_hidden_project_meta_path(req_file) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado al archivo");
    }
    let (proj_dir, _) = match resolve_safe_project_path(
        &state.runtime.paths.projects_dir,
        &proj,
        Some(req_file),
    ) {
        Ok(res) => res,
        Err(_) => return json_err_status(StatusCode::BAD_REQUEST, "Proyecto o archivo inválido"),
    };

    let code = body.code.as_deref().unwrap_or("");
    if code.len() > MAX_SNAPSHOT_BYTES {
        return json_err_status(
            StatusCode::BAD_REQUEST,
            "El snapshot excede el tamaño máximo permitido (5 MB)",
        );
    }
    let label = body
        .label
        .as_deref()
        .unwrap_or("Punto de restauración manual");

    let snap_id = save_snapshot(&proj_dir, req_file, code, label);
    Json(json!({ "success": snap_id.is_some(), "id": snap_id })).into_response()
}

#[derive(Deserialize)]
struct HistoryQuery {
    name: Option<String>,
    file: Option<String>,
}

async fn get_project_history(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Query(q): Query<HistoryQuery>,
) -> Response {
    let proj = q
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }

    let req_file = q.file.as_deref().unwrap_or("main.tex");
    if is_hidden_project_meta_path(req_file) {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado al archivo").into_response();
    }
    let (proj_dir, _) = match resolve_safe_project_path(
        &state.runtime.paths.projects_dir,
        &proj,
        Some(req_file),
    ) {
        Ok(res) if res.0.is_dir() => res,
        _ => return Json(json!({ "success": false, "snapshots": [] })).into_response(),
    };

    let snapshots = list_snapshots(&proj_dir, req_file);
    Json(json!({ "success": true, "snapshots": snapshots })).into_response()
}

#[derive(Deserialize)]
struct HistoryContentQuery {
    name: Option<String>,
    id: Option<String>,
}

async fn get_project_history_content(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Query(q): Query<HistoryContentQuery>,
) -> Response {
    let proj = q
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }

    let snap_id = q.id.as_deref().unwrap_or("").trim();
    let (proj_dir, _) = match resolve_safe_project_path(&state.runtime.paths.projects_dir, &proj, None) {
        Ok(res) if !snap_id.is_empty() => res,
        _ => return json_err("Snapshot inválido").into_response(),
    };

    match get_snapshot_content(&proj_dir, snap_id) {
        Some(snapshot) => Json(json!({ "success": true, "snapshot": snapshot })).into_response(),
        None => json_err("Snapshot no encontrado").into_response(),
    }
}

// ---------------------------------------------------------------------------
// Assets, downloads, ZIP, PDF, gallery
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
struct AssetQuery {
    name: Option<String>,
    file: Option<String>,
}

async fn get_project_asset(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Query(q): Query<AssetQuery>,
) -> Response {
    let proj = q
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return (StatusCode::FORBIDDEN, "Acceso denegado a recursos").into_response();
    }

    let req_asset = q.file.as_deref().unwrap_or("");
    if is_hidden_project_meta_path(req_asset) {
        return (StatusCode::FORBIDDEN, "Acceso denegado a recursos").into_response();
    }
    let Ok((_, Some(asset_path))) =
        resolve_safe_project_path(&state.runtime.paths.projects_dir, &proj, Some(req_asset))
    else {
        return (StatusCode::NOT_FOUND, "Recurso no encontrado").into_response();
    };

    if !asset_path.is_file() {
        return (StatusCode::NOT_FOUND, "Recurso no encontrado").into_response();
    }

    let ext = asset_path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    let force_attachment = !INLINE_SAFE_ASSET_EXTS.contains(&ext.as_str());
    let disp = if force_attachment {
        let fname = asset_path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| "asset".to_string());
        Some(format!("attachment; filename=\"{}\"", percent_encode(&fname)))
    } else {
        None
    };

    let mime = mime_guess::from_path(&asset_path)
        .first_or_octet_stream()
        .essence_str()
        .to_string();
    let mut resp = serve_file_from_disk(&asset_path, &mime, disp.as_deref());
    resp.headers_mut().insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(ASSET_SANDBOX_CSP),
    );
    resp
}

#[derive(Deserialize)]
struct UploadBase64Body {
    project: Option<String>,
    filename: Option<String>,
    data: Option<String>,
}

async fn post_upload_base64(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<UploadBase64Body>,
) -> Response {
    let proj = body
        .project
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado a este proyecto");
    }

    let filename = body.filename.as_deref().unwrap_or("imagen.png");
    if is_hidden_project_meta_path(filename) {
        return json_err_status(StatusCode::FORBIDDEN, "Nombre de archivo no permitido");
    }
    let data = body.data.as_deref().unwrap_or("");
    match upload_base64(&state.runtime.paths.projects_dir, &proj, filename, data) {
        Ok(final_name) => Json(json!({ "success": true, "filename": final_name })).into_response(),
        Err(err) => json_err_status(status_for_core_error(&err), err.to_string()),
    }
}

#[derive(Deserialize)]
struct AssetDeleteBody {
    project: Option<String>,
    filename: Option<String>,
}

async fn post_asset_delete(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<AssetDeleteBody>,
) -> Response {
    let proj = body
        .project
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado a este proyecto");
    }

    let req_asset = body.filename.as_deref().unwrap_or("").trim();
    if is_hidden_project_meta_path(req_asset) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado al archivo");
    }
    match delete_asset(&state.runtime.paths.projects_dir, &proj, req_asset) {
        Ok(()) => Json(json!({ "success": true })).into_response(),
        Err(err) => json_err(err.to_string()).into_response(),
    }
}

#[derive(Deserialize)]
struct AssetRenameBody {
    project: Option<String>,
    old_name: Option<String>,
    new_name: Option<String>,
}

async fn post_asset_rename(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<AssetRenameBody>,
) -> Response {
    let proj = body
        .project
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado a este proyecto");
    }

    let old_rel = body.old_name.as_deref().unwrap_or("");
    let new_base = body.new_name.as_deref().unwrap_or("");
    if is_hidden_project_meta_path(old_rel) || is_hidden_project_meta_path(new_base) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado al archivo");
    }
    match rename_asset(&state.runtime.paths.projects_dir, &proj, old_rel, new_base) {
        Ok((old_n, new_n)) => {
            Json(json!({ "success": true, "old_name": old_n, "new_name": new_n })).into_response()
        }
        Err(err) => json_err(err.to_string()).into_response(),
    }
}

#[derive(Deserialize)]
struct DownloadTexQuery {
    name: Option<String>,
    file: Option<String>,
}

async fn get_download_tex(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Query(q): Query<DownloadTexQuery>,
) -> Response {
    let proj = q
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }

    let (proj_dir, _) = match resolve_safe_project_path(&state.runtime.paths.projects_dir, &proj, None) {
        Ok(res) => res,
        Err(_) => return (StatusCode::NOT_FOUND, "Proyecto no encontrado").into_response(),
    };
    let meta = ProjectMeta::load(&proj_dir);
    let default_main = meta.engine.main_file();
    let req_file = q
        .file
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(default_main)
        .to_string();
    if is_hidden_project_meta_path(&req_file) {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado al archivo").into_response();
    }

    let file_path = match resolve_safe_project_path(
        &state.runtime.paths.projects_dir,
        &proj,
        Some(&req_file),
    ) {
        Ok((_, Some(p))) => p,
        Ok((_, None)) => {
            return (StatusCode::BAD_REQUEST, "Ruta de archivo inválida").into_response()
        }
        Err(err) => return (status_for_core_error(&err), err.to_string()).into_response(),
    };

    if !file_path.is_file() {
        return (StatusCode::NOT_FOUND, "Archivo no encontrado").into_response();
    }

    let ext = Path::new(&req_file)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("tex");
    let download_name = if req_file == default_main {
        format!("{proj}.{ext}")
    } else {
        Path::new(&req_file)
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| format!("{proj}.{ext}"))
    };

    let disp = format!("attachment; filename=\"{}\"", percent_encode(&download_name));
    serve_file_from_disk(&file_path, "text/x-tex; charset=utf-8", Some(&disp))
}

async fn get_export_zip(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Query(q): Query<ProjectNameQuery>,
) -> Response {
    let proj = q
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }

    match export_project_zip(&state.runtime.paths.projects_dir, &proj) {
        Ok(zip_bytes) => {
            let disp = format!("attachment; filename=\"{}.zip\"", percent_encode(&proj));
            serve_bytes_response(zip_bytes, "application/zip", Some(&disp))
        }
        Err(err) => (status_for_core_error(&err), err.to_string()).into_response(),
    }
}

#[derive(Deserialize)]
struct ImportZipBody {
    filename: Option<String>,
    project_name: Option<String>,
    data: Option<String>,
}

async fn post_import_zip(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<ImportZipBody>,
) -> Response {
    if is_guest {
        return json_err_status(
            StatusCode::FORBIDDEN,
            "Invitados no tienen permiso para importar proyectos",
        );
    }

    let raw_filename = body.filename.as_deref().unwrap_or("Proyecto_Importado.zip");
    let custom_proj = body
        .project_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let b64 = body.data.as_deref().unwrap_or("");

    match import_project_zip(&state.runtime.paths, raw_filename, custom_proj, b64) {
        Ok(res) => Json(json!({
            "success": true,
            "name": res.project_name,
            "files_count": res.extracted_count,
            "engine": res.engine
        }))
        .into_response(),
        Err(err) => json_err(err.to_string()).into_response(),
    }
}

#[derive(Deserialize)]
struct PdfQuery {
    name: Option<String>,
    file: Option<String>,
    download: Option<String>,
}

async fn get_pdf(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Query(q): Query<PdfQuery>,
) -> Response {
    let proj = q
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return (StatusCode::FORBIDDEN, "Acceso denegado al PDF").into_response();
    }

    let raw_pdf = q
        .file
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("main.pdf");
    if is_hidden_project_meta_path(raw_pdf) {
        return (StatusCode::FORBIDDEN, "Acceso denegado al PDF").into_response();
    }
    let req_pdf = if raw_pdf.to_lowercase().ends_with(".pdf") {
        raw_pdf.to_string()
    } else {
        Path::new(raw_pdf)
            .with_extension("pdf")
            .to_string_lossy()
            .replace('\\', "/")
    };

    let path = match resolve_safe_project_path(
        &state.runtime.paths.projects_dir,
        &proj,
        Some(&req_pdf),
    ) {
        Ok((_, Some(p))) => p,
        Ok((_, None)) => {
            return (StatusCode::BAD_REQUEST, "Ruta de PDF inválida").into_response()
        }
        Err(err) => return (status_for_core_error(&err), err.to_string()).into_response(),
    };

    if !path.is_file() {
        return (StatusCode::NOT_FOUND, "PDF aun no compilado").into_response();
    }

    if q.download.as_deref() == Some("1") {
        let base = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| "main.pdf".to_string());
        let filename = format!("{proj}_{base}");
        let disp = format!("attachment; filename=\"{}\"", percent_encode(&filename));
        serve_file_from_disk(&path, "application/pdf", Some(&disp))
    } else {
        serve_file_from_disk(&path, "application/pdf", None)
    }
}

async fn get_gallery_all(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
) -> Response {
    let target_projects = if is_guest {
        vec![state.runtime.get_shared_project()]
    } else {
        list_projects(&state.runtime.paths.projects_dir).unwrap_or_default()
    };

    let images = list_gallery_images(&state.runtime.paths.projects_dir, &target_projects);
    Json(json!({ "success": true, "images": images })).into_response()
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

async fn get_templates(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
) -> Response {
    let list = list_templates(&state.runtime.paths, is_guest);
    Json(list).into_response()
}

#[derive(Deserialize)]
struct ApplyTemplateBody {
    project: Option<String>,
    template: Option<String>,
    target_file: Option<String>,
    mode: Option<String>,
    new_filename: Option<String>,
}

async fn post_templates_apply(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<ApplyTemplateBody>,
) -> Response {
    let proj = body
        .project
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado a este proyecto");
    }

    let tpl_id = body.template.as_deref().unwrap_or("");
    let target_file = body.target_file.as_deref().unwrap_or("main.tex");
    let mode = body.mode.as_deref().unwrap_or("replace");
    if is_hidden_project_meta_path(target_file)
        || body
            .new_filename
            .as_deref()
            .is_some_and(is_hidden_project_meta_path)
    {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado al archivo");
    }

    match apply_template(
        &state.runtime.paths,
        &proj,
        tpl_id,
        target_file,
        mode,
        body.new_filename.as_deref(),
    ) {
        Ok(res) => Json(json!({
            "success": true,
            "code": res.code,
            "file": res.target_file,
            "engine": res.engine
        }))
        .into_response(),
        Err(err) => json_err_status(status_for_core_error(&err), err.to_string()),
    }
}

#[derive(Deserialize)]
struct SaveTemplateBody {
    project: Option<String>,
    name: Option<String>,
}

async fn post_templates_save(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<SaveTemplateBody>,
) -> Response {
    if is_guest {
        return json_err_status(
            StatusCode::FORBIDDEN,
            "Invitados no tienen permiso para guardar plantillas",
        );
    }

    let proj = body
        .project
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());
    let name = body.name.as_deref().unwrap_or("");

    match save_user_template(&state.runtime.paths, &proj, name) {
        Ok(()) => Json(json!({ "success": true })).into_response(),
        Err(err) => json_err(err.to_string()).into_response(),
    }
}

// ---------------------------------------------------------------------------
// SyncTeX
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
struct SynctexForwardQuery {
    project: Option<String>,
    file: Option<String>,
    line: Option<usize>,
}

async fn get_synctex_forward(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Query(q): Query<SynctexForwardQuery>,
) -> Response {
    let proj = q
        .project
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }

    let (proj_dir, _) = match resolve_safe_project_path(&state.runtime.paths.projects_dir, &proj, None) {
        Ok(res) => res,
        Err(err) => return (StatusCode::BAD_REQUEST, err.to_string()).into_response(),
    };

    let req_file = q.file.as_deref().unwrap_or("main.tex");
    if is_hidden_project_meta_path(req_file) {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado al archivo").into_response();
    }
    let line = q.line.unwrap_or(1);
    let page = forward_search(&proj_dir, req_file, line);

    Json(json!({ "success": true, "page": page })).into_response()
}

#[derive(Deserialize)]
struct SynctexInverseQuery {
    project: Option<String>,
    file: Option<String>,
    page: Option<usize>,
    x: Option<f64>,
    y: Option<f64>,
}

async fn get_synctex_inverse(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Query(q): Query<SynctexInverseQuery>,
) -> Response {
    let proj = q
        .project
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }

    let (proj_dir, _) = match resolve_safe_project_path(&state.runtime.paths.projects_dir, &proj, None) {
        Ok(res) => res,
        Err(err) => return json_err(err.to_string()).into_response(),
    };

    let req_file = q.file.as_deref().unwrap_or("main.tex");
    if is_hidden_project_meta_path(req_file) {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado al archivo").into_response();
    }
    let page = q.page.unwrap_or(1);
    let x = q.x.unwrap_or(0.0);
    let y = q.y.unwrap_or(0.0);

    match inverse_search(&proj_dir, req_file, page, x, y) {
        Ok(line) => Json(json!({ "success": true, "line": line })).into_response(),
        Err(err) => json_err(err).into_response(),
    }
}

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

fn apply_api_key_update(target: &mut String, data: &Value, key_field: &str, clear_field: &str) {
    if data.get(clear_field).and_then(Value::as_bool) == Some(true) {
        target.clear();
        return;
    }
    if let Some(v) = data.get(key_field).and_then(Value::as_str) {
        let trimmed = v.trim();
        if trimmed.is_empty() || trimmed == "__KEEP__" || trimmed == "••••••••" {
            return;
        }
        *target = trimmed.to_string();
    }
}

async fn get_config(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
) -> Response {
    let cfg = state
        .runtime
        .config
        .read()
        .map(|c| c.clone())
        .unwrap_or_default();

    if is_guest {
        return Json(json!({
            "ai_provider": cfg.ai_provider,
            "has_gemini_key": false,
            "has_openai_key": false,
            "has_claude_key": false,
            "has_nvidia_key": false,
            "has_custom_key": false,
            "theme": cfg.theme,
            "custom_color": cfg.custom_color,
            "language": cfg.language,
            "auto_check_updates": false,
            "word_wrap": cfg.word_wrap,
            "theme_effects": cfg.theme_effects,
            "theme_effects_frequency": cfg.theme_effects_frequency,
            "auto_install_packages": false,
            "auto_bibtex_multipass": false,
            "feature_prefs": {},
            "custom_keybindings": {},
            "is_guest": true
        }))
        .into_response();
    }

    Json(json!({
        "ai_provider": cfg.ai_provider,
        "gemini_api_key": "",
        "openai_api_key": "",
        "claude_api_key": "",
        "nvidia_api_key": "",
        "custom_api_key": "",
        "has_gemini_key": !cfg.gemini_api_key.trim().is_empty(),
        "has_openai_key": !cfg.openai_api_key.trim().is_empty(),
        "has_claude_key": !cfg.claude_api_key.trim().is_empty(),
        "has_nvidia_key": !cfg.nvidia_api_key.trim().is_empty(),
        "has_custom_key": !cfg.custom_api_key.trim().is_empty(),
        "ai_model": cfg.ai_model,
        "custom_api_url": cfg.custom_api_url,
        "theme": cfg.theme,
        "custom_color": cfg.custom_color,
        "language": cfg.language,
        "auto_check_updates": cfg.auto_check_updates,
        "word_wrap": cfg.word_wrap,
        "theme_effects": cfg.theme_effects,
        "theme_effects_frequency": cfg.theme_effects_frequency,
        "auto_install_packages": cfg.auto_install_packages,
        "auto_bibtex_multipass": cfg.auto_bibtex_multipass,
        "feature_prefs": cfg.feature_prefs,
        "custom_keybindings": cfg.custom_keybindings,
        "is_guest": false
    }))
    .into_response()
}

async fn post_config(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(data): Json<Value>,
) -> Response {
    if is_guest {
        return (StatusCode::FORBIDDEN, "Ajustes no accesibles para invitados").into_response();
    }

    let validated_custom_url = if let Some(v) = data.get("custom_api_url").and_then(Value::as_str) {
        match validate_custom_api_url(v) {
            Ok(url) => Some(url),
            Err(err) => return json_err_status(StatusCode::BAD_REQUEST, err),
        }
    } else {
        None
    };

    {
        let Ok(mut cfg) = state.runtime.config.write() else {
            return json_err("Error interno al actualizar configuración").into_response();
        };

        if let Some(v) = data.get("ai_provider").and_then(Value::as_str) {
            cfg.ai_provider = v.to_string();
        }
        apply_api_key_update(&mut cfg.gemini_api_key, &data, "gemini_api_key", "clear_gemini_key");
        apply_api_key_update(&mut cfg.openai_api_key, &data, "openai_api_key", "clear_openai_key");
        apply_api_key_update(&mut cfg.claude_api_key, &data, "claude_api_key", "clear_claude_key");
        apply_api_key_update(&mut cfg.nvidia_api_key, &data, "nvidia_api_key", "clear_nvidia_key");
        apply_api_key_update(&mut cfg.custom_api_key, &data, "custom_api_key", "clear_custom_key");
        if let Some(v) = data.get("ai_model").and_then(Value::as_str) {
            cfg.ai_model = v.trim().chars().take(100).collect();
        }
        if let Some(url) = validated_custom_url {
            cfg.custom_api_url = url;
        }
        if let Some(v) = data.get("theme").and_then(Value::as_str) {
            cfg.theme = v.to_string();
        }
        if let Some(v) = data.get("custom_color").and_then(Value::as_str) {
            cfg.custom_color = v.to_string();
        }
        if let Some(v) = data.get("language").and_then(Value::as_str) {
            cfg.language = v.to_string();
        }
        if let Some(v) = data.get("auto_check_updates").and_then(Value::as_bool) {
            cfg.auto_check_updates = v;
        }
        if let Some(v) = data.get("word_wrap").and_then(Value::as_bool) {
            cfg.word_wrap = v;
        }
        if let Some(v) = data.get("theme_effects").and_then(Value::as_bool) {
            cfg.theme_effects = v;
        }
        if let Some(v) = data.get("theme_effects_frequency").and_then(Value::as_u64) {
            cfg.theme_effects_frequency = (v.min(200) as u32).max(20);
        } else if let Some(v) = data
            .get("theme_effects_frequency")
            .and_then(Value::as_str)
            .and_then(|s| s.parse::<u64>().ok())
        {
            cfg.theme_effects_frequency = (v.min(200) as u32).max(20);
        }
        if let Some(v) = data.get("auto_install_packages").and_then(Value::as_bool) {
            cfg.auto_install_packages = v;
        }
        if let Some(v) = data.get("auto_bibtex_multipass").and_then(Value::as_bool) {
            cfg.auto_bibtex_multipass = v;
        }
        if let Some(obj) = data.get("feature_prefs").and_then(Value::as_object) {
            for (k, val) in obj {
                if k.chars().count() > MAX_CONFIG_ENTRY_CHARS {
                    continue;
                }
                if let Some(b) = val.as_bool() {
                    if cfg.feature_prefs.contains_key(k)
                        || cfg.feature_prefs.len() < MAX_CONFIG_MAP_ENTRIES
                    {
                        cfg.feature_prefs.insert(k.clone(), b);
                    }
                } else if val.is_null() {
                    cfg.feature_prefs.remove(k);
                }
            }
        }
        if let Some(obj) = data.get("custom_keybindings").and_then(Value::as_object) {
            for (k, val) in obj {
                if k.chars().count() > MAX_CONFIG_ENTRY_CHARS {
                    continue;
                }
                if let Some(s) = val.as_str() {
                    let trimmed = s.trim();
                    if trimmed.is_empty() {
                        cfg.custom_keybindings.remove(k);
                    } else if trimmed.chars().count() <= MAX_CONFIG_ENTRY_CHARS
                        && (cfg.custom_keybindings.contains_key(k)
                            || cfg.custom_keybindings.len() < MAX_CONFIG_MAP_ENTRIES)
                    {
                        cfg.custom_keybindings
                            .insert(k.clone(), trimmed.to_string());
                    }
                } else if val.is_null() {
                    cfg.custom_keybindings.remove(k);
                }
            }
        }
        cfg.sanitize();
    }

    if let Err(err) = state.runtime.persist_config() {
        return json_err(format!("No se pudo guardar config.json: {err}")).into_response();
    }

    Json(json!({ "success": true })).into_response()
}

// ---------------------------------------------------------------------------
// AI & Voice
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
struct AiChatBody {
    prompt: Option<String>,
    system_prompt: Option<String>,
}

async fn post_ai_chat(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<AiChatBody>,
) -> Response {
    if is_guest {
        return (
            StatusCode::FORBIDDEN,
            "Asistente IA deshabilitado para invitados externos",
        )
            .into_response();
    }
    let prompt = body.prompt.as_deref().unwrap_or("").trim();
    if prompt.is_empty() {
        return json_err("El mensaje está vacío.").into_response();
    }

    let cfg = state
        .runtime
        .config
        .read()
        .map(|c| c.clone())
        .unwrap_or_default();

    match ai::call_ai_service(
        &state.http_client,
        prompt,
        body.system_prompt.as_deref(),
        &cfg,
    )
    .await
    {
        Ok(response_text) => Json(json!({
            "success": true,
            "response": response_text,
            "provider": cfg.ai_provider
        }))
        .into_response(),
        Err(err) => json_err(err).into_response(),
    }
}

async fn get_voice_status(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
) -> Response {
    let (has_gemini_key, current_project) = state
        .runtime
        .config
        .read()
        .map(|c| (!c.gemini_api_key.trim().is_empty(), c.last_project.clone()))
        .unwrap_or((false, "Mi_Primer_Documento".to_string()));
    let tunnel_url = if is_guest {
        None
    } else {
        state
            .runtime
            .tunnel_url
            .read()
            .ok()
            .and_then(|g| g.clone())
    };
    let port_val = if is_guest {
        Value::Null
    } else {
        json!(state.runtime.port)
    };

    Json(json!({
        "has_gemini_key": if is_guest { false } else { has_gemini_key },
        "tunnel_url": tunnel_url,
        "local_ip": if is_guest { "".to_string() } else { get_local_ip() },
        "port": port_val,
        "current_project": if is_guest { state.runtime.get_shared_project() } else { current_project }
    }))
    .into_response()
}

#[derive(Deserialize)]
struct VoiceProcessBody {
    audio_base64: Option<String>,
    mime_type: Option<String>,
    title: Option<String>,
    gemini_api_key: Option<String>,
    engine: Option<EngineKind>,
}

async fn post_voice_process(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<VoiceProcessBody>,
) -> Response {
    if is_guest {
        return json_err_status(
            StatusCode::FORBIDDEN,
            "El dictado por voz no está disponible para invitados externos",
        );
    }
    let audio_b64 = body.audio_base64.as_deref().unwrap_or("");
    let mime = body.mime_type.as_deref().unwrap_or("audio/webm");
    let title = body.title.as_deref().unwrap_or("").trim();
    let provided_key = body.gemini_api_key.as_deref().unwrap_or("").trim();

    match ai::process_voice_dictation(
        &state.http_client,
        &state.runtime,
        audio_b64,
        mime,
        title,
        provided_key,
        body.engine,
        is_guest,
    )
    .await
    {
        Ok(res) => Json(res).into_response(),
        Err(err) => json_err(err).into_response(),
    }
}

// ---------------------------------------------------------------------------
// Tunnel
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
struct TunnelQuery {
    project: Option<String>,
}

async fn get_tunnel_start(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Query(q): Query<TunnelQuery>,
) -> Response {
    if is_guest {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }

    if let Some(proj) = q.project.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        state.runtime.set_shared_project(proj);
    }

    if let Some(existing) = state
        .runtime
        .tunnel_url
        .read()
        .ok()
        .and_then(|g| g.clone())
    {
        return Json(json!({ "success": true, "url": existing })).into_response();
    }

    match tunnel::start_tunnel(&state.runtime).await {
        Some(url) => Json(json!({ "success": true, "url": url })).into_response(),
        None => json_err("No se pudo iniciar el túnel de conexión.").into_response(),
    }
}

async fn get_tunnel_status(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
) -> Response {
    if is_guest {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }

    let url = state
        .runtime
        .tunnel_url
        .read()
        .ok()
        .and_then(|g| g.clone());

    Json(json!({ "active": url.is_some(), "url": url })).into_response()
}

async fn get_tunnel_restart(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Query(q): Query<TunnelQuery>,
) -> Response {
    if is_guest {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }

    if let Some(proj) = q.project.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        state.runtime.set_shared_project(proj);
    }

    match tunnel::restart_tunnel(&state.runtime).await {
        Some(url) => Json(json!({ "success": true, "url": url })).into_response(),
        None => json_err("No se pudo reiniciar el túnel de conexión.").into_response(),
    }
}

// ---------------------------------------------------------------------------
// System & updates
// ---------------------------------------------------------------------------

async fn get_system_heartbeat(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
) -> Response {
    if !is_guest {
        state.runtime.update_heartbeat();
    }

    let status = if state.runtime.is_shutting_down() && is_guest {
        "shutting_down"
    } else {
        "alive"
    };

    Json(json!({
        "status": status,
        "is_guest": is_guest,
        "project": state.runtime.get_shared_project()
    }))
    .into_response()
}

async fn post_system_goodbye(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
) -> Response {
    if is_guest {
        return Json(json!({ "status": "guest_bye" })).into_response();
    }

    let runtime = state.runtime.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_secs(6)).await;
        if runtime.heartbeat_elapsed() >= Duration::from_secs(6) {
            runtime.set_shutting_down(true);
            tunnel::cleanup_tunnel(&runtime);
            std::process::exit(0);
        }
    });

    Json(json!({ "status": "bye" })).into_response()
}

#[derive(Deserialize)]
struct FocusQuery {
    project: Option<String>,
}

async fn serve_preview(State(state): State<AppState>) -> Response {
    let preview_path = state.runtime.paths.static_dir.join("preview.html");
    serve_file_from_disk(&preview_path, "text/html; charset=utf-8", None)
}

async fn post_system_popout_preview(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<PopoutPreviewBody>,
) -> Response {
    if is_guest {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }
    let name = body.name.unwrap_or_default();
    let file = body.file.unwrap_or_else(|| "main.tex".to_string());
    let theme = body.theme.unwrap_or_else(|| "fox".to_string());
    let url = format!(
        "http://127.0.0.1:{}/preview.html?name={}&file={}&theme={}",
        state.runtime.port,
        percent_encode(name.trim()),
        percent_encode(file.trim()),
        percent_encode(theme.trim()),
    );
    let opened = crate::window::open_preview_window(url.clone());
    Json(json!({ "success": true, "opened_native": opened, "url": url })).into_response()
}

async fn post_system_close_preview(
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
) -> Response {
    if is_guest {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }
    let closed = crate::window::close_preview_window();
    Json(json!({ "success": true, "closed": closed })).into_response()
}

#[derive(Deserialize)]
struct PopoutPreviewBody {
    name: Option<String>,
    file: Option<String>,
    theme: Option<String>,
}

async fn get_system_focus(
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Extension(PeerAddr(peer)): Extension<PeerAddr>,
    headers: HeaderMap,
    Query(q): Query<FocusQuery>,
) -> Response {
    // Allow single-instance EXE launch from loopback with no proxy headers to focus window;
    // only allow changing navigated project when authenticated with host token.
    if is_guest && !is_loopback_direct(&headers, peer) {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }

    let project = if !is_guest {
        q.project
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    } else {
        None
    };
    let focused = crate::window::focus_native_window(project);

    let mut resp =
        Json(json!({ "success": true, "app": "NaTexR", "focused": focused })).into_response();
    resp.headers_mut()
        .insert("X-NaTexR-Instance", HeaderValue::from_static("1"));
    resp
}

#[derive(Deserialize)]
struct OpenBrowserQuery {
    path: Option<String>,
}

async fn get_system_open_browser(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Query(q): Query<OpenBrowserQuery>,
) -> Response {
    if is_guest {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }

    let target = q.path.as_deref().unwrap_or("");
    let Some(full_url) = is_allowed_open_browser_url(target, state.runtime.port) else {
        return (StatusCode::FORBIDDEN, "URL externa no permitida").into_response();
    };

    tokio::task::spawn_blocking(move || {
        let _ = open::that(&full_url);
    });

    Json(json!({ "success": true })).into_response()
}

async fn get_system_check_update(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
) -> Response {
    if is_guest {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }
    let res = updater::check_github_update(&state.http_client, &state.runtime.paths.base_dir).await;
    Json(res).into_response()
}

async fn post_system_apply_update(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
) -> Response {
    if is_guest {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }

    match updater::apply_git_update(&state.runtime.paths.base_dir).await {
        Ok(msg) => Json(json!({ "success": true, "message": msg })).into_response(),
        Err(err) => json_err(err).into_response(),
    }
}

async fn post_system_download_and_install_update(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
) -> Response {
    if is_guest {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }

    match updater::start_download_and_install_update(
        state.http_client.clone(),
        state.update_state.clone(),
    )
    .await
    {
        Ok(st) => Json(json!({ "success": true, "state": st })).into_response(),
        Err(err) => json_err(err).into_response(),
    }
}

async fn get_system_update_status(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
) -> Response {
    if is_guest {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }

    let st = state
        .update_state
        .read()
        .map(|g| g.clone())
        .unwrap_or_default();
    Json(st).into_response()
}

// -------------------------------------------------------------------------
// Project Context Menu Operations (host-only)
// -------------------------------------------------------------------------

#[derive(Deserialize)]
struct ProjectNameBody {
    name: String,
}

#[derive(Deserialize)]
struct RenameProjectBody {
    name: String,
    new_name: String,
}

fn sanitize_project_folder_name(raw: &str) -> String {
    let trimmed = raw.trim().replace(' ', "_");
    trimmed
        .chars()
        .filter(|c| c.is_alphanumeric() || *c == '_' || *c == '-' || *c == '.')
        .collect::<String>()
        .trim_matches('.')
        .to_string()
}

fn copy_project_dir_recursive(
    src: &Path,
    dst: &Path,
    depth: usize,
    file_count: &mut usize,
    total_bytes: &mut u64,
) -> std::io::Result<()> {
    if depth > MAX_COPY_DEPTH {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "Directorio demasiado profundo para duplicar",
        ));
    }
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let fname = entry.file_name();
        if fname == ".history" || fname == ".git" {
            continue;
        }
        let ft = entry.file_type()?;
        if ft.is_symlink() {
            continue;
        }
        let s = entry.path();
        let d = dst.join(&fname);
        if ft.is_dir() {
            copy_project_dir_recursive(&s, &d, depth + 1, file_count, total_bytes)?;
        } else if ft.is_file() {
            *file_count += 1;
            if *file_count > MAX_COPY_FILES {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::InvalidData,
                    "Demasiados archivos en el proyecto a duplicar",
                ));
            }
            let len = entry.metadata()?.len();
            *total_bytes = total_bytes.saturating_add(len);
            if *total_bytes > MAX_COPY_BYTES {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::InvalidData,
                    "El proyecto excede el límite máximo para duplicar (500 MB)",
                ));
            }
            fs::copy(&s, &d)?;
        }
    }
    Ok(())
}

async fn get_project_path(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Query(q): Query<ProjectNameQuery>,
) -> Response {
    if is_guest {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }
    let proj = q.name.as_deref().unwrap_or("").trim();
    if proj.is_empty() {
        return json_err_status(StatusCode::BAD_REQUEST, "Nombre de proyecto vacío").into_response();
    }
    let (proj_dir, _) = match resolve_safe_project_path(&state.runtime.paths.projects_dir, proj, None) {
        Ok(res) => res,
        Err(err) => return json_err_status(status_for_core_error(&err), err.to_string()).into_response(),
    };
    if !proj_dir.is_dir() {
        return json_err_status(StatusCode::NOT_FOUND, "Proyecto no encontrado").into_response();
    }
    let abs = fs::canonicalize(&proj_dir).unwrap_or(proj_dir);
    let mut path_str = abs.to_string_lossy().to_string();
    if let Some(stripped) = path_str.strip_prefix(r"\\?\") {
        path_str = stripped.to_string();
    }
    Json(json!({ "success": true, "path": path_str })).into_response()
}

async fn post_project_open_folder(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<ProjectNameBody>,
) -> Response {
    if is_guest {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }
    let proj = body.name.trim();
    if proj.is_empty() {
        return json_err_status(StatusCode::BAD_REQUEST, "Nombre de proyecto vacío").into_response();
    }
    let (proj_dir, _) = match resolve_safe_project_path(&state.runtime.paths.projects_dir, proj, None) {
        Ok(res) => res,
        Err(err) => return json_err_status(status_for_core_error(&err), err.to_string()).into_response(),
    };
    if !proj_dir.is_dir() {
        return json_err_status(StatusCode::NOT_FOUND, "Proyecto no encontrado").into_response();
    }
    let abs = fs::canonicalize(&proj_dir).unwrap_or(proj_dir);
    #[cfg(windows)]
    {
        let mut p_str = abs.to_string_lossy().to_string();
        if let Some(stripped) = p_str.strip_prefix(r"\\?\") {
            p_str = stripped.to_string();
        }
        let _ = std::process::Command::new("explorer.exe").arg(&p_str).spawn();
    }
    #[cfg(not(windows))]
    {
        let _ = open::that(&abs);
    }
    Json(json!({ "success": true })).into_response()
}

async fn post_project_rename(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<RenameProjectBody>,
) -> Response {
    if is_guest {
        return json_err_status(StatusCode::FORBIDDEN, "Invitados no pueden renombrar proyectos")
            .into_response();
    }
    let old_name = body.name.trim();
    let new_name = sanitize_project_folder_name(&body.new_name);
    if old_name.is_empty() || new_name.is_empty() {
        return json_err_status(StatusCode::BAD_REQUEST, "Nombre de proyecto inválido").into_response();
    }
    if new_name.chars().count() > MAX_PROJECT_NAME_CHARS {
        return json_err_status(
            StatusCode::BAD_REQUEST,
            "Nombre de proyecto demasiado largo (máx. 120 caracteres)",
        )
        .into_response();
    }
    if is_windows_reserved_name(&new_name) {
        return json_err_status(StatusCode::BAD_REQUEST, "Nombre de proyecto reservado")
            .into_response();
    }
    let (old_dir, _) = match resolve_safe_project_path(&state.runtime.paths.projects_dir, old_name, None) {
        Ok(res) => res,
        Err(err) => return json_err_status(status_for_core_error(&err), err.to_string()).into_response(),
    };
    if !old_dir.is_dir() {
        return json_err_status(StatusCode::NOT_FOUND, "Proyecto no encontrado").into_response();
    }
    let (new_dir, _) = match resolve_safe_project_path(&state.runtime.paths.projects_dir, &new_name, None) {
        Ok(res) => res,
        Err(err) => return json_err_status(status_for_core_error(&err), err.to_string()).into_response(),
    };
    if old_name == new_name {
        return Json(json!({ "success": true, "name": new_name })).into_response();
    }

    let is_case_only = old_name.eq_ignore_ascii_case(&new_name);
    if !is_case_only && new_dir.exists() {
        return json_err_status(StatusCode::CONFLICT, "Ya existe un proyecto con ese nombre")
            .into_response();
    }

    if is_case_only {
        let mut temp_name = format!(".natex_rename_tmp_{}", std::process::id());
        let mut counter = 0usize;
        while state.runtime.paths.projects_dir.join(&temp_name).exists() {
            counter += 1;
            temp_name = format!(".natex_rename_tmp_{}_{}", std::process::id(), counter);
        }
        let temp_dir = state.runtime.paths.projects_dir.join(&temp_name);
        if let Err(err) = fs::rename(&old_dir, &temp_dir) {
            return json_err(format!("No se pudo renombrar el proyecto: {err}")).into_response();
        }
        if let Err(err) = fs::rename(&temp_dir, &new_dir) {
            let _ = fs::rename(&temp_dir, &old_dir);
            return json_err(format!("No se pudo renombrar el proyecto: {err}")).into_response();
        }
    } else if let Err(err) = fs::rename(&old_dir, &new_dir) {
        return json_err(format!("No se pudo renombrar el proyecto: {err}")).into_response();
    }

    if state.runtime.get_shared_project() == old_name {
        state.runtime.set_shared_project(new_name.clone());
    }
    Json(json!({ "success": true, "name": new_name })).into_response()
}

async fn post_project_duplicate(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<ProjectNameBody>,
) -> Response {
    if is_guest {
        return json_err_status(StatusCode::FORBIDDEN, "Invitados no pueden duplicar proyectos")
            .into_response();
    }
    let proj = body.name.trim();
    if proj.is_empty() {
        return json_err_status(StatusCode::BAD_REQUEST, "Nombre de proyecto vacío").into_response();
    }
    let (src_dir, _) = match resolve_safe_project_path(&state.runtime.paths.projects_dir, proj, None) {
        Ok(res) => res,
        Err(err) => return json_err_status(status_for_core_error(&err), err.to_string()).into_response(),
    };
    if !src_dir.is_dir() {
        return json_err_status(StatusCode::NOT_FOUND, "Proyecto no encontrado").into_response();
    }

    let base_prefix: String = proj.chars().take(100).collect();
    let mut copy_name = format!("{base_prefix}_copia");
    let mut counter = 2usize;
    let dst_dir = loop {
        let Ok((candidate_dir, _)) =
            resolve_safe_project_path(&state.runtime.paths.projects_dir, &copy_name, None)
        else {
            return json_err_status(StatusCode::BAD_REQUEST, "Nombre de copia inválido");
        };
        if !candidate_dir.exists() {
            break candidate_dir;
        }
        copy_name = format!("{base_prefix}_copia_{counter}");
        counter += 1;
        if counter > 10_000 {
            return json_err("No se pudo generar un nombre único para la copia").into_response();
        }
    };

    let mut file_count = 0usize;
    let mut total_bytes = 0u64;
    if let Err(err) =
        copy_project_dir_recursive(&src_dir, &dst_dir, 0, &mut file_count, &mut total_bytes)
    {
        let _ = fs::remove_dir_all(&dst_dir);
        return json_err(format!("No se pudo duplicar el proyecto: {err}")).into_response();
    }
    Json(json!({ "success": true, "name": copy_name })).into_response()
}

async fn post_project_delete(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<ProjectNameBody>,
) -> Response {
    if is_guest {
        return json_err_status(StatusCode::FORBIDDEN, "Invitados no pueden eliminar proyectos")
            .into_response();
    }
    let proj = body.name.trim();
    if proj.is_empty() {
        return json_err_status(StatusCode::BAD_REQUEST, "Nombre de proyecto vacío").into_response();
    }
    let (proj_dir, _) = match resolve_safe_project_path(&state.runtime.paths.projects_dir, proj, None) {
        Ok(res) => res,
        Err(err) => return json_err_status(status_for_core_error(&err), err.to_string()).into_response(),
    };
    if !proj_dir.is_dir() {
        return json_err_status(StatusCode::NOT_FOUND, "Proyecto no encontrado").into_response();
    }
    if proj_dir == state.runtime.paths.projects_dir {
        return json_err_status(StatusCode::BAD_REQUEST, "Operación no permitida").into_response();
    }
    if let Err(err) = fs::remove_dir_all(&proj_dir) {
        return json_err(format!("No se pudo eliminar el proyecto: {err}")).into_response();
    }
    Json(json!({ "success": true })).into_response()
}

// -------------------------------------------------------------------------
// Home Dashboard Virtual Folders & Subfolders (host-only)
// -------------------------------------------------------------------------

#[derive(Deserialize)]
struct FolderPathBody {
    path: String,
}

#[derive(Deserialize)]
struct RenameFolderBody {
    path: String,
    new_name: String,
}

#[derive(Deserialize)]
struct MoveProjectFolderBody {
    name: String,
    folder: String,
}

fn normalize_virtual_folder_path(raw: &str) -> String {
    let mut parts: Vec<String> = Vec::new();
    let mut total_chars = 0usize;
    for seg in raw.replace('\\', "/").split('/') {
        if parts.len() >= MAX_VIRTUAL_FOLDER_DEPTH {
            break;
        }
        let s = seg.trim();
        if s.is_empty() || s == "." || s == ".." {
            continue;
        }
        // Keep clean display characters while avoiding control chars
        let cleaned: String = s
            .chars()
            .filter(|c| {
                !c.is_control()
                    && *c != ':'
                    && *c != '*'
                    && *c != '?'
                    && *c != '"'
                    && *c != '<'
                    && *c != '>'
                    && *c != '|'
            })
            .collect();
        let trimmed = cleaned.trim();
        if trimmed.is_empty() {
            continue;
        }
        let seg_chars = trimmed.chars().count();
        let added = seg_chars + usize::from(!parts.is_empty());
        if total_chars + added > MAX_VIRTUAL_FOLDER_CHARS {
            break;
        }
        total_chars += added;
        parts.push(trimmed.to_string());
    }
    parts.join("/")
}

fn expand_folder_ancestors(path: &str, out: &mut std::collections::BTreeSet<String>) {
    let norm = normalize_virtual_folder_path(path);
    if norm.is_empty() {
        return;
    }
    let mut acc = String::new();
    for seg in norm.split('/') {
        if !acc.is_empty() {
            acc.push('/');
        }
        acc.push_str(seg);
        out.insert(acc.clone());
    }
}

fn collect_all_project_folders(
    state: &AppState,
    details: &[natex_core::ProjectDetails],
) -> Vec<String> {
    let mut set = std::collections::BTreeSet::new();
    if let Ok(cfg) = state.runtime.config.read() {
        for f in &cfg.project_folders {
            expand_folder_ancestors(f, &mut set);
        }
    }
    for d in details {
        expand_folder_ancestors(&d.folder, &mut set);
    }
    set.into_iter().collect()
}

fn replace_folder_prefix(current: &str, old_prefix: &str, new_prefix: &str) -> Option<String> {
    if current == old_prefix {
        Some(new_prefix.to_string())
    } else if let Some(rest) = current.strip_prefix(&format!("{old_prefix}/")) {
        if new_prefix.is_empty() {
            Some(rest.to_string())
        } else {
            Some(format!("{new_prefix}/{rest}"))
        }
    } else {
        None
    }
}

fn save_runtime_config(state: &AppState) {
    if let Ok(cfg) = state.runtime.config.read() {
        let _ = natex_core::save_config(&state.runtime.paths.config_file, &cfg);
    }
}

async fn post_folder_create(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<FolderPathBody>,
) -> Response {
    if is_guest {
        return json_err_status(StatusCode::FORBIDDEN, "Invitados no pueden crear carpetas")
            .into_response();
    }
    let norm = normalize_virtual_folder_path(&body.path);
    if norm.is_empty() {
        return json_err_status(StatusCode::BAD_REQUEST, "Nombre de carpeta inválido").into_response();
    }

    let mut folders_set = std::collections::BTreeSet::new();
    if let Ok(mut cfg) = state.runtime.config.write() {
        for existing in &cfg.project_folders {
            expand_folder_ancestors(existing, &mut folders_set);
        }
        expand_folder_ancestors(&norm, &mut folders_set);
        cfg.project_folders = folders_set.iter().cloned().collect();
    }
    save_runtime_config(&state);

    let details = list_projects_details(&state.runtime.paths.projects_dir).unwrap_or_default();
    let folders = collect_all_project_folders(&state, &details);
    Json(json!({ "success": true, "path": norm, "folders": folders })).into_response()
}

async fn post_folder_rename(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<RenameFolderBody>,
) -> Response {
    if is_guest {
        return json_err_status(StatusCode::FORBIDDEN, "Invitados no pueden renombrar carpetas")
            .into_response();
    }
    let old_path = normalize_virtual_folder_path(&body.path);
    let new_seg = normalize_virtual_folder_path(&body.new_name)
        .replace('/', " ");
    let new_seg = new_seg.trim();
    if old_path.is_empty() || new_seg.is_empty() {
        return json_err_status(StatusCode::BAD_REQUEST, "Nombre de carpeta inválido").into_response();
    }
    let parent = old_path.rsplit_once('/').map(|(p, _)| p).unwrap_or("");
    let new_path = if parent.is_empty() {
        new_seg.to_string()
    } else {
        format!("{parent}/{new_seg}")
    };
    if new_path == old_path {
        let details = list_projects_details(&state.runtime.paths.projects_dir).unwrap_or_default();
        let folders = collect_all_project_folders(&state, &details);
        return Json(json!({ "success": true, "path": new_path, "folders": folders })).into_response();
    }

    // Update config.project_folders
    let mut folders_set = std::collections::BTreeSet::new();
    if let Ok(mut cfg) = state.runtime.config.write() {
        for f in &cfg.project_folders {
            let norm_f = normalize_virtual_folder_path(f);
            let updated = replace_folder_prefix(&norm_f, &old_path, &new_path).unwrap_or(norm_f);
            expand_folder_ancestors(&updated, &mut folders_set);
        }
        expand_folder_ancestors(&new_path, &mut folders_set);
        cfg.project_folders = folders_set.into_iter().collect();
    }
    save_runtime_config(&state);

    // Update matching projects' .natex.json
    let proj_names = list_projects(&state.runtime.paths.projects_dir).unwrap_or_default();
    for pname in proj_names {
        let pdir = state.runtime.paths.projects_dir.join(&pname);
        let mut meta = ProjectMeta::load(&pdir);
        let norm_f = normalize_virtual_folder_path(&meta.folder);
        if let Some(updated) = replace_folder_prefix(&norm_f, &old_path, &new_path) {
            meta.folder = updated;
            let _ = meta.save(&pdir);
        }
    }

    let details = list_projects_details(&state.runtime.paths.projects_dir).unwrap_or_default();
    let folders = collect_all_project_folders(&state, &details);
    Json(json!({ "success": true, "path": new_path, "folders": folders })).into_response()
}

async fn post_folder_delete(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<FolderPathBody>,
) -> Response {
    if is_guest {
        return json_err_status(StatusCode::FORBIDDEN, "Invitados no pueden eliminar carpetas")
            .into_response();
    }
    let old_path = normalize_virtual_folder_path(&body.path);
    if old_path.is_empty() {
        return json_err_status(StatusCode::BAD_REQUEST, "Ruta de carpeta inválida").into_response();
    }
    let parent = old_path.rsplit_once('/').map(|(p, _)| p).unwrap_or("");

    // Move projects & child folders safely up to parent (never deletes user files!)
    let mut folders_set = std::collections::BTreeSet::new();
    if let Ok(mut cfg) = state.runtime.config.write() {
        for f in &cfg.project_folders {
            let norm_f = normalize_virtual_folder_path(f);
            if norm_f == old_path {
                continue;
            }
            let updated = replace_folder_prefix(&norm_f, &old_path, parent).unwrap_or(norm_f);
            expand_folder_ancestors(&updated, &mut folders_set);
        }
        cfg.project_folders = folders_set.into_iter().collect();
    }
    save_runtime_config(&state);

    let proj_names = list_projects(&state.runtime.paths.projects_dir).unwrap_or_default();
    for pname in proj_names {
        let pdir = state.runtime.paths.projects_dir.join(&pname);
        let mut meta = ProjectMeta::load(&pdir);
        let norm_f = normalize_virtual_folder_path(&meta.folder);
        if let Some(updated) = replace_folder_prefix(&norm_f, &old_path, parent) {
            meta.folder = updated;
            let _ = meta.save(&pdir);
        }
    }

    let details = list_projects_details(&state.runtime.paths.projects_dir).unwrap_or_default();
    let folders = collect_all_project_folders(&state, &details);
    Json(json!({ "success": true, "parent": parent, "folders": folders })).into_response()
}

async fn post_project_move_folder(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Json(body): Json<MoveProjectFolderBody>,
) -> Response {
    if is_guest {
        return json_err_status(StatusCode::FORBIDDEN, "Invitados no pueden mover proyectos")
            .into_response();
    }
    let proj = body.name.trim();
    if proj.is_empty() {
        return json_err_status(StatusCode::BAD_REQUEST, "Nombre de proyecto vacío").into_response();
    }
    let (proj_dir, _) = match resolve_safe_project_path(&state.runtime.paths.projects_dir, proj, None) {
        Ok(res) => res,
        Err(err) => return json_err_status(status_for_core_error(&err), err.to_string()).into_response(),
    };
    if !proj_dir.is_dir() {
        return json_err_status(StatusCode::NOT_FOUND, "Proyecto no encontrado").into_response();
    }

    let target_folder = normalize_virtual_folder_path(&body.folder);
    let mut meta = ProjectMeta::load(&proj_dir);
    meta.folder = target_folder.clone();
    if let Err(err) = meta.save(&proj_dir) {
        return json_err(format!("No se pudo guardar .natex.json: {err}")).into_response();
    }

    if !target_folder.is_empty() {
        let mut folders_set = std::collections::BTreeSet::new();
        if let Ok(mut cfg) = state.runtime.config.write() {
            for f in &cfg.project_folders {
                expand_folder_ancestors(f, &mut folders_set);
            }
            expand_folder_ancestors(&target_folder, &mut folders_set);
            cfg.project_folders = folders_set.into_iter().collect();
        }
        save_runtime_config(&state);
    }

    let details = list_projects_details(&state.runtime.paths.projects_dir).unwrap_or_default();
    let folders = collect_all_project_folders(&state, &details);
    Json(json!({ "success": true, "folder": target_folder, "folders": folders })).into_response()
}

// ---------------------------------------------------------------------------
// Global Project Search & Multi-File Outline
// ---------------------------------------------------------------------------

const SEARCH_ALLOWED_EXTS: &[&str] = &["tex", "typ", "bib", "sty", "cls", "txt", "md", "csv"];
const SEARCH_MAX_MATCHES: usize = 200;
const SEARCH_MAX_FILE_BYTES: u64 = 5 * 1024 * 1024;
const SEARCH_MAX_LINE_CHARS: usize = 220;
const OUTLINE_MAX_DEPTH: usize = 8;
const OUTLINE_MAX_FILE_BYTES: u64 = 5 * 1024 * 1024;
const OUTLINE_MAX_ITEMS: usize = 2000;

#[derive(Deserialize)]
struct ProjectSearchQuery {
    name: Option<String>,
    q: Option<String>,
    case: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
struct SearchMatch {
    file: String,
    line: usize,
    col: usize,
    text: String,
}

fn trim_chars(s: &str, max_chars: usize) -> String {
    let mut chars = s.chars();
    let trimmed: String = chars.by_ref().take(max_chars).collect();
    if chars.next().is_some() {
        format!("{trimmed}…")
    } else {
        trimmed
    }
}

fn find_match_char_col(line: &str, needle: &str, lower_needle: &str, case_sensitive: bool) -> Option<usize> {
    if case_sensitive {
        line.find(needle).map(|byte_idx| line[..byte_idx].chars().count() + 1)
    } else {
        let lower_line = line.to_lowercase();
        let byte_idx = lower_line.find(lower_needle)?;
        Some(lower_line[..byte_idx].chars().count() + 1)
    }
}

fn search_project_files(
    proj_dir: &Path,
    query: &str,
    case_sensitive: bool,
) -> (Vec<SearchMatch>, usize, bool) {
    let mut matches = Vec::new();
    let mut total = 0usize;
    let mut truncated = false;

    if query.is_empty() {
        return (matches, total, truncated);
    }

    let lower_query = if case_sensitive {
        String::new()
    } else {
        query.to_lowercase()
    };

    let walker = WalkDir::new(proj_dir)
        .sort_by_file_name()
        .into_iter()
        .filter_entry(|entry| {
            if entry.depth() > 0 {
                let name = entry.file_name().to_string_lossy();
                if name.starts_with('.') {
                    return false;
                }
            }
            true
        });

    'outer: for entry in walker.filter_map(|e| e.ok()) {
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .unwrap_or_default();
        if !SEARCH_ALLOWED_EXTS.contains(&ext.as_str()) {
            continue;
        }
        if let Ok(meta) = fs::metadata(path) {
            if meta.len() > SEARCH_MAX_FILE_BYTES {
                continue;
            }
        }
        let Ok(content) = fs::read_to_string(path) else {
            continue;
        };
        let rel = path
            .strip_prefix(proj_dir)
            .unwrap_or(path)
            .to_string_lossy()
            .replace('\\', "/");

        for (idx, line) in content.lines().enumerate() {
            if let Some(col) = find_match_char_col(line, query, &lower_query, case_sensitive) {
                total += 1;
                if matches.len() < SEARCH_MAX_MATCHES {
                    matches.push(SearchMatch {
                        file: rel.clone(),
                        line: idx + 1,
                        col,
                        text: trim_chars(line.trim(), SEARCH_MAX_LINE_CHARS),
                    });
                } else {
                    truncated = true;
                }
                if total >= 10_000 {
                    truncated = true;
                    break 'outer;
                }
            }
        }
    }

    (matches, total, truncated)
}

async fn get_project_search(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Query(q): Query<ProjectSearchQuery>,
) -> Response {
    let proj = q
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }

    let query = q.q.unwrap_or_default();
    if query.trim().is_empty() {
        return Json(json!({
            "success": true,
            "query": "",
            "total": 0,
            "truncated": false,
            "matches": []
        }))
        .into_response();
    }
    if query.chars().count() > MAX_SEARCH_QUERY_CHARS {
        return json_err_status(
            StatusCode::BAD_REQUEST,
            "Consulta de búsqueda demasiado larga (máx. 200 caracteres)",
        );
    }

    let case_sensitive = matches!(q.case.as_deref(), Some("1") | Some("true"));
    let (proj_dir, _) = match resolve_safe_project_path(&state.runtime.paths.projects_dir, &proj, None) {
        Ok(res) => res,
        Err(err) => return json_err_status(status_for_core_error(&err), err.to_string()).into_response(),
    };
    if !proj_dir.is_dir() {
        return json_err_status(StatusCode::NOT_FOUND, "Proyecto no encontrado").into_response();
    }

    let query_clone = query.clone();
    let (matches, total, truncated) =
        tokio::task::spawn_blocking(move || search_project_files(&proj_dir, &query_clone, case_sensitive))
            .await
            .unwrap_or_default();

    Json(json!({
        "success": true,
        "query": query,
        "total": total,
        "truncated": truncated,
        "matches": matches
    }))
    .into_response()
}

#[derive(Deserialize)]
struct ProjectOutlineQuery {
    name: Option<String>,
    file: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct OutlineItem {
    pub level: usize,
    pub title: String,
    pub file: String,
    pub line: usize,
    pub kind: String,
}

fn strip_typst_comments_line(line: &str, in_block_comment: &mut bool) -> String {
    let bytes = line.as_bytes();
    let mut out = String::with_capacity(line.len());
    let mut i = 0usize;
    let mut in_string = false;
    let mut escaped = false;

    while i < bytes.len() {
        if *in_block_comment {
            if i + 1 < bytes.len() && bytes[i] == b'*' && bytes[i + 1] == b'/' {
                *in_block_comment = false;
                i += 2;
            } else {
                i += 1;
            }
            continue;
        }

        if in_string {
            let ch = line[i..].chars().next().unwrap();
            out.push(ch);
            if escaped {
                escaped = false;
            } else if ch == '\\' {
                escaped = true;
            } else if ch == '"' {
                in_string = false;
            }
            i += ch.len_utf8();
            continue;
        }

        if i + 1 < bytes.len() && bytes[i] == b'/' && bytes[i + 1] == b'/' {
            break;
        }
        if i + 1 < bytes.len() && bytes[i] == b'/' && bytes[i + 1] == b'*' {
            *in_block_comment = true;
            i += 2;
            continue;
        }

        let ch = line[i..].chars().next().unwrap();
        if ch == '"' {
            in_string = true;
        }
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn strip_tex_line_comment(line: &str) -> &str {
    let bytes = line.as_bytes();
    for i in 0..bytes.len() {
        if bytes[i] == b'%' {
            let mut backslashes = 0usize;
            let mut j = i;
            while j > 0 && bytes[j - 1] == b'\\' {
                backslashes += 1;
                j -= 1;
            }
            if backslashes % 2 == 0 {
                return &line[..i];
            }
        }
    }
    line
}

fn normalize_proj_rel(proj_dir: &Path, target: &Path) -> Option<String> {
    let canon_proj = fs::canonicalize(proj_dir).ok()?;
    let canon_target = fs::canonicalize(target).ok()?;
    if !canon_target.starts_with(&canon_proj) || !canon_target.is_file() {
        return None;
    }
    let rel = canon_target.strip_prefix(&canon_proj).ok()?;
    Some(rel.to_string_lossy().replace('\\', "/"))
}

fn resolve_include_file(
    proj_dir: &Path,
    base_dirs: &[&Path],
    raw_ref: &str,
    default_ext: &str,
) -> Option<(PathBuf, String)> {
    let trimmed = raw_ref.trim().trim_matches('"').trim_matches('\'');
    if trimmed.is_empty() {
        return None;
    }
    for base in base_dirs {
        let candidate = base.join(trimmed);
        if candidate.is_file() {
            if let Some(rel) = normalize_proj_rel(proj_dir, &candidate) {
                return Some((candidate, rel));
            }
        }
        if Path::new(trimmed).extension().is_none() {
            let with_ext = base.join(format!("{trimmed}.{default_ext}"));
            if with_ext.is_file() {
                if let Some(rel) = normalize_proj_rel(proj_dir, &with_ext) {
                    return Some((with_ext, rel));
                }
            }
        }
    }
    None
}

fn typst_heading_eq_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^(=+)\s+(.+)$").expect("valid typst heading regex"))
}

fn typst_heading_fn_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"^#heading\s*(?:\(([^)]*)\))?\s*\[([^\]]+)\]").expect("valid #heading regex")
    })
}

fn typst_level_opt_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"\blevel\s*:\s*(\d+)").expect("valid level regex"))
}

fn typst_include_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r#"#include\s+["']([^"']+)["']"#).expect("valid #include regex"))
}

fn latex_section_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"\\(part|chapter|section|subsection|subsubsection)\b")
            .expect("valid latex section regex")
    })
}

fn latex_include_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"\\(?:input|include)\s*\{([^}]+)\}").expect("valid latex include regex")
    })
}

fn latex_begin_verbatim_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"\\begin\{(verbatim\*?|lstlisting|minted|comment)\}")
            .expect("valid latex begin verbatim regex")
    })
}

/// Strips inline `\verb<delim>...<delim>`, `\verb*<delim>...<delim>`, and `\texttt{...}`
/// from a LaTeX line (after comment stripping) so literal examples never pollute the outline.
fn strip_tex_verb_and_texttt(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let chars: Vec<(usize, char)> = line.char_indices().collect();
    let mut idx = 0usize;

    while idx < chars.len() {
        let (byte_pos, ch) = chars[idx];
        if ch == '\\' {
            let rest = &line[byte_pos..];
            // Check \verb / \verb*
            if let Some(after_verb) = rest.strip_prefix("\\verb") {
                let mut verb_len = 5usize; // "\verb"
                let mut after = after_verb;
                if let Some(after_star) = after.strip_prefix('*') {
                    verb_len += 1;
                    after = after_star;
                }
                if let Some(delim) = after.chars().next() {
                    if !delim.is_ascii_alphabetic() {
                        // Consume \verb[*]<delim>...<delim>
                        let start_idx = idx + verb_len;
                        let mut end_idx = start_idx + 1;
                        while end_idx < chars.len() && chars[end_idx].1 != delim {
                            end_idx += 1;
                        }
                        if end_idx < chars.len() {
                            end_idx += 1; // consume closing delim
                        }
                        out.push(' ');
                        idx = end_idx;
                        continue;
                    }
                }
            }
            // Check \texttt{...}
            if let Some(after_tt) = rest.strip_prefix("\\texttt") {
                let next_ch = after_tt.chars().next();
                if !next_ch.is_some_and(|c| c.is_ascii_alphabetic()) {
                    let mut scan = idx + 7; // "\texttt"
                    while scan < chars.len() && chars[scan].1.is_ascii_whitespace() {
                        scan += 1;
                    }
                    if scan < chars.len() && chars[scan].1 == '{' {
                        let mut depth = 1usize;
                        scan += 1;
                        while scan < chars.len() && depth > 0 {
                            match chars[scan].1 {
                                '\\' if scan + 1 < chars.len() => {
                                    scan += 2;
                                    continue;
                                }
                                '{' => depth += 1,
                                '}' => depth -= 1,
                                _ => {}
                            }
                            scan += 1;
                        }
                        out.push(' ');
                        idx = scan;
                        continue;
                    }
                }
            }
        }
        out.push(ch);
        idx += 1;
    }

    out
}

/// Strips `verbatim`, `verbatim*`, `lstlisting`, `minted`, and `comment` environment spans
/// across lines, tracking active environment state in `in_verbatim_env`.
fn strip_tex_verbatim_env_line(line: &str, in_verbatim_env: &mut Option<String>) -> String {
    let begin_re = latex_begin_verbatim_re();
    let mut current = line;
    let mut out = String::new();

    loop {
        if let Some(active) = in_verbatim_env.clone() {
            let end_marker = format!("\\end{{{active}}}");
            if let Some(pos) = current.find(&end_marker) {
                current = &current[pos + end_marker.len()..];
                *in_verbatim_env = None;
                out.push(' ');
                continue;
            }
            return out;
        }

        if let Some(caps) = begin_re.captures(current) {
            let m = caps.get(0).unwrap();
            let env_name = caps[1].to_string();
            out.push_str(&current[..m.start()]);
            current = &current[m.end()..];
            *in_verbatim_env = Some(env_name);
            continue;
        }

        out.push_str(current);
        return out;
    }
}

fn parse_typst_outline_file(
    proj_dir: &Path,
    rel_file: &str,
    visited: &mut HashSet<PathBuf>,
    depth: usize,
    items: &mut Vec<OutlineItem>,
) {
    if depth > OUTLINE_MAX_DEPTH || items.len() >= OUTLINE_MAX_ITEMS {
        return;
    }
    let full_path = proj_dir.join(rel_file);
    let Ok(canon) = fs::canonicalize(&full_path) else {
        return;
    };
    let Ok(canon_proj) = fs::canonicalize(proj_dir) else {
        return;
    };
    if !canon.starts_with(&canon_proj) || !canon.is_file() {
        return;
    }
    if fs::metadata(&canon)
        .map(|m| m.len() > OUTLINE_MAX_FILE_BYTES)
        .unwrap_or(true)
    {
        return;
    }
    if !visited.insert(canon.clone()) {
        return;
    }

    let Ok(content) = fs::read_to_string(&canon) else {
        return;
    };
    let heading_eq_re = typst_heading_eq_re();
    let heading_fn_re = typst_heading_fn_re();
    let level_opt_re = typst_level_opt_re();
    let include_re = typst_include_re();

    let cur_parent = canon.parent().unwrap_or(proj_dir);
    let mut in_code_block = false;
    let mut in_block_comment = false;

    for (idx, raw_line) in content.lines().enumerate() {
        if items.len() >= OUTLINE_MAX_ITEMS {
            break;
        }
        if !in_block_comment && raw_line.trim_start().starts_with("```") {
            in_code_block = !in_code_block;
            continue;
        }
        if in_code_block {
            continue;
        }
        let cleaned = strip_typst_comments_line(raw_line, &mut in_block_comment);
        let trimmed = cleaned.trim();
        if trimmed.is_empty() {
            continue;
        }

        if let Some(caps) = heading_eq_re.captures(trimmed) {
            let level = caps[1].len();
            let title = caps[2].trim().to_string();
            if !title.is_empty() {
                items.push(OutlineItem {
                    level,
                    title,
                    file: rel_file.to_string(),
                    line: idx + 1,
                    kind: "heading".to_string(),
                });
            }
        } else if let Some(caps) = heading_fn_re.captures(trimmed) {
            let level = caps
                .get(1)
                .and_then(|opts| level_opt_re.captures(opts.as_str()))
                .and_then(|lc| lc[1].parse::<usize>().ok())
                .unwrap_or(1);
            let title = caps[2].trim().to_string();
            if !title.is_empty() {
                items.push(OutlineItem {
                    level,
                    title,
                    file: rel_file.to_string(),
                    line: idx + 1,
                    kind: "heading".to_string(),
                });
            }
        }

        for caps in include_re.captures_iter(trimmed) {
            if items.len() >= OUTLINE_MAX_ITEMS {
                break;
            }
            let raw_inc = &caps[1];
            if let Some((_, inc_rel)) = resolve_include_file(proj_dir, &[cur_parent], raw_inc, "typ")
            {
                parse_typst_outline_file(proj_dir, &inc_rel, visited, depth + 1, items);
            }
        }
    }
}

/// Public helper for parsing a Typst project outline starting at `root_file`.
pub fn parse_typst_outline(proj_dir: &Path, root_file: &str) -> Vec<OutlineItem> {
    let mut visited = HashSet::new();
    let mut items = Vec::new();
    parse_typst_outline_file(proj_dir, root_file, &mut visited, 0, &mut items);
    items
}

fn extract_tex_command_brace_arg(line: &str, cmd_end_byte: usize) -> Option<String> {
    let rest = &line[cmd_end_byte..];
    let bytes = rest.as_bytes();
    let mut i = 0usize;

    // Skip whitespace
    while i < bytes.len() && bytes[i].is_ascii_whitespace() {
        i += 1;
    }
    // Optional `*`
    if i < bytes.len() && bytes[i] == b'*' {
        i += 1;
    }
    while i < bytes.len() && bytes[i].is_ascii_whitespace() {
        i += 1;
    }
    // Optional `[short title]`
    if i < bytes.len() && bytes[i] == b'[' {
        let mut depth = 0usize;
        while i < bytes.len() {
            match bytes[i] {
                b'[' => depth += 1,
                b']' => {
                    depth = depth.saturating_sub(1);
                    if depth == 0 {
                        i += 1;
                        break;
                    }
                }
                _ => {}
            }
            i += 1;
        }
    }
    while i < bytes.len() && bytes[i].is_ascii_whitespace() {
        i += 1;
    }
    // Mandatory `{...}`
    if i >= bytes.len() || bytes[i] != b'{' {
        return None;
    }
    let content_start = i + 1;
    let mut depth = 1usize;
    i += 1;
    while i < bytes.len() {
        match bytes[i] {
            b'\\' if i + 1 < bytes.len() => {
                i += 2;
                continue;
            }
            b'{' => depth += 1,
            b'}' => {
                depth -= 1;
                if depth == 0 {
                    return Some(rest[content_start..i].trim().to_string());
                }
            }
            _ => {}
        }
        i += 1;
    }
    None
}

fn parse_latex_outline_file(
    proj_dir: &Path,
    root_parent: &Path,
    rel_file: &str,
    visited: &mut HashSet<PathBuf>,
    depth: usize,
    items: &mut Vec<OutlineItem>,
) {
    if depth > OUTLINE_MAX_DEPTH || items.len() >= OUTLINE_MAX_ITEMS {
        return;
    }
    let full_path = proj_dir.join(rel_file);
    let Ok(canon) = fs::canonicalize(&full_path) else {
        return;
    };
    let Ok(canon_proj) = fs::canonicalize(proj_dir) else {
        return;
    };
    if !canon.starts_with(&canon_proj) || !canon.is_file() {
        return;
    }
    if fs::metadata(&canon)
        .map(|m| m.len() > OUTLINE_MAX_FILE_BYTES)
        .unwrap_or(true)
    {
        return;
    }
    if !visited.insert(canon.clone()) {
        return;
    }

    let Ok(content) = fs::read_to_string(&canon) else {
        return;
    };
    let sec_re = latex_section_re();
    let inc_re = latex_include_re();
    let cur_parent = canon.parent().unwrap_or(proj_dir);
    let mut in_verbatim_env: Option<String> = None;

    for (idx, raw_line) in content.lines().enumerate() {
        if items.len() >= OUTLINE_MAX_ITEMS {
            break;
        }
        let no_comment = if in_verbatim_env.is_some() {
            raw_line
        } else {
            strip_tex_line_comment(raw_line)
        };
        let no_env = strip_tex_verbatim_env_line(no_comment, &mut in_verbatim_env);
        if no_env.trim().is_empty() {
            continue;
        }
        let line = strip_tex_verb_and_texttt(&no_env);
        if line.trim().is_empty() {
            continue;
        }

        for mat in sec_re.captures_iter(&line) {
            if items.len() >= OUTLINE_MAX_ITEMS {
                break;
            }
            let full_match = mat.get(0).unwrap();
            let cmd = &mat[1];
            if let Some(title) = extract_tex_command_brace_arg(&line, full_match.end()) {
                if !title.is_empty() {
                    let level = match cmd {
                        "part" => 0,
                        "chapter" => 1,
                        "section" => 1,
                        "subsection" => 2,
                        "subsubsection" => 3,
                        _ => 1,
                    };
                    items.push(OutlineItem {
                        level,
                        title,
                        file: rel_file.to_string(),
                        line: idx + 1,
                        kind: cmd.to_string(),
                    });
                }
            }
        }

        for caps in inc_re.captures_iter(&line) {
            if items.len() >= OUTLINE_MAX_ITEMS {
                break;
            }
            let raw_inc = &caps[1];
            let bases: Vec<&Path> = if root_parent == cur_parent {
                vec![root_parent]
            } else {
                vec![root_parent, cur_parent]
            };
            if let Some((_, inc_rel)) = resolve_include_file(proj_dir, &bases, raw_inc, "tex") {
                parse_latex_outline_file(proj_dir, root_parent, &inc_rel, visited, depth + 1, items);
            }
        }
    }
}

/// Public helper for parsing a LaTeX project outline starting at `root_file`.
pub fn parse_latex_outline(proj_dir: &Path, root_file: &str) -> Vec<OutlineItem> {
    let mut visited = HashSet::new();
    let mut items = Vec::new();
    let root_full = proj_dir.join(root_file);
    let root_canon = fs::canonicalize(&root_full).unwrap_or(root_full);
    let root_parent = root_canon.parent().unwrap_or(proj_dir).to_path_buf();
    parse_latex_outline_file(proj_dir, &root_parent, root_file, &mut visited, 0, &mut items);

    let has_chapter = items.iter().any(|item| item.kind == "chapter");
    if has_chapter {
        for item in &mut items {
            match item.kind.as_str() {
                "section" => item.level = 2,
                "subsection" => item.level = 3,
                "subsubsection" => item.level = 4,
                _ => {}
            }
        }
    }

    items
}

fn determine_outline_root(proj_dir: &Path, requested_file: Option<&str>) -> String {
    let meta = ProjectMeta::load(proj_dir);
    let req = requested_file
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.replace('\\', "/"));

    if let Some(ref rel) = req {
        let lower = rel.to_ascii_lowercase();
        let candidate = proj_dir.join(rel);
        if lower.ends_with(".typ") && candidate.is_file() {
            return rel.clone();
        }
        if lower.ends_with(".tex") && candidate.is_file() {
            let content = fs::read_to_string(&candidate).unwrap_or_default();
            return detect_compile_target(proj_dir, rel, &content);
        }
    }

    match meta.engine {
        EngineKind::Typst => {
            if proj_dir.join("main.typ").is_file() {
                "main.typ".to_string()
            } else if proj_dir.join("main.tex").is_file() {
                "main.tex".to_string()
            } else {
                req.unwrap_or_else(|| "main.typ".to_string())
            }
        }
        EngineKind::Latex => {
            if proj_dir.join("main.tex").is_file() {
                "main.tex".to_string()
            } else if proj_dir.join("main.typ").is_file() {
                "main.typ".to_string()
            } else {
                req.unwrap_or_else(|| "main.tex".to_string())
            }
        }
    }
}

async fn get_project_outline(
    State(state): State<AppState>,
    Extension(IsGuest(is_guest)): Extension<IsGuest>,
    Query(q): Query<ProjectOutlineQuery>,
) -> Response {
    let proj = q
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }

    let (proj_dir, _) = match resolve_safe_project_path(&state.runtime.paths.projects_dir, &proj, None) {
        Ok(res) => res,
        Err(err) => return json_err_status(status_for_core_error(&err), err.to_string()).into_response(),
    };
    if !proj_dir.is_dir() {
        return json_err_status(StatusCode::NOT_FOUND, "Proyecto no encontrado").into_response();
    }

    let req_file = q.file.as_deref().map(str::trim).filter(|s| !s.is_empty());
    if let Some(f) = req_file {
        if is_hidden_project_meta_path(f) {
            return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado al archivo")
                .into_response();
        }
        if let Err(err) =
            resolve_safe_project_path(&state.runtime.paths.projects_dir, &proj, Some(f))
        {
            return json_err_status(status_for_core_error(&err), err.to_string()).into_response();
        }
    }

    let req_file_owned = req_file.map(str::to_string);
    let (root_file, items) = tokio::task::spawn_blocking(move || {
        let root = determine_outline_root(&proj_dir, req_file_owned.as_deref());
        let parsed = if root.to_ascii_lowercase().ends_with(".typ") {
            parse_typst_outline(&proj_dir, &root)
        } else {
            parse_latex_outline(&proj_dir, &root)
        };
        (root, parsed)
    })
    .await
    .unwrap_or_default();

    Json(json!({
        "success": true,
        "root_file": root_file,
        "items": items
    }))
    .into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("natex_routes_test_{label}_{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn test_parse_typst_outline() {
        let dir = make_temp_dir("typst_outline");
        fs::create_dir_all(dir.join("sections")).unwrap();
        fs::write(
            dir.join("main.typ"),
            r#"
// = Ignored comment heading
/*
= Block commented heading
*/
```typst
= Code block heading
```
= Intro
#include "sections/ch1.typ"
#heading(level: 2)[Appendix]
"#,
        )
        .unwrap();
        fs::write(
            dir.join("sections/ch1.typ"),
            "== Background\n=== Details\n#include \"../main.typ\"\n",
        )
        .unwrap();

        let items = parse_typst_outline(&dir, "main.typ");
        let summary: Vec<(usize, &str, &str)> = items
            .iter()
            .map(|i| (i.level, i.title.as_str(), i.file.as_str()))
            .collect();
        assert_eq!(
            summary,
            vec![
                (1, "Intro", "main.typ"),
                (2, "Background", "sections/ch1.typ"),
                (3, "Details", "sections/ch1.typ"),
                (2, "Appendix", "main.typ"),
            ]
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_parse_latex_outline() {
        let dir = make_temp_dir("latex_outline");
        fs::create_dir_all(dir.join("chapters")).unwrap();
        fs::write(
            dir.join("main.tex"),
            r#"
\documentclass{book}
\begin{document}
\part{First Part}
% \chapter{Commented Out}
\input{chapters/ch1}
\section*{Conclusion}
\end{document}
"#,
        )
        .unwrap();
        fs::write(
            dir.join("chapters/ch1.tex"),
            r#"
\chapter{Introduction}
\section[Short]{Long \LaTeX{} Title}
\subsection{Subtopic}
\subsubsection{Deep}
\input{../main}
"#,
        )
        .unwrap();

        let items = parse_latex_outline(&dir, "main.tex");
        let summary: Vec<(usize, &str, &str, &str)> = items
            .iter()
            .map(|i| (i.level, i.kind.as_str(), i.title.as_str(), i.file.as_str()))
            .collect();
        assert_eq!(
            summary,
            vec![
                (0, "part", "First Part", "main.tex"),
                (1, "chapter", "Introduction", "chapters/ch1.tex"),
                (2, "section", r"Long \LaTeX{} Title", "chapters/ch1.tex"),
                (3, "subsection", "Subtopic", "chapters/ch1.tex"),
                (4, "subsubsection", "Deep", "chapters/ch1.tex"),
                (2, "section", "Conclusion", "main.tex"),
            ]
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_latex_outline_ignores_verbatim_and_verb() {
        let dir = make_temp_dir("latex_outline_verbatim");
        fs::write(
            dir.join("main.tex"),
            r#"
\documentclass{article}
\begin{document}
\section{Real One}
Inline \verb|\section{Fake Verb}| and \verb*+\subsection{Fake Verb Star}+ here.
Monospace \texttt{\section{Fake Texttt}} here.
\begin{verbatim}
\section{Fake Verbatim}
\end{verbatim}
\begin{verbatim*}
\subsection{Fake Verbatim Star}
\end{verbatim*}
\begin{lstlisting}
\subsubsection{Fake Listing}
\end{lstlisting}
\begin{minted}{latex}
\section{Fake Minted}
\end{minted}
\begin{comment}
\section{Fake Comment Env}
\end{comment}
\subsection{Real Two}
\end{document}
"#,
        )
        .unwrap();

        let items = parse_latex_outline(&dir, "main.tex");
        let summary: Vec<(usize, &str, &str)> = items
            .iter()
            .map(|i| (i.level, i.kind.as_str(), i.title.as_str()))
            .collect();
        assert_eq!(
            summary,
            vec![(1, "section", "Real One"), (2, "subsection", "Real Two"),]
        );

        let _ = fs::remove_dir_all(&dir);
    }
}
