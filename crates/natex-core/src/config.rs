//! Configuration management, application paths, engine metadata, and runtime session state.

use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fmt;
use std::fs;
use std::net::{TcpListener, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock, RwLock};
use std::time::{Duration, Instant};

pub const APP_VERSION: &str = "1.2.0";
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
    /// Optional Home dashboard folder path (e.g. `"Universidad/Física"`). Empty string means root.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub folder: String,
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

        if meta_path.exists() {
            match fs::read_to_string(&meta_path) {
                Ok(raw) => match serde_json::from_str::<ProjectMeta>(&raw) {
                    Ok(mut parsed) => {
                        if parsed.engine == EngineKind::Latex && has_main_typ && !has_main_tex {
                            parsed.engine = EngineKind::Typst;
                        }
                        return parsed;
                    }
                    Err(err) => {
                        tracing::warn!(
                            "Failed to parse {}: {err}; backing up to .bak and using defaults",
                            meta_path.display()
                        );
                        backup_corrupt_file(&meta_path);
                    }
                },
                Err(err) => {
                    tracing::warn!(
                        "Failed to read {}: {err}; backing up to .bak and using defaults",
                        meta_path.display()
                    );
                    backup_corrupt_file(&meta_path);
                }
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
            folder: String::new(),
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
    #[serde(default)]
    pub project_folders: Vec<String>,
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
            project_folders: Vec::new(),
        }
    }
}

impl AppConfig {
    /// Clamps and normalizes bounded configuration values.
    pub fn sanitize(&mut self) {
        self.theme_effects_frequency = self.theme_effects_frequency.clamp(20, 200);
    }
}

const DPAPI_PREFIX: &str = "dpapi:";

#[cfg(windows)]
mod win_dpapi {
    use core::ffi::c_void;
    use std::io;
    use std::slice;

    #[repr(C)]
    struct DataBlob {
        cb_data: u32,
        pb_data: *mut u8,
    }

    #[link(name = "crypt32")]
    extern "system" {
        fn CryptProtectData(
            p_data_in: *const DataBlob,
            sz_data_descr: *const u16,
            p_optional_entropy: *const DataBlob,
            pv_reserved: *mut c_void,
            p_prompt_struct: *mut c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> i32;

        fn CryptUnprotectData(
            p_data_in: *const DataBlob,
            ppsz_data_descr: *mut *mut u16,
            p_optional_entropy: *const DataBlob,
            pv_reserved: *mut c_void,
            p_prompt_struct: *mut c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn LocalFree(h_mem: *mut c_void) -> *mut c_void;
    }

    const CRYPTPROTECT_UI_FORBIDDEN: u32 = 0x1;

    pub fn protect(plaintext: &[u8]) -> io::Result<Vec<u8>> {
        let len = u32::try_from(plaintext.len())
            .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "Secret too large"))?;
        let in_blob = DataBlob {
            cb_data: len,
            pb_data: plaintext.as_ptr() as *mut u8,
        };
        let mut out_blob = DataBlob {
            cb_data: 0,
            pb_data: std::ptr::null_mut(),
        };
        // SAFETY: `in_blob` points to valid memory for the duration of the call, and
        // `out_blob` is initialized by Windows on success and freed via `LocalFree`.
        let ok = unsafe {
            CryptProtectData(
                &in_blob,
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_blob,
            )
        };
        if ok == 0 {
            return Err(io::Error::last_os_error());
        }
        if out_blob.pb_data.is_null() {
            return Ok(Vec::new());
        }
        // SAFETY: `CryptProtectData` succeeded and returned a non-null buffer of `cb_data` bytes.
        let result = unsafe {
            let bytes = slice::from_raw_parts(out_blob.pb_data, out_blob.cb_data as usize).to_vec();
            LocalFree(out_blob.pb_data as *mut c_void);
            bytes
        };
        Ok(result)
    }

    pub fn unprotect(ciphertext: &[u8]) -> io::Result<Vec<u8>> {
        let len = u32::try_from(ciphertext.len())
            .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "Encrypted secret too large"))?;
        let in_blob = DataBlob {
            cb_data: len,
            pb_data: ciphertext.as_ptr() as *mut u8,
        };
        let mut out_blob = DataBlob {
            cb_data: 0,
            pb_data: std::ptr::null_mut(),
        };
        // SAFETY: `in_blob` points to valid memory for the duration of the call, and
        // `out_blob` is initialized by Windows on success and freed via `LocalFree`.
        let ok = unsafe {
            CryptUnprotectData(
                &in_blob,
                std::ptr::null_mut(),
                std::ptr::null(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_blob,
            )
        };
        if ok == 0 {
            return Err(io::Error::last_os_error());
        }
        if out_blob.pb_data.is_null() {
            return Ok(Vec::new());
        }
        // SAFETY: `CryptUnprotectData` succeeded and returned a non-null buffer of `cb_data` bytes.
        let result = unsafe {
            let bytes = slice::from_raw_parts(out_blob.pb_data, out_blob.cb_data as usize).to_vec();
            LocalFree(out_blob.pb_data as *mut c_void);
            bytes
        };
        Ok(result)
    }
}

#[cfg(windows)]
fn encrypt_secret_field(value: &str) -> std::io::Result<String> {
    if value.is_empty() || value.starts_with(DPAPI_PREFIX) {
        return Ok(value.to_string());
    }
    let protected = win_dpapi::protect(value.as_bytes()).map_err(|err| {
        tracing::warn!("DPAPI CryptProtectData failed: {err}");
        err
    })?;
    Ok(format!("{DPAPI_PREFIX}{}", BASE64_STANDARD.encode(protected)))
}

#[cfg(not(windows))]
fn encrypt_secret_field(value: &str) -> std::io::Result<String> {
    Ok(value.to_string())
}

#[cfg(windows)]
fn decrypt_secret_field(value: &str) -> String {
    let Some(b64) = value.strip_prefix(DPAPI_PREFIX) else {
        // Legacy plaintext key; will be encrypted transparently on next save.
        return value.to_string();
    };
    let decoded = match BASE64_STANDARD.decode(b64) {
        Ok(bytes) => bytes,
        Err(err) => {
            tracing::warn!("Failed to base64-decode DPAPI secret: {err}");
            return String::new();
        }
    };
    match win_dpapi::unprotect(&decoded) {
        Ok(plain) => match String::from_utf8(plain) {
            Ok(s) => s,
            Err(err) => {
                tracing::warn!("Decrypted DPAPI secret is not valid UTF-8: {err}");
                String::new()
            }
        },
        Err(err) => {
            tracing::warn!("DPAPI CryptUnprotectData failed: {err}");
            String::new()
        }
    }
}

#[cfg(not(windows))]
fn decrypt_secret_field(value: &str) -> String {
    if value.starts_with(DPAPI_PREFIX) {
        tracing::warn!("Ignoring Windows DPAPI-protected secret on non-Windows platform");
        return String::new();
    }
    value.to_string()
}

fn encrypt_config_secrets(cfg: &mut AppConfig) -> std::io::Result<()> {
    cfg.gemini_api_key = encrypt_secret_field(&cfg.gemini_api_key)?;
    cfg.openai_api_key = encrypt_secret_field(&cfg.openai_api_key)?;
    cfg.claude_api_key = encrypt_secret_field(&cfg.claude_api_key)?;
    cfg.nvidia_api_key = encrypt_secret_field(&cfg.nvidia_api_key)?;
    cfg.custom_api_key = encrypt_secret_field(&cfg.custom_api_key)?;
    Ok(())
}

fn decrypt_config_secrets(cfg: &mut AppConfig) {
    cfg.gemini_api_key = decrypt_secret_field(&cfg.gemini_api_key);
    cfg.openai_api_key = decrypt_secret_field(&cfg.openai_api_key);
    cfg.claude_api_key = decrypt_secret_field(&cfg.claude_api_key);
    cfg.nvidia_api_key = decrypt_secret_field(&cfg.nvidia_api_key);
    cfg.custom_api_key = decrypt_secret_field(&cfg.custom_api_key);
}

fn write_atomic_lock() -> &'static Mutex<()> {
    static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| Mutex::new(()))
}

#[cfg(windows)]
fn atomic_replace_file(src: &Path, dst: &Path) -> std::io::Result<()> {
    use std::os::windows::ffi::OsStrExt;

    #[link(name = "kernel32")]
    extern "system" {
        fn MoveFileExW(
            lp_existing_file_name: *const u16,
            lp_new_file_name: *const u16,
            dw_flags: u32,
        ) -> i32;
    }

    const MOVEFILE_REPLACE_EXISTING: u32 = 0x1;
    const MOVEFILE_WRITE_THROUGH: u32 = 0x8;

    let src_wide: Vec<u16> = src.as_os_str().encode_wide().chain(Some(0)).collect();
    let dst_wide: Vec<u16> = dst.as_os_str().encode_wide().chain(Some(0)).collect();

    // SAFETY: Both pointers are valid null-terminated UTF-16 strings for the duration of the call.
    let ok = unsafe {
        MoveFileExW(
            src_wide.as_ptr(),
            dst_wide.as_ptr(),
            MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
        )
    };
    if ok != 0 {
        Ok(())
    } else {
        Err(std::io::Error::last_os_error())
    }
}

/// Writes `content` to `path` atomically via a unique sibling temp file and atomic replace,
/// serialized with a process-wide mutex so concurrent saves never race on temp paths.
pub(crate) fn write_atomic(path: &Path, content: &[u8]) -> std::io::Result<()> {
    static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

    let _guard = write_atomic_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)?;
        }
    }
    let file_name = path
        .file_name()
        .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::InvalidInput, "Missing filename"))?
        .to_string_lossy();
    let seq = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let tmp_name = format!("{file_name}.tmp.{}.{seq}", std::process::id());
    let tmp_path = path.with_file_name(tmp_name);

    if let Err(err) = fs::write(&tmp_path, content) {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }

    #[cfg(windows)]
    let replace_res = atomic_replace_file(&tmp_path, path);
    #[cfg(not(windows))]
    let replace_res = fs::rename(&tmp_path, path);

    if let Err(err) = replace_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }

    Ok(())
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
                decrypt_config_secrets(&mut cfg);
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
/// Non-empty API keys are transparently encrypted with Windows DPAPI on disk.
pub fn save_config(config_file: &Path, cfg: &AppConfig) -> std::io::Result<()> {
    let mut sanitized = cfg.clone();
    sanitized.sanitize();
    encrypt_config_secrets(&mut sanitized)?;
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

/// Finds an available TCP port starting from `start_port` on localhost (`127.0.0.1`).
pub fn find_available_port(start_port: u16, max_attempts: u16) -> u16 {
    for offset in 0..max_attempts {
        let port = start_port.saturating_add(offset);
        if TcpListener::bind(("127.0.0.1", port)).is_ok() {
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
