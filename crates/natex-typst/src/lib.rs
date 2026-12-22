//! Typst compilation engine, target resolution, and diagnostic parsing for NaTexR.

pub mod compiler;

pub use compiler::{
    TypstCompileResult, TypstSvgResult, compile_simple_typst, compile_typst, compile_typst_svg,
    detect_typst_target, extract_typst_error_line, resolve_typst_exe,
};
