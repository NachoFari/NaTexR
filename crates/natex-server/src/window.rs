//! Native desktop window hosting WebView2 via `tao` + `wry`.

use std::path::PathBuf;
use std::sync::{Arc, OnceLock};

use natex_core::RuntimeState;
use tao::dpi::LogicalSize;
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy};
use tao::window::WindowBuilder;
use tracing::{info, warn};
use wry::{WebContext, WebViewBuilder};

/// Commands sent from background HTTP handlers to the native UI event loop.
#[derive(Debug, Clone)]
pub enum WindowCmd {
    Focus { project: Option<String> },
    OpenPreview { url: String },
    ClosePreview,
}

static WINDOW_PROXY: OnceLock<EventLoopProxy<WindowCmd>> = OnceLock::new();

/// Requests the native window (if active) to unminimize, focus, and optionally navigate to a project.
pub fn focus_native_window(project: Option<String>) -> bool {
    match WINDOW_PROXY.get() {
        Some(proxy) => proxy.send_event(WindowCmd::Focus { project }).is_ok(),
        None => false,
    }
}

/// Opens (or focuses) a detached native preview window pointing to `url`.
pub fn open_preview_window(url: String) -> bool {
    match WINDOW_PROXY.get() {
        Some(proxy) => proxy.send_event(WindowCmd::OpenPreview { url }).is_ok(),
        None => false,
    }
}

/// Closes the detached native preview window if currently open.
pub fn close_preview_window() -> bool {
    match WINDOW_PROXY.get() {
        Some(proxy) => proxy.send_event(WindowCmd::ClosePreview).is_ok(),
        None => false,
    }
}

/// Applies the embedded EXE icon resource (ID 1 from `build.rs` / `natex.ico`)
/// to both the window titlebar (16x16) and taskbar/Alt+Tab (32x32).
#[cfg(windows)]
fn apply_embedded_window_icon(window: &tao::window::Window) {
    use tao::platform::windows::WindowExtWindows;

    #[link(name = "kernel32")]
    extern "system" {
        fn GetModuleHandleW(lp_module_name: *const u16) -> isize;
    }
    #[link(name = "user32")]
    extern "system" {
        fn LoadImageW(
            h_inst: isize,
            name: *const u16,
            r#type: u32,
            cx: i32,
            cy: i32,
            fu_load: u32,
        ) -> isize;
        fn SendMessageW(hwnd: isize, msg: u32, wparam: usize, lparam: isize) -> isize;
    }

    const IMAGE_ICON: u32 = 1;
    const LR_DEFAULTCOLOR: u32 = 0;
    const WM_SETICON: u32 = 0x0080;
    const ICON_SMALL: usize = 0;
    const ICON_BIG: usize = 1;

    unsafe {
        let hinst = GetModuleHandleW(std::ptr::null());
        let hwnd = window.hwnd();
        if hwnd == 0 || hinst == 0 {
            return;
        }
        let icon_res = 1usize as *const u16;
        let hicon_sm = LoadImageW(hinst, icon_res, IMAGE_ICON, 16, 16, LR_DEFAULTCOLOR);
        if hicon_sm != 0 {
            SendMessageW(hwnd, WM_SETICON, ICON_SMALL, hicon_sm);
        }
        let hicon_lg = LoadImageW(hinst, icon_res, IMAGE_ICON, 32, 32, LR_DEFAULTCOLOR);
        if hicon_lg != 0 {
            SendMessageW(hwnd, WM_SETICON, ICON_BIG, hicon_lg);
        }
    }
}

#[cfg(not(windows))]
fn apply_embedded_window_icon(_window: &tao::window::Window) {}

fn webview2_data_dir() -> PathBuf {
    #[cfg(windows)]
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        return PathBuf::from(local).join("NaTexR-v2").join("webview2");
    }

    #[cfg(not(windows))]
    if let Some(home) = std::env::var_os("HOME") {
        return PathBuf::from(home)
            .join(".local")
            .join("share")
            .join("NaTexR-v2")
            .join("webview2");
    }

    std::env::temp_dir().join("NaTexR-v2").join("webview2")
}

fn percent_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char);
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

/// Runs the native `tao` + `wry` (WebView2) window on the calling (main) thread.
///
/// Blocks forever until the user closes the window, at which point any active tunnel
/// is cleaned up and the process exits immediately.
pub fn run_native_window(url: &str, runtime: Arc<RuntimeState>, host_token: String) {
    let data_dir = webview2_data_dir();
    if let Err(err) = std::fs::create_dir_all(&data_dir) {
        warn!(
            "No se pudo crear el directorio de datos de WebView2 ({}): {err}",
            data_dir.display()
        );
    }

    let event_loop = EventLoopBuilder::<WindowCmd>::with_user_event().build();
    let _ = WINDOW_PROXY.set(event_loop.create_proxy());

    let window = WindowBuilder::new()
        .with_title("NaTexR v1.2.0")
        .with_inner_size(LogicalSize::new(1420.0, 900.0))
        .with_min_inner_size(LogicalSize::new(1050.0, 680.0))
        .with_maximized(true)
        .build(&event_loop)
        .expect("Failed to create native NaTexR v1.2.0 window");
    apply_embedded_window_icon(&window);

    let mut web_context = WebContext::new(Some(data_dir));
    let webview = WebViewBuilder::with_web_context(&mut web_context)
        .with_url(url)
        .build(&window)
        .expect("Failed to initialize WebView2");

    let mut preview_pair: Option<(tao::window::Window, wry::WebView)> = None;

    event_loop.run(move |event, event_loop_target, control_flow| {
        *control_flow = ControlFlow::Wait;

        match event {
            Event::WindowEvent {
                window_id,
                event: WindowEvent::CloseRequested,
                ..
            } => {
                if preview_pair
                    .as_ref()
                    .is_some_and(|(pw, _)| pw.id() == window_id)
                {
                    let _ = webview.evaluate_script(
                        "if (typeof window.onPreviewWindowClosed === 'function') window.onPreviewWindowClosed();",
                    );
                    preview_pair = None;
                    return;
                }
                if window_id == window.id() {
                    info!("Ventana nativa cerrada. Limpiando túnel y saliendo...");
                    preview_pair = None;
                    runtime.set_shutting_down(true);
                    crate::tunnel::cleanup_tunnel(&runtime);
                    std::process::exit(0);
                }
            }
            Event::UserEvent(WindowCmd::Focus { project }) => {
                window.set_minimized(false);
                window.set_visible(true);
                window.set_focus();

                if let Some(proj) = project.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                    let nav_url = format!(
                        "http://127.0.0.1:{}/__natex_init?t={}&p={}",
                        runtime.port,
                        percent_encode(&host_token),
                        percent_encode(proj)
                    );
                    if let Err(err) = webview.load_url(&nav_url) {
                        warn!("No se pudo navegar al proyecto '{proj}': {err}");
                    }
                }
            }
            Event::UserEvent(WindowCmd::OpenPreview { url: preview_url }) => {
                if let Some((ref pw, ref pview)) = preview_pair {
                    pw.set_minimized(false);
                    pw.set_visible(true);
                    pw.set_focus();
                    let _ = pview.load_url(&preview_url);
                    return;
                }
                match WindowBuilder::new()
                    .with_title("NaTexR v1.2.0 — Vista Previa")
                    .with_inner_size(LogicalSize::new(760.0, 920.0))
                    .with_min_inner_size(LogicalSize::new(420.0, 480.0))
                    .build(event_loop_target)
                {
                    Ok(pw) => {
                        apply_embedded_window_icon(&pw);
                        match WebViewBuilder::with_web_context(&mut web_context)
                            .with_url(&preview_url)
                            .build(&pw)
                        {
                            Ok(pview) => {
                                preview_pair = Some((pw, pview));
                            }
                            Err(err) => {
                                warn!("No se pudo crear WebView2 de vista previa: {err}");
                            }
                        }
                    }
                    Err(err) => {
                        warn!("No se pudo crear ventana de vista previa: {err}");
                    }
                }
            }
            Event::UserEvent(WindowCmd::ClosePreview) => {
                preview_pair = None;
            }
            _ => {}
        }
    });
}
