/* ==========================================================================
   NaTexR v2 - Editor Pro Features Module
   - Snippets (LaTeX & Typst) + Smart Auto-Pairing
   - Clipboard Image Paste (Ctrl+V -> /api/project/upload_base64)
   - Global Project Search Modal (Ctrl+Shift+F -> /api/project/search)
   - Command Palette (Ctrl+K) with fuzzy search
   - Custom Keybindings Runtime Dispatcher
   Zero raw emojis — uses window.natexIcon(name, size, cls) everywhere.
   ========================================================================== */
(function (global) {
    'use strict';

    let initialized = false;
    let pasteBoundEditor = null;

    // Global Search Modal state
    let gsOverlay = null;
    let gsInput = null;
    let gsCaseBtn = null;
    let gsResultsEl = null;
    let gsMetaEl = null;
    let gsFooterEl = null;
    let gsCaseSensitive = false;
    let gsDebounceTimer = null;
    let gsRequestSeq = 0;
    let gsFlatItems = [];
    let gsSelectedIdx = -1;

    // Command Palette Modal state
    let cpOverlay = null;
    let cpInput = null;
    let cpResultsEl = null;
    let cpMetaEl = null;
    let cpAllItems = [];
    let cpFilteredItems = [];
    let cpSelectedIdx = 0;

    /* ----------------------------------------------------------------------
       HELPERS
       ---------------------------------------------------------------------- */
    function isEn() {
        if (typeof global.currentLanguage !== 'undefined') return global.currentLanguage === 'en';
        if (typeof currentLanguage !== 'undefined') return currentLanguage === 'en';
        return false;
    }

    function icon(name, size, cls) {
        if (typeof global.natexIcon === 'function') {
            return global.natexIcon(name, size || 14, cls || '');
        }
        return '';
    }

    function escHtml(str) {
        const s = str === undefined || str === null ? '' : String(str);
        if (global.NaTexSyntaxHighlight && typeof global.NaTexSyntaxHighlight.escapeHtml === 'function') {
            return global.NaTexSyntaxHighlight.escapeHtml(s);
        }
        return s.replace(/[&<>"']/g, (ch) => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        }[ch]));
    }

    function isFeatureEnabled(prefKey) {
        if (!global.natexFeaturePrefs) return true;
        return global.natexFeaturePrefs[prefKey] !== false;
    }

    function isTypst() {
        return typeof global.isTypstProject === 'function' && global.isTypstProject();
    }

    function getEditorEl() {
        return document.getElementById('codeEditor');
    }

    function getCurrentProject() {
        return (typeof global.currentProject === 'string' && global.currentProject)
            ? global.currentProject
            : 'Mi_Primer_Documento';
    }

    function getCurrentFile() {
        return (typeof global.currentOpenFile === 'string' && global.currentOpenFile)
            ? global.currentOpenFile
            : (isTypst() ? 'main.typ' : 'main.tex');
    }

    function notifyEditorChanged() {
        if (typeof global.updateLineNumbers === 'function') global.updateLineNumbers();
        if (typeof global.triggerAutoSave === 'function') global.triggerAutoSave();
        if (typeof global.triggerLivePreviewCompile === 'function') global.triggerLivePreviewCompile();
    }

    function toast(msg, type) {
        if (typeof global.showToast === 'function') {
            global.showToast(msg, type || 'info');
        }
    }

    function isAutocompletePopupVisible() {
        const popup = document.getElementById('editorAutocompletePopup');
        return Boolean(popup && !popup.classList.contains('hidden'));
    }

    /* ----------------------------------------------------------------------
       1. SNIPPETS (LaTeX & Typst) + SMART AUTO-PAIRING
       ---------------------------------------------------------------------- */
    const LATEX_SNIPPETS = {
        frac: '\\frac{$0}{}',
        eq: '\\begin{equation}\n    $0\n\\end{equation}',
        al: '\\begin{align}\n    $0\n\\end{align}',
        mat: '\\begin{pmatrix}\n    $0 &  \\\\\n     & \n\\end{pmatrix}',
        fig: '\\begin{figure}[htbp]\n    \\centering\n    \\includegraphics[width=0.75\\textwidth]{$0}\n    \\caption{}\n    \\label{fig:}\n\\end{figure}',
        tbl: '\\begin{table}[htbp]\n    \\centering\n    \\caption{$0}\n    \\label{tab:}\n    \\begin{tabular}{cc}\n        \\hline\n        A & B \\\\\n        \\hline\n        1 & 2 \\\\\n        \\hline\n    \\end{tabular}\n\\end{table}',
        item: '\\begin{itemize}\n    \\item $0\n\\end{itemize}',
        sec: '\\section{$0}',
        sub: '\\subsection{$0}',
        sum: '\\sum_{i=1}^{n} $0',
        int: '\\int_{a}^{b} $0 \\,dx'
    };

    const TYPST_SNIPPETS = {
        eq: '$ $0 $',
        mat: 'mat(\n  1, 0;\n  0, 1\n)$0',
        tbl: '#figure(\n  table(\n    columns: 2,\n    [A], [B],\n    [1], [2],\n  ),\n  caption: [$0],\n)',
        fig: '#figure(\n  image("$0", width: 70%),\n  caption: [],\n)',
        grid2: '#grid(\n  columns: (1fr, 1fr),\n  gutter: 12pt,\n  [$0],\n  [],\n)',
        let: '#let x = $0',
        fun: '#let f(x) = $0',
        for: 'for n in range(1, 5) {\n  $0\n}',
        int: 'integral_a^b $0 dif x',
        sum: 'sum_(k=1)^n $0'
    };

    const AUTO_PAIRS = {
        '(': ')',
        '[': ']',
        '{': '}',
        '$': '$',
        '"': '"'
    };

    const CLOSE_CHARS = new Set([')', ']', '}', '$', '"']);

    function isEscapedAt(text, idx) {
        let backslashes = 0;
        let i = idx - 1;
        while (i >= 0 && text.charCodeAt(i) === 92) {
            backslashes++;
            i--;
        }
        return (backslashes % 2) === 1;
    }

    function insertTextUndoSafe(editor, start, end, replacement, selStart, selEnd) {
        if (!editor) return false;
        const safeStart = typeof start === 'number' ? start : (editor.selectionStart || 0);
        const safeEnd = typeof end === 'number' ? end : safeStart;
        const text = replacement === undefined || replacement === null ? '' : String(replacement);
        const targetSelStart = typeof selStart === 'number' ? selStart : safeStart + text.length;
        const targetSelEnd = typeof selEnd === 'number' ? selEnd : targetSelStart;

        let inserted = false;
        try {
            if (document.activeElement !== editor && typeof editor.focus === 'function') {
                editor.focus({ preventScroll: true });
            }
        } catch (_) {
            try { editor.focus(); } catch (__) {}
        }

        try {
            editor.setSelectionRange(safeStart, safeEnd);
            inserted = document.execCommand('insertText', false, text);
        } catch (_) {
            inserted = false;
        }

        if (!inserted) {
            const val = editor.value || '';
            editor.value = val.substring(0, safeStart) + text + val.substring(safeEnd);
        }

        try {
            editor.setSelectionRange(targetSelStart, targetSelEnd);
        } catch (_) {
            editor.selectionStart = targetSelStart;
            editor.selectionEnd = targetSelEnd;
        }
        return inserted;
    }

    function applyTextEdit(editor, start, end, replacement, selStart, selEnd) {
        insertTextUndoSafe(editor, start, end, replacement, selStart, selEnd);
        notifyEditorChanged();
    }

    function tryExpandSnippet(editor, e) {
        if (!editor || !isFeatureEnabled('enable_snippets_autopair')) return false;
        if (isAutocompletePopupVisible()) return false;
        if (e && (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey)) return false;

        const pos = editor.selectionStart;
        if (pos !== editor.selectionEnd) return false;

        const before = editor.value.substring(0, pos);
        const lineStart = before.lastIndexOf('\n') + 1;
        const lineBefore = before.substring(lineStart);
        const match = lineBefore.match(/(?:^|[\s(\[{,;])([a-zA-Z0-9]+)$/);
        if (!match) return false;

        const trigger = match[1];
        const table = isTypst() ? TYPST_SNIPPETS : LATEX_SNIPPETS;
        if (!Object.prototype.hasOwnProperty.call(table, trigger)) return false;

        const template = table[trigger];
        const indent = (lineBefore.match(/^(\s*)/) || ['', ''])[1];
        const expandedRaw = template.replace(/\n/g, '\n' + indent);
        const markerIdx = expandedRaw.indexOf('$0');
        const expanded = markerIdx !== -1
            ? expandedRaw.slice(0, markerIdx) + expandedRaw.slice(markerIdx + 2)
            : expandedRaw;
        const start = pos - trigger.length;
        const cursorPos = markerIdx !== -1 ? start + markerIdx : start + expanded.length;

        if (e && typeof e.preventDefault === 'function') e.preventDefault();
        applyTextEdit(editor, start, pos, expanded, cursorPos, cursorPos);
        return true;
    }

    function handleAutoPairKey(editor, e) {
        if (!editor || !e || !isFeatureEnabled('enable_snippets_autopair')) return false;
        if (e.ctrlKey || e.altKey || e.metaKey) return false;

        const val = editor.value;
        const start = editor.selectionStart;
        const end = editor.selectionEnd;

        // Backspace deletes matching empty pair: (), [], {}, "", $$
        if (e.key === 'Backspace' && start === end && start > 0 && start < val.length) {
            const prevCh = val.charAt(start - 1);
            const nextCh = val.charAt(start);
            if (AUTO_PAIRS[prevCh] && AUTO_PAIRS[prevCh] === nextCh && !isEscapedAt(val, start - 1)) {
                e.preventDefault();
                applyTextEdit(editor, start - 1, start + 1, '', start - 1, start - 1);
                return true;
            }
            return false;
        }

        const key = e.key;
        if (!key || key.length !== 1) return false;

        const isOpen = Object.prototype.hasOwnProperty.call(AUTO_PAIRS, key);
        const isClose = CLOSE_CHARS.has(key);
        if (!isOpen && !isClose) return false;

        // Skip over closing delimiter if next char matches (when collapsed)
        if (isClose && start === end && val.charAt(start) === key && !isEscapedAt(val, start)) {
            e.preventDefault();
            editor.selectionStart = editor.selectionEnd = start + 1;
            return true;
        }

        if (!isOpen) return false;

        // Do not auto-pair escaped delimiters like \{ or \$ or \"
        if (isEscapedAt(val, start)) return false;

        const closeChar = AUTO_PAIRS[key];

        // Wrap selection when typing an opening delimiter
        if (start !== end) {
            e.preventDefault();
            const selected = val.substring(start, end);
            applyTextEdit(editor, start, end, key + selected + closeChar, start + 1, end + 1);
            return true;
        }

        // Insert pair when collapsed
        e.preventDefault();
        applyTextEdit(editor, start, end, key + closeChar, start + 1, start + 1);
        return true;
    }

    /* ----------------------------------------------------------------------
       2. CLIPBOARD IMAGE PASTE (Ctrl+V -> /api/project/upload_base64)
       ---------------------------------------------------------------------- */
    function formatTimestampCompact(d) {
        const pad = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    }

    function extensionFromMime(mime) {
        const m = String(mime || '').toLowerCase();
        if (m.includes('jpeg') || m.includes('jpg')) return 'jpg';
        if (m.includes('webp')) return 'webp';
        if (m.includes('gif')) return 'gif';
        if (m.includes('bmp')) return 'bmp';
        return 'png';
    }

    function readBlobAsDataURL(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(reader.error || new Error('Failed to read clipboard image'));
            reader.readAsDataURL(blob);
        });
    }

    async function refreshProjectFileListAfterUpload(savedFilename) {
        try {
            if (Array.isArray(global.projectFilesList)) {
                const exists = global.projectFilesList.some((f) => {
                    const p = typeof f === 'string' ? f : (f && (f.path || f.name));
                    return p === savedFilename;
                });
                if (!exists) {
                    global.projectFilesList.push(savedFilename);
                }
                if (typeof global.renderFileTree === 'function') {
                    global.renderFileTree(global.projectFilesList);
                }
            }
            if (typeof global.refreshGalleryModal === 'function') {
                global.refreshGalleryModal();
            }
        } catch (err) {
            console.warn('Could not refresh file tree after image paste:', err);
        }
    }

    async function handleClipboardPaste(e) {
        if (!isFeatureEnabled('enable_clipboard_images')) return;
        const editor = getEditorEl();
        if (!editor) return;

        const items = e.clipboardData && e.clipboardData.items;
        if (!items || items.length === 0) return;

        let imageBlob = null;
        let imageMime = 'image/png';
        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            if (item && item.type && item.type.startsWith('image/')) {
                const blob = item.getAsFile();
                if (blob) {
                    imageBlob = blob;
                    imageMime = item.type;
                    break;
                }
            }
        }
        if (!imageBlob) return;

        e.preventDefault();
        const ext = extensionFromMime(imageMime);
        const filename = `img/captura_${formatTimestampCompact(new Date())}.${ext}`;
        const proj = getCurrentProject();

        try {
            toast(isEn() ? 'Uploading pasted image...' : 'Subiendo imagen del portapapeles...', 'info');
            const dataUrl = await readBlobAsDataURL(imageBlob);
            const res = await fetch('/api/project/upload_base64', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    project: proj,
                    filename: filename,
                    data: dataUrl
                })
            });
            const payload = await res.json();
            if (!res.ok || !payload.success) {
                throw new Error(payload.error || payload.message || `HTTP ${res.status}`);
            }

            const savedPath = payload.filename || filename;
            const snippet = isTypst()
                ? `#image("${savedPath}", width: 75%)`
                : `\\includegraphics[width=0.75\\textwidth]{${savedPath}}`;

            if (!isTypst() && typeof global.ensureGraphicxPackage === 'function') {
                const beforeLen = editor.value.length;
                const selStart = editor.selectionStart;
                const selEnd = editor.selectionEnd;
                global.ensureGraphicxPackage();
                const delta = editor.value.length - beforeLen;
                applyTextEdit(editor, selStart + delta, selEnd + delta, snippet, selStart + delta + snippet.length);
            } else {
                const selStart = editor.selectionStart;
                const selEnd = editor.selectionEnd;
                applyTextEdit(editor, selStart, selEnd, snippet, selStart + snippet.length);
            }

            editor.focus();
            await refreshProjectFileListAfterUpload(savedPath);
            toast(isEn() ? `Image saved: ${savedPath}` : `Imagen guardada: ${savedPath}`, 'success');
        } catch (err) {
            console.error('Clipboard image upload error:', err);
            toast(
                (isEn() ? 'Failed to upload image: ' : 'Error al subir imagen: ') + (err && err.message ? err.message : String(err)),
                'error'
            );
        }
    }

    function bindPasteListener() {
        const editor = getEditorEl();
        if (!editor || pasteBoundEditor === editor) return;
        editor.addEventListener('paste', handleClipboardPaste);
        pasteBoundEditor = editor;
    }

    /* ----------------------------------------------------------------------
       3. GLOBAL PROJECT SEARCH MODAL (Ctrl+Shift+F)
       ---------------------------------------------------------------------- */
    function ensureGlobalSearchDOM() {
        if (gsOverlay) return;

        gsOverlay = document.createElement('div');
        gsOverlay.id = 'natexGlobalSearchModal';
        gsOverlay.className = 'nx-pro-overlay hidden';
        gsOverlay.setAttribute('role', 'dialog');
        gsOverlay.setAttribute('aria-modal', 'true');
        gsOverlay.setAttribute('aria-label', isEn() ? 'Global Project Search' : 'Búsqueda Global del Proyecto');

        gsOverlay.innerHTML = `
            <div class="nx-pro-dialog nx-gs-dialog">
                <div class="nx-pro-input-row">
                    <span class="nx-pro-input-icon">${icon('search', 16)}</span>
                    <input type="text" id="nxGlobalSearchInput" class="nx-pro-input" placeholder="${isEn() ? 'Search across all project files...' : 'Buscar en todos los archivos del proyecto...'}" autocomplete="off" spellcheck="false" />
                    <button type="button" id="nxGlobalSearchCase" class="nx-pro-tool-btn" title="${isEn() ? 'Match case (Aa)' : 'Distinguir mayúsculas/minúsculas (Aa)'}">Aa</button>
                    <button type="button" id="nxGlobalSearchClose" class="nx-pro-close-btn" title="${isEn() ? 'Close (Esc)' : 'Cerrar (Esc)'}">${icon('close', 16)}</button>
                </div>
                <div class="nx-pro-meta">
                    <span id="nxGlobalSearchMeta">${isEn() ? 'Type to search project files' : 'Escribe para buscar en el proyecto'}</span>
                    <span class="nx-pro-kbd-hint" id="nxGlobalSearchHints">
                        <span><kbd class="nx-pro-kbd">Enter</kbd> ${isEn() ? 'Open' : 'Abrir'}</span>
                        <span><kbd class="nx-pro-kbd">Esc</kbd> ${isEn() ? 'Close' : 'Cerrar'}</span>
                    </span>
                </div>
                <div id="nxGlobalSearchResults" class="nx-pro-results"></div>
                <div id="nxGlobalSearchFooter" class="nx-gs-footer-note hidden"></div>
            </div>
        `;

        document.body.appendChild(gsOverlay);
        gsInput = document.getElementById('nxGlobalSearchInput');
        gsCaseBtn = document.getElementById('nxGlobalSearchCase');
        gsResultsEl = document.getElementById('nxGlobalSearchResults');
        gsMetaEl = document.getElementById('nxGlobalSearchMeta');
        gsFooterEl = document.getElementById('nxGlobalSearchFooter');

        gsOverlay.addEventListener('mousedown', (e) => {
            if (e.target === gsOverlay) closeGlobalSearchModal();
        });

        document.getElementById('nxGlobalSearchClose').onclick = () => closeGlobalSearchModal();

        gsCaseBtn.onclick = () => {
            gsCaseSensitive = !gsCaseSensitive;
            gsCaseBtn.classList.toggle('active', gsCaseSensitive);
            runGlobalSearchNow();
            gsInput.focus();
        };

        gsInput.addEventListener('input', () => {
            clearTimeout(gsDebounceTimer);
            gsDebounceTimer = setTimeout(runGlobalSearchNow, 180);
        });

        gsInput.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                closeGlobalSearchModal();
                return;
            }
            if (e.key === 'ArrowDown' && gsFlatItems.length > 0) {
                e.preventDefault();
                gsSelectedIdx = (gsSelectedIdx + 1) % gsFlatItems.length;
                updateGlobalSearchSelection();
                return;
            }
            if (e.key === 'ArrowUp' && gsFlatItems.length > 0) {
                e.preventDefault();
                gsSelectedIdx = (gsSelectedIdx - 1 + gsFlatItems.length) % gsFlatItems.length;
                updateGlobalSearchSelection();
                return;
            }
            if (e.key === 'Enter' && gsSelectedIdx >= 0 && gsFlatItems[gsSelectedIdx]) {
                e.preventDefault();
                openGlobalSearchMatch(gsFlatItems[gsSelectedIdx]);
            }
        });
    }

    function updateGlobalSearchSelection() {
        if (!gsResultsEl) return;
        const rows = gsResultsEl.querySelectorAll('.nx-gs-match-row');
        rows.forEach((row, idx) => {
            const active = idx === gsSelectedIdx;
            row.classList.toggle('active', active);
            if (active) row.scrollIntoView({ block: 'nearest' });
        });
    }

    function highlightSubstringHtml(text, query, caseSensitive) {
        const src = String(text || '');
        if (!query) return escHtml(src);
        const hay = caseSensitive ? src : src.toLowerCase();
        const needle = caseSensitive ? query : query.toLowerCase();
        if (!needle) return escHtml(src);

        let out = '';
        let pos = 0;
        let idx;
        while ((idx = hay.indexOf(needle, pos)) !== -1) {
            out += escHtml(src.slice(pos, idx));
            out += `<mark class="nx-gs-hl">${escHtml(src.slice(idx, idx + needle.length))}</mark>`;
            pos = idx + needle.length;
        }
        out += escHtml(src.slice(pos));
        return out;
    }

    function normalizeSearchResponse(data) {
        // Supports { matches: [{ file, line, text }] }, { results: [...] }, or { files: [{ file, matches: [...] }] }
        const flat = [];
        if (!data) return flat;

        const list = Array.isArray(data.matches)
            ? data.matches
            : (Array.isArray(data.results) ? data.results : (Array.isArray(data.files) ? data.files : []));

        list.forEach((entry) => {
            if (!entry) return;
            if (Array.isArray(entry.matches)) {
                const file = entry.file || entry.path || '';
                entry.matches.forEach((m) => {
                    if (!m) return;
                    flat.push({
                        file: m.file || file,
                        line: Number(m.line) || 1,
                        text: m.text !== undefined ? String(m.text) : (m.preview !== undefined ? String(m.preview) : (m.snippet || ''))
                    });
                });
            } else {
                flat.push({
                    file: entry.file || entry.path || '',
                    line: Number(entry.line) || 1,
                    text: entry.text !== undefined ? String(entry.text) : (entry.preview !== undefined ? String(entry.preview) : (entry.snippet || ''))
                });
            }
        });
        return flat;
    }

    function searchOpenBufferFallback(query, caseSensitive) {
        const editor = getEditorEl();
        if (!editor || !query) return [];
        const lines = (editor.value || '').split('\n');
        const needle = caseSensitive ? query : query.toLowerCase();
        const file = getCurrentFile();
        const matches = [];
        for (let i = 0; i < lines.length; i++) {
            const hay = caseSensitive ? lines[i] : lines[i].toLowerCase();
            if (hay.includes(needle)) {
                matches.push({ file, line: i + 1, text: lines[i] });
                if (matches.length >= 200) break;
            }
        }
        return matches;
    }

    function renderGlobalSearchResults(matches, query, noteText) {
        gsFlatItems = [];
        gsSelectedIdx = -1;
        if (!gsResultsEl) return;

        if (gsFooterEl) {
            if (noteText) {
                gsFooterEl.innerHTML = `${icon('info', 12)} <span>${escHtml(noteText)}</span>`;
                gsFooterEl.classList.remove('hidden');
            } else {
                gsFooterEl.classList.add('hidden');
            }
        }

        if (!query) {
            gsMetaEl.textContent = isEn() ? 'Type to search project files' : 'Escribe para buscar en el proyecto';
            gsResultsEl.innerHTML = `<div class="nx-pro-empty">${icon('search', 26)}<span>${isEn() ? 'Search across .tex, .typ, .bib and source files in your project.' : 'Busca en todos los archivos .tex, .typ, .bib y fuentes del proyecto.'}</span></div>`;
            return;
        }

        if (matches.length === 0) {
            gsMetaEl.textContent = isEn() ? '0 matches' : '0 coincidencias';
            const safeQ = escHtml(query);
            gsResultsEl.innerHTML = `<div class="nx-pro-empty">${icon('search', 24)}<span>${isEn() ? `No matches found for "${safeQ}".` : `Sin coincidencias para "${safeQ}".`}</span></div>`;
            return;
        }

        // Group by file
        const groups = new Map();
        matches.forEach((m) => {
            const file = m.file || getCurrentFile();
            if (!groups.has(file)) groups.set(file, []);
            groups.get(file).push(m);
        });

        gsMetaEl.textContent = isEn()
            ? `${matches.length} ${matches.length === 1 ? 'match' : 'matches'} in ${groups.size} ${groups.size === 1 ? 'file' : 'files'}`
            : `${matches.length} ${matches.length === 1 ? 'coincidencia' : 'coincidencias'} en ${groups.size} ${groups.size === 1 ? 'archivo' : 'archivos'}`;

        let html = '';
        groups.forEach((items, file) => {
            const fileIcon = typeof global.getFileIconName === 'function' ? global.getFileIconName(file) : 'fileText';
            html += `<div class="nx-gs-file-group">`;
            html += `<div class="nx-gs-file-header"><span class="nx-gs-file-name">${icon(fileIcon, 13)}<span>${escHtml(file)}</span></span><span class="nx-gs-file-count">${items.length}</span></div>`;
            items.forEach((m) => {
                const flatIdx = gsFlatItems.length;
                gsFlatItems.push(m);
                const activeCls = flatIdx === 0 ? ' active' : '';
                html += `<button type="button" class="nx-gs-match-row${activeCls}" data-gs-idx="${flatIdx}">`;
                html += `<span class="nx-gs-line-num">${m.line}</span>`;
                html += `<span class="nx-gs-snippet">${highlightSubstringHtml(m.text, query, gsCaseSensitive)}</span>`;
                html += `</button>`;
            });
            html += `</div>`;
        });

        gsResultsEl.innerHTML = html;
        gsSelectedIdx = gsFlatItems.length > 0 ? 0 : -1;

        gsResultsEl.querySelectorAll('.nx-gs-match-row').forEach((btn) => {
            btn.onclick = () => {
                const idx = parseInt(btn.getAttribute('data-gs-idx'), 10);
                if (!isNaN(idx) && gsFlatItems[idx]) {
                    openGlobalSearchMatch(gsFlatItems[idx]);
                }
            };
        });
    }

    async function runGlobalSearchNow() {
        if (!gsInput || !gsResultsEl) return;
        const query = gsInput.value.trim();
        const seq = ++gsRequestSeq;

        if (!query) {
            renderGlobalSearchResults([], '', '');
            return;
        }

        gsMetaEl.innerHTML = `<span style="display:inline-flex;align-items:center;gap:6px;">${icon('loader', 12, 'nx-pro-spin')} ${isEn() ? 'Searching...' : 'Buscando...'}</span>`;

        const proj = getCurrentProject();
        const url = `/api/project/search?name=${encodeURIComponent(proj)}&q=${encodeURIComponent(query)}&case=${gsCaseSensitive ? '1' : '0'}`;

        try {
            const res = await fetch(url);
            if (seq !== gsRequestSeq) return;
            if (res.status === 404) {
                const local = searchOpenBufferFallback(query, gsCaseSensitive);
                renderGlobalSearchResults(
                    local,
                    query,
                    isEn()
                        ? 'Project search endpoint not available yet — showing matches in the open file.'
                        : 'El endpoint de búsqueda del proyecto aún no está disponible — mostrando coincidencias en el archivo abierto.'
                );
                return;
            }
            if (!res.ok) {
                throw new Error(`HTTP ${res.status}`);
            }
            const data = await res.json();
            if (seq !== gsRequestSeq) return;
            const matches = normalizeSearchResponse(data);
            renderGlobalSearchResults(matches, query, '');
        } catch (err) {
            if (seq !== gsRequestSeq) return;
            const local = searchOpenBufferFallback(query, gsCaseSensitive);
            renderGlobalSearchResults(
                local,
                query,
                isEn()
                    ? 'Could not reach server search — showing matches in the open file.'
                    : 'No se pudo consultar la búsqueda del servidor — mostrando coincidencias en el archivo abierto.'
            );
        }
    }

    async function openGlobalSearchMatch(match) {
        if (!match) return;
        closeGlobalSearchModal();

        const targetFile = match.file || getCurrentFile();
        const targetLine = Number(match.line) || 1;
        const proj = getCurrentProject();

        try {
            if (document.body.classList.contains('view-home') && typeof global.setView === 'function') {
                global.setView('editor');
            }
            if (targetFile !== getCurrentFile() && typeof global.loadProjectCode === 'function') {
                await global.loadProjectCode(proj, targetFile);
            }
            setTimeout(() => {
                if (typeof global.jumpToLine === 'function') {
                    global.jumpToLine(targetLine);
                } else {
                    const editor = getEditorEl();
                    if (editor) editor.focus();
                }
            }, 60);
        } catch (err) {
            toast(String(err), 'error');
        }
    }

    function openGlobalSearchModal(initialQuery) {
        if (!isFeatureEnabled('enable_global_search')) return;
        closeCommandPalette();
        ensureGlobalSearchDOM();
        refreshEditorProLanguage();

        gsOverlay.classList.remove('hidden');

        const editor = getEditorEl();
        let seed = typeof initialQuery === 'string' ? initialQuery : '';
        if (!seed && editor && editor.selectionStart !== editor.selectionEnd) {
            const sel = editor.value.substring(editor.selectionStart, editor.selectionEnd);
            if (sel && !sel.includes('\n') && sel.length < 100) seed = sel;
        }
        if (seed) gsInput.value = seed;

        gsInput.focus();
        gsInput.select();
        runGlobalSearchNow();
    }

    function closeGlobalSearchModal() {
        if (gsOverlay) gsOverlay.classList.add('hidden');
        clearTimeout(gsDebounceTimer);
    }

    /* ----------------------------------------------------------------------
       4. COMMAND PALETTE (Ctrl+K)
       ---------------------------------------------------------------------- */
    function getAvailableThemes() {
        if (typeof global.getAllThemes === 'function') {
            const res = global.getAllThemes();
            if (Array.isArray(res) && res.length > 0) return res;
        }
        if (Array.isArray(global.NATEX_THEMES)) {
            return global.NATEX_THEMES;
        }
        return [];
    }

    function switchLatexCompiler(compilerId) {
        const sel = document.getElementById('latexCompilerSelect');
        if (sel) {
            sel.value = compilerId;
            sel.dispatchEvent(new Event('change'));
            return;
        }
        global.currentLatexCompiler = compilerId;
        toast(isEn() ? `LaTeX compiler: ${compilerId}` : `Compilador LaTeX: ${compilerId}`, 'info');
    }

    function buildCommandPaletteItems() {
        const en = isEn();
        const items = [];
        const add = (group, label, detail, ic, action, extra) => {
            items.push(Object.assign({
                group,
                label,
                detail: detail || '',
                icon: ic || 'bolt',
                searchText: `${group} ${label} ${detail || ''}`.toLowerCase(),
                action
            }, extra || {}));
        };

        const actGroup = en ? 'Actions' : 'Acciones';
        add(actGroup, en ? 'Compile Document' : 'Compilar Documento', 'Ctrl+S / F5', 'bolt', () => runNatexAction('compile'));
        add(actGroup, en ? 'Toggle Word Wrap' : 'Activar / Desactivar Ajuste de Texto', 'Alt+Z', 'wrap', () => runNatexAction('toggle_wrap'));
        add(actGroup, en ? 'Global Project Search' : 'Búsqueda Global en Proyecto', 'Ctrl+Shift+F', 'search', () => runNatexAction('global_search'));
        add(actGroup, en ? 'Find in Current File' : 'Buscar en Archivo Actual', 'Ctrl+F', 'search', () => runNatexAction('find'));
        add(actGroup, en ? 'Find & Replace' : 'Buscar y Reemplazar', 'Ctrl+H', 'edit', () => runNatexAction('replace'));
        add(actGroup, en ? 'Open Math Keyboard' : 'Abrir Teclado Matemático', 'Alt+M', 'math', () => runNatexAction('math_modal'));
        add(actGroup, en ? 'Open Table Builder' : 'Abrir Editor de Tablas', 'Alt+T', 'table', () => runNatexAction('table_modal'));
        add(actGroup, en ? 'Open Version History' : 'Abrir Historial de Versiones', 'Snapshots', 'history', () => runNatexAction('history'));
        add(actGroup, en ? 'Sync Editor to PDF' : 'Sincronizar Editor con PDF', 'SyncTeX', 'pin', () => runNatexAction('sync_pdf'));
        add(actGroup, en ? 'Pop-out Preview Window' : 'Separar Vista Previa en Ventana', 'Dual monitor', 'sidebar', () => runNatexAction('popout_preview'));
        add(actGroup, en ? 'Toggle Image Gallery' : 'Mostrar / Ocultar Galería de Imágenes', '', 'image', () => runNatexAction('gallery'));
        add(actGroup, en ? 'Open Settings' : 'Abrir Ajustes', '', 'settings', () => runNatexAction('settings'));
        add(actGroup, en ? 'Go Home (Projects Dashboard)' : 'Ir al Inicio (Proyectos)', '', 'home', () => runNatexAction('go_home'));

        // Project files
        const filesGroup = en ? 'Files' : 'Archivos del Proyecto';
        const files = Array.isArray(global.projectFilesList) ? global.projectFilesList : [];
        const seenFiles = new Set();
        files.forEach((f) => {
            if (!f) return;
            if (typeof f === 'object' && f.is_dir) return;
            const rel = typeof f === 'string' ? f : (f.path || f.name || '');
            if (!rel || seenFiles.has(rel)) return;
            seenFiles.add(rel);
            const ext = rel.split('.').pop().toLowerCase();
            if (['png', 'jpg', 'jpeg', 'webp', 'svg', 'pdf'].includes(ext)) return;
            const ic = typeof global.getFileIconName === 'function' ? global.getFileIconName(rel) : 'fileGeneric';
            add(filesGroup, rel, rel === getCurrentFile() ? (en ? 'Open' : 'Abierto') : '', ic, () => {
                if (document.body.classList.contains('view-home') && typeof global.setView === 'function') {
                    global.setView('editor');
                }
                if (typeof global.loadProjectCode === 'function') {
                    global.loadProjectCode(getCurrentProject(), rel);
                }
            });
        });

        // LaTeX compilers
        const compGroup = en ? 'LaTeX Compiler' : 'Compilador LaTeX';
        const currentComp = (typeof global.currentLatexCompiler === 'string' && global.currentLatexCompiler) ? global.currentLatexCompiler : 'auto';
        [
            { id: 'auto', name: 'Auto', desc: en ? 'Smart selection (recommended)' : 'Selección inteligente (recomendado)' },
            { id: 'tectonic', name: 'Tectonic', desc: en ? 'Bundled, fast, auto-downloads packages' : 'Incluido, rápido, descarga paquetes' },
            { id: 'pdflatex', name: 'pdfLaTeX', desc: en ? 'Classic Overleaf engine' : 'Motor clásico compatible con Overleaf' },
            { id: 'xelatex', name: 'XeLaTeX', desc: en ? 'Native Unicode & system fonts' : 'Unicode nativo y fuentes del sistema' },
            { id: 'lualatex', name: 'LuaLaTeX', desc: en ? 'Unicode + Lua scripting' : 'Unicode + scripting en Lua' }
        ].forEach((c) => {
            add(compGroup, `${en ? 'Compiler' : 'Compilador'}: ${c.name}`, c.desc, 'code', () => switchLatexCompiler(c.id), {
                badge: c.id === currentComp ? (en ? 'Active' : 'Activo') : ''
            });
        });

        // Themes (all 21)
        const themeGroup = en ? 'Themes' : 'Temas Visuales';
        const activeTheme = (typeof global.currentTheme === 'string' && global.currentTheme) || document.documentElement.getAttribute('data-theme') || 'fox';
        const themes = getAvailableThemes();
        themes.forEach((t) => {
            if (!t || !t.id) return;
            const name = en ? (t.name_en || t.name_es || t.id) : (t.name_es || t.name_en || t.id);
            const modeLabel = t.mode === 'light' ? (en ? 'Light' : 'Claro') : (en ? 'Dark' : 'Oscuro');
            add(themeGroup, `${en ? 'Theme' : 'Tema'}: ${name}`, modeLabel, 'palette', () => {
                if (typeof global.applyTheme === 'function') {
                    global.applyTheme(t.id);
                } else {
                    document.documentElement.setAttribute('data-theme', t.id);
                    localStorage.setItem('natex_theme', t.id);
                }
                toast((en ? 'Theme applied: ' : 'Tema aplicado: ') + name, 'info');
            }, {
                swatch: t.accent || '',
                badge: t.id === activeTheme ? (en ? 'Active' : 'Activo') : ''
            });
        });

        return items;
    }

    function fuzzyScore(query, target) {
        if (!query) return 1;
        const q = query.toLowerCase();
        const t = target.toLowerCase();
        const subIdx = t.indexOf(q);
        if (subIdx !== -1) {
            return 100 - Math.min(subIdx, 40) + (subIdx === 0 ? 40 : 0);
        }
        let qi = 0;
        let score = 0;
        let consecutive = 0;
        for (let ti = 0; ti < t.length && qi < q.length; ti++) {
            if (t.charCodeAt(ti) === q.charCodeAt(qi)) {
                score += 4 + consecutive * 3;
                if (ti === 0 || t[ti - 1] === ' ' || t[ti - 1] === ':' || t[ti - 1] === '/' || t[ti - 1] === '_') {
                    score += 8;
                }
                consecutive++;
                qi++;
            } else {
                consecutive = 0;
            }
        }
        return qi === q.length ? score : 0;
    }

    function ensureCommandPaletteDOM() {
        if (cpOverlay) return;

        cpOverlay = document.createElement('div');
        cpOverlay.id = 'natexCommandPaletteModal';
        cpOverlay.className = 'nx-pro-overlay hidden';
        cpOverlay.setAttribute('role', 'dialog');
        cpOverlay.setAttribute('aria-modal', 'true');
        cpOverlay.setAttribute('aria-label', isEn() ? 'Command Palette' : 'Paleta de Comandos');

        cpOverlay.innerHTML = `
            <div class="nx-pro-dialog">
                <div class="nx-pro-input-row">
                    <span class="nx-pro-input-icon">${icon('sparkles', 16)}</span>
                    <input type="text" id="nxCommandPaletteInput" class="nx-pro-input" placeholder="${isEn() ? 'Type a command, file, theme, or compiler...' : 'Escribe un comando, archivo, tema o compilador...'}" autocomplete="off" spellcheck="false" />
                    <button type="button" id="nxCommandPaletteClose" class="nx-pro-close-btn" title="${isEn() ? 'Close (Esc)' : 'Cerrar (Esc)'}">${icon('close', 16)}</button>
                </div>
                <div class="nx-pro-meta">
                    <span id="nxCommandPaletteMeta">0 ${isEn() ? 'commands' : 'comandos'}</span>
                    <span class="nx-pro-kbd-hint" id="nxCommandPaletteHints">
                        <span><kbd class="nx-pro-kbd">↑↓</kbd> ${isEn() ? 'Navigate' : 'Navegar'}</span>
                        <span><kbd class="nx-pro-kbd">Enter</kbd> ${isEn() ? 'Run' : 'Ejecutar'}</span>
                        <span><kbd class="nx-pro-kbd">Esc</kbd> ${isEn() ? 'Close' : 'Cerrar'}</span>
                    </span>
                </div>
                <div id="nxCommandPaletteResults" class="nx-pro-results"></div>
            </div>
        `;

        document.body.appendChild(cpOverlay);
        cpInput = document.getElementById('nxCommandPaletteInput');
        cpResultsEl = document.getElementById('nxCommandPaletteResults');
        cpMetaEl = document.getElementById('nxCommandPaletteMeta');

        cpOverlay.addEventListener('mousedown', (e) => {
            if (e.target === cpOverlay) closeCommandPalette();
        });

        document.getElementById('nxCommandPaletteClose').onclick = () => closeCommandPalette();

        cpInput.addEventListener('input', () => renderCommandPaletteList(cpInput.value));
        cpInput.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                closeCommandPalette();
                return;
            }
            if (e.key === 'ArrowDown' && cpFilteredItems.length > 0) {
                e.preventDefault();
                cpSelectedIdx = (cpSelectedIdx + 1) % cpFilteredItems.length;
                updateCommandPaletteSelection();
                return;
            }
            if (e.key === 'ArrowUp' && cpFilteredItems.length > 0) {
                e.preventDefault();
                cpSelectedIdx = (cpSelectedIdx - 1 + cpFilteredItems.length) % cpFilteredItems.length;
                updateCommandPaletteSelection();
                return;
            }
            if (e.key === 'Enter' && cpFilteredItems[cpSelectedIdx]) {
                e.preventDefault();
                const chosen = cpFilteredItems[cpSelectedIdx];
                closeCommandPalette();
                if (typeof chosen.action === 'function') chosen.action();
            }
        });
    }

    function updateCommandPaletteSelection() {
        if (!cpResultsEl) return;
        const rows = cpResultsEl.querySelectorAll('.nx-cp-item');
        rows.forEach((row, idx) => {
            const active = idx === cpSelectedIdx;
            row.classList.toggle('active', active);
            if (active) row.scrollIntoView({ block: 'nearest' });
        });
    }

    function renderCommandPaletteList(rawQuery) {
        if (!cpResultsEl) return;
        const q = String(rawQuery || '').trim();
        let scored = [];

        if (!q) {
            scored = cpAllItems.map((item, idx) => ({ item, score: 1, idx }));
        } else {
            for (let i = 0; i < cpAllItems.length; i++) {
                const item = cpAllItems[i];
                const labelScore = fuzzyScore(q, item.label) * 1.5;
                const fullScore = fuzzyScore(q, item.searchText);
                const best = Math.max(labelScore, fullScore);
                if (best > 0) {
                    scored.push({ item, score: best, idx: i });
                }
            }
            scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
        }

        cpFilteredItems = scored.map((s) => s.item);
        cpSelectedIdx = 0;

        cpMetaEl.textContent = `${cpFilteredItems.length} ${isEn() ? (cpFilteredItems.length === 1 ? 'result' : 'results') : (cpFilteredItems.length === 1 ? 'resultado' : 'resultados')}`;

        if (cpFilteredItems.length === 0) {
            cpResultsEl.innerHTML = `<div class="nx-pro-empty">${icon('search', 24)}<span>${isEn() ? 'No matching commands found.' : 'No se encontraron comandos.'}</span></div>`;
            return;
        }

        let html = '';
        let lastGroup = '';
        cpFilteredItems.forEach((item, idx) => {
            if (!q && item.group !== lastGroup) {
                html += `<div class="nx-cp-group-label">${escHtml(item.group)}</div>`;
                lastGroup = item.group;
            }
            const activeCls = idx === 0 ? ' active' : '';
            const swatchHtml = item.swatch ? `<span class="nx-cp-swatch" style="background:${escHtml(item.swatch)};"></span>` : '';
            const badgeHtml = item.badge ? `<span class="nx-cp-badge">${escHtml(item.badge)}</span>` : '';
            html += `<button type="button" class="nx-cp-item${activeCls}" data-cp-idx="${idx}">`;
            html += `<span class="nx-cp-item-icon">${icon(item.icon, 14)}</span>`;
            html += `<span class="nx-cp-item-body"><span class="nx-cp-item-label">${escHtml(item.label)}</span>${item.detail ? `<span class="nx-cp-item-detail">${escHtml(item.detail)}</span>` : ''}</span>`;
            html += `${swatchHtml}${badgeHtml}`;
            html += `</button>`;
        });

        cpResultsEl.innerHTML = html;
        cpResultsEl.querySelectorAll('.nx-cp-item').forEach((btn) => {
            btn.onclick = () => {
                const idx = parseInt(btn.getAttribute('data-cp-idx'), 10);
                if (!isNaN(idx) && cpFilteredItems[idx]) {
                    const chosen = cpFilteredItems[idx];
                    closeCommandPalette();
                    if (typeof chosen.action === 'function') chosen.action();
                }
            };
        });
    }

    function openCommandPalette() {
        if (!isFeatureEnabled('enable_command_palette')) return;
        closeGlobalSearchModal();
        ensureCommandPaletteDOM();
        refreshEditorProLanguage();

        cpAllItems = buildCommandPaletteItems();
        cpInput.value = '';
        cpOverlay.classList.remove('hidden');
        renderCommandPaletteList('');
        cpInput.focus();
    }

    function refreshEditorProLanguage() {
        const en = isEn();
        if (gsOverlay) {
            gsOverlay.setAttribute('aria-label', en ? 'Global Project Search' : 'Búsqueda Global del Proyecto');
            if (gsInput) gsInput.placeholder = en ? 'Search across all project files...' : 'Buscar en todos los archivos del proyecto...';
            if (gsCaseBtn) gsCaseBtn.title = en ? 'Match case (Aa)' : 'Distinguir mayúsculas/minúsculas (Aa)';
            const gsClose = document.getElementById('nxGlobalSearchClose');
            if (gsClose) gsClose.title = en ? 'Close (Esc)' : 'Cerrar (Esc)';
            const gsHints = document.getElementById('nxGlobalSearchHints');
            if (gsHints) {
                gsHints.innerHTML = `<span><kbd class="nx-pro-kbd">Enter</kbd> ${en ? 'Open' : 'Abrir'}</span><span><kbd class="nx-pro-kbd">Esc</kbd> ${en ? 'Close' : 'Cerrar'}</span>`;
            }
            if (!gsOverlay.classList.contains('hidden')) {
                runGlobalSearchNow();
            }
        }
        if (cpOverlay) {
            cpOverlay.setAttribute('aria-label', en ? 'Command Palette' : 'Paleta de Comandos');
            if (cpInput) cpInput.placeholder = en ? 'Type a command, file, theme, or compiler...' : 'Escribe un comando, archivo, tema o compilador...';
            const cpClose = document.getElementById('nxCommandPaletteClose');
            if (cpClose) cpClose.title = en ? 'Close (Esc)' : 'Cerrar (Esc)';
            const cpHints = document.getElementById('nxCommandPaletteHints');
            if (cpHints) {
                cpHints.innerHTML = `<span><kbd class="nx-pro-kbd">↑↓</kbd> ${en ? 'Navigate' : 'Navegar'}</span><span><kbd class="nx-pro-kbd">Enter</kbd> ${en ? 'Run' : 'Ejecutar'}</span><span><kbd class="nx-pro-kbd">Esc</kbd> ${en ? 'Close' : 'Cerrar'}</span>`;
            }
            if (!cpOverlay.classList.contains('hidden')) {
                cpAllItems = buildCommandPaletteItems();
                renderCommandPaletteList(cpInput ? cpInput.value : '');
            }
        }
    }

    function closeCommandPalette() {
        if (cpOverlay) cpOverlay.classList.add('hidden');
    }

    /* ----------------------------------------------------------------------
       5. CUSTOM KEYBINDINGS RUNTIME DISPATCHER
       ---------------------------------------------------------------------- */
    function formatKeyCombo(e) {
        if (!e) return '';
        const rawKey = e.key || '';
        if (rawKey === 'Control' || rawKey === 'Shift' || rawKey === 'Alt' || rawKey === 'Meta') {
            return '';
        }

        const parts = [];
        if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
        if (e.altKey) parts.push('Alt');
        if (e.shiftKey) parts.push('Shift');

        let keyName = rawKey;
        if (keyName === ' ') {
            keyName = 'Space';
        } else if (e.code && /^Key[A-Z]$/.test(e.code)) {
            keyName = e.code.slice(3);
        } else if (e.code && /^Digit[0-9]$/.test(e.code)) {
            keyName = e.code.slice(5);
        } else if (keyName === ',') {
            keyName = ',';
        } else if (/^f\d{1,2}$/i.test(keyName)) {
            keyName = keyName.toUpperCase();
        } else if (keyName === 'Esc' || keyName === 'Escape') {
            keyName = 'Escape';
        } else if (keyName.length === 1) {
            keyName = keyName.toUpperCase();
        } else {
            keyName = keyName.charAt(0).toUpperCase() + keyName.slice(1);
        }

        parts.push(keyName);
        return parts.join('+');
    }

    function normalizeComboString(combo) {
        if (!combo || typeof combo !== 'string') return '';
        const tokens = combo.split('+').map((t) => t.trim()).filter(Boolean);
        let hasCtrl = false;
        let hasAlt = false;
        let hasShift = false;
        let main = '';
        tokens.forEach((tok) => {
            const low = tok.toLowerCase();
            if (low === 'ctrl' || low === 'control' || low === 'cmd' || low === 'meta' || low === 'super') hasCtrl = true;
            else if (low === 'alt' || low === 'option') hasAlt = true;
            else if (low === 'shift') hasShift = true;
            else if (low === 'space' || low === ' ') main = 'Space';
            else if (low === 'esc' || low === 'escape') main = 'Escape';
            else if (/^f\d{1,2}$/i.test(tok)) main = tok.toUpperCase();
            else if (tok.length === 1) main = tok.toUpperCase();
            else main = tok.charAt(0).toUpperCase() + tok.slice(1);
        });
        if (!main) return '';
        const out = [];
        if (hasCtrl) out.push('Ctrl');
        if (hasAlt) out.push('Alt');
        if (hasShift) out.push('Shift');
        out.push(main);
        return out.join('+');
    }

    function runNatexAction(actionId) {
        switch (actionId) {
            case 'compile':
                if (typeof global.compileDocument === 'function') global.compileDocument();
                return true;
            case 'find':
                if (typeof global.openFindReplaceBar === 'function') global.openFindReplaceBar(false);
                return true;
            case 'replace':
                if (typeof global.openFindReplaceBar === 'function') global.openFindReplaceBar(true);
                return true;
            case 'global_search':
                openGlobalSearchModal();
                return true;
            case 'command_palette':
                openCommandPalette();
                return true;
            case 'math_modal':
                if (typeof global.openMathModal === 'function') global.openMathModal();
                return true;
            case 'table_modal':
                if (typeof global.openTableBuilder === 'function') global.openTableBuilder();
                return true;
            case 'toggle_wrap':
                if (typeof global.setWordWrap === 'function') {
                    const next = typeof global.isWordWrapEnabled === 'boolean'
                        ? !global.isWordWrapEnabled
                        : (localStorage.getItem('natex_word_wrap') === 'false');
                    global.setWordWrap(next, true);
                    toast(
                        next
                            ? (isEn() ? 'Word wrap: ON' : 'Ajuste de texto: ACTIVADO')
                            : (isEn() ? 'Word wrap: OFF' : 'Ajuste de texto: DESACTIVADO'),
                        'info'
                    );
                }
                return true;
            case 'sync_pdf':
                if (typeof global.syncEditorToPdf === 'function') global.syncEditorToPdf();
                return true;
            case 'history':
                if (typeof global.openVersionHistoryModal === 'function') global.openVersionHistoryModal();
                return true;
            case 'settings':
                if (typeof global.openSettingsModal === 'function') global.openSettingsModal('config');
                return true;
            case 'go_home':
                if (typeof global.setView === 'function') global.setView('home');
                return true;
            case 'popout_preview':
                if (typeof global.detachPreviewWindow === 'function') global.detachPreviewWindow();
                return true;
            case 'gallery': {
                const gal = document.getElementById('gallerySidebar');
                if (gal) {
                    gal.classList.toggle('collapsed');
                } else {
                    const btn = document.getElementById('btnToggleGallery');
                    if (btn) btn.click();
                }
                return true;
            }
            default:
                return false;
        }
    }

    function isUnrelatedInputTarget(target) {
        if (!target || typeof target !== 'object') return false;
        const el = target instanceof Element ? target : target.parentElement;
        if (!el) return false;
        const tag = (el.tagName || '').toUpperCase();
        if (tag === 'INPUT' || tag === 'SELECT') return true;
        if (tag === 'TEXTAREA' && el.id !== 'codeEditor') return true;
        if (el.isContentEditable) return true;
        if (typeof el.closest === 'function' && el.closest('[contenteditable="true"], [contenteditable=""]')) return true;
        return false;
    }

    function handleGlobalKeydownCapture(e) {
        if (global.__natexRecordingShortcut) return;

        const combo = formatKeyCombo(e);
        if (!combo) return;

        // Guard against hijacking typing inside modal inputs / other textareas / selects / contenteditable
        const isModalSafe = e.key === 'Escape' || combo === 'Escape';
        if (!isModalSafe && isUnrelatedInputTarget(e.target)) {
            return;
        }

        // 1. Custom keybindings always take precedence
        const customMap = (global.natexFeaturePrefs && global.natexFeaturePrefs.custom_keybindings) || {};
        if (customMap && typeof customMap === 'object') {
            for (const actionId of Object.keys(customMap)) {
                const bound = normalizeComboString(customMap[actionId]);
                if (bound && bound === combo) {
                    e.preventDefault();
                    e.stopPropagation();
                    runNatexAction(actionId);
                    return;
                }
            }
        }

        // 2. Built-in Editor Pro shortcuts (unless rebound to a different combo)
        if (combo === 'Ctrl+K' && !normalizeComboString(customMap.command_palette)) {
            if (isFeatureEnabled('enable_command_palette')) {
                e.preventDefault();
                e.stopPropagation();
                openCommandPalette();
            }
            return;
        }

        if (combo === 'Ctrl+Shift+F' && !normalizeComboString(customMap.global_search)) {
            if (isFeatureEnabled('enable_global_search')) {
                e.preventDefault();
                e.stopPropagation();
                openGlobalSearchModal();
            }
            return;
        }
    }

    /* ----------------------------------------------------------------------
       INITIALIZATION & PUBLIC EXPORTS
       ---------------------------------------------------------------------- */
    function initEditorPro() {
        if (initialized) {
            bindPasteListener();
            return;
        }
        initialized = true;
        bindPasteListener();
        window.addEventListener('keydown', handleGlobalKeydownCapture, true);
    }

    global.NaTexEditorPro = {
        init: initEditorPro,
        tryExpandSnippet,
        handleAutoPairKey,
        insertTextUndoSafe,
        openGlobalSearchModal,
        closeGlobalSearchModal,
        openCommandPalette,
        closeCommandPalette,
        refreshLanguage: refreshEditorProLanguage,
        formatKeyCombo,
        normalizeComboString,
        runNatexAction
    };

    global.natexInsertTextUndoSafe = insertTextUndoSafe;
    global.initEditorPro = initEditorPro;
    global.openGlobalSearchModal = openGlobalSearchModal;
    global.openCommandPalette = openCommandPalette;
    global.refreshEditorProLanguage = refreshEditorProLanguage;
    global.formatKeyCombo = formatKeyCombo;
    global.runNatexAction = runNatexAction;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initEditorPro);
    } else {
        initEditorPro();
    }
})(typeof window !== 'undefined' ? window : globalThis);
