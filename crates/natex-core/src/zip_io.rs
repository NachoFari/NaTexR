//! In-memory ZIP export and Base64 ZIP import with Zip Slip protection and root-folder flattening.

use crate::config::{AppPaths, EngineKind, ProjectMeta};
use crate::projects::{
    has_invalid_segment_edge, is_ignored_file, is_symlink_or_reparse, is_windows_reserved_name,
    resolve_safe_project_path, CoreError, MAX_REL_PATH_CHARS, MAX_SEGMENT_CHARS,
};
use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine as _;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{Cursor, Read, Write};
use std::path::Path;
use std::sync::OnceLock;
use walkdir::WalkDir;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

const MAX_ZIP_ENTRIES: usize = 500;
const MAX_ZIP_FILE_BYTES: u64 = 25 * 1024 * 1024;
const MAX_ZIP_TOTAL_BYTES: u64 = 150 * 1024 * 1024;
const MAX_ZIP_RATIO: u64 = 100;
const MAX_ZIP_RATIO_THRESHOLD: u64 = 1024 * 1024;
const MAX_ZIP_EXPORT_BYTES: u64 = 200 * 1024 * 1024;

/// Result returned after importing a `.zip` archive as a new project.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportZipResult {
    pub project_name: String,
    pub extracted_count: usize,
    pub engine: EngineKind,
}

fn sanitize_proj_name_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"[^a-zA-Z0-9_\-áéíóúÁÉÍÓÚñÑ ]").expect("valid regex"))
}

/// Packages a project into an in-memory ZIP archive, excluding dotfiles, symlinks,
/// and auxiliary build files, with a total export size cap.
pub fn export_project_zip(projects_dir: &Path, proj_name: &str) -> Result<Vec<u8>, CoreError> {
    let (proj_dir, _) = resolve_safe_project_path(projects_dir, proj_name, None)?;
    if !proj_dir.is_dir() {
        return Err(CoreError::NotFound(format!(
            "Project '{proj_name}' does not exist"
        )));
    }

    let mut buffer = Cursor::new(Vec::new());
    {
        let mut writer = ZipWriter::new(&mut buffer);
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        let mut total_bytes: u64 = 0;

        let walker = WalkDir::new(&proj_dir)
            .follow_links(false)
            .into_iter()
            .filter_entry(|entry| {
                if entry.depth() == 0 {
                    return true;
                }
                if entry.file_type().is_symlink() {
                    return false;
                }
                if let Ok(meta) = fs::symlink_metadata(entry.path()) {
                    if is_symlink_or_reparse(&meta) {
                        return false;
                    }
                }
                let name = entry.file_name().to_string_lossy();
                !is_ignored_file(&name)
            });

        for entry in walker.filter_map(Result::ok) {
            if !entry.file_type().is_file() {
                continue;
            }
            let full_path = entry.path();
            let Ok(meta) = fs::symlink_metadata(full_path) else {
                continue;
            };
            if is_symlink_or_reparse(&meta) || !meta.is_file() {
                continue;
            }
            let Ok(rel_path) = full_path.strip_prefix(&proj_dir) else {
                continue;
            };
            let arc_name = rel_path.to_string_lossy().replace('\\', "/");
            if arc_name.is_empty() {
                continue;
            }

            let remaining = MAX_ZIP_EXPORT_BYTES.saturating_sub(total_bytes);
            if meta.len() > remaining {
                return Err(CoreError::Zip(
                    "Project exceeds maximum export size (200 MB)".into(),
                ));
            }

            let mut bytes = Vec::new();
            File::open(full_path)?
                .take(remaining.saturating_add(1))
                .read_to_end(&mut bytes)?;
            if bytes.len() as u64 > remaining {
                return Err(CoreError::Zip(
                    "Project exceeds maximum export size (200 MB)".into(),
                ));
            }
            total_bytes = total_bytes.saturating_add(bytes.len() as u64);

            writer
                .start_file(arc_name, options)
                .map_err(|e| CoreError::Zip(e.to_string()))?;
            writer.write_all(&bytes)?;
        }

        writer
            .finish()
            .map_err(|e| CoreError::Zip(e.to_string()))?;
    }

    Ok(buffer.into_inner())
}

fn is_safe_zip_member(raw_name: &str) -> Option<String> {
    if raw_name.contains('\0') {
        return None;
    }
    let norm = raw_name.replace('\\', "/");
    let trimmed = norm.trim_matches('/');
    if trimmed.is_empty()
        || trimmed.starts_with("__MACOSX/")
        || trimmed.chars().count() > MAX_REL_PATH_CHARS
    {
        return None;
    }

    let segments: Vec<&str> = trimmed.split('/').collect();
    for seg in &segments {
        if seg.is_empty()
            || *seg == "."
            || *seg == ".."
            || seg.starts_with('.')
            || seg.starts_with('-')
            || seg.contains(':')
            || has_invalid_segment_edge(seg)
            || is_windows_reserved_name(seg)
            || seg.chars().count() > MAX_SEGMENT_CHARS
        {
            return None;
        }
    }

    Some(trimmed.to_string())
}

/// Imports a Base64-encoded `.zip` archive as a new project with Zip Slip protection
/// and automatic single-root-folder flattening.
pub fn import_project_zip(
    paths: &AppPaths,
    raw_filename: &str,
    custom_proj_name: Option<&str>,
    b64data: &str,
) -> Result<ImportZipResult, CoreError> {
    if b64data.trim().is_empty() {
        return Err(CoreError::InvalidInput(
            "No .zip archive content received".into(),
        ));
    }

    let payload = match b64data.split_once(',') {
        Some((_, after)) => after,
        None => b64data,
    };
    let zip_bytes = BASE64_STANDARD
        .decode(payload.trim())
        .map_err(|e| CoreError::Base64(e.to_string()))?;

    let fallback_stem = Path::new(if raw_filename.trim().is_empty() {
        "Proyecto_Importado.zip"
    } else {
        raw_filename.trim()
    })
    .file_stem()
    .map(|s| s.to_string_lossy().into_owned())
    .unwrap_or_else(|| "Proyecto_Importado".to_string());

    let raw_base = custom_proj_name
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&fallback_stem);

    let sanitized = sanitize_proj_name_regex()
        .replace_all(raw_base, "")
        .trim()
        .replace(' ', "_");
    let clean_name = if sanitized.is_empty() {
        "Proyecto_Importado".to_string()
    } else {
        sanitized
    };

    fs::create_dir_all(&paths.projects_dir)?;
    let mut final_proj_name = clean_name.clone();
    let mut counter = 1usize;
    while paths.projects_dir.join(&final_proj_name).exists() {
        final_proj_name = format!("{clean_name}_{counter}");
        counter += 1;
    }

    let (proj_dir, _) = resolve_safe_project_path(&paths.projects_dir, &final_proj_name, None)?;
    let mut archive =
        ZipArchive::new(Cursor::new(zip_bytes)).map_err(|e| CoreError::Zip(e.to_string()))?;

    if archive.len() > MAX_ZIP_ENTRIES {
        return Err(CoreError::Zip(format!(
            "ZIP archive has too many entries (max {MAX_ZIP_ENTRIES})"
        )));
    }

    let mut valid_indices: Vec<(usize, String)> = Vec::new();
    let mut declared_total: u64 = 0;
    for idx in 0..archive.len() {
        let file = archive
            .by_index(idx)
            .map_err(|e| CoreError::Zip(e.to_string()))?;
        if file.is_dir() {
            continue;
        }
        let Some(safe_rel) = is_safe_zip_member(file.name()) else {
            continue;
        };
        let uncompressed = file.size();
        let compressed = file.compressed_size();
        if uncompressed > MAX_ZIP_FILE_BYTES {
            return Err(CoreError::Zip(format!(
                "ZIP entry '{}' exceeds max uncompressed file size (25 MB)",
                safe_rel
            )));
        }
        if uncompressed > MAX_ZIP_RATIO_THRESHOLD
            && file.compression() != CompressionMethod::Stored
            && (compressed == 0 || uncompressed / compressed > MAX_ZIP_RATIO)
        {
            return Err(CoreError::Zip(format!(
                "ZIP entry '{}' rejected: suspicious compression ratio",
                safe_rel
            )));
        }
        declared_total = declared_total.saturating_add(uncompressed);
        if declared_total > MAX_ZIP_TOTAL_BYTES {
            return Err(CoreError::Zip(
                "ZIP archive exceeds max total uncompressed size (150 MB)".into(),
            ));
        }
        valid_indices.push((idx, safe_rel));
    }

    if valid_indices.is_empty() {
        return Err(CoreError::Zip("The .zip archive is empty".into()));
    }

    // Detect if all entries share a single top-level directory and flatten it.
    let mut first_parts = HashSet::new();
    let mut all_have_slash = true;
    for (_, rel) in &valid_indices {
        if let Some((first, _)) = rel.split_once('/') {
            first_parts.insert(first.to_string());
        } else {
            all_have_slash = false;
            break;
        }
    }

    let strip_prefix = if all_have_slash && first_parts.len() == 1 {
        first_parts.into_iter().next().map(|p| format!("{p}/"))
    } else {
        None
    };

    fs::create_dir_all(&proj_dir)?;
    let mut extracted_count = 0usize;
    let mut total_extracted: u64 = 0;

    let extract_res: Result<(), CoreError> = (|| {
        for (idx, rel) in valid_indices {
            let stripped = match &strip_prefix {
                Some(prefix) => rel.strip_prefix(prefix).unwrap_or(&rel),
                None => &rel,
            };
            if stripped.is_empty() {
                continue;
            }

            let Ok((_, Some(dest_path))) =
                resolve_safe_project_path(&paths.projects_dir, &final_proj_name, Some(stripped))
            else {
                continue;
            };

            if let Some(parent) = dest_path.parent() {
                fs::create_dir_all(parent)?;
            }

            let member = archive
                .by_index(idx)
                .map_err(|e| CoreError::Zip(e.to_string()))?;
            let compressed_sz = member.compressed_size();
            let compression = member.compression();
            let remaining = MAX_ZIP_TOTAL_BYTES.saturating_sub(total_extracted);
            let file_limit = MAX_ZIP_FILE_BYTES.min(remaining);

            let mut out_bytes = Vec::new();
            member
                .take(file_limit.saturating_add(1))
                .read_to_end(&mut out_bytes)?;

            let actual_sz = out_bytes.len() as u64;
            if actual_sz > file_limit {
                return Err(CoreError::Zip(
                    "ZIP archive exceeds maximum allowed uncompressed size".into(),
                ));
            }
            if actual_sz > MAX_ZIP_RATIO_THRESHOLD
                && compression != CompressionMethod::Stored
                && (compressed_sz == 0 || actual_sz / compressed_sz > MAX_ZIP_RATIO)
            {
                return Err(CoreError::Zip(
                    "ZIP entry rejected: suspicious actual compression ratio".into(),
                ));
            }

            total_extracted = total_extracted.saturating_add(actual_sz);
            fs::write(&dest_path, out_bytes)?;
            extracted_count += 1;
        }
        Ok(())
    })();

    if let Err(err) = extract_res {
        let _ = fs::remove_dir_all(&proj_dir);
        return Err(err);
    }

    let main_tex_path = proj_dir.join("main.tex");
    let main_typ_path = proj_dir.join("main.typ");

    if !main_tex_path.is_file() && !main_typ_path.is_file() {
        let mut root_tex_files = Vec::new();
        let mut root_typ_files = Vec::new();

        if let Ok(rd) = fs::read_dir(&proj_dir) {
            for entry in rd.filter_map(Result::ok) {
                let p = entry.path();
                if p.is_file() {
                    let fname = entry.file_name().to_string_lossy().into_owned();
                    let lower = fname.to_lowercase();
                    if lower.ends_with(".tex") {
                        root_tex_files.push(fname);
                    } else if lower.ends_with(".typ") {
                        root_typ_files.push(fname);
                    }
                }
            }
        }
        root_tex_files.sort();
        root_typ_files.sort();

        if !root_tex_files.is_empty() {
            let mut chosen = None;
            for tf in &root_tex_files {
                if let Ok(bytes) = fs::read(proj_dir.join(tf)) {
                    if String::from_utf8_lossy(&bytes).contains("\\documentclass") {
                        chosen = Some(tf.clone());
                        break;
                    }
                }
            }
            let src = chosen.unwrap_or_else(|| root_tex_files[0].clone());
            fs::copy(proj_dir.join(src), &main_tex_path)?;
        } else if !root_typ_files.is_empty() {
            fs::copy(proj_dir.join(&root_typ_files[0]), &main_typ_path)?;
        } else {
            fs::write(
                &main_tex_path,
                "\\documentclass{article}\n\\begin{document}\nProyecto importado en NaTex.\n\\end{document}",
            )?;
        }
    }

    let meta = ProjectMeta::load(&proj_dir);
    meta.save(&proj_dir)?;

    Ok(ImportZipResult {
        project_name: final_proj_name,
        extracted_count,
        engine: meta.engine,
    })
}
