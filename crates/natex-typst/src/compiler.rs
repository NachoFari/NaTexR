//! Typst compiler invocation, root document detection, and human diagnostic parsing.

use std::path::{Component, Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use natex_core::AppPaths;
use regex::Regex;
use serde::{Deserialize, Serialize};
use tokio::process::Command;
use tokio::time::timeout;
use tracing::{debug, warn};

const TYPST_TIMEOUT_SECS: u64 = 60;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Result of a Typst compilation run.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TypstCompileResult {
    pub success: bool,
    pub pdf_file: Option<String>,
    pub compiled_file: Option<String>,
    pub has_warnings: bool,
    pub warning_log: String,
    pub log: String,
    pub error_line: Option<usize>,
}

impl TypstCompileResult {
    fn failure(log: impl Into<String>, compiled_file: Option<String>, error_line: Option<usize>) -> Self {
        Self {
            success: false,
            pdf_file: None,
            compiled_file,
            has_warnings: false,
            warning_log: String::new(),
            log: log.into(),
            error_line,
        }
    }
}

/// Result of a live Typst SVG compilation run (for typst.app-style zero-flicker preview).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TypstSvgResult {
    pub success: bool,
    pub pages: Vec<String>,
    pub page_count: usize,
    pub compiled_file: Option<String>,
    pub has_warnings: bool,
    pub warning_log: String,
    pub log: String,
    pub error_line: Option<usize>,
}

impl TypstSvgResult {
    fn failure(log: impl Into<String>, compiled_file: Option<String>, error_line: Option<usize>) -> Self {
        Self {
            success: false,
            pages: Vec::new(),
            page_count: 0,
            compiled_file,
            has_warnings: false,
            warning_log: String::new(),
            log: log.into(),
            error_line,
        }
    }
}

/// Resolves the `typst` executable by checking `compiler_dir/typst.exe` (or `typst`) first,
/// then falling back to `PATH` via `which::which("typst")`.
pub fn resolve_typst_exe(compiler_dir: &Path) -> Option<PathBuf> {
    let exe_name = if cfg!(windows) { "typst.exe" } else { "typst" };
    let bundled = compiler_dir.join(exe_name);
    if bundled.is_file() {
        return Some(bundled);
    }
    which::which("typst").ok()
}

/// Determines whether to compile `req_file` directly or delegate to `main.typ`.
///
/// Compiles `main.typ` when `req_file == "main.typ"` or when `main.typ` exists in `proj_dir`
/// and `#include`s `req_file` as a chapter/module. Otherwise, if `req_file` ends with `.typ`
/// and either `main.typ` does not exist or `code` contains `#set`, `= `, or `#import`,
/// compiles `req_file` directly.
pub fn detect_typst_target(proj_dir: &Path, req_file: &str, code: &str) -> String {
    let normalized_req = normalize_rel_path(req_file);
    if normalized_req.is_empty() || normalized_req == "main.typ" {
        return "main.typ".to_string();
    }

    let main_path = proj_dir.join("main.typ");
    let main_exists = main_path.is_file();

    if main_exists {
        if let Ok(main_content) = std::fs::read_to_string(&main_path) {
            if main_includes_file(&main_content, &normalized_req) {
                return "main.typ".to_string();
            }
        }
    }

    if normalized_req.ends_with(".typ") {
        let is_standalone = !main_exists || has_typst_preamble_or_heading(code);
        if is_standalone {
            return normalized_req;
        }
    }

    if main_exists {
        "main.typ".to_string()
    } else {
        normalized_req
    }
}

/// Extracts the primary error line number from Typst `--diagnostic-format human` output.
///
/// Prioritizes `┌─ <file>:<line>:<col>` markers inside `error:` blocks before falling back
/// to any `┌─ <file>:<line>:<col>` marker.
pub fn extract_typst_error_line(log_text: &str) -> Option<usize> {
    if log_text.trim().is_empty() {
        return None;
    }

    let box_re = Regex::new(r"┌─\s+.+?:(\d+):(\d+)").ok()?;

    // First pass: look for `┌─ file:line:col` following an `error:` header.
    let mut in_error_block = false;
    for line in log_text.lines() {
        let trimmed = line.trim_start();
        if trimmed.starts_with("error:") {
            in_error_block = true;
            continue;
        }
        if trimmed.starts_with("warning:") {
            in_error_block = false;
            continue;
        }
        if in_error_block {
            if let Some(caps) = box_re.captures(line) {
                if let Ok(line_num) = caps[1].parse::<usize>() {
                    return Some(line_num);
                }
            }
        }
    }

    // Second pass: any `┌─ file:line:col` diagnostic location.
    if let Some(caps) = box_re.captures(log_text) {
        if let Ok(line_num) = caps[1].parse::<usize>() {
            return Some(line_num);
        }
    }

    None
}

/// Saves `code` to `req_file` inside `proj_dir`, detects the root compilation target,
/// and compiles it to PDF using `typst`.
pub async fn compile_typst(
    paths: &AppPaths,
    proj_dir: &Path,
    req_file: &str,
    code: &str,
) -> TypstCompileResult {
    let safe_req = match sanitize_rel_path(if req_file.trim().is_empty() {
        "main.typ"
    } else {
        req_file.trim()
    }) {
        Some(p) => p,
        None => {
            return TypstCompileResult::failure(
                "Error: Ruta de archivo inválida.",
                None,
                None,
            );
        }
    };

    let target_file_path = proj_dir.join(&safe_req);
    if let Some(parent) = target_file_path.parent() {
        if let Err(e) = tokio::fs::create_dir_all(parent).await {
            return TypstCompileResult::failure(
                format!("Error al crear directorio del proyecto: {e}"),
                None,
                None,
            );
        }
    }

    if let Err(e) = tokio::fs::write(&target_file_path, code).await {
        return TypstCompileResult::failure(
            format!("Error al guardar {safe_req}: {e}"),
            None,
            None,
        );
    }

    let compile_target = detect_typst_target(proj_dir, &safe_req, code);
    run_typst_compile(paths, proj_dir, &compile_target).await
}

/// Compiles an existing Typst file in `proj_dir` without modifying its contents (for voice/quick builds).
pub async fn compile_simple_typst(
    paths: &AppPaths,
    proj_dir: &Path,
    target: &str,
) -> TypstCompileResult {
    let safe_target = match sanitize_rel_path(if target.trim().is_empty() {
        "main.typ"
    } else {
        target.trim()
    }) {
        Some(p) => p,
        None => {
            return TypstCompileResult::failure(
                "Error: Ruta de archivo inválida.",
                None,
                None,
            );
        }
    };

    run_typst_compile(paths, proj_dir, &safe_target).await
}

/// Writes `code` to `req_file` and compiles directly to vector SVG pages for instant live preview.
pub async fn compile_typst_svg(
    paths: &AppPaths,
    proj_dir: &Path,
    req_file: &str,
    code: &str,
) -> TypstSvgResult {
    let req_trimmed = req_file.trim();
    let req_effective = if req_trimmed.is_empty() { "main.typ" } else { req_trimmed };

    let Some(safe_req) = sanitize_rel_path(req_effective) else {
        return TypstSvgResult::failure("Error: Ruta de archivo inválida.", None, None);
    };

    let target_path = proj_dir.join(&safe_req);
    if let Some(parent) = target_path.parent() {
        if let Err(e) = tokio::fs::create_dir_all(parent).await {
            return TypstSvgResult::failure(
                format!("Error al crear directorio del proyecto: {e}"),
                None,
                None,
            );
        }
    }
    if let Err(e) = tokio::fs::write(&target_path, code).await {
        return TypstSvgResult::failure(
            format!("Error al guardar {safe_req}: {e}"),
            None,
            None,
        );
    }

    let compile_target = detect_typst_target(proj_dir, &safe_req, code);
    let Some(typst_exe) = resolve_typst_exe(&paths.compiler_dir) else {
        return TypstSvgResult::failure(
            "Error: Compilador Typst no encontrado en compiler/typst.exe ni en PATH.",
            Some(compile_target),
            None,
        );
    };

    // Clean up any leftover live preview SVGs before compiling
    if let Ok(mut entries) = tokio::fs::read_dir(proj_dir).await {
        while let Ok(Some(entry)) = entries.next_entry().await {
            if let Some(name) = entry.file_name().to_str() {
                if name.starts_with(".natex_live_") && name.ends_with(".svg") {
                    let _ = tokio::fs::remove_file(entry.path()).await;
                }
            }
        }
    }

    let mut cmd = Command::new(&typst_exe);
    cmd.arg("compile")
        .arg("--format")
        .arg("svg")
        .arg("--diagnostic-format")
        .arg("human")
        .arg(&compile_target)
        .arg(".natex_live_{p}.svg")
        .current_dir(proj_dir)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = match timeout(Duration::from_secs(TYPST_TIMEOUT_SECS), cmd.output()).await {
        Ok(Ok(out)) => out,
        Ok(Err(e)) => {
            return TypstSvgResult::failure(
                format!("Error al ejecutar typst: {e}"),
                Some(compile_target),
                None,
            );
        }
        Err(_) => {
            return TypstSvgResult::failure(
                "Error: La vista previa Typst excedió el tiempo límite.",
                Some(compile_target),
                None,
            );
        }
    };

    let stderr = String::from_utf8_lossy(&output.stderr);
    let stdout = String::from_utf8_lossy(&output.stdout);
    let combined_log = [stderr.trim(), stdout.trim()]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("\n");

    let mut numbered_pages: Vec<(usize, PathBuf)> = Vec::new();
    if let Ok(mut entries) = tokio::fs::read_dir(proj_dir).await {
        while let Ok(Some(entry)) = entries.next_entry().await {
            if let Some(name) = entry.file_name().to_str() {
                if let Some(rest) = name.strip_prefix(".natex_live_") {
                    if let Some(num_str) = rest.strip_suffix(".svg") {
                        if let Ok(page_num) = num_str.parse::<usize>() {
                            numbered_pages.push((page_num, entry.path()));
                        }
                    }
                }
            }
        }
    }
    numbered_pages.sort_by_key(|(n, _)| *n);

    let mut pages = Vec::with_capacity(numbered_pages.len());
    for (_, path) in numbered_pages {
        if let Ok(svg_content) = tokio::fs::read_to_string(&path).await {
            pages.push(svg_content);
        }
        let _ = tokio::fs::remove_file(&path).await;
    }

    if output.status.success() && !pages.is_empty() {
        let has_warnings = combined_log.to_lowercase().contains("warning:");
        let page_count = pages.len();
        TypstSvgResult {
            success: true,
            pages,
            page_count,
            compiled_file: Some(compile_target),
            has_warnings,
            warning_log: if has_warnings { combined_log } else { String::new() },
            log: String::new(),
            error_line: None,
        }
    } else {
        let err_line = extract_typst_error_line(&combined_log);
        let final_log = if combined_log.is_empty() {
            "La compilación Typst falló sin salida de diagnóstico.".to_string()
        } else {
            combined_log
        };
        TypstSvgResult::failure(final_log, Some(compile_target), err_line)
    }
}

async fn run_typst_compile(
    paths: &AppPaths,
    proj_dir: &Path,
    compile_target: &str,
) -> TypstCompileResult {
    let Some(typst_exe) = resolve_typst_exe(&paths.compiler_dir) else {
        return TypstCompileResult::failure(
            "Error: Compilador Typst no encontrado en compiler/typst.exe ni en PATH.",
            Some(compile_target.to_string()),
            None,
        );
    };

    let target_rel = Path::new(compile_target);
    let pdf_rel = target_rel.with_extension("pdf");
    let pdf_rel_str = pdf_rel.to_string_lossy().replace('\\', "/");

    debug!(
        exe = %typst_exe.display(),
        cwd = %proj_dir.display(),
        target = %compile_target,
        output = %pdf_rel_str,
        "Running typst compile"
    );

    let mut cmd = Command::new(&typst_exe);
    cmd.arg("compile")
        .arg("--diagnostic-format")
        .arg("human")
        .arg(compile_target)
        .arg(&pdf_rel_str)
        .current_dir(proj_dir)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = match timeout(Duration::from_secs(TYPST_TIMEOUT_SECS), cmd.output()).await {
        Ok(Ok(out)) => out,
        Ok(Err(e)) => {
            warn!(error = %e, "Failed to spawn typst");
            return TypstCompileResult::failure(
                format!("Error al ejecutar typst: {e}"),
                Some(compile_target.to_string()),
                None,
            );
        }
        Err(_) => {
            warn!("Typst compilation timed out after {TYPST_TIMEOUT_SECS}s");
            return TypstCompileResult::failure(
                format!("Error: La compilación Typst excedió el tiempo límite de {TYPST_TIMEOUT_SECS} segundos."),
                Some(compile_target.to_string()),
                None,
            );
        }
    };

    let stdout_str = String::from_utf8_lossy(&output.stdout);
    let stderr_str = String::from_utf8_lossy(&output.stderr);
    let raw_log = combine_logs(&stdout_str, &stderr_str);

    let pdf_exists = proj_dir.join(&pdf_rel).is_file();
    let success = output.status.success() && pdf_exists;

    let has_warnings = raw_log
        .lines()
        .any(|line| line.trim_start().starts_with("warning:"));
    let warning_log = if has_warnings {
        raw_log.clone()
    } else {
        String::new()
    };

    let error_line = if success {
        None
    } else {
        extract_typst_error_line(&raw_log)
    };

    let final_log = if raw_log.is_empty() {
        if success {
            "Compilación Typst exitosa.".to_string()
        } else {
            format!(
                "La compilación Typst falló (código de salida: {:?}).",
                output.status.code()
            )
        }
    } else {
        raw_log
    };

    TypstCompileResult {
        success,
        pdf_file: if success { Some(pdf_rel_str) } else { None },
        compiled_file: Some(compile_target.to_string()),
        has_warnings,
        warning_log,
        log: final_log,
        error_line,
    }
}

fn normalize_rel_path(p: &str) -> String {
    let replaced = p.trim().replace('\\', "/");
    replaced.strip_prefix("./").unwrap_or(&replaced).to_string()
}

fn sanitize_rel_path(p: &str) -> Option<String> {
    let norm = normalize_rel_path(p);
    if norm.is_empty() {
        return None;
    }
    let path = Path::new(&norm);
    for comp in path.components() {
        match comp {
            Component::Normal(_) => {}
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    Some(norm)
}

fn has_typst_preamble_or_heading(code: &str) -> bool {
    code.contains("#set")
        || code.contains("#import")
        || code.lines().any(|line| {
            let t = line.trim_start();
            t.starts_with("= ") || t.starts_with("== ")
        })
}

fn main_includes_file(main_content: &str, req_file: &str) -> bool {
    let escaped = regex::escape(req_file);
    let pattern = format!(r#"(?m)^[^\n/]*#include\s+["'](?:\./)?{escaped}["']"#);
    Regex::new(&pattern)
        .map(|re| re.is_match(main_content))
        .unwrap_or(false)
}

fn combine_logs(stdout: &str, stderr: &str) -> String {
    let out = stdout.trim();
    let err = stderr.trim();
    match (out.is_empty(), err.is_empty()) {
        (true, true) => String::new(),
        (false, true) => out.to_string(),
        (true, false) => err.to_string(),
        (false, false) => format!("{out}\n{err}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_error_line_from_typst_human_diagnostic() {
        let log = "\
warning: unused variable
  ┌─ main.typ:3:5
  │
3 │ #let x = 1
  │      ^

error: unknown variable: foo
  ┌─ main.typ:12:5
  │
12│   #foo
  │    ^^^
";
        assert_eq!(extract_typst_error_line(log), Some(12));
    }

    #[test]
    fn detects_main_when_included() {
        let dir = std::env::temp_dir().join("natex_typst_test_detect");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("main.typ"), "#include \"cap1.typ\"\n").unwrap();

        let target = detect_typst_target(&dir, "cap1.typ", "= Capítulo 1\nContenido");
        assert_eq!(target, "main.typ");

        let standalone = detect_typst_target(&dir, "extra.typ", "#set page(paper: \"a4\")\n= Extra");
        assert_eq!(standalone, "extra.typ");

        let _ = std::fs::remove_dir_all(&dir);
    }
}
