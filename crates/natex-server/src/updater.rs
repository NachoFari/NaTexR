//! GitHub release checker, Git pull updater, and Windows installer auto-updater.

use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, RwLock};
use std::time::Duration;

use natex_core::projects::parse_github_release_json;
use natex_core::{UpdateCheckResult, APP_VERSION, GITHUB_REPO};
use rand::rngs::OsRng;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::process::Command;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const MIN_INSTALLER_BYTES: u64 = 1_000_000;
const MAX_INSTALLER_BYTES: u64 = 500 * 1024 * 1024;
const MAX_CHECKSUM_BYTES: u64 = 1024 * 1024;
const ALLOWED_DOWNLOAD_HOSTS: &[&str] = &[
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
    "github-releases.githubusercontent.com",
];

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

fn is_valid_sha256_hex(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())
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

fn validate_github_download_url(raw: &str) -> Result<url::Url, String> {
    let parsed = url::Url::parse(raw)
        .map_err(|e| format!("URL de descarga de actualización inválida: {e}"))?;
    if parsed.scheme() != "https" {
        return Err("La descarga de actualizaciones requiere HTTPS.".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("La URL de descarga no debe contener credenciales.".to_string());
    }
    let host = parsed
        .host_str()
        .map(|h| h.to_ascii_lowercase())
        .unwrap_or_default();
    if !ALLOWED_DOWNLOAD_HOSTS.contains(&host.as_str()) {
        return Err(format!("Host de descarga no permitido: '{host}'."));
    }
    Ok(parsed)
}

fn build_pinned_download_client() -> Result<reqwest::Client, String> {
    let policy = reqwest::redirect::Policy::custom(|attempt| {
        if attempt.previous().len() >= 5 {
            return attempt.error("Demasiadas redirecciones al descargar la actualización.");
        }
        let next = attempt.url();
        if next.scheme() != "https" {
            return attempt.error("Redirección no HTTPS rechazada al descargar la actualización.");
        }
        if !next.username().is_empty() || next.password().is_some() {
            return attempt.error("Redirección con credenciales rechazada.");
        }
        let host = next
            .host_str()
            .map(|h| h.to_ascii_lowercase())
            .unwrap_or_default();
        if !ALLOWED_DOWNLOAD_HOSTS.contains(&host.as_str()) {
            return attempt.error(format!("Redirección a host no permitido: '{host}'."));
        }
        attempt.follow()
    });
    reqwest::Client::builder()
        .redirect(policy)
        .build()
        .map_err(|e| format!("No se pudo crear cliente HTTP seguro: {e}"))
}

fn unique_update_dir() -> PathBuf {
    let mut rand_bytes = [0u8; 16];
    OsRng.fill_bytes(&mut rand_bytes);
    let rand_hex: String = rand_bytes.iter().map(|b| format!("{b:02x}")).collect();

    #[cfg(windows)]
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        return PathBuf::from(local)
            .join("NaTexR")
            .join("updates")
            .join(rand_hex);
    }

    std::env::temp_dir()
        .join("NaTexR")
        .join("updates")
        .join(rand_hex)
}

struct InstallerAssetInfo {
    name: String,
    download_url: String,
    size: u64,
    sha256_digest: Option<String>,
}

fn find_setup_installer_asset(release: &serde_json::Value) -> Option<InstallerAssetInfo> {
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
            let sha256_digest = asset
                .get("digest")
                .and_then(|v| v.as_str())
                .and_then(|d| {
                    let trimmed = d.trim();
                    let lower_d = trimmed.to_ascii_lowercase();
                    lower_d
                        .strip_prefix("sha256:")
                        .filter(|h| is_valid_sha256_hex(h))
                        .map(|h| h.to_string())
                });
            return Some(InstallerAssetInfo {
                name: name.to_string(),
                download_url: url,
                size,
                sha256_digest,
            });
        }
    }
    None
}

fn find_sha256sums_asset_url(release: &serde_json::Value, installer_name: &str) -> Option<String> {
    let assets = release.get("assets")?.as_array()?;
    let target_sidecar = format!("{}.sha256", installer_name.to_ascii_lowercase());
    for asset in assets {
        let name = asset.get("name").and_then(|v| v.as_str()).unwrap_or("");
        let lower = name.to_ascii_lowercase();
        if lower == "sha256sums.txt" || lower == target_sidecar {
            let url = asset
                .get("browser_download_url")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())?
                .to_string();
            return Some(url);
        }
    }
    None
}

fn parse_sha256_for_asset(text: &str, asset_name: &str) -> Option<String> {
    let target_lower = asset_name.to_ascii_lowercase();
    for raw_line in text.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let mut parts = line.split_whitespace();
        let hash = parts.next()?;
        if !is_valid_sha256_hex(hash) {
            continue;
        }
        if let Some(file_part) = parts.next() {
            let cleaned = file_part.trim_start_matches('*').trim_start_matches("./");
            if cleaned.to_ascii_lowercase() == target_lower {
                return Some(hash.to_ascii_lowercase());
            }
        } else {
            // Single-hash sidecar file
            if text.lines().filter(|l| !l.trim().is_empty()).count() == 1 {
                return Some(hash.to_ascii_lowercase());
            }
        }
    }
    None
}

async fn fetch_expected_sha256(
    client: &reqwest::Client,
    checksum_url: &str,
    asset_name: &str,
) -> Result<String, String> {
    let validated = validate_github_download_url(checksum_url)?;
    let mut resp = client
        .get(validated)
        .header("User-Agent", "NaTex-Studio")
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|e| format!("Error al descargar archivo SHA256SUMS: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Error HTTP {} al descargar archivo de verificación SHA-256.",
            resp.status()
        ));
    }

    let mut body = Vec::new();
    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("Error leyendo archivo de verificación SHA-256: {e}"))?
    {
        if body.len() + chunk.len() > MAX_CHECKSUM_BYTES as usize {
            return Err("El archivo SHA256SUMS excede el tamaño máximo permitido.".to_string());
        }
        body.extend_from_slice(&chunk);
    }

    let text = String::from_utf8_lossy(&body);
    parse_sha256_for_asset(&text, asset_name).ok_or_else(|| {
        format!("No se encontró el hash SHA-256 para '{asset_name}' en el archivo de verificación.")
    })
}

/// Queries GitHub Releases for `NaTexR-Setup-*.exe`, spawns a background download task,
/// verifies the downloaded SHA-256 digest and PE binary, launches the installer, and exits.
pub async fn start_download_and_install_update(
    client: reqwest::Client,
    state: SharedUpdateState,
) -> Result<UpdateDownloadState, String> {
    // Acquire write lock BEFORE awaiting GitHub API to prevent double-click races.
    let initial = {
        let mut guard = state
            .write()
            .map_err(|_| "Error interno al bloquear estado de actualización.".to_string())?;
        if matches!(
            guard.status.as_str(),
            "downloading" | "verifying" | "launching"
        ) {
            return Ok(guard.clone());
        }
        let next = UpdateDownloadState {
            status: "downloading".to_string(),
            progress: 0,
            downloaded_bytes: 0,
            total_bytes: 0,
            message: "Consultando última versión en GitHub...".to_string(),
            version: None,
            error: None,
        };
        *guard = next.clone();
        next
    };

    let set_err = |msg: String| -> String {
        set_update_state(&state, |s| {
            s.status = "error".to_string();
            s.error = Some(msg.clone());
            s.message = msg.clone();
        });
        msg
    };

    let url = format!("https://api.github.com/repos/{GITHUB_REPO}/releases/latest");
    let resp = client
        .get(&url)
        .header("User-Agent", "NaTex-Studio")
        .timeout(Duration::from_secs(15))
        .send()
        .await
        .map_err(|e| set_err(format!("No se pudo conectar con GitHub: {e}")))?;

    if !resp.status().is_success() {
        return Err(set_err(format!("GitHub API HTTP {}", resp.status())));
    }

    let release = resp
        .json::<serde_json::Value>()
        .await
        .map_err(|e| set_err(format!("Respuesta inválida de GitHub: {e}")))?;

    let version = release
        .get("tag_name")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let asset = find_setup_installer_asset(&release).ok_or_else(|| {
        set_err("No se encontró el instalador NaTexR-Setup-*.exe en el último release.".to_string())
    })?;

    if asset.size > MAX_INSTALLER_BYTES {
        return Err(set_err(
            "El instalador reporta un tamaño superior al límite permitido (500 MB).".to_string(),
        ));
    }

    let validated_url = validate_github_download_url(&asset.download_url).map_err(set_err)?;
    let checksum_url = find_sha256sums_asset_url(&release, &asset.name);
    if asset.sha256_digest.is_none() && checksum_url.is_none() {
        return Err(set_err(
            "El release no incluye verificación SHA-256 (digest ni SHA256SUMS.txt). Actualización abortada por seguridad."
                .to_string(),
        ));
    }
    if let Some(ref c_url) = checksum_url {
        validate_github_download_url(c_url).map_err(set_err)?;
    }

    let download_client = build_pinned_download_client().map_err(set_err)?;

    let started = UpdateDownloadState {
        status: "downloading".to_string(),
        progress: 0,
        downloaded_bytes: 0,
        total_bytes: asset.size,
        message: "Iniciando descarga del instalador...".to_string(),
        version: version.clone(),
        error: None,
    };
    set_update_state(&state, |s| *s = started.clone());
    let _ = initial;

    tokio::spawn(async move {
        let update_dir = unique_update_dir();
        if let Err(err) = std::fs::create_dir_all(&update_dir) {
            let err_msg = format!("No se pudo crear directorio seguro de actualización: {err}");
            set_update_state(&state, |s| {
                s.status = "error".to_string();
                s.error = Some(err_msg.clone());
                s.message = err_msg;
            });
            return;
        }
        let dest_path = update_dir.join("NaTexR-Setup-update.exe");
        let run = download_verify_and_launch(
            &download_client,
            validated_url,
            &asset.name,
            asset.size,
            asset.sha256_digest,
            checksum_url,
            &dest_path,
            &state,
            version,
        )
        .await;
        if let Err(err_msg) = run {
            let _ = std::fs::remove_file(&dest_path);
            let _ = std::fs::remove_dir_all(&update_dir);
            set_update_state(&state, |s| {
                s.status = "error".to_string();
                s.error = Some(err_msg.clone());
                s.message = err_msg;
            });
        }
    });

    Ok(started)
}

#[allow(clippy::too_many_arguments)]
async fn download_verify_and_launch(
    client: &reqwest::Client,
    download_url: url::Url,
    asset_name: &str,
    asset_size: u64,
    asset_sha256: Option<String>,
    checksum_url: Option<String>,
    dest_path: &Path,
    state: &SharedUpdateState,
    version: Option<String>,
) -> Result<(), String> {
    let expected_sha256 = match asset_sha256 {
        Some(h) => h,
        None => match checksum_url {
            Some(c_url) => fetch_expected_sha256(client, &c_url, asset_name).await?,
            None => {
                return Err(
                    "No hay hash SHA-256 disponible para verificar el instalador.".to_string(),
                )
            }
        },
    };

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
    if total_bytes > MAX_INSTALLER_BYTES {
        return Err("El instalador excede el tamaño máximo permitido (500 MB).".to_string());
    }
    set_update_state(state, |s| {
        s.status = "downloading".to_string();
        s.total_bytes = total_bytes;
        s.version = version.clone();
        s.message = "Descargando actualización...".to_string();
    });

    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(dest_path)
        .map_err(|e| format!("No se pudo crear el archivo de actualización: {e}"))?;

    let mut hasher = Sha256::new();
    let mut downloaded: u64 = 0;
    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("Error de red durante la descarga: {e}"))?
    {
        downloaded = downloaded.saturating_add(chunk.len() as u64);
        if downloaded > MAX_INSTALLER_BYTES {
            return Err("La descarga excedió el límite máximo permitido (500 MB).".to_string());
        }
        hasher.update(&chunk);
        file.write_all(&chunk)
            .map_err(|e| format!("Error al escribir el instalador: {e}"))?;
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
        s.message = "Verificando integridad SHA-256 del instalador...".to_string();
    });

    let computed_bytes = hasher.finalize();
    let computed_hex: String = computed_bytes.iter().map(|b| format!("{b:02x}")).collect();
    if !constant_time_eq(
        computed_hex.as_bytes(),
        expected_sha256.to_ascii_lowercase().as_bytes(),
    ) {
        return Err(
            "Verificación SHA-256 fallida: el instalador descargado no coincide con la firma esperada."
                .to_string(),
        );
    }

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
        .stderr(Stdio::piped())
        .kill_on_drop(true);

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
