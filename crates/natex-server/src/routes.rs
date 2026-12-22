//! Axum HTTP router and REST API handlers for NaTexR.

use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::{Duration, UNIX_EPOCH};

use axum::body::Body;
use axum::extract::{DefaultBodyLimit, Path as AxumPath, Query, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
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
use natex_latex::{detect_available_engines, forward_search, inverse_search};
use natex_typst::{compile_typst, resolve_typst_exe};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::{ai, tunnel, updater};

const NO_CACHE_VALUE: &str = "no-cache, no-store, must-revalidate";

/// Shared application state passed to all Axum handlers.
#[derive(Clone)]
pub struct AppState {
    pub runtime: RuntimeState,
    pub http_client: reqwest::Client,
}

impl AppState {
    pub fn new(runtime: RuntimeState) -> Self {
        Self {
            runtime,
            http_client: reqwest::Client::new(),
        }
    }
}

/// Builds the complete Axum router matching NaTex v1.3.1 + Typst/Engine endpoints.
pub fn build_router(state: AppState) -> Router {
    Router::new()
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
        .route("/api/engines", get(get_engines))
        .route("/api/project/file/create", post(post_file_create))
        .route("/api/project/file/delete", post(post_file_delete))
        .route("/api/project/file/rename", post(post_file_rename))
        .route("/api/project/file/move", post(post_file_move))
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
        .layer(DefaultBodyLimit::max(64 * 1024 * 1024))
        .with_state(state)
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

/// Returns `true` when the request comes from an external guest via Cloudflare Tunnel or reverse proxy.
pub fn is_external_guest(headers: &HeaderMap) -> bool {
    for name in ["cf-connecting-ip", "cf-ray", "x-forwarded-for"] {
        if let Some(val) = headers.get(name).and_then(|v| v.to_str().ok()) {
            if !val.trim().is_empty() {
                return true;
            }
        }
    }

    let host = headers
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
        .map(extract_host_name)
        .unwrap_or_default();

    host != "localhost" && host != "127.0.0.1" && host != "::1"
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

fn is_allowed_local_url(target: &str) -> bool {
    for prefix in ["http://localhost", "http://127.0.0.1"] {
        if let Some(rest) = target.strip_prefix(prefix) {
            if rest.is_empty()
                || rest.starts_with(':')
                || rest.starts_with('/')
                || rest.starts_with('?')
                || rest.starts_with('#')
            {
                return true;
            }
        }
    }
    false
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
struct IndexQuery {
    p: Option<String>,
}

async fn serve_index(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<IndexQuery>,
) -> Response {
    if is_external_guest(&headers) {
        let shared = state.runtime.get_shared_project();
        if q.p.as_deref() != Some(shared.as_str()) {
            let target = format!("/?p={}", percent_encode(&shared));
            return Redirect::to(&target).into_response();
        }
    }

    let path = state.runtime.paths.static_dir.join("index.html");
    serve_file_from_disk(&path, "text/html; charset=utf-8", None)
}

async fn serve_voice(State(state): State<AppState>) -> Response {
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
    if !full.is_file() {
        return (StatusCode::NOT_FOUND, "Archivo no encontrado").into_response();
    }
    let mime = mime_guess::from_path(&full)
        .first_or_octet_stream()
        .essence_str()
        .to_string();
    serve_file_from_disk(&full, &mime, None)
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

async fn get_projects(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if is_external_guest(&headers) {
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

async fn get_projects_details(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let is_guest = is_external_guest(&headers);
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

    Json(json!({ "projects": details, "current": current })).into_response()
}

#[derive(Deserialize)]
struct LoadProjectQuery {
    name: Option<String>,
    file: Option<String>,
}

async fn get_project_load(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<LoadProjectQuery>,
) -> Response {
    let is_guest = is_external_guest(&headers);
    let proj = q
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado al proyecto").into_response();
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
    headers: HeaderMap,
    Query(q): Query<CheckUpdateQuery>,
) -> Response {
    let is_guest = is_external_guest(&headers);
    let proj = q
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return (StatusCode::FORBIDDEN, "Acceso denegado").into_response();
    }

    let since = q.since.unwrap_or(0.0);
    let req_file = q.file.as_deref().unwrap_or("main.tex");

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
    headers: HeaderMap,
    Json(body): Json<SaveProjectBody>,
) -> Response {
    let is_guest = is_external_guest(&headers);
    let proj = body
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado a este proyecto");
    }

    let req_file = body.file.as_deref().unwrap_or("");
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
    headers: HeaderMap,
    Json(body): Json<CreateProjectBody>,
) -> Response {
    if is_external_guest(&headers) {
        return json_err_status(
            StatusCode::FORBIDDEN,
            "Invitados no tienen permiso para crear proyectos",
        );
    }

    let name = body.name.as_deref().unwrap_or("");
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
}

async fn post_project_compile(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<CompileBody>,
) -> Response {
    let is_guest = is_external_guest(&headers);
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

    let meta = ProjectMeta::load(&proj_dir);
    let req_file = body
        .file
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| meta.engine.main_file())
        .to_string();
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

    let res = tokio::task::spawn_blocking(move || {
        natex_latex::compile_latex_with_options(
            &paths,
            &dir_clone,
            &req_clone,
            &code_clone,
            preferred,
            !is_guest,
        )
    })
    .await
    .unwrap_or_else(|e| natex_latex::CompileResult {
        success: false,
        log: format!("Error interno al compilar LaTeX: {e}"),
        ..Default::default()
    });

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
    headers: HeaderMap,
    Json(body): Json<CompileBody>,
) -> Response {
    let is_guest = is_external_guest(&headers);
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

    let req_file = body
        .file
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "main.typ".to_string());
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
    headers: HeaderMap,
    Query(q): Query<ProjectNameQuery>,
) -> Response {
    let is_guest = is_external_guest(&headers);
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
    headers: HeaderMap,
    Json(body): Json<SetEngineBody>,
) -> Response {
    let is_guest = is_external_guest(&headers);
    let proj = body
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado");
    }

    let (proj_dir, _) = match resolve_safe_project_path(&state.runtime.paths.projects_dir, &proj, None) {
        Ok(res) => res,
        Err(err) => return json_err_status(status_for_core_error(&err), err.to_string()),
    };

    let mut meta = ProjectMeta::load(&proj_dir);
    if let Some(engine) = body.engine {
        meta.engine = engine;
    }
    if let Some(compiler) = body.latex_compiler.or(body.compiler) {
        meta.latex_compiler = compiler;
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
    headers: HeaderMap,
    Json(body): Json<ProjectTagsBody>,
) -> Response {
    if is_external_guest(&headers) {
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

async fn get_engines(State(state): State<AppState>) -> Response {
    let compiler_dir = state.runtime.paths.compiler_dir.clone();
    let (latex, typst_path) = tokio::task::spawn_blocking(move || {
        let latex = detect_available_engines(&compiler_dir);
        let typst = resolve_typst_exe(&compiler_dir);
        (latex, typst)
    })
    .await
    .unwrap_or_default();

    Json(json!({
        "success": true,
        "latex": {
            "any": latex.has_any_engine(),
            "tectonic": latex.tectonic.is_some(),
            "pdflatex": latex.pdflatex.is_some(),
            "xelatex": latex.xelatex.is_some(),
            "lualatex": latex.lualatex.is_some(),
            "latexmk": latex.latexmk.is_some(),
            "biber": latex.biber.is_some(),
            "makeindex": latex.makeindex.is_some(),
        },
        "typst": {
            "available": typst_path.is_some(),
            "path": typst_path.map(|p| p.to_string_lossy().into_owned())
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
    headers: HeaderMap,
    Json(body): Json<FileCreateBody>,
) -> Response {
    let is_guest = is_external_guest(&headers);
    let proj = body
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado");
    }

    let filename = body.filename.as_deref().unwrap_or("").trim();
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
    headers: HeaderMap,
    Json(body): Json<FileDeleteBody>,
) -> Response {
    let is_guest = is_external_guest(&headers);
    let proj = body
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado");
    }

    let filename = body.filename.as_deref().unwrap_or("").trim();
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
    headers: HeaderMap,
    Json(body): Json<FileRenameBody>,
) -> Response {
    let is_guest = is_external_guest(&headers);
    let proj = body
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado");
    }

    let old_name = body.old_filename.as_deref().unwrap_or("").trim();
    let new_name = body.new_filename.as_deref().unwrap_or("").trim();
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
    headers: HeaderMap,
    Json(body): Json<FileMoveBody>,
) -> Response {
    let is_guest = is_external_guest(&headers);
    let proj = body
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado");
    }

    let src = body.src.as_deref().unwrap_or("").trim();
    let dest = body.dest_folder.as_deref().unwrap_or("").trim();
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
    headers: HeaderMap,
    Json(body): Json<SnapshotBody>,
) -> Response {
    let is_guest = is_external_guest(&headers);
    let proj = body
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado");
    }

    let (proj_dir, _) = match resolve_safe_project_path(&state.runtime.paths.projects_dir, &proj, None) {
        Ok(res) => res,
        Err(_) => return json_err("Proyecto inválido").into_response(),
    };

    let req_file = body
        .file
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("main.tex");
    let code = body.code.as_deref().unwrap_or("");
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
    headers: HeaderMap,
    Query(q): Query<HistoryQuery>,
) -> Response {
    let is_guest = is_external_guest(&headers);
    let proj = q
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }

    let (proj_dir, _) = match resolve_safe_project_path(&state.runtime.paths.projects_dir, &proj, None) {
        Ok(res) if res.0.is_dir() => res,
        _ => return Json(json!({ "success": false, "snapshots": [] })).into_response(),
    };

    let req_file = q.file.as_deref().unwrap_or("main.tex");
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
    headers: HeaderMap,
    Query(q): Query<HistoryContentQuery>,
) -> Response {
    let is_guest = is_external_guest(&headers);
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
    headers: HeaderMap,
    Query(q): Query<AssetQuery>,
) -> Response {
    let is_guest = is_external_guest(&headers);
    let proj = q
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return (StatusCode::FORBIDDEN, "Acceso denegado a recursos").into_response();
    }

    let req_asset = q.file.as_deref().unwrap_or("");
    let Ok((_, Some(asset_path))) =
        resolve_safe_project_path(&state.runtime.paths.projects_dir, &proj, Some(req_asset))
    else {
        return (StatusCode::NOT_FOUND, "Recurso no encontrado").into_response();
    };

    if !asset_path.is_file() {
        return (StatusCode::NOT_FOUND, "Recurso no encontrado").into_response();
    }

    let mime = mime_guess::from_path(&asset_path)
        .first_or_octet_stream()
        .essence_str()
        .to_string();
    serve_file_from_disk(&asset_path, &mime, None)
}

#[derive(Deserialize)]
struct UploadBase64Body {
    project: Option<String>,
    filename: Option<String>,
    data: Option<String>,
}

async fn post_upload_base64(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<UploadBase64Body>,
) -> Response {
    let is_guest = is_external_guest(&headers);
    let proj = body
        .project
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado a este proyecto");
    }

    let filename = body.filename.as_deref().unwrap_or("imagen.png");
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
    headers: HeaderMap,
    Json(body): Json<AssetDeleteBody>,
) -> Response {
    let is_guest = is_external_guest(&headers);
    let proj = body
        .project
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado a este proyecto");
    }

    let req_asset = body.filename.as_deref().unwrap_or("").trim();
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
    headers: HeaderMap,
    Json(body): Json<AssetRenameBody>,
) -> Response {
    let is_guest = is_external_guest(&headers);
    let proj = body
        .project
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| state.runtime.get_shared_project());

    if guest_project_forbidden(is_guest, &state.runtime, &proj) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado a este proyecto");
    }

    let old_rel = body.old_name.as_deref().unwrap_or("");
    let new_base = body.new_name.as_deref().unwrap_or("");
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
    headers: HeaderMap,
    Query(q): Query<DownloadTexQuery>,
) -> Response {
    let is_guest = is_external_guest(&headers);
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
    headers: HeaderMap,
    Query(q): Query<ProjectNameQuery>,
) -> Response {
    let is_guest = is_external_guest(&headers);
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
    headers: HeaderMap,
    Json(body): Json<ImportZipBody>,
) -> Response {
    if is_external_guest(&headers) {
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
    headers: HeaderMap,
    Query(q): Query<PdfQuery>,
) -> Response {
    let is_guest = is_external_guest(&headers);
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

async fn get_gallery_all(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let target_projects = if is_external_guest(&headers) {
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

async fn get_templates(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let is_guest = is_external_guest(&headers);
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
    headers: HeaderMap,
    Json(body): Json<ApplyTemplateBody>,
) -> Response {
    let is_guest = is_external_guest(&headers);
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
    headers: HeaderMap,
    Json(body): Json<SaveTemplateBody>,
) -> Response {
    if is_external_guest(&headers) {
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
    headers: HeaderMap,
    Query(q): Query<SynctexForwardQuery>,
) -> Response {
    let is_guest = is_external_guest(&headers);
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
    headers: HeaderMap,
    Query(q): Query<SynctexInverseQuery>,
) -> Response {
    let is_guest = is_external_guest(&headers);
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

async fn get_config(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let is_guest = is_external_guest(&headers);
    let cfg = state
        .runtime
        .config
        .read()
        .map(|c| c.clone())
        .unwrap_or_default();

    if is_guest {
        return Json(json!({
            "ai_provider": cfg.ai_provider,
            "theme": cfg.theme,
            "custom_color": cfg.custom_color,
            "language": cfg.language,
            "auto_check_updates": false,
            "word_wrap": cfg.word_wrap,
            "theme_effects": cfg.theme_effects,
            "theme_effects_frequency": cfg.theme_effects_frequency,
            "is_guest": true
        }))
        .into_response();
    }

    Json(json!({
        "ai_provider": cfg.ai_provider,
        "gemini_api_key": cfg.gemini_api_key,
        "openai_api_key": cfg.openai_api_key,
        "claude_api_key": cfg.claude_api_key,
        "nvidia_api_key": cfg.nvidia_api_key,
        "ai_model": cfg.ai_model,
        "custom_api_url": cfg.custom_api_url,
        "custom_api_key": cfg.custom_api_key,
        "theme": cfg.theme,
        "custom_color": cfg.custom_color,
        "language": cfg.language,
        "auto_check_updates": cfg.auto_check_updates,
        "word_wrap": cfg.word_wrap,
        "theme_effects": cfg.theme_effects,
        "theme_effects_frequency": cfg.theme_effects_frequency,
        "is_guest": false
    }))
    .into_response()
}

async fn post_config(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(data): Json<Value>,
) -> Response {
    if is_external_guest(&headers) {
        return (StatusCode::FORBIDDEN, "Ajustes no accesibles para invitados").into_response();
    }

    {
        let Ok(mut cfg) = state.runtime.config.write() else {
            return json_err("Error interno al actualizar configuración").into_response();
        };

        if let Some(v) = data.get("ai_provider").and_then(Value::as_str) {
            cfg.ai_provider = v.to_string();
        }
        if let Some(v) = data.get("gemini_api_key").and_then(Value::as_str) {
            cfg.gemini_api_key = v.to_string();
        }
        if let Some(v) = data.get("openai_api_key").and_then(Value::as_str) {
            cfg.openai_api_key = v.to_string();
        }
        if let Some(v) = data.get("claude_api_key").and_then(Value::as_str) {
            cfg.claude_api_key = v.to_string();
        }
        if let Some(v) = data.get("nvidia_api_key").and_then(Value::as_str) {
            cfg.nvidia_api_key = v.to_string();
        }
        if let Some(v) = data.get("ai_model").and_then(Value::as_str) {
            cfg.ai_model = v.to_string();
        }
        if let Some(v) = data.get("custom_api_url").and_then(Value::as_str) {
            cfg.custom_api_url = v.to_string();
        }
        if let Some(v) = data.get("custom_api_key").and_then(Value::as_str) {
            cfg.custom_api_key = v.to_string();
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
            cfg.theme_effects_frequency = (v as u32).clamp(20, 200);
        } else if let Some(v) = data
            .get("theme_effects_frequency")
            .and_then(Value::as_str)
            .and_then(|s| s.parse::<u32>().ok())
        {
            cfg.theme_effects_frequency = v.clamp(20, 200);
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
    headers: HeaderMap,
    Json(body): Json<AiChatBody>,
) -> Response {
    if is_external_guest(&headers) {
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

async fn get_voice_status(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let is_guest = is_external_guest(&headers);
    let (has_gemini_key, current_project) = state
        .runtime
        .config
        .read()
        .map(|c| (!c.gemini_api_key.trim().is_empty(), c.last_project.clone()))
        .unwrap_or((false, "Mi_Primer_Documento".to_string()));
    let tunnel_url = state
        .runtime
        .tunnel_url
        .read()
        .ok()
        .and_then(|g| g.clone());

    Json(json!({
        "has_gemini_key": if is_guest { false } else { has_gemini_key },
        "tunnel_url": tunnel_url,
        "local_ip": if is_guest { "".to_string() } else { get_local_ip() },
        "port": state.runtime.port,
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
    headers: HeaderMap,
    Json(body): Json<VoiceProcessBody>,
) -> Response {
    let is_guest = is_external_guest(&headers);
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
    headers: HeaderMap,
    Query(q): Query<TunnelQuery>,
) -> Response {
    if is_external_guest(&headers) {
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

async fn get_tunnel_status(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if is_external_guest(&headers) {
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
    headers: HeaderMap,
    Query(q): Query<TunnelQuery>,
) -> Response {
    if is_external_guest(&headers) {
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

async fn get_system_heartbeat(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let is_guest = is_external_guest(&headers);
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

async fn post_system_goodbye(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if is_external_guest(&headers) {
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
    headers: HeaderMap,
    Json(body): Json<PopoutPreviewBody>,
) -> Response {
    if is_external_guest(&headers) {
        return json_err_status(StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }
    let name = body.name.unwrap_or_default();
    let file = body.file.unwrap_or_else(|| "main.tex".to_string());
    let theme = body.theme.unwrap_or_else(|| "fox".to_string());
    let url = format!(
        "http://localhost:{}/preview.html?name={}&file={}&theme={}",
        state.runtime.port,
        percent_encode(name.trim()),
        percent_encode(file.trim()),
        percent_encode(theme.trim()),
    );
    let opened = crate::window::open_preview_window(url.clone());
    Json(json!({ "success": true, "opened_native": opened, "url": url })).into_response()
}

async fn post_system_close_preview(headers: HeaderMap) -> Response {
    if is_external_guest(&headers) {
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
    headers: HeaderMap,
    Query(q): Query<FocusQuery>,
) -> Response {
    if is_external_guest(&headers) {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }

    let project = q
        .project
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let focused = crate::window::focus_native_window(project);

    let mut resp = Json(json!({ "success": true, "app": "NaTexR", "focused": focused })).into_response();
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
    headers: HeaderMap,
    Query(q): Query<OpenBrowserQuery>,
) -> Response {
    if is_external_guest(&headers) {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }

    let target = q.path.as_deref().unwrap_or("");
    let full_url = if target.starts_with('/') && !target.starts_with("//") {
        format!("http://localhost:{}{}", state.runtime.port, target)
    } else if is_allowed_local_url(target) || target.starts_with("https://github.com/NachoFari/") {
        target.to_string()
    } else {
        return (StatusCode::FORBIDDEN, "URL externa no permitida").into_response();
    };

    tokio::task::spawn_blocking(move || {
        let _ = open::that(&full_url);
    });

    Json(json!({ "success": true })).into_response()
}

async fn get_system_check_update(State(state): State<AppState>) -> Response {
    let res = updater::check_github_update(&state.http_client, &state.runtime.paths.base_dir).await;
    Json(res).into_response()
}

async fn post_system_apply_update(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if is_external_guest(&headers) {
        return (StatusCode::FORBIDDEN, "Acceso no autorizado").into_response();
    }

    match updater::apply_git_update(&state.runtime.paths.base_dir).await {
        Ok(msg) => Json(json!({ "success": true, "message": msg })).into_response(),
        Err(err) => json_err(err).into_response(),
    }
}
