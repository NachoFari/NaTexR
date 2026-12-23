/* =========================================================================
   NaTexR — Global Custom Context Menu (WebView2 Native Menu Replacement)
   Replaces the default WebView2 right-click menu everywhere in the app
   with themed NaTexR menus reusing .nx-context-menu styles from components.css.
   Zero raw emojis — uses window.natexIcon(name, size, cls) everywhere.
   ========================================================================= */
(function (global) {
    'use strict';

    const MENU_ID = 'globalContextMenu';
    const SPECIALIZED_SELECTOR = '.project-row, .file-tree-item, .file-tree-folder, .file-node-row, .folder-node-row';
    const EDITABLE_INPUT_TYPES = new Set(['text', 'search', 'url', 'email', 'password', 'number']);
    const VIEWPORT_MARGIN = 8;

    let menuEl = null;
    let initialized = false;

    function isEn() {
        return typeof global.currentLanguage !== 'undefined' && global.currentLanguage === 'en';
    }

    function icon(name, size, cls) {
        return typeof global.natexIcon === 'function' ? global.natexIcon(name, size || 14, cls || '') : '';
    }

    function escHtml(str) {
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function getActiveShortcut(actionId, fallback) {
        if (typeof global.natexGetActiveKeybinding === 'function') {
            const bound = global.natexGetActiveKeybinding(actionId);
            if (typeof bound === 'string' && bound.trim()) return bound.trim();
        }
        const customMap = global.natexFeaturePrefs && global.natexFeaturePrefs.custom_keybindings;
        if (customMap && typeof customMap[actionId] === 'string' && customMap[actionId].trim()) {
            return customMap[actionId].trim();
        }
        return fallback;
    }

    function isTypst() {
        return typeof global.isTypstProject === 'function' && global.isTypstProject();
    }

    function getTargetElement(target) {
        if (!target) return null;
        if (target instanceof Element) return target;
        return target.parentElement || null;
    }

    function isEditableInput(el) {
        if (!el || el.tagName !== 'INPUT') return false;
        const type = (el.getAttribute('type') || 'text').toLowerCase();
        return EDITABLE_INPUT_TYPES.has(type);
    }

    function isOtherTextarea(el) {
        return Boolean(el && el.tagName === 'TEXTAREA' && el.id !== 'codeEditor');
    }

    function getSelectionSnapshot(el) {
        let start = null;
        let end = null;
        let hasRangeAccess = false;
        let selectedText = '';

        try {
            if (typeof el.selectionStart === 'number' && typeof el.selectionEnd === 'number') {
                start = el.selectionStart;
                end = el.selectionEnd;
                hasRangeAccess = true;
                selectedText = el.value.slice(start, end);
            }
        } catch (_) {
            hasRangeAccess = false;
        }

        if (!hasRangeAccess) {
            try {
                const winSel = global.getSelection ? global.getSelection() : null;
                selectedText = winSel ? winSel.toString() : '';
            } catch (_) {
                selectedText = '';
            }
        }

        return {
            start,
            end,
            hasRangeAccess,
            selectedText,
            hasSelection: selectedText.length > 0 || (hasRangeAccess && end > start)
        };
    }

    function notifyCodeEditorChanged(editor) {
        if (!editor) return;
        editor.dispatchEvent(new Event('input', { bubbles: true }));
        if (typeof global.updateLineNumbers === 'function') global.updateLineNumbers();
        if (typeof global.triggerAutoSave === 'function') global.triggerAutoSave();
        if (typeof global.triggerLivePreviewCompile === 'function') global.triggerLivePreviewCompile();
    }

    function notifyInputChanged(el) {
        if (!el) return;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function restoreFocusAndSelection(el, start, end) {
        if (!el || el.disabled) return;
        try {
            el.focus({ preventScroll: true });
        } catch (_) {
            try { el.focus(); } catch (__) {}
        }
        if (typeof start === 'number' && typeof end === 'number') {
            try {
                el.setSelectionRange(start, end);
            } catch (_) {}
        }
    }

    function applyReplacement(el, snap, replacement, isCodeEditor) {
        if (!el || el.disabled || el.readOnly) return false;

        if (snap && snap.hasRangeAccess && typeof snap.start === 'number' && typeof snap.end === 'number') {
            restoreFocusAndSelection(el, snap.start, snap.end);
            let inserted = false;
            try {
                inserted = document.execCommand('insertText', false, replacement);
            } catch (_) {
                inserted = false;
            }
            if (!inserted) {
                const val = el.value;
                el.value = val.slice(0, snap.start) + replacement + val.slice(snap.end);
                const caret = snap.start + replacement.length;
                try { el.setSelectionRange(caret, caret); } catch (_) {}
                if (isCodeEditor) {
                    notifyCodeEditorChanged(el);
                } else {
                    notifyInputChanged(el);
                }
            } else if (isCodeEditor && typeof global.updateLineNumbers === 'function') {
                global.updateLineNumbers();
            }
            return true;
        }

        // Fallback for input types that disallow selectionStart/setSelectionRange (e.g. number, email)
        try { el.focus({ preventScroll: true }); } catch (_) {}
        try {
            if (document.execCommand('insertText', false, replacement)) {
                if (isCodeEditor) notifyCodeEditorChanged(el);
                return true;
            }
        } catch (_) {}

        el.value = replacement;
        if (isCodeEditor) {
            notifyCodeEditorChanged(el);
        } else {
            notifyInputChanged(el);
        }
        return true;
    }

    async function copySelectionToClipboard(el, snap) {
        const text = snap ? snap.selectedText : '';
        if (text && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            try {
                await navigator.clipboard.writeText(text);
                return true;
            } catch (_) {}
        }
        if (snap && snap.hasRangeAccess) {
            restoreFocusAndSelection(el, snap.start, snap.end);
        }
        try {
            return document.execCommand('copy');
        } catch (_) {
            return false;
        }
    }

    async function cutSelection(el, snap, isCodeEditor) {
        if (!el || el.disabled || el.readOnly) return;
        const hasSel = snap && snap.hasSelection;
        if (!hasSel) return;

        let copied = false;
        if (snap.selectedText && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            try {
                await navigator.clipboard.writeText(snap.selectedText);
                copied = true;
            } catch (_) {
                copied = false;
            }
        }

        if (copied) {
            applyReplacement(el, snap, '', isCodeEditor);
            return;
        }

        if (snap.hasRangeAccess) {
            restoreFocusAndSelection(el, snap.start, snap.end);
        }
        try {
            const ok = document.execCommand('cut');
            if (ok && isCodeEditor) {
                notifyCodeEditorChanged(el);
            } else if (ok) {
                notifyInputChanged(el);
            }
        } catch (_) {}
    }

    async function pasteIntoElement(el, snap, isCodeEditor) {
        if (!el || el.disabled || el.readOnly) return;

        if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
            try {
                const text = await navigator.clipboard.readText();
                if (typeof text === 'string') {
                    applyReplacement(el, snap, text, isCodeEditor);
                    return;
                }
            } catch (_) {}
        }

        if (snap && snap.hasRangeAccess) {
            restoreFocusAndSelection(el, snap.start, snap.end);
        }
        try {
            const ok = document.execCommand('paste');
            if (ok) {
                if (isCodeEditor) {
                    notifyCodeEditorChanged(el);
                } else {
                    notifyInputChanged(el);
                }
            }
        } catch (_) {}
    }

    function selectAllInElement(el) {
        if (!el || el.disabled) return;
        try {
            el.focus({ preventScroll: true });
        } catch (_) {
            try { el.focus(); } catch (__) {}
        }
        try {
            el.select();
        } catch (_) {
            try {
                el.setSelectionRange(0, el.value.length);
            } catch (__) {}
        }
    }

    function toggleCommentInEditor(editor, snap) {
        if (!editor || editor.disabled || editor.readOnly) return;
        const val = editor.value;
        const start = (snap && typeof snap.start === 'number') ? snap.start : editor.selectionStart;
        const end = (snap && typeof snap.end === 'number') ? snap.end : editor.selectionEnd;

        const lineStart = val.lastIndexOf('\n', Math.max(0, start) - 1) + 1;
        let lineEnd = val.indexOf('\n', end);
        if (lineEnd === -1) lineEnd = val.length;

        const typst = isTypst();
        const prefix = typst ? '//' : '%';
        const prefixRegex = typst ? /^(\s*)\/\/\s?/ : /^(\s*)%\s?/;

        const block = val.substring(lineStart, lineEnd);
        const lines = block.split('\n');
        const allCommented = lines.length > 0 && lines.every((l) => l.trim().startsWith(prefix));
        const toggled = lines.map((l) => {
            if (allCommented) {
                return l.replace(prefixRegex, '$1');
            }
            return prefix + ' ' + l;
        }).join('\n');

        restoreFocusAndSelection(editor, lineStart, lineEnd);
        let replaced = false;
        try {
            replaced = document.execCommand('insertText', false, toggled);
        } catch (_) {
            replaced = false;
        }
        if (!replaced) {
            editor.value = val.substring(0, lineStart) + toggled + val.substring(lineEnd);
            notifyCodeEditorChanged(editor);
        } else {
            if (typeof global.updateLineNumbers === 'function') global.updateLineNumbers();
            if (typeof global.triggerAutoSave === 'function') global.triggerAutoSave();
            if (typeof global.triggerLivePreviewCompile === 'function') global.triggerLivePreviewCompile();
        }
        try {
            editor.setSelectionRange(lineStart, lineStart + toggled.length);
        } catch (_) {}
    }

    function closeOtherContextMenus() {
        const dashMenu = document.getElementById('dashboardContextMenu');
        if (dashMenu) dashMenu.classList.add('hidden');
        const fileMenu = document.getElementById('activeFileContextMenu');
        if (fileMenu && fileMenu.parentNode) fileMenu.parentNode.removeChild(fileMenu);
    }

    function closeGlobalContextMenu() {
        if (menuEl) {
            menuEl.classList.add('hidden');
            menuEl.innerHTML = '';
        }
    }

    function ensureMenuElement() {
        if (menuEl && document.body.contains(menuEl)) return menuEl;
        const existing = document.getElementById(MENU_ID);
        if (existing) {
            menuEl = existing;
            return menuEl;
        }
        const el = document.createElement('div');
        el.id = MENU_ID;
        el.className = 'nx-context-menu hidden';
        el.setAttribute('role', 'menu');
        document.body.appendChild(el);
        menuEl = el;
        return menuEl;
    }

    function buildMenuDom(headerText, items) {
        const menu = ensureMenuElement();
        menu.innerHTML = '';

        if (headerText) {
            const header = document.createElement('div');
            header.className = 'nx-ctx-header';
            header.textContent = headerText;
            menu.appendChild(header);
        }

        for (const item of items) {
            if (item.divider) {
                const div = document.createElement('div');
                div.className = 'nx-ctx-divider';
                div.setAttribute('role', 'separator');
                menu.appendChild(div);
                continue;
            }

            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'nx-ctx-item';
            btn.setAttribute('role', 'menuitem');

            if (item.disabled) {
                btn.disabled = true;
                btn.setAttribute('aria-disabled', 'true');
                btn.style.opacity = '0.42';
                btn.style.cursor = 'not-allowed';
                btn.style.pointerEvents = 'none';
            }

            const iconHtml = item.icon ? icon(item.icon, 14) : '';
            const shortcutHtml = item.shortcut
                ? `<kbd style="margin-left:auto; padding-left:16px; opacity:0.6; font-size:11px; font-family:inherit; white-space:nowrap;">${escHtml(item.shortcut)}</kbd>`
                : '';

            btn.innerHTML = `${iconHtml}<span>${escHtml(item.label)}</span>${shortcutHtml}`;

            // Keep focus on the active editor/input when clicking menu items
            btn.addEventListener('mousedown', (ev) => {
                ev.preventDefault();
            });

            btn.addEventListener('click', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                if (item.disabled) return;
                closeGlobalContextMenu();
                if (typeof item.action === 'function') {
                    item.action();
                }
            });

            menu.appendChild(btn);
        }

        return menu;
    }

    function showMenuAt(x, y, headerText, items) {
        closeOtherContextMenus();
        const menu = buildMenuDom(headerText, items);

        menu.style.visibility = 'hidden';
        menu.style.left = '0px';
        menu.style.top = '0px';
        menu.classList.remove('hidden');

        const rect = menu.getBoundingClientRect();
        const maxLeft = Math.max(VIEWPORT_MARGIN, global.innerWidth - rect.width - VIEWPORT_MARGIN);
        const maxTop = Math.max(VIEWPORT_MARGIN, global.innerHeight - rect.height - VIEWPORT_MARGIN);
        const clampedLeft = Math.max(VIEWPORT_MARGIN, Math.min(x, maxLeft));
        const clampedTop = Math.max(VIEWPORT_MARGIN, Math.min(y, maxTop));

        menu.style.left = `${clampedLeft}px`;
        menu.style.top = `${clampedTop}px`;
        menu.style.visibility = '';
    }

    function openEditorContextMenu(editor, x, y) {
        const en = isEn();
        const typst = isTypst();
        const snap = getSelectionSnapshot(editor);
        const isReadOnly = Boolean(editor.readOnly);
        const hasSel = snap.hasSelection;

        const items = [
            {
                icon: 'eraser',
                label: en ? 'Cut' : 'Cortar',
                shortcut: 'Ctrl+X',
                disabled: !hasSel || isReadOnly,
                action: () => cutSelection(editor, snap, true)
            },
            {
                icon: 'copy',
                label: en ? 'Copy' : 'Copiar',
                shortcut: 'Ctrl+C',
                disabled: !hasSel,
                action: () => copySelectionToClipboard(editor, snap)
            },
            {
                icon: 'clipboard',
                label: en ? 'Paste' : 'Pegar',
                shortcut: 'Ctrl+V',
                disabled: isReadOnly,
                action: () => pasteIntoElement(editor, snap, true)
            },
            {
                icon: 'layers',
                label: en ? 'Select All' : 'Seleccionar todo',
                shortcut: 'Ctrl+A',
                action: () => selectAllInElement(editor)
            },
            { divider: true },
            {
                icon: 'code',
                label: en ? 'Toggle Comment' : 'Comentar / Descomentar',
                shortcut: 'Ctrl+/',
                disabled: isReadOnly,
                action: () => toggleCommentInEditor(editor, snap)
            },
            {
                icon: 'search',
                label: en ? 'Find in File' : 'Buscar en archivo',
                shortcut: getActiveShortcut('find', 'Ctrl+F'),
                action: () => {
                    if (typeof global.openFindReplaceBar === 'function') {
                        global.openFindReplaceBar(false);
                    }
                }
            },
            {
                icon: 'folderOpen',
                label: en ? 'Search in Project' : 'Buscar en proyecto',
                shortcut: getActiveShortcut('global_search', 'Ctrl+Shift+F'),
                action: () => {
                    if (typeof global.openGlobalSearchModal === 'function') {
                        global.openGlobalSearchModal();
                    }
                }
            },
            {
                icon: 'sparkles',
                label: en ? 'Command Palette' : 'Paleta de comandos',
                shortcut: getActiveShortcut('command_palette', 'Ctrl+K'),
                action: () => {
                    if (typeof global.openCommandPalette === 'function') {
                        global.openCommandPalette();
                    }
                }
            },
            { divider: true },
            {
                icon: 'compile',
                label: en ? 'Compile Document' : 'Compilar documento',
                shortcut: getActiveShortcut('compile', 'Ctrl+S'),
                action: () => {
                    if (typeof global.compileDocument === 'function') {
                        global.compileDocument({ live: false });
                    }
                }
            }
        ];

        if (!typst) {
            items.push({
                icon: 'pin',
                label: en ? 'Jump to PDF' : 'Ir a PDF',
                action: () => {
                    if (typeof global.syncEditorToPdf === 'function') {
                        global.syncEditorToPdf();
                    }
                }
            });
        }

        const headerLabel = typst ? 'Typst' : 'LaTeX';
        showMenuAt(x, y, headerLabel, items);
    }

    function openSimpleInputContextMenu(el, x, y) {
        const en = isEn();
        const snap = getSelectionSnapshot(el);
        const isLocked = Boolean(el.readOnly || el.disabled);
        const hasSel = snap.hasSelection;

        const items = [
            {
                icon: 'eraser',
                label: en ? 'Cut' : 'Cortar',
                shortcut: 'Ctrl+X',
                disabled: !hasSel || isLocked,
                action: () => cutSelection(el, snap, false)
            },
            {
                icon: 'copy',
                label: en ? 'Copy' : 'Copiar',
                shortcut: 'Ctrl+C',
                disabled: !hasSel,
                action: () => copySelectionToClipboard(el, snap)
            },
            {
                icon: 'clipboard',
                label: en ? 'Paste' : 'Pegar',
                shortcut: 'Ctrl+V',
                disabled: isLocked,
                action: () => pasteIntoElement(el, snap, false)
            },
            {
                icon: 'layers',
                label: en ? 'Select All' : 'Seleccionar todo',
                shortcut: 'Ctrl+A',
                disabled: Boolean(el.disabled),
                action: () => selectAllInElement(el)
            }
        ];

        showMenuAt(x, y, null, items);
    }

    function handleGlobalContextMenu(e) {
        // Always close our global menu before deciding what to show
        closeGlobalContextMenu();

        const targetEl = getTargetElement(e.target);

        // Specialized context menus (dashboard project rows, sidebar files/folders) keep working untouched
        if (e.defaultPrevented) {
            return;
        }
        if (targetEl && targetEl.closest(SPECIALIZED_SELECTOR)) {
            return;
        }

        // Suppress the native WebView2 right-click menu everywhere else
        e.preventDefault();

        const codeEditor = document.getElementById('codeEditor');
        if (codeEditor && targetEl && (targetEl === codeEditor || codeEditor.contains(targetEl)) && !codeEditor.disabled) {
            openEditorContextMenu(codeEditor, e.clientX, e.clientY);
            return;
        }

        if (targetEl && (isEditableInput(targetEl) || isOtherTextarea(targetEl))) {
            openSimpleInputContextMenu(targetEl, e.clientX, e.clientY);
        }
    }

    function initGlobalContextMenu() {
        if (initialized) return;
        initialized = true;

        ensureMenuElement();

        // Bubble phase so specialized handlers (dashboard.js, sidebar.js) run first
        document.addEventListener('contextmenu', handleGlobalContextMenu, false);

        // Close on click / mousedown outside the menu
        document.addEventListener('click', (e) => {
            if (menuEl && !menuEl.classList.contains('hidden') && !menuEl.contains(e.target)) {
                closeGlobalContextMenu();
            }
        });

        document.addEventListener('mousedown', (e) => {
            if (menuEl && !menuEl.classList.contains('hidden') && !menuEl.contains(e.target)) {
                if (e.button === 0 || e.button === 1) {
                    closeGlobalContextMenu();
                }
            }
            // Safety close hook when right-clicking specialized rows/items
            if (e.button === 2) {
                const targetEl = getTargetElement(e.target);
                if (targetEl && targetEl.closest(SPECIALIZED_SELECTOR)) {
                    closeGlobalContextMenu();
                }
            }
        }, true);

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                closeGlobalContextMenu();
            }
        });

        global.addEventListener('scroll', closeGlobalContextMenu, true);
        global.addEventListener('resize', closeGlobalContextMenu);
        global.addEventListener('blur', closeGlobalContextMenu);
    }

    global.closeGlobalContextMenu = closeGlobalContextMenu;
    global.initGlobalContextMenu = initGlobalContextMenu;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initGlobalContextMenu);
    } else {
        initGlobalContextMenu();
    }
})(window);
