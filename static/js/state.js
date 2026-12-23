// Estado Global y Utilidades Compartidas
// NaTex Studio Controller
let currentProject = 'Mi_Primer_Documento';
let isCompiling = false;
let autoSaveTimer = null;
let lastMtime = 0;
let isUserTyping = false;
let currentOpenFile = 'main.tex';
let currentProjectEngine = 'latex';
let currentLatexCompiler = 'auto';
let livePreviewEnabled = false;
let openFileTabs = [];
let projectFilesList = [];
let outlineDebounceTimer = null;
let tableGridState = {
    rows: 3,
    cols: 3,
    data: [
        ['Encabezado 1', 'Encabezado 2', 'Encabezado 3'],
        ['Dato 1', 'Dato 2', 'Dato 3'],
        ['Dato 4', 'Dato 5', 'Dato 6']
    ]
};

let currentLanguage = localStorage.getItem('natex_language') || 'es';
let currentTheme = localStorage.getItem('natex_theme') || 'dark';
let currentCustomColor = localStorage.getItem('natex_custom_color') || '#FF6B35';

// Elementos DOM
const codeEditor = document.getElementById('codeEditor');
const lineNumbers = document.getElementById('lineNumbers');
const editorStatus = document.getElementById('editorStatus');
const projectSelect = document.getElementById('projectSelect');
const btnCompile = document.getElementById('btnCompile');
const pdfViewer = document.getElementById('pdfViewer');
const emptyState = document.getElementById('emptyState');
const errorBox = document.getElementById('errorBox');
const errorLog = document.getElementById('errorLog');

// Modales & Vistas
const aiDrawer = document.getElementById('aiDrawer');
const modalTemplates = document.getElementById('modalTemplates');
const modalUpload = document.getElementById('modalUpload');
const modalSettings = document.getElementById('modalSettings');
const modalShare = document.getElementById('modalShare');
const modalMathKeyboard = document.getElementById('modalMathKeyboard');
const homeDashboard = document.getElementById('homeDashboard');
const navTabHome = document.getElementById('navTabHome');
const navTabEditor = document.getElementById('navTabEditor');
const btnMathKeyboard = document.getElementById('btnMathKeyboard');
const btnSyncToPdf = document.getElementById('btnSyncToPdf');


function insertAtCursor(text, cursorOffset = 0) {
    const start = codeEditor.selectionStart;
    const end = codeEditor.selectionEnd;
    const val = codeEditor.value;
    codeEditor.value = val.substring(0, start) + text + val.substring(end);
    const newPos = start + (cursorOffset !== 0 ? cursorOffset : text.length);
    codeEditor.selectionStart = codeEditor.selectionEnd = newPos;
    codeEditor.focus();
    updateLineNumbers();
    triggerAutoSave();
    if (typeof triggerLivePreviewCompile === 'function') {
        triggerLivePreviewCompile();
    }

    const dict = i18n[currentLanguage] || i18n.es;
    editorStatus.innerText = dict.status_math_inserted;
    editorStatus.style.color = '#10B981';
    setTimeout(() => {
        editorStatus.innerText = dict.status_auto_saved;
    }, 2000);
}

function fallbackCopyText(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    try {
        document.execCommand('copy');
    } catch (err) {}
    document.body.removeChild(ta);
}
function ensureGraphicxPackage() {
    if (typeof isTypstProject === 'function' && isTypstProject()) return;
    if (!codeEditor.value.includes('{graphicx}')) {
        if (codeEditor.value.includes('\\begin{document}')) {
            codeEditor.value = codeEditor.value.replace('\\begin{document}', '\\usepackage{graphicx}\n\\begin{document}');
        } else if (codeEditor.value.includes('\\documentclass')) {
            codeEditor.value = codeEditor.value.replace(/(\\documentclass[^\n]*\n)/, '$1\\usepackage{graphicx}\n');
        } else {
            codeEditor.value = '\\usepackage{graphicx}\n' + codeEditor.value;
        }
    }
}

function getFileIconName(filename) {
    const ext = (filename || '').split('.').pop().toLowerCase();
    if (ext === 'typ') return 'fileTyp';
    if (ext === 'bib') return 'fileBib';
    if (ext === 'txt' || ext === 'md') return 'fileText';
    if (['png', 'jpg', 'jpeg', 'webp', 'svg'].includes(ext)) return 'image';
    if (['sty', 'cls'].includes(ext)) return 'settings';
    return 'fileTex';
}

function getFileIcon(filename, size = 14) {
    const name = getFileIconName(filename);
    const cls = name === 'fileTyp' ? 'nx-icon-typst' : name === 'fileTex' ? 'nx-icon-latex' : '';
    return typeof window.natexIcon === 'function' ? window.natexIcon(name, size, cls) : '';
}

function isTypstProject() {
    return currentProjectEngine === 'typst' || (typeof currentOpenFile === 'string' && currentOpenFile.toLowerCase().endsWith('.typ'));
}

function getCompiledPdfFilename(file) {
    const f = file || currentOpenFile || 'main.tex';
    if (f.toLowerCase().endsWith('.tex') || f.toLowerCase().endsWith('.typ')) {
        return f.slice(0, -4) + '.pdf';
    }
    return 'main.pdf';
}

function updateEditorFileTitle() {
    const el = document.getElementById('editorCurrentFileTitle');
    if (!el) return;
    el.innerHTML = `${getFileIcon(currentOpenFile, 14)} <span>${escapeHtml(currentOpenFile || '')}</span>`;
}

const dirtyFileTabs = new Set();

function isTabDirty(filePath) {
    if (typeof window.isFileTabDirty === 'function' && window.isFileTabDirty !== isTabDirty) {
        try {
            return Boolean(window.isFileTabDirty(filePath));
        } catch (_) {}
    }
    return dirtyFileTabs.has(filePath);
}

function setFileTabDirty(filePath, isDirty) {
    if (!filePath) return;
    if (isDirty) dirtyFileTabs.add(filePath);
    else dirtyFileTabs.delete(filePath);
    renderOpenFileTabs();
}
window.setFileTabDirty = setFileTabDirty;

function getDisambiguatedTabLabels(paths) {
    const normalized = paths.map(p => String(p || '').replace(/\\/g, '/'));
    const partsList = normalized.map(p => p.split('/').filter(Boolean));
    const depth = partsList.map(() => 1);

    let changed = true;
    while (changed) {
        changed = false;
        const counts = new Map();
        for (let i = 0; i < partsList.length; i++) {
            const parts = partsList[i];
            const label = parts.length ? parts.slice(-depth[i]).join('/') : normalized[i];
            if (!counts.has(label)) counts.set(label, []);
            counts.get(label).push(i);
        }
        for (const indices of counts.values()) {
            if (indices.length > 1) {
                for (const idx of indices) {
                    if (depth[idx] < partsList[idx].length) {
                        depth[idx] += 1;
                        changed = true;
                    }
                }
            }
        }
    }

    const labels = new Map();
    for (let i = 0; i < paths.length; i++) {
        const parts = partsList[i];
        labels.set(paths[i], parts.length ? parts.slice(-depth[i]).join('/') : normalized[i]);
    }
    return labels;
}

function renderOpenFileTabs() {
    const container = document.getElementById('editorFileTabs');
    if (!container) return;

    if (currentOpenFile && !openFileTabs.includes(currentOpenFile)) {
        openFileTabs.push(currentOpenFile);
    }

    const tabLabels = getDisambiguatedTabLabels(openFileTabs);

    container.innerHTML = '';
    openFileTabs.forEach(filePath => {
        const isActive = filePath === currentOpenFile;
        const isDirty = isTabDirty(filePath);
        const tab = document.createElement('div');
        tab.className = 'editor-file-tab' + (isActive ? ' active' : '') + (isDirty ? ' is-dirty' : '');
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
        tab.title = filePath;

        const displayName = tabLabels.get(filePath) || filePath.split('/').pop();
        const iconSpan = document.createElement('span');
        iconSpan.className = 'editor-file-tab-icon';
        iconSpan.innerHTML = getFileIcon(filePath, 13);

        const nameSpan = document.createElement('span');
        nameSpan.className = 'editor-file-tab-name';
        nameSpan.textContent = displayName;

        tab.appendChild(iconSpan);
        tab.appendChild(nameSpan);

        if (isDirty) {
            const dirtyDot = document.createElement('span');
            dirtyDot.className = 'editor-file-tab-dirty';
            dirtyDot.textContent = '•';
            dirtyDot.title = (typeof currentLanguage !== 'undefined' && currentLanguage === 'en') ? 'Unsaved changes' : 'Cambios sin guardar';
            dirtyDot.setAttribute('aria-label', dirtyDot.title);
            dirtyDot.style.cssText = 'color: var(--fox-orange); font-weight: 700; font-size: 14px; line-height: 1; margin-left: 2px;';
            tab.appendChild(dirtyDot);
        }

        if (openFileTabs.length > 1) {
            const closeBtn = document.createElement('button');
            closeBtn.type = 'button';
            closeBtn.className = 'editor-file-tab-close';
            closeBtn.innerHTML = '&times;';
            closeBtn.title = (typeof currentLanguage !== 'undefined' && currentLanguage === 'en') ? 'Close tab' : 'Cerrar pestaña';
            closeBtn.onclick = (e) => {
                e.stopPropagation();
                closeOpenFileTab(filePath);
            };
            tab.appendChild(closeBtn);
        }

        // Middle-click (button 1) closes the tab when more than one tab is open
        tab.addEventListener('mousedown', (e) => {
            if (e.button === 1 && openFileTabs.length > 1) {
                e.preventDefault();
            }
        });
        tab.addEventListener('auxclick', (e) => {
            if (e.button === 1 && openFileTabs.length > 1) {
                e.preventDefault();
                e.stopPropagation();
                closeOpenFileTab(filePath);
            }
        });

        tab.onclick = async () => {
            if (filePath === currentOpenFile) return;
            if (typeof codeEditor !== 'undefined' && codeEditor && currentOpenFile) {
                await fetch('/api/project/save', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({
                        name: currentProject,
                        file: currentOpenFile,
                        code: codeEditor.value
                    })
                }).catch(() => {});
            }
            if (typeof loadProjectCode === 'function') {
                await loadProjectCode(currentProject, filePath);
                if (codeEditor) codeEditor.focus();
            }
        };

        container.appendChild(tab);
    });
}

async function closeOpenFileTab(filePath) {
    const idx = openFileTabs.indexOf(filePath);
    if (idx === -1 || openFileTabs.length <= 1) return;
    openFileTabs.splice(idx, 1);

    if (filePath === currentOpenFile) {
        const nextFile = openFileTabs[Math.min(idx, openFileTabs.length - 1)];
        if (typeof loadProjectCode === 'function' && nextFile) {
            await loadProjectCode(currentProject, nextFile);
        }
    } else {
        renderOpenFileTabs();
    }
}

function ensureBooktabsPackage() {
    if (typeof isTypstProject === 'function' && isTypstProject()) return;
    const chkBooktabs = document.getElementById('tblChkBooktabs');
    if (chkBooktabs && chkBooktabs.checked && !codeEditor.value.includes('{booktabs}')) {
        if (codeEditor.value.includes('\\begin{document}')) {
            codeEditor.value = codeEditor.value.replace('\\begin{document}', '\\usepackage{booktabs}\n\\begin{document}');
        } else if (codeEditor.value.includes('\\documentclass')) {
            codeEditor.value = codeEditor.value.replace(/(\\documentclass[^\n]*\n)/, '$1\\usepackage{booktabs}\n');
        } else {
            codeEditor.value = '\\usepackage{booktabs}\n' + codeEditor.value;
        }
    }
}

function escapeHtml(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function safeUrl(raw, allowRelative = true) {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('/')) {
        if (!allowRelative || trimmed.startsWith('//')) return '';
        try {
            const u = new URL(trimmed, window.location.origin);
            return u.origin === window.location.origin ? trimmed : '';
        } catch (_) {
            return '';
        }
    }
    try {
        const u = new URL(trimmed);
        if (u.protocol === 'http:' || u.protocol === 'https:') {
            return u.href;
        }
    } catch (_) {}
    return '';
}
window.safeUrl = safeUrl;

function renderSafeDialogTitle(el, title, titleText, titleIcon) {
    if (!el) return;
    el.innerHTML = '';

    if (typeof titleIcon === 'string' && /^[a-zA-Z0-9_-]+$/.test(titleIcon) && typeof window.natexIcon === 'function') {
        const iconWrap = document.createElement('span');
        iconWrap.style.cssText = 'display:inline-flex;align-items:center;margin-right:6px;vertical-align:middle;';
        iconWrap.innerHTML = window.natexIcon(titleIcon, 16);
        el.appendChild(iconWrap);
    }

    if (titleText !== undefined && titleText !== null) {
        el.appendChild(document.createTextNode(String(titleText)));
        return;
    }

    const raw = String(title ?? '');
    if (!raw.includes('<')) {
        el.appendChild(document.createTextNode(raw));
        return;
    }

    const ALLOWED_TAGS = new Set([
        'svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon',
        'span', 'strong', 'em', 'b', 'i'
    ]);
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const SVG_TAGS = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon']);
    const ALLOWED_ATTRS = new Set([
        'class', 'viewbox', 'width', 'height', 'fill', 'stroke',
        'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray',
        'd', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2',
        'points', 'transform', 'aria-hidden', 'data-icon', 'data-icon-size', 'data-icon-class'
    ]);

    const tpl = document.createElement('template');
    tpl.innerHTML = raw;

    function cloneSafe(node) {
        if (node.nodeType === Node.TEXT_NODE) {
            return document.createTextNode(node.nodeValue || '');
        }
        if (node.nodeType !== Node.ELEMENT_NODE) {
            return null;
        }
        const tag = node.tagName.toLowerCase();
        if (tag === 'script' || tag === 'style' || tag === 'iframe' || tag === 'object' || tag === 'embed' || tag === 'foreignobject') {
            return null;
        }
        if (!ALLOWED_TAGS.has(tag)) {
            return document.createTextNode(node.textContent || '');
        }
        const clean = SVG_TAGS.has(tag)
            ? document.createElementNS(SVG_NS, tag)
            : document.createElement(tag);
        for (const attr of node.attributes) {
            const name = attr.name.toLowerCase();
            if (name.startsWith('on') || !ALLOWED_ATTRS.has(name)) continue;
            clean.setAttribute(attr.name, attr.value);
        }
        for (const child of node.childNodes) {
            const clonedChild = cloneSafe(child);
            if (clonedChild) clean.appendChild(clonedChild);
        }
        return clean;
    }

    for (const child of tpl.content.childNodes) {
        const cloned = cloneSafe(child);
        if (cloned) el.appendChild(cloned);
    }
}

// Reemplazos elegantes de prompt() y confirm() (Sin ventanas nativas del navegador)
function showToast(message, type = 'info') {
    let toast = document.getElementById('appGlobalToast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'appGlobalToast';
        toast.style.cssText = 'position:fixed; bottom:24px; right:24px; z-index:99999; padding:10px 18px; border-radius:8px; font-size:13px; font-weight:500; box-shadow:0 6px 20px rgba(0,0,0,0.3); transition:all 0.25s ease; opacity:0; transform:translateY(10px); pointer-events:none; display:flex; align-items:center; gap:8px;';
        document.body.appendChild(toast);
    }
    const isError = type === 'error';
    const isSuccess = type === 'success';
    toast.style.background = isError ? 'var(--error, #ef4444)' : isSuccess ? 'var(--success, #10b981)' : 'var(--bg-surface, #1e293b)';
    toast.style.color = '#ffffff';
    toast.style.border = `1px solid ${isError ? 'rgba(239,68,68,0.4)' : isSuccess ? 'rgba(16,185,129,0.4)' : 'var(--border-color, rgba(255,255,255,0.15))'}`;
    const toastIcon = typeof window.natexIcon === 'function'
        ? window.natexIcon(isSuccess ? 'check' : isError ? 'warning' : 'info', 14)
        : '';
    toast.innerHTML = `${toastIcon}<span>${escapeHtml(message)}</span>`;
    toast.style.opacity = '1';
    toast.style.transform = 'translateY(0)';
    if (window._toastTimeout) clearTimeout(window._toastTimeout);
    window._toastTimeout = setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(10px)';
    }, 3000);
}

function showAppPrompt(arg1, arg2, arg3) {
    let opts = {};
    if (typeof arg1 === 'string') {
        opts = {
            message: arg1,
            defaultValue: arg2 || '',
            title: arg3 || (typeof currentLanguage !== 'undefined' && currentLanguage === 'en' ? 'Input' : 'Entrada')
        };
    } else if (arg1 && typeof arg1 === 'object') {
        opts = arg1;
    }
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const {
        title = isEn ? 'New Item' : 'Nuevo Elemento',
        titleText,
        titleIcon,
        message = isEn ? 'Enter name:' : 'Introduce el nombre:',
        defaultValue = '',
        placeholder = '',
        confirmText = isEn ? 'OK' : 'Aceptar',
        cancelText = isEn ? 'Cancel' : 'Cancelar'
    } = opts;

    return new Promise((resolve) => {
        const modal = document.getElementById('modalAppPrompt');
        const titleEl = document.getElementById('appPromptTitle');
        const descEl = document.getElementById('appPromptDesc');
        const inputEl = document.getElementById('appPromptInput');
        const btnOk = document.getElementById('btnAppPromptOk');
        const btnCancel = document.getElementById('btnAppPromptCancel');

        if (!modal || !inputEl) {
            resolve(null);
            return;
        }

        if (titleEl) renderSafeDialogTitle(titleEl, title, titleText, titleIcon);
        if (descEl) descEl.innerText = message;
        inputEl.value = defaultValue;
        inputEl.placeholder = placeholder || '';
        if (btnOk) btnOk.innerText = confirmText;
        if (btnCancel) btnCancel.innerText = cancelText;

        modal.classList.remove('hidden');
        setTimeout(() => {
            inputEl.focus();
            inputEl.select();
        }, 50);

        function cleanup(val) {
            modal.classList.add('hidden');
            btnOk.onclick = null;
            btnCancel.onclick = null;
            inputEl.onkeydown = null;
            modal.onclick = null;
            resolve(val);
        }

        btnOk.onclick = () => cleanup(inputEl.value.trim());
        btnCancel.onclick = () => cleanup(null);

        inputEl.onkeydown = (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                cleanup(inputEl.value.trim());
            } else if (e.key === 'Escape') {
                e.preventDefault();
                cleanup(null);
            }
        };

        modal.onclick = (e) => {
            if (e.target === modal) cleanup(null);
        };
    });
}

function showAppConfirm(arg1, arg2) {
    let opts = {};
    if (typeof arg1 === 'string') {
        opts = {
            message: arg1,
            title: arg2 || (typeof currentLanguage !== 'undefined' && currentLanguage === 'en' ? 'Confirmation' : 'Confirmación')
        };
    } else if (arg1 && typeof arg1 === 'object') {
        opts = arg1;
    }
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const {
        title = isEn ? 'Confirmation' : 'Confirmación',
        titleText,
        titleIcon,
        message = isEn ? 'Are you sure you want to proceed?' : '¿Estás seguro de que deseas continuar?',
        confirmText = isEn ? 'Confirm' : 'Aceptar',
        cancelText = isEn ? 'Cancel' : 'Cancelar'
    } = opts;
    const isDanger = opts.isDanger !== undefined
        ? Boolean(opts.isDanger)
        : (opts.danger !== undefined ? Boolean(opts.danger) : true);

    return new Promise((resolve) => {
        const modal = document.getElementById('modalAppConfirm');
        const titleEl = document.getElementById('appConfirmTitle');
        const descEl = document.getElementById('appConfirmDesc');
        const btnOk = document.getElementById('btnAppConfirmOk');
        const btnCancel = document.getElementById('btnAppConfirmCancel');

        if (!modal) {
            resolve(false);
            return;
        }

        if (titleEl) renderSafeDialogTitle(titleEl, title, titleText, titleIcon);
        if (descEl) descEl.innerText = message;
        if (btnOk) {
            btnOk.innerText = confirmText;
            btnOk.style.background = isDanger ? 'var(--error, #ef4444)' : 'var(--fox-orange)';
            btnOk.style.borderColor = isDanger ? 'var(--error, #ef4444)' : 'var(--fox-orange)';
        }
        if (btnCancel) btnCancel.innerText = cancelText;

        modal.classList.remove('hidden');

        function cleanup(val) {
            modal.classList.add('hidden');
            btnOk.onclick = null;
            btnCancel.onclick = null;
            modal.onclick = null;
            window.removeEventListener('keydown', handleKey);
            resolve(val);
        }

        function handleKey(e) {
            if (e.key === 'Escape') cleanup(false);
            else if (e.key === 'Enter') cleanup(true);
        }

        btnOk.onclick = () => cleanup(true);
        btnCancel.onclick = () => cleanup(false);
        modal.onclick = (e) => {
            if (e.target === modal) cleanup(false);
        };
        window.addEventListener('keydown', handleKey);
    });
}

function showTemplateChoiceModal({ templateId, templateName, currentFile }) {
    return new Promise((resolve) => {
        const modal = document.getElementById('modalTemplateApplyChoice');
        const targetLabel = document.getElementById('templateTargetFileLabel');
        const newLabel = document.getElementById('templateNewFileLabel');
        const btnReplace = document.getElementById('btnTemplateApplyReplace');
        const btnNew = document.getElementById('btnTemplateApplyNew');
        const btnCancel = document.getElementById('btnTemplateChoiceCancel');

        if (!modal) {
            resolve(null);
            return;
        }

        const cleanTplName = (templateId || 'plantilla').replace(/\s+/g, '_');
        const defaultExt = (typeof isTypstProject === 'function' && isTypstProject()) ? 'typ' : 'tex';
        const fallbackMain = `main.${defaultExt}`;
        if (targetLabel) targetLabel.innerText = currentFile || fallbackMain;
        if (newLabel) newLabel.innerText = `${cleanTplName}.${(templateId && String(templateId).startsWith('typst')) ? 'typ' : defaultExt}`;

        modal.classList.remove('hidden');

        function cleanup(choice) {
            modal.classList.add('hidden');
            btnReplace.onclick = null;
            btnNew.onclick = null;
            btnCancel.onclick = null;
            modal.onclick = null;
            window.removeEventListener('keydown', handleKey);
            resolve(choice);
        }

        function handleKey(e) {
            if (e.key === 'Escape') cleanup(null);
        }

        btnReplace.onclick = () => cleanup('replace');
        btnNew.onclick = () => cleanup('new_file');
        btnCancel.onclick = () => cleanup(null);
        modal.onclick = (e) => {
            if (e.target === modal) cleanup(null);
        };
        window.addEventListener('keydown', handleKey);
    });
}

