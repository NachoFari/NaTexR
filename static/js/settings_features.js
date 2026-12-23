// ==========================================================================
// NaTexR v2 — Settings Features, Custom Keybindings & Version History Diff
// ==========================================================================
(function () {
    'use strict';

    const STORAGE_KEY_PREFS = 'natex_feature_prefs';
    const STORAGE_KEY_BINDINGS = 'natex_custom_keybindings';
    const STORAGE_KEY_AUTO_INSTALL = 'natex_auto_install_packages';
    const STORAGE_KEY_AUTO_BIBTEX = 'natex_auto_bibtex_multipass';

    const DEFAULT_FEATURE_PREFS = {
        auto_install_packages: true,
        auto_bibtex_multipass: true,
        enable_autocomplete: true,
        enable_error_squiggles: true,
        enable_snippets_autopair: true,
        enable_clipboard_images: true,
        enable_command_palette: true,
        enable_global_search: true
    };

    const SHORTCUT_DEFS = [
        { id: 'compile', labelEs: 'Compilar documento', labelEn: 'Compile document', defaultCombo: 'Ctrl+S' },
        { id: 'command_palette', labelEs: 'Paleta de comandos', labelEn: 'Command palette', defaultCombo: 'Ctrl+K' },
        { id: 'global_search', labelEs: 'Búsqueda global en proyecto', labelEn: 'Global project search', defaultCombo: 'Ctrl+Shift+F' },
        { id: 'find', labelEs: 'Buscar en el archivo', labelEn: 'Find in file', defaultCombo: 'Ctrl+F' },
        { id: 'replace', labelEs: 'Buscar y reemplazar', labelEn: 'Find and replace', defaultCombo: 'Ctrl+H' },
        { id: 'math_modal', labelEs: 'Constructor de ecuaciones', labelEn: 'Math equation builder', defaultCombo: 'Alt+M' },
        { id: 'table_modal', labelEs: 'Editor visual de tablas', labelEn: 'Visual table builder', defaultCombo: 'Alt+T' },
        { id: 'toggle_wrap', labelEs: 'Activar/desactivar ajuste de línea', labelEn: 'Toggle word wrap', defaultCombo: 'Alt+Z' },
        { id: 'sync_pdf', labelEs: 'Ir al PDF (SyncTeX)', labelEn: 'Jump to PDF (SyncTeX)', defaultCombo: 'Ctrl+Alt+J' },
        { id: 'history', labelEs: 'Historial de versiones', labelEn: 'Version history', defaultCombo: 'Ctrl+Alt+H' },
        { id: 'settings', labelEs: 'Abrir ajustes', labelEn: 'Open settings', defaultCombo: 'Ctrl+,' },
        { id: 'go_home', labelEs: 'Ir a Inicio', labelEn: 'Go to Home', defaultCombo: 'Ctrl+Shift+H' },
        { id: 'popout_preview', labelEs: 'Separar vista previa', labelEn: 'Pop out preview', defaultCombo: 'Ctrl+Shift+P' },
        { id: 'gallery', labelEs: 'Mostrar/ocultar galería', labelEn: 'Toggle image gallery', defaultCombo: 'Ctrl+Shift+G' }
    ];

    const DEFAULT_KEYBINDINGS = SHORTCUT_DEFS.reduce((acc, item) => {
        acc[item.id] = item.defaultCombo;
        return acc;
    }, {});

    function sfIcon(name, size = 14, cls = '') {
        return typeof window.natexIcon === 'function' ? window.natexIcon(name, size, cls) : '';
    }

    function sfEscape(str) {
        if (typeof escapeHtml === 'function') return escapeHtml(str);
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function isEnLang() {
        return typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    }

    // ----------------------------------------------------------------------
    // 1. FEATURE PREFS & CUSTOM KEYBINDINGS STATE
    // ----------------------------------------------------------------------
    function loadStoredPrefs() {
        let saved = {};
        try {
            saved = JSON.parse(localStorage.getItem(STORAGE_KEY_PREFS) || '{}') || {};
        } catch (_) {
            saved = {};
        }
        const merged = { ...DEFAULT_FEATURE_PREFS };
        Object.keys(DEFAULT_FEATURE_PREFS).forEach((k) => {
            if (typeof saved[k] === 'boolean') merged[k] = saved[k];
        });
        const aiPkg = localStorage.getItem(STORAGE_KEY_AUTO_INSTALL);
        if (aiPkg !== null) merged.auto_install_packages = aiPkg === 'true';
        const autoBib = localStorage.getItem(STORAGE_KEY_AUTO_BIBTEX);
        if (autoBib !== null) merged.auto_bibtex_multipass = autoBib === 'true';
        return merged;
    }

    function loadStoredBindings() {
        let saved = {};
        try {
            saved = JSON.parse(localStorage.getItem(STORAGE_KEY_BINDINGS) || '{}') || {};
        } catch (_) {
            saved = {};
        }
        const merged = { ...DEFAULT_KEYBINDINGS };
        Object.keys(DEFAULT_KEYBINDINGS).forEach((k) => {
            if (typeof saved[k] === 'string' && saved[k].trim()) {
                merged[k] = normalizeComboString(saved[k]);
            }
        });
        return merged;
    }

    function normalizeComboString(raw) {
        if (!raw || typeof raw !== 'string') return '';
        const parts = raw.split('+').map(p => p.trim()).filter(Boolean);
        let ctrl = false;
        let alt = false;
        let shift = false;
        let key = '';
        parts.forEach((p) => {
            const low = p.toLowerCase();
            if (low === 'ctrl' || low === 'control' || low === 'meta' || low === 'cmd' || low === 'super') ctrl = true;
            else if (low === 'alt' || low === 'option') alt = true;
            else if (low === 'shift') shift = true;
            else if (low === 'space' || low === ' ') key = 'Space';
            else if (low === 'esc' || low === 'escape') key = 'Escape';
            else if (/^f\d{1,2}$/i.test(p)) key = p.toUpperCase();
            else key = p.length === 1 ? p.toUpperCase() : p.charAt(0).toUpperCase() + p.slice(1);
        });
        if (!key) return '';
        const out = [];
        if (ctrl) out.push('Ctrl');
        if (alt) out.push('Alt');
        if (shift) out.push('Shift');
        out.push(key);
        return out.join('+');
    }

    function comboFromKeyboardEvent(e) {
        if (!e) return '';
        const key = e.key || '';
        const low = key.toLowerCase();
        if (low === 'control' || low === 'shift' || low === 'alt' || low === 'meta') {
            return '';
        }
        const out = [];
        if (e.ctrlKey || e.metaKey) out.push('Ctrl');
        if (e.altKey) out.push('Alt');
        if (e.shiftKey) out.push('Shift');

        let keyLabel = key;
        if (key === ' ') keyLabel = 'Space';
        else if (e.code && /^Key[A-Z]$/.test(e.code)) keyLabel = e.code.slice(3);
        else if (e.code && /^Digit[0-9]$/.test(e.code)) keyLabel = e.code.slice(5);
        else if (key === ',') keyLabel = ',';
        else if (/^f\d{1,2}$/i.test(key)) keyLabel = key.toUpperCase();
        else if (key === 'Esc' || key === 'Escape') keyLabel = 'Escape';
        else if (key.length === 1) keyLabel = key.toUpperCase();
        else if (key.length > 1) keyLabel = key.charAt(0).toUpperCase() + key.slice(1);
        else return '';

        out.push(keyLabel);
        return out.join('+');
    }

    function getActiveKeybinding(actionId) {
        if (!actionId) return '';
        const cur = customKeybindings && customKeybindings[actionId];
        if (typeof cur === 'string' && cur.trim()) return normalizeComboString(cur);
        return DEFAULT_KEYBINDINGS[actionId] ? normalizeComboString(DEFAULT_KEYBINDINGS[actionId]) : '';
    }

    function getCustomBinding(actionId) {
        if (!actionId) return '';
        const active = getActiveKeybinding(actionId);
        const def = DEFAULT_KEYBINDINGS[actionId] ? normalizeComboString(DEFAULT_KEYBINDINGS[actionId]) : '';
        if (active && def && active !== def) return active;
        return '';
    }

    function ensureFeaturesAutoSavePill() {
        const pane = document.getElementById('settingsPaneFeatures');
        if (!pane) return;
        const header = pane.querySelector('.settings-pane-header');
        if (!header) return;
        const isEn = isEnLang();
        let pill = document.getElementById('featuresAutoSavePill');
        if (!pill) {
            pill = document.createElement('span');
            pill.id = 'featuresAutoSavePill';
            pill.style.cssText = 'display:inline-flex;align-items:center;gap:5px;margin-top:8px;padding:3px 9px;border-radius:999px;font-size:11px;font-weight:600;color:#10B981;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.28);width:fit-content;';
            header.appendChild(pill);
        }
        pill.innerHTML = `${sfIcon('checkCircle', 12, 'nx-icon-ok')} <span>${isEn ? 'Auto-saved' : 'Auto-guardado activo'}</span>`;
        pill.title = isEn
            ? 'Toggles and shortcuts save immediately when changed.'
            : 'Los interruptores y atajos se guardan al instante al cambiarlos.';
    }

    let featurePrefs = loadStoredPrefs();
    let customKeybindings = loadStoredBindings();
    let recordingActionId = null;
    window.__natexRecordingShortcut = false;

    function syncGlobalPrefsObject() {
        window.natexFeaturePrefs = {
            ...featurePrefs,
            custom_keybindings: { ...customKeybindings }
        };
        try {
            window.dispatchEvent(new CustomEvent('natex:prefs-updated', { detail: window.natexFeaturePrefs }));
        } catch (_) {}
    }

    function saveFeaturePrefsLocal() {
        try {
            localStorage.setItem(STORAGE_KEY_PREFS, JSON.stringify(featurePrefs));
            localStorage.setItem(STORAGE_KEY_AUTO_INSTALL, featurePrefs.auto_install_packages ? 'true' : 'false');
            localStorage.setItem(STORAGE_KEY_AUTO_BIBTEX, featurePrefs.auto_bibtex_multipass ? 'true' : 'false');
            localStorage.setItem(STORAGE_KEY_BINDINGS, JSON.stringify(customKeybindings));
        } catch (_) {}
        syncGlobalPrefsObject();
    }

    function getFeatureConfigPayload() {
        return {
            auto_install_packages: !!featurePrefs.auto_install_packages,
            auto_bibtex_multipass: !!featurePrefs.auto_bibtex_multipass,
            enable_autocomplete: !!featurePrefs.enable_autocomplete,
            enable_error_squiggles: !!featurePrefs.enable_error_squiggles,
            enable_snippets_autopair: !!featurePrefs.enable_snippets_autopair,
            enable_clipboard_images: !!featurePrefs.enable_clipboard_images,
            enable_command_palette: !!featurePrefs.enable_command_palette,
            enable_global_search: !!featurePrefs.enable_global_search,
            custom_keybindings: { ...customKeybindings }
        };
    }

    function persistBackendConfigPatch(patch) {
        fetch('/api/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patch)
        }).catch(() => {});
    }

    function applyServerFeatureConfig(data) {
        if (!data || typeof data !== 'object') return;
        const boolKeys = Object.keys(DEFAULT_FEATURE_PREFS);
        let changed = false;
        boolKeys.forEach((k) => {
            if (typeof data[k] === 'boolean') {
                featurePrefs[k] = data[k];
                changed = true;
            }
        });
        if (data.custom_keybindings && typeof data.custom_keybindings === 'object') {
            Object.keys(DEFAULT_KEYBINDINGS).forEach((actionId) => {
                const v = data.custom_keybindings[actionId];
                if (typeof v === 'string' && v.trim()) {
                    customKeybindings[actionId] = normalizeComboString(v);
                    changed = true;
                }
            });
        }
        if (changed) {
            saveFeaturePrefsLocal();
        }
        syncCheckboxesFromState();
        renderShortcutsList();
    }

    const TOGGLE_ID_MAP = [
        ['chkAutoInstallPackages', 'auto_install_packages'],
        ['chkAutoBibtexMultipass', 'auto_bibtex_multipass'],
        ['chkFeatAutocomplete', 'enable_autocomplete'],
        ['chkFeatErrorSquiggles', 'enable_error_squiggles'],
        ['chkFeatSnippetsAutopair', 'enable_snippets_autopair'],
        ['chkFeatClipboardImages', 'enable_clipboard_images'],
        ['chkFeatCommandPalette', 'enable_command_palette'],
        ['chkFeatGlobalSearch', 'enable_global_search']
    ];

    function syncCheckboxesFromState() {
        TOGGLE_ID_MAP.forEach(([elId, key]) => {
            const el = document.getElementById(elId);
            if (el) el.checked = !!featurePrefs[key];
        });
    }

    function bindFeatureToggles() {
        TOGGLE_ID_MAP.forEach(([elId, key]) => {
            const el = document.getElementById(elId);
            if (!el || el._natexBound) return;
            el._natexBound = true;
            el.checked = !!featurePrefs[key];
            el.addEventListener('change', () => {
                featurePrefs[key] = !!el.checked;
                saveFeaturePrefsLocal();
                if (key === 'enable_error_squiggles' && !featurePrefs[key]) {
                    if (typeof window.setEditorErrorDiagnostics === 'function') {
                        window.setEditorErrorDiagnostics(typeof currentOpenFile !== 'undefined' ? currentOpenFile : '', []);
                    }
                }
                const patch = {};
                patch[key] = featurePrefs[key];
                persistBackendConfigPatch(patch);
            });
        });
    }

    // ----------------------------------------------------------------------
    // 2. CUSTOM KEYBINDINGS UI & CONFLICT DETECTION
    // ----------------------------------------------------------------------
    function showConflictBanner(messageHtml, onConfirmReplace) {
        const banner = document.getElementById('shortcutConflictBanner');
        if (!banner) return;
        banner.innerHTML = `
            <span style="display:inline-flex;align-items:center;gap:6px;">${sfIcon('warning', 14, 'nx-icon-warn')} ${messageHtml}</span>
            <span style="display:inline-flex;gap:6px;flex-shrink:0;">
                ${onConfirmReplace ? `<button type="button" class="btn-shortcut-change is-listening" id="btnShortcutConflictReplace">${isEnLang() ? 'Assign anyway' : 'Asignar igual'}</button>` : ''}
                <button type="button" class="btn-shortcut-change" id="btnShortcutConflictClose">${isEnLang() ? 'Cancel' : 'Cancelar'}</button>
            </span>
        `;
        banner.classList.remove('hidden');
        const btnClose = document.getElementById('btnShortcutConflictClose');
        if (btnClose) btnClose.onclick = () => banner.classList.add('hidden');
        const btnReplace = document.getElementById('btnShortcutConflictReplace');
        if (btnReplace && onConfirmReplace) {
            btnReplace.onclick = () => {
                onConfirmReplace();
                banner.classList.add('hidden');
            };
        }
    }

    function hideConflictBanner() {
        const banner = document.getElementById('shortcutConflictBanner');
        if (banner) banner.classList.add('hidden');
    }

    function stopRecordingShortcut() {
        recordingActionId = null;
        window.__natexRecordingShortcut = false;
        renderShortcutsList();
    }

    function renderShortcutsList() {
        const list = document.getElementById('customShortcutsList');
        if (!list) return;
        const isEn = isEnLang();
        list.innerHTML = '';

        SHORTCUT_DEFS.forEach((def) => {
            const isRecording = recordingActionId === def.id;
            const combo = customKeybindings[def.id] || def.defaultCombo;
            const row = document.createElement('div');
            row.className = 'shortcut-row' + (isRecording ? ' is-recording' : '');
            row.dataset.actionId = def.id;

            row.innerHTML = `
                <div class="shortcut-label-wrap">
                    <span class="shortcut-label">${sfEscape(isEn ? def.labelEn : def.labelEs)}</span>
                    <span class="shortcut-action-id">${sfEscape(def.id)}${isRecording ? ` · <span style="color:var(--fox-orange);font-weight:600;">${isEn ? 'Backspace/Del to reset · Esc to cancel' : 'Backspace/Del para restablecer · Esc para cancelar'}</span>` : ''}</span>
                </div>
                <div class="shortcut-controls">
                    <kbd class="shortcut-kbd">${sfEscape(isRecording ? (isEn ? 'Press keys...' : 'Pulsa una tecla...') : combo)}</kbd>
                    <button type="button" class="btn-shortcut-change${isRecording ? ' is-listening' : ''}">${isRecording ? (isEn ? 'Cancel' : 'Cancelar') : (isEn ? 'Change' : 'Cambiar')}</button>
                </div>
            `;

            const btn = row.querySelector('.btn-shortcut-change');
            if (btn) {
                btn.onclick = () => {
                    hideConflictBanner();
                    if (recordingActionId === def.id) {
                        stopRecordingShortcut();
                    } else {
                        recordingActionId = def.id;
                        window.__natexRecordingShortcut = true;
                        renderShortcutsList();
                        const recBtn = list.querySelector(`.shortcut-row[data-action-id="${def.id}"] .btn-shortcut-change`);
                        if (recBtn && typeof recBtn.focus === 'function') {
                            try { recBtn.focus({ preventScroll: true }); } catch (_) { recBtn.focus(); }
                        }
                    }
                };
            }
            list.appendChild(row);
        });
    }

    function initShortcutsRecording() {
        const btnReset = document.getElementById('btnResetShortcuts');
        if (btnReset && !btnReset._natexBound) {
            btnReset._natexBound = true;
            btnReset.onclick = () => {
                hideConflictBanner();
                customKeybindings = { ...DEFAULT_KEYBINDINGS };
                saveFeaturePrefsLocal();
                persistBackendConfigPatch({ custom_keybindings: { ...customKeybindings } });
                stopRecordingShortcut();
                if (typeof showToast === 'function') {
                    showToast(isEnLang() ? 'Keyboard shortcuts restored to defaults.' : 'Atajos restaurados por defecto.', 'success');
                }
            };
        }

        if (window._natexShortcutListenerBound) return;
        window._natexShortcutListenerBound = true;

        window.addEventListener('keydown', (e) => {
            if (!recordingActionId) return;
            e.preventDefault();
            e.stopPropagation();

            if (e.key === 'Escape') {
                stopRecordingShortcut();
                return;
            }
            if (e.key === 'Backspace' || e.key === 'Delete') {
                const def = SHORTCUT_DEFS.find(d => d.id === recordingActionId);
                if (def) {
                    customKeybindings[def.id] = def.defaultCombo;
                    saveFeaturePrefsLocal();
                    persistBackendConfigPatch({ custom_keybindings: { ...customKeybindings } });
                }
                stopRecordingShortcut();
                return;
            }

            const combo = comboFromKeyboardEvent(e);
            if (!combo) return;

            const hasModifier = e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || /^F\d{1,2}$/i.test(e.key);
            if (!hasModifier) {
                showConflictBanner(
                    isEnLang()
                        ? `Shortcut <strong>${sfEscape(combo)}</strong> should include Ctrl, Alt, Shift, or an F-key.`
                        : `El atajo <strong>${sfEscape(combo)}</strong> debe incluir Ctrl, Alt, Shift o una tecla F.`
                );
                return;
            }

            const targetId = recordingActionId;
            const conflictDef = SHORTCUT_DEFS.find(
                d => d.id !== targetId && normalizeComboString(customKeybindings[d.id] || d.defaultCombo) === combo
            );

            if (conflictDef) {
                const conflictLabel = isEnLang() ? conflictDef.labelEn : conflictDef.labelEs;
                const oldCombo = customKeybindings[targetId] || '';
                stopRecordingShortcut();
                showConflictBanner(
                    isEnLang()
                        ? `<strong>${sfEscape(combo)}</strong> is already used by <em>${sfEscape(conflictLabel)}</em>.`
                        : `<strong>${sfEscape(combo)}</strong> ya está asignado a <em>${sfEscape(conflictLabel)}</em>.`,
                    () => {
                        customKeybindings[conflictDef.id] = oldCombo || conflictDef.defaultCombo;
                        customKeybindings[targetId] = combo;
                        saveFeaturePrefsLocal();
                        persistBackendConfigPatch({ custom_keybindings: { ...customKeybindings } });
                        renderShortcutsList();
                        if (typeof showToast === 'function') {
                            showToast(isEnLang() ? `Shortcut updated to ${combo}` : `Atajo actualizado a ${combo}`, 'success');
                        }
                    }
                );
                return;
            }

            customKeybindings[targetId] = combo;
            saveFeaturePrefsLocal();
            persistBackendConfigPatch({ custom_keybindings: { ...customKeybindings } });
            hideConflictBanner();
            stopRecordingShortcut();
            if (typeof showToast === 'function') {
                showToast(isEnLang() ? `Shortcut set: ${combo}` : `Atajo guardado: ${combo}`, 'success');
            }
        }, true);

        // Runtime custom shortcut dispatcher for actions not otherwise handled
        window.addEventListener('keydown', (e) => {
            if (window.__natexRecordingShortcut || recordingActionId) return;
            const modalSettings = document.getElementById('modalSettings');
            if (modalSettings && !modalSettings.classList.contains('hidden')) return;

            const combo = comboFromKeyboardEvent(e);
            if (!combo) return;

            const matchesAction = (id) => normalizeComboString(customKeybindings[id] || DEFAULT_KEYBINDINGS[id]) === combo;
            const isCustom = (id) => normalizeComboString(customKeybindings[id] || DEFAULT_KEYBINDINGS[id]) !== DEFAULT_KEYBINDINGS[id];

            // Trigger enabled custom-bound actions (and settings / go_home / gallery / popout)
            if (matchesAction('settings')) {
                e.preventDefault();
                if (typeof openSettingsModal === 'function') openSettingsModal('config');
            } else if (matchesAction('go_home')) {
                e.preventDefault();
                if (typeof setView === 'function') setView('home');
            } else if (matchesAction('gallery')) {
                e.preventDefault();
                const gs = document.getElementById('gallerySidebar');
                if (gs) gs.classList.toggle('collapsed');
            } else if (matchesAction('popout_preview')) {
                e.preventDefault();
                const btn = document.getElementById('btnDetachPreview');
                if (btn) btn.click();
            } else if (matchesAction('history') && (isCustom('history') || combo === DEFAULT_KEYBINDINGS.history)) {
                e.preventDefault();
                const btn = document.getElementById('btnOpenVersionHistory');
                if (btn) btn.click();
            } else if (matchesAction('sync_pdf') && (isCustom('sync_pdf') || combo === DEFAULT_KEYBINDINGS.sync_pdf)) {
                e.preventDefault();
                if (typeof syncEditorToPdf === 'function') syncEditorToPdf();
            } else if (isCustom('compile') && matchesAction('compile')) {
                e.preventDefault();
                if (typeof compileDocument === 'function') compileDocument();
            } else if (isCustom('math_modal') && matchesAction('math_modal')) {
                e.preventDefault();
                if (typeof openMathModal === 'function') openMathModal();
            } else if (isCustom('table_modal') && matchesAction('table_modal')) {
                e.preventDefault();
                if (typeof window.openTableBuilder === 'function') window.openTableBuilder();
            } else if (isCustom('toggle_wrap') && matchesAction('toggle_wrap')) {
                e.preventDefault();
                if (typeof setWordWrap === 'function') {
                    const cur = localStorage.getItem('natex_word_wrap') !== 'false';
                    setWordWrap(!cur, true);
                }
            }
        });
    }

    // ----------------------------------------------------------------------
    // 3. VISUAL DIFF VIEWER FOR VERSION HISTORY MODAL (LCS-based)
    // ----------------------------------------------------------------------
    let historyViewMode = 'code'; // 'code' | 'diff'
    let lastDiffSnapshotCode = null;
    let lastDiffLiveCode = null;

    function computeLineDiff(oldText, newText) {
        const a = String(oldText == null ? '' : oldText).replace(/\r\n/g, '\n').split('\n');
        const b = String(newText == null ? '' : newText).replace(/\r\n/g, '\n').split('\n');

        let start = 0;
        while (start < a.length && start < b.length && a[start] === b[start]) start++;

        let endA = a.length - 1;
        let endB = b.length - 1;
        while (endA >= start && endB >= start && a[endA] === b[endB]) {
            endA--;
            endB--;
        }

        const rows = [];
        for (let i = 0; i < start; i++) {
            rows.push({ type: 'unchanged', oldLn: i + 1, newLn: i + 1, text: a[i] });
        }

        const midA = a.slice(start, endA + 1);
        const midB = b.slice(start, endB + 1);
        const m = midA.length;
        const n = midB.length;
        let truncated = false;

        if (m === 0 && n > 0) {
            for (let j = 0; j < n; j++) {
                rows.push({ type: 'added', oldLn: null, newLn: start + j + 1, text: midB[j] });
            }
        } else if (n === 0 && m > 0) {
            for (let i = 0; i < m; i++) {
                rows.push({ type: 'removed', oldLn: start + i + 1, newLn: null, text: midA[i] });
            }
        } else if (m * n <= 240000) {
            // Exact LCS DP table (Uint32Array for memory efficiency & speed)
            const stride = n + 1;
            const dp = new Int32Array((m + 1) * stride);
            for (let i = m - 1; i >= 0; i--) {
                const rowOff = i * stride;
                const nextOff = (i + 1) * stride;
                const lineA = midA[i];
                for (let j = n - 1; j >= 0; j--) {
                    if (lineA === midB[j]) {
                        dp[rowOff + j] = dp[nextOff + j + 1] + 1;
                    } else {
                        const down = dp[nextOff + j];
                        const right = dp[rowOff + j + 1];
                        dp[rowOff + j] = down >= right ? down : right;
                    }
                }
            }
            let i = 0;
            let j = 0;
            while (i < m && j < n) {
                if (midA[i] === midB[j]) {
                    rows.push({ type: 'unchanged', oldLn: start + i + 1, newLn: start + j + 1, text: midA[i] });
                    i++;
                    j++;
                } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
                    rows.push({ type: 'removed', oldLn: start + i + 1, newLn: null, text: midA[i] });
                    i++;
                } else {
                    rows.push({ type: 'added', oldLn: null, newLn: start + j + 1, text: midB[j] });
                    j++;
                }
            }
            while (i < m) {
                rows.push({ type: 'removed', oldLn: start + i + 1, newLn: null, text: midA[i] });
                i++;
            }
            while (j < n) {
                rows.push({ type: 'added', oldLn: null, newLn: start + j + 1, text: midB[j] });
                j++;
            }
        } else {
            // Fast capped fallback for huge files so UI never freezes
            truncated = true;
            const MAX_MID = 1200;
            const capA = Math.min(m, MAX_MID);
            const capB = Math.min(n, MAX_MID);
            for (let i = 0; i < capA; i++) {
                rows.push({ type: 'removed', oldLn: start + i + 1, newLn: null, text: midA[i] });
            }
            for (let j = 0; j < capB; j++) {
                rows.push({ type: 'added', oldLn: null, newLn: start + j + 1, text: midB[j] });
            }
        }

        const tailCount = a.length - (endA + 1);
        for (let t = 0; t < tailCount; t++) {
            rows.push({
                type: 'unchanged',
                oldLn: endA + 2 + t,
                newLn: endB + 2 + t,
                text: a[endA + 1 + t]
            });
        }

        let added = 0;
        let removed = 0;
        rows.forEach((r) => {
            if (r.type === 'added') added++;
            else if (r.type === 'removed') removed++;
        });

        return { rows, added, removed, truncated };
    }

    function renderHistoryDiff(force = false) {
        const previewArea = document.getElementById('historyPreviewCode');
        const diffBox = document.getElementById('historyDiffContainer');
        const statsBadge = document.getElementById('historyDiffStats');
        const editorEl = document.getElementById('codeEditor');
        if (!previewArea || !diffBox) return;

        const snapCode = previewArea.value || '';
        const liveCode = editorEl ? (editorEl.value || '') : '';
        const hasSelection = snapCode.length > 0 || !document.getElementById('btnRestoreSnapshot')?.classList.contains('hidden');

        if (!hasSelection) {
            if (statsBadge) statsBadge.classList.add('hidden');
            diffBox.innerHTML = `<div class="history-diff-empty">${sfIcon('history', 24)}<span>${isEnLang() ? 'Select a version from the left list to compare changes.' : 'Selecciona una versión de la lista para comparar cambios.'}</span></div>`;
            return;
        }

        if (!force && lastDiffSnapshotCode === snapCode && lastDiffLiveCode === liveCode && diffBox.dataset.rendered === '1') {
            return;
        }
        lastDiffSnapshotCode = snapCode;
        lastDiffLiveCode = liveCode;

        const diff = computeLineDiff(snapCode, liveCode);
        if (statsBadge) {
            if (diff.added === 0 && diff.removed === 0) {
                statsBadge.innerHTML = `<span class="diff-stat-same">${isEnLang() ? 'No changes' : 'Sin cambios'}</span>`;
            } else {
                statsBadge.innerHTML = `<span class="diff-stat-add">+${diff.added}</span> <span class="diff-stat-same">/</span> <span class="diff-stat-del">-${diff.removed}</span> <span class="diff-stat-same">${isEnLang() ? 'lines' : 'líneas'}</span>`;
            }
            statsBadge.classList.remove('hidden');
        }

        if (diff.added === 0 && diff.removed === 0) {
            diffBox.innerHTML = `<div class="history-diff-empty">${sfIcon('checkCircle', 24, 'nx-icon-ok')}<span>${isEnLang() ? 'This snapshot is identical to your current editor code.' : 'Esta copia es idéntica al código actual del editor.'}</span></div>`;
            diffBox.dataset.rendered = '1';
            return;
        }

        let html = '';
        if (diff.truncated) {
            html += `<div class="history-diff-notice">${sfIcon('warning', 13, 'nx-icon-warn')} ${isEnLang() ? 'Large file: showing simplified diff for instant preview.' : 'Archivo extenso: mostrando comparación simplificada para mantener fluidez.'}</div>`;
        }

        const CONTEXT_LINES = 3;
        const totalRows = diff.rows.length;
        const keep = new Uint8Array(totalRows);
        let changedCount = 0;
        for (let i = 0; i < totalRows; i++) {
            if (diff.rows[i].type !== 'unchanged') {
                changedCount++;
                const from = Math.max(0, i - CONTEXT_LINES);
                const to = Math.min(totalRows - 1, i + CONTEXT_LINES);
                for (let k = from; k <= to; k++) keep[k] = 1;
            }
        }

        const MAX_RENDER_ROWS = 4000;
        let renderedRows = 0;
        let capped = false;
        let i = 0;
        html += '<table class="history-diff-table"><tbody>';
        while (i < totalRows) {
            if (!keep[i]) {
                let gapStart = i;
                while (i < totalRows && !keep[i]) i++;
                const gapCount = i - gapStart;
                const dividerLabel = isEnLang()
                    ? `⋯ ${gapCount} unchanged ${gapCount === 1 ? 'line' : 'lines'}`
                    : `⋯ ${gapCount} ${gapCount === 1 ? 'línea sin cambios' : 'líneas sin cambios'}`;
                html += `<tr class="history-diff-row history-diff-divider"><td colspan="4" style="padding:4px 10px;font-size:11px;color:var(--text-muted);background:color-mix(in srgb, var(--bg-elevated) 75%, transparent);border-top:1px solid var(--border-subtle);border-bottom:1px solid var(--border-subtle);text-align:center;user-select:none;">${sfEscape(dividerLabel)}</td></tr>`;
                continue;
            }

            if (renderedRows >= MAX_RENDER_ROWS) {
                capped = true;
                break;
            }

            const r = diff.rows[i];
            const cls = r.type === 'added' ? 'diff-added' : (r.type === 'removed' ? 'diff-removed' : 'diff-unchanged');
            const sign = r.type === 'added' ? '+' : (r.type === 'removed' ? '-' : ' ');
            html += `<tr class="history-diff-row ${cls}">` +
                `<td class="history-diff-ln">${r.oldLn == null ? '' : r.oldLn}</td>` +
                `<td class="history-diff-ln">${r.newLn == null ? '' : r.newLn}</td>` +
                `<td class="history-diff-sign">${sign}</td>` +
                `<td class="history-diff-code">${sfEscape(r.text)}</td>` +
                `</tr>`;
            renderedRows++;
            i++;
        }
        html += '</tbody></table>';
        if (capped) {
            html += `<div class="history-diff-notice">${sfIcon('info', 13)} ${isEnLang() ? `Showing first ${MAX_RENDER_ROWS} diff hunk lines (${changedCount} total changes).` : `Mostrando las primeras ${MAX_RENDER_ROWS} líneas con cambios (${changedCount} cambios en total).`}</div>`;
        }

        diffBox.innerHTML = html;
        diffBox.dataset.rendered = '1';
    }

    function setHistoryViewMode(mode) {
        historyViewMode = mode === 'diff' ? 'diff' : 'code';
        const btnCode = document.getElementById('btnHistoryViewCode');
        const btnDiff = document.getElementById('btnHistoryViewDiff');
        const previewArea = document.getElementById('historyPreviewCode');
        const diffBox = document.getElementById('historyDiffContainer');
        const statsBadge = document.getElementById('historyDiffStats');

        if (btnCode) btnCode.classList.toggle('active', historyViewMode === 'code');
        if (btnDiff) btnDiff.classList.toggle('active', historyViewMode === 'diff');

        if (historyViewMode === 'diff') {
            if (previewArea) previewArea.classList.add('hidden');
            if (diffBox) diffBox.classList.remove('hidden');
            renderHistoryDiff(true);
        } else {
            if (previewArea) previewArea.classList.remove('hidden');
            if (diffBox) diffBox.classList.add('hidden');
            if (statsBadge) {
                const snapCode = previewArea ? previewArea.value : '';
                if (!snapCode) statsBadge.classList.add('hidden');
            }
        }
    }

    function initHistoryDiffViewer() {
        const btnCode = document.getElementById('btnHistoryViewCode');
        const btnDiff = document.getElementById('btnHistoryViewDiff');
        const headerEl = document.getElementById('historyPreviewHeader');
        const modal = document.getElementById('modalVersionHistory');
        const btnOpen = document.getElementById('btnOpenVersionHistory');

        if (btnCode && !btnCode._natexBound) {
            btnCode._natexBound = true;
            btnCode.onclick = () => setHistoryViewMode('code');
        }
        if (btnDiff && !btnDiff._natexBound) {
            btnDiff._natexBound = true;
            btnDiff.onclick = () => setHistoryViewMode('diff');
        }
        if (btnOpen && !btnOpen._natexDiffOpenBound) {
            btnOpen._natexDiffOpenBound = true;
            btnOpen.addEventListener('click', () => {
                lastDiffSnapshotCode = null;
                lastDiffLiveCode = null;
                setTimeout(() => {
                    if (historyViewMode === 'diff') renderHistoryDiff(true);
                    else {
                        const previewArea = document.getElementById('historyPreviewCode');
                        const statsBadge = document.getElementById('historyDiffStats');
                        if (previewArea && previewArea.value) renderHistoryDiff(true);
                        else if (statsBadge) statsBadge.classList.add('hidden');
                    }
                }, 180);
            });
        }

        // Observe snapshot header updates triggered by selectSnapshotItem() in editor.js
        if (headerEl && !headerEl._natexObserver) {
            const obs = new MutationObserver(() => {
                if (modal && !modal.classList.contains('hidden')) {
                    renderHistoryDiff(false);
                }
            });
            obs.observe(headerEl, { childList: true, characterData: true, subtree: true });
            headerEl._natexObserver = obs;
        }
    }

    // ----------------------------------------------------------------------
    // 4. PUBLIC API & INIT
    // ----------------------------------------------------------------------
    function initSettingsFeatures() {
        syncGlobalPrefsObject();
        ensureFeaturesAutoSavePill();
        bindFeatureToggles();
        renderShortcutsList();
        initShortcutsRecording();
        initHistoryDiffViewer();

        // Close shortcut recording when settings modal closes
        const btnCloseSettings = document.getElementById('btnCloseSettings');
        if (btnCloseSettings) {
            btnCloseSettings.addEventListener('click', () => {
                if (recordingActionId) stopRecordingShortcut();
            });
        }
        const btnOpenWhatsNew = document.getElementById('btnOpenWhatsNew');
        if (btnOpenWhatsNew && !btnOpenWhatsNew._natexBound) {
            btnOpenWhatsNew._natexBound = true;
            btnOpenWhatsNew.onclick = () => {
                if (typeof window.openWhatsNewModal === 'function') {
                    window.openWhatsNewModal();
                }
            };
        }
    }

    function refreshSettingsFeaturesLanguage() {
        ensureFeaturesAutoSavePill();
        renderShortcutsList();
        renderHistoryDiff(true);
    }

    window.initSettingsFeatures = initSettingsFeatures;
    window.applyServerFeatureConfig = applyServerFeatureConfig;
    window.getFeatureConfigPayload = getFeatureConfigPayload;
    window.saveFeaturePrefsLocal = saveFeaturePrefsLocal;
    window.setHistoryViewMode = setHistoryViewMode;
    window.renderHistoryDiff = renderHistoryDiff;
    window.refreshSettingsFeaturesLanguage = refreshSettingsFeaturesLanguage;
    window.natexGetActiveKeybinding = getActiveKeybinding;
    window.natexGetCustomBinding = getCustomBinding;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initSettingsFeatures);
    } else {
        initSettingsFeatures();
    }
})();
