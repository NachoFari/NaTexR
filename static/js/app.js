// NaTex Studio - Main Orchestrator Module

// Fail-safe dynamic script loader to ensure modular components are active
(function ensureModularScriptsLoaded() {
    const modules = [
        '/static/js/updater.js',
        '/static/js/settings_features.js',
        '/static/js/ai_assistant.js',
        '/static/js/voice_tunnel.js',
        '/static/js/dashboard.js',
        '/static/js/splash.js'
    ];
    modules.forEach(src => {
        if (!document.querySelector(`script[src="${src}"]`)) {
            const s = document.createElement('script');
            s.src = src;
            s.async = false;
            document.head.appendChild(s);
        }
    });
})();

function appIcon(name, size = 14, cls = '') {
    return typeof window.natexIcon === 'function' ? window.natexIcon(name, size, cls) : '';
}

// Inicialización de la Aplicación
document.addEventListener('DOMContentLoaded', () => {
    initSettings();
    if (typeof initHeartbeat === 'function') initHeartbeat();
    initResizer();
    if (typeof initEditor === 'function') initEditor();
    if (typeof initDashboard === 'function') initDashboard();
    if (typeof initMathKeyboard === 'function') initMathKeyboard();
    if (typeof initSyncTeX === 'function') initSyncTeX();
    if (typeof initVoiceDictate === 'function') initVoiceDictate();
    if (typeof initUpdateChecker === 'function') initUpdateChecker();
    if (typeof initProjectSidebar === 'function') initProjectSidebar();
    if (typeof initTableBuilder === 'function') initTableBuilder();
    if (typeof initAiAssistant === 'function') initAiAssistant();
    setupEventListeners();
    if (typeof setupCollaborationPolling === 'function') setupCollaborationPolling();

    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('p')) {
        setView('editor');
    } else {
        setView('home');
    }

    try { localStorage.removeItem('natex_gemini_key'); } catch (_) {}

    const urlThemeParam = urlParams.get('theme');
    if (urlThemeParam && /^[a-z0-9_-]{1,24}$/i.test(urlThemeParam)) {
        applyTheme(urlThemeParam);
    }

    const splashBootTasks = [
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
            task: () => (typeof loadConfigFromServer === 'function' ? loadConfigFromServer() : Promise.resolve())
        },
        {
            pct: 62,
            labelEs: 'Cargando proyectos...',
            labelEn: 'Loading projects...',
            minMs: 850,
            task: () => (typeof loadProjects === 'function' ? loadProjects() : Promise.resolve())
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

    if (typeof initSplashIntro === 'function') {
        initSplashIntro(false, splashBootTasks);
    } else if (typeof loadProjects === 'function') {
        loadProjects();
    }
    if (urlParams.get('modal') === 'math' && typeof openMathModal === 'function') {
        setTimeout(() => openMathModal(), 300);
    } else if (urlParams.get('modal') === 'table' && typeof window.openTableBuilder === 'function') {
        setTimeout(() => window.openTableBuilder(), 300);
    } else if (urlParams.get('modal') === 'settings') {
        const initialTab = urlParams.get('tab') || 'config';
        openSettingsModal(initialTab);
        const prov = urlParams.get('provider');
        if (prov) {
            setTimeout(() => {
                const sel = document.getElementById('selectAiProvider');
                if (sel) {
                    sel.value = prov;
                    if (typeof updateAiProviderPanels === 'function') updateAiProviderPanels(prov);
                    if (typeof updateAiBadge === 'function') updateAiBadge(prov);
                }
            }, 150);
        }
    }
});

function switchSettingsTab(tabId = 'config') {
    document.querySelectorAll('.settings-nav-btn').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-settings-tab') === tabId);
    });
    document.querySelectorAll('.settings-tab-pane').forEach(pane => {
        const isMatch = pane.getAttribute('data-settings-pane') === tabId;
        pane.classList.toggle('active', isMatch);
        pane.classList.toggle('hidden', !isMatch);
    });
    const scrollBox = document.querySelector('.settings-tab-scroll');
    if (scrollBox) scrollBox.scrollTop = 0;
}

function openSettingsModal(tabId = 'config') {
    const rawUrlTheme = new URLSearchParams(window.location.search).get('theme');
    const urlTheme = (rawUrlTheme && /^[a-z0-9_-]{1,24}$/i.test(rawUrlTheme)) ? rawUrlTheme : null;
    loadConfigFromServer();
    switchSettingsTab(tabId);
    const ms = document.getElementById('modalSettings');
    if (ms) ms.classList.remove('hidden');
    if (urlTheme) {
        applyTheme(urlTheme);
    }
}

// Configuración, Temas e Idiomas
function applyTheme(theme, customColor) {
    if (typeof theme !== 'string' || !/^[a-z0-9_-]{1,24}$/i.test(theme)) return;
    if (typeof getThemeMeta === 'function') {
        if (theme === 'dark') theme = 'fox';
        if (theme === 'light') theme = 'rabbit';
    }

    currentTheme = theme;
    if (customColor) currentCustomColor = customColor;
    localStorage.setItem('natex_theme', theme);
    localStorage.setItem('natex_custom_color', currentCustomColor);

    document.documentElement.setAttribute('data-theme', theme);

    if (theme === 'custom' || customColor) {
        document.documentElement.style.setProperty('--fox-orange', currentCustomColor);
        document.documentElement.style.setProperty('--fox-orange-hover', currentCustomColor + 'cc');
        document.documentElement.style.setProperty('--fox-orange-glow', currentCustomColor + '4d');
    } else {
        document.documentElement.style.removeProperty('--fox-orange');
        document.documentElement.style.removeProperty('--fox-orange-hover');
        document.documentElement.style.removeProperty('--fox-orange-glow');
    }

    document.querySelectorAll('.theme-card-option').forEach(card => {
        card.classList.toggle('active', card.getAttribute('data-theme') === theme);
    });
    document.querySelectorAll('.color-dot').forEach(dot => {
        dot.classList.toggle('active', dot.getAttribute('data-color') === currentCustomColor);
    });

    const customWrapper = document.getElementById('customThemeColorWrapper') || document.getElementById('customAccentContainer');
    if (customWrapper) {
        customWrapper.style.display = (theme === 'custom') ? 'block' : 'none';
    }

    if (typeof updateThemeMascotIcons === 'function') {
        updateThemeMascotIcons(theme);
    }
    if (typeof renderThemeSelectorGrid === 'function') {
        renderThemeSelectorGrid(theme);
    }
    if (typeof updateThemeEffects === 'function') {
        updateThemeEffects(theme, currentCustomColor);
    }
}

const _savedApiKeyFlags = {
    gemini: false,
    openai: false,
    claude: false,
    nvidia: false,
    custom: false
};

function applyMaskedKeyPlaceholder(inputId, flagKey, isSaved, isEn) {
    const el = document.getElementById(inputId);
    if (!el) return;
    if (el.dataset.origPlaceholder === undefined) {
        el.dataset.origPlaceholder = el.placeholder || '';
    }
    _savedApiKeyFlags[flagKey] = Boolean(isSaved);
    el.value = '';
    if (isSaved) {
        el.placeholder = isEn
            ? '•••••••• (saved — leave blank to keep)'
            : '•••••••• (guardada — deja vacío para mantener)';
    } else {
        el.placeholder = el.dataset.origPlaceholder;
    }
}

async function loadConfigFromServer() {
    try {
        const res = await fetch('/api/config');
        if (!res.ok) return;
        const data = await res.json();

        const prov = data.ai_provider || 'gemini';
        const sel = document.getElementById('selectAiProvider');
        if (sel) sel.value = prov;
        if (typeof updateAiProviderPanels === 'function') updateAiProviderPanels(prov);
        if (typeof updateAiBadge === 'function') updateAiBadge(prov);

        const isEn = (data.language || currentLanguage) === 'en';
        applyMaskedKeyPlaceholder('inputApiKey', 'gemini', data.has_gemini_key || Boolean(data.gemini_api_key), isEn);
        applyMaskedKeyPlaceholder('inputApiKeyOpenai', 'openai', data.has_openai_key || Boolean(data.openai_api_key), isEn);
        applyMaskedKeyPlaceholder('inputApiKeyClaude', 'claude', data.has_claude_key || Boolean(data.claude_api_key), isEn);
        applyMaskedKeyPlaceholder('inputApiKeyNvidia', 'nvidia', data.has_nvidia_key || Boolean(data.nvidia_api_key), isEn);
        if (document.getElementById('inputCustomUrl') && data.custom_api_url) {
            document.getElementById('inputCustomUrl').value = data.custom_api_url;
        }
        applyMaskedKeyPlaceholder('inputCustomApiKey', 'custom', data.has_custom_key || Boolean(data.custom_api_key), isEn);
        if (document.getElementById('inputAiModel') && data.ai_model) {
            document.getElementById('inputAiModel').value = data.ai_model;
        }

        if (data.theme && !localStorage.getItem('natex_theme')) {
            applyTheme(data.theme, data.custom_color);
        }
        if (data.language && !localStorage.getItem('natex_language')) {
            applyLanguage(data.language);
        }
        const chkAuto = document.getElementById('chkAutoCheckUpdates');
        if (chkAuto && data.auto_check_updates !== undefined && localStorage.getItem('natex_auto_update') === null) {
            chkAuto.checked = !!data.auto_check_updates;
            localStorage.setItem('natex_auto_update', data.auto_check_updates ? 'true' : 'false');
        }
        if (data.word_wrap !== undefined && localStorage.getItem('natex_word_wrap') === null) {
            if (typeof setWordWrap === 'function') {
                setWordWrap(!!data.word_wrap, true);
            }
        } else if (localStorage.getItem('natex_word_wrap') !== null) {
            if (typeof setWordWrap === 'function') {
                setWordWrap(localStorage.getItem('natex_word_wrap') !== 'false', false);
            }
        }
        if (data.theme_effects !== undefined && localStorage.getItem('natex_theme_effects') === null) {
            localStorage.setItem('natex_theme_effects', data.theme_effects ? 'true' : 'false');
        }
        if (data.theme_effects_frequency !== undefined && localStorage.getItem('natex_theme_effects_freq') === null) {
            localStorage.setItem('natex_theme_effects_freq', String(data.theme_effects_frequency));
        }
        const effectsActive = localStorage.getItem('natex_theme_effects') !== 'false';
        const chkEffects = document.getElementById('chkThemeEffects');
        if (chkEffects) {
            chkEffects.checked = effectsActive;
        }
        if (typeof setThemeEffectsEnabled === 'function') {
            setThemeEffectsEnabled(effectsActive);
        }
        const effectsFreq = parseInt(localStorage.getItem('natex_theme_effects_freq') || String(data.theme_effects_frequency || 100), 10);
        if (typeof setThemeEffectsFrequency === 'function' && !isNaN(effectsFreq)) {
            setThemeEffectsFrequency(effectsFreq);
        }
        if (typeof window.applyServerFeatureConfig === 'function') {
            window.applyServerFeatureConfig(data);
        }
    } catch (e) {
        console.warn("No se pudo cargar la configuración:", e);
    }
}

function initSettings() {
    applyTheme(currentTheme, currentCustomColor);
    applyLanguage(currentLanguage);

    const chkAuto = document.getElementById('chkAutoCheckUpdates');
    const savedAuto = localStorage.getItem('natex_auto_update');
    if (chkAuto && savedAuto !== null) {
        chkAuto.checked = (savedAuto === 'true');
    }

    const chkThemeEffects = document.getElementById('chkThemeEffects');
    if (chkThemeEffects) {
        const effectsActive = localStorage.getItem('natex_theme_effects') !== 'false';
        chkThemeEffects.checked = effectsActive;
        chkThemeEffects.onchange = (e) => {
            const enabled = e.target.checked;
            localStorage.setItem('natex_theme_effects', enabled ? 'true' : 'false');
            if (typeof setThemeEffectsEnabled === 'function') {
                setThemeEffectsEnabled(enabled);
            }
            fetch('/api/config', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({ theme_effects: enabled })
            }).catch(() => {});
        };
    }

    const rangeThemeEffectsFreq = document.getElementById('rangeThemeEffectsFreq');
    if (rangeThemeEffectsFreq) {
        const savedFreq = parseInt(localStorage.getItem('natex_theme_effects_freq') || '100', 10);
        if (!isNaN(savedFreq)) {
            rangeThemeEffectsFreq.value = String(savedFreq);
        }
        rangeThemeEffectsFreq.oninput = (e) => {
            const val = parseInt(e.target.value, 10) || 100;
            if (typeof setThemeEffectsFrequency === 'function') {
                setThemeEffectsFrequency(val);
            }
        };
        rangeThemeEffectsFreq.onchange = (e) => {
            const val = parseInt(e.target.value, 10) || 100;
            fetch('/api/config', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({ theme_effects_frequency: val })
            }).catch(() => {});
        };
    }

    const selAi = document.getElementById('selectAiProvider');
    if (selAi) {
        selAi.onchange = () => {
            if (typeof updateAiProviderPanels === 'function') updateAiProviderPanels(selAi.value);
            if (typeof updateAiBadge === 'function') updateAiBadge(selAi.value);
        };
    }

    loadConfigFromServer();
    fetchAvailableEngines();
}

function setView(view) {
    const dashboard = document.getElementById('homeDashboard');
    const workspace = document.querySelector('.workspace');
    const tabHome = document.getElementById('navTabHome');
    const tabEditor = document.getElementById('navTabEditor');

    if (view === 'home') {
        document.body.classList.add('view-home');
        if (dashboard) {
            dashboard.classList.remove('hidden', 'nx-view-enter');
            void dashboard.offsetWidth;
            dashboard.classList.add('nx-view-enter');
        }
        if (workspace) workspace.classList.remove('nx-view-enter');
        if (workspace) workspace.style.display = 'none';
        if (tabHome) tabHome.classList.add('active');
        if (tabEditor) tabEditor.classList.remove('active');
        if (typeof loadDashboardData === 'function') {
            loadDashboardData();
        }
    } else {
        document.body.classList.remove('view-home');
        if (dashboard) {
            dashboard.classList.add('hidden');
            dashboard.classList.remove('nx-view-enter');
        }
        if (workspace) {
            workspace.classList.remove('nx-view-enter');
            void workspace.offsetWidth;
            workspace.classList.add('nx-view-enter');
        }
        if (workspace) workspace.style.display = 'flex';
        if (tabHome) tabHome.classList.remove('active');
        if (tabEditor) tabEditor.classList.add('active');
    }
}

function updateEngineDependentUI() {
    const isTypst = isTypstProject();
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const engineName = isTypst ? 'Typst' : 'LaTeX';
    const ext = isTypst ? '.typ' : '.tex';

    // Menu Download source file
    const itemDownTex = document.getElementById('menuItemDownloadTex');
    if (itemDownTex) {
        const lbl = itemDownTex.querySelector('span[data-i18n="item_download_tex"]');
        const txt = isEn
            ? `Download ${engineName} Code (${ext})`
            : `Descargar Código ${engineName} (${ext})`;
        if (lbl) lbl.textContent = txt;
    }

    // Editor Nav Tab tooltip
    const navEditor = document.getElementById('navTabEditor');
    if (navEditor) {
        navEditor.title = isEn ? `Go to ${engineName} Editor` : `Ir al Editor ${engineName}`;
    }

    // Sidebar New File tooltip
    const btnNewFile = document.getElementById('btnSidebarNewFile');
    if (btnNewFile) {
        btnNewFile.title = isEn ? `New file (${ext}, .bib)` : `Nuevo archivo (${ext}, .bib)`;
    }

    // Code Editor placeholder
    const editorEl = document.getElementById('codeEditor');
    if (editorEl) {
        editorEl.placeholder = isEn
            ? `Write your ${engineName} code here...`
            : `Escribe tu código ${engineName} aquí...`;
    }

    // Metric Word Count tooltip
    const wordMetric = document.getElementById('metricWordCount');
    if (wordMetric) {
        wordMetric.title = isTypst
            ? (isEn ? 'Text words (excluding Typst markup and comments)' : 'Palabras de texto (excluyendo sintaxis Typst y comentarios)')
            : (isEn ? 'Text words (excluding LaTeX commands and comments)' : 'Palabras de texto (excluyendo comandos LaTeX y comentarios)');
    }

    // Gallery Sidebar Hint & Modal Subtitle
    const galHint = document.getElementById('sidebarGalleryHint');
    if (galHint) {
        galHint.innerHTML = isEn
            ? `${appIcon('bulb', 13, 'nx-icon-accent')} Click ${appIcon('copy', 12)} to copy the figure ${engineName} code`
            : `${appIcon('bulb', 13, 'nx-icon-accent')} Haz clic en ${appIcon('copy', 12)} para copiar el código ${engineName} de la figura`;
    }
    const galSub = document.getElementById('galleryModalSubtitle');
    if (galSub) {
        galSub.textContent = isEn
            ? `Manage figures, copy ${engineName} code for your document, or rename your images.`
            : `Gestiona figuras, copia el código ${engineName} para tu documento o renombra tus imágenes.`;
    }

    // AI Assistant quick-action prompts, welcome copy & placeholder
    const aiPillTable = document.getElementById('aiPillTable');
    if (aiPillTable) {
        aiPillTable.setAttribute('data-prompt', isEn
            ? `How do I create a clean 3-column table in ${engineName}? Give me ready-to-paste code.`
            : `¿Cómo hago una tabla de 3 columnas bien formateada en ${engineName}? Dame el código listo.`);
    }
    const aiPillFormulas = document.getElementById('aiPillFormulas');
    if (aiPillFormulas) {
        aiPillFormulas.setAttribute('data-prompt', isEn
            ? `Give me the math formula for a normal distribution and a 3x3 matrix in ${engineName}.`
            : `Dame la fórmula matemática para una distribución normal y una matriz 3x3 en ${engineName}.`);
    }
    const aiWelcome = document.getElementById('aiWelcomeBubble');
    if (aiWelcome) {
        aiWelcome.textContent = isEn
            ? `Hello! I'm your NaTex assistant. Ask me about formulas, writing, or ${engineName} compilation errors.`
            : `¡Hola! Soy tu asistente en NaTex. Pregúntame sobre fórmulas, redacción o errores de compilación de ${engineName}.`;
    }
    const aiInput = document.getElementById('aiInput');
    if (aiInput) {
        aiInput.placeholder = isEn
            ? `Ask a question or request ${engineName} code...`
            : `Pregunta algo o pide código ${engineName}...`;
    }

    // Re-sync outline empty hint if empty
    const outlineEmpty = document.querySelector('#outlineTreeList .outline-empty');
    if (outlineEmpty) {
        outlineEmpty.textContent = isTypst
            ? (isEn ? 'No headings found yet (= Heading)' : 'No hay secciones aún (= Título)')
            : (isEn ? 'No sections found yet (\\section{...})' : 'No hay secciones aún (\\section{...})');
    }
}

function updateEnginePillUI() {
    const pill = document.getElementById('engineStatusPill');
    const badge = document.getElementById('enginePillBadge');
    const compilerSel = document.getElementById('latexCompilerSelect');
    const isTypst = isTypstProject();

    if (pill) {
        const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
        pill.setAttribute('data-engine', isTypst ? 'typst' : 'latex');
        pill.title = isTypst
            ? (isEn ? 'Engine: Typst (Instant compile)' : 'Motor: Typst (Compilación instantánea)')
            : (isEn ? `Engine: LaTeX (${currentLatexCompiler || 'auto'})` : `Motor: LaTeX (${currentLatexCompiler || 'auto'})`);
    }
    if (badge) {
        badge.innerHTML = isTypst ? `${appIcon('typst', 12)} Typst` : `${appIcon('latex', 12)} LaTeX`;
    }
    if (compilerSel) {
        if (window.availableLatexEngines) {
            Array.from(compilerSel.options).forEach(opt => {
                if (opt.value === 'auto') {
                    opt.hidden = false;
                    opt.disabled = false;
                } else {
                    const avail = !!window.availableLatexEngines[opt.value];
                    opt.hidden = !avail;
                    opt.disabled = !avail;
                }
            });
            const selOpt = Array.from(compilerSel.options).find(o => o.value === currentLatexCompiler);
            if (!selOpt || selOpt.disabled) {
                currentLatexCompiler = 'auto';
            }
        }
        compilerSel.value = currentLatexCompiler || 'auto';
        compilerSel.style.display = isTypst ? 'none' : '';
    }
    if (typeof btnSyncToPdf !== 'undefined' && btnSyncToPdf) {
        btnSyncToPdf.style.display = isTypst ? 'none' : '';
    }
    updateLivePreviewUI();
    updateEngineDependentUI();
}

async function fetchAvailableEngines() {
    try {
        const res = await fetch('/api/engines');
        const data = await res.json();
        if (data && data.latex) {
            window.availableLatexEngines = data.latex;
            updateEnginePillUI();
        }
    } catch (e) {
        console.warn('Could not fetch /api/engines:', e);
    }
}
window.fetchAvailableEngines = fetchAvailableEngines;

function updateLivePreviewUI() {
    const btn = document.getElementById('btnLivePreviewToggle');
    const lbl = document.getElementById('livePreviewLabel');
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const isTypst = typeof isTypstProject === 'function' && isTypstProject();
    if (!isTypst) {
        livePreviewEnabled = false;
    }
    if (btn) {
        btn.classList.toggle('hidden', !isTypst);
        btn.classList.toggle('active', isTypst && !!livePreviewEnabled);
        btn.setAttribute('aria-pressed', (isTypst && !!livePreviewEnabled) ? 'true' : 'false');
        btn.title = isEn ? 'Live preview as you type (Typst only)' : 'Vista previa en vivo al escribir (solo Typst)';
    }
    if (lbl) {
        lbl.innerHTML = `${appIcon('bolt', 12)} ${isEn ? 'Live' : 'Vivo'}`;
    }
}

async function loadProject(projName, initialFile = null) {
    if (!projName) return;
    currentProject = projName;
    openFileTabs = [];
    const projectSelect = document.getElementById('projectSelect');
    if (projectSelect) {
        let found = false;
        for (let i = 0; i < projectSelect.options.length; i++) {
            if (projectSelect.options[i].value === projName) {
                projectSelect.selectedIndex = i;
                found = true;
                break;
            }
        }
        if (!found) {
            const opt = document.createElement('option');
            opt.value = projName;
            opt.textContent = projName.replace(/_/g, ' ');
            opt.selected = true;
            projectSelect.appendChild(opt);
        }
    }
    await loadProjectCode(projName, initialFile);
}

async function loadProjectCode(projName, targetFile = null) {
    if (typeof editorStatus !== 'undefined' && editorStatus) {
        const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
        editorStatus.innerText = isEn ? 'Loading...' : 'Cargando...';
    }

    if (!targetFile) {
        const lastSavedFile = localStorage.getItem(`natex_last_file_${projName}`);
        if (lastSavedFile) {
            targetFile = lastSavedFile;
        } else {
            const cached = (typeof dashboardCachedProjects !== 'undefined' && Array.isArray(dashboardCachedProjects))
                ? dashboardCachedProjects.find(p => p.name === projName)
                : null;
            if (cached && (cached.engine === 'typst' || (cached.main_file && cached.main_file.endsWith('.typ')))) {
                targetFile = cached.main_file || 'main.typ';
            } else {
                targetFile = 'main.tex';
            }
        }
    }

    currentOpenFile = targetFile;
    if (projName && targetFile) {
        try { localStorage.setItem(`natex_last_file_${projName}`, targetFile); } catch (e) {}
    }
    if (typeof updateEditorFileTitle === 'function') updateEditorFileTitle();
    if (typeof renderOpenFileTabs === 'function') renderOpenFileTabs();

    try {
        const res = await fetch(`/api/project/load?name=${encodeURIComponent(projName)}&file=${encodeURIComponent(targetFile)}`);
        const data = await res.json();

        if (data.file) {
            currentOpenFile = data.file;
            try { localStorage.setItem(`natex_last_file_${projName}`, data.file); } catch (e) {}
            if (typeof updateEditorFileTitle === 'function') updateEditorFileTitle();
        }
        if (currentOpenFile.toLowerCase().endsWith('.typ')) {
            currentProjectEngine = 'typst';
        } else if (currentOpenFile.toLowerCase().endsWith('.tex')) {
            currentProjectEngine = 'latex';
        } else if (data.engine) {
            currentProjectEngine = data.engine.toLowerCase();
        } else {
            currentProjectEngine = 'latex';
        }

        currentLatexCompiler = data.compiler || localStorage.getItem(`natex_compiler_${projName}`) || 'auto';
        if (currentProjectEngine === 'typst') {
            const savedLivePref = localStorage.getItem(`natex_live_${projName}`);
            livePreviewEnabled = savedLivePref !== null ? (savedLivePref === 'true') : true;
        } else {
            livePreviewEnabled = false;
        }
        updateEnginePillUI();

        if (typeof codeEditor !== 'undefined' && codeEditor) {
            codeEditor.value = data.code || '';
            codeEditor.focus();
        }
        lastMtime = data.mtime || 0;
        if (typeof updateLineNumbers === 'function') updateLineNumbers();
        if (typeof editorStatus !== 'undefined' && editorStatus) {
            const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
            editorStatus.innerHTML = `<span data-i18n="status_auto_saved">${isEn ? 'Auto-saved' : 'Guardado automático'}</span> ${appIcon('check', 12, 'nx-icon-ok')}`;
            editorStatus.style.color = '#10B981';
        }

        projectFilesList = data.files || [];
        window.projectBibEntries = data.bib_entries || [];
        if (typeof renderOpenFileTabs === 'function') renderOpenFileTabs();
        if (typeof renderFileTree === 'function') renderFileTree(projectFilesList);
        if (typeof parseDocumentOutline === 'function') parseDocumentOutline(data.code || '');

        try {
            if (typeof updateFilesList === 'function') updateFilesList(data.files || []);
            if (typeof updateGallerySidebar === 'function') updateGallerySidebar(data.files || []);
        } catch (e) {
            console.warn('Gallery update warning:', e);
        }

        if (data.has_pdf && data.pdf_file) {
            if (isTypstProject() && livePreviewEnabled && typeof renderTypstLivePreview === 'function') {
                renderTypstLivePreview({ preserveScroll: false, silent: true });
            } else {
                showPdf(`/api/pdf?name=${encodeURIComponent(projName)}&file=${encodeURIComponent(data.pdf_file)}&t=${Date.now()}`);
            }
        } else if (data.has_pdf) {
            showPdf(`/api/pdf?name=${encodeURIComponent(projName)}&t=${Date.now()}`);
        } else {
            const emptyState = document.getElementById('emptyState');
            const pdfViewer = document.getElementById('pdfViewer');
            const customViewer = document.getElementById('pdfCustomViewer');
            const typstViewer = document.getElementById('typstLiveViewer');
            if (emptyState) emptyState.classList.remove('hidden');
            if (customViewer) customViewer.classList.add('hidden');
            if (typstViewer) typstViewer.classList.add('hidden');
            if (pdfViewer) {
                pdfViewer.classList.add('hidden');
                pdfViewer.src = 'about:blank';
            }
        }
    } catch (err) {
        console.error('Error loading project code:', err);
    }
}

// Compilación (soporta modo silencioso live: true para Typst / Vista en Vivo)
async function compileDocument(opts = {}) {
    const isLive = !!(opts && opts.live);
    if (isLive && isTypstProject()) {
        await renderTypstLivePreview({ preserveScroll: true });
        return;
    }
    if (isCompiling) {
        if (isLive) {
            window._pendingLiveCompile = true;
        }
        return;
    }
    isCompiling = true;
    const btnCompile = document.getElementById('btnCompile');
    const btnPdfRecompile = document.getElementById('btnPdfRecompile');
    const editorStatus = document.getElementById('editorStatus');
    const errorBox = document.getElementById('errorBox');
    const errorLog = document.getElementById('errorLog');

    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    if (!isLive) {
        if (btnCompile) {
            btnCompile.innerHTML = `<span class="icon">${appIcon('loader', 14, 'nx-spin')}</span> ${isEn ? 'Compiling...' : 'Compilando...'}`;
            btnCompile.style.opacity = '0.7';
        }
        if (btnPdfRecompile) {
            btnPdfRecompile.innerHTML = `<span class="pdf-recompile-icon">${appIcon('loader', 13, 'nx-spin')}</span> <span>${isEn ? 'Compiling...' : 'Compilando...'}</span>`;
            btnPdfRecompile.style.opacity = '0.75';
        }
    }
    if (editorStatus) {
        const isTypst = isTypstProject();
        const compLabel = isTypst ? 'Typst' : (currentLatexCompiler && currentLatexCompiler !== 'auto' ? currentLatexCompiler : 'LaTeX');
        editorStatus.innerHTML = isLive
            ? `${appIcon('bolt', 12)} ${isEn ? `Live (${compLabel})...` : `En vivo (${compLabel})...`}`
            : `${appIcon('loader', 12, 'nx-spin')} ${isEn ? `Compiling with ${compLabel}...` : `Compilando con ${compLabel}...`}`;
        editorStatus.style.color = isLive ? '#10B981' : '#FF6B35';
    }

    try {
        const res = await fetch('/api/project/compile', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
                name: currentProject,
                file: currentOpenFile,
                engine: currentProjectEngine,
                compiler: currentLatexCompiler,
                live: isLive,
                code: typeof codeEditor !== 'undefined' ? codeEditor.value : ''
            })
        });
        const data = await res.json();

        const btnJumpError = document.getElementById('btnJumpErrorLine');
        if (data.success) {
            if (errorBox) errorBox.classList.add('hidden');
            if (btnJumpError) btnJumpError.classList.add('hidden');
            const okDiagnostics = Array.isArray(data.diagnostics) ? data.diagnostics : [];
            if (typeof window.setEditorErrorDiagnostics === 'function') {
                window.setEditorErrorDiagnostics(data.compiled_file || currentOpenFile, okDiagnostics);
            }
            if (isTypstProject() && livePreviewEnabled && typeof renderTypstLivePreview === 'function') {
                await renderTypstLivePreview({ preserveScroll: isLive, silent: true });
            } else {
                const resolvedPdfFile = data.pdf_file || getCompiledPdfFilename(currentOpenFile);
                const resolvedPdfUrl = data.pdf_url || `/api/pdf?name=${encodeURIComponent(currentProject)}&file=${encodeURIComponent(resolvedPdfFile)}`;
                await showPdf(`${resolvedPdfUrl}&t=${Date.now()}`, { preserveScroll: isLive });
            }
            if (typeof parseDocumentOutline === 'function' && typeof codeEditor !== 'undefined') {
                parseDocumentOutline(codeEditor.value);
            }
            if (editorStatus) {
                if (data.has_warnings) {
                    editorStatus.innerHTML = `${isEn ? 'Compiled (with warnings)' : 'Compilado (con advertencias)'} ${appIcon('warning', 12, 'nx-icon-warn')}`;
                    editorStatus.style.color = '#F59E0B';
                } else {
                    editorStatus.innerHTML = isLive
                        ? `${appIcon('bolt', 12)} ${isEn ? 'Updated' : 'Actualizado'} ${appIcon('check', 12, 'nx-icon-ok')}`
                        : `${isEn ? 'Compiled successfully' : 'Compilado con éxito'} ${appIcon('check', 12, 'nx-icon-ok')}`;
                    editorStatus.style.color = '#10B981';
                }
                setTimeout(() => {
                    const enNow = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
                    editorStatus.innerHTML = `<span data-i18n="status_auto_saved">${enNow ? 'Auto-saved' : 'Guardado automático'}</span> ${appIcon('check', 12, 'nx-icon-ok')}`;
                    editorStatus.style.color = '';
                }, isLive ? 1800 : 3500);
            }
        } else {
            if (errorLog) errorLog.innerText = data.log || (isEn ? 'Unknown error' : 'Error desconocido');
            if (errorBox) errorBox.classList.remove('hidden');
            const errDiagnostics = (Array.isArray(data.diagnostics) && data.diagnostics.length > 0)
                ? data.diagnostics
                : (data.error_line && Number.isInteger(data.error_line) && data.error_line > 0
                    ? [{
                        line: data.error_line,
                        message: String(data.log || (isEn ? 'Compilation error' : 'Error de compilación')).split('\n').slice(0, 3).join(' ').trim(),
                        severity: 'error'
                    }]
                    : []);
            if (typeof window.setEditorErrorDiagnostics === 'function') {
                window.setEditorErrorDiagnostics(data.compiled_file || currentOpenFile, errDiagnostics);
            }
            if (btnJumpError) {
                if (data.error_line && Number.isInteger(data.error_line) && data.error_line > 0) {
                    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
                    btnJumpError.innerHTML = isEn ? `${appIcon('target', 13)} Go to Line ${data.error_line}` : `${appIcon('target', 13)} Ir a Línea ${data.error_line}`;
                    btnJumpError.classList.remove('hidden');
                    btnJumpError.onclick = () => {
                        if (typeof jumpToLine === 'function') {
                            jumpToLine(data.error_line);
                        }
                    };
                } else {
                    btnJumpError.classList.add('hidden');
                }
            }
            if (editorStatus) {
                editorStatus.innerText = isTypstProject()
                    ? (isEn ? 'Typst code error' : 'Error en código Typst')
                    : (isEn ? 'LaTeX code error' : 'Error en código LaTeX');
                editorStatus.style.color = '#EF4444';
            }
        }
    } catch (err) {
        if (errorLog) errorLog.innerText = String(err);
        if (errorBox) errorBox.classList.remove('hidden');
    } finally {
        isCompiling = false;
        if (!isLive) {
            const dict = (typeof i18n !== 'undefined' && i18n[currentLanguage]) ? i18n[currentLanguage] : (typeof i18n !== 'undefined' ? i18n.es : {});
            if (btnCompile) {
                btnCompile.innerHTML = `<span class="icon">${appIcon('bolt', 14)}</span> <span class="btn-text" data-i18n="btn_compile">${dict?.btn_compile || (isEn ? 'Compile' : 'Compilar')}</span>`;
                btnCompile.style.opacity = '1';
            }
            if (btnPdfRecompile) {
                btnPdfRecompile.innerHTML = `<span class="pdf-recompile-icon">${appIcon('refresh', 13)}</span> <span data-i18n="btn_recompile">${dict?.btn_recompile || 'Recompilar'}</span>`;
                btnPdfRecompile.style.opacity = '1';
            }
        }
        if (window._pendingLiveCompile) {
            window._pendingLiveCompile = false;
            setTimeout(() => {
                if (livePreviewEnabled) compileDocument({ live: true });
            }, 60);
        }
    }
}

// Visor Vectorial SVG en Vivo para Typst (estilo typst.app, doble buffer sin parpadeo)
let isTypstLiveRendering = false;
let pendingTypstLive = false;
let activeTypstBlobUrls = [];

function revokeTypstBlobUrls(urls) {
    if (!Array.isArray(urls)) return;
    urls.forEach(u => {
        if (u) {
            try { URL.revokeObjectURL(u); } catch (_) {}
        }
    });
}
window.addEventListener('beforeunload', () => revokeTypstBlobUrls(activeTypstBlobUrls));
async function renderTypstLivePreview(opts = {}) {
    if (isTypstLiveRendering) {
        pendingTypstLive = true;
        return;
    }
    isTypstLiveRendering = true;

    const editorStatus = document.getElementById('editorStatus');
    const errorBox = document.getElementById('errorBox');
    const errorLog = document.getElementById('errorLog');
    const btnJumpError = document.getElementById('btnJumpErrorLine');

    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    if (editorStatus && !opts.silent) {
        editorStatus.innerHTML = `${appIcon('bolt', 12)} ${isEn ? 'Live (Typst)...' : 'En vivo (Typst)...'}`;
        editorStatus.style.color = '#10B981';
    }

    try {
        const res = await fetch('/api/typst/live_preview', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: currentProject,
                file: currentOpenFile || 'main.typ',
                code: typeof codeEditor !== 'undefined' && codeEditor ? codeEditor.value : ''
            })
        });
        const data = await res.json();

        if (data.success && Array.isArray(data.pages) && data.pages.length > 0) {
            if (errorBox) errorBox.classList.add('hidden');
            if (btnJumpError) btnJumpError.classList.add('hidden');
            if (typeof window.setEditorErrorDiagnostics === 'function') {
                window.setEditorErrorDiagnostics(data.compiled_file || currentOpenFile, Array.isArray(data.diagnostics) ? data.diagnostics : []);
            }

            const emptyState = document.getElementById('emptyState');
            const pdfViewer = document.getElementById('pdfViewer');
            const customViewer = document.getElementById('pdfCustomViewer');
            const typstViewer = document.getElementById('typstLiveViewer');
            const typstPages = document.getElementById('typstLivePages');

            if (emptyState) emptyState.classList.add('hidden');
            if (pdfViewer) pdfViewer.classList.add('hidden');
            if (customViewer) customViewer.classList.add('hidden');

            if (typstViewer && typstPages) {
                const prevScrollTop = opts.preserveScroll ? typstViewer.scrollTop : 0;
                typstViewer.classList.remove('hidden');
                typstViewer.setAttribute('data-paper-mode', window.pdfViewerState.paperMode || 'classic');

                // Render each Typst SVG page via sandboxed <img> + Blob URL to prevent SVG script execution
                const existing = typstPages.children;
                const nextBlobUrls = [];
                for (let i = 0; i < data.pages.length; i++) {
                    let card = existing[i];
                    if (!card) {
                        card = document.createElement('div');
                        card.className = 'typst-live-page';
                        typstPages.appendChild(card);
                    }
                    const pageNum = i + 1;
                    const svgBlob = new Blob([String(data.pages[i] || '')], { type: 'image/svg+xml' });
                    const blobUrl = URL.createObjectURL(svgBlob);
                    nextBlobUrls.push(blobUrl);

                    const img = document.createElement('img');
                    img.src = blobUrl;
                    img.alt = isEn ? `Page ${pageNum}` : `Página ${pageNum}`;
                    img.draggable = false;
                    img.style.display = 'block';
                    img.style.width = '100%';
                    img.style.height = 'auto';
                    img.style.maxWidth = 'none';

                    card.setAttribute('data-page', String(pageNum));
                    card.replaceChildren(img);
                    card.title = isEn ? 'Double-click to jump to source code' : 'Doble clic para saltar al código fuente';
                    card.style.cursor = 'text';
                    card.ondblclick = (ev) => {
                        const rect = card.getBoundingClientRect();
                        if (!rect.width || !rect.height) return;
                        const xRatio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
                        const yRatio = Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height));
                        jumpTypstPreviewToCode(currentProject, pageNum, xRatio, yRatio, data.pages.length);
                    };
                }
                while (typstPages.children.length > data.pages.length) {
                    typstPages.removeChild(typstPages.lastElementChild);
                }
                const prevBlobUrls = activeTypstBlobUrls;
                activeTypstBlobUrls = nextBlobUrls;
                setTimeout(() => revokeTypstBlobUrls(prevBlobUrls), 250);

                const total = data.pages.length;
                window.pdfViewerState.totalPages = total;
                window.pdfViewerState.currentPage = Math.min(window.pdfViewerState.currentPage || 1, total);
                const countSpan = document.getElementById('pdfPageCount');
                const pageInput = document.getElementById('pdfPageInput');
                if (countSpan) countSpan.textContent = String(total);
                if (pageInput) pageInput.value = String(window.pdfViewerState.currentPage);

                applyPdfZoom(window.pdfViewerState.zoom);
                if (opts.preserveScroll) {
                    typstViewer.scrollTop = prevScrollTop;
                }
            }

            if (typeof parseDocumentOutline === 'function' && typeof codeEditor !== 'undefined' && codeEditor) {
                parseDocumentOutline(codeEditor.value);
            }
            if (previewSyncChannel && isPreviewDetached) {
                previewSyncChannel.postMessage({
                    type: 'svg',
                    pages: data.pages,
                    project: currentProject,
                    file: currentOpenFile || 'main.typ',
                    theme: currentTheme || 'fox'
                });
            }
            lastTypstSvgPages = data.pages;
            if (editorStatus && !opts.silent) {
                editorStatus.innerHTML = data.has_warnings
                    ? `${appIcon('bolt', 12)} ${isEn ? 'Updated (warnings)' : 'Actualizado (avisos)'} ${appIcon('warning', 12, 'nx-icon-warn')}`
                    : `${appIcon('bolt', 12)} ${isEn ? 'Live' : 'En vivo'} ${appIcon('check', 12, 'nx-icon-ok')}`;
                editorStatus.style.color = data.has_warnings ? '#F59E0B' : '#10B981';
            }
        } else {
            // Keep last valid Typst SVG pages visible while showing diagnostic banner
            if (errorLog) errorLog.innerText = data.log || (isEn ? 'Typst syntax error' : 'Error de sintaxis Typst');
            if (errorBox) errorBox.classList.remove('hidden');
            const hasValidErrLine = Number.isInteger(data.error_line) && data.error_line > 0;
            const liveDiagnostics = (Array.isArray(data.diagnostics) && data.diagnostics.length > 0)
                ? data.diagnostics
                : (hasValidErrLine
                    ? [{
                        line: data.error_line,
                        message: String(data.log || (isEn ? 'Typst syntax error' : 'Error de sintaxis Typst')).split('\n').slice(0, 3).join(' ').trim(),
                        severity: 'error'
                    }]
                    : []);
            if (typeof window.setEditorErrorDiagnostics === 'function') {
                window.setEditorErrorDiagnostics(data.compiled_file || currentOpenFile, liveDiagnostics);
            }
            if (btnJumpError && hasValidErrLine) {
                btnJumpError.innerHTML = isEn ? `${appIcon('target', 13)} Go to Line ${data.error_line}` : `${appIcon('target', 13)} Ir a Línea ${data.error_line}`;
                btnJumpError.classList.remove('hidden');
                btnJumpError.onclick = () => {
                    if (typeof jumpToLine === 'function') jumpToLine(data.error_line);
                };
            }
            if (editorStatus) {
                editorStatus.innerText = isEn ? 'Typst code error' : 'Error en código Typst';
                editorStatus.style.color = '#EF4444';
            }
        }
    } catch (err) {
        console.warn('Typst live preview error:', err);
    } finally {
        isTypstLiveRendering = false;
        if (pendingTypstLive) {
            pendingTypstLive = false;
            setTimeout(() => {
                if (livePreviewEnabled && isTypstProject()) {
                    renderTypstLivePreview({ preserveScroll: true });
                }
            }, 40);
        }
    }
}
window.renderTypstLivePreview = renderTypstLivePreview;

// Salto inverso inteligente para Typst (doble clic en SVG o PDF -> línea exacta del código)
async function jumpTypstPreviewToCode(proj, pageNum, xRatio, yRatio, totalPages) {
    if (typeof codeEditor === 'undefined' || !codeEditor || typeof jumpToLine !== 'function') return;
    const sourceLines = codeEditor.value.split('\n');
    if (!sourceLines.length) return;

    let bestLine = null;

    // 1. Intentar extraer el texto exacto bajo el cursor usando PDF.js sobre el PDF compilado
    if (window.pdfjsLib && proj) {
        try {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = '/static/vendor/pdfjs/pdf.worker.min.js';
            const pdfFile = getCompiledPdfFilename(currentOpenFile);
            const pdfUrl = `/api/pdf?name=${encodeURIComponent(proj)}&file=${encodeURIComponent(pdfFile)}&t=${Date.now()}`;
            const pdfDoc = await window.pdfjsLib.getDocument(pdfUrl).promise;
            const safePage = Math.max(1, Math.min(pdfDoc.numPages || 1, pageNum));
            const page = await pdfDoc.getPage(safePage);
            const vp = page.getViewport({ scale: 1.0 });
            const targetX = xRatio * vp.width;
            const targetY = (1 - yRatio) * vp.height; // PDF Y crece hacia arriba

            const textContent = await page.getTextContent();
            const items = (textContent.items || []).filter(it => it && it.str && it.str.trim());

            // Agrupar palabras de la misma banda horizontal (línea visual)
            let closestY = null;
            let minDistY = Infinity;
            for (const it of items) {
                const iy = it.transform ? it.transform[5] : 0;
                const dy = Math.abs(iy - targetY);
                if (dy < minDistY) {
                    minDistY = dy;
                    closestY = iy;
                }
            }

            if (closestY !== null && minDistY < 28) {
                const lineItems = items
                    .filter(it => Math.abs((it.transform ? it.transform[5] : 0) - closestY) < 6)
                    .sort((a, b) => (a.transform ? a.transform[4] : 0) - (b.transform ? b.transform[4] : 0));
                const fullText = lineItems.map(it => it.str).join(' ').replace(/\s+/g, ' ').trim();

                // También priorizar palabras cercanas horizontalmente al clic
                const nearWords = lineItems
                    .filter(it => {
                        const ix = it.transform ? it.transform[4] : 0;
                        const iw = it.width || 20;
                        return targetX >= ix - 40 && targetX <= ix + iw + 40;
                    })
                    .map(it => it.str.trim().toLowerCase())
                    .filter(w => w.length >= 2);

                const allWords = fullText.toLowerCase().split(/[\s.,;:()[\]{}"'«»]+/).filter(w => w.length >= 3);
                const queryPhrase = fullText.toLowerCase();

                let bestScore = 0;
                let bestIdx = -1;
                for (let i = 0; i < sourceLines.length; i++) {
                    const ln = sourceLines[i].toLowerCase();
                    if (!ln.trim()) continue;
                    let score = 0;
                    if (queryPhrase.length >= 6 && ln.includes(queryPhrase.slice(0, Math.min(24, queryPhrase.length)))) {
                        score += 12;
                    }
                    for (const w of allWords) {
                        if (ln.includes(w)) score += 2;
                    }
                    for (const nw of nearWords) {
                        if (ln.includes(nw)) score += 3;
                    }
                    if (score > bestScore) {
                        bestScore = score;
                        bestIdx = i;
                    }
                }
                if (bestIdx >= 0 && bestScore >= 2) {
                    bestLine = bestIdx + 1;
                }
            }
        } catch (err) {
            // Silencioso: usar respaldo proporcional si aún no hay PDF compilado
        }
    }

    // 2. Respaldo proporcional por página y posición vertical
    if (!bestLine) {
        const tp = Math.max(1, totalPages || 1);
        const frac = Math.max(0, Math.min(1, ((pageNum - 1) + yRatio) / tp));
        bestLine = Math.max(1, Math.min(sourceLines.length, Math.round(frac * sourceLines.length) + 1));
    }

    jumpToLine(bestLine);
}
window.jumpTypstPreviewToCode = jumpTypstPreviewToCode;

// Estado y Controlador del Visor PDF Personalizado Estilo Overleaf
window.pdfViewerState = {
    totalPages: 1,
    currentPage: 1,
    zoom: localStorage.getItem('natex_pdf_zoom') || '100',
    paperMode: localStorage.getItem('natex_pdf_paper_mode') || 'classic',
    lastUrl: '',
    projName: '',
    pdfFile: 'main.pdf'
};

function applyPdfPaperMode(mode, notify = false) {
    const validModes = ['classic', 'tinted', 'night'];
    const nextMode = validModes.includes(mode) ? mode : 'classic';
    window.pdfViewerState.paperMode = nextMode;
    localStorage.setItem('natex_pdf_paper_mode', nextMode);

    const customViewer = document.getElementById('pdfCustomViewer');
    if (customViewer) {
        customViewer.setAttribute('data-paper-mode', nextMode);
    }
    const typstViewer = document.getElementById('typstLiveViewer');
    if (typstViewer) {
        typstViewer.setAttribute('data-paper-mode', nextMode);
    }
    const btnInvert = document.getElementById('btnPdfInvertMode');
    if (btnInvert) {
        btnInvert.classList.toggle('active', nextMode !== 'classic');
    }

    if (notify && typeof showToast === 'function') {
        const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
        const labelsEs = {
            classic: 'Hoja PDF: Blanco Clásico (Fondo del Tema)',
            tinted: 'Hoja PDF: Papel Tintado con el Tema',
            night: 'Hoja PDF: Modo Noche (Invertido Overleaf)'
        };
        const labelsEn = {
            classic: 'PDF Sheet: Classic White (Theme Backdrop)',
            tinted: 'PDF Sheet: Theme-Tinted Paper',
            night: 'PDF Sheet: Night Mode (Overleaf Inverted)'
        };
        showToast(isEn ? labelsEn[nextMode] : labelsEs[nextMode], 'info');
    }
}

function cyclePdfPaperMode() {
    const order = ['classic', 'tinted', 'night'];
    const idx = order.indexOf(window.pdfViewerState.paperMode);
    const next = order[(idx + 1) % order.length];
    applyPdfPaperMode(next, true);
}

function applyPdfZoom(zoomVal) {
    const valStr = String(zoomVal || '100');
    window.pdfViewerState.zoom = valStr;
    localStorage.setItem('natex_pdf_zoom', valStr);

    const sel = document.getElementById('pdfZoomSelect');
    if (sel) {
        const hasOpt = Array.from(sel.options).some(o => o.value === valStr);
        if (!hasOpt && valStr !== 'fit') {
            let customOpt = sel.querySelector('option[data-custom-zoom="1"]');
            if (!customOpt) {
                customOpt = document.createElement('option');
                customOpt.setAttribute('data-custom-zoom', '1');
                sel.appendChild(customOpt);
            }
            customOpt.value = valStr;
            customOpt.textContent = `${valStr}%`;
        }
        if (sel.value !== valStr) sel.value = valStr;
    }

    const customViewer = document.getElementById('pdfCustomViewer');
    const typstViewer = document.getElementById('typstLiveViewer');
    const cards = document.querySelectorAll('#pdfPagesContainer .pdf-page-card, #typstLivePages .typst-live-page');
    const activeContainer = (typstViewer && !typstViewer.classList.contains('hidden')) ? typstViewer : customViewer;
    if (!activeContainer || cards.length === 0) return;

    const availWidth = Math.max(260, (activeContainer.clientWidth || 640) - 44);
    const baseFitWidth = Math.min(760, availWidth);

    let targetPx = baseFitWidth;
    if (valStr !== 'fit') {
        const pct = parseFloat(valStr) || 100;
        targetPx = Math.round(baseFitWidth * (pct / 100));
    }

    const allowOverflow = valStr !== 'fit' && parseFloat(valStr) > 100;
    cards.forEach(card => {
        card.style.width = `${targetPx}px`;
        card.style.maxWidth = allowOverflow ? 'none' : '100%';
        card.style.minWidth = allowOverflow ? `${targetPx}px` : '';
        const media = card.querySelector('svg, img');
        if (media) {
            media.style.width = '100%';
            media.style.height = 'auto';
            media.style.maxWidth = 'none';
        }
    });
}

function stepPdfZoom(direction) {
    const levels = ['75', '90', '100', '125', '150', '200'];
    let cur = window.pdfViewerState.zoom === 'fit' ? '100' : String(window.pdfViewerState.zoom);
    let idx = levels.indexOf(cur);
    if (idx === -1) idx = 2;
    const nextIdx = Math.max(0, Math.min(levels.length - 1, idx + direction));
    applyPdfZoom(levels[nextIdx]);
}

function scrollToPdfPage(pageNum, flash = false) {
    const total = window.pdfViewerState.totalPages || 1;
    const target = Math.max(1, Math.min(total, parseInt(pageNum, 10) || 1));
    window.pdfViewerState.currentPage = target;

    const pageInput = document.getElementById('pdfPageInput');
    if (pageInput) pageInput.value = String(target);

    const card = document.querySelector(`#pdfPagesContainer .pdf-page-card[data-page="${target}"], #typstLivePages .typst-live-page[data-page="${target}"]`);
    if (card) {
        card.scrollIntoView({ behavior: 'smooth', block: 'start' });
        if (flash) {
            card.classList.remove('pdf-synctex-flash');
            void card.offsetWidth;
            card.classList.add('pdf-synctex-flash');
        }
    }
}

function downloadCompiledPdf() {
    const pdfFile = getCompiledPdfFilename(currentOpenFile);
    window.open(`/api/pdf?name=${encodeURIComponent(currentProject)}&file=${encodeURIComponent(pdfFile)}&download=1&t=${Date.now()}`, '_blank');
}

async function showPdf(url, opts = {}) {
    const preserveScroll = !!(opts && opts.preserveScroll);
    const emptyState = document.getElementById('emptyState');
    const pdfViewer = document.getElementById('pdfViewer');
    const customViewer = document.getElementById('pdfCustomViewer');
    const typstViewer = document.getElementById('typstLiveViewer');
    const pagesContainer = document.getElementById('pdfPagesContainer');
    if (emptyState) emptyState.classList.add('hidden');
    if (typstViewer) typstViewer.classList.add('hidden');

    const prevScrollTop = (preserveScroll && customViewer) ? customViewer.scrollTop : 0;
    const prevPage = (preserveScroll && window.pdfViewerState.currentPage) ? window.pdfViewerState.currentPage : 1;

    window.pdfViewerState.lastUrl = url;
    let proj = currentProject || 'Mi_Primer_Documento';
    let file = getCompiledPdfFilename(currentOpenFile);

    try {
        const parsed = new URL(url, window.location.origin);
        if (parsed.searchParams.get('name')) proj = parsed.searchParams.get('name');
        if (parsed.searchParams.get('file')) file = parsed.searchParams.get('file');
    } catch (e) {}

    window.pdfViewerState.projName = proj;
    window.pdfViewerState.pdfFile = file;

    // Renderizado nativo con PDF.js local (/static/vendor/pdfjs/pdf.min.js)
    if (window.pdfjsLib && customViewer && pagesContainer) {
        try {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = '/static/vendor/pdfjs/pdf.worker.min.js';
            const pdfDoc = await window.pdfjsLib.getDocument(url).promise;
            const total = pdfDoc.numPages || 1;

            if (pdfViewer) {
                pdfViewer.classList.add('hidden');
                pdfViewer.src = 'about:blank';
            }
            customViewer.classList.remove('hidden');
            applyPdfPaperMode(window.pdfViewerState.paperMode, false);

            window.pdfViewerState.totalPages = total;
            window.pdfViewerState.currentPage = preserveScroll ? Math.min(prevPage, total) : (window.pdfViewerState.currentPage > total ? 1 : window.pdfViewerState.currentPage);

            const countSpan = document.getElementById('pdfPageCount');
            const pageInput = document.getElementById('pdfPageInput');
            if (countSpan) countSpan.textContent = String(total);
            if (pageInput) pageInput.value = String(window.pdfViewerState.currentPage || 1);

            const fragment = document.createDocumentFragment();
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            const renderScale = 1.65 * dpr;

            for (let pageNum = 1; pageNum <= total; pageNum++) {
                const page = await pdfDoc.getPage(pageNum);
                const viewport1x = page.getViewport({ scale: 1.0 });
                const viewport = page.getViewport({ scale: renderScale });

                const card = document.createElement('div');
                card.className = 'pdf-page-card';
                card.setAttribute('data-page', String(pageNum));
                card.setAttribute('data-pt-width', String(viewport1x.width || 595));
                card.setAttribute('data-pt-height', String(viewport1x.height || 842));

                const canvas = document.createElement('canvas');
                canvas.className = 'pdf-page-img';
                canvas.width = Math.floor(viewport.width);
                canvas.height = Math.floor(viewport.height);

                const badge = document.createElement('span');
                badge.className = 'pdf-page-badge';
                badge.textContent = `${pageNum} / ${total}`;

                // Doble clic en la página para salto inverso (LaTeX SyncTeX / Typst inteligente)
                card.ondblclick = async (ev) => {
                    const rect = canvas.getBoundingClientRect();
                    if (!rect.width || !rect.height) return;
                    if (isTypstProject()) {
                        const xRatio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
                        const yRatio = Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height));
                        await jumpTypstPreviewToCode(proj, pageNum, xRatio, yRatio, total);
                        return;
                    }
                    const ptW = parseFloat(card.getAttribute('data-pt-width')) || 595;
                    const ptH = parseFloat(card.getAttribute('data-pt-height')) || 842;
                    const xPt = ((ev.clientX - rect.left) / rect.width) * ptW;
                    const yPt = ((ev.clientY - rect.top) / rect.height) * ptH;
                    try {
                        const sRes = await fetch(`/api/synctex/inverse?project=${encodeURIComponent(proj)}&file=${encodeURIComponent(currentOpenFile || 'main.tex')}&page=${pageNum}&x=${xPt.toFixed(1)}&y=${yPt.toFixed(1)}`);
                        const sData = await sRes.json();
                        if (sData && sData.success && sData.line && typeof jumpToLine === 'function') {
                            jumpToLine(sData.line);
                        }
                    } catch (err) {}
                };

                card.appendChild(canvas);
                card.appendChild(badge);
                fragment.appendChild(card);

                const ctx = canvas.getContext('2d');
                await page.render({ canvasContext: ctx, viewport }).promise;
            }

            pagesContainer.replaceChildren(fragment);
            applyPdfZoom(window.pdfViewerState.zoom);

            if (preserveScroll && customViewer) {
                customViewer.scrollTop = prevScrollTop;
            }
            if (previewSyncChannel && isPreviewDetached) {
                previewSyncChannel.postMessage({
                    type: 'pdf',
                    url,
                    project: proj,
                    file: currentOpenFile || file,
                    theme: currentTheme || 'fox'
                });
            }
            return;
        } catch (pdfJsErr) {
            console.warn('PDF.js render error, falling back to iframe:', pdfJsErr);
        }
    }

    if (customViewer) customViewer.classList.add('hidden');
    if (pdfViewer) {
        const safePdfUrl = typeof safeUrl === 'function' ? safeUrl(url, true) : '';
        if (safePdfUrl) {
            pdfViewer.classList.remove('hidden');
            pdfViewer.src = safePdfUrl;
        }
    }
}

// Resizer de Pantalla Dividida
function initResizer() {
    const resizer = document.getElementById('dragResizer');
    const editorPane = document.getElementById('editorPane');
    if (!resizer || !editorPane) return;
    let isResizing = false;

    resizer.addEventListener('mousedown', () => {
        isResizing = true;
        resizer.classList.add('resizing');
        document.body.style.cursor = 'col-resize';
    });

    document.addEventListener('mousemove', (e) => {
        if (!isResizing) return;
        const workspace = document.querySelector('.workspace');
        if (!workspace) return;
        const totalWidth = workspace.offsetWidth;
        const newLeftWidth = (e.clientX / totalWidth) * 100;
        if (newLeftWidth > 20 && newLeftWidth < 80) {
            editorPane.style.width = `${newLeftWidth}%`;
        }
    });

    document.addEventListener('mouseup', () => {
        if (isResizing) {
            isResizing = false;
            resizer.classList.remove('resizing');
            document.body.style.cursor = 'default';
        }
    });
}

async function openPdfInNewTab() {
    const pdfFile = getCompiledPdfFilename(currentOpenFile);
    const pdfUrl = `/api/pdf?name=${encodeURIComponent(currentProject)}&file=${encodeURIComponent(pdfFile)}&t=${Date.now()}`;
    try {
        const res = await fetch(`/api/system/open_browser?path=${encodeURIComponent(pdfUrl)}`);
        const data = await res.json();
        if (!data || !data.success) {
            window.open(pdfUrl, '_blank', 'noopener,noreferrer');
        }
    } catch (e) {
        window.open(pdfUrl, '_blank', 'noopener,noreferrer');
    }
}

function initModalCloseHandlers() {
    document.querySelectorAll('.modal-close').forEach(btn => {
        btn.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            const modal = btn.closest('.modal');
            if (modal) modal.classList.add('hidden');
        };
    });

    const closeMappings = [
        { btnId: 'btnCloseMath', modalId: 'modalMathKeyboard' },
        { btnId: 'btnCloseMathSecondary', modalId: 'modalMathKeyboard' },
        { btnId: 'btnCloseShare', modalId: 'modalShare' },
        { btnId: 'btnCloseTemplates', modalId: 'modalTemplates' },
        { btnId: 'btnCloseUpload', modalId: 'modalUpload' },
        { btnId: 'btnCloseSettings', modalId: 'modalSettings' },
        { btnId: 'btnCloseTableModal', modalId: 'modalTableBuilder' },
        { btnId: 'btnCloseAI', drawerId: 'aiDrawer' }
    ];

    closeMappings.forEach(({ btnId, modalId, drawerId }) => {
        const btn = document.getElementById(btnId);
        if (btn) {
            btn.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (modalId) {
                    const m = document.getElementById(modalId);
                    if (m) m.classList.add('hidden');
                }
                if (drawerId) {
                    const d = document.getElementById(drawerId);
                    if (d) d.classList.add('hidden');
                }
            };
        }
    });

    document.querySelectorAll('.modal').forEach(modal => {
        if (modal.id === 'modalHostDisconnected') return;
        modal.onclick = (e) => {
            if (e.target === modal) {
                modal.classList.add('hidden');
            }
        };
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            document.querySelectorAll('.modal').forEach(m => {
                if (m.id === 'modalHostDisconnected') return;
                m.classList.add('hidden');
            });
            const drawer = document.getElementById('aiDrawer');
            if (drawer) drawer.classList.add('hidden');
        }
    });
}

function initDropdownMenus() {
    document.querySelectorAll('.menu-btn').forEach(btn => {
        btn.onclick = (e) => {
            e.stopPropagation();
            const targetId = btn.getAttribute('data-dropdown');
            const target = document.getElementById(targetId);
            const wasOpen = target && !target.classList.contains('hidden');

            document.querySelectorAll('.dropdown-content').forEach(d => d.classList.add('hidden'));
            document.querySelectorAll('.menu-dropdown').forEach(m => m.classList.remove('open'));

            if (target && !wasOpen) {
                target.style.left = '';
                target.style.right = '';
                target.classList.remove('hidden');
                btn.closest('.menu-dropdown').classList.add('open');
                const rect = target.getBoundingClientRect();
                if (rect.right > window.innerWidth - 12) {
                    target.style.left = 'auto';
                    target.style.right = '0';
                }
            }
        };
    });

    document.addEventListener('click', (e) => {
        if (!e.target.closest('.menu-dropdown') || e.target.closest('.dropdown-item')) {
            document.querySelectorAll('.dropdown-content').forEach(d => d.classList.add('hidden'));
            document.querySelectorAll('.menu-dropdown').forEach(m => m.classList.remove('open'));
        }
    });

    const itemNew = document.getElementById('menuItemNewProject');
    if (itemNew && typeof createNewProjectPrompt === 'function') itemNew.onclick = createNewProjectPrompt;

    const itemCompile = document.getElementById('menuItemCompile');
    if (itemCompile) itemCompile.onclick = compileDocument;

    const itemTpl = document.getElementById('menuItemTemplates');
    if (itemTpl && typeof openTemplatesModal === 'function') itemTpl.onclick = () => openTemplatesModal('editor');

    const itemSaveTpl = document.getElementById('menuItemSaveTemplate');
    if (itemSaveTpl && typeof saveAsTemplatePrompt === 'function') itemSaveTpl.onclick = saveAsTemplatePrompt;

    const itemDownPdf = document.getElementById('menuItemDownloadPdf');
    if (itemDownPdf) itemDownPdf.onclick = downloadCompiledPdf;

    const itemOpenPdfTab = document.getElementById('menuItemOpenPdfTab');
    if (itemOpenPdfTab) itemOpenPdfTab.onclick = openPdfInNewTab;

    // Menú Ver (View)
    const viewOpenPdfTab = document.getElementById('menuViewOpenPdfTab');
    if (viewOpenPdfTab) viewOpenPdfTab.onclick = openPdfInNewTab;

    const viewDownloadPdf = document.getElementById('menuViewDownloadPdf');
    if (viewDownloadPdf) viewDownloadPdf.onclick = downloadCompiledPdf;

    const viewRefreshPdf = document.getElementById('menuViewRefreshPdf');
    if (viewRefreshPdf) {
        viewRefreshPdf.onclick = () => {
            const pdfFile = getCompiledPdfFilename(currentOpenFile);
            showPdf(`/api/pdf?name=${encodeURIComponent(currentProject)}&file=${encodeURIComponent(pdfFile)}&t=${Date.now()}`);
        };
    }

    const viewInvertPdf = document.getElementById('menuViewInvertPdf');
    if (viewInvertPdf) viewInvertPdf.onclick = cyclePdfPaperMode;

    const viewZoomIn = document.getElementById('menuViewZoomIn');
    if (viewZoomIn) viewZoomIn.onclick = () => stepPdfZoom(1);

    const viewZoomOut = document.getElementById('menuViewZoomOut');
    if (viewZoomOut) viewZoomOut.onclick = () => stepPdfZoom(-1);

    const viewZoomFit = document.getElementById('menuViewZoomFit');
    if (viewZoomFit) viewZoomFit.onclick = () => applyPdfZoom('fit');

    const viewToggleSidebar = document.getElementById('menuViewToggleSidebar');
    if (viewToggleSidebar) {
        viewToggleSidebar.onclick = () => {
            const ps = document.getElementById('projectSidebar');
            if (ps) ps.classList.toggle('collapsed');
        };
    }

    const viewToggleGallery = document.getElementById('menuViewToggleGallery');
    if (viewToggleGallery) {
        viewToggleGallery.onclick = () => {
            const gs = document.getElementById('gallerySidebar');
            if (gs) gs.classList.toggle('collapsed');
        };
    }

    const itemImportZip = document.getElementById('menuItemImportZip');
    if (itemImportZip) {
        itemImportZip.onclick = () => {
            const zipInput = document.getElementById('zipProjectInput');
            if (zipInput) zipInput.click();
        };
    }

    const itemExportZip = document.getElementById('menuItemExportZip');
    if (itemExportZip && typeof exportProjectZip === 'function') {
        itemExportZip.onclick = () => exportProjectZip(currentProject);
    }

    const itemDownTex = document.getElementById('menuItemDownloadTex');
    if (itemDownTex) itemDownTex.onclick = () => {
        const texFile = currentOpenFile || 'main.tex';
        window.open(`/api/project/download_tex?name=${encodeURIComponent(currentProject)}&file=${encodeURIComponent(texFile)}`, '_blank');
    };

    const itemMath = document.getElementById('menuItemMathKeyboard');
    if (itemMath && typeof openMathModal === 'function') itemMath.onclick = () => openMathModal();

    const itemVoice = document.getElementById('menuItemVoiceDictate');
    if (itemVoice && typeof openVoiceDictateModal === 'function') itemVoice.onclick = () => openVoiceDictateModal();

    const itemVoiceCollab = document.getElementById('menuItemVoiceDictateCollab');
    if (itemVoiceCollab && typeof openVoiceDictateModal === 'function') itemVoiceCollab.onclick = () => openVoiceDictateModal();

    const itemGallery = document.getElementById('menuItemGallery');
    if (itemGallery) itemGallery.onclick = () => {
        const sb = document.getElementById('gallerySidebar');
        if (sb) sb.classList.remove('collapsed');
    };

    const itemSync = document.getElementById('menuItemSyncPdf');
    if (itemSync && typeof syncEditorToPdf === 'function') itemSync.onclick = syncEditorToPdf;

    const itemShare = document.getElementById('menuItemShare');
    if (itemShare && typeof openShareModal === 'function') itemShare.onclick = openShareModal;

    const itemAI = document.getElementById('menuItemAI');
    if (itemAI) itemAI.onclick = () => {
        const aiDrawer = document.getElementById('aiDrawer');
        if (aiDrawer) aiDrawer.classList.toggle('hidden');
    };

    const itemDark = document.getElementById('menuItemThemeDark');
    if (itemDark) itemDark.onclick = () => applyTheme('dark');

    const itemLight = document.getElementById('menuItemThemeLight');
    if (itemLight) itemLight.onclick = () => applyTheme('light');

    const itemSettingsConfig = document.getElementById('menuItemSettingsConfig');
    if (itemSettingsConfig) itemSettingsConfig.onclick = () => openSettingsModal('config');

    const itemConfig = document.getElementById('menuItemConfig');
    if (itemConfig) itemConfig.onclick = () => openSettingsModal('customization');

    const itemSettingsAi = document.getElementById('menuItemSettingsAi');
    if (itemSettingsAi) itemSettingsAi.onclick = () => openSettingsModal('ai');

    const itemEs = document.getElementById('menuItemLangEs');
    if (itemEs) itemEs.onclick = () => applyLanguage('es');

    const itemEn = document.getElementById('menuItemLangEn');
    if (itemEn) itemEn.onclick = () => applyLanguage('en');

    const btnQuickMath = document.getElementById('btnQuickMath');
    if (btnQuickMath && typeof openMathModal === 'function') btnQuickMath.onclick = () => openMathModal();

    const btnQuickVoice = document.getElementById('btnQuickVoice');
    if (btnQuickVoice && typeof openVoiceDictateModal === 'function') btnQuickVoice.onclick = () => openVoiceDictateModal();
}

function setupEventListeners() {
    const btnCompile = document.getElementById('btnCompile');
    const projectSelect = document.getElementById('projectSelect');

    if (btnCompile) btnCompile.onclick = compileDocument;
    
    if (projectSelect) {
        projectSelect.onchange = (e) => {
            currentProject = e.target.value;
            loadProject(currentProject);
        };
    }

    const latexCompilerSelect = document.getElementById('latexCompilerSelect');
    if (latexCompilerSelect) {
        latexCompilerSelect.onchange = async (e) => {
            const nextCompiler = e.target.value || 'auto';
            currentLatexCompiler = nextCompiler;
            localStorage.setItem(`natex_compiler_${currentProject}`, nextCompiler);
            updateEnginePillUI();
            try {
                await fetch('/api/project/engine', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({
                        name: currentProject,
                        engine: currentProjectEngine,
                        compiler: nextCompiler
                    })
                });
            } catch (err) {}
            if (typeof showToast === 'function') {
                const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
                showToast(isEn ? `LaTeX compiler: ${nextCompiler}` : `Compilador LaTeX: ${nextCompiler}`, 'info');
            }
        };
    }

    const btnNew = document.getElementById('btnNewProject');
    if (btnNew && typeof createNewProjectPrompt === 'function') btnNew.onclick = createNewProjectPrompt;

    initDropdownMenus();

    // Barra Lateral de Galería
    const gallerySidebar = document.getElementById('gallerySidebar');
    const btnToggleGallery = document.getElementById('btnToggleGallery');
    const btnCollapseGallery = document.getElementById('btnCollapseGallery');
    const btnSidebarUpload = document.getElementById('btnGallerySidebarUpload') || document.getElementById('btnSidebarUpload');
    const sidebarFileInput = document.getElementById('gallerySidebarFileInput') || document.getElementById('sidebarFileInput');
    const sidebarDropzone = document.getElementById('sidebarDropzone');

    if (btnToggleGallery && gallerySidebar) {
        btnToggleGallery.onclick = () => {
            gallerySidebar.classList.toggle('collapsed');
        };
    }

    if (btnCollapseGallery && gallerySidebar) {
        btnCollapseGallery.onclick = () => {
            gallerySidebar.classList.add('collapsed');
        };
    }

    if (btnSidebarUpload && sidebarFileInput) {
        btnSidebarUpload.onclick = () => sidebarFileInput.click();
        sidebarFileInput.onchange = (e) => {
            if (e.target.files && e.target.files[0] && typeof handleFileUpload === 'function') {
                handleFileUpload(e.target.files[0]);
                sidebarFileInput.value = '';
            }
        };
    }

    if (sidebarDropzone) {
        sidebarDropzone.ondragover = (e) => {
            e.preventDefault();
            sidebarDropzone.classList.add('dragover');
        };
        sidebarDropzone.ondragleave = () => sidebarDropzone.classList.remove('dragover');
        sidebarDropzone.ondrop = (e) => {
            e.preventDefault();
            sidebarDropzone.classList.remove('dragover');
            if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0] && typeof handleFileUpload === 'function') {
                handleFileUpload(e.dataTransfer.files[0]);
            }
        };
    }

    // Modal de Subida
    const btnUpload = document.getElementById('btnUpload');
    const modalUpload = document.getElementById('modalUpload');
    if (btnUpload && modalUpload) btnUpload.onclick = () => modalUpload.classList.remove('hidden');
    const btnCloseUpload = document.getElementById('btnCloseUpload');
    if (btnCloseUpload && modalUpload) btnCloseUpload.onclick = () => modalUpload.classList.add('hidden');
    const btnBrowseFile = document.getElementById('btnBrowseFile');
    const btnGalleryUploadTrigger = document.getElementById('btnGalleryUploadTrigger');
    const fileInput = document.getElementById('fileInput');
    if (btnGalleryUploadTrigger && fileInput) {
        btnGalleryUploadTrigger.onclick = () => fileInput.click();
    }
    if (btnBrowseFile && fileInput) {
        btnBrowseFile.onclick = () => fileInput.click();
        fileInput.onchange = (e) => {
            if (e.target.files && e.target.files[0] && typeof handleFileUpload === 'function') {
                handleFileUpload(e.target.files[0]);
                fileInput.value = '';
            }
        };
    }

    const dropzone = document.getElementById('dropzone');
    if (dropzone) {
        dropzone.ondragover = (e) => { e.preventDefault(); dropzone.classList.add('dragover'); };
        dropzone.ondragleave = () => dropzone.classList.remove('dragover');
        dropzone.ondrop = (e) => {
            e.preventDefault();
            dropzone.classList.remove('dragover');
            if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0] && typeof handleFileUpload === 'function') {
                handleFileUpload(e.dataTransfer.files[0]);
            }
        };
    }

    // Settings
    const btnSettings = document.getElementById('btnSettings');
    const modalSettings = document.getElementById('modalSettings');
    if (btnSettings && modalSettings) {
        btnSettings.onclick = () => openSettingsModal('config');
    }
    const btnCloseSettings = document.getElementById('btnCloseSettings');
    if (btnCloseSettings && modalSettings) btnCloseSettings.onclick = () => modalSettings.classList.add('hidden');

    document.querySelectorAll('.settings-nav-btn').forEach(navBtn => {
        navBtn.onclick = () => switchSettingsTab(navBtn.getAttribute('data-settings-tab'));
    });

    document.querySelectorAll('.theme-card-option').forEach(opt => {
        opt.onclick = () => applyTheme(opt.getAttribute('data-theme'));
    });

    document.querySelectorAll('.color-dot').forEach(dot => {
        dot.onclick = () => applyTheme('custom', dot.getAttribute('data-color'));
    });

    const colorPicker = document.getElementById('customColorPicker');
    if (colorPicker) {
        colorPicker.oninput = (e) => applyTheme('custom', e.target.value);
    }

    const btnLangEs = document.getElementById('btnLangEs');
    const btnLangEn = document.getElementById('btnLangEn');
    if (btnLangEs) btnLangEs.onclick = () => applyLanguage('es');
    if (btnLangEn) btnLangEn.onclick = () => applyLanguage('en');

    const btnWrapYes = document.getElementById('btnSettingWrapYes');
    const btnWrapNo = document.getElementById('btnSettingWrapNo');
    if (btnWrapYes) {
        btnWrapYes.onclick = () => {
            if (typeof setWordWrap === 'function') setWordWrap(true, true);
        };
    }
    if (btnWrapNo) {
        btnWrapNo.onclick = () => {
            if (typeof setWordWrap === 'function') setWordWrap(false, true);
        };
    }

    const btnSaveApiKey = document.getElementById('btnSaveApiKey');
    if (btnSaveApiKey) {
        btnSaveApiKey.onclick = async () => {
            const provider = document.getElementById('selectAiProvider') ? document.getElementById('selectAiProvider').value : 'gemini';
            const geminiKey = document.getElementById('inputApiKey') ? document.getElementById('inputApiKey').value.trim() : '';
            const openaiKey = document.getElementById('inputApiKeyOpenai') ? document.getElementById('inputApiKeyOpenai').value.trim() : '';
            const claudeKey = document.getElementById('inputApiKeyClaude') ? document.getElementById('inputApiKeyClaude').value.trim() : '';
            const nvidiaKey = document.getElementById('inputApiKeyNvidia') ? document.getElementById('inputApiKeyNvidia').value.trim() : '';
            const customUrl = document.getElementById('inputCustomUrl') ? document.getElementById('inputCustomUrl').value.trim() : '';
            const customKey = document.getElementById('inputCustomApiKey') ? document.getElementById('inputCustomApiKey').value.trim() : '';
            const aiModel = document.getElementById('inputAiModel') ? document.getElementById('inputAiModel').value.trim() : '';
            const autoCheck = document.getElementById('chkAutoCheckUpdates') ? document.getElementById('chkAutoCheckUpdates').checked : true;
            const wrapEnabled = (typeof isWordWrapEnabled !== 'undefined') ? isWordWrapEnabled : (localStorage.getItem('natex_word_wrap') !== 'false');
            const chkEffects = document.getElementById('chkThemeEffects');
            const effectsEnabled = chkEffects ? chkEffects.checked : (localStorage.getItem('natex_theme_effects') !== 'false');
            const rangeEffectsFreq = document.getElementById('rangeThemeEffectsFreq');
            const effectsFreq = rangeEffectsFreq ? (parseInt(rangeEffectsFreq.value, 10) || 100) : (parseInt(localStorage.getItem('natex_theme_effects_freq') || '100', 10));

            localStorage.setItem('natex_ai_provider', provider);
            localStorage.removeItem('natex_gemini_key');
            localStorage.setItem('natex_auto_update', autoCheck ? 'true' : 'false');
            localStorage.setItem('natex_word_wrap', wrapEnabled ? 'true' : 'false');
            localStorage.setItem('natex_theme_effects', effectsEnabled ? 'true' : 'false');
            localStorage.setItem('natex_theme_effects_freq', String(effectsFreq));
            if (typeof window.saveFeaturePrefsLocal === 'function') {
                window.saveFeaturePrefsLocal();
            }
            const featurePayload = (typeof window.getFeatureConfigPayload === 'function')
                ? window.getFeatureConfigPayload()
                : {};

            const resolveKeyPayload = (rawVal, flagKey) => {
                if (rawVal) return rawVal;
                return _savedApiKeyFlags[flagKey] ? '__KEEP__' : '';
            };

            const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
            const saveRes = await fetch('/api/config', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({
                    ai_provider: provider,
                    gemini_api_key: resolveKeyPayload(geminiKey, 'gemini'),
                    openai_api_key: resolveKeyPayload(openaiKey, 'openai'),
                    claude_api_key: resolveKeyPayload(claudeKey, 'claude'),
                    nvidia_api_key: resolveKeyPayload(nvidiaKey, 'nvidia'),
                    custom_api_url: customUrl,
                    custom_api_key: resolveKeyPayload(customKey, 'custom'),
                    ai_model: aiModel,
                    theme: currentTheme,
                    custom_color: currentCustomColor,
                    language: currentLanguage,
                    auto_check_updates: autoCheck,
                    word_wrap: wrapEnabled,
                    theme_effects: effectsEnabled,
                    theme_effects_frequency: effectsFreq,
                    ...featurePayload
                })
            });
            if (saveRes.ok) {
                if (geminiKey) applyMaskedKeyPlaceholder('inputApiKey', 'gemini', true, isEn);
                if (openaiKey) applyMaskedKeyPlaceholder('inputApiKeyOpenai', 'openai', true, isEn);
                if (claudeKey) applyMaskedKeyPlaceholder('inputApiKeyClaude', 'claude', true, isEn);
                if (nvidiaKey) applyMaskedKeyPlaceholder('inputApiKeyNvidia', 'nvidia', true, isEn);
                if (customKey) applyMaskedKeyPlaceholder('inputCustomApiKey', 'custom', true, isEn);
            }
            if (typeof updateAiBadge === 'function') updateAiBadge(provider);
            if (typeof showToast === 'function') {
                showToast(isEn ? 'Settings saved successfully!' : '¡Ajustes guardados correctamente!', 'success');
            }
            if (modalSettings) modalSettings.classList.add('hidden');
        };
    }

    const btnPdfRecompile = document.getElementById('btnPdfRecompile');
    if (btnPdfRecompile) {
        btnPdfRecompile.onclick = () => compileDocument({ live: false });
    }

    const btnLiveToggle = document.getElementById('btnLivePreviewToggle');
    if (btnLiveToggle) {
        btnLiveToggle.onclick = () => {
            if (typeof isTypstProject !== 'function' || !isTypstProject()) return;
            livePreviewEnabled = !livePreviewEnabled;
            localStorage.setItem(`natex_live_${currentProject}`, livePreviewEnabled ? 'true' : 'false');
            updateLivePreviewUI();
            if (livePreviewEnabled) {
                compileDocument({ live: true });
            }
        };
    }

    const btnRefreshPdf = document.getElementById('btnRefreshPdf');
    if (btnRefreshPdf) {
        btnRefreshPdf.onclick = () => {
            const pdfFile = getCompiledPdfFilename(currentOpenFile);
            showPdf(`/api/pdf?name=${encodeURIComponent(currentProject)}&file=${encodeURIComponent(pdfFile)}&t=${Date.now()}`);
        };
    }

    const btnDownloadPdf = document.getElementById('btnDownloadPdf');
    if (btnDownloadPdf) {
        btnDownloadPdf.onclick = downloadCompiledPdf;
    }

    const btnOpenPdfTab = document.getElementById('btnOpenPdfNewTab');
    if (btnOpenPdfTab) {
        btnOpenPdfTab.onclick = openPdfInNewTab;
    }

    const btnPdfInvertMode = document.getElementById('btnPdfInvertMode');
    if (btnPdfInvertMode) {
        btnPdfInvertMode.onclick = cyclePdfPaperMode;
    }

    const btnPdfPrevPage = document.getElementById('btnPdfPrevPage');
    if (btnPdfPrevPage) {
        btnPdfPrevPage.onclick = () => scrollToPdfPage((window.pdfViewerState.currentPage || 1) - 1);
    }

    const btnPdfNextPage = document.getElementById('btnPdfNextPage');
    if (btnPdfNextPage) {
        btnPdfNextPage.onclick = () => scrollToPdfPage((window.pdfViewerState.currentPage || 1) + 1);
    }

    const pdfPageInput = document.getElementById('pdfPageInput');
    if (pdfPageInput) {
        pdfPageInput.onchange = () => scrollToPdfPage(pdfPageInput.value);
        pdfPageInput.onkeydown = (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                scrollToPdfPage(pdfPageInput.value);
            }
        };
    }

    const btnPdfZoomOut = document.getElementById('btnPdfZoomOut');
    if (btnPdfZoomOut) {
        btnPdfZoomOut.onclick = () => stepPdfZoom(-1);
    }

    const btnPdfZoomIn = document.getElementById('btnPdfZoomIn');
    if (btnPdfZoomIn) {
        btnPdfZoomIn.onclick = () => stepPdfZoom(1);
    }

    const pdfZoomSelect = document.getElementById('pdfZoomSelect');
    if (pdfZoomSelect) {
        pdfZoomSelect.value = window.pdfViewerState.zoom || '100';
        pdfZoomSelect.onchange = () => applyPdfZoom(pdfZoomSelect.value);
    }

    // Ctrl + Rueda del mouse para hacer zoom suave en PDF y Typst Live Viewer
    const previewContentBox = document.getElementById('previewContentBox');
    if (previewContentBox) {
        previewContentBox.addEventListener('wheel', (e) => {
            if (!(e.ctrlKey || e.metaKey)) return;
            e.preventDefault();
            const cur = window.pdfViewerState.zoom === 'fit' ? 100 : (parseFloat(window.pdfViewerState.zoom) || 100);
            const delta = e.deltaY < 0 ? 10 : -10;
            const next = Math.max(50, Math.min(250, Math.round((cur + delta) / 10) * 10));
            applyPdfZoom(String(next));
        }, { passive: false });
    }

    const typstViewerEl = document.getElementById('typstLiveViewer');
    if (typstViewerEl) {
        typstViewerEl.addEventListener('scroll', () => {
            const cards = typstViewerEl.querySelectorAll('.typst-live-page');
            if (!cards.length) return;
            const viewMid = typstViewerEl.scrollTop + typstViewerEl.clientHeight * 0.35;
            let bestPage = 1;
            cards.forEach(c => {
                if (c.offsetTop <= viewMid) {
                    bestPage = parseInt(c.getAttribute('data-page'), 10) || bestPage;
                }
            });
            window.pdfViewerState.currentPage = bestPage;
            const pageInput = document.getElementById('pdfPageInput');
            if (pageInput && document.activeElement !== pageInput) {
                pageInput.value = String(bestPage);
            }
        }, { passive: true });
    }

    const customViewer = document.getElementById('pdfCustomViewer');
    if (customViewer) {
        applyPdfPaperMode(window.pdfViewerState.paperMode, false);
        customViewer.addEventListener('scroll', () => {
            const cards = customViewer.querySelectorAll('.pdf-page-card');
            if (!cards.length) return;
            const viewerRect = customViewer.getBoundingClientRect();
            const midY = viewerRect.top + viewerRect.height * 0.35;
            let bestPage = 1;
            let bestDist = Infinity;
            cards.forEach(c => {
                const r = c.getBoundingClientRect();
                const dist = Math.abs((r.top + r.bottom) * 0.5 - midY);
                if (dist < bestDist) {
                    bestDist = dist;
                    bestPage = parseInt(c.getAttribute('data-page'), 10) || 1;
                }
            });
            if (window.pdfViewerState.currentPage !== bestPage) {
                window.pdfViewerState.currentPage = bestPage;
                const inp = document.getElementById('pdfPageInput');
                if (inp && document.activeElement !== inp) {
                    inp.value = String(bestPage);
                }
            }
        });
        window.addEventListener('resize', () => {
            if (window.pdfViewerState.zoom === 'fit' || parseFloat(window.pdfViewerState.zoom) <= 100) {
                applyPdfZoom(window.pdfViewerState.zoom);
            }
        });
    }

    initModalCloseHandlers();
}

window.setView = setView;
window.updateEngineDependentUI = updateEngineDependentUI;
window.initResizer = initResizer;
window.compileDocument = compileDocument;
window.loadProject = loadProject;
window.loadProjectCode = loadProjectCode;
window.initSettings = initSettings;
window.applyTheme = applyTheme;
window.loadConfigFromServer = loadConfigFromServer;
window.showPdf = showPdf;
window.openPdfInNewTab = openPdfInNewTab;
window.downloadCompiledPdf = downloadCompiledPdf;
window.applyPdfPaperMode = applyPdfPaperMode;
window.cyclePdfPaperMode = cyclePdfPaperMode;
window.applyPdfZoom = applyPdfZoom;
window.stepPdfZoom = stepPdfZoom;
window.scrollToPdfPage = scrollToPdfPage;
window.initModalCloseHandlers = initModalCloseHandlers;
window.initDropdownMenus = initDropdownMenus;
window.setupEventListeners = setupEventListeners;

if (typeof window.setThemeEffectsEnabled === 'undefined') {
    window.setThemeEffectsEnabled = (val) => {
        if (typeof setThemeEffectsEnabled === 'function') setThemeEffectsEnabled(val);
    };
}
if (typeof window.updateThemeEffects === 'undefined') {
    window.updateThemeEffects = (t, c) => {
        if (typeof updateThemeEffects === 'function') updateThemeEffects(t, c);
    };
}

// =========================================================================
// Ventana Independiente de Vista Previa (Multi-Ventana Nativa + BroadcastChannel)
// =========================================================================
let isPreviewDetached = false;
let lastTypstSvgPages = null;
const previewSyncChannel = (typeof BroadcastChannel !== 'undefined')
    ? new BroadcastChannel('natex_preview_sync')
    : null;

function setPreviewDetachedUI(detached) {
    isPreviewDetached = !!detached;
    const previewPane = document.getElementById('previewPane');
    const resizer = document.getElementById('dragResizer');
    const btnDock = document.getElementById('btnDockPreview');
    const editorPane = document.getElementById('editorPane');
    if (previewPane) previewPane.classList.toggle('hidden', isPreviewDetached);
    if (resizer) resizer.classList.toggle('hidden', isPreviewDetached);
    if (btnDock) btnDock.classList.toggle('hidden', !isPreviewDetached);
    if (editorPane) {
        editorPane.style.flex = isPreviewDetached ? '1 1 100%' : '';
        editorPane.style.width = isPreviewDetached ? '100%' : '';
    }
    if (window.NaTexSyntaxHighlight && typeof window.NaTexSyntaxHighlight.syncScroll === 'function') {
        setTimeout(() => window.NaTexSyntaxHighlight.syncScroll(), 60);
    }
}

async function detachPreviewWindow() {
    try {
        const res = await fetch('/api/system/popout_preview', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: currentProject || '',
                file: currentOpenFile || 'main.tex',
                theme: currentTheme || 'fox'
            })
        });
        const data = await res.json();
        if (data && data.opened_native) {
            setPreviewDetachedUI(true);
            setTimeout(() => {
                if (!previewSyncChannel) return;
                if (isTypstProject() && lastTypstSvgPages && lastTypstSvgPages.length) {
                    previewSyncChannel.postMessage({
                        type: 'svg',
                        pages: lastTypstSvgPages,
                        project: currentProject,
                        file: currentOpenFile,
                        theme: currentTheme
                    });
                } else if (window.pdfViewerState && window.pdfViewerState.lastUrl) {
                    previewSyncChannel.postMessage({
                        type: 'pdf',
                        url: window.pdfViewerState.lastUrl,
                        project: currentProject,
                        file: currentOpenFile,
                        theme: currentTheme
                    });
                }
            }, 350);
        } else if (data && data.url) {
            const safePopoutUrl = typeof safeUrl === 'function' ? safeUrl(data.url, true) : '';
            if (safePopoutUrl) {
                window.open(safePopoutUrl, 'natex_preview_popout', 'width=760,height=920,noopener,noreferrer');
                setPreviewDetachedUI(true);
            }
        }
    } catch (err) {
        console.warn('Error al separar vista previa:', err);
    }
}

async function dockPreviewWindow() {
    setPreviewDetachedUI(false);
    await fetch('/api/system/close_preview', { method: 'POST' }).catch(() => {});
}

window.onPreviewWindowClosed = () => setPreviewDetachedUI(false);
window.detachPreviewWindow = detachPreviewWindow;
window.dockPreviewWindow = dockPreviewWindow;

if (previewSyncChannel) {
    previewSyncChannel.onmessage = async (ev) => {
        const m = ev.data;
        if (!m || typeof m !== 'object') return;
        if (m.type === 'dock') {
            setPreviewDetachedUI(false);
        } else if (m.type === 'ready') {
            if (isTypstProject() && lastTypstSvgPages && lastTypstSvgPages.length) {
                previewSyncChannel.postMessage({
                    type: 'svg',
                    pages: lastTypstSvgPages,
                    project: currentProject,
                    file: currentOpenFile,
                    theme: currentTheme
                });
            } else if (window.pdfViewerState && window.pdfViewerState.lastUrl) {
                previewSyncChannel.postMessage({
                    type: 'pdf',
                    url: window.pdfViewerState.lastUrl,
                    project: currentProject,
                    file: currentOpenFile,
                    theme: currentTheme
                });
            }
        } else if (m.type === 'jump') {
            const safePage = Number.isInteger(m.page) && m.page > 0 ? m.page : null;
            if (!safePage) return;
            const safeProject = typeof m.project === 'string' && m.project ? m.project : currentProject;
            const safeFile = typeof m.file === 'string' && m.file ? m.file : (currentOpenFile || 'main.tex');
            if (m.engine === 'typst' && typeof jumpTypstPreviewToCode === 'function') {
                if (typeof m.xRatio !== 'number' || !Number.isFinite(m.xRatio) || typeof m.yRatio !== 'number' || !Number.isFinite(m.yRatio)) return;
                const safeTotal = Number.isInteger(m.totalPages) && m.totalPages > 0 ? m.totalPages : 1;
                await jumpTypstPreviewToCode(safeProject, safePage, m.xRatio, m.yRatio, safeTotal);
            } else if (m.engine === 'latex') {
                if (typeof m.xPt !== 'number' || !Number.isFinite(m.xPt) || typeof m.yPt !== 'number' || !Number.isFinite(m.yPt)) return;
                try {
                    const sRes = await fetch(`/api/synctex/inverse?project=${encodeURIComponent(safeProject)}&file=${encodeURIComponent(safeFile)}&page=${safePage}&x=${m.xPt.toFixed(1)}&y=${m.yPt.toFixed(1)}`);
                    const sData = await sRes.json();
                    if (sData && sData.success && sData.line && typeof jumpToLine === 'function') {
                        jumpToLine(sData.line);
                    }
                } catch (err) {}
            }
        }
    };
}

document.addEventListener('DOMContentLoaded', () => {
    const btnDetach = document.getElementById('btnDetachPreview');
    const btnDock = document.getElementById('btnDockPreview');
    if (btnDetach) btnDetach.onclick = detachPreviewWindow;
    if (btnDock) btnDock.onclick = dockPreviewWindow;
});
