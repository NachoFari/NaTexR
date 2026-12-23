//! Configuration management, application paths, engine metadata, and runtime session state.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fmt;
use std::fs;
use std::net::{TcpListener, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, Instant};

pub const APP_VERSION: &str = "1.1.0";
pub const GITHUB_REPO: &str = "NachoFari/NaTexR";

#[cfg(windows)]
pub const EXE_EXT: &str = ".exe";
#[cfg(not(windows))]
pub const EXE_EXT: &str = "";

#[cfg(windows)]
pub const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Supported document typesetting engines.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum EngineKind {
    #[default]
    Latex,
    Typst,
}

impl EngineKind {
    /// Returns the default entry-point filename for this engine.
    pub fn main_file(self) -> &'static str {
        match self {
            EngineKind::Latex => "main.tex",
            EngineKind::Typst => "main.typ",
        }
    }

    /// Returns the lowercase string identifier.
    pub fn as_str(self) -> &'static str {
        match self {
            EngineKind::Latex => "latex",
            EngineKind::Typst => "typst",
        }
    }
}

impl fmt::Display for EngineKind {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// Supported LaTeX compiler backends.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum LatexCompiler {
    #[default]
    Auto,
    Tectonic,
    Pdflatex,
    Xelatex,
    Lualatex,
}

impl LatexCompiler {
    /// Returns the lowercase string identifier.
    pub fn as_str(self) -> &'static str {
        match self {
            LatexCompiler::Auto => "auto",
            LatexCompiler::Tectonic => "tectonic",
            LatexCompiler::Pdflatex => "pdflatex",
            LatexCompiler::Xelatex => "xelatex",
            LatexCompiler::Lualatex => "lualatex",
        }
    }
}

impl fmt::Display for LatexCompiler {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// Per-project metadata stored in `.natex.json` inside each project directory.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct ProjectMeta {
    pub engine: EngineKind,
    pub latex_compiler: LatexCompiler,
    pub tags: Vec<String>,
    /// Engine automatically resolved by `Auto` mode after probing available compilers.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub auto_resolved_engine: Option<LatexCompiler>,
    /// Number of multi-engine probe runs performed in `Auto` mode for this project.
    #[serde(skip_serializing_if = "is_zero_u8")]
    pub auto_probe_count: u8,
}

fn is_zero_u8(v: &u8) -> bool {
    *v == 0
}

impl ProjectMeta {
    pub const META_FILENAME: &'static str = ".natex.json";

    /// Loads project metadata from `.natex.json`, auto-detecting Typst if `.natex.json`
    /// specifies `typst` or if `main.typ` exists without `main.tex`.
    pub fn load(proj_dir: &Path) -> Self {
        let meta_path = proj_dir.join(Self::META_FILENAME);
        let has_main_tex = proj_dir.join("main.tex").is_file();
        let has_main_typ = proj_dir.join("main.typ").is_file();

        if let Ok(raw) = fs::read_to_string(&meta_path) {
            if let Ok(mut parsed) = serde_json::from_str::<ProjectMeta>(&raw) {
                if parsed.engine == EngineKind::Latex && has_main_typ && !has_main_tex {
                    parsed.engine = EngineKind::Typst;
                }
                return parsed;
            }
        }

        let engine = if has_main_typ && !has_main_tex {
            EngineKind::Typst
        } else {
            EngineKind::Latex
        };

        Self {
            engine,
            latex_compiler: LatexCompiler::Auto,
            tags: Vec::new(),
            auto_resolved_engine: None,
            auto_probe_count: 0,
        }
    }

    /// Persists project metadata to `.natex.json` inside `proj_dir` atomically.
    pub fn save(&self, proj_dir: &Path) -> std::io::Result<()> {
        fs::create_dir_all(proj_dir)?;
        let meta_path = proj_dir.join(Self::META_FILENAME);
        let json = serde_json::to_string_pretty(self)
            .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
        write_atomic(&meta_path, json.as_bytes())
    }
}

/// Resolved filesystem paths for the NaTexR runtime.
#[derive(Debug, Clone)]
pub struct AppPaths {
    pub base_dir: PathBuf,
    pub static_dir: PathBuf,
    pub projects_dir: PathBuf,
    pub templates_dir: PathBuf,
    pub typst_templates_dir: PathBuf,
    pub user_templates_dir: PathBuf,
    pub compiler_dir: PathBuf,
    pub tools_dir: PathBuf,
    pub config_file: PathBuf,
}

impl AppPaths {
    /// Resolves `AppPaths` from CWD if `static/` exists there, otherwise from the current executable's directory.
    pub fn resolve() -> Self {
        let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
        let base_dir = if cwd.join("static").is_dir() {
            cwd
        } else {
            std::env::current_exe()
                .ok()
                .and_then(|exe| exe.parent().map(Path::to_path_buf))
                .unwrap_or(cwd)
        };
        Self::from_base_dir(base_dir)
    }

    /// Constructs `AppPaths` rooted at an explicit base directory.
    pub fn from_base_dir(base_dir: impl Into<PathBuf>) -> Self {
        let base_dir = base_dir.into();
        Self {
            static_dir: base_dir.join("static"),
            projects_dir: base_dir.join("projects"),
            templates_dir: base_dir.join("templates"),
            typst_templates_dir: base_dir.join("templates_typst"),
            user_templates_dir: base_dir.join("user_templates"),
            compiler_dir: base_dir.join("compiler"),
            tools_dir: base_dir.join("tools"),
            config_file: base_dir.join("config.json"),
            base_dir,
        }
    }

    /// Resolves a binary inside `<base_dir>/<subdir>/<name><EXE_EXT>`, falling back to `PATH`.
    pub fn resolve_binary(&self, subdir: &str, name: &str) -> PathBuf {
        let local_bin = self.base_dir.join(subdir).join(format!("{name}{EXE_EXT}"));
        if local_bin.is_file() {
            return local_bin;
        }
        if let Ok(sys_bin) = which::which(name) {
            return sys_bin;
        }
        local_bin
    }
}

fn default_ai_provider() -> String {
    "gemini".to_string()
}
fn default_empty_string() -> String {
    String::new()
}
fn default_custom_api_url() -> String {
    "http://localhost:11434/v1/chat/completions".to_string()
}
fn default_last_project() -> String {
    "Mi_Primer_Documento".to_string()
}
fn default_theme() -> String {
    "dark".to_string()
}
fn default_custom_color() -> String {
    "#FF6B35".to_string()
}
fn default_language() -> String {
    "es".to_string()
}
fn default_true() -> bool {
    true
}
fn default_theme_effects_frequency() -> u32 {
    100
}

/// Application configuration persisted in `config.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct AppConfig {
    #[serde(default = "default_ai_provider")]
    pub ai_provider: String,
    #[serde(default = "default_empty_string")]
    pub gemini_api_key: String,
    #[serde(default = "default_empty_string")]
    pub openai_api_key: String,
    #[serde(default = "default_empty_string")]
    pub claude_api_key: String,
    #[serde(default = "default_empty_string")]
    pub nvidia_api_key: String,
    #[serde(default = "default_empty_string")]
    pub ai_model: String,
    #[serde(default = "default_custom_api_url")]
    pub custom_api_url: String,
    #[serde(default = "default_empty_string")]
    pub custom_api_key: String,
    #[serde(default = "default_last_project")]
    pub last_project: String,
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_custom_color")]
    pub custom_color: String,
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(default = "default_true")]
    pub auto_check_updates: bool,
    #[serde(default = "default_true")]
    pub word_wrap: bool,
    #[serde(default = "default_true")]
    pub theme_effects: bool,
    #[serde(default = "default_theme_effects_frequency")]
    pub theme_effects_frequency: u32,
    #[serde(default = "default_true")]
    pub auto_install_packages: bool,
    #[serde(default = "default_true")]
    pub auto_bibtex_multipass: bool,
    #[serde(default)]
    pub feature_prefs: HashMap<String, bool>,
    #[serde(default)]
    pub custom_keybindings: HashMap<String, String>,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            ai_provider: default_ai_provider(),
            gemini_api_key: default_empty_string(),
            openai_api_key: default_empty_string(),
            claude_api_key: default_empty_string(),
            nvidia_api_key: default_empty_string(),
            ai_model: default_empty_string(),
            custom_api_url: default_custom_api_url(),
            custom_api_key: default_empty_string(),
            last_project: default_last_project(),
            theme: default_theme(),
            custom_color: default_custom_color(),
            language: default_language(),
            auto_check_updates: default_true(),
            word_wrap: default_true(),
            theme_effects: default_true(),
            theme_effects_frequency: default_theme_effects_frequency(),
            auto_install_packages: default_true(),
            auto_bibtex_multipass: default_true(),
            feature_prefs: HashMap::new(),
            custom_keybindings: HashMap::new(),
        }
    }
}

impl AppConfig {
    /// Clamps and normalizes bounded configuration values.
    pub fn sanitize(&mut self) {
        self.theme_effects_frequency = self.theme_effects_frequency.clamp(20, 200);
    }
}

/// Writes `content` to `path` atomically via a sibling `.tmp` file and rename.
/// On Windows, falls back to removing the existing target and retrying the rename.
pub(crate) fn write_atomic(path: &Path, content: &[u8]) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)?;
        }
    }
    let mut tmp_name = path
        .file_name()
        .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::InvalidInput, "Missing filename"))?
        .to_os_string();
    tmp_name.push(".tmp");
    let tmp_path = path.with_file_name(tmp_name);

    if let Err(err) = fs::write(&tmp_path, content) {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }

    match fs::rename(&tmp_path, path) {
        Ok(()) => Ok(()),
        Err(err) => {
            #[cfg(windows)]
            if path.exists() {
                let _ = fs::remove_file(path);
                match fs::rename(&tmp_path, path) {
                    Ok(()) => return Ok(()),
                    Err(retry_err) => {
                        let _ = fs::remove_file(&tmp_path);
                        return Err(retry_err);
                    }
                }
            }
            let _ = fs::remove_file(&tmp_path);
            Err(err)
        }
    }
}

fn backup_corrupt_file(path: &Path) {
    let mut bak_name = path.file_name().unwrap_or_default().to_os_string();
    bak_name.push(".bak");
    let bak_path = path.with_file_name(bak_name);
    if let Err(err) = fs::copy(path, &bak_path) {
        tracing::warn!(
            "Failed to back up {} to {}: {err}",
            path.display(),
            bak_path.display()
        );
    }
}

/// Loads configuration from `config_file`, falling back to `AppConfig::default()`.
/// If the file exists but cannot be read or parsed as JSON, logs a warning and backs it up to `config.json.bak`.
pub fn load_config(config_file: &Path) -> AppConfig {
    if !config_file.exists() {
        return AppConfig::default();
    }
    match fs::read_to_string(config_file) {
        Ok(raw) => match serde_json::from_str::<AppConfig>(&raw) {
            Ok(mut cfg) => {
                cfg.sanitize();
                return cfg;
            }
            Err(err) => {
                tracing::warn!(
                    "Failed to parse {}: {err}; backing up to .bak and using defaults",
                    config_file.display()
                );
                backup_corrupt_file(config_file);
            }
        },
        Err(err) => {
            tracing::warn!(
                "Failed to read {}: {err}; backing up to .bak and using defaults",
                config_file.display()
            );
            backup_corrupt_file(config_file);
        }
    }
    AppConfig::default()
}

/// Saves configuration to `config_file` atomically with pretty indentation.
pub fn save_config(config_file: &Path, cfg: &AppConfig) -> std::io::Result<()> {
    let mut sanitized = cfg.clone();
    sanitized.sanitize();
    let json = serde_json::to_string_pretty(&sanitized)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
    write_atomic(config_file, json.as_bytes())
}

/// Thread-safe runtime session state shared across server handlers.
#[derive(Debug, Clone)]
pub struct RuntimeState {
    pub paths: AppPaths,
    pub config: Arc<RwLock<AppConfig>>,
    pub shared_project: Arc<RwLock<String>>,
    pub server_shutting_down: Arc<AtomicBool>,
    pub last_heartbeat: Arc<Mutex<Instant>>,
    pub tunnel_url: Arc<RwLock<Option<String>>>,
    pub tunnel_pid: Arc<RwLock<Option<u32>>>,
    pub port: u16,
}

impl RuntimeState {
    /// Creates a new `RuntimeState`, loading `config.json` from `paths.config_file`.
    pub fn new(paths: AppPaths, port: u16) -> Self {
        let cfg = load_config(&paths.config_file);
        let initial_project = if cfg.last_project.trim().is_empty() {
            default_last_project()
        } else {
            cfg.last_project.clone()
        };
        Self {
            paths,
            config: Arc::new(RwLock::new(cfg)),
            shared_project: Arc::new(RwLock::new(initial_project)),
            server_shutting_down: Arc::new(AtomicBool::new(false)),
            last_heartbeat: Arc::new(Mutex::new(Instant::now())),
            tunnel_url: Arc::new(RwLock::new(None)),
            tunnel_pid: Arc::new(RwLock::new(None)),
            port,
        }
    }

    /// Updates the last heartbeat timestamp and clears the shutting-down flag.
    pub fn update_heartbeat(&self) {
        if let Ok(mut guard) = self.last_heartbeat.lock() {
            *guard = Instant::now();
        }
        self.server_shutting_down.store(false, Ordering::SeqCst);
    }

    /// Returns elapsed duration since the last received heartbeat.
    pub fn heartbeat_elapsed(&self) -> Duration {
        self.last_heartbeat
            .lock()
            .map(|guard| guard.elapsed())
            .unwrap_or_default()
    }

    /// Sets the active/shared project name.
    pub fn set_shared_project(&self, name: impl Into<String>) {
        if let Ok(mut guard) = self.shared_project.write() {
            *guard = name.into();
        }
    }

    /// Returns the current active/shared project name.
    pub fn get_shared_project(&self) -> String {
        self.shared_project
            .read()
            .map(|g| g.clone())
            .unwrap_or_else(|_| default_last_project())
    }

    /// Returns whether the server is marked as shutting down.
    pub fn is_shutting_down(&self) -> bool {
        self.server_shutting_down.load(Ordering::SeqCst)
    }

    /// Marks the server as shutting down (or cancels shutdown).
    pub fn set_shutting_down(&self, shutting_down: bool) {
        self.server_shutting_down
            .store(shutting_down, Ordering::SeqCst);
    }

    /// Persists the current in-memory configuration to `paths.config_file`.
    pub fn persist_config(&self) -> std::io::Result<()> {
        let cfg = self
            .config
            .read()
            .map(|g| g.clone())
            .unwrap_or_default();
        save_config(&self.paths.config_file, &cfg)
    }
}

/// Finds an available TCP port starting from `start_port`.
pub fn find_available_port(start_port: u16, max_attempts: u16) -> u16 {
    for offset in 0..max_attempts {
        let port = start_port.saturating_add(offset);
        if TcpListener::bind(("0.0.0.0", port)).is_ok() {
            return port;
        }
    }
    start_port
}

/// Detects the local LAN IPv4 address, falling back to `127.0.0.1`.
pub fn get_local_ip() -> String {
    if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
        if sock.connect("8.8.8.8:80").is_ok() {
            if let Ok(addr) = sock.local_addr() {
                return addr.ip().to_string();
            }
        }
    }
    "127.0.0.1".to_string()
}
