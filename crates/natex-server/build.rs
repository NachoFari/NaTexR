//! Build script to embed `natex.ico` into `NaTexR-v2.exe` on Windows via `windres`.

use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-changed=../../natex.ico");

    if env::var_os("CARGO_CFG_WINDOWS").is_none() {
        return;
    }

    let manifest_dir = match env::var_os("CARGO_MANIFEST_DIR") {
        Some(dir) => PathBuf::from(dir),
        None => {
            println!("cargo:warning=CARGO_MANIFEST_DIR no está definido; omitiendo icono EXE.");
            return;
        }
    };

    let raw_icon_path = manifest_dir.join("../../natex.ico");
    if !raw_icon_path.is_file() {
        println!(
            "cargo:warning=No se encontró natex.ico en {}; omitiendo icono EXE.",
            raw_icon_path.display()
        );
        return;
    }

    let Some(windres) = find_windres() else {
        println!(
            "cargo:warning=windres.exe no encontrado en PATH ni en %LOCALAPPDATA%\\w64devkit\\bin; omitiendo icono EXE."
        );
        return;
    };

    let out_dir = match env::var_os("OUT_DIR") {
        Some(dir) => PathBuf::from(dir),
        None => {
            println!("cargo:warning=OUT_DIR no está definido; omitiendo icono EXE.");
            return;
        }
    };

    let icon_path = normalize_windows_path(&raw_icon_path);
    let rc_path = out_dir.join("natex_icon.rc");
    let obj_path = out_dir.join("natex_icon.o");

    let rc_contents = format!("1 ICON \"{}\"\n", icon_path.replace('"', "\\\""));
    if let Err(err) = fs::write(&rc_path, rc_contents) {
        println!("cargo:warning=No se pudo escribir {}: {err}", rc_path.display());
        return;
    }

    let mut cmd = Command::new(&windres);
    cmd.arg("-o").arg(&obj_path).arg(&rc_path);

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    match cmd.output() {
        Ok(output) if output.status.success() && obj_path.is_file() => {
            println!("cargo:rustc-link-arg-bins={}", obj_path.display());
        }
        Ok(output) => {
            let stderr = String::from_utf8_lossy(&output.stderr);
            println!(
                "cargo:warning=windres falló (código {:?}): {}",
                output.status.code(),
                stderr.trim()
            );
        }
        Err(err) => {
            println!("cargo:warning=No se pudo ejecutar {}: {err}", windres.display());
        }
    }
}

fn find_windres() -> Option<PathBuf> {
    if let Some(path_var) = env::var_os("PATH") {
        for dir in env::split_paths(&path_var) {
            for name in ["windres.exe", "windres"] {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }

    if let Some(local_app_data) = env::var_os("LOCALAPPDATA") {
        let candidate = PathBuf::from(local_app_data)
            .join("w64devkit")
            .join("bin")
            .join("windres.exe");
        if candidate.is_file() {
            return Some(candidate);
        }
    }

    None
}

fn normalize_windows_path(path: &Path) -> String {
    let resolved = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let s = resolved.to_string_lossy();
    let stripped = s.strip_prefix(r"\\?\").unwrap_or(&s);
    stripped.replace('\\', "/")
}
