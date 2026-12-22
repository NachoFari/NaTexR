//! GitHub release checker and Git pull updater.

use std::path::Path;
use std::process::Stdio;
use std::time::Duration;

use natex_core::projects::parse_github_release_json;
use natex_core::{UpdateCheckResult, APP_VERSION, GITHUB_REPO};
use tokio::process::Command;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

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
        Ok("NaTex se actualizó correctamente desde GitHub. Recargando la aplicación...".to_string())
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
