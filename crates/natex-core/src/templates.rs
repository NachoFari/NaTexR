//! Template listing, application onto projects, and saving user templates.

use crate::config::{AppPaths, EngineKind, ProjectMeta};
use crate::projects::{
    copy_dir_contents, has_invalid_segment_edge, is_symlink_or_reparse, is_windows_reserved_name,
    resolve_safe_project_path, CoreError, MAX_SEGMENT_CHARS,
};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Component, Path, PathBuf};

/// Metadata describing a built-in or user template.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TemplateInfo {
    pub id: String,
    pub name: String,
    #[serde(rename = "type")]
    pub template_type: String,
    pub engine: EngineKind,
}

/// Categorized list of available templates.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TemplateList {
    pub built_in: Vec<TemplateInfo>,
    pub user: Vec<TemplateInfo>,
}

/// Result of applying a template to a project.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ApplyTemplateResult {
    pub code: String,
    pub target_file: String,
    pub engine: EngineKind,
}

fn title_case_id(id: &str) -> String {
    id.replace('_', " ")
        .split_whitespace()
        .map(|word| {
            let mut chars = word.chars();
            match chars.next() {
                Some(first) => {
                    let upper: String = first.to_uppercase().collect();
                    let rest: String = chars.as_str().to_lowercase();
                    format!("{upper}{rest}")
                }
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn scan_templates_dir(dir: &Path, template_type: &str, forced_engine: Option<EngineKind>) -> Vec<TemplateInfo> {
    let mut items = Vec::new();
    if !dir.is_dir() {
        return items;
    }

    let mut entries: Vec<_> = match fs::read_dir(dir) {
        Ok(rd) => rd.filter_map(Result::ok).collect(),
        Err(_) => return items,
    };
    entries.sort_by_key(|e| e.file_name());

    for entry in entries {
        let p = entry.path();
        if !p.is_dir() {
            continue;
        }
        let id = entry.file_name().to_string_lossy().into_owned();
        if id.starts_with('.') {
            continue;
        }
        let engine = forced_engine.unwrap_or_else(|| ProjectMeta::load(&p).engine);
        items.push(TemplateInfo {
            name: title_case_id(&id),
            id,
            template_type: template_type.to_string(),
            engine,
        });
    }

    items
}

/// Lists built-in LaTeX templates (`templates/`), built-in Typst templates (`templates_typst/`),
/// and user templates (`user_templates/`).
pub fn list_templates(paths: &AppPaths, is_guest: bool) -> TemplateList {
    let mut built_in = scan_templates_dir(&paths.templates_dir, "built_in", Some(EngineKind::Latex));
    let mut typst_built_in =
        scan_templates_dir(&paths.typst_templates_dir, "built_in", Some(EngineKind::Typst));
    built_in.append(&mut typst_built_in);

    let user = if is_guest {
        Vec::new()
    } else {
        scan_templates_dir(&paths.user_templates_dir, "user", None)
    };

    TemplateList { built_in, user }
}

/// Validates a single-segment template ID or user template name.
pub(crate) fn validate_template_id(raw: &str) -> Result<String, CoreError> {
    let tid = raw.trim();
    if tid.is_empty()
        || tid.chars().count() > MAX_SEGMENT_CHARS
        || tid.contains("..")
        || tid.contains('/')
        || tid.contains('\\')
        || tid.contains(':')
        || tid.contains('\0')
        || tid.starts_with('.')
        || tid.starts_with('-')
        || has_invalid_segment_edge(tid)
        || is_windows_reserved_name(tid)
    {
        return Err(CoreError::InvalidPath(format!("Invalid template ID: '{raw}'")));
    }

    let mut comps = Path::new(tid).components();
    match (comps.next(), comps.next()) {
        (Some(Component::Normal(_)), None) => Ok(tid.to_string()),
        _ => Err(CoreError::InvalidPath(format!("Invalid template ID: '{raw}'"))),
    }
}

fn ensure_contained_template_dir(root: &Path, tid: &str) -> Option<PathBuf> {
    let candidate = root.join(tid);
    let meta = fs::symlink_metadata(&candidate).ok()?;
    if is_symlink_or_reparse(&meta) || !meta.is_dir() {
        return None;
    }
    let canon_root = root.canonicalize().ok()?;
    let canon_cand = candidate.canonicalize().ok()?;
    if !canon_cand.starts_with(&canon_root) || canon_cand == canon_root {
        return None;
    }
    Some(candidate)
}

fn find_template_dir(paths: &AppPaths, template_id: &str) -> Option<(PathBuf, EngineKind)> {
    if let Some(latex_dir) = ensure_contained_template_dir(&paths.templates_dir, template_id) {
        return Some((latex_dir, EngineKind::Latex));
    }
    if let Some(typst_dir) = ensure_contained_template_dir(&paths.typst_templates_dir, template_id)
    {
        return Some((typst_dir, EngineKind::Typst));
    }
    if let Some(user_dir) = ensure_contained_template_dir(&paths.user_templates_dir, template_id) {
        let engine = ProjectMeta::load(&user_dir).engine;
        return Some((user_dir, engine));
    }
    None
}

fn copy_supporting_files(tpl_dir: &Path, proj_dir: &Path, main_file: &str, overwrite: bool) -> std::io::Result<()> {
    for entry in fs::read_dir(tpl_dir)? {
        let entry = entry?;
        let fname = entry.file_name().to_string_lossy().into_owned();
        if !overwrite && fname == main_file {
            continue;
        }
        let s = entry.path();
        let meta = fs::symlink_metadata(&s)?;
        if is_symlink_or_reparse(&meta) {
            continue;
        }
        let d = proj_dir.join(&fname);
        if meta.is_file() {
            if overwrite || !d.exists() {
                fs::copy(&s, &d)?;
            }
        } else if meta.is_dir() && fname != ".history" && fname != ".git" {
            copy_dir_contents(&s, &d)?;
        }
    }
    Ok(())
}

/// Applies a template onto an existing project (`mode`: `"replace"` or `"new_file"`).
pub fn apply_template(
    paths: &AppPaths,
    proj_name: &str,
    template_id: &str,
    target_file: &str,
    mode: &str,
    new_filename: Option<&str>,
) -> Result<ApplyTemplateResult, CoreError> {
    let tid = validate_template_id(template_id)?;

    let (proj_dir, _) = resolve_safe_project_path(&paths.projects_dir, proj_name, None)?;
    let (tpl_dir, tpl_engine) = find_template_dir(paths, &tid)
        .ok_or_else(|| CoreError::NotFound(format!("Template '{tid}' not found")))?;

    let tpl_main_name = tpl_engine.main_file();
    let ext = match tpl_engine {
        EngineKind::Latex => ".tex",
        EngineKind::Typst => ".typ",
    };

    fs::create_dir_all(&proj_dir)?;

    let tpl_main_path = tpl_dir.join(tpl_main_name);
    let code = if tpl_main_path.is_file() {
        let bytes = fs::read(&tpl_main_path)?;
        String::from_utf8_lossy(&bytes).into_owned()
    } else {
        String::new()
    };

    let final_target = if mode == "new_file" {
        let raw_candidate = new_filename
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.replace(' ', "_"))
            .unwrap_or_else(|| format!("{tid}{ext}"));

        let base_only = Path::new(&raw_candidate)
            .file_name()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_else(|| format!("{tid}{ext}"));

        let candidate = if base_only.to_lowercase().ends_with(ext) {
            base_only
        } else {
            format!("{base_only}{ext}")
        };

        let stem = Path::new(&candidate)
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_else(|| tid.to_string());

        let mut chosen = candidate;
        let mut counter = 1usize;
        while proj_dir.join(&chosen).exists() {
            chosen = format!("{stem}_{counter}{ext}");
            counter += 1;
        }

        let (_, safe_new_opt) = resolve_safe_project_path(&paths.projects_dir, proj_name, Some(&chosen))?;
        let target_path = safe_new_opt.ok_or_else(|| CoreError::InvalidPath("Invalid target filename".into()))?;
        copy_supporting_files(&tpl_dir, &proj_dir, tpl_main_name, false)?;
        fs::write(&target_path, &code)?;
        chosen
    } else {
        let resolved_target = if target_file.trim().is_empty() {
            tpl_main_name.to_string()
        } else {
            let trimmed = target_file.trim();
            let (_, safe_opt) =
                resolve_safe_project_path(&paths.projects_dir, proj_name, Some(trimmed))?;
            if safe_opt.is_none() {
                return Err(CoreError::InvalidPath(format!(
                    "Invalid target file: '{trimmed}'"
                )));
            }
            trimmed.replace('\\', "/")
        };

        if resolved_target == "main.tex" || resolved_target == "main.typ" {
            copy_supporting_files(&tpl_dir, &proj_dir, tpl_main_name, true)?;
            let mut meta = ProjectMeta::load(&proj_dir);
            meta.engine = tpl_engine;
            meta.save(&proj_dir)?;
            tpl_main_name.to_string()
        } else {
            copy_supporting_files(&tpl_dir, &proj_dir, tpl_main_name, false)?;
            let (_, safe_target_opt) =
                resolve_safe_project_path(&paths.projects_dir, proj_name, Some(&resolved_target))?;
            let target_path =
                safe_target_opt.ok_or_else(|| CoreError::InvalidPath("Invalid target file".into()))?;
            if let Some(parent) = target_path.parent() {
                fs::create_dir_all(parent)?;
            }
            fs::write(&target_path, &code)?;
            resolved_target
        }
    };

    Ok(ApplyTemplateResult {
        code,
        target_file: final_target,
        engine: tpl_engine,
    })
}

/// Saves an existing project as a reusable user template in `user_templates/<name>/`.
/// Rejects invalid names, traversal attempts, and silent overwrites of existing templates.
pub fn save_user_template(paths: &AppPaths, proj_name: &str, name: &str) -> Result<(), CoreError> {
    let raw_clean = name.trim().replace(' ', "_");
    let clean_name = validate_template_id(&raw_clean)?;

    let (proj_dir, _) = resolve_safe_project_path(&paths.projects_dir, proj_name, None)?;
    if !proj_dir.is_dir() {
        return Err(CoreError::NotFound(format!("Project '{proj_name}' not found")));
    }

    fs::create_dir_all(&paths.user_templates_dir)?;
    let canon_root = paths.user_templates_dir.canonicalize()?;
    let dest = paths.user_templates_dir.join(&clean_name);

    if fs::symlink_metadata(&dest).is_ok() {
        return Err(CoreError::AlreadyExists(format!(
            "Template '{clean_name}' already exists"
        )));
    }

    fs::create_dir(&dest)?;
    let canon_dest = dest.canonicalize()?;
    if !canon_dest.starts_with(&canon_root) || canon_dest == canon_root {
        let _ = fs::remove_dir_all(&dest);
        return Err(CoreError::InvalidPath(
            "Template path escapes user templates directory".into(),
        ));
    }

    for entry in fs::read_dir(&proj_dir)? {
        let entry = entry?;
        let fname = entry.file_name().to_string_lossy().into_owned();
        if fname.to_lowercase().ends_with(".pdf")
            || (fname.starts_with('.') && fname != ProjectMeta::META_FILENAME)
        {
            continue;
        }
        let s = entry.path();
        let meta = fs::symlink_metadata(&s)?;
        if is_symlink_or_reparse(&meta) {
            continue;
        }
        let d = dest.join(&fname);
        if meta.is_file() {
            fs::copy(&s, &d)?;
        }
    }

    Ok(())
}
