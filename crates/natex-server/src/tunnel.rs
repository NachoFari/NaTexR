//! Cloudflared P2P tunnel manager for live collaboration.

use std::path::PathBuf;
use std::process::Stdio;
use std::sync::OnceLock;
use std::time::{Duration, Instant};

use natex_core::RuntimeState;
use regex::Regex;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, Command};
use tracing::{debug, info, warn};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn tunnel_op_lock() -> &'static tokio::sync::Mutex<()> {
    static LOCK: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| tokio::sync::Mutex::new(()))
}

fn tunnel_child_slot() -> &'static std::sync::Mutex<Option<(u32, Child)>> {
    static SLOT: OnceLock<std::sync::Mutex<Option<(u32, Child)>>> = OnceLock::new();
    SLOT.get_or_init(|| std::sync::Mutex::new(None))
}

fn trycloudflare_url_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"https://[a-zA-Z0-9\-]+\.trycloudflare\.com")
            .expect("valid trycloudflare regex")
    })
}

fn resolve_cloudflared(state: &RuntimeState) -> Option<PathBuf> {
    let exe_name = if cfg!(windows) {
        "cloudflared.exe"
    } else {
        "cloudflared"
    };
    let local = state.paths.tools_dir.join(exe_name);
    if local.is_file() {
        return Some(local);
    }
    if let Some(exe_dir) = std::env::current_exe()
        .ok()
        .and_then(|e| e.parent().map(PathBuf::from))
    {
        let bundled = exe_dir.join("tools").join(exe_name);
        if bundled.is_file() {
            return Some(bundled);
        }
    }
    let resolved = state.paths.resolve_binary("tools", "cloudflared");
    if resolved.is_file() {
        return Some(resolved);
    }
    None
}

/// Terminates any active `cloudflared` tunnel process tracked in `RuntimeState`.
pub fn cleanup_tunnel(state: &RuntimeState) {
    let child_entry = tunnel_child_slot()
        .lock()
        .ok()
        .and_then(|mut guard| guard.take());

    let pid = state
        .tunnel_pid
        .write()
        .ok()
        .and_then(|mut guard| guard.take());

    if let Ok(mut url_guard) = state.tunnel_url.write() {
        *url_guard = None;
    }

    if let Some((child_pid, mut child)) = child_entry {
        match child.try_wait() {
            Ok(Some(_)) => {
                // Already exited; avoid blind taskkill on a potentially reused PID.
            }
            _ => {
                let _ = child.start_kill();
                kill_pid(child_pid);
            }
        }
    } else if let Some(pid) = pid {
        kill_pid(pid);
    }
}

fn kill_pid(pid: u32) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("taskkill")
            .args(["/F", "/PID", &pid.to_string(), "/T"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .status();
    }
    #[cfg(not(windows))]
    {
        let _ = std::process::Command::new("kill")
            .args(["-9", &pid.to_string()])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
}

/// Starts `cloudflared` and polls its stderr for up to 25 seconds to extract the `trycloudflare.com` URL.
/// Spawns a background task to continuously drain stderr so the pipe buffer never fills on Windows.
pub async fn start_tunnel(state: &RuntimeState) -> Option<String> {
    let _guard = tunnel_op_lock().lock().await;
    start_tunnel_locked(state).await
}

async fn start_tunnel_locked(state: &RuntimeState) -> Option<String> {
    // Check whether the tracked child is still alive before returning the cached URL.
    let still_alive = if let Ok(mut slot) = tunnel_child_slot().lock() {
        if let Some((_, ref mut child)) = *slot {
            match child.try_wait() {
                Ok(None) => true,
                _ => {
                    slot.take();
                    false
                }
            }
        } else {
            false
        }
    } else {
        false
    };

    if still_alive {
        if let (Ok(url_guard), Ok(pid_guard)) = (state.tunnel_url.read(), state.tunnel_pid.read()) {
            if let (Some(url), Some(_pid)) = (url_guard.as_ref(), *pid_guard) {
                return Some(url.clone());
            }
        }
    }

    cleanup_tunnel(state);

    let exe = match resolve_cloudflared(state) {
        Some(path) => path,
        None => {
            warn!("cloudflared executable not found in tools/ or PATH");
            return None;
        }
    };

    let local_target = format!("http://127.0.0.1:{}", state.port);
    let mut cmd = Command::new(&exe);
    cmd.args(["tunnel", "--protocol", "http2", "--url", &local_target])
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(false);

    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(err) => {
            warn!("Failed to spawn cloudflared: {}", err);
            return None;
        }
    };

    let pid = child.id();
    if let Some(p) = pid {
        crate::job_object::assign_pid(p);
    }
    // Store PID immediately so cleanup_tunnel can terminate this exact instance even during URL wait.
    if let Ok(mut guard) = state.tunnel_pid.write() {
        *guard = pid;
    }

    let stderr = match child.stderr.take() {
        Some(s) => s,
        None => {
            if let Ok(mut guard) = state.tunnel_pid.write() {
                if *guard == pid {
                    *guard = None;
                }
            }
            if matches!(child.try_wait(), Ok(None)) {
                let _ = child.kill().await;
                if let Some(p) = pid {
                    kill_pid(p);
                }
            }
            return None;
        }
    };

    let url_re = trycloudflare_url_re();
    let mut reader = BufReader::new(stderr);
    let mut line = String::new();
    let deadline = Instant::now() + Duration::from_secs(25);
    let mut found_url: Option<String> = None;

    while Instant::now() < deadline {
        line.clear();
        let remaining = deadline.saturating_duration_since(Instant::now());
        match tokio::time::timeout(remaining, reader.read_line(&mut line)).await {
            Ok(Ok(0)) => {
                // EOF before URL found
                break;
            }
            Ok(Ok(_)) => {
                debug!("cloudflared stderr: {}", line.trim_end());
                if let Some(m) = url_re.find(&line) {
                    found_url = Some(m.as_str().to_string());
                    break;
                }
            }
            Ok(Err(err)) => {
                warn!("Error reading cloudflared stderr: {}", err);
                break;
            }
            Err(_) => {
                // Timeout reached
                break;
            }
        }
    }

    if let Some(url) = found_url {
        info!("Cloudflared tunnel established: {}", url);
        if let Ok(mut guard) = state.tunnel_url.write() {
            *guard = Some(url.clone());
        }
        if let Some(p) = pid {
            if let Ok(mut slot) = tunnel_child_slot().lock() {
                *slot = Some((p, child));
            }
        }

        // Drain stderr continuously in the background to avoid pipe buffer stalls (Windows Error 1033).
        let drain_state = state.clone();
        tokio::spawn(async move {
            let mut drain_buf = String::new();
            loop {
                drain_buf.clear();
                match reader.read_line(&mut drain_buf).await {
                    Ok(0) | Err(_) => break,
                    Ok(_) => {}
                }
            }
            let exited_child = if let Some(p) = pid {
                tunnel_child_slot().lock().ok().and_then(|mut slot| {
                    if slot.as_ref().is_some_and(|(sp, _)| *sp == p) {
                        slot.take().map(|(_, c)| c)
                    } else {
                        None
                    }
                })
            } else {
                None
            };
            if let Some(mut c) = exited_child {
                let _ = c.wait().await;
            }
            if let Ok(mut pid_guard) = drain_state.tunnel_pid.write() {
                if *pid_guard == pid {
                    *pid_guard = None;
                    if let Ok(mut url_guard) = drain_state.tunnel_url.write() {
                        *url_guard = None;
                    }
                }
            }
        });

        tokio::time::sleep(Duration::from_millis(1500)).await;
        Some(url)
    } else {
        warn!("Timed out waiting for trycloudflare.com URL");
        if let Ok(mut guard) = state.tunnel_pid.write() {
            if *guard == pid {
                *guard = None;
            }
        }
        if matches!(child.try_wait(), Ok(None)) {
            let _ = child.kill().await;
            if let Some(p) = pid {
                kill_pid(p);
            }
        }
        None
    }
}

/// Restarts the Cloudflare tunnel from scratch.
pub async fn restart_tunnel(state: &RuntimeState) -> Option<String> {
    let _guard = tunnel_op_lock().lock().await;
    cleanup_tunnel(state);
    start_tunnel_locked(state).await
}
