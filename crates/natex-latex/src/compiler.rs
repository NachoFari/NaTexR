//! LaTeX compilation engine detection, preamble analysis, root resolution, and execution.

use std::fs;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant, SystemTime};

use natex_core::{AppPaths, LatexCompiler};
use regex::Regex;
use serde::{Deserialize, Serialize};

#[cfg(windows)]
use natex_core::config::CREATE_NO_WINDOW;
#[cfg(windows)]
use std::os::windows::process::CommandExt;

const COMPILE_TIMEOUT: Duration = Duration::from_secs(90);

/// Discovered LaTeX toolchain binaries on the host system.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AvailableLatexEngines {
    pub tectonic: Option<PathBuf>,
    pub pdflatex: Option<PathBuf>,
    pub xelatex: Option<PathBuf>,
    pub lualatex: Option<PathBuf>,
    pub latexmk: Option<PathBuf>,
    pub biber: Option<PathBuf>,
    pub makeindex: Option<PathBuf>,
}

impl AvailableLatexEngines {
    /// Returns `true` if at least one primary PDF-producing LaTeX engine is available.
    pub fn has_any_engine(&self) -> bool {
        self.tectonic.is_some()
            || self.pdflatex.is_some()
            || self.xelatex.is_some()
            || self.lualatex.is_some()
    }
}

/// Static analysis of a LaTeX preamble for engine selection and extra build steps.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PreambleAnalysis {
    pub uses_biber: bool,
    pub uses_minted: bool,
    pub uses_pdflatex_only: bool,
}

/// Structured result returned by `compile_latex`.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct CompileResult {
    pub success: bool,
    pub pdf_file: Option<String>,
    pub compiled_file: String,
    pub engine_used: String,
    pub has_warnings: bool,
    pub warning_log: String,
    pub log: String,
    pub error_line: Option<usize>,
    pub hint: Option<String>,
}

/// Checks `compiler_dir` and system `PATH` (plus common Windows TeX Live / MiKTeX locations)
/// to locate all available LaTeX engines and auxiliary tools.
pub fn detect_available_engines(compiler_dir: &Path) -> AvailableLatexEngines {
    let tectonic_name = if cfg!(windows) {
        "tectonic.exe"
    } else {
        "tectonic"
    };
    let local_tectonic = compiler_dir.join(tectonic_name);
    let tectonic = if local_tectonic.is_file() {
        Some(local_tectonic)
    } else {
        which::which("tectonic").ok()
    };

    AvailableLatexEngines {
        tectonic,
        pdflatex: find_tex_tool("pdflatex", compiler_dir),
        xelatex: find_tex_tool("xelatex", compiler_dir),
        lualatex: find_tex_tool("lualatex", compiler_dir),
        latexmk: find_tex_tool("latexmk", compiler_dir),
        biber: find_tex_tool("biber", compiler_dir),
        makeindex: find_tex_tool("makeindex", compiler_dir),
    }
}

/// Searches bundled `compiler_dir/TinyTeX`, then `PATH`, then common Windows TeX Live / MiKTeX dirs.
fn find_tex_tool(name: &str, compiler_dir: &Path) -> Option<PathBuf> {
    #[cfg(windows)]
    let exe_name = format!("{name}.exe");
    #[cfg(not(windows))]
    let exe_name = name.to_string();

    // 1. Bundled portable TinyTeX inside compiler/TinyTeX (or compiler/.TinyTeX)
    for root_name in ["TinyTeX", ".TinyTeX"] {
        for arch in ["windows", "win32", "x86_64-linux", "universal-darwin"] {
            let bundled = compiler_dir.join(root_name).join("bin").join(arch).join(&exe_name);
            if bundled.is_file() {
                return Some(bundled);
            }
        }
    }

    // 2. System PATH
    if let Ok(found) = which::which(name) {
        return Some(found);
    }

    #[cfg(windows)]
    {
        let exe = format!("{name}.exe");

        // Common TeX Live installations: C:\texlive\<year>\bin\windows\<tool>.exe
        let texlive_root = Path::new(r"C:\texlive");
        if let Ok(entries) = fs::read_dir(texlive_root) {
            let mut years: Vec<PathBuf> = entries
                .filter_map(|e| e.ok().map(|ent| ent.path()))
                .filter(|p| p.is_dir())
                .collect();
            years.sort();
            years.reverse(); // Prefer newest TeX Live year first.
            for year_dir in years {
                for arch in ["windows", "win32"] {
                    let candidate = year_dir.join("bin").join(arch).join(&exe);
                    if candidate.is_file() {
                        return Some(candidate);
                    }
                }
            }
        }

        // Common MiKTeX installations.
        let mut miktex_dirs: Vec<PathBuf> = Vec::new();
        if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
            miktex_dirs.push(PathBuf::from(local_app).join(r"Programs\MiKTeX\miktex\bin\x64"));
        }
        if let Ok(prog_files) = std::env::var("ProgramFiles") {
            miktex_dirs.push(PathBuf::from(&prog_files).join(r"MiKTeX\miktex\bin\x64"));
            miktex_dirs.push(PathBuf::from(&prog_files).join(r"MiKTeX 2.9\miktex\bin\x64"));
        }
        if let Ok(prog_x86) = std::env::var("ProgramFiles(x86)") {
            miktex_dirs.push(PathBuf::from(prog_x86).join(r"MiKTeX\miktex\bin"));
        }

        for dir in miktex_dirs {
            let candidate = dir.join(&exe);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }

    None
}

/// Normalizes a relative path without requiring it to exist on disk.
fn normalize_rel_path(path: &Path) -> String {
    let mut parts: Vec<String> = Vec::new();
    for comp in path.components() {
        match comp {
            Component::Normal(s) => {
                if let Some(st) = s.to_str() {
                    parts.push(st.to_string());
                }
            }
            Component::ParentDir => {
                parts.pop();
            }
            Component::CurDir | Component::RootDir | Component::Prefix(_) => {}
        }
    }
    parts.join("/")
}

/// Determines which `.tex` file in `proj_dir` should be compiled as the root document:
/// 1. `% !TeX root = <relpath>` in the first 10 lines of `code`.
/// 2. `req_file` itself if `code` contains `\documentclass`.
/// 3. `main.tex` if it exists and contains `\documentclass`.
/// 4. Any root-level `.tex` file in `proj_dir` containing `\documentclass`.
pub fn detect_compile_target(proj_dir: &Path, req_file: &str, code: &str) -> String {
    let root_re =
        Regex::new(r"(?i)^\s*%\s*!TeX\s+root\s*=\s*(.+?)\s*$").expect("valid TeX root regex");

    // 1. Check `% !TeX root = <relpath>` in top 10 lines.
    for line in code.lines().take(10) {
        if let Some(caps) = root_re.captures(line) {
            let raw_rel = caps[1].trim().trim_matches('"').trim_matches('\'');
            if !raw_rel.is_empty() {
                let req_parent = Path::new(req_file).parent().unwrap_or_else(|| Path::new(""));
                let joined_from_req = normalize_rel_path(&req_parent.join(raw_rel));
                if !joined_from_req.is_empty() && proj_dir.join(&joined_from_req).is_file() {
                    return joined_from_req;
                }
                let joined_from_proj = normalize_rel_path(Path::new(raw_rel));
                if !joined_from_proj.is_empty() && proj_dir.join(&joined_from_proj).is_file() {
                    return joined_from_proj;
                }
            }
        }
    }

    // 2. If current buffer has `\documentclass`, compile it directly.
    if code.contains(r"\documentclass") {
        return req_file.replace('\\', "/");
    }

    // 3. Check `main.tex`.
    if req_file != "main.tex" {
        let main_path = proj_dir.join("main.tex");
        if let Ok(main_code) = fs::read_to_string(&main_path) {
            if main_code.contains(r"\documentclass") {
                return "main.tex".to_string();
            }
        }
    }

    // 4. Scan root `.tex` files in `proj_dir` deterministically.
    if let Ok(entries) = fs::read_dir(proj_dir) {
        let mut tex_files: Vec<String> = entries
            .filter_map(|e| e.ok())
            .filter(|e| e.path().is_file())
            .filter_map(|e| {
                let name = e.file_name().to_string_lossy().to_string();
                if name.to_lowercase().ends_with(".tex") {
                    Some(name)
                } else {
                    None
                }
            })
            .collect();
        tex_files.sort();

        for name in tex_files {
            if let Ok(content) = fs::read_to_string(proj_dir.join(&name)) {
                if content.contains(r"\documentclass") {
                    return name;
                }
            }
        }
    }

    req_file.replace('\\', "/")
}

/// Strips unescaped `%` comments from LaTeX source lines for accurate preamble inspection.
fn strip_tex_comments(code: &str) -> String {
    let mut out = String::with_capacity(code.len());
    for line in code.lines() {
        let bytes = line.as_bytes();
        let mut end = bytes.len();
        for i in 0..bytes.len() {
            if bytes[i] == b'%' {
                let mut backslashes = 0usize;
                let mut j = i;
                while j > 0 && bytes[j - 1] == b'\\' {
                    backslashes += 1;
                    j -= 1;
                }
                if backslashes % 2 == 0 {
                    end = i;
                    break;
                }
            }
        }
        out.push_str(&line[..end]);
        out.push('\n');
    }
    out
}

/// Inspects LaTeX preamble directives to detect `biber`, `minted`/`--shell-escape`,
/// and `pdflatex`-specific encodings (`inputenc`/`fontenc` without `fontspec`).
pub fn analyze_preamble(code: &str) -> PreambleAnalysis {
    let stripped = strip_tex_comments(code);

    let biblatex_re = Regex::new(r"\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\bbiblatex\b[^}]*\}")
        .expect("valid biblatex regex");
    let biber_opt_re = Regex::new(r"\bbackend\s*=\s*biber\b").expect("valid backend=biber regex");

    let uses_biber = biblatex_re.captures_iter(&stripped).any(|caps| {
        caps.get(1)
            .map(|m| biber_opt_re.is_match(m.as_str()))
            .unwrap_or(false)
    });

    let minted_re = Regex::new(r"\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\bminted\b[^}]*\}")
        .expect("valid minted regex");
    let uses_minted = minted_re.is_match(&stripped) || code.contains("--shell-escape");

    let inputenc_fontenc_re =
        Regex::new(r"\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\b(inputenc|fontenc)\b[^}]*\}")
            .expect("valid inputenc/fontenc regex");
    let fontspec_re = Regex::new(r"\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\bfontspec\b[^}]*\}")
        .expect("valid fontspec regex");

    let uses_pdflatex_only =
        inputenc_fontenc_re.is_match(&stripped) && !fontspec_re.is_match(&stripped);

    PreambleAnalysis {
        uses_biber,
        uses_minted,
        uses_pdflatex_only,
    }
}

/// Removes benign system noise such as `Fontconfig error:` lines from compiler output.
pub fn clean_compiler_log(log_text: &str) -> String {
    if log_text.is_empty() {
        return String::new();
    }
    log_text
        .lines()
        .filter(|line| !line.contains("Fontconfig error:"))
        .collect::<Vec<_>>()
        .join("\n")
        .trim()
        .to_string()
}

/// Extracts the most relevant 1-based source line number from a LaTeX/Tectonic log,
/// ignoring benign `Overfull`/`Underfull` box warnings.
pub fn extract_compiler_error_line(log_text: &str) -> Option<usize> {
    if log_text.is_empty() {
        return None;
    }

    // 1. Explicit Tectonic error line (e.g., "error: main.tex:202:")
    let tectonic_err_re = Regex::new(r"(?m)^\s*error:\s*[^:\n]+:(\d+):").expect("valid regex");
    if let Some(caps) = tectonic_err_re.captures(log_text) {
        if let Ok(line) = caps[1].parse::<usize>() {
            return Some(line);
        }
    }

    // 2. Classic TeX error marker (e.g., "l.202")
    let tex_line_re = Regex::new(r"\bl\.(\d+)\b").expect("valid regex");
    if let Some(caps) = tex_line_re.captures(log_text) {
        if let Ok(line) = caps[1].parse::<usize>() {
            return Some(line);
        }
    }

    // 3. Generic ":<num>:" fallback, excluding Overfull/Underfull warnings.
    let overfull_re =
        Regex::new(r"(?i)\bwarning:\s*[^:\n]+:\d+:\s*(Overfull|Underfull)").expect("valid regex");
    let generic_re = Regex::new(r":(\d+):").expect("valid regex");
    for line in log_text.lines() {
        if overfull_re.is_match(line) {
            continue;
        }
        if let Some(caps) = generic_re.captures(line) {
            if let Ok(n) = caps[1].parse::<usize>() {
                return Some(n);
            }
        }
    }

    None
}

/// Executes a command in `cwd` with `CREATE_NO_WINDOW` (on Windows) and a strict timeout.
fn run_command_with_timeout(
    bin: &Path,
    args: &[&str],
    cwd: &Path,
    timeout: Duration,
) -> Result<(bool, String), String> {
    let mut cmd = Command::new(bin);
    cmd.args(args)
        .current_dir(cwd)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to start {:?}: {e}", bin))?;

    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();

    let stdout_handle = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut out) = stdout_pipe {
            let _ = out.read_to_end(&mut buf);
        }
        String::from_utf8_lossy(&buf).into_owned()
    });

    let stderr_handle = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut err) = stderr_pipe {
            let _ = err.read_to_end(&mut buf);
        }
        String::from_utf8_lossy(&buf).into_owned()
    });

    let start = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(st)) => break Some(st),
            Ok(None) => {
                if start.elapsed() >= timeout {
                    let _ = child.kill();
                    let _ = child.wait();
                    break None;
                }
                std::thread::sleep(Duration::from_millis(50));
            }
            Err(e) => {
                let _ = child.kill();
                return Err(format!("Error waiting for {:?}: {e}", bin));
            }
        }
    };

    let stdout_str = stdout_handle.join().unwrap_or_default();
    let stderr_str = stderr_handle.join().unwrap_or_default();

    match status {
        Some(st) => {
            let combined = format!("{stderr_str}\n{stdout_str}");
            Ok((st.success(), clean_compiler_log(&combined)))
        }
        None => Err(format!(
            "Compilation timed out after {} seconds.",
            timeout.as_secs()
        )),
    }
}

/// Selects the effective `LatexCompiler` and its binary path.
fn choose_engine(
    preferred: LatexCompiler,
    engines: &AvailableLatexEngines,
    analysis: &PreambleAnalysis,
) -> Result<(LatexCompiler, PathBuf), CompileResult> {
    match preferred {
        LatexCompiler::Auto => {
            if analysis.uses_pdflatex_only || analysis.uses_minted {
                if let Some(ref p) = engines.pdflatex {
                    return Ok((LatexCompiler::Pdflatex, p.clone()));
                }
            }
            if let Some(ref p) = engines.tectonic {
                Ok((LatexCompiler::Tectonic, p.clone()))
            } else if let Some(ref p) = engines.pdflatex {
                Ok((LatexCompiler::Pdflatex, p.clone()))
            } else if let Some(ref p) = engines.xelatex {
                Ok((LatexCompiler::Xelatex, p.clone()))
            } else if let Some(ref p) = engines.lualatex {
                Ok((LatexCompiler::Lualatex, p.clone()))
            } else {
                Err(CompileResult {
                    success: false,
                    engine_used: "none".to_string(),
                    log: "No LaTeX compiler found (checked Tectonic, pdfLaTeX, XeLaTeX, LuaLaTeX)."
                        .to_string(),
                    hint: Some(
                        "Place tectonic.exe in compiler/ or install TeX Live / MiKTeX."
                            .to_string(),
                    ),
                    ..Default::default()
                })
            }
        }
        LatexCompiler::Tectonic => engines
            .tectonic
            .clone()
            .map(|p| (LatexCompiler::Tectonic, p))
            .ok_or_else(|| CompileResult {
                success: false,
                engine_used: "tectonic".to_string(),
                log: "Tectonic compiler not found in compiler/ or PATH.".to_string(),
                hint: Some("Switch compiler to Auto or place tectonic.exe in compiler/.".into()),
                ..Default::default()
            }),
        LatexCompiler::Pdflatex => engines
            .pdflatex
            .clone()
            .map(|p| (LatexCompiler::Pdflatex, p))
            .ok_or_else(|| CompileResult {
                success: false,
                engine_used: "pdflatex".to_string(),
                log: "pdflatex not found in PATH or standard TeX Live / MiKTeX directories."
                    .to_string(),
                hint: Some("Install TeX Live or MiKTeX, or switch compiler to Auto.".into()),
                ..Default::default()
            }),
        LatexCompiler::Xelatex => engines
            .xelatex
            .clone()
            .map(|p| (LatexCompiler::Xelatex, p))
            .ok_or_else(|| CompileResult {
                success: false,
                engine_used: "xelatex".to_string(),
                log: "xelatex not found in PATH or standard TeX Live / MiKTeX directories."
                    .to_string(),
                hint: Some("Install TeX Live or MiKTeX, or switch compiler to Auto.".into()),
                ..Default::default()
            }),
        LatexCompiler::Lualatex => engines
            .lualatex
            .clone()
            .map(|p| (LatexCompiler::Lualatex, p))
            .ok_or_else(|| CompileResult {
                success: false,
                engine_used: "lualatex".to_string(),
                log: "lualatex not found in PATH or standard TeX Live / MiKTeX directories."
                    .to_string(),
                hint: Some("Install TeX Live or MiKTeX, or switch compiler to Auto.".into()),
                ..Default::default()
            }),
    }
}

/// Derives a helpful user-facing hint when compilation fails.
fn build_failure_hint(
    engine: LatexCompiler,
    analysis: &PreambleAnalysis,
    engines: &AvailableLatexEngines,
    log: &str,
) -> Option<String> {
    if engine == LatexCompiler::Tectonic && analysis.uses_pdflatex_only {
        if engines.pdflatex.is_some() {
            return Some(
                "Document uses inputenc/fontenc without fontspec; try selecting pdfLaTeX."
                    .to_string(),
            );
        }
        return Some(
            "Document uses inputenc/fontenc; Tectonic prefers UTF-8 without inputenc or fontspec."
                .to_string(),
        );
    }
    if analysis.uses_minted && log.to_lowercase().contains("pygment") {
        return Some(
            "minted requires Python Pygments installed and --shell-escape enabled.".to_string(),
        );
    }
    if analysis.uses_biber && engines.biber.is_none() {
        return Some("Document uses biblatex with backend=biber, but biber was not found.".into());
    }
    None
}

/// Resolves a safe path inside `proj_dir`, falling back to `main.tex` if `req_file` escapes.
fn safe_target_in_proj(proj_dir: &Path, req_file: &str) -> (String, PathBuf) {
    let normalized = normalize_rel_path(Path::new(req_file));
    let rel = if normalized.is_empty() {
        "main.tex".to_string()
    } else {
        normalized
    };
    let full = proj_dir.join(&rel);
    (rel, full)
}

/// Saves `code` to `req_file`, resolves the root `.tex` target, selects the best LaTeX engine,
/// runs compilation (plus `biber` + second pass when needed), and returns a structured `CompileResult`.
pub fn compile_latex(
    paths: &AppPaths,
    proj_dir: &Path,
    req_file: &str,
    code: &str,
    preferred: LatexCompiler,
) -> CompileResult {
    compile_latex_with_options(paths, proj_dir, req_file, code, preferred, true)
}

/// Saves `code` to `req_file`, resolves the root `.tex` target, selects the best LaTeX engine,
/// runs compilation (plus `biber` + second pass when needed), and returns a structured `CompileResult`.
/// When `allow_shell_escape` is `false` (e.g. external Cloudflare guests), `-no-shell-escape` is forced.
pub fn compile_latex_with_options(
    paths: &AppPaths,
    proj_dir: &Path,
    req_file: &str,
    code: &str,
    preferred: LatexCompiler,
    allow_shell_escape: bool,
) -> CompileResult {
    if let Err(e) = fs::create_dir_all(proj_dir) {
        return CompileResult {
            success: false,
            log: format!("Failed to create project directory: {e}"),
            ..Default::default()
        };
    }

    let (safe_req_file, target_file_path) = safe_target_in_proj(proj_dir, req_file);
    if let Some(parent) = target_file_path.parent() {
        if let Err(e) = fs::create_dir_all(parent) {
            return CompileResult {
                success: false,
                log: format!("Failed to create parent directory: {e}"),
                ..Default::default()
            };
        }
    }

    if let Err(e) = fs::write(&target_file_path, code) {
        return CompileResult {
            success: false,
            log: format!("Failed to write source file: {e}"),
            ..Default::default()
        };
    }

    let compile_target = detect_compile_target(proj_dir, &safe_req_file, code);
    let analysis_source = if compile_target == safe_req_file {
        code.to_string()
    } else {
        fs::read_to_string(proj_dir.join(&compile_target)).unwrap_or_else(|_| code.to_string())
    };
    let analysis = analyze_preamble(&analysis_source);
    let engines = detect_available_engines(&paths.compiler_dir);

    let (engine, engine_bin) = match choose_engine(preferred, &engines, &analysis) {
        Ok(pair) => pair,
        Err(mut err_res) => {
            err_res.compiled_file = compile_target;
            return err_res;
        }
    };

    // Tectonic writes PDF next to `<target>`; system TeX engines write `<file_stem>.pdf` in `cwd`.
    let target_path = Path::new(&compile_target);
    let pdf_rel = if engine == LatexCompiler::Tectonic {
        target_path
            .with_extension("pdf")
            .to_string_lossy()
            .replace('\\', "/")
    } else {
        let stem = target_path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("main");
        format!("{stem}.pdf")
    };
    let pdf_path = proj_dir.join(&pdf_rel);
    let pdf_mtime_before: Option<SystemTime> =
        fs::metadata(&pdf_path).and_then(|m| m.modified()).ok();

    let run_result = if engine == LatexCompiler::Tectonic {
        let args = ["--synctex", "-Z", "continue-on-errors", &compile_target];
        run_command_with_timeout(&engine_bin, &args, proj_dir, COMPILE_TIMEOUT)
    } else {
        let mut args: Vec<&str> = vec!["-interaction=nonstopmode", "-synctex=1"];
        if allow_shell_escape && analysis.uses_minted {
            args.push("-shell-escape");
        } else if !allow_shell_escape {
            args.push("-no-shell-escape");
        }
        args.push(&compile_target);

        let first_pass = run_command_with_timeout(&engine_bin, &args, proj_dir, COMPILE_TIMEOUT);
        match first_pass {
            Ok((ok1, mut log1)) => {
                if analysis.uses_biber {
                    if let Some(ref biber_bin) = engines.biber {
                        let stem = target_path
                            .file_stem()
                            .and_then(|s| s.to_str())
                            .unwrap_or("main");
                        match run_command_with_timeout(biber_bin, &[stem], proj_dir, COMPILE_TIMEOUT)
                        {
                            Ok((_, biber_log)) => {
                                if !biber_log.is_empty() {
                                    log1.push_str("\n--- biber ---\n");
                                    log1.push_str(&biber_log);
                                }
                                match run_command_with_timeout(
                                    &engine_bin,
                                    &args,
                                    proj_dir,
                                    COMPILE_TIMEOUT,
                                ) {
                                    Ok((ok2, log2)) => Ok((ok2, log2)),
                                    Err(e) => Err(e),
                                }
                            }
                            Err(e) => {
                                log1.push_str(&format!("\n--- biber error: {e} ---"));
                                Ok((ok1, log1))
                            }
                        }
                    } else {
                        Ok((ok1, log1))
                    }
                } else {
                    Ok((ok1, log1))
                }
            }
            Err(e) => Err(e),
        }
    };

    match run_result {
        Ok((proc_ok, raw_log)) => {
            let pdf_mtime_after = fs::metadata(&pdf_path).and_then(|m| m.modified()).ok();
            let pdf_is_fresh = match (pdf_mtime_before, pdf_mtime_after) {
                (None, Some(_)) => true,
                (Some(before), Some(after)) => after > before,
                _ => false,
            };

            let warning_re =
                Regex::new(r"(?im)\b(warning|error):|LaTeX Warning:|Package\s+\S+\s+Warning:|^!\s")
                    .expect("valid warning regex");
            let has_warnings = warning_re.is_match(&raw_log);

            if proc_ok || pdf_is_fresh {
                let is_tolerant_error = !proc_ok;
                let effective_warnings = has_warnings || is_tolerant_error;
                let error_line = if is_tolerant_error {
                    extract_compiler_error_line(&raw_log)
                } else {
                    None
                };
                CompileResult {
                    success: true,
                    pdf_file: Some(pdf_rel),
                    compiled_file: compile_target,
                    engine_used: engine.as_str().to_string(),
                    has_warnings: effective_warnings,
                    warning_log: if effective_warnings {
                        raw_log.clone()
                    } else {
                        String::new()
                    },
                    log: raw_log,
                    error_line,
                    hint: None,
                }
            } else {
                let error_line = extract_compiler_error_line(&raw_log);
                let hint = build_failure_hint(engine, &analysis, &engines, &raw_log);
                CompileResult {
                    success: false,
                    pdf_file: None,
                    compiled_file: compile_target,
                    engine_used: engine.as_str().to_string(),
                    has_warnings,
                    warning_log: String::new(),
                    log: raw_log,
                    error_line,
                    hint,
                }
            }
        }
        Err(err_msg) => CompileResult {
            success: false,
            pdf_file: None,
            compiled_file: compile_target,
            engine_used: engine.as_str().to_string(),
            has_warnings: false,
            warning_log: String::new(),
            log: err_msg,
            error_line: None,
            hint: None,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::UNIX_EPOCH;

    fn make_temp_dir(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("natex_compiler_test_{name}_{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn test_analyze_preamble() {
        let code = r#"
\documentclass{article}
\usepackage[utf8]{inputenc}
\usepackage[T1]{fontenc}
\usepackage[backend=biber]{biblatex}
\usepackage{minted}
% \usepackage{fontspec}
"#;
        let a = analyze_preamble(code);
        assert!(a.uses_biber);
        assert!(a.uses_minted);
        assert!(a.uses_pdflatex_only);

        let xetex_code = r#"
\documentclass{article}
\usepackage{fontspec}
\usepackage[T1]{fontenc}
"#;
        let b = analyze_preamble(xetex_code);
        assert!(!b.uses_biber);
        assert!(!b.uses_minted);
        assert!(!b.uses_pdflatex_only);
    }

    #[test]
    fn test_detect_compile_target_magic_comment_and_fallback() {
        let dir = make_temp_dir("target");
        fs::create_dir_all(dir.join("chapters")).unwrap();
        fs::write(dir.join("main.tex"), r"\documentclass{book}").unwrap();
        fs::write(dir.join("thesis.tex"), r"\documentclass{report}").unwrap();

        let sub_code = "% !TeX root = ../thesis.tex\n\\chapter{One}\n";
        assert_eq!(
            detect_compile_target(&dir, "chapters/ch1.tex", sub_code),
            "thesis.tex"
        );

        let plain_sub = "\\chapter{Two}\n";
        assert_eq!(
            detect_compile_target(&dir, "chapters/ch2.tex", plain_sub),
            "main.tex"
        );

        let standalone = "\\documentclass{article}\n\\begin{document}Hi\\end{document}";
        assert_eq!(
            detect_compile_target(&dir, "chapters/ch2.tex", standalone),
            "chapters/ch2.tex"
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_clean_and_extract_error_line() {
        let raw = "Fontconfig error: Cannot load default config file\nwarning: main.tex:12: Overfull \\hbox\nerror: main.tex:42: Undefined control sequence\n";
        let cleaned = clean_compiler_log(raw);
        assert!(!cleaned.contains("Fontconfig error:"));
        assert_eq!(extract_compiler_error_line(&cleaned), Some(42));

        let tex_log = "! Undefined control sequence.\nl.105 \\foo\n";
        assert_eq!(extract_compiler_error_line(tex_log), Some(105));
    }
}
