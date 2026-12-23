//! Multi-provider AI service (Gemini, OpenAI, Claude, NVIDIA NIM, Custom/Ollama)
//! and voice-to-document dictation processing.

use std::fs;
use std::sync::OnceLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use natex_core::{
    resolve_safe_project_path, AppConfig, EngineKind, LatexCompiler, ProjectMeta, RuntimeState,
};
use natex_latex::{compile_latex_full, LatexCompileOptions};
use regex::Regex;
use serde::Serialize;
use serde_json::{json, Value};

const MAX_AUDIO_BASE64_BYTES: usize = 20 * 1024 * 1024;
const ALLOWED_AUDIO_MIMES: &[&str] = &[
    "audio/webm",
    "audio/wav",
    "audio/mp3",
    "audio/mpeg",
    "audio/ogg",
    "audio/mp4",
    "audio/m4a",
    "audio/aac",
    "audio/flac",
];

fn valid_model_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^[a-zA-Z0-9._-]{1,100}$").expect("valid model regex"))
}

fn clean_title_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"[^a-zA-Z0-9_\-áéíóúÁÉÍÓÚñÑ ]").expect("valid title regex"))
}

fn is_valid_model_name(model: &str) -> bool {
    valid_model_re().is_match(model)
}

fn is_disallowed_ip(ip: std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(v4) => v4.is_link_local() || v4.is_unspecified(),
        std::net::IpAddr::V6(v6) => {
            v6.is_unspecified()
                || (v6.segments()[0] & 0xffc0) == 0xfe80
                || v6
                    .to_ipv4_mapped()
                    .is_some_and(|v4| v4.is_link_local() || v4.is_unspecified())
        }
    }
}

fn validate_custom_api_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok("http://localhost:11434/v1/chat/completions".to_string());
    }
    let parsed = url::Url::parse(trimmed)
        .map_err(|e| format!("URL personalizada inválida: {e}"))?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("La URL personalizada debe usar http:// o https://.".into());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("La URL personalizada no debe incluir credenciales.".into());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "La URL personalizada debe incluir un host válido.".to_string())?;
    let host_lower = host.to_ascii_lowercase();
    if host_lower == "metadata.google.internal" || host_lower == "169.254.169.254" {
        return Err("Host de metadatos no permitido en URL personalizada.".into());
    }
    let bare_host = host_lower.trim_start_matches('[').trim_end_matches(']');
    if let Ok(ip) = bare_host.parse::<std::net::IpAddr>() {
        if is_disallowed_ip(ip) {
            return Err("Dirección IP no permitida en URL personalizada.".into());
        }
    }
    Ok(parsed.to_string())
}

const DEFAULT_SYSTEM_PROMPT: &str = "Eres el asistente inteligente de NaTex Studio, un editor y compilador de LaTeX y Typst moderno y veloz. Responde de manera concisa, clara, directa y profesional. Cuando sea pertinente, incluye fragmentos de código listos para copiar y compilar.";

const GEMINI_FALLBACK_MODELS: &[&str] = &[
    "gemini-3.5-flash",
    "gemini-3.1-flash-lite",
    "gemini-flash-latest",
];

/// Structured response returned by `process_voice_dictation`.
#[derive(Debug, Clone, Serialize)]
pub struct VoiceProcessResult {
    pub success: bool,
    pub project: String,
    pub has_pdf: bool,
    pub pdf_url: Option<String>,
    pub code: String,
    pub engine: EngineKind,
}

/// Routes an AI chat/completion request to the configured provider.
pub async fn call_ai_service(
    client: &reqwest::Client,
    prompt: &str,
    system_prompt: Option<&str>,
    cfg: &AppConfig,
) -> Result<String, String> {
    let provider = cfg.ai_provider.trim().to_lowercase();
    let custom_model = cfg.ai_model.trim();
    if !custom_model.is_empty() && !is_valid_model_name(custom_model) {
        return Err("Nombre de modelo inválido. Solo se permiten letras, números, '.', '_' y '-' (máx. 100 caracteres).".into());
    }
    let sys_prompt = system_prompt
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_SYSTEM_PROMPT);

    match provider.as_str() {
        "gemini" => call_gemini(client, prompt, sys_prompt, cfg, custom_model).await,
        "openai" => {
            let api_key = cfg.openai_api_key.trim();
            if api_key.is_empty() {
                return Err("Falta la API Key de OpenAI. Puedes ingresarla en Ajustes (⚙️).".into());
            }
            let model = if custom_model.is_empty() {
                "gpt-4o-mini"
            } else {
                custom_model
            };
            call_openai_compatible(
                client,
                "OpenAI",
                "https://api.openai.com/v1/chat/completions",
                Some(api_key),
                model,
                sys_prompt,
                prompt,
                Some(0.7),
                None,
            )
            .await
        }
        "claude" => call_claude(client, prompt, sys_prompt, cfg, custom_model).await,
        "nvidia" => {
            let api_key = cfg.nvidia_api_key.trim();
            if api_key.is_empty() {
                return Err(
                    "Falta la API Key de NVIDIA NIM. Puedes ingresarla en Ajustes (⚙️).".into(),
                );
            }
            let model = if custom_model.is_empty() {
                "meta/llama-3.1-70b-instruct"
            } else {
                custom_model
            };
            call_openai_compatible(
                client,
                "NVIDIA",
                "https://integrate.api.nvidia.com/v1/chat/completions",
                Some(api_key),
                model,
                sys_prompt,
                prompt,
                Some(0.6),
                Some(4096),
            )
            .await
        }
        "custom" => {
            let endpoint = validate_custom_api_url(&cfg.custom_api_url)?;
            let api_key = cfg.custom_api_key.trim();
            let model = if custom_model.is_empty() {
                "llama3.2"
            } else {
                custom_model
            };
            call_openai_compatible(
                client,
                "API Personalizada",
                &endpoint,
                if api_key.is_empty() {
                    None
                } else {
                    Some(api_key)
                },
                model,
                sys_prompt,
                prompt,
                None,
                None,
            )
            .await
        }
        other => Err(format!("Proveedor de IA desconocido: '{other}'.")),
    }
}

async fn call_gemini(
    client: &reqwest::Client,
    prompt: &str,
    sys_prompt: &str,
    cfg: &AppConfig,
    custom_model: &str,
) -> Result<String, String> {
    let api_key = cfg.gemini_api_key.trim();
    if api_key.is_empty() {
        return Err("Falta la API Key de Google Gemini. Puedes ingresarla en Ajustes (⚙️).".into());
    }

    let models: Vec<&str> = if custom_model.is_empty() {
        GEMINI_FALLBACK_MODELS.to_vec()
    } else {
        vec![custom_model]
    };

    let mut last_error: Option<String> = None;
    for model in models {
        let url = format!(
            "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        );
        let payload = json!({
            "contents": [{
                "parts": [{
                    "text": format!("{sys_prompt}\n\nUsuario: {prompt}")
                }]
            }]
        });

        match client
            .post(&url)
            .header("x-goog-api-key", api_key)
            .json(&payload)
            .timeout(Duration::from_secs(40))
            .send()
            .await
        {
            Ok(resp) => {
                let status = resp.status();
                if status.is_success() {
                    let body: Value = resp
                        .json()
                        .await
                        .map_err(|e| format!("Error al parsear respuesta de Gemini: {e}"))?;
                    let text = body["candidates"][0]["content"]["parts"][0]["text"]
                        .as_str()
                        .ok_or_else(|| "Gemini devolvió una respuesta vacía.".to_string())?;
                    return Ok(text.to_string());
                }
                let code = status.as_u16();
                let err_msg = resp.text().await.unwrap_or_default();
                let formatted = format!("Error de Gemini ({model}, HTTP {code}): {err_msg}");
                if matches!(code, 404 | 429 | 503) {
                    last_error = Some(formatted);
                    continue;
                }
                return Err(formatted);
            }
            Err(err) => {
                last_error = Some(format!("Error al conectar con Gemini ({model}): {err}"));
                continue;
            }
        }
    }

    Err(last_error.unwrap_or_else(|| "No se pudo conectar con los modelos de Gemini.".into()))
}

#[allow(clippy::too_many_arguments)]
async fn call_openai_compatible(
    client: &reqwest::Client,
    label: &str,
    url: &str,
    api_key: Option<&str>,
    model: &str,
    sys_prompt: &str,
    prompt: &str,
    temperature: Option<f64>,
    max_tokens: Option<u32>,
) -> Result<String, String> {
    let mut payload = json!({
        "model": model,
        "messages": [
            { "role": "system", "content": sys_prompt },
            { "role": "user", "content": prompt }
        ]
    });

    if let Some(temp) = temperature {
        payload["temperature"] = json!(temp);
    }
    if let Some(max_tok) = max_tokens {
        payload["max_tokens"] = json!(max_tok);
    }

    let mut req = client.post(url).json(&payload).timeout(Duration::from_secs(40));
    if let Some(key) = api_key {
        req = req.bearer_auth(key);
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("Error al conectar con {label}: {e}"))?;

    let status = resp.status();
    if !status.is_success() {
        let err_msg = resp.text().await.unwrap_or_default();
        return Err(format!("Error de {label} (HTTP {}): {err_msg}", status.as_u16()));
    }

    let body: Value = resp
        .json()
        .await
        .map_err(|e| format!("Error al parsear respuesta de {label}: {e}"))?;

    body["choices"][0]["message"]["content"]
        .as_str()
        .map(str::to_string)
        .ok_or_else(|| format!("{label} devolvió una respuesta vacía."))
}

async fn call_claude(
    client: &reqwest::Client,
    prompt: &str,
    sys_prompt: &str,
    cfg: &AppConfig,
    custom_model: &str,
) -> Result<String, String> {
    let api_key = cfg.claude_api_key.trim();
    if api_key.is_empty() {
        return Err(
            "Falta la API Key de Anthropic Claude. Puedes ingresarla en Ajustes (⚙️).".into(),
        );
    }

    let model = if custom_model.is_empty() {
        "claude-3-5-sonnet-20241022"
    } else {
        custom_model
    };

    let payload = json!({
        "model": model,
        "max_tokens": 4096,
        "system": sys_prompt,
        "messages": [
            { "role": "user", "content": prompt }
        ]
    });

    let resp = client
        .post("https://api.anthropic.com/v1/messages")
        .header("x-api-key", api_key)
        .header("anthropic-version", "2023-06-01")
        .json(&payload)
        .timeout(Duration::from_secs(40))
        .send()
        .await
        .map_err(|e| format!("Error al conectar con Claude: {e}"))?;

    let status = resp.status();
    if !status.is_success() {
        let err_msg = resp.text().await.unwrap_or_default();
        return Err(format!("Error de Claude (HTTP {}): {err_msg}", status.as_u16()));
    }

    let body: Value = resp
        .json()
        .await
        .map_err(|e| format!("Error al parsear respuesta de Claude: {e}"))?;

    body["content"][0]["text"]
        .as_str()
        .map(str::to_string)
        .ok_or_else(|| "Claude devolvió una respuesta vacía.".into())
}

/// Transcribes recorded audio via Gemini multimodal API into `.tex` or `.typ`, saves it as a
/// project, and compiles it to PDF.
#[allow(clippy::too_many_arguments)]
pub async fn process_voice_dictation(
    client: &reqwest::Client,
    state: &RuntimeState,
    audio_base64: &str,
    mime_type: &str,
    title: &str,
    provided_key: &str,
    engine: Option<EngineKind>,
    is_guest: bool,
) -> Result<VoiceProcessResult, String> {
    if audio_base64.trim().is_empty() {
        return Err("No se recibió ningún audio grabado.".into());
    }
    if audio_base64.len() > MAX_AUDIO_BASE64_BYTES {
        return Err("El audio grabado excede el tamaño máximo permitido (20 MB).".into());
    }

    let trimmed_provided = provided_key.trim();
    let api_key = if is_guest {
        if trimmed_provided.is_empty() {
            return Err(
                "Falta la clave gratuita de Google Gemini. Por favor ingrésala para continuar."
                    .into(),
            );
        }
        trimmed_provided.to_string()
    } else {
        let mut cfg = state
            .config
            .write()
            .map_err(|_| "Error interno al leer configuración.".to_string())?;
        if !trimmed_provided.is_empty() {
            if trimmed_provided != cfg.gemini_api_key {
                cfg.gemini_api_key = trimmed_provided.to_string();
                drop(cfg);
                let _ = state.persist_config();
            }
            trimmed_provided.to_string()
        } else {
            cfg.gemini_api_key.clone()
        }
    };

    if api_key.trim().is_empty() {
        return Err(
            "Falta la clave gratuita de Google Gemini. Por favor ingrésala para continuar.".into(),
        );
    }

    let target_engine = engine.unwrap_or(EngineKind::Latex);
    let base_proj_name = build_voice_project_name(title);
    let prompt_text = voice_prompt_for_engine(target_engine);
    let clean_mime = mime_type
        .split(';')
        .next()
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "audio/webm".to_string());
    if !ALLOWED_AUDIO_MIMES.contains(&clean_mime.as_str()) {
        return Err(format!("Tipo MIME de audio no permitido: '{clean_mime}'."));
    }

    let mut generated_code: Option<String> = None;
    let mut last_err: Option<String> = None;

    for model in GEMINI_FALLBACK_MODELS {
        let url = format!(
            "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        );
        let payload = json!({
            "contents": [{
                "parts": [
                    {
                        "inlineData": {
                            "mimeType": clean_mime,
                            "data": audio_base64
                        }
                    },
                    {
                        "text": prompt_text
                    }
                ]
            }]
        });

        match client
            .post(&url)
            .header("x-goog-api-key", &api_key)
            .json(&payload)
            .timeout(Duration::from_secs(150))
            .send()
            .await
        {
            Ok(resp) => {
                let status = resp.status();
                if status.is_success() {
                    let body: Value = resp
                        .json()
                        .await
                        .map_err(|e| format!("Error al parsear respuesta de Gemini: {e}"))?;
                    if let Some(raw_text) = body["candidates"][0]["content"]["parts"][0]["text"].as_str()
                    {
                        generated_code = Some(strip_markdown_fences(raw_text));
                        break;
                    }
                    last_err = Some("Gemini no devolvió texto.".into());
                    continue;
                }
                let code = status.as_u16();
                let err_msg = resp.text().await.unwrap_or_default();
                let formatted = format!("Error de Google Gemini ({model}, HTTP {code}): {err_msg}");
                if matches!(code, 404 | 429 | 503) {
                    last_err = Some(formatted);
                    continue;
                }
                return Err(formatted);
            }
            Err(err) => {
                last_err = Some(format!("Error al procesar con IA ({model}): {err}"));
                continue;
            }
        }
    }

    let code = generated_code.ok_or_else(|| {
        last_err.unwrap_or_else(|| "Gemini no devolvió texto.".to_string())
    })?;

    let (proj_name, proj_dir) = {
        let mut candidate = base_proj_name.clone();
        let mut counter = 1usize;
        loop {
            let (dir, _) = resolve_safe_project_path(&state.paths.projects_dir, &candidate, None)
                .map_err(|e| e.to_string())?;
            if !dir.exists() {
                break (candidate, dir);
            }
            candidate = format!("{base_proj_name}_{counter}");
            counter += 1;
            if counter > 10_000 {
                return Err("No se pudo asignar un nombre único para el proyecto de voz.".into());
            }
        }
    };
    fs::create_dir_all(&proj_dir).map_err(|e| format!("No se pudo crear el proyecto: {e}"))?;

    let meta = ProjectMeta {
        engine: target_engine,
        latex_compiler: LatexCompiler::Auto,
        tags: Vec::new(),
        auto_resolved_engine: None,
        auto_probe_count: 0,
        folder: String::new(),
    };
    meta.save(&proj_dir)
        .map_err(|e| format!("No se pudo guardar .natex.json: {e}"))?;

    let entry_file = target_engine.main_file();
    fs::write(proj_dir.join(entry_file), &code)
        .map_err(|e| format!("No se pudo escribir {entry_file}: {e}"))?;

    let has_pdf = match target_engine {
        EngineKind::Typst => {
            let res = natex_typst::compile_simple_typst(&state.paths, &proj_dir, entry_file).await;
            res.success
        }
        EngineKind::Latex => {
            let paths = state.paths.clone();
            let dir = proj_dir.clone();
            let src = code.clone();
            tokio::task::spawn_blocking(move || {
                let opts = LatexCompileOptions {
                    allow_shell_escape: false,
                    auto_install_packages: false,
                    auto_bibtex_multipass: true,
                };
                compile_latex_full(&paths, &dir, "main.tex", &src, LatexCompiler::Auto, opts, None, true)
                    .result
                    .success
            })
            .await
            .unwrap_or(false)
        }
    };

    if !is_guest {
        if let Ok(mut cfg) = state.config.write() {
            cfg.last_project = proj_name.clone();
        }
        let _ = state.persist_config();
    }

    let pdf_url = if has_pdf {
        Some(format!("/api/pdf?name={}", percent_encode(&proj_name)))
    } else {
        None
    };

    Ok(VoiceProcessResult {
        success: true,
        project: proj_name,
        has_pdf,
        pdf_url,
        code,
        engine: target_engine,
    })
}

fn build_voice_project_name(title: &str) -> String {
    let trimmed = title.trim();
    if !trimmed.is_empty() {
        let mut clean = clean_title_re()
            .replace_all(trimmed, "")
            .trim()
            .replace(' ', "_");
        if clean.chars().count() > 80 {
            clean = clean.chars().take(80).collect();
        }
        if !clean.is_empty() {
            return if clean.starts_with("Clase_") {
                clean
            } else {
                format!("Clase_{clean}")
            };
        }
    }

    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let (year, month, day, hour, min) = format_utc_components(secs);
    format!("Clase_{year:04}-{month:02}-{day:02}_{hour:02}{min:02}")
}

fn format_utc_components(epoch_secs: u64) -> (i64, u32, u32, u32, u32) {
    let days = (epoch_secs / 86_400) as i64;
    let rem = epoch_secs % 86_400;
    let hour = (rem / 3_600) as u32;
    let min = ((rem % 3_600) / 60) as u32;

    // Howard Hinnant's civil-from-days algorithm.
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + if m <= 2 { 1 } else { 0 };
    (year, m as u32, d as u32, hour, min)
}

fn strip_markdown_fences(raw: &str) -> String {
    let mut s = raw.trim().to_string();
    for prefix in ["```latex", "```typst", "```typ", "```tex", "```"] {
        if s.to_lowercase().starts_with(prefix) {
            s = s[prefix.len()..].trim_start().to_string();
            break;
        }
    }
    if let Some(stripped) = s.strip_suffix("```") {
        s = stripped.trim_end().to_string();
    }
    s
}

fn voice_prompt_for_engine(engine: EngineKind) -> &'static str {
    match engine {
        EngineKind::Latex => concat!(
            "Eres un profesor universitario y asistente académico de élite, experto en transcripción y redacción de apuntes científicos en LaTeX.\n",
            "Escucha con atención este audio de una clase y elabora un documento LaTeX formal, completo, pulcro y listo para compilar.\n\n",
            "EL DOCUMENTO DEBE CONTENER ESTRICTAMENTE LAS SIGUIENTES 3 SECCIONES EN ESTE ORDEN:\n\n",
            "\\section{Transcripción Textual de la Clase}\n",
            "Transcribe de manera fiel y completa todo lo dicho en la grabación de la clase. ",
            "Organiza el contenido en párrafos fluidos y bien puntuados. Cualquier fórmula, variable, constante, cálculo o teorema mencionado ",
            "debe transcribirse a notación matemática LaTeX ($...$ o \\[ ... \\]).\n\n",
            "\\section{Temas Principales}\n",
            "Una lista ordenada con viñetas (utilizando el entorno \\begin{itemize} ... \\end{itemize}) con los temas centrales, ",
            "conceptos clave, propiedades y definiciones abordadas en la clase.\n\n",
            "\\section{Resumen Detallado y Fórmulas}\n",
            "Escribe un resumen pedagógico, exhaustivo, riguroso y de alto nivel ('bien pulido') de los temas tratados. ",
            "Desarrolla las explicaciones de forma clara, incluyendo teoremas, propiedades, ejemplos paso a paso y ",
            "todas las fórmulas matemáticas destacadas en bloque (usando \\begin{equation} o \\begin{align*}).\n\n",
            "REGLAS TÉCNICAS OBLIGATORIAS:\n",
            "- Devuelve un documento LaTeX COMPLETO que comience con \\documentclass[11pt, a4paper]{article} e incluya los paquetes:\n",
            "  \\usepackage[utf8]{inputenc}, \\usepackage[spanish]{babel}, \\usepackage{amsmath, amssymb, amsthm}, \\usepackage{geometry}, \\usepackage{hyperref}, \\usepackage{xcolor}.\n",
            "- Asigna un \\title descriptivo según el tema de la clase, \\author{Apuntes de Clase - NaTex} y \\date{\\today}.\n",
            "- Incluye \\begin{document}, \\maketitle y concluye con \\end{document}.\n",
            "- NO uses bloques de comillas invertidas ni markdown (NO ```latex ni ```). Devuelve ÚNICAMENTE el código LaTeX puro."
        ),
        EngineKind::Typst => concat!(
            "Eres un profesor universitario y asistente académico de élite, experto en transcripción y redacción de apuntes científicos en Typst.\n",
            "Escucha con atención este audio de una clase y elabora un documento Typst (.typ) formal, completo, pulcro y listo para compilar.\n\n",
            "EL DOCUMENTO DEBE CONTENER ESTRICTAMENTE LAS SIGUIENTES 3 SECCIONES EN ESTE ORDEN:\n\n",
            "= Transcripción Textual de la Clase\n",
            "Transcribe de manera fiel y completa todo lo dicho en la grabación de la clase en párrafos fluidos, ",
            "usando sintaxis matemática de Typst ($...$).\n\n",
            "= Temas Principales\n",
            "Lista con viñetas (- ...) de los temas centrales, conceptos clave y definiciones.\n\n",
            "= Resumen Detallado y Fórmulas\n",
            "Resumen pedagógico exhaustivo con teoremas, propiedades, ejemplos y fórmulas destacadas ($ ... $).\n\n",
            "REGLAS TÉCNICAS OBLIGATORIAS:\n",
            "- Configura #set page(paper: \"a4\") y #set text(lang: \"es\", size: 11pt) al inicio.\n",
            "- NO uses bloques de comillas invertidas ni markdown (NO ```typst ni ```). Devuelve ÚNICAMENTE el código Typst puro."
        ),
    }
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
