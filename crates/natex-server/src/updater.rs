//! GitHub release checker, Git pull updater, and Windows installer auto-updater.

use std::fs::File;
use std::io::Write;
use std::path::Path;
use std::process::Stdio;
use std::sync::{Arc, RwLock};
use std::time::Duration;

use natex_core::projects::parse_github_release_json;
use natex_core::{UpdateCheckResult, APP_VERSION, GITHUB_REPO};
use serde::{Deserialize, Serialize};
use tokio::process::Command;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const MIN_INSTALLER_BYTES: u64 = 1_000_000;

/// Shared progress state for background installer download and launch.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateDownloadState {
    /// One of: `"idle"`, `"downloading"`, `"verifying"`, `"launching"`, `"done"`, `"error"`.
    pub status: String,
    /// Download progress percentage (0–100).
    pub progress: u8,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub message: String,
    pub version: Option<String>,
    pub error: Option<String>,
}

impl Default for UpdateDownloadState {
    fn default() -> Self {
        Self {
            status: "idle".to_string(),
            progress: 0,
            downloaded_bytes: 0,
            total_bytes: 0,
            message: String::new(),
            version: None,
            error: None,
        }
    }
}

pub type SharedUpdateState = Arc<RwLock<UpdateDownloadState>>;

fn set_update_state(state: &SharedUpdateState, f: impl FnOnce(&mut UpdateDownloadState)) {
    if let Ok(mut guard) = state.write() {
        f(&mut guard);
    }
}

fn find_setup_installer_asset(release: &serde_json::Value) -> Option<(String, u64)> {
    let assets = release.get("assets")?.as_array()?;
    for asset in assets {
        let name = asset.get("name").and_then(|v| v.as_str()).unwrap_or("");
        let lower = name.to_ascii_lowercase();
        if lower.starts_with("natexr-setup-") && lower.ends_with(".exe") {
            let url = asset
                .get("browser_download_url")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())?
                .to_string();
            let size = asset.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
            return Some((url, size));
        }
    }
    None
}

/// Queries GitHub Releases for `NaTexR-Setup-*.exe`, spawns a background download task,
/// verifies the downloaded PE binary, launches the installer, and exits the current process.
pub async fn start_download_and_install_update(
    client: reqwest::Client,
    state: SharedUpdateState,
) -> Result<UpdateDownloadState, String> {
    // Avoid double-spawning while an update is already in flight.
    if let Ok(guard) = state.read() {
        if matches!(
            guard.status.as_str(),
            "downloading" | "verifying" | "launching"
        ) {
            return Ok(guard.clone());
        }
    }

    let url = format!("https://api.github.com/repos/{GITHUB_REPO}/releases/latest");
    let resp = client
        .get(&url)
        .header("User-Agent", "NaTex-Studio")
        .timeout(Duration::from_secs(15))
        .send()
        .await
        .map_err(|e| format!("No se pudo conectar con GitHub: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("GitHub API HTTP {}", resp.status()));
    }

    let release = resp
        .json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Respuesta inválida de GitHub: {e}"))?;

    let version = release
        .get("tag_name")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let (download_url, asset_size) = find_setup_installer_asset(&release)
        .ok_or_else(|| "No se encontró el instalador NaTexR-Setup-*.exe en el último release.".to_string())?;

    let initial = UpdateDownloadState {
        status: "downloading".to_string(),
        progress: 0,
        downloaded_bytes: 0,
        total_bytes: asset_size,
        message: "Iniciando descarga del instalador...".to_string(),
        version: version.clone(),
        error: None,
    };
    set_update_state(&state, |s| *s = initial.clone());

    tokio::spawn(async move {
        let dest_path = std::env::temp_dir().join("NaTexR-Setup-update.exe");
        let run = download_verify_and_launch(&client, &download_url, asset_size, &dest_path, &state, version).await;
        if let Err(err_msg) = run {
            let _ = std::fs::remove_file(&dest_path);
            set_update_state(&state, |s| {
                s.status = "error".to_string();
                s.error = Some(err_msg.clone());
                s.message = err_msg;
            });
        }
    });

    Ok(initial)
}

async fn download_verify_and_launch(
    client: &reqwest::Client,
    download_url: &str,
    asset_size: u64,
    dest_path: &Path,
    state: &SharedUpdateState,
    version: Option<String>,
) -> Result<(), String> {
    let mut resp = client
        .get(download_url)
        .header("User-Agent", "NaTex-Studio")
        .timeout(Duration::from_secs(300))
        .send()
        .await
        .map_err(|e| format!("Error al descargar el instalador: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Error HTTP {} al descargar el instalador.", resp.status()));
    }

    let total_bytes = resp.content_length().filter(|&n| n > 0).unwrap_or(asset_size);
    set_update_state(state, |s| {
        s.status = "downloading".to_string();
        s.total_bytes = total_bytes;
        s.version = version.clone();
        s.message = "Descargando actualización...".to_string();
    });

    let mut file = File::create(dest_path)
        .map_err(|e| format!("No se pudo crear el archivo temporal de actualización: {e}"))?;

    let mut downloaded: u64 = 0;
    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("Error de red durante la descarga: {e}"))?
    {
        file.write_all(&chunk)
            .map_err(|e| format!("Error al escribir el instalador: {e}"))?;
        downloaded += chunk.len() as u64;
        let pct = if total_bytes > 0 {
            ((downloaded.saturating_mul(100)) / total_bytes).min(100) as u8
        } else {
            0
        };
        set_update_state(state, |s| {
            s.downloaded_bytes = downloaded;
            s.total_bytes = total_bytes;
            s.progress = pct;
            s.message = if total_bytes > 0 {
                format!("Descargando... {pct}%")
            } else {
                format!("Descargando... {:.1} MB", downloaded as f64 / (1024.0 * 1024.0))
            };
        });
    }
    file.flush()
        .map_err(|e| format!("Error al finalizar la escritura del instalador: {e}"))?;
    drop(file);

    set_update_state(state, |s| {
        s.status = "verifying".to_string();
        s.progress = 100;
        s.message = "Verificando instalador descargado...".to_string();
    });

    let meta = std::fs::metadata(dest_path)
        .map_err(|e| format!("No se pudo inspeccionar el instalador descargado: {e}"))?;
    if meta.len() <= MIN_INSTALLER_BYTES {
        return Err(format!(
            "El archivo descargado es demasiado pequeño ({} bytes).",
            meta.len()
        ));
    }

    let mut header = [0u8; 2];
    {
        use std::io::Read;
        let mut f = File::open(dest_path)
            .map_err(|e| format!("No se pudo verificar el instalador: {e}"))?;
        f.read_exact(&mut header)
            .map_err(|e| format!("No se pudo leer el encabezado del instalador: {e}"))?;
    }
    if &header != b"MZ" {
        return Err("El archivo descargado no es un ejecutable de Windows válido (encabezado MZ ausente).".to_string());
    }

    set_update_state(state, |s| {
        s.status = "launching".to_string();
        s.message = "Iniciando instalador...".to_string();
    });

    let mut cmd = std::process::Command::new(dest_path);
    cmd.args(["/SP-", "/CLOSEAPPLICATIONS", "/RESTARTAPPLICATIONS", "/SILENT"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    cmd.spawn()
        .map_err(|e| format!("No se pudo lanzar el instalador: {e}"))?;

    set_update_state(state, |s| {
        s.status = "done".to_string();
        s.progress = 100;
        s.message = "Instalador lanzado. Cerrando NaTexR para actualizar...".to_string();
    });

    tokio::time::sleep(Duration::from_millis(1200)).await;
    std::process::exit(0);
}

/// Queries the GitHub Releases API to check whether a newer version of NaTexR is available.
pub async fn check_github_update(client: &reqwest::Client, base_dir: &Path) -> UpdateCheckResult {
    let is_git = base_dir.join(".git").exists();
    let url = format!("https://api.github.com/repos/{GITHUB_REPO}/releases/latest");

    let resp = client
        .get(&url)
        .header("User-Agent", "NaTex-Studio")
        .timeout(Duration::from_secs(8))
        .send()
        .await;

    match resp {
        Ok(r) if r.status().is_success() => match r.json::<serde_json::Value>().await {
            Ok(json) => parse_github_release_json(base_dir, &json),
            Err(err) => UpdateCheckResult {
                success: false,
                current_version: format!("v{APP_VERSION}"),
                latest_version: None,
                has_update: None,
                release_name: None,
                release_notes: None,
                download_url: None,
                releases_page: None,
                is_git_repo: is_git,
                error: Some(format!("Invalid GitHub response: {err}")),
            },
        },
        Ok(r) => UpdateCheckResult {
            success: false,
            current_version: format!("v{APP_VERSION}"),
            latest_version: None,
            has_update: None,
            release_name: None,
            release_notes: None,
            download_url: None,
            releases_page: None,
            is_git_repo: is_git,
            error: Some(format!("GitHub API HTTP {}", r.status())),
        },
        Err(err) => UpdateCheckResult {
            success: false,
            current_version: format!("v{APP_VERSION}"),
            latest_version: None,
            has_update: None,
            release_name: None,
            release_notes: None,
            download_url: None,
            releases_page: None,
            is_git_repo: is_git,
            error: Some(format!("No se pudo conectar con GitHub: {err}")),
        },
    }
}

/// Applies the latest update via `git pull origin main` when `base_dir` is a Git repository.
pub async fn apply_git_update(base_dir: &Path) -> Result<String, String> {
    if !base_dir.join(".git").exists() {
        return Err(
            "Esta instalación no utiliza Git. Puedes descargar la nueva versión desde el botón de descarga."
                .to_string(),
        );
    }

    let mut cmd = Command::new("git");
    cmd.args(["pull", "origin", "main"])
        .current_dir(base_dir)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let output = tokio::time::timeout(Duration::from_secs(30), cmd.output())
        .await
        .map_err(|_| "Tiempo de espera agotado al ejecutar git pull.".to_string())?
        .map_err(|e| format!("Error al ejecutar git pull: {e}"))?;

    if output.status.success() {
        Ok("NaTexR se actualizó correctamente desde GitHub. Recargando la aplicación...".to_string())
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if !stderr.is_empty() {
            Err(stderr)
        } else if !stdout.is_empty() {
            Err(stdout)
        } else {
            Err("Error al ejecutar git pull".to_string())
        }
    }
}
