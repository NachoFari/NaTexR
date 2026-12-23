//! LaTeX compilation, engine discovery, preamble analysis, and SyncTeX support for NaTexR.

pub mod compiler;
pub mod synctex;

pub use compiler::{
    analyze_preamble, clean_compiler_log, compile_latex, compile_latex_full,
    compile_latex_with_auto_cache, compile_latex_with_options, detect_available_engines,
    detect_compile_target, extract_compiler_error_line, extract_missing_sty_packages, find_tlmgr,
    AutoCompileOutcome, AvailableLatexEngines, CompileResult, LatexCompileOptions,
    PreambleAnalysis,
};
pub use synctex::{forward_search, inverse_search};
