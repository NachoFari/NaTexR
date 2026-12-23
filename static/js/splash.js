// =========================================================================
// NaTexR v2 - Real Startup Loading Screen Controller
// =========================================================================

let splashTimers = [];
let splashRafId = null;
let splashRunToken = 0;

const SPLASH_HOLD_DONE_MS = 520;
const SPLASH_FADE_MS = 500;
const SPLASH_TASK_TIMEOUT_MS = 6000;

/**
 * Limpia temporizadores y animaciones pendientes de la pantalla de carga
 */
function clearSplashTimers() {
    splashTimers.forEach(t => clearTimeout(t));
    splashTimers = [];
    if (splashRafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(splashRafId);
        splashRafId = null;
    }
}

function getDefaultSplashTasks() {
    return [
        {
            pct: 18,
            labelEs: 'Inicializando interfaz...',
            labelEn: 'Initializing interface...',
            minMs: 420,
            task: () => Promise.resolve()
        },
        {
            pct: 38,
            labelEs: 'Cargando configuración...',
            labelEn: 'Loading configuration...',
            minMs: 650,
            task: () => fetch('/api/config').then(r => (r.ok ? r.json() : null)).catch(() => null)
        },
        {
            pct: 62,
            labelEs: 'Cargando proyectos...',
            labelEn: 'Loading projects...',
            minMs: 850,
            task: () => fetch('/api/projects').then(r => (r.ok ? r.json() : null)).catch(() => null)
        },
        {
            pct: 82,
            labelEs: 'Verificando motores LaTeX y Typst...',
            labelEn: 'Checking LaTeX & Typst engines...',
            minMs: 850,
            task: () => fetch('/api/engines').then(r => (r.ok ? r.json() : null)).catch(() => null)
        },
        {
            pct: 94,
            labelEs: 'Preparando fuentes y visor PDF...',
            labelEn: 'Preparing fonts and PDF viewer...',
            minMs: 600,
            task: () => (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve())
        }
    ];
}

function waitMs(ms) {
    return new Promise(resolve => {
        const id = setTimeout(resolve, ms);
        splashTimers.push(id);
    });
}

function runWithTimeout(taskFn, timeoutMs) {
    let p;
    try {
        p = Promise.resolve(typeof taskFn === 'function' ? taskFn() : null);
    } catch (_) {
        p = Promise.resolve(null);
    }
    return Promise.race([
        p.catch(() => null),
        waitMs(timeoutMs)
    ]);
}

function animateSplashProgress(fromPct, toPct, durationMs, token, ui) {
    return new Promise(resolve => {
        const start = performance.now();
        const dur = Math.max(180, durationMs);
        const step = (now) => {
            if (token !== splashRunToken) {
                resolve();
                return;
            }
            const t = Math.min(1, (now - start) / dur);
            // Ease-out cubic for natural deceleration
            const eased = 1 - Math.pow(1 - t, 3);
            const val = fromPct + (toPct - fromPct) * eased;
            const rounded = Math.round(val);
            if (ui.fill) ui.fill.style.width = val.toFixed(2) + '%';
            if (ui.pct) ui.pct.textContent = rounded + '%';
            if (ui.track) ui.track.setAttribute('aria-valuenow', String(rounded));
            if (t < 1) {
                splashRafId = requestAnimationFrame(step);
            } else {
                splashRafId = null;
                resolve();
            }
        };
        splashRafId = requestAnimationFrame(step);
    });
}

/**
 * Inicializa y ejecuta la pantalla de carga real de NaTexR v2
 * @param {boolean} [force=false] - Si es true, ignora sessionStorage y reproduce la pantalla de carga
 * @param {Array} [bootTasks] - Etapas reales opcionales a ejecutar mientras avanza la barra
 */
function initSplashIntro(force = false, bootTasks = null) {
    const splashEl = document.getElementById('natexSplashIntro');
    if (!splashEl) return;

    const urlParams = new URLSearchParams(window.location.search);
    const tasksToRun = Array.isArray(bootTasks) && bootTasks.length > 0 ? bootTasks : getDefaultSplashTasks();

    // Parámetro 'nosplash=1' apaga la pantalla de carga
    if (urlParams.get('nosplash') === '1') {
        splashEl.classList.add('hidden');
        splashEl.classList.remove('splash-closing');
        tasksToRun.forEach(step => {
            if (step && typeof step.task === 'function') {
                try { Promise.resolve(step.task()).catch(() => {}); } catch (_) {}
            }
        });
        return;
    }

    // Si ya se mostró en esta sesión y no se fuerza explícitamente, ocultar de inmediato
    if (!force && sessionStorage.getItem('natex_splash_shown') === '1' && urlParams.get('splash') !== '1') {
        splashEl.classList.add('hidden');
        splashEl.classList.remove('splash-closing');
        tasksToRun.forEach(step => {
            if (step && typeof step.task === 'function') {
                try { Promise.resolve(step.task()).catch(() => {}); } catch (_) {}
            }
        });
        return;
    }

    clearSplashTimers();
    const myToken = ++splashRunToken;

    // Marcar como mostrada en esta sesión de navegación
    sessionStorage.setItem('natex_splash_shown', '1');

    // Asegurar visibilidad
    splashEl.classList.remove('hidden', 'splash-closing');

    // Determinar idioma activo
    const isEn = (typeof currentLanguage !== 'undefined' && currentLanguage === 'en');

    // Determinar y aplicar tema activo sobre la mascota
    const activeTheme = urlParams.get('theme') ||
                        localStorage.getItem('natex_theme') ||
                        (typeof currentTheme !== 'undefined' ? currentTheme : 'fox');

    if (typeof getThemeMeta === 'function') {
        const meta = getThemeMeta(activeTheme);
        if (meta) {
            const mascotEl = document.getElementById('splashMascotIcon');
            if (mascotEl && meta.svg) {
                mascotEl.innerHTML = meta.svg;
            }
        }
    }

    const brandSubEl = document.getElementById('splashBrandSub');
    if (brandSubEl) {
        brandSubEl.innerText = 'Studio';
    }

    const ui = {
        fill: document.getElementById('splashProgressFill'),
        track: document.getElementById('splashProgressTrack'),
        status: document.getElementById('splashStatusText'),
        pct: document.getElementById('splashProgressPct')
    };

    // Re-disparar animaciones CSS si es una repetición
    if (force) {
        const mascotFrame = splashEl.querySelector('.splash-mascot-frame');
        if (mascotFrame) {
            mascotFrame.style.animation = 'none';
            void mascotFrame.offsetWidth;
            mascotFrame.style.animation = '';
        }
        const titleStack = splashEl.querySelector('.splash-title-stack');
        if (titleStack) {
            titleStack.style.animation = 'none';
            void titleStack.offsetWidth;
            titleStack.style.animation = '';
        }
        const loaderContainer = splashEl.querySelector('.splash-loader-container');
        if (loaderContainer) {
            loaderContainer.style.animation = 'none';
            void loaderContainer.offsetWidth;
            loaderContainer.style.animation = '';
        }
    }

    // Reiniciar barra de progreso a 0%
    if (ui.fill) {
        ui.fill.style.transition = 'none';
        ui.fill.style.width = '0%';
    }
    if (ui.pct) ui.pct.textContent = '0%';
    if (ui.track) ui.track.setAttribute('aria-valuenow', '0');
    if (ui.status) ui.status.textContent = isEn ? 'Starting NaTexR v1.2.0...' : 'Iniciando NaTexR v1.2.0...';

    // Modo congelado para capturas y pruebas automatizadas ('splashHold=1')
    if (urlParams.get('splashHold') === '1') {
        if (ui.fill) ui.fill.style.width = '68%';
        if (ui.pct) ui.pct.textContent = '68%';
        if (ui.track) ui.track.setAttribute('aria-valuenow', '68');
        if (ui.status) ui.status.textContent = isEn ? 'Checking LaTeX & Typst engines...' : 'Verificando motores LaTeX y Typst...';
        return;
    }

    // Ejecutar las etapas reales de arranque sincronizadas con la barra
    (async () => {
        let currentPct = 0;

        for (const step of tasksToRun) {
            if (myToken !== splashRunToken) return;
            const label = isEn ? (step.labelEn || step.labelEs || '') : (step.labelEs || step.labelEn || '');
            if (ui.status && label) ui.status.textContent = label;

            const targetPct = Math.min(98, Math.max(currentPct, Number(step.pct) || currentPct + 15));
            const minMs = Number(step.minMs) || 600;

            await Promise.all([
                runWithTimeout(step.task, SPLASH_TASK_TIMEOUT_MS),
                animateSplashProgress(currentPct, targetPct, minMs, myToken, ui)
            ]);
            currentPct = targetPct;
        }

        if (myToken !== splashRunToken) return;
        if (ui.status) ui.status.textContent = isEn ? 'Ready!' : '¡Listo!';
        await animateSplashProgress(currentPct, 100, 380, myToken, ui);

        if (myToken !== splashRunToken) return;
        await waitMs(SPLASH_HOLD_DONE_MS);

        if (myToken !== splashRunToken) return;
        splashEl.classList.add('splash-closing');

        await waitMs(SPLASH_FADE_MS);
        if (myToken !== splashRunToken) return;
        splashEl.classList.add('hidden');
        splashEl.classList.remove('splash-closing');
    })();
}

/**
 * Vuelve a reproducir la pantalla de carga en cualquier momento
 */
function replaySplashIntro() {
    initSplashIntro(true, getDefaultSplashTasks());
}

// Exposición global
if (typeof window !== 'undefined') {
    window.initSplashIntro = initSplashIntro;
    window.replaySplashIntro = replaySplashIntro;
}
