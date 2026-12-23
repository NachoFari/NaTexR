// NaTex Studio - Auto-Updater Module (1-Click Popup + What's New Modal)
const NATEXR_RELEASES_URL = 'https://github.com/NachoFari/NaTexR/releases';
const NATEXR_DEFAULT_VERSION = 'v1.2.0';
const NATEXR_LAST_SEEN_KEY = 'natex_last_seen_version';
const NATEXR_DISMISSED_SESSION_KEY = 'natex_upd_dismissed_ver';

let _latestUpdateData = null;
let _updatePollTimer = null;
let _lastInstalledVersion = NATEXR_DEFAULT_VERSION;

const BUILTIN_RELEASE_NOTES = {
    es: {
        'v1.2.0': `### Nuevas funciones y mejoras en NaTexR v1.2.0
- **Seguridad integral reforzada**: servidor enlazado a \`127.0.0.1\` con token de sesión \`HttpOnly\`, API keys cifradas con **Windows DPAPI** y enmascaradas en Ajustes, verificación **SHA-256** en el auto-updater, SVGs de Typst aislados en Blob \`<img>\`, cabeceras \`nosniff\`/CSP/sandbox y \`-shell-escape\` desactivado por defecto.
- **Carpetas y subcarpetas en Inicio**: organiza tus proyectos con drag-and-drop, breadcrumbs, menú de clic derecho y navegación por teclado (\`↑/↓/Enter/F2/Del\`).
- **Compilación más estable**: eliminada la condición de carrera en vistas previas paralelas de Typst, detección exacta de \`error_line\` en Tectonic y Outline libre de encabezados fantasma \`\\verb\`.
- **Editor y UX pulidos**: \`Ctrl+Z\` intacto al expandir snippets/auto-cierre, menú contextual unificado en el sidebar con atajos dinámicos, autocompletado multi-archivo, Diff por hunks (±3 líneas), contador de palabras Typst, resaltado \`Ctrl+F\`, dirty dot \`•\` en pestañas, paginador multi-página en Inicio y contraste WCAG AA en temas claros (\`sakura\`, \`rabbit\`, \`unicorn\`).`,
        'v1.1.0': `### Nuevas funciones en NaTexR v1.1.0
- **Auto-actualizador en 1 clic**: descarga e instala nuevas versiones sin usar Git.
- **Esquema multi-archivo (LaTeX y Typst)**: navega entre secciones de subarchivos incluidos directamente desde la barra lateral.
- **Visor visual de diferencias (Diff)**: compara cualquier snapshot del Historial con tu código actual en vivo.
- **Funciones & Atajos configurables**: activa herramientas del editor, opciones del compilador y personaliza atajos de teclado.
- **Vista previa fija en Inicio**: el panel de vista previa sigue el scroll al explorar proyectos largos.`,
        'v1.0.0': `### Bienvenido a NaTexR v1.0.0
- **Motor dual LaTeX y Typst**: compila proyectos académicos clásicos o documentos Typst con vista previa vectorial instantánea.
- **Constructor visual de ecuaciones y tablas**: inserta fórmulas con KaTeX y tablas estilizadas en un clic.
- **Asistente IA y Transcriptor de voz móvil**: genera apuntes, corrige errores y dicta desde tu teléfono.
- **20+ temas con mascotas pixel art**: personaliza la interfaz con efectos ambientales configurables.`
    },
    en: {
        'v1.2.0': `### What's New in NaTexR v1.2.0
- **Comprehensive security hardening**: server bound to \`127.0.0.1\` with an \`HttpOnly\` session token, **Windows DPAPI** encrypted API keys masked in Settings, **SHA-256** verified auto-updater, sandboxed Blob \`<img>\` Typst SVGs, \`nosniff\`/CSP/sandbox headers, and \`-shell-escape\` off by default.
- **Nested Home folders**: organize projects with drag-and-drop, breadcrumbs, right-click menus, and keyboard navigation (\`↑/↓/Enter/F2/Del\`).
- **More reliable compilation**: eliminated the parallel Typst live-preview race condition, fixed Tectonic \`error_line\` parsing, and stripped \`\\verb\`/verbatim ghost headings from the Outline.
- **Editor & UX polish**: undo-safe snippets/auto-pairing, unified sidebar right-click menus with live shortcut hints, cross-file autocomplete, hunk-windowed visual Diff (±3 lines), Typst-aware word count, \`Ctrl+F\` backdrop highlights, tab dirty dot \`•\`, multi-page Home preview pager, and WCAG AA contrast on light themes (\`sakura\`, \`rabbit\`, \`unicorn\`).`,
        'v1.1.0': `### What's New in NaTexR v1.1.0
- **1-click auto-updater**: download and install new releases without Git.
- **Multi-file outline (LaTeX & Typst)**: jump across sections in included subfiles directly from the sidebar.
- **Visual diff viewer**: compare any version history snapshot with your live editor code.
- **Configurable Features & Shortcuts**: toggle editor tools, compiler options, and customize keyboard shortcuts.
- **Sticky preview on Home**: the preview panel follows you while scrolling long project lists.`,
        'v1.0.0': `### Welcome to NaTexR v1.0.0
- **Dual LaTeX & Typst engine**: compile classic academic projects or Typst documents with instant vector preview.
- **Visual equation & table builders**: insert KaTeX formulas and styled tables in one click.
- **AI Assistant & mobile voice dictation**: generate lecture notes, fix errors, and dictate from your phone.
- **20+ pixel art mascot themes**: customize the UI with configurable ambient effects.`
    }
};

function getBuiltinReleaseNotes(ver) {
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const langNotes = isEn ? BUILTIN_RELEASE_NOTES.en : BUILTIN_RELEASE_NOTES.es;
    return langNotes[ver] || langNotes['v1.2.0'] || langNotes['v1.1.0'] || langNotes['v1.0.0'] || '';
}

function isStrictlyNewerVersion(latestTag, installedTag = NATEXR_DEFAULT_VERSION) {
    const parseParts = (str) => String(str || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    const l = parseParts(latestTag);
    const c = parseParts(installedTag);
    const len = Math.max(l.length, c.length);
    for (let i = 0; i < len; i++) {
        const lv = l[i] || 0;
        const cv = c[i] || 0;
        if (lv > cv) return true;
        if (lv < cv) return false;
    }
    return false;
}

function isNewerVersion(latestTag, installedTag = NATEXR_DEFAULT_VERSION) {
    return isStrictlyNewerVersion(latestTag, installedTag);
}

function updIcon(name, size = 14, cls = '') {
    return typeof window.natexIcon === 'function' ? window.natexIcon(name, size, cls) : '';
}

function updEscape(str) {
    if (typeof escapeHtml === 'function') return escapeHtml(str);
    return String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function renderSafeReleaseNotesMarkdown(rawMd) {
    const text = String(rawMd || '').trim();
    if (!text) {
        const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
        return `<p style="color:var(--text-muted); margin:0;">${isEn ? 'Performance improvements, stability updates, and general fixes.' : 'Mejoras de rendimiento, estabilidad y correcciones generales.'}</p>`;
    }

    const formatInline = (line) => {
        let safe = updEscape(line);
        safe = safe.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
        safe = safe.replace(/`([^`]+)`/g, '<code>$1</code>');
        return safe;
    };

    const lines = text.replace(/\r\n/g, '\n').split('\n');
    let html = '';
    let inList = false;

    for (let i = 0; i < lines.length; i++) {
        const trimmed = lines[i].trim();
        if (!trimmed) {
            if (inList) {
                html += '</ul>';
                inList = false;
            }
            continue;
        }
        const hMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
        if (hMatch) {
            if (inList) {
                html += '</ul>';
                inList = false;
            }
            const tag = hMatch[1].length <= 2 ? 'h4' : 'h5';
            html += `<${tag}>${formatInline(hMatch[2])}</${tag}>`;
            continue;
        }
        const liMatch = /^[-*•]\s+(.+)$/.exec(trimmed);
        if (liMatch) {
            if (!inList) {
                html += '<ul>';
                inList = true;
            }
            html += `<li>${formatInline(liMatch[1])}</li>`;
            continue;
        }
        if (inList) {
            html += '</ul>';
            inList = false;
        }
        html += `<p style="margin:4px 0;">${formatInline(trimmed)}</p>`;
    }
    if (inList) html += '</ul>';
    return html;
}

function formatBytesMB(bytes) {
    const num = Number(bytes) || 0;
    if (num <= 0) return '0.0 MB';
    return `${(num / (1024 * 1024)).toFixed(1)} MB`;
}

function stopUpdateStatusPolling() {
    if (_updatePollTimer) {
        clearInterval(_updatePollTimer);
        _updatePollTimer = null;
    }
}

function startUpdateStatusPolling() {
    stopUpdateStatusPolling();
    const progressWrap = document.getElementById('updModalProgressWrap');
    const progressBar = document.getElementById('updModalProgressBar');
    const progressPct = document.getElementById('updModalProgressPct');
    const progressStatus = document.getElementById('updModalProgressStatus');
    const errorBox = document.getElementById('updModalError');
    const btnInstall = document.getElementById('btnUpdModalInstallNow');
    const btnLater = document.getElementById('btnUpdModalLater');
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';

    if (progressWrap) progressWrap.classList.remove('hidden');

    _updatePollTimer = setInterval(async () => {
        try {
            const res = await fetch('/api/system/update_status');
            if (!res.ok) return;
            const st = await res.json();

            const pct = Math.max(0, Math.min(100, Math.round(Number(st.progress ?? st.percent ?? 0))));
            const downloaded = st.downloaded_bytes ?? st.bytes_downloaded ?? 0;
            const total = st.total_bytes ?? st.bytes_total ?? 0;
            const state = String(st.state || st.status || '').toLowerCase();
            let statusText = st.message || '';

            if (!statusText) {
                if (state.includes('download')) statusText = isEn ? 'Downloading...' : 'Descargando...';
                else if (state.includes('verif')) statusText = isEn ? 'Verifying...' : 'Verificando...';
                else if (state.includes('install') || state.includes('launch')) statusText = isEn ? 'Starting installer...' : 'Iniciando instalador...';
                else if (state.includes('done') || state.includes('ready')) statusText = isEn ? 'Installer launched!' : '¡Instalador iniciado!';
                else statusText = isEn ? 'Updating...' : 'Actualizando...';
            }

            const sizeSuffix = total > 0
                ? ` (${formatBytesMB(downloaded)} / ${formatBytesMB(total)})`
                : (downloaded > 0 ? ` (${formatBytesMB(downloaded)})` : '');

            if (progressBar) progressBar.style.width = `${pct}%`;
            if (progressPct) progressPct.textContent = `${pct}%`;
            if (progressStatus) {
                progressStatus.innerHTML = `${state.includes('done') || state.includes('ready') || state.includes('launch') ? updIcon('checkCircle', 13, 'nx-icon-ok') : updIcon('loader', 13, 'nx-spin')} <span>${updEscape(statusText + sizeSuffix)}</span>`;
            }

            if (state === 'error' || state === 'failed' || st.error) {
                stopUpdateStatusPolling();
                if (errorBox) {
                    errorBox.innerHTML = `${updIcon('warning', 14, 'nx-icon-err')} <span>${updEscape(st.error || statusText || (isEn ? 'Error during update.' : 'Error durante la actualización.'))}</span>`;
                    errorBox.classList.remove('hidden');
                }
                if (btnInstall) {
                    btnInstall.disabled = false;
                    btnInstall.innerHTML = `${updIcon('refresh', 14)} <span>${isEn ? 'Retry' : 'Reintentar'}</span>`;
                }
                if (btnLater) btnLater.disabled = false;
            } else if (state === 'completed' || state === 'done' || state === 'installed' || state === 'launching' || st.launching_installer) {
                stopUpdateStatusPolling();
                if (progressBar) progressBar.style.width = '100%';
                if (progressPct) progressPct.textContent = '100%';
                if (btnInstall) {
                    btnInstall.disabled = true;
                    btnInstall.innerHTML = `${updIcon('checkCircle', 14)} <span>${isEn ? 'Installer started' : 'Instalador iniciado'}</span>`;
                }
                if (btnLater) btnLater.disabled = false;
            }
        } catch (_) {
            // Keep polling briefly while server restarts or responds
        }
    }, 500);
}

function openUpdateAvailableModal(data) {
    const modal = document.getElementById('modalUpdateAvailable');
    if (!modal || !data) return;
    _latestUpdateData = data;

    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const installedVer = data.current_version || _lastInstalledVersion || NATEXR_DEFAULT_VERSION;
    const latestVer = data.latest_version || NATEXR_DEFAULT_VERSION;

    const curEl = document.getElementById('updModalCurrentVer');
    const latEl = document.getElementById('updModalLatestVer');
    const nameEl = document.getElementById('updModalReleaseName');
    const notesEl = document.getElementById('updModalReleaseNotes');
    const releasesLink = document.getElementById('linkUpdModalReleases');
    const progressWrap = document.getElementById('updModalProgressWrap');
    const errorBox = document.getElementById('updModalError');
    const btnInstall = document.getElementById('btnUpdModalInstallNow');
    const btnLater = document.getElementById('btnUpdModalLater');
    const btnClose = document.getElementById('btnCloseUpdModal');

    if (curEl) curEl.textContent = installedVer;
    if (latEl) latEl.textContent = latestVer;
    if (nameEl) nameEl.textContent = data.release_name || '';
    if (notesEl) {
        const notes = data.release_notes || data.body || getBuiltinReleaseNotes(latestVer);
        notesEl.innerHTML = renderSafeReleaseNotesMarkdown(notes);
    }
    if (releasesLink) {
        releasesLink.href = (typeof safeUrl === 'function' ? safeUrl(data.releases_page, false) : '') || NATEXR_RELEASES_URL;
        releasesLink.setAttribute('rel', 'noopener noreferrer');
    }
    if (progressWrap) progressWrap.classList.add('hidden');
    if (errorBox) {
        errorBox.classList.add('hidden');
        errorBox.innerHTML = '';
    }
    if (btnInstall) {
        btnInstall.disabled = false;
        btnInstall.innerHTML = `${updIcon('download', 14)} <span>${isEn ? 'Update now (1-click)' : 'Actualizar ahora (1 clic)'}</span>`;
    }
    if (btnLater) btnLater.disabled = false;

    const dismiss = () => {
        stopUpdateStatusPolling();
        try { sessionStorage.setItem(NATEXR_DISMISSED_SESSION_KEY, latestVer); } catch (_) {}
        modal.classList.add('hidden');
    };

    if (btnClose) btnClose.onclick = dismiss;
    if (btnLater) btnLater.onclick = dismiss;

    if (btnInstall) {
        btnInstall.onclick = async () => {
            btnInstall.disabled = true;
            if (btnLater) btnLater.disabled = true;
            if (errorBox) {
                errorBox.classList.add('hidden');
                errorBox.innerHTML = '';
            }
            btnInstall.innerHTML = `${updIcon('loader', 14, 'nx-spin')} <span>${isEn ? 'Starting...' : 'Iniciando...'}</span>`;

            const progressBar = document.getElementById('updModalProgressBar');
            const progressPct = document.getElementById('updModalProgressPct');
            const progressStatus = document.getElementById('updModalProgressStatus');
            if (progressWrap) progressWrap.classList.remove('hidden');
            if (progressBar) progressBar.style.width = '5%';
            if (progressPct) progressPct.textContent = '5%';
            if (progressStatus) {
                progressStatus.innerHTML = `${updIcon('loader', 13, 'nx-spin')} <span>${isEn ? 'Downloading...' : 'Descargando...'}</span>`;
            }

            try {
                const res = await fetch('/api/system/download_and_install_update', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        version: latestVer,
                        download_url: data.download_url || data.installer_url || ''
                    })
                });
                const resData = await res.json().catch(() => ({}));
                if (!res.ok || resData.success === false) {
                    throw new Error(resData.error || (isEn ? 'Automatic download unavailable. Use GitHub Releases.' : 'Descarga automática no disponible. Usa GitHub Releases.'));
                }
                startUpdateStatusPolling();
            } catch (err) {
                stopUpdateStatusPolling();
                if (progressWrap) progressWrap.classList.add('hidden');
                if (errorBox) {
                    errorBox.innerHTML = `${updIcon('warning', 14, 'nx-icon-err')} <span>${updEscape(err.message || String(err))}</span>`;
                    errorBox.classList.remove('hidden');
                }
                btnInstall.disabled = false;
                btnInstall.innerHTML = `${updIcon('refresh', 14)} <span>${isEn ? 'Retry' : 'Reintentar'}</span>`;
                if (btnLater) btnLater.disabled = false;
            }
        };
    }

    modal.classList.remove('hidden');
}

function openWhatsNewModal(versionOverride = null, notesOverride = null) {
    const modal = document.getElementById('modalWhatsNew');
    if (!modal) return;

    const ver = versionOverride || _lastInstalledVersion || NATEXR_DEFAULT_VERSION;
    const verLabel = document.getElementById('whatsNewVersionLabel');
    const bodyEl = document.getElementById('whatsNewBody');
    const btnClose = document.getElementById('btnCloseWhatsNew');
    const btnOk = document.getElementById('btnWhatsNewGotIt');

    if (verLabel) verLabel.textContent = ver;

    let notes = notesOverride || '';
    if (!notes) {
        if (_latestUpdateData && _latestUpdateData.current_release_notes) {
            notes = _latestUpdateData.current_release_notes;
        } else if (_latestUpdateData && _latestUpdateData.latest_version === ver && _latestUpdateData.release_notes) {
            notes = _latestUpdateData.release_notes;
        } else if (BUILTIN_RELEASE_NOTES.es[ver] || BUILTIN_RELEASE_NOTES.en[ver]) {
            notes = getBuiltinReleaseNotes(ver);
        } else {
            notes = getBuiltinReleaseNotes('v1.2.0');
        }
    }

    if (bodyEl) bodyEl.innerHTML = renderSafeReleaseNotesMarkdown(notes);

    const closeModal = () => {
        try { localStorage.setItem(NATEXR_LAST_SEEN_KEY, ver); } catch (_) {}
        modal.classList.add('hidden');
    };
    if (btnClose) btnClose.onclick = closeModal;
    if (btnOk) btnOk.onclick = closeModal;

    modal.classList.remove('hidden');
}

function maybeShowWhatsNewOnStartup(data) {
    const installedVer = (data && data.current_version) ? data.current_version : NATEXR_DEFAULT_VERSION;
    _lastInstalledVersion = installedVer;
    const lastSeen = localStorage.getItem(NATEXR_LAST_SEEN_KEY);

    if (!lastSeen) {
        try { localStorage.setItem(NATEXR_LAST_SEEN_KEY, installedVer); } catch (_) {}
        return;
    }

    if (isStrictlyNewerVersion(installedVer, lastSeen)) {
        openWhatsNewModal(
            installedVer,
            (data && data.current_release_notes) ||
            (data && data.latest_version === installedVer ? data.release_notes : null)
        );
        try { localStorage.setItem(NATEXR_LAST_SEEN_KEY, installedVer); } catch (_) {}
    }
}

async function checkForUpdates(manual = false) {
    const btnCheck = document.getElementById('btnCheckUpdates');
    const resultBox = document.getElementById('updateResultBox');
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';

    if (manual && btnCheck && resultBox) {
        btnCheck.disabled = true;
        btnCheck.innerHTML = `${updIcon('loader', 13, 'nx-spin')} ${isEn ? 'Checking...' : 'Comprobando...'}`;
        resultBox.classList.remove('hidden');
        resultBox.style.display = 'block';
        resultBox.innerHTML = `<span style="color:var(--text-muted);">${isEn ? 'Connecting to GitHub...' : 'Conectando con GitHub...'}</span>`;
    }

    try {
        const res = await fetch('/api/system/check_update');
        const data = await res.json();

        if (manual && btnCheck) {
            btnCheck.disabled = false;
            btnCheck.innerHTML = `${updIcon('search', 13)} ${isEn ? 'Check for Updates' : 'Comprobar Actualizaciones'}`;
        }

        if (!data.success) {
            if (manual && resultBox) {
                resultBox.innerHTML = `<div style="color:#EF4444;display:flex;align-items:center;gap:6px;">${updIcon('warning', 14, 'nx-icon-err')} ${updEscape(data.error || (isEn ? 'Could not connect to GitHub.' : 'No se pudo conectar con GitHub.'))}</div>`;
            }
            return data;
        }

        _latestUpdateData = data;
        const installedVer = data.current_version || NATEXR_DEFAULT_VERSION;
        _lastInstalledVersion = installedVer;
        const verLabel = document.getElementById('installedVersionLabel');
        if (verLabel) verLabel.textContent = installedVer;
        const reallyHasUpdate = Boolean(data.has_update && isNewerVersion(data.latest_version, installedVer));

        if (reallyHasUpdate) {
            if (manual && resultBox) {
                let html = `
                    <div style="color:#10B981; font-weight:600; margin-bottom:6px; display:flex; align-items:center; gap:6px;">
                        ${updIcon('rocket', 14, 'nx-icon-accent')} ${isEn ? 'New version available:' : '¡Nueva versión disponible:'} ${updEscape(data.latest_version)}
                    </div>
                `;
                if (data.release_name) {
                    html += `<div style="font-size:12px; margin-bottom:8px; color:var(--text-main);">${updEscape(data.release_name)}</div>`;
                }
                html += `<div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:8px;">
                    <button id="btnOpenUpdatePopup" class="btn-primary" style="font-size:12px; padding:6px 12px;">${updIcon('download', 13)} ${isEn ? 'Update now (1-click)' : 'Actualizar ahora (1 clic)'}</button>
                    <a href="${updEscape((typeof safeUrl === 'function' ? safeUrl(data.releases_page, false) : '') || NATEXR_RELEASES_URL)}" target="_blank" rel="noopener noreferrer" class="btn-secondary" style="font-size:12px; padding:6px 12px; text-decoration:none; display:inline-flex; align-items:center;">
                        ${updIcon('external', 13)} ${isEn ? 'GitHub Releases' : 'GitHub Releases'}
                    </a>
                </div>`;
                resultBox.innerHTML = html;

                const btnOpenPopup = document.getElementById('btnOpenUpdatePopup');
                if (btnOpenPopup) {
                    btnOpenPopup.onclick = () => openUpdateAvailableModal(data);
                }
            } else {
                showUpdateBanner(data);
            }
        } else if (manual && resultBox) {
            resultBox.innerHTML = `
                <div style="color:#10B981; display:flex; align-items:center; gap:6px;">
                    ${updIcon('checkCircle', 15, 'nx-icon-ok')}
                    <span>${isEn ? `You have the latest version (${updEscape(installedVer)}).` : `¡Tienes la versión más reciente (${updEscape(installedVer)})!`}</span>
                </div>
            `;
        }
        return data;
    } catch (e) {
        if (manual && btnCheck) {
            btnCheck.disabled = false;
            btnCheck.innerHTML = `${updIcon('search', 13)} ${isEn ? 'Check for Updates' : 'Comprobar Actualizaciones'}`;
        }
        if (manual && resultBox) {
            resultBox.innerHTML = `<div style="color:#EF4444;display:flex;align-items:center;gap:6px;">${updIcon('warning', 14, 'nx-icon-err')} Error: ${updEscape(e.message)}</div>`;
        }
        return { success: false, error: e.message };
    }
}

function initUpdateChecker() {
    const btnCheck = document.getElementById('btnCheckUpdates');
    if (btnCheck) {
        btnCheck.onclick = () => checkForUpdates(true);
    }

    // Bind "Novedades de esta versión" button in Settings
    const btnWhatsNew = document.getElementById('btnOpenWhatsNew');
    if (btnWhatsNew && !btnWhatsNew._natexBound) {
        btnWhatsNew._natexBound = true;
        btnWhatsNew.onclick = () => openWhatsNewModal();
    }

    // Verificación automática en segundo plano al arrancar
    setTimeout(async () => {
        try {
            const res = await fetch('/api/system/check_update');
            const data = await res.json();
            _latestUpdateData = data;
            const installedVer = data.current_version || NATEXR_DEFAULT_VERSION;
            _lastInstalledVersion = installedVer;
            const verLabel = document.getElementById('installedVersionLabel');
            if (verLabel) verLabel.textContent = installedVer;

            // Modal 2: Check if user just upgraded from an older version
            maybeShowWhatsNewOnStartup(data);

            // Modal 1: Auto-popup if newer version available and auto-check is enabled
            const isAuto = localStorage.getItem('natex_auto_update') !== 'false';
            if (isAuto && data.success && data.has_update && isNewerVersion(data.latest_version, installedVer)) {
                showUpdateBanner(data);
                const dismissedVer = sessionStorage.getItem(NATEXR_DISMISSED_SESSION_KEY);
                if (dismissedVer !== data.latest_version) {
                    openUpdateAvailableModal(data);
                }
            }
        } catch (_) {
            maybeShowWhatsNewOnStartup({ current_version: NATEXR_DEFAULT_VERSION });
        }
    }, 2200);
}

function showUpdateBanner(data) {
    const banner = document.getElementById('updateBanner');
    const bannerText = document.getElementById('updateBannerText');
    const btnUpdate = document.getElementById('btnBannerUpdate');
    const btnClose = document.getElementById('btnCloseBanner');
    if (!banner) return;

    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const ver = data.latest_version || NATEXR_DEFAULT_VERSION;
    const escapedVer = updEscape(ver);
    if (bannerText) {
        bannerText.innerHTML = isEn
            ? `<strong>New version available (${escapedVer})!</strong> Update NaTexR to get the latest features.`
            : `<strong>¡Nueva versión disponible (${escapedVer})!</strong> Actualiza NaTexR para obtener las últimas novedades.`;
    }
    banner.classList.remove('hidden');

    if (btnUpdate) {
        btnUpdate.onclick = () => {
            banner.classList.add('hidden');
            openUpdateAvailableModal(data);
        };
    }
    if (btnClose) {
        btnClose.onclick = () => {
            banner.classList.add('hidden');
            try { sessionStorage.setItem(NATEXR_DISMISSED_SESSION_KEY, ver); } catch (_) {}
        };
    }
}

function refreshUpdaterLanguage() {
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const banner = document.getElementById('updateBanner');
    if (banner && !banner.classList.contains('hidden') && _latestUpdateData) {
        const ver = _latestUpdateData.latest_version || NATEXR_DEFAULT_VERSION;
        const bannerText = document.getElementById('updateBannerText');
        if (bannerText) {
            bannerText.innerHTML = isEn
                ? `<strong>New version available (${updEscape(ver)})!</strong> Update NaTexR to get the latest features.`
                : `<strong>¡Nueva versión disponible (${updEscape(ver)})!</strong> Actualiza NaTexR para obtener las últimas novedades.`;
        }
    }
    const updModal = document.getElementById('modalUpdateAvailable');
    if (updModal && !updModal.classList.contains('hidden') && _latestUpdateData) {
        const btnInstall = document.getElementById('btnUpdModalInstallNow');
        if (btnInstall && !btnInstall.disabled) {
            btnInstall.innerHTML = `${updIcon('download', 14)} <span>${isEn ? 'Update now (1-click)' : 'Actualizar ahora (1 clic)'}</span>`;
        }
        const notesEl = document.getElementById('updModalReleaseNotes');
        if (notesEl) {
            const latVer = _latestUpdateData.latest_version || NATEXR_DEFAULT_VERSION;
            const notes = _latestUpdateData.release_notes || _latestUpdateData.body || getBuiltinReleaseNotes(latVer);
            notesEl.innerHTML = renderSafeReleaseNotesMarkdown(notes);
        }
    }
    const whatsNewModal = document.getElementById('modalWhatsNew');
    if (whatsNewModal && !whatsNewModal.classList.contains('hidden')) {
        const ver = (document.getElementById('whatsNewVersionLabel')?.textContent || _lastInstalledVersion || NATEXR_DEFAULT_VERSION).trim();
        const bodyEl = document.getElementById('whatsNewBody');
        if (bodyEl) {
            const notes = (_latestUpdateData && _latestUpdateData.current_release_notes)
                || getBuiltinReleaseNotes(ver);
            bodyEl.innerHTML = renderSafeReleaseNotesMarkdown(notes);
        }
    }
}

window.isStrictlyNewerVersion = isStrictlyNewerVersion;
window.isNewerVersion = isNewerVersion;
window.checkForUpdates = checkForUpdates;
window.initUpdateChecker = initUpdateChecker;
window.showUpdateBanner = showUpdateBanner;
window.openUpdateAvailableModal = openUpdateAvailableModal;
window.openWhatsNewModal = openWhatsNewModal;
window.refreshUpdaterLanguage = refreshUpdaterLanguage;
