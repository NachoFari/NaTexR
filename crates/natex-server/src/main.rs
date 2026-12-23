//! NaTexR Desktop & Web Server entrypoint.

#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

mod ai;
mod job_object;
mod routes;
mod tunnel;
mod updater;
mod window;

use std::fs;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use natex_core::{
    find_available_port, load_config, save_config, AppPaths, EngineKind, LatexCompiler, ProjectMeta,
    RuntimeState,
};
use regex::Regex;
use tokio::net::TcpListener;
use tracing::{info, warn};

fn generate_host_token() -> String {
    if let Ok(val) = std::env::var("NATEX_HOST_TOKEN") {
        let trimmed = val.trim();
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    use rand::rngs::OsRng;
    use rand::RngCore;
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn main() {
    tracing_subscriber::fmt::init();
    job_object::init_kill_on_close_job();

    let (ready_tx, ready_rx) =
        std::sync::mpsc::channel::<Option<(String, String, Arc<RuntimeState>)>>();

    let server_thread = std::thread::spawn(move || {
        let rt = tokio::runtime::Builder::new_multi_thread()
            .enable_all()
            .build()
            .expect("Failed to initialize Tokio runtime");

        rt.block_on(async move {
            let paths = AppPaths::resolve();
            let _ = fs::create_dir_all(&paths.projects_dir);

            let cli_arg = std::env::args().nth(1);
            let port = find_available_port(5000, 50);

            // Single-instance focus check BEFORE importing any CLI path, verifying the responder is actually NaTexR.
            if port != 5000 {
                let client = reqwest::Client::new();
                let focus_url = "http://127.0.0.1:5000/api/system/focus";
                if let Ok(resp) = client
                    .get(focus_url)
                    .timeout(Duration::from_millis(1500))
                    .send()
                    .await
                {
                    if resp.status().is_success() {
                        let has_header = resp
                            .headers()
                            .get("x-natexr-instance")
                            .and_then(|v| v.to_str().ok())
                            .map(|v| v.trim() == "1")
                            .unwrap_or(false);
                        let is_natex = if has_header {
                            true
                        } else {
                            resp.json::<serde_json::Value>()
                                .await
                                .ok()
                                .and_then(|v| {
                                    v.get("app")
                                        .and_then(|a| a.as_str())
                                        .map(|s| s == "NaTexR")
                                })
                                .unwrap_or(false)
                        };
                        if is_natex {
                            info!("Instancia activa detectada en puerto 5000. Enfocando ventana existente...");
                            let _ = ready_tx.send(None);
                            return;
                        }
                    }
                }
            }

            let cli_proj = cli_arg
                .as_deref()
                .and_then(|arg| import_cli_path(&paths, arg));

            let runtime = RuntimeState::new(paths.clone(), port);
            if let Some(ref proj) = cli_proj {
                runtime.set_shared_project(proj.clone());
            }

            let host_token = generate_host_token();
            let addr: SocketAddr = ([127, 0, 0, 1], port).into();
            let listener = match TcpListener::bind(addr).await {
                Ok(l) => l,
                Err(err) => {
                    eprintln!("[NaTexR] Error al vincular puerto {port}: {err}");
                    let _ = ready_tx.send(None);
                    std::process::exit(1);
                }
            };

            let app_state = routes::AppState::new(runtime.clone(), host_token.clone());
            let router = routes::build_router(app_state);

            let url = format!("http://127.0.0.1:{port}/__natex_init?t={host_token}");
            info!("NaTexR servidor activo en http://127.0.0.1:{port}");

            let _ = ready_tx.send(Some((url, host_token, Arc::new(runtime.clone()))));

            // Heartbeat watchdog: shuts down cleanly if no host heartbeat is received for >20s
            // after an initial 25s startup grace period (can be disabled via NATEX_NO_WATCHDOG).
            if std::env::var_os("NATEX_NO_WATCHDOG").is_none() {
                let watchdog_runtime = runtime.clone();
                tokio::spawn(async move {
                    tokio::time::sleep(Duration::from_secs(25)).await;
                    loop {
                        tokio::time::sleep(Duration::from_secs(2)).await;
                        if watchdog_runtime.heartbeat_elapsed() > Duration::from_secs(20) {
                            info!("Sin latido del navegador (>20s). Cerrando NaTexR...");
                            watchdog_runtime.set_shutting_down(true);
                            tunnel::cleanup_tunnel(&watchdog_runtime);
                            std::process::exit(0);
                        }
                    }
                });
            }

            let shutdown_runtime = runtime.clone();
            let server = axum::serve(
                listener,
                router.into_make_service_with_connect_info::<SocketAddr>(),
            )
            .with_graceful_shutdown(async move {
                let _ = tokio::signal::ctrl_c().await;
                info!("Señal de cierre recibida. Limpiando túnel...");
                shutdown_runtime.set_shutting_down(true);
                tunnel::cleanup_tunnel(&shutdown_runtime);
            });

            if let Err(err) = server.await {
                warn!("Error en el servidor HTTP: {err}");
            }

            tunnel::cleanup_tunnel(&runtime);
        });
    });

    match ready_rx.recv() {
        Ok(Some((url, host_token, runtime))) => {
            if std::env::var_os("NATEX_NO_BROWSER").is_some() {
                let _ = server_thread.join();
            } else {
                window::run_native_window(&url, runtime, host_token);
            }
        }
        Ok(None) | Err(_) => {
            let _ = server_thread.join();
        }
    }
}

const MAX_IMPORT_DEPTH: usize = 16;
const MAX_IMPORT_FILES: usize = 5000;
const MAX_IMPORT_BYTES: u64 = 500 * 1024 * 1024;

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

fn sanitize_cli_stem(raw: &str, fallback: &str, re: &Regex) -> String {
    let mut clean = re.replace_all(raw, "").trim().replace(' ', "_");
    if clean.chars().count() > 100 {
        clean = clean.chars().take(100).collect();
    }
    if clean.is_empty() || is_windows_reserved_name(&clean) {
        fallback.to_string()
    } else {
        clean
    }
}

fn unique_project_dir(projects_dir: &Path, base_stem: &str) -> (String, PathBuf) {
    let mut name = base_stem.to_string();
    let mut dir = projects_dir.join(&name);
    let mut counter = 1usize;
    while dir.exists() {
        name = format!("{base_stem}_{counter}");
        dir = projects_dir.join(&name);
        counter += 1;
    }
    (name, dir)
}

/// Imports a `.tex` file, `.typ` file, or project directory passed via CLI argument.
fn import_cli_path(paths: &AppPaths, arg_path: &str) -> Option<String> {
    let raw = Path::new(arg_path);
    if !raw.exists() {
        return None;
    }
    let abs_path = fs::canonicalize(raw).unwrap_or_else(|_| raw.to_path_buf());
    let _ = fs::create_dir_all(&paths.projects_dir);

    let re = Regex::new(r"[^a-zA-Z0-9_\-áéíóúÁÉÍÓÚñÑ ]").expect("valid regex");

    if abs_path.is_file() {
        let ext = abs_path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_lowercase())
            .unwrap_or_default();

        if ext != "tex" && ext != "typ" {
            return None;
        }

        let raw_stem = abs_path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Documento_Externo");
        let stem = sanitize_cli_stem(raw_stem, "Documento_Externo", &re);

        let (final_name, proj_dir) = unique_project_dir(&paths.projects_dir, &stem);
        if fs::create_dir_all(&proj_dir).is_err() {
            return None;
        }

        let engine = if ext == "typ" {
            EngineKind::Typst
        } else {
            EngineKind::Latex
        };
        let target_main = engine.main_file();
        if fs::copy(&abs_path, proj_dir.join(target_main)).is_err() {
            return None;
        }
        let meta = ProjectMeta {
            engine,
            latex_compiler: LatexCompiler::Auto,
            tags: Vec::new(),
            auto_resolved_engine: None,
            auto_probe_count: 0,
            folder: String::new(),
        };
        let _ = meta.save(&proj_dir);

        let mut cfg = load_config(&paths.config_file);
        cfg.last_project = final_name.clone();
        let _ = save_config(&paths.config_file, &cfg);
        return Some(final_name);
    }

    if abs_path.is_dir() {
        let raw_name = abs_path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("Proyecto_Externo");
        let stem = sanitize_cli_stem(raw_name, "Proyecto_Externo", &re);

        let candidate_dir = paths.projects_dir.join(&stem);
        let canon_projects = fs::canonicalize(&paths.projects_dir)
            .unwrap_or_else(|_| paths.projects_dir.clone());
        let canon_candidate =
            fs::canonicalize(&candidate_dir).unwrap_or_else(|_| canon_projects.join(&stem));

        if canon_candidate == abs_path {
            let mut cfg = load_config(&paths.config_file);
            cfg.last_project = stem.clone();
            let _ = save_config(&paths.config_file, &cfg);
            return Some(stem);
        }

        // Prevent infinite recursion when copying a directory into a subdirectory of itself.
        if candidate_dir.starts_with(&abs_path) || canon_candidate.starts_with(&abs_path) {
            return None;
        }

        let (final_name, proj_dir) = unique_project_dir(&paths.projects_dir, &stem);
        if proj_dir.starts_with(&abs_path) || canon_projects.join(&final_name).starts_with(&abs_path)
        {
            return None;
        }
        let mut file_count = 0usize;
        let mut total_bytes = 0u64;
        if copy_dir_recursive(&abs_path, &proj_dir, 0, &mut file_count, &mut total_bytes).is_err() {
            let _ = fs::remove_dir_all(&proj_dir);
            return None;
        }

        let mut cfg = load_config(&paths.config_file);
        cfg.last_project = final_name.clone();
        let _ = save_config(&paths.config_file, &cfg);
        return Some(final_name);
    }

    None
}

fn copy_dir_recursive(
    src: &Path,
    dst: &Path,
    depth: usize,
    file_count: &mut usize,
    total_bytes: &mut u64,
) -> std::io::Result<()> {
    if depth > MAX_IMPORT_DEPTH {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "Directorio demasiado profundo para importar",
        ));
    }
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let file_type = entry.file_type()?;
        if file_type.is_symlink() {
            continue;
        }
        let dest_path = dst.join(entry.file_name());
        if file_type.is_dir() {
            copy_dir_recursive(&entry.path(), &dest_path, depth + 1, file_count, total_bytes)?;
        } else if file_type.is_file() {
            *file_count += 1;
            if *file_count > MAX_IMPORT_FILES {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::InvalidData,
                    "Demasiados archivos en el directorio a importar",
                ));
            }
            let len = entry.metadata()?.len();
            *total_bytes = total_bytes.saturating_add(len);
            if *total_bytes > MAX_IMPORT_BYTES {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::InvalidData,
                    "Tamaño máximo de importación excedido (500 MB)",
                ));
            }
            fs::copy(entry.path(), dest_path)?;
        }
    }
    Ok(())
}
