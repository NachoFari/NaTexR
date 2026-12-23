//! LaTeX compilation engine detection, preamble analysis, root resolution, and execution.

use std::collections::HashSet;
use std::fs;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::OnceLock;
use std::time::{Duration, Instant, SystemTime};

use natex_core::{AppPaths, LatexCompiler};
use regex::Regex;
use serde::{Deserialize, Serialize};

#[cfg(windows)]
use natex_core::config::CREATE_NO_WINDOW;
#[cfg(windows)]
use std::os::windows::process::CommandExt;

const COMPILE_TIMEOUT: Duration = Duration::from_secs(90);
const AUTO_PROBE_TIMEOUT: Duration = Duration::from_secs(25);
const TLMGR_TIMEOUT: Duration = Duration::from_secs(25);
const MAX_TLMGR_INSTALLS: usize = 3;
const MAX_COMPILER_OUTPUT_BYTES: usize = 4 * 1024 * 1024;

fn tex_root_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?i)^\s*%\s*!TeX\s+root\s*=\s*(.+?)\s*$").expect("valid TeX root regex")
    })
}

fn biblatex_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\bbiblatex\b[^}]*\}")
            .expect("valid biblatex regex")
    })
}

fn biber_opt_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"\bbackend\s*=\s*biber\b").expect("valid backend=biber regex"))
}

fn bibtex_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"\\(?:bibliography|addbibresource)\s*(?:\[[^\]]*\])?\s*\{[^}]+\}")
            .expect("valid bibtex regex")
    })
}

fn minted_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\bminted\b[^}]*\}")
            .expect("valid minted regex")
    })
}

fn inputenc_fontenc_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\b(inputenc|fontenc)\b[^}]*\}")
            .expect("valid inputenc/fontenc regex")
    })
}

fn fontspec_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\bfontspec\b[^}]*\}")
            .expect("valid fontspec regex")
    })
}

fn lualatex_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(
            r"\\directlua\b|\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\b(luacode|luatextra|luaotfload)\b[^}]*\}",
        )
        .expect("valid lualatex regex")
    })
}

fn missing_sty_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"File `([a-zA-Z0-9_-]+)\.(?:sty|cls|def)' not found").expect("valid regex")
    })
}

fn safe_pkg_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^[a-zA-Z0-9][a-zA-Z0-9_-]{0,48}$").expect("valid regex"))
}

fn cite_undef_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?i)citation.*undefined").expect("valid citation regex"))
}

fn tectonic_err_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?mi)^\s*error:\s*(?:\./)?(?:[a-z]:[\\/])?[^:\r\n]+:(\d+):")
            .expect("valid regex")
    })
}

fn tectonic_warn_line_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?mi)^\s*warning:\s*(?:\./)?(?:[a-z]:[\\/])?[^:\r\n]+:(\d+):")
            .expect("valid regex")
    })
}

fn tex_line_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"\bl\.(\d+)\b").expect("valid regex"))
}

fn overfull_warn_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?i)\bwarning:\s*[^:\r\n]+:\d+:\s*(Overfull|Underfull)").expect("valid regex")
    })
}

fn generic_line_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r":(\d+):").expect("valid regex"))
}

fn warning_log_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?im)\b(warning|error):|LaTeX Warning:|Package\s+\S+\s+Warning:|^!\s")
            .expect("valid warning regex")
    })
}

fn tex_fatal_err_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?m)^!\s").expect("valid tex error regex"))
}

fn has_log_error_line(log_text: &str) -> bool {
    tectonic_err_regex().is_match(log_text) || tex_fatal_err_regex().is_match(log_text)
}

fn format_cli_target(target: &str) -> String {
    if target.starts_with("./") {
        target.to_string()
    } else {
        format!("./{target}")
    }
}

fn has_dangerous_cmd_chars(s: &str) -> bool {
    s.chars()
        .any(|c| matches!(c, '&' | '|' | '^' | '%' | '!' | '"' | '<' | '>' | '\r' | '\n' | '\0'))
}

fn read_pipe_capped<R: Read>(pipe: R, limit: usize) -> String {
    let mut buf = Vec::new();
    let _ = pipe.take(limit as u64 + 1).read_to_end(&mut buf);
    let truncated = buf.len() > limit;
    if truncated {
        buf.truncate(limit);
    }
    let mut text = String::from_utf8_lossy(&buf).into_owned();
    if truncated {
        text.push_str("\n...[output truncated at 4 MB]");
    }
    text
}

/// Discovered LaTeX toolchain binaries on the host system.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AvailableLatexEngines {
    pub tectonic: Option<PathBuf>,
    pub pdflatex: Option<PathBuf>,
    pub xelatex: Option<PathBuf>,
    pub lualatex: Option<PathBuf>,
    pub latexmk: Option<PathBuf>,
    pub bibtex: Option<PathBuf>,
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

/// Options controlling LaTeX compilation behavior.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LatexCompileOptions {
    pub allow_shell_escape: bool,
    pub auto_install_packages: bool,
    pub auto_bibtex_multipass: bool,
}

impl Default for LatexCompileOptions {
    fn default() -> Self {
        Self {
            allow_shell_escape: false,
            auto_install_packages: true,
            auto_bibtex_multipass: true,
        }
    }
}

/// Static analysis of a LaTeX preamble for engine selection and extra build steps.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PreambleAnalysis {
    pub uses_bibtex: bool,
    pub uses_biber: bool,
    pub uses_minted: bool,
    pub uses_pdflatex_only: bool,
    pub uses_lualatex: bool,
}

/// Result of compiling with `Auto` engine probing and per-project caching.
#[derive(Debug, Clone)]
pub struct AutoCompileOutcome {
    pub result: CompileResult,
    /// Engine that successfully compiled (when `Auto` resolved one).
    pub resolved_engine: Option<LatexCompiler>,
    /// `true` when `Auto` had to fall back and probe additional engines beyond the first choice.
    pub did_probe: bool,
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
        bibtex: find_tex_tool("bibtex", compiler_dir),
        biber: find_tex_tool("biber", compiler_dir),
        makeindex: find_tex_tool("makeindex", compiler_dir),
    }
}

/// Locates `tlmgr` (TinyTeX / TeX Live package manager) in `compiler_dir`, `PATH`, or TeX Live.
pub fn find_tlmgr(compiler_dir: &Path) -> Option<PathBuf> {
    #[cfg(windows)]
    let candidates_names = ["tlmgr.bat", "tlmgr"];
    #[cfg(not(windows))]
    let candidates_names = ["tlmgr"];

    // 1. Bundled portable TinyTeX inside compiler/TinyTeX (or compiler/.TinyTeX)
    for root_name in ["TinyTeX", ".TinyTeX"] {
        for arch in ["windows", "win32", "x86_64-linux", "universal-darwin"] {
            for bin_name in candidates_names {
                let bundled = compiler_dir
                    .join(root_name)
                    .join("bin")
                    .join(arch)
                    .join(bin_name);
                if bundled.is_file() {
                    return Some(bundled);
                }
            }
        }
    }

    // 2. System PATH
    for bin_name in candidates_names {
        if let Ok(found) = which::which(bin_name) {
            return Some(found);
        }
    }

    // 3. Common TeX Live installations on Windows: C:\texlive\<year>\bin\windows\tlmgr.bat
    #[cfg(windows)]
    {
        let texlive_root = Path::new(r"C:\texlive");
        if let Ok(entries) = fs::read_dir(texlive_root) {
            let mut years: Vec<PathBuf> = entries
                .filter_map(|e| e.ok().map(|ent| ent.path()))
                .filter(|p| p.is_dir())
                .collect();
            years.sort();
            years.reverse();
            for year_dir in years {
                for arch in ["windows", "win32"] {
                    for bin_name in candidates_names {
                        let candidate = year_dir.join("bin").join(arch).join(bin_name);
                        if candidate.is_file() {
                            return Some(candidate);
                        }
                    }
                }
            }
        }
    }

    None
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

fn has_unsafe_target_segment(rel: &str) -> bool {
    rel.is_empty()
        || rel.contains(':')
        || rel.contains('\0')
        || rel
            .split(['/', '\\'])
            .any(|seg| seg.starts_with('-') || seg == "..")
}

/// Determines which `.tex` file in `proj_dir` should be compiled as the root document:
/// 1. `% !TeX root = <relpath>` in the first 10 lines of `code`.
/// 2. `req_file` itself if `code` contains `\documentclass`.
/// 3. `main.tex` if it exists and contains `\documentclass`.
/// 4. Any root-level `.tex` file in `proj_dir` containing `\documentclass`.
pub fn detect_compile_target(proj_dir: &Path, req_file: &str, code: &str) -> String {
    let root_re = tex_root_regex();

    // 1. Check `% !TeX root = <relpath>` in top 10 lines.
    for line in code.lines().take(10) {
        if let Some(caps) = root_re.captures(line) {
            let raw_rel = caps[1].trim().trim_matches('"').trim_matches('\'');
            if !raw_rel.is_empty()
                && !raw_rel.contains(':')
                && !raw_rel.contains('\0')
                && !raw_rel.starts_with(['/', '\\'])
            {
                let req_parent = Path::new(req_file).parent().unwrap_or_else(|| Path::new(""));
                let joined_from_req = normalize_rel_path(&req_parent.join(raw_rel));
                if !has_unsafe_target_segment(&joined_from_req)
                    && proj_dir.join(&joined_from_req).is_file()
                {
                    return joined_from_req;
                }
                let joined_from_proj = normalize_rel_path(Path::new(raw_rel));
                if !has_unsafe_target_segment(&joined_from_proj)
                    && proj_dir.join(&joined_from_proj).is_file()
                {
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

    let biblatex_re = biblatex_regex();
    let biber_opt_re = biber_opt_regex();

    let uses_biber = biblatex_re.captures_iter(&stripped).any(|caps| {
        caps.get(1)
            .map(|m| biber_opt_re.is_match(m.as_str()))
            .unwrap_or(false)
    });

    let uses_bibtex = bibtex_regex().is_match(&stripped);
    let uses_minted = minted_regex().is_match(&stripped) || stripped.contains("--shell-escape");

    let uses_pdflatex_only =
        inputenc_fontenc_regex().is_match(&stripped) && !fontspec_regex().is_match(&stripped);

    let uses_lualatex = lualatex_regex().is_match(&stripped);

    PreambleAnalysis {
        uses_bibtex,
        uses_biber,
        uses_minted,
        uses_pdflatex_only,
        uses_lualatex,
    }
}

/// Extracts unique, validated missing `.sty`/`.cls`/`.def` package names from a TeX log.
pub fn extract_missing_sty_packages(log: &str) -> Vec<String> {
    if log.is_empty() {
        return Vec::new();
    }
    let file_re = missing_sty_regex();
    let safe_re = safe_pkg_regex();
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for caps in file_re.captures_iter(log) {
        let pkg = &caps[1];
        if safe_re.is_match(pkg) && seen.insert(pkg.to_string()) {
            out.push(pkg.to_string());
        }
    }
    out
}

/// Checks whether a LaTeX log indicates that another compilation pass is needed.
fn needs_rerun(log: &str) -> bool {
    let lower = log.to_lowercase();
    if lower.contains("rerun to get")
        || lower.contains("label(s) may have changed")
        || lower.contains("table of contents")
    {
        return true;
    }
    cite_undef_regex().is_match(log)
}

/// Executes `tlmgr install <pkg>` with strict package-name and path validation,
/// `CREATE_NO_WINDOW` (on Windows), and a 25-second timeout.
fn run_tlmgr_install(tlmgr_bin: &Path, pkg: &str, cwd: &Path) -> Result<(bool, String), String> {
    if !safe_pkg_regex().is_match(pkg) {
        return Err(format!("Invalid package name rejected: '{pkg}'"));
    }

    let resolved_bin = tlmgr_bin
        .canonicalize()
        .unwrap_or_else(|_| tlmgr_bin.to_path_buf());

    #[cfg(windows)]
    {
        let mut bin_str = resolved_bin.to_string_lossy().into_owned();
        if let Some(stripped) = bin_str.strip_prefix(r"\\?\") {
            bin_str = stripped.to_string();
        }
        if has_dangerous_cmd_chars(&bin_str) {
            return Err("Skipping tlmgr: path contains unsafe shell metacharacters.".to_string());
        }
        let lower = bin_str.to_ascii_lowercase();
        if lower.ends_with(".bat") || lower.ends_with(".cmd") {
            return run_command_with_timeout(
                Path::new("cmd"),
                &["/C", &bin_str, "install", pkg],
                cwd,
                TLMGR_TIMEOUT,
            );
        }
        return run_command_with_timeout(Path::new(&bin_str), &["install", pkg], cwd, TLMGR_TIMEOUT);
    }

    #[cfg(not(windows))]
    {
        let bin_str = resolved_bin.to_string_lossy();
        if has_dangerous_cmd_chars(&bin_str) {
            return Err("Skipping tlmgr: path contains unsafe characters.".to_string());
        }
        run_command_with_timeout(&resolved_bin, &["install", pkg], cwd, TLMGR_TIMEOUT)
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

    // 1. Explicit Tectonic error line (e.g., "error: err.tex:4: Undefined control sequence",
    //    "error: ./err.tex:4: ...", or "error: C:\path\err.tex:4: ...")
    if let Some(caps) = tectonic_err_regex().captures(log_text) {
        if let Ok(line) = caps[1].parse::<usize>() {
            return Some(line);
        }
    }

    // 2. Classic TeX error marker (e.g., "l.202")
    if let Some(caps) = tex_line_regex().captures(log_text) {
        if let Ok(line) = caps[1].parse::<usize>() {
            return Some(line);
        }
    }

    // 3. Tectonic warning line (excluding Overfull/Underfull)
    let overfull_re = overfull_warn_regex();
    let warn_re = tectonic_warn_line_regex();
    for line in log_text.lines() {
        if overfull_re.is_match(line) {
            continue;
        }
        if let Some(caps) = warn_re.captures(line) {
            if let Ok(n) = caps[1].parse::<usize>() {
                return Some(n);
            }
        }
    }

    // 4. Generic ":<num>:" fallback, excluding Overfull/Underfull warnings.
    let generic_re = generic_line_regex();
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

    let stdout_handle = std::thread::spawn(move || match stdout_pipe {
        Some(out) => read_pipe_capped(out, MAX_COMPILER_OUTPUT_BYTES),
        None => String::new(),
    });

    let stderr_handle = std::thread::spawn(move || match stderr_pipe {
        Some(err) => read_pipe_capped(err, MAX_COMPILER_OUTPUT_BYTES),
        None => String::new(),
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

/// Builds the ordered list of available engines to try in `Auto` mode.
/// If `cached_engine` is provided and installed, it is placed first.
fn auto_engine_candidates(
    engines: &AvailableLatexEngines,
    analysis: &PreambleAnalysis,
    cached_engine: Option<LatexCompiler>,
) -> Vec<(LatexCompiler, PathBuf)> {
    let base_order = if analysis.uses_lualatex {
        [
            LatexCompiler::Lualatex,
            LatexCompiler::Tectonic,
            LatexCompiler::Xelatex,
            LatexCompiler::Pdflatex,
        ]
    } else if analysis.uses_pdflatex_only || analysis.uses_minted {
        [
            LatexCompiler::Pdflatex,
            LatexCompiler::Tectonic,
            LatexCompiler::Xelatex,
            LatexCompiler::Lualatex,
        ]
    } else {
        [
            LatexCompiler::Tectonic,
            LatexCompiler::Pdflatex,
            LatexCompiler::Xelatex,
            LatexCompiler::Lualatex,
        ]
    };

    let mut ordered: Vec<LatexCompiler> = Vec::with_capacity(4);
    if let Some(cached) = cached_engine {
        if cached != LatexCompiler::Auto {
            ordered.push(cached);
        }
    }
    for kind in base_order {
        if !ordered.contains(&kind) {
            ordered.push(kind);
        }
    }

    let mut out = Vec::new();
    for kind in ordered {
        let bin = match kind {
            LatexCompiler::Tectonic => engines.tectonic.as_ref(),
            LatexCompiler::Pdflatex => engines.pdflatex.as_ref(),
            LatexCompiler::Xelatex => engines.xelatex.as_ref(),
            LatexCompiler::Lualatex => engines.lualatex.as_ref(),
            LatexCompiler::Auto => None,
        };
        if let Some(path) = bin {
            out.push((kind, path.clone()));
        }
    }
    out
}

/// Selects the ordered list of `(LatexCompiler, PathBuf)` candidates.
/// `Auto` returns all available engines when `can_probe` is true, or only the top choice otherwise.
fn choose_engine_candidates(
    preferred: LatexCompiler,
    engines: &AvailableLatexEngines,
    analysis: &PreambleAnalysis,
    cached_engine: Option<LatexCompiler>,
    can_probe: bool,
) -> Result<Vec<(LatexCompiler, PathBuf)>, CompileResult> {
    match preferred {
        LatexCompiler::Auto => {
            let mut candidates = auto_engine_candidates(engines, analysis, cached_engine);
            if candidates.is_empty() {
                return Err(CompileResult {
                    success: false,
                    engine_used: "none".to_string(),
                    log: "No LaTeX compiler found (checked Tectonic, pdfLaTeX, XeLaTeX, LuaLaTeX)."
                        .to_string(),
                    hint: Some(
                        "Place tectonic.exe in compiler/ or install TeX Live / MiKTeX."
                            .to_string(),
                    ),
                    ..Default::default()
                });
            }
            if !can_probe {
                candidates.truncate(1);
            }
            Ok(candidates)
        }
        LatexCompiler::Tectonic => engines
            .tectonic
            .clone()
            .map(|p| vec![(LatexCompiler::Tectonic, p)])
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
            .map(|p| vec![(LatexCompiler::Pdflatex, p)])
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
            .map(|p| vec![(LatexCompiler::Xelatex, p)])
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
            .map(|p| vec![(LatexCompiler::Lualatex, p)])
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

/// Resolves a safe path inside `proj_dir`, falling back to `main.tex` if `req_file` escapes
/// or contains unsafe segments (e.g. leading `-`, `:`, `\0`).
fn safe_target_in_proj(proj_dir: &Path, req_file: &str) -> (String, PathBuf) {
    let normalized = normalize_rel_path(Path::new(req_file));
    let rel = if normalized.is_empty() || has_unsafe_target_segment(&normalized) {
        "main.tex".to_string()
    } else {
        normalized
    };
    let full = proj_dir.join(&rel);
    (rel, full)
}

/// Saves `code` to `req_file`, resolves the root `.tex` target, selects the best LaTeX engine,
/// runs compilation (plus `biber` + second pass when needed), and returns a structured `CompileResult`.
/// Shell escape is disabled by default; use `compile_latex_with_options` to opt in explicitly.
pub fn compile_latex(
    paths: &AppPaths,
    proj_dir: &Path,
    req_file: &str,
    code: &str,
    preferred: LatexCompiler,
) -> CompileResult {
    compile_latex_with_options(paths, proj_dir, req_file, code, preferred, false)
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
    compile_latex_with_auto_cache(
        paths,
        proj_dir,
        req_file,
        code,
        preferred,
        allow_shell_escape,
        None,
        true,
    )
    .result
}

/// Saves `code` to `req_file`, resolves the root `.tex` target, and compiles using either the
/// explicit engine or `Auto` mode with fast multi-engine probing limited by `can_probe`.
#[allow(clippy::too_many_arguments)]
pub fn compile_latex_with_auto_cache(
    paths: &AppPaths,
    proj_dir: &Path,
    req_file: &str,
    code: &str,
    preferred: LatexCompiler,
    allow_shell_escape: bool,
    cached_engine: Option<LatexCompiler>,
    can_probe: bool,
) -> AutoCompileOutcome {
    compile_latex_full(
        paths,
        proj_dir,
        req_file,
        code,
        preferred,
        LatexCompileOptions {
            allow_shell_escape,
            auto_install_packages: true,
            auto_bibtex_multipass: true,
        },
        cached_engine,
        can_probe,
    )
}

/// Saves `code` to `req_file`, resolves the root `.tex` target, and compiles with full options
/// (shell escape gating, TinyTeX `tlmgr` auto-installer, and classic `bibtex`/`biber` + multi-pass).
#[allow(clippy::too_many_arguments)]
pub fn compile_latex_full(
    paths: &AppPaths,
    proj_dir: &Path,
    req_file: &str,
    code: &str,
    preferred: LatexCompiler,
    options: LatexCompileOptions,
    cached_engine: Option<LatexCompiler>,
    can_probe: bool,
) -> AutoCompileOutcome {
    if let Err(e) = fs::create_dir_all(proj_dir) {
        return AutoCompileOutcome {
            result: CompileResult {
                success: false,
                log: format!("Failed to create project directory: {e}"),
                ..Default::default()
            },
            resolved_engine: None,
            did_probe: false,
        };
    }

    let (safe_req_file, target_file_path) = safe_target_in_proj(proj_dir, req_file);
    if let Some(parent) = target_file_path.parent() {
        if let Err(e) = fs::create_dir_all(parent) {
            return AutoCompileOutcome {
                result: CompileResult {
                    success: false,
                    log: format!("Failed to create parent directory: {e}"),
                    ..Default::default()
                },
                resolved_engine: None,
                did_probe: false,
            };
        }
    }

    if let Err(e) = fs::write(&target_file_path, code) {
        return AutoCompileOutcome {
            result: CompileResult {
                success: false,
                log: format!("Failed to write source file: {e}"),
                ..Default::default()
            },
            resolved_engine: None,
            did_probe: false,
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
    let tlmgr_bin = if options.auto_install_packages && options.allow_shell_escape {
        find_tlmgr(&paths.compiler_dir)
    } else {
        None
    };

    let candidates =
        match choose_engine_candidates(preferred, &engines, &analysis, cached_engine, can_probe) {
            Ok(list) => list,
            Err(mut err_res) => {
                err_res.compiled_file = compile_target;
                return AutoCompileOutcome {
                    result: err_res,
                    resolved_engine: None,
                    did_probe: false,
                };
            }
        };

    let mut failed_engines: Vec<String> = Vec::new();
    let mut first_failure: Option<CompileResult> = None;

    for (idx, (engine, engine_bin)) in candidates.iter().enumerate() {
        let timeout = if idx == 0 {
            COMPILE_TIMEOUT
        } else {
            AUTO_PROBE_TIMEOUT
        };

        let mut res = run_single_engine(
            *engine,
            engine_bin,
            proj_dir,
            &compile_target,
            &analysis,
            &engines,
            options,
            tlmgr_bin.as_deref(),
            timeout,
        );

        if res.success {
            let did_probe = preferred == LatexCompiler::Auto && !failed_engines.is_empty();
            if did_probe {
                let note = format!(
                    "[Auto] {} no pudo compilar -> compilado con éxito usando {} (guardado para este proyecto).\n\n",
                    failed_engines.join(", "),
                    engine.as_str()
                );
                res.log = format!("{note}{}", res.log);
            }
            return AutoCompileOutcome {
                result: res,
                resolved_engine: if preferred == LatexCompiler::Auto {
                    Some(*engine)
                } else {
                    None
                },
                did_probe,
            };
        }

        failed_engines.push(engine.as_str().to_string());
        if first_failure.is_none() {
            first_failure = Some(res);
        }
    }

    let mut primary = first_failure.unwrap_or_default();
    let did_probe = preferred == LatexCompiler::Auto && failed_engines.len() > 1;
    if did_probe {
        primary.log = format!(
            "[Auto] Se probaron todos los motores disponibles sin éxito: {}.\n\n{}",
            failed_engines.join(", "),
            primary.log
        );
    }
    AutoCompileOutcome {
        result: primary,
        resolved_engine: None,
        did_probe,
    }
}

/// Executes a single LaTeX engine invocation (plus `bibtex`/`biber`, extra passes, and `tlmgr` retry).
#[allow(clippy::too_many_arguments)]
fn run_single_engine(
    engine: LatexCompiler,
    engine_bin: &Path,
    proj_dir: &Path,
    compile_target: &str,
    analysis: &PreambleAnalysis,
    engines: &AvailableLatexEngines,
    options: LatexCompileOptions,
    tlmgr_bin: Option<&Path>,
    timeout: Duration,
) -> CompileResult {
    // Tectonic writes PDF next to `<target>`; system TeX engines write `<file_stem>.pdf` in `cwd`.
    let target_path = Path::new(compile_target);
    let stem = target_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("main");
    let pdf_rel = if engine == LatexCompiler::Tectonic {
        target_path
            .with_extension("pdf")
            .to_string_lossy()
            .replace('\\', "/")
    } else {
        format!("{stem}.pdf")
    };
    let pdf_path = proj_dir.join(&pdf_rel);
    let pdf_mtime_before: Option<SystemTime> =
        fs::metadata(&pdf_path).and_then(|m| m.modified()).ok();

    if has_unsafe_target_segment(compile_target) {
        return CompileResult {
            success: false,
            pdf_file: None,
            compiled_file: compile_target.to_string(),
            engine_used: engine.as_str().to_string(),
            has_warnings: false,
            warning_log: String::new(),
            log: "Invalid compile target path rejected.".to_string(),
            error_line: None,
            hint: None,
        };
    }

    let cli_target = format_cli_target(compile_target);
    let run_result = if engine == LatexCompiler::Tectonic {
        let args = ["--synctex", "-Z", "continue-on-errors", &cli_target];
        run_command_with_timeout(engine_bin, &args, proj_dir, timeout)
    } else {
        let mut args: Vec<&str> = vec!["-interaction=nonstopmode", "-synctex=1"];
        if options.allow_shell_escape && analysis.uses_minted {
            args.push("-shell-escape");
        } else {
            args.push("-no-shell-escape");
        }
        args.push(&cli_target);

        let mut attempted_pkgs: HashSet<String> = HashSet::new();
        let mut notes: Vec<String> = Vec::new();

        loop {
            let pass_outcome = run_tex_with_bib_and_multipass(
                engine_bin,
                &args,
                proj_dir,
                stem,
                analysis,
                engines,
                options.auto_bibtex_multipass,
                timeout,
                &mut notes,
            );

            match pass_outcome {
                Ok((ok, mut raw_log)) => {
                    if !ok
                        && options.auto_install_packages
                        && options.allow_shell_escape
                        && attempted_pkgs.len() < MAX_TLMGR_INSTALLS
                    {
                        if let Some(tlmgr_path) = tlmgr_bin {
                            let missing = extract_missing_sty_packages(&raw_log);
                            if let Some(pkg) = missing.into_iter().find(|p| !attempted_pkgs.contains(p)) {
                                attempted_pkgs.insert(pkg.clone());
                                match run_tlmgr_install(tlmgr_path, &pkg, proj_dir) {
                                    Ok((true, _)) => {
                                        notes.push(format!(
                                            "[TinyTeX] Instalado paquete '{pkg}' con tlmgr."
                                        ));
                                        continue;
                                    }
                                    Ok((false, _)) => {
                                        notes.push(format!(
                                            "[TinyTeX] No se pudo instalar paquete '{pkg}' con tlmgr."
                                        ));
                                    }
                                    Err(e) => {
                                        notes.push(format!(
                                            "[TinyTeX] Error ejecutando tlmgr para '{pkg}': {e}"
                                        ));
                                    }
                                }
                            }
                        }
                    }

                    if !notes.is_empty() {
                        raw_log = format!("{}\n\n{raw_log}", notes.join("\n"));
                    }
                    break Ok((ok, raw_log));
                }
                Err(e) => break Err(e),
            }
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

            let has_warnings = warning_log_regex().is_match(&raw_log);

            if proc_ok || pdf_is_fresh {
                let has_log_error = has_log_error_line(&raw_log);
                let is_tolerant_error = !proc_ok || has_log_error;
                let effective_warnings = has_warnings || is_tolerant_error;
                let error_line = if is_tolerant_error {
                    extract_compiler_error_line(&raw_log)
                } else {
                    None
                };
                CompileResult {
                    success: true,
                    pdf_file: Some(pdf_rel),
                    compiled_file: compile_target.to_string(),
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
                let hint = build_failure_hint(engine, analysis, engines, &raw_log);
                CompileResult {
                    success: false,
                    pdf_file: None,
                    compiled_file: compile_target.to_string(),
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
            compiled_file: compile_target.to_string(),
            engine_used: engine.as_str().to_string(),
            has_warnings: false,
            warning_log: String::new(),
            log: err_msg,
            error_line: None,
            hint: None,
        },
    }
}

#[allow(clippy::too_many_arguments)]
fn run_tex_with_bib_and_multipass(
    engine_bin: &Path,
    args: &[&str],
    proj_dir: &Path,
    stem: &str,
    analysis: &PreambleAnalysis,
    engines: &AvailableLatexEngines,
    auto_bibtex_multipass: bool,
    timeout: Duration,
    notes: &mut Vec<String>,
) -> Result<(bool, String), String> {
    let (mut ok, mut log) = run_command_with_timeout(engine_bin, args, proj_dir, timeout)?;
    if !auto_bibtex_multipass {
        return Ok((ok, log));
    }

    let mut extra_passes = 0usize;
    let mut bib_ran: Option<&str> = None;
    let mut bib_log_append = String::new();

    if stem.is_empty() || stem.starts_with('-') || stem.contains(':') || stem.contains('\0') {
        return Ok((ok, log));
    }

    let bib_target = format_cli_target(stem);
    if analysis.uses_biber {
        if let Some(ref biber_bin) = engines.biber {
            match run_command_with_timeout(biber_bin, &[&bib_target], proj_dir, timeout) {
                Ok((_, biber_log)) => {
                    bib_ran = Some("biber");
                    if !biber_log.is_empty() {
                        bib_log_append = format!("\n--- biber ---\n{biber_log}");
                    }
                }
                Err(e) => {
                    bib_log_append = format!("\n--- biber error: {e} ---");
                }
            }
        }
    } else if analysis.uses_bibtex {
        if let Some(ref bibtex_bin) = engines.bibtex {
            match run_command_with_timeout(bibtex_bin, &[&bib_target], proj_dir, timeout) {
                Ok((_, bibtex_log)) => {
                    bib_ran = Some("bibtex");
                    if !bibtex_log.is_empty() {
                        bib_log_append = format!("\n--- bibtex ---\n{bibtex_log}");
                    }
                }
                Err(e) => {
                    bib_log_append = format!("\n--- bibtex error: {e} ---");
                }
            }
        }
    }

    if let Some(bib_tool) = bib_ran {
        extra_passes += 1;
        let (ok2, log2) = run_command_with_timeout(engine_bin, args, proj_dir, timeout)?;
        ok = ok2;
        log = if bib_log_append.is_empty() {
            log2
        } else {
            format!("{log2}{bib_log_append}")
        };
        notes.push(format!("[Auto-BiB] Ejecutado {bib_tool} + segunda pasada."));
    } else if !bib_log_append.is_empty() {
        log.push_str(&bib_log_append);
    }

    while extra_passes < 2 && needs_rerun(&log) {
        extra_passes += 1;
        let (ok_extra, log_extra) = run_command_with_timeout(engine_bin, args, proj_dir, timeout)?;
        ok = ok_extra;
        log = log_extra;
        notes.push("[Auto-Pass] Pasada adicional ejecutada.".to_string());
    }

    Ok((ok, log))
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

    #[test]
    fn test_auto_engine_candidates_cache_and_probe_limit() {
        let engines = AvailableLatexEngines {
            tectonic: Some(PathBuf::from("tectonic.exe")),
            pdflatex: Some(PathBuf::from("pdflatex.exe")),
            xelatex: Some(PathBuf::from("xelatex.exe")),
            lualatex: Some(PathBuf::from("lualatex.exe")),
            ..Default::default()
        };

        let modern = analyze_preamble(r"\documentclass{article}\usepackage{fontspec}");
        let order_modern: Vec<_> = auto_engine_candidates(&engines, &modern, None)
            .into_iter()
            .map(|(k, _)| k)
            .collect();
        assert_eq!(
            order_modern,
            vec![
                LatexCompiler::Tectonic,
                LatexCompiler::Pdflatex,
                LatexCompiler::Xelatex,
                LatexCompiler::Lualatex,
            ]
        );

        let lua = analyze_preamble(r"\documentclass{article}\directlua{tex.print(1)}");
        assert!(lua.uses_lualatex);
        let order_lua: Vec<_> = auto_engine_candidates(&engines, &lua, None)
            .into_iter()
            .map(|(k, _)| k)
            .collect();
        assert_eq!(order_lua[0], LatexCompiler::Lualatex);

        // Cached engine always moves to the front
        let order_cached: Vec<_> =
            auto_engine_candidates(&engines, &modern, Some(LatexCompiler::Xelatex))
                .into_iter()
                .map(|(k, _)| k)
                .collect();
        assert_eq!(order_cached[0], LatexCompiler::Xelatex);
        assert_eq!(order_cached.len(), 4);

        // Once probe budget is exhausted (can_probe = false), Auto tries ONLY 1 engine
        let single =
            choose_engine_candidates(LatexCompiler::Auto, &engines, &modern, Some(LatexCompiler::Pdflatex), false)
                .unwrap();
        assert_eq!(single.len(), 1);
        assert_eq!(single[0].0, LatexCompiler::Pdflatex);
    }

    #[test]
    fn test_extract_missing_sty_packages() {
        let log = r#"
! LaTeX Error: File `enumitem.sty' not found.
! LaTeX Error: File `my_cls-2.cls' not found.
! LaTeX Error: File `enumitem.sty' not found.
! LaTeX Error: File `helper.def' not found.
! LaTeX Error: File `../evil.sty' not found.
! LaTeX Error: File `-bad.sty' not found.
"#;
        let pkgs = extract_missing_sty_packages(log);
        assert_eq!(pkgs, vec!["enumitem", "my_cls-2", "helper"]);
    }

    #[test]
    fn test_analyze_preamble_bibtex() {
        let code = r#"
\documentclass{article}
\bibliography{refs}
% \addbibresource{ignored.bib}
"#;
        let a = analyze_preamble(code);
        assert!(a.uses_bibtex);
        assert!(!a.uses_biber);

        let biblatex_biber = r#"
\documentclass{article}
\usepackage[backend=biber]{biblatex}
\addbibresource{refs.bib}
"#;
        let b = analyze_preamble(biblatex_biber);
        assert!(b.uses_biber);
        assert!(b.uses_bibtex);
    }
}
