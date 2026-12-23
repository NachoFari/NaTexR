//! Project management, safe path resolution, file tree CRUD, BibTeX scanning,
//! snapshots, assets, gallery, and GitHub update checks.

use crate::config::{
    write_atomic, AppPaths, EngineKind, LatexCompiler, ProjectMeta, APP_VERSION, GITHUB_REPO,
};
use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine as _;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fmt;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::Command;
use std::sync::OnceLock;
use std::time::{SystemTime, UNIX_EPOCH};
use walkdir::WalkDir;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

const IGNORED_AUX_SUFFIXES: &[&str] = &[
    ".pdf",
    ".synctex.gz",
    ".synctex",
    ".aux",
    ".log",
    ".out",
    ".toc",
    ".fls",
    ".fdb_latexmk",
    ".bbl",
    ".blg",
    ".xdv",
];

const IMAGE_EXTENSIONS: &[&str] = &[".png", ".jpg", ".jpeg", ".svg", ".webp", ".gif"];

/// Errors returned by `natex-core` operations.
#[derive(Debug)]
pub enum CoreError {
    InvalidPath(String),
    InvalidInput(String),
    NotFound(String),
    AlreadyExists(String),
    Forbidden(String),
    Io(std::io::Error),
    Zip(String),
    Base64(String),
}

impl fmt::Display for CoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            CoreError::InvalidPath(msg) => write!(f, "Invalid path: {msg}"),
            CoreError::InvalidInput(msg) => write!(f, "Invalid input: {msg}"),
            CoreError::NotFound(msg) => write!(f, "Not found: {msg}"),
            CoreError::AlreadyExists(msg) => write!(f, "Already exists: {msg}"),
            CoreError::Forbidden(msg) => write!(f, "Operation forbidden: {msg}"),
            CoreError::Io(err) => write!(f, "I/O error: {err}"),
            CoreError::Zip(msg) => write!(f, "ZIP error: {msg}"),
            CoreError::Base64(msg) => write!(f, "Base64 decode error: {msg}"),
        }
    }
}

impl std::error::Error for CoreError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            CoreError::Io(err) => Some(err),
            _ => None,
        }
    }
}

impl From<std::io::Error> for CoreError {
    fn from(err: std::io::Error) -> Self {
        CoreError::Io(err)
    }
}

/// Tree node representing a file or directory inside a project.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileNode {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub children: Option<Vec<FileNode>>,
}

/// Parsed BibTeX entry extracted from `.bib` files in a project.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BibEntry {
    pub key: String,
    #[serde(rename = "type")]
    pub entry_type: String,
    pub title: String,
    pub file: String,
}

/// Summary metadata for a project in the project list.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectDetails {
    pub name: String,
    pub engine: EngineKind,
    pub latex_compiler: LatexCompiler,
    pub tags: Vec<String>,
    pub mtime: f64,
    pub lines: usize,
    pub files: usize,
    pub has_pdf: bool,
    pub preview: String,
}

/// Full payload returned when loading a project file.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LoadedProject {
    pub success: bool,
    pub name: String,
    pub file: String,
    pub code: String,
    pub mtime: f64,
    pub files: Vec<FileNode>,
    pub bib_entries: Vec<BibEntry>,
    pub has_pdf: bool,
    pub pdf_file: Option<String>,
    pub engine: EngineKind,
    pub latex_compiler: LatexCompiler,
}

/// Snapshot summary metadata stored in `.history/`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SnapshotMeta {
    pub id: String,
    pub file: String,
    pub timestamp: f64,
    pub label: String,
    pub lines: usize,
    pub chars: usize,
    pub preview: String,
}

/// Full snapshot payload stored in `.history/<id>.json`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SnapshotFull {
    pub id: String,
    pub file: String,
    pub timestamp: f64,
    pub label: String,
    pub lines: usize,
    pub chars: usize,
    pub code: String,
}

/// Gallery image entry returned by `list_gallery_images`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GalleryImage {
    pub project: String,
    pub filename: String,
    pub size: u64,
    pub mtime: f64,
    pub url: String,
}

/// Result of checking GitHub Releases for a newer version.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateCheckResult {
    pub success: bool,
    pub current_version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub latest_version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub has_update: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_notes: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub download_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub releases_page: Option<String>,
    pub is_git_repo: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

fn bib_entry_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?i)@(\w+)\s*\{\s*([^,\s\}]+)\s*,").expect("valid regex"))
}

fn bib_title_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r#"(?i)title\s*=\s*[\{"]([^\}"]+)[\}"]"#).expect("valid regex"))
}

fn history_sanitize_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"[^a-zA-Z0-9_\-\.]").expect("valid regex"))
}

fn digits_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"\d+").expect("valid regex"))
}

pub(crate) fn is_ignored_file(name: &str) -> bool {
    if name.starts_with('.') {
        return true;
    }
    let lower = name.to_lowercase();
    IGNORED_AUX_SUFFIXES.iter().any(|ext| lower.ends_with(ext))
}

fn is_main_entrypoint(rel_path: &str) -> bool {
    let norm = rel_path.replace('\\', "/");
    norm == "main.tex" || norm == "main.typ"
}

fn file_mtime_secs(path: &Path) -> f64 {
    fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs_f64())
        .unwrap_or(0.0)
}

fn default_starter_code(engine: EngineKind) -> &'static str {
    match engine {
        EngineKind::Latex => {
            "\\documentclass{article}\n\\begin{document}\n¡Hola Mundo en LaTeX!\n\\end{document}"
        }
        EngineKind::Typst => "= Hola Mundo en Typst\n\nDocumento creado con NaTex.\n",
    }
}

fn is_windows_reserved_name(segment: &str) -> bool {
    let base = segment.split('.').next().unwrap_or(segment);
    let upper = base.trim_end().to_ascii_uppercase();
    matches!(
        upper.as_str(),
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

/// Validates and resolves a project directory and optional relative file path inside `projects_dir`,
/// preventing path traversal (`..`, leading `/` or `\`, drive prefixes, colons, reserved Windows names, and symlink escapes).
pub fn resolve_safe_project_path(
    projects_dir: &Path,
    proj_name: &str,
    rel_file: Option<&str>,
) -> Result<(PathBuf, Option<PathBuf>), CoreError> {
    let trimmed_proj = proj_name.trim();
    if trimmed_proj.is_empty()
        || trimmed_proj.starts_with('/')
        || trimmed_proj.starts_with('\\')
        || trimmed_proj.contains('/')
        || trimmed_proj.contains('\\')
        || trimmed_proj.contains(':')
        || trimmed_proj.contains('\0')
        || is_windows_reserved_name(trimmed_proj)
    {
        return Err(CoreError::InvalidPath(format!(
            "Invalid project name: '{proj_name}'"
        )));
    }

    let mut comps = Path::new(trimmed_proj).components();
    match (comps.next(), comps.next()) {
        (Some(Component::Normal(_)), None) => {}
        _ => {
            return Err(CoreError::InvalidPath(format!(
                "Invalid project name: '{proj_name}'"
            )));
        }
    }

    let proj_dir = projects_dir.join(trimmed_proj);

    // If projects_dir and proj_dir already exist on disk, verify canonical containment.
    if let (Ok(canon_root), Ok(canon_proj)) = (projects_dir.canonicalize(), proj_dir.canonicalize())
    {
        if !canon_proj.starts_with(&canon_root) || canon_proj == canon_root {
            return Err(CoreError::InvalidPath(
                "Project path escapes projects directory".to_string(),
            ));
        }
    }

    let Some(raw_rel) = rel_file else {
        return Ok((proj_dir, None));
    };

    let clean_rel = raw_rel.trim().trim_start_matches(['/', '\\']);
    if clean_rel.is_empty() || clean_rel.contains('\0') {
        return Err(CoreError::InvalidPath(
            "Relative file path cannot be empty".to_string(),
        ));
    }

    let mut target_rel = PathBuf::new();
    for segment in clean_rel.split(['/', '\\']) {
        if segment.is_empty() || segment == "." {
            continue;
        }
        if segment == ".." {
            return Err(CoreError::InvalidPath(format!(
                "Path traversal detected in '{raw_rel}'"
            )));
        }
        if segment.contains(':') || is_windows_reserved_name(segment) {
            return Err(CoreError::InvalidPath(format!(
                "Invalid path segment '{segment}' in '{raw_rel}'"
            )));
        }
        // Reject Windows drive prefixes, parent refs, or root segments embedded in a segment.
        let mut seg_comps = Path::new(segment).components();
        match (seg_comps.next(), seg_comps.next()) {
            (Some(Component::Normal(s)), None) => target_rel.push(s),
            _ => {
                return Err(CoreError::InvalidPath(format!(
                    "Invalid path segment '{segment}' in '{raw_rel}'"
                )));
            }
        }
    }

    if target_rel.as_os_str().is_empty() {
        return Err(CoreError::InvalidPath(format!(
            "Invalid relative path: '{raw_rel}'"
        )));
    }

    let target_abs = proj_dir.join(&target_rel);

    if let (Ok(canon_proj), Ok(canon_target)) = (proj_dir.canonicalize(), target_abs.canonicalize())
    {
        if !canon_target.starts_with(&canon_proj) {
            return Err(CoreError::InvalidPath(
                "Target path escapes project directory".to_string(),
            ));
        }
    }

    Ok((proj_dir, Some(target_abs)))
}

/// Lists all project folder names inside `projects_dir`, sorted alphabetically.
pub fn list_projects(projects_dir: &Path) -> Result<Vec<String>, CoreError> {
    if !projects_dir.exists() {
        return Ok(Vec::new());
    }
    let mut projects = Vec::new();
    for entry in fs::read_dir(projects_dir)? {
        let entry = entry?;
        let file_type = entry.file_type()?;
        if !file_type.is_dir() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        if !name.starts_with('.') {
            projects.push(name);
        }
    }
    projects.sort();
    Ok(projects)
}

/// Lists all projects with metadata (`engine`, `latex_compiler`, `mtime`, `lines`, `files`, `has_pdf`, `preview`),
/// sorted by modification time descending.
pub fn list_projects_details(projects_dir: &Path) -> Result<Vec<ProjectDetails>, CoreError> {
    let names = list_projects(projects_dir)?;
    let mut details = Vec::with_capacity(names.len());

    for name in names {
        let pdir = projects_dir.join(&name);
        let meta = ProjectMeta::load(&pdir);
        let main_filename = meta.engine.main_file();
        let main_path = pdir.join(main_filename);
        let pdf_path = pdir.join("main.pdf");

        let mtime = if main_path.is_file() {
            file_mtime_secs(&main_path)
        } else {
            0.0
        };

        let mut lines_cnt = 0usize;
        let mut preview = String::new();
        if main_path.is_file() {
            if let Ok(raw) = fs::read_to_string(&main_path) {
                lines_cnt = raw.lines().count();
                for ln in raw.lines() {
                    let trimmed = ln.trim();
                    if !trimmed.is_empty()
                        && !trimmed.starts_with("\\documentclass")
                        && !trimmed.starts_with("\\usepackage")
                    {
                        preview = if trimmed.chars().count() > 80 {
                            let truncated: String = trimmed.chars().take(80).collect();
                            format!("{truncated}...")
                        } else {
                            trimmed.to_string()
                        };
                        break;
                    }
                }
            }
        }

        let files_cnt = fs::read_dir(&pdir)
            .map(|rd| {
                rd.filter_map(Result::ok)
                    .filter(|e| {
                        let fname = e.file_name().to_string_lossy().into_owned();
                        fname != main_filename
                            && !fname.starts_with('.')
                            && !fname.to_lowercase().ends_with(".pdf")
                            && !fname.to_lowercase().ends_with(".synctex.gz")
                    })
                    .count()
            })
            .unwrap_or(0);

        details.push(ProjectDetails {
            name,
            engine: meta.engine,
            latex_compiler: meta.latex_compiler,
            tags: meta.tags,
            mtime,
            lines: lines_cnt,
            files: files_cnt,
            has_pdf: pdf_path.is_file(),
            preview,
        });
    }

    details.sort_by(|a, b| {
        b.mtime
            .partial_cmp(&a.mtime)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    Ok(details)
}

/// Recursively scans a project directory for the file tree (ignoring dotfiles and aux files)
/// and extracts BibTeX entries from `.bib` files.
pub fn scan_project_files(proj_dir: &Path) -> (Vec<FileNode>, Vec<BibEntry>) {
    let mut bib_entries = Vec::new();
    let mut seen_bib_keys = HashSet::new();

    if !proj_dir.exists() {
        return (Vec::new(), bib_entries);
    }

    fn scan_dir(
        cur_dir: &Path,
        rel_prefix: &str,
        bib_entries: &mut Vec<BibEntry>,
        seen_bib_keys: &mut HashSet<String>,
    ) -> Vec<FileNode> {
        let mut entries: Vec<_> = match fs::read_dir(cur_dir) {
            Ok(rd) => rd.filter_map(Result::ok).collect(),
            Err(_) => return Vec::new(),
        };
        entries.sort_by_key(|e| e.file_name());

        let mut items = Vec::new();
        for entry in entries {
            let name = entry.file_name().to_string_lossy().into_owned();
            if is_ignored_file(&name) {
                continue;
            }
            let full_p = entry.path();
            let rel_p = if rel_prefix.is_empty() {
                name.clone()
            } else {
                format!("{rel_prefix}/{name}")
            };
            let is_dir = full_p.is_dir();

            if is_dir {
                let children = scan_dir(&full_p, &rel_p, bib_entries, seen_bib_keys);
                items.push(FileNode {
                    name,
                    path: rel_p,
                    is_dir: true,
                    size: 0,
                    children: Some(children),
                });
            } else {
                let size = fs::metadata(&full_p).map(|m| m.len()).unwrap_or(0);
                if name.to_lowercase().ends_with(".bib") {
                    if let Ok(bytes) = fs::read(&full_p) {
                        let bcontent = String::from_utf8_lossy(&bytes);
                        for cap in bib_entry_regex().captures_iter(&bcontent) {
                            let btype = cap[1].to_lowercase();
                            if matches!(btype.as_str(), "comment" | "preamble" | "string") {
                                continue;
                            }
                            let bkey = cap[2].trim().to_string();
                            if !bkey.is_empty() && seen_bib_keys.insert(bkey.clone()) {
                                let match_end = cap.get(0).map(|m| m.end()).unwrap_or(0);
                                let snippet: String = bcontent[match_end..]
                                    .chars()
                                    .take(600)
                                    .collect();
                                let btitle = bib_title_regex()
                                    .captures(&snippet)
                                    .map(|tc| tc[1].trim().to_string())
                                    .unwrap_or_default();
                                bib_entries.push(BibEntry {
                                    key: bkey,
                                    entry_type: btype,
                                    title: btitle,
                                    file: rel_p.clone(),
                                });
                            }
                        }
                    }
                }
                items.push(FileNode {
                    name,
                    path: rel_p,
                    is_dir: false,
                    size,
                    children: None,
                });
            }
        }
        items
    }

    let files = scan_dir(proj_dir, "", &mut bib_entries, &mut seen_bib_keys);
    (files, bib_entries)
}

/// Loads a file inside an existing project. Returns `CoreError::NotFound` if the project directory does not exist.
pub fn load_project(
    projects_dir: &Path,
    proj_name: &str,
    req_file: Option<&str>,
) -> Result<LoadedProject, CoreError> {
    let (proj_dir, _) = resolve_safe_project_path(projects_dir, proj_name, None)?;
    if !proj_dir.is_dir() {
        return Err(CoreError::NotFound(format!(
            "Project '{proj_name}' not found"
        )));
    }
    let meta = ProjectMeta::load(&proj_dir);
    let default_main = meta.engine.main_file();

    let requested = req_file
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(default_main);

    let (actual_rel, target_path) =
        match resolve_safe_project_path(projects_dir, proj_name, Some(requested)) {
            Ok((_, Some(p))) => (requested.replace('\\', "/"), p),
            _ => {
                let (_, fallback) =
                    resolve_safe_project_path(projects_dir, proj_name, Some(default_main))?;
                (
                    default_main.to_string(),
                    fallback.expect("default main file must resolve"),
                )
            }
        };

    let mut code = String::new();
    let mut mtime = 0.0;

    if target_path.is_file() {
        mtime = file_mtime_secs(&target_path);
        let bytes = fs::read(&target_path)?;
        code = String::from_utf8_lossy(&bytes).into_owned();
    } else if actual_rel == "main.tex" || actual_rel == "main.typ" {
        let starter = default_starter_code(if actual_rel == "main.typ" {
            EngineKind::Typst
        } else {
            EngineKind::Latex
        });
        write_atomic(&target_path, starter.as_bytes())?;
        code = starter.to_string();
        mtime = file_mtime_secs(&target_path);
    }

    let (files, bib_entries) = scan_project_files(&proj_dir);

    let stem = Path::new(&actual_rel)
        .with_extension("")
        .to_string_lossy()
        .replace('\\', "/");
    let specific_pdf = format!("{stem}.pdf");

    let pdf_file = if actual_rel == default_main {
        if proj_dir.join("main.pdf").is_file() {
            Some("main.pdf".to_string())
        } else {
            None
        }
    } else if proj_dir.join(&specific_pdf).is_file() {
        Some(specific_pdf)
    } else if !code.contains("\\documentclass") && proj_dir.join("main.pdf").is_file() {
        Some("main.pdf".to_string())
    } else {
        None
    };

    Ok(LoadedProject {
        success: true,
        name: proj_name.to_string(),
        file: actual_rel,
        code,
        mtime,
        files,
        bib_entries,
        has_pdf: pdf_file.is_some(),
        pdf_file,
        engine: meta.engine,
        latex_compiler: meta.latex_compiler,
    })
}

/// Saves text content to a project file safely and returns `(normalized_rel_path, mtime)`.
pub fn save_file(
    projects_dir: &Path,
    proj_name: &str,
    req_file: &str,
    code: &str,
) -> Result<(String, f64), CoreError> {
    let (proj_dir, _) = resolve_safe_project_path(projects_dir, proj_name, None)?;
    let meta = ProjectMeta::load(&proj_dir);
    let default_main = meta.engine.main_file();

    let chosen_rel = if req_file.trim().is_empty() {
        default_main
    } else {
        req_file.trim()
    };

    let (_, target_opt) = resolve_safe_project_path(projects_dir, proj_name, Some(chosen_rel))?;
    let target_path = target_opt.ok_or_else(|| {
        CoreError::InvalidPath(format!("Invalid file path: '{chosen_rel}'"))
    })?;
    let actual_rel = chosen_rel.replace('\\', "/");

    fs::create_dir_all(&proj_dir)?;
    write_atomic(&target_path, code.as_bytes())?;
    let mtime = file_mtime_secs(&target_path);
    Ok((actual_rel, mtime))
}

/// Creates a new file or folder inside a project.
pub fn create_file_or_folder(
    projects_dir: &Path,
    proj_name: &str,
    filename: &str,
    is_folder: bool,
) -> Result<String, CoreError> {
    let (_, target_opt) = resolve_safe_project_path(projects_dir, proj_name, Some(filename))?;
    let target_path = target_opt.ok_or_else(|| {
        CoreError::InvalidPath("Target file path could not be resolved".to_string())
    })?;

    if is_folder {
        fs::create_dir_all(&target_path)?;
    } else {
        if let Some(parent) = target_path.parent() {
            fs::create_dir_all(parent)?;
        }
        if !target_path.exists() {
            let initial = if filename.ends_with(".tex") {
                format!("% {filename}\n")
            } else if filename.ends_with(".typ") {
                format!("// {filename}\n")
            } else {
                String::new()
            };
            fs::write(&target_path, initial)?;
        }
    }

    Ok(filename.replace('\\', "/"))
}

/// Deletes a file or directory inside a project, protecting `main.tex` and `main.typ`.
pub fn delete_file(
    projects_dir: &Path,
    proj_name: &str,
    filename: &str,
) -> Result<(), CoreError> {
    if is_main_entrypoint(filename.trim()) {
        return Err(CoreError::Forbidden(
            "Cannot delete the main entrypoint file".to_string(),
        ));
    }
    let (_, target_opt) = resolve_safe_project_path(projects_dir, proj_name, Some(filename))?;
    let target_path = target_opt
        .ok_or_else(|| CoreError::InvalidPath("Invalid target file path".to_string()))?;

    if target_path.is_file() {
        fs::remove_file(&target_path)?;
    } else if target_path.is_dir() {
        fs::remove_dir_all(&target_path)?;
    }
    Ok(())
}

/// Renames a file or folder inside a project, protecting `main.tex` and `main.typ`.
pub fn rename_file(
    projects_dir: &Path,
    proj_name: &str,
    old_name: &str,
    new_name: &str,
) -> Result<String, CoreError> {
    let old_clean = old_name.trim();
    let new_clean = new_name.trim();
    if old_clean.is_empty() || new_clean.is_empty() || is_main_entrypoint(old_clean) {
        return Err(CoreError::Forbidden(
            "Cannot rename this file".to_string(),
        ));
    }

    let final_new = if !new_clean.contains('/') && !new_clean.contains('\\') {
        if let Some(parent) = Path::new(old_clean).parent() {
            let p_str = parent.to_string_lossy().replace('\\', "/");
            if p_str.is_empty() {
                new_clean.to_string()
            } else {
                format!("{p_str}/{new_clean}")
            }
        } else {
            new_clean.to_string()
        }
    } else {
        new_clean.to_string()
    };

    let (_, old_opt) = resolve_safe_project_path(projects_dir, proj_name, Some(old_clean))?;
    let (_, new_opt) = resolve_safe_project_path(projects_dir, proj_name, Some(&final_new))?;
    let old_path = old_opt.ok_or_else(|| CoreError::InvalidPath("Invalid old path".into()))?;
    let new_path = new_opt.ok_or_else(|| CoreError::InvalidPath("Invalid new path".into()))?;

    if !old_path.exists() {
        return Err(CoreError::NotFound(format!("'{old_clean}' does not exist")));
    }

    if let Some(parent) = new_path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::rename(&old_path, &new_path)?;
    Ok(final_new.replace('\\', "/"))
}

/// Moves a file or folder into `dest_folder` (empty string means project root).
pub fn move_file(
    projects_dir: &Path,
    proj_name: &str,
    src: &str,
    dest_folder: &str,
) -> Result<String, CoreError> {
    let src_clean = src.trim();
    let dest_clean = dest_folder.trim().trim_matches(['/', '\\']);
    if src_clean.is_empty() || is_main_entrypoint(src_clean) {
        return Err(CoreError::Forbidden(
            "Cannot move the main entrypoint file".to_string(),
        ));
    }

    let (proj_dir, src_opt) = resolve_safe_project_path(projects_dir, proj_name, Some(src_clean))?;
    let src_path = src_opt.ok_or_else(|| CoreError::InvalidPath("Invalid source path".into()))?;
    if !src_path.exists() {
        return Err(CoreError::NotFound("Source item does not exist".into()));
    }

    let filename = src_path
        .file_name()
        .ok_or_else(|| CoreError::InvalidPath("Missing source filename".into()))?
        .to_string_lossy()
        .into_owned();

    let dest_dir = if dest_clean.is_empty() {
        proj_dir.clone()
    } else {
        let (_, d_opt) = resolve_safe_project_path(projects_dir, proj_name, Some(dest_clean))?;
        d_opt.ok_or_else(|| CoreError::InvalidPath("Invalid destination folder".into()))?
    };

    let dest_path = dest_dir.join(&filename);
    if src_path == dest_path {
        return Ok(src_clean.replace('\\', "/"));
    }
    if src_path.is_dir() && dest_path.starts_with(&src_path) {
        return Err(CoreError::Forbidden(
            "Cannot move a folder inside itself".to_string(),
        ));
    }
    if dest_path.exists() {
        return Err(CoreError::AlreadyExists(format!(
            "'{filename}' already exists in destination folder"
        )));
    }

    fs::create_dir_all(&dest_dir)?;
    fs::rename(&src_path, &dest_path)?;

    let new_rel = if dest_clean.is_empty() {
        filename
    } else {
        format!("{dest_clean}/{filename}")
    };
    Ok(new_rel.replace('\\', "/"))
}

/// Copies regular files (and subdirectories) from `src_dir` into `dst_dir`.
pub(crate) fn copy_dir_contents(src_dir: &Path, dst_dir: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dst_dir)?;
    for entry in fs::read_dir(src_dir)? {
        let entry = entry?;
        let s_path = entry.path();
        let d_path = dst_dir.join(entry.file_name());
        if s_path.is_file() {
            fs::copy(&s_path, &d_path)?;
        } else if s_path.is_dir() {
            copy_dir_contents(&s_path, &d_path)?;
        }
    }
    Ok(())
}

/// Creates a new project with the specified engine, optional template ID, and LaTeX compiler.
pub fn create_project(
    paths: &AppPaths,
    name: &str,
    mut engine: EngineKind,
    template: Option<&str>,
    latex_compiler: LatexCompiler,
) -> Result<String, CoreError> {
    let clean_name = name.trim().replace(' ', "_");
    if clean_name.is_empty() {
        return Err(CoreError::InvalidInput("Project name is required".into()));
    }
    let (proj_dir, _) = resolve_safe_project_path(&paths.projects_dir, &clean_name, None)?;
    if proj_dir.exists() {
        return Err(CoreError::AlreadyExists(format!(
            "Project '{clean_name}' already exists"
        )));
    }
    fs::create_dir_all(&proj_dir)?;

    let tpl_id = template.map(str::trim).filter(|s| !s.is_empty());
    if let Some(tid) = tpl_id {
        if tid.contains("..") || tid.contains('/') || tid.contains('\\') {
            return Err(CoreError::InvalidPath("Invalid template ID".into()));
        }
        let candidates = [
            (paths.templates_dir.join(tid), Some(EngineKind::Latex)),
            (paths.typst_templates_dir.join(tid), Some(EngineKind::Typst)),
            (paths.user_templates_dir.join(tid), None),
        ];
        if let Some((tpl_dir, detected_engine)) = candidates.into_iter().find(|(p, _)| p.is_dir())
        {
            copy_dir_contents(&tpl_dir, &proj_dir)?;
            if let Some(eng) = detected_engine {
                engine = eng;
            } else if tpl_dir.join("main.typ").is_file() && !tpl_dir.join("main.tex").is_file() {
                engine = EngineKind::Typst;
            }
        } else {
            let main_file = proj_dir.join(engine.main_file());
            fs::write(&main_file, default_starter_code(engine))?;
        }
    } else {
        let main_file = proj_dir.join(engine.main_file());
        fs::write(&main_file, default_starter_code(engine))?;
    }

    let meta = ProjectMeta {
        engine,
        latex_compiler,
        tags: Vec::new(),
        auto_resolved_engine: None,
        auto_probe_count: 0,
    };
    meta.save(&proj_dir)?;
    Ok(clean_name)
}

/// Uploads a Base64-encoded binary asset into a project.
pub fn upload_base64(
    projects_dir: &Path,
    proj_name: &str,
    filename: &str,
    b64data: &str,
) -> Result<String, CoreError> {
    let mut fname = filename.trim().to_string();
    if fname.is_empty() {
        fname = "imagen.png".to_string();
    }

    let (_, dest_opt) = resolve_safe_project_path(projects_dir, proj_name, Some(&fname))?;
    let dest_file = dest_opt.ok_or_else(|| {
        CoreError::InvalidPath(format!("Invalid upload filename: '{fname}'"))
    })?;
    let actual_name = fname;

    let payload = match b64data.split_once(',') {
        Some((_, after)) => after,
        None => b64data,
    };

    let bytes = BASE64_STANDARD
        .decode(payload.trim())
        .map_err(|e| CoreError::Base64(e.to_string()))?;

    if let Some(parent) = dest_file.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(&dest_file, bytes)?;
    Ok(actual_name.replace('\\', "/"))
}

/// Renames an asset file and updates references in `main.tex` and/or `main.typ`.
pub fn rename_asset(
    projects_dir: &Path,
    proj_name: &str,
    old_rel: &str,
    new_base: &str,
) -> Result<(String, String), CoreError> {
    let old_clean = old_rel.trim().replace('\\', "/");
    let mut new_base_clean = Path::new(new_base.trim())
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();

    if old_clean.is_empty() || new_base_clean.is_empty() {
        return Err(CoreError::InvalidInput("Invalid asset names".into()));
    }

    let old_ext = Path::new(&old_clean)
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy().to_lowercase()))
        .unwrap_or_default();
    let new_ext = Path::new(&new_base_clean)
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy().to_lowercase()))
        .unwrap_or_default();

    if new_ext.is_empty() && !old_ext.is_empty() {
        new_base_clean.push_str(&old_ext);
    }

    let old_dir = Path::new(&old_clean)
        .parent()
        .map(|p| p.to_string_lossy().replace('\\', "/"))
        .unwrap_or_default();
    let new_rel = if old_dir.is_empty() {
        new_base_clean
    } else {
        format!("{old_dir}/{new_base_clean}")
    };

    let (proj_dir, old_opt) = resolve_safe_project_path(projects_dir, proj_name, Some(&old_clean))?;
    let (_, new_opt) = resolve_safe_project_path(projects_dir, proj_name, Some(&new_rel))?;
    let old_path = old_opt.ok_or_else(|| CoreError::InvalidPath("Invalid old asset path".into()))?;
    let new_path = new_opt.ok_or_else(|| CoreError::InvalidPath("Invalid new asset path".into()))?;

    if !old_path.exists() {
        return Err(CoreError::NotFound(
            "Original asset file does not exist".into(),
        ));
    }
    if new_path.exists() && old_clean != new_rel {
        return Err(CoreError::AlreadyExists(
            "An asset with that name already exists".into(),
        ));
    }

    fs::rename(&old_path, &new_path)?;

    for entry_file in ["main.tex", "main.typ"] {
        let entry_path = proj_dir.join(entry_file);
        if entry_path.is_file() {
            if let Ok(content) = fs::read_to_string(&entry_path) {
                if content.contains(&old_clean) {
                    let updated = content.replace(&old_clean, &new_rel);
                    let _ = fs::write(&entry_path, updated);
                }
            }
        }
    }

    Ok((old_clean, new_rel))
}

/// Deletes an asset file inside a project, protecting `main.tex` and `main.typ`.
pub fn delete_asset(
    projects_dir: &Path,
    proj_name: &str,
    req_asset: &str,
) -> Result<(), CoreError> {
    let (_, dest_opt) = resolve_safe_project_path(projects_dir, proj_name, Some(req_asset))?;
    let dest_file =
        dest_opt.ok_or_else(|| CoreError::InvalidPath("Invalid asset path".into()))?;

    if dest_file.is_file() {
        let fname = dest_file
            .file_name()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default();
        if fname == "main.tex" || fname == "main.typ" {
            return Err(CoreError::Forbidden(
                "Cannot delete main entrypoint file".into(),
            ));
        }
        fs::remove_file(&dest_file)?;
        return Ok(());
    }

    Err(CoreError::NotFound("Asset does not exist".into()))
}

fn percent_encode_query_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char);
            }
            _ => {
                out.push_str(&format!("%{byte:02X}"));
            }
        }
    }
    out
}

/// Lists image assets across the specified projects.
pub fn list_gallery_images(projects_dir: &Path, target_projects: &[String]) -> Vec<GalleryImage> {
    let mut images = Vec::new();
    if !projects_dir.is_dir() {
        return images;
    }

    for proj in target_projects {
        let Ok((p_dir, _)) = resolve_safe_project_path(projects_dir, proj, None) else {
            continue;
        };
        if !p_dir.is_dir() {
            continue;
        }

        let mut entries: Vec<_> = WalkDir::new(&p_dir)
            .into_iter()
            .filter_entry(|e| {
                let name = e.file_name().to_string_lossy();
                e.depth() == 0 || !name.starts_with('.')
            })
            .filter_map(Result::ok)
            .filter(|e| e.file_type().is_file())
            .collect();

        entries.sort_by(|a, b| a.path().cmp(b.path()));

        for entry in entries {
            let f_path = entry.path();
            let fname_lower = entry.file_name().to_string_lossy().to_lowercase();
            if !IMAGE_EXTENSIONS.iter().any(|ext| fname_lower.ends_with(ext)) {
                continue;
            }
            let Ok(rel) = f_path.strip_prefix(&p_dir) else {
                continue;
            };
            let rel_str = rel.to_string_lossy().replace('\\', "/");
            if let Ok(meta) = fs::metadata(f_path) {
                let mtime = meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map(|d| d.as_secs_f64())
                    .unwrap_or(0.0);
                let url = format!(
                    "/api/project/asset?name={}&file={}",
                    percent_encode_query_component(proj),
                    percent_encode_query_component(&rel_str)
                );
                images.push(GalleryImage {
                    project: proj.clone(),
                    filename: rel_str,
                    size: meta.len(),
                    mtime,
                    url,
                });
            }
        }
    }

    images
}

fn history_safe_file_prefix(rel_file: &str) -> String {
    let norm = if rel_file.trim().is_empty() {
        "main.tex".to_string()
    } else {
        rel_file.replace('\\', "/").trim_matches('/').to_string()
    };
    history_sanitize_regex()
        .replace_all(&norm, "__")
        .into_owned()
}

/// Saves a deduplicated file snapshot inside `<proj_dir>/.history/`, keeping at most 25 per file.
pub fn save_snapshot(proj_dir: &Path, rel_file: &str, code: &str, label: &str) -> Option<String> {
    if code.is_empty() {
        return None;
    }

    let hist_dir = proj_dir.join(".history");
    fs::create_dir_all(&hist_dir).ok()?;

    let prefix = history_safe_file_prefix(rel_file);
    let needle = format!("{prefix}__");

    let mut existing: Vec<String> = fs::read_dir(&hist_dir)
        .ok()?
        .filter_map(Result::ok)
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            if name.starts_with(&needle) && name.ends_with(".json") {
                Some(name)
            } else {
                None
            }
        })
        .collect();
    existing.sort_by(|a, b| b.cmp(a));

    if let Some(latest_name) = existing.first() {
        if let Ok(raw) = fs::read_to_string(hist_dir.join(latest_name)) {
            if let Ok(latest_obj) = serde_json::from_str::<SnapshotFull>(&raw) {
                if latest_obj.code == code {
                    return Some(latest_name.trim_end_matches(".json").to_string());
                }
            }
        }
    }

    let ts_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()?
        .as_millis();
    let snap_id = format!("{prefix}__{ts_ms}");
    let snap_path = hist_dir.join(format!("{snap_id}.json"));

    let file_label = if rel_file.trim().is_empty() {
        "main.tex"
    } else {
        rel_file
    };
    let snap_obj = SnapshotFull {
        id: snap_id.clone(),
        file: file_label.to_string(),
        timestamp: (ts_ms as f64) / 1000.0,
        label: if label.trim().is_empty() {
            "Snapshot".to_string()
        } else {
            label.to_string()
        },
        lines: code.lines().count(),
        chars: code.chars().count(),
        code: code.to_string(),
    };

    let json = serde_json::to_string(&snap_obj).ok()?;
    fs::write(&snap_path, json).ok()?;

    if existing.len() >= 25 {
        for old_file in &existing[24..] {
            let _ = fs::remove_file(hist_dir.join(old_file));
        }
    }

    Some(snap_id)
}

/// Lists all snapshots for `rel_file` inside `<proj_dir>/.history/`, newest first.
pub fn list_snapshots(proj_dir: &Path, rel_file: &str) -> Vec<SnapshotMeta> {
    let hist_dir = proj_dir.join(".history");
    if !hist_dir.is_dir() {
        return Vec::new();
    }

    let prefix = history_safe_file_prefix(rel_file);
    let needle = format!("{prefix}__");

    let mut files: Vec<String> = match fs::read_dir(&hist_dir) {
        Ok(rd) => rd
            .filter_map(Result::ok)
            .filter_map(|e| {
                let name = e.file_name().to_string_lossy().into_owned();
                if name.starts_with(&needle) && name.ends_with(".json") {
                    Some(name)
                } else {
                    None
                }
            })
            .collect(),
        Err(_) => return Vec::new(),
    };
    files.sort_by(|a, b| b.cmp(a));

    let mut result = Vec::with_capacity(files.len());
    for fname in files {
        if let Ok(raw) = fs::read_to_string(hist_dir.join(&fname)) {
            if let Ok(obj) = serde_json::from_str::<SnapshotFull>(&raw) {
                let preview: String = obj.code.chars().take(220).collect();
                result.push(SnapshotMeta {
                    id: if obj.id.is_empty() {
                        fname.trim_end_matches(".json").to_string()
                    } else {
                        obj.id
                    },
                    file: obj.file,
                    timestamp: obj.timestamp,
                    label: obj.label,
                    lines: obj.lines,
                    chars: obj.chars,
                    preview,
                });
            }
        }
    }

    result
}

/// Reads the full snapshot content by ID from `<proj_dir>/.history/`.
pub fn get_snapshot_content(proj_dir: &Path, snap_id: &str) -> Option<SnapshotFull> {
    let clean_id = history_sanitize_regex().replace_all(snap_id, "");
    if clean_id.is_empty() {
        return None;
    }
    let snap_file = proj_dir.join(".history").join(format!("{clean_id}.json"));
    if !snap_file.is_file() {
        return None;
    }
    let raw = fs::read_to_string(snap_file).ok()?;
    serde_json::from_str::<SnapshotFull>(&raw).ok()
}

/// Compares a remote release tag against `APP_VERSION` numerically.
pub fn is_newer_version(latest_tag: &str, current_version: &str) -> bool {
    let tag_clean = latest_tag.trim_start_matches(['v', '.']);
    let v_latest: Vec<u64> = digits_regex()
        .find_iter(tag_clean)
        .filter_map(|m| m.as_str().parse::<u64>().ok())
        .collect();
    let v_current: Vec<u64> = digits_regex()
        .find_iter(current_version)
        .filter_map(|m| m.as_str().parse::<u64>().ok())
        .collect();

    if !v_latest.is_empty() && !v_current.is_empty() {
        v_latest > v_current
    } else {
        !tag_clean.is_empty() && tag_clean != current_version
    }
}

/// Builds an `UpdateCheckResult` from a parsed GitHub Release JSON payload.
pub fn parse_github_release_json(base_dir: &Path, rel_data: &serde_json::Value) -> UpdateCheckResult {
    let is_git = base_dir.join(".git").exists();
    let tag_name = rel_data
        .get("tag_name")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let has_update = is_newer_version(&tag_name, APP_VERSION);

    let latest_version = if tag_name.is_empty() {
        format!("v{APP_VERSION}")
    } else {
        tag_name
    };

    UpdateCheckResult {
        success: true,
        current_version: format!("v{APP_VERSION}"),
        latest_version: Some(latest_version),
        has_update: Some(has_update),
        release_name: Some(
            rel_data
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
        ),
        release_notes: Some(
            rel_data
                .get("body")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
        ),
        download_url: Some(format!(
            "https://github.com/{GITHUB_REPO}/releases/latest/download/NaTexR.exe"
        )),
        releases_page: Some(format!("https://github.com/{GITHUB_REPO}/releases")),
        is_git_repo: is_git,
        error: None,
    }
}

/// Queries GitHub Releases for `GITHUB_REPO` to check whether a newer version is available.
pub fn check_update(base_dir: &Path) -> UpdateCheckResult {
    let is_git = base_dir.join(".git").exists();
    let url = format!("https://api.github.com/repos/{GITHUB_REPO}/releases/latest");

    let mut cmd = Command::new("curl");
    cmd.args([
        "-sSL",
        "--max-time",
        "8",
        "-H",
        "User-Agent: NaTex-Studio",
        &url,
    ]);
    #[cfg(windows)]
    {
        cmd.creation_flags(crate::config::CREATE_NO_WINDOW);
    }

    match cmd.output() {
        Ok(out) if out.status.success() => {
            let body = String::from_utf8_lossy(&out.stdout);
            match serde_json::from_str::<serde_json::Value>(&body) {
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
            }
        }
        Ok(out) => {
            let err_msg = String::from_utf8_lossy(&out.stderr).trim().to_string();
            UpdateCheckResult {
                success: false,
                current_version: format!("v{APP_VERSION}"),
                latest_version: None,
                has_update: None,
                release_name: None,
                release_notes: None,
                download_url: None,
                releases_page: None,
                is_git_repo: is_git,
                error: Some(if err_msg.is_empty() {
                    format!("GitHub request failed with status {}", out.status)
                } else {
                    format!("No se pudo conectar con GitHub: {err_msg}")
                }),
            }
        }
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
