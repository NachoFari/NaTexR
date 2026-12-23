// Controlador del Editor LaTeX, Búsqueda/Reemplazo, Autocompletado Inteligente y SyncTeX
let typingTimeout = null;
let acActiveItems = [];
let acSelectedIndex = 0;
let acTriggerInfo = null; // { type, replaceStart, replaceEnd, prefix }
let acBlurTimer = null;
let acCaretMirror = null;
let findMatches = [];
let findCurrentIdx = -1;
let findCaseSensitive = false;
let isWordWrapEnabled = (localStorage.getItem('natex_word_wrap') !== 'false');

function editorInsertTextUndoSafe(editor, start, end, replacement, selStart, selEnd) {
    if (!editor) return false;
    if (typeof window.natexInsertTextUndoSafe === 'function') {
        return window.natexInsertTextUndoSafe(editor, start, end, replacement, selStart, selEnd);
    }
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

function setWordWrap(enabled, saveToStorage = true) {
    isWordWrapEnabled = !!enabled;
    if (saveToStorage) {
        localStorage.setItem('natex_word_wrap', isWordWrapEnabled ? 'true' : 'false');
    }
    const editor = document.getElementById('codeEditor');
    if (editor) {
        if (isWordWrapEnabled) {
            editor.classList.remove('no-wrap');
        } else {
            editor.classList.add('no-wrap');
        }
    }
    const btnYes = document.getElementById('btnSettingWrapYes');
    const btnNo = document.getElementById('btnSettingWrapNo');
    if (btnYes && btnNo) {
        if (isWordWrapEnabled) {
            btnYes.classList.add('active');
            btnYes.style.background = 'var(--fox-orange)';
            btnYes.style.color = '#ffffff';
            btnNo.classList.remove('active');
            btnNo.style.background = 'transparent';
            btnNo.style.color = 'var(--text-muted)';
        } else {
            btnNo.classList.add('active');
            btnNo.style.background = 'var(--fox-orange)';
            btnNo.style.color = '#ffffff';
            btnYes.classList.remove('active');
            btnYes.style.background = 'transparent';
            btnYes.style.color = 'var(--text-muted)';
        }
    }
    updateLineNumbers();
    if (window.NaTexSyntaxHighlight) window.NaTexSyntaxHighlight.syncWrap(isWordWrapEnabled);
}

const LATEX_ENVIRONMENTS = [
    { name: 'itemize', desc: 'Lista con viñetas (\\item)', body: '    \\item ' },
    { name: 'enumerate', desc: 'Lista numerada (\\item)', body: '    \\item ' },
    { name: 'equation', desc: 'Ecuación numerada en bloque', body: '    ' },
    { name: 'align', desc: 'Ecuaciones alineadas (&)', body: '    ' },
    { name: 'figure', desc: 'Figura flotante con caption', body: '    \\centering\n    \\includegraphics[width=0.75\\textwidth]{}\n    \\caption{}\n    \\label{fig:}' },
    { name: 'table', desc: 'Tabla flotante con caption', body: '    \\centering\n    \\caption{}\n    \\label{tab:}' },
    { name: 'tabular', desc: 'Cuadrícula de tabla {c|c}', extraArgs: '{c|c}', body: '    A & B \\\\\n    \\hline\n    1 & 2' },
    { name: 'pmatrix', desc: 'Matriz con paréntesis ( )', body: '    a & b \\\\\n    c & d' },
    { name: 'bmatrix', desc: 'Matriz con corchetes [ ]', body: '    a & b \\\\\n    c & d' },
    { name: 'vmatrix', desc: 'Determinante | |', body: '    a & b \\\\\n    c & d' },
    { name: 'cases', desc: 'Función definida por tramos', body: '    x, & \\text{si } x > 0 \\\\\n    0, & \\text{en otro caso}' },
    { name: 'abstract', desc: 'Resumen del documento', body: '    ' },
    { name: 'frame', desc: 'Diapositiva Beamer', extraArgs: '{Título}', body: '    ' },
    { name: 'columns', desc: 'Columnas en Beamer', body: '    \\begin{column}{0.48\\textwidth}\n        \n    \\end{column}\n    \\begin{column}{0.48\\textwidth}\n        \n    \\end{column}' },
    { name: 'center', desc: 'Bloque centrado', body: '    ' },
    { name: 'quote', desc: 'Cita textual en bloque', body: '    ' },
    { name: 'verbatim', desc: 'Texto/código sin formato', body: '' },
    { name: 'tikzpicture', desc: 'Lienzo de dibujo TikZ', body: '    ' }
];

const LATEX_COMMANDS = [
    // Estructura y documento
    { cmd: '\\part{}', label: '\\part{...}', desc: 'Parte del documento', cursorBack: 1 },
    { cmd: '\\chapter{}', label: '\\chapter{...}', desc: 'Capítulo (book/report)', cursorBack: 1 },
    { cmd: '\\section{}', label: '\\section{...}', desc: 'Sección principal', cursorBack: 1 },
    { cmd: '\\subsection{}', label: '\\subsection{...}', desc: 'Subsección', cursorBack: 1 },
    { cmd: '\\subsubsection{}', label: '\\subsubsection{...}', desc: 'Sub-subsección', cursorBack: 1 },
    { cmd: '\\paragraph{}', label: '\\paragraph{...}', desc: 'Párrafo con título', cursorBack: 1 },
    { cmd: '\\tableofcontents', label: '\\tableofcontents', desc: 'Tabla de contenidos', cursorBack: 0 },
    { cmd: '\\title{}', label: '\\title{...}', desc: 'Título del documento', cursorBack: 1 },
    { cmd: '\\author{}', label: '\\author{...}', desc: 'Autor del documento', cursorBack: 1 },
    { cmd: '\\date{\\today}', label: '\\date{...}', desc: 'Fecha del documento', cursorBack: 0 },
    { cmd: '\\maketitle', label: '\\maketitle', desc: 'Renderizar portada/título', cursorBack: 0 },
    { cmd: '\\input{}', label: '\\input{...}', desc: 'Insertar archivo .tex', cursorBack: 1 },
    { cmd: '\\include{}', label: '\\include{...}', desc: 'Incluir archivo .tex en nueva pág.', cursorBack: 1 },
    { cmd: '\\usepackage{}', label: '\\usepackage{...}', desc: 'Importar paquete LaTeX', cursorBack: 1 },
    { cmd: '\\newcommand{}{}', label: '\\newcommand{\\cmd}{def}', desc: 'Definir nuevo comando', cursorBack: 3 },
    { cmd: '\\footnote{}', label: '\\footnote{...}', desc: 'Nota al pie', cursorBack: 1 },
    { cmd: '\\begin{align}\n    \n\\end{align}', label: '\\align', desc: 'Entorno ecuaciones alineadas', cursorBack: 12 },
    // Formato de texto y enlaces
    { cmd: '\\textbf{}', label: '\\textbf{...}', desc: 'Texto en negrita', cursorBack: 1 },
    { cmd: '\\textit{}', label: '\\textit{...}', desc: 'Texto en cursiva', cursorBack: 1 },
    { cmd: '\\emph{}', label: '\\emph{...}', desc: 'Énfasis (cursiva contextual)', cursorBack: 1 },
    { cmd: '\\texttt{}', label: '\\texttt{...}', desc: 'Texto monoespaciado', cursorBack: 1 },
    { cmd: '\\underline{}', label: '\\underline{...}', desc: 'Texto subrayado', cursorBack: 1 },
    { cmd: '\\textcolor{}{}', label: '\\textcolor{color}{texto}', desc: 'Texto con color', cursorBack: 3 },
    { cmd: '\\href{}{}', label: '\\href{url}{texto}', desc: 'Hipervínculo con texto', cursorBack: 3 },
    { cmd: '\\url{}', label: '\\url{...}', desc: 'URL formateada', cursorBack: 1 },
    { cmd: '\\item ', label: '\\item', desc: 'Elemento de lista', cursorBack: 0 },
    // Figuras, referencias y bibliografía
    { cmd: '\\includegraphics[width=0.8\\textwidth]{}', label: '\\includegraphics{...}', desc: 'Insertar imagen', cursorBack: 1 },
    { cmd: '\\cite{}', label: '\\cite{...}', desc: 'Cita bibliográfica (.bib)', cursorBack: 1 },
    { cmd: '\\ref{}', label: '\\ref{...}', desc: 'Referencia cruzada (\\label)', cursorBack: 1 },
    { cmd: '\\eqref{}', label: '\\eqref{...}', desc: 'Referencia a ecuación', cursorBack: 1 },
    { cmd: '\\label{}', label: '\\label{...}', desc: 'Etiqueta para referencia', cursorBack: 1 },
    { cmd: '\\caption{}', label: '\\caption{...}', desc: 'Título de figura o tabla', cursorBack: 1 },
    { cmd: '\\bibliography{}', label: '\\bibliography{...}', desc: 'Archivo BibTeX (.bib)', cursorBack: 1 },
    // Matemáticas y tipografía matemática
    { cmd: '\\frac{}{}', label: '\\frac{a}{b}', desc: 'Fracción matemática', cursorBack: 3 },
    { cmd: '\\sqrt{}', label: '\\sqrt{x}', desc: 'Raíz cuadrada', cursorBack: 1 },
    { cmd: '\\sum_{i=1}^{n}', label: '\\sum_{i=1}^{n}', desc: 'Sumatoria', cursorBack: 0 },
    { cmd: '\\int_{a}^{b}', label: '\\int_{a}^{b}', desc: 'Integral definida', cursorBack: 0 },
    { cmd: '\\lim_{x \\to \\infty}', label: '\\lim_{x \\to \\infty}', desc: 'Límite', cursorBack: 0 },
    { cmd: '\\mathbf{}', label: '\\mathbf{...}', desc: 'Negrita matemática', cursorBack: 1 },
    { cmd: '\\mathrm{}', label: '\\mathrm{...}', desc: 'Romana matemática', cursorBack: 1 },
    { cmd: '\\mathbb{}', label: '\\mathbb{...}', desc: 'Pizarra (R, N, Z, C)', cursorBack: 1 },
    { cmd: '\\mathcal{}', label: '\\mathcal{...}', desc: 'Caligráfica matemática', cursorBack: 1 },
    { cmd: '\\left(  \\right)', label: '\\left( ... \\right)', desc: 'Delimitadores escalables', cursorBack: 8 },
    { cmd: '\\right', label: '\\right', desc: 'Cierre delimitador escalable', cursorBack: 0 },
    { cmd: '\\cdot', label: '\\cdot', desc: 'Producto punto', cursorBack: 0 },
    { cmd: '\\times', label: '\\times', desc: 'Producto cruz / por', cursorBack: 0 },
    { cmd: '\\partial', label: '\\partial', desc: 'Derivada parcial', cursorBack: 0 },
    { cmd: '\\nabla', label: '\\nabla', desc: 'Operador nabla / gradiente', cursorBack: 0 },
    { cmd: '\\infty', label: '\\infty', desc: 'Infinito', cursorBack: 0 },
    { cmd: '\\approx', label: '\\approx', desc: 'Aproximadamente igual', cursorBack: 0 },
    { cmd: '\\equiv', label: '\\equiv', desc: 'Equivalente / idéntico', cursorBack: 0 },
    { cmd: '\\forall', label: '\\forall', desc: 'Para todo', cursorBack: 0 },
    { cmd: '\\exists', label: '\\exists', desc: 'Existe', cursorBack: 0 },
    { cmd: '\\leq', label: '\\leq', desc: 'Menor o igual', cursorBack: 0 },
    { cmd: '\\geq', label: '\\geq', desc: 'Mayor o igual', cursorBack: 0 },
    { cmd: '\\neq', label: '\\neq', desc: 'Distinto de', cursorBack: 0 },
    { cmd: '\\rightarrow', label: '\\rightarrow', desc: 'Flecha derecha', cursorBack: 0 },
    // Letras griegas
    { cmd: '\\alpha', label: '\\alpha', desc: 'Letra griega alfa', cursorBack: 0 },
    { cmd: '\\beta', label: '\\beta', desc: 'Letra griega beta', cursorBack: 0 },
    { cmd: '\\gamma', label: '\\gamma', desc: 'Letra griega gamma', cursorBack: 0 },
    { cmd: '\\delta', label: '\\delta', desc: 'Letra griega delta', cursorBack: 0 },
    { cmd: '\\epsilon', label: '\\epsilon', desc: 'Letra griega épsilon', cursorBack: 0 },
    { cmd: '\\varepsilon', label: '\\varepsilon', desc: 'Letra griega varepsilon', cursorBack: 0 },
    { cmd: '\\zeta', label: '\\zeta', desc: 'Letra griega zeta', cursorBack: 0 },
    { cmd: '\\eta', label: '\\eta', desc: 'Letra griega eta', cursorBack: 0 },
    { cmd: '\\theta', label: '\\theta', desc: 'Letra griega theta', cursorBack: 0 },
    { cmd: '\\iota', label: '\\iota', desc: 'Letra griega iota', cursorBack: 0 },
    { cmd: '\\kappa', label: '\\kappa', desc: 'Letra griega kappa', cursorBack: 0 },
    { cmd: '\\lambda', label: '\\lambda', desc: 'Letra griega lambda', cursorBack: 0 },
    { cmd: '\\mu', label: '\\mu', desc: 'Letra griega mu', cursorBack: 0 },
    { cmd: '\\nu', label: '\\nu', desc: 'Letra griega nu', cursorBack: 0 },
    { cmd: '\\xi', label: '\\xi', desc: 'Letra griega xi', cursorBack: 0 },
    { cmd: '\\pi', label: '\\pi', desc: 'Letra griega pi', cursorBack: 0 },
    { cmd: '\\rho', label: '\\rho', desc: 'Letra griega rho', cursorBack: 0 },
    { cmd: '\\sigma', label: '\\sigma', desc: 'Letra griega sigma', cursorBack: 0 },
    { cmd: '\\tau', label: '\\tau', desc: 'Letra griega tau', cursorBack: 0 },
    { cmd: '\\upsilon', label: '\\upsilon', desc: 'Letra griega ípsilon', cursorBack: 0 },
    { cmd: '\\phi', label: '\\phi', desc: 'Letra griega phi', cursorBack: 0 },
    { cmd: '\\varphi', label: '\\varphi', desc: 'Letra griega varphi', cursorBack: 0 },
    { cmd: '\\chi', label: '\\chi', desc: 'Letra griega chi', cursorBack: 0 },
    { cmd: '\\psi', label: '\\psi', desc: 'Letra griega psi', cursorBack: 0 },
    { cmd: '\\omega', label: '\\omega', desc: 'Letra griega omega', cursorBack: 0 },
    { cmd: '\\Gamma', label: '\\Gamma', desc: 'Letra griega Gamma', cursorBack: 0 },
    { cmd: '\\Delta', label: '\\Delta', desc: 'Letra griega Delta', cursorBack: 0 },
    { cmd: '\\Theta', label: '\\Theta', desc: 'Letra griega Theta', cursorBack: 0 },
    { cmd: '\\Lambda', label: '\\Lambda', desc: 'Letra griega Lambda', cursorBack: 0 },
    { cmd: '\\Pi', label: '\\Pi', desc: 'Letra griega Pi', cursorBack: 0 },
    { cmd: '\\Sigma', label: '\\Sigma', desc: 'Letra griega Sigma', cursorBack: 0 },
    { cmd: '\\Phi', label: '\\Phi', desc: 'Letra griega Phi', cursorBack: 0 },
    { cmd: '\\Psi', label: '\\Psi', desc: 'Letra griega Psi', cursorBack: 0 },
    { cmd: '\\Omega', label: '\\Omega', desc: 'Letra griega Omega', cursorBack: 0 }
];

const TYPST_DIRECTIVES = [
    { cmd: '#set ', label: '#set', desc: 'Configurar regla de estilo' },
    { cmd: '#show : ', label: '#show', desc: 'Transformar elementos', cursorBack: 2 },
    { cmd: '#let  = ', label: '#let', desc: 'Declarar variable o función', cursorBack: 3 },
    { cmd: '#import "": *', label: '#import', desc: 'Importar paquete o módulo', cursorBack: 4 },
    { cmd: '#include ""', label: '#include', desc: 'Incluir archivo .typ', cursorBack: 1 },
    { cmd: '#table(\n  columns: 2,\n  [], [],\n)', label: '#table(...)', desc: 'Tabla estructurada', cursorBack: 8 },
    { cmd: '#figure(\n  image("", width: 70%),\n  caption: [],\n)', label: '#figure(...)', desc: 'Figura con caption', cursorBack: 29 },
    { cmd: '#image("", width: 75%)', label: '#image(...)', desc: 'Insertar imagen', cursorBack: 14 },
    { cmd: '#grid(\n  columns: (1fr, 1fr),\n  gutter: 12pt,\n  [], [],\n)', label: '#grid(...)', desc: 'Cuadrícula de layout', cursorBack: 8 },
    { cmd: '#columns(2)[]', label: '#columns(...)', desc: 'Diseño en columnas', cursorBack: 1 },
    { cmd: '#outline()', label: '#outline()', desc: 'Tabla de contenidos', cursorBack: 0 },
    { cmd: '#bibliography("")', label: '#bibliography(...)', desc: 'Bibliografía (.bib / .yml)', cursorBack: 2 },
    { cmd: '#block[]', label: '#block[...]', desc: 'Contenedor de bloque', cursorBack: 1 },
    { cmd: '#rect[]', label: '#rect[...]', desc: 'Rectángulo con borde', cursorBack: 1 },
    { cmd: '#align(center)[]', label: '#align(...)', desc: 'Alineación de contenido', cursorBack: 1 },
    { cmd: '#text(fill: black)[]', label: '#text(...)', desc: 'Propiedades de texto', cursorBack: 1 },
    { cmd: '#heading(level: 1)[]', label: '#heading(...)', desc: 'Encabezado explícito', cursorBack: 1 },
    { cmd: '#pagebreak()', label: '#pagebreak()', desc: 'Salto de página', cursorBack: 0 },
    { cmd: '#colbreak()', label: '#colbreak()', desc: 'Salto de columna', cursorBack: 0 },
    { cmd: '#footnote[]', label: '#footnote[...]', desc: 'Nota al pie', cursorBack: 1 },
    { cmd: '#link("")[]', label: '#link(...)', desc: 'Enlace URL', cursorBack: 4 },
    { cmd: '#highlight[]', label: '#highlight[...]', desc: 'Resaltado de texto', cursorBack: 1 },
    { cmd: '#underline[]', label: '#underline[...]', desc: 'Subrayado', cursorBack: 1 },
    { cmd: '#strike[]', label: '#strike[...]', desc: 'Tachado', cursorBack: 1 },
    { cmd: '#emph[]', label: '#emph[...]', desc: 'Énfasis / cursiva', cursorBack: 1 },
    { cmd: '#strong[]', label: '#strong[...]', desc: 'Negrita', cursorBack: 1 },
    { cmd: '#range(1, 5)', label: '#range(...)', desc: 'Secuencia numérica', cursorBack: 1 },
    { cmd: '#calc.', label: '#calc', desc: 'Funciones matemáticas', cursorBack: 0 },
    { cmd: '#rgb("#ff6b35")', label: '#rgb(...)', desc: 'Color RGB/hex', cursorBack: 2 },
    { cmd: '#luma(120)', label: '#luma(...)', desc: 'Escala de grises', cursorBack: 1 }
];

const TYPST_MATH_WORDS = [
    { word: 'integral', desc: 'Integral' },
    { word: 'sum', desc: 'Sumatoria' },
    { word: 'prod', desc: 'Productoria' },
    { word: 'lim', desc: 'Límite' },
    { word: 'frac', desc: 'Fracción frac(a, b)' },
    { word: 'sqrt', desc: 'Raíz cuadrada sqrt(x)' },
    { word: 'mat', desc: 'Matriz mat(a, b; c, d)' },
    { word: 'vec', desc: 'Vector columna vec(x, y)' },
    { word: 'cases', desc: 'Función por tramos' },
    { word: 'dif', desc: 'Diferencial d' },
    { word: 'partial', desc: 'Derivada parcial' },
    { word: 'nabla', desc: 'Operador nabla' },
    { word: 'infinity', desc: 'Infinito' },
    { word: 'alpha', desc: 'Letra griega alfa' },
    { word: 'beta', desc: 'Letra griega beta' },
    { word: 'gamma', desc: 'Letra griega gamma' },
    { word: 'delta', desc: 'Letra griega delta' },
    { word: 'theta', desc: 'Letra griega theta' },
    { word: 'lambda', desc: 'Letra griega lambda' },
    { word: 'mu', desc: 'Letra griega mu' },
    { word: 'pi', desc: 'Letra griega pi' },
    { word: 'sigma', desc: 'Letra griega sigma' },
    { word: 'omega', desc: 'Letra griega omega' },
    { word: 'quad', desc: 'Espacio ancho quad' },
    { word: 'arrow', desc: 'Flecha derecha' },
    { word: 'approx', desc: 'Aproximadamente igual' },
    { word: 'equiv', desc: 'Equivalente' },
    { word: 'forall', desc: 'Para todo' },
    { word: 'exists', desc: 'Existe' }
];

function initEditor() {
    initFindReplaceBar();
    initVersionHistoryModal();

    codeEditor.addEventListener('input', (e) => {
        updateLineNumbers();
        triggerAutoSave();
        updateAutocompleteSuggestions(e);
        if (!document.getElementById('editorFindBar')?.classList.contains('hidden')) {
            runFindMatches(false);
        }
        clearTimeout(outlineDebounceTimer);
        outlineDebounceTimer = setTimeout(() => {
            parseDocumentOutline(codeEditor.value);
        }, 350);
        triggerLivePreviewCompile();
    });

    codeEditor.addEventListener('scroll', () => {
        lineNumbers.scrollTop = codeEditor.scrollTop;
        if (window.NaTexSyntaxHighlight) window.NaTexSyntaxHighlight.syncScroll();
        positionAutocompletePopup();
    });

    codeEditor.addEventListener('click', () => {
        hideAutocompletePopup();
        updateCursorMetricsOnly();
    });
    codeEditor.addEventListener('keyup', () => updateCursorMetricsOnly());
    codeEditor.addEventListener('focus', () => {
        if (acBlurTimer) {
            clearTimeout(acBlurTimer);
            acBlurTimer = null;
        }
    });
    codeEditor.addEventListener('blur', () => {
        if (acBlurTimer) clearTimeout(acBlurTimer);
        acBlurTimer = setTimeout(() => {
            acBlurTimer = null;
            hideAutocompletePopup();
        }, 180);
    });

    const acPopupEl = document.getElementById('editorAutocompletePopup');
    if (acPopupEl) {
        acPopupEl.addEventListener('mousedown', (e) => {
            // Prevent blur race when clicking popup header/padding/scrollbar
            e.preventDefault();
        });
    }

    codeEditor.addEventListener('keydown', (e) => {
        isUserTyping = true;
        clearTimeout(typingTimeout);
        typingTimeout = setTimeout(() => { isUserTyping = false; }, 2000);

        // Ctrl+Space -> Forzar popup de autocompletado
        if (e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey && (e.code === 'Space' || e.key === ' ')) {
            e.preventDefault();
            updateAutocompleteSuggestions();
            return;
        }

        // 1. Navegación del popup de autocompletado si está visible
        const acPopup = document.getElementById('editorAutocompletePopup');
        if (acPopup && !acPopup.classList.contains('hidden') && acActiveItems.length > 0) {
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                acSelectedIndex = (acSelectedIndex + 1) % acActiveItems.length;
                renderAutocompletePopup();
                return;
            }
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                acSelectedIndex = (acSelectedIndex - 1 + acActiveItems.length) % acActiveItems.length;
                renderAutocompletePopup();
                return;
            }
            if ((e.key === 'Enter' || e.key === 'Tab') && !e.ctrlKey && !e.altKey && !e.metaKey) {
                e.preventDefault();
                applyAutocompleteItem(acActiveItems[acSelectedIndex]);
                return;
            }
            if (e.key === 'Escape') {
                e.preventDefault();
                hideAutocompletePopup();
                return;
            }
        }

        // 2. Auto-cierre de \begin{entorno} al presionar Enter justo después de \begin{entorno}
        if (e.key === 'Enter' && !e.ctrlKey && !e.shiftKey && !e.altKey) {
            const pos = codeEditor.selectionStart;
            if (pos === codeEditor.selectionEnd) {
                const before = codeEditor.value.substring(0, pos);
                const after = codeEditor.value.substring(pos);
                const lineStart = before.lastIndexOf('\n') + 1;
                const currentLine = before.substring(lineStart);
                const beginMatch = currentLine.match(/^(\s*)\\begin\{([a-zA-Z0-9\*]+)\}(\{[^\}]*\})?\s*$/);
                if (beginMatch) {
                    const indent = beginMatch[1] || '';
                    const envName = beginMatch[2];
                    const endTag = `\\end{${envName}}`;
                    const nextChunk = after.substring(0, 150);
                    if (!nextChunk.includes(endTag)) {
                        e.preventDefault();
                        const innerIndent = indent + '    ';
                        const extraItem = (envName === 'itemize' || envName === 'enumerate') ? '\\item ' : '';
                        const insertion = `\n${innerIndent}${extraItem}\n${indent}${endTag}`;
                        const newCursor = pos + 1 + innerIndent.length + extraItem.length;
                        editorInsertTextUndoSafe(codeEditor, pos, pos, insertion, newCursor, newCursor);
                        updateLineNumbers();
                        triggerAutoSave();
                        hideAutocompletePopup();
                        return;
                    }
                }
            }
        }

        if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
            // Intentar expandir snippet rápido antes de insertar tabulación
            if (window.NaTexEditorPro && typeof window.NaTexEditorPro.tryExpandSnippet === 'function') {
                if (window.NaTexEditorPro.tryExpandSnippet(codeEditor, e)) {
                    hideAutocompletePopup();
                    return;
                }
            }
            e.preventDefault();
            const start = codeEditor.selectionStart;
            const end = codeEditor.selectionEnd;
            editorInsertTextUndoSafe(codeEditor, start, end, '    ', start + 4, start + 4);
            updateLineNumbers();
            triggerAutoSave();
            return;
        }

        // Auto-pairing delegable a Editor Pro (paréntesis, corchetes, llaves, $, ", Backspace)
        if (window.NaTexEditorPro && typeof window.NaTexEditorPro.handleAutoPairKey === 'function') {
            if (window.NaTexEditorPro.handleAutoPairKey(codeEditor, e)) {
                return;
            }
        }

        // Atajo Ctrl+/ (o Cmd+/) para comentar/descomentar líneas (% en LaTeX, // en Typst)
        if ((e.ctrlKey || e.metaKey) && e.key === '/') {
            e.preventDefault();
            const val = codeEditor.value;
            const start = codeEditor.selectionStart;
            const end = codeEditor.selectionEnd;
            const lineStart = val.lastIndexOf('\n', start - 1) + 1;
            let lineEnd = val.indexOf('\n', end);
            if (lineEnd === -1) lineEnd = val.length;

            const isTypst = typeof isTypstProject === 'function' && isTypstProject();
            const prefix = isTypst ? '//' : '%';
            const prefixRegex = isTypst ? /^(\s*)\/\/\s?/ : /^(\s*)%\s?/;

            const block = val.substring(lineStart, lineEnd);
            const lines = block.split('\n');
            const allCommented = lines.every(l => l.trim().startsWith(prefix));
            const toggled = lines.map(l => {
                if (allCommented) {
                    return l.replace(prefixRegex, '$1');
                }
                return prefix + ' ' + l;
            }).join('\n');

            editorInsertTextUndoSafe(codeEditor, lineStart, lineEnd, toggled, lineStart, lineStart + toggled.length);
            updateLineNumbers();
            triggerAutoSave();
            triggerLivePreviewCompile();
            return;
        }

        // Auto-cierre inteligente de llaves { } en LaTeX
        if (e.key === '{' && !e.ctrlKey && !e.altKey && !e.metaKey) {
            const start = codeEditor.selectionStart;
            const end = codeEditor.selectionEnd;
            if (start !== end) {
                e.preventDefault();
                const selected = codeEditor.value.substring(start, end);
                editorInsertTextUndoSafe(codeEditor, start, end, '{' + selected + '}', start + 1, end + 1);
                updateLineNumbers();
                triggerAutoSave();
            }
        }

        // Atajo Alt+Z para conmutar Word Wrap (ajuste de texto al recuadro)
        if (e.altKey && (e.key === 'z' || e.key === 'Z')) {
            e.preventDefault();
            setWordWrap(!isWordWrapEnabled, true);
            const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
            showToast(isWordWrapEnabled ? 
                (isEn ? 'Word wrap: ON' : 'Ajuste de texto: ACTIVADO') : 
                (isEn ? 'Word wrap: OFF' : 'Ajuste de texto: DESACTIVADO'), 'info');
            return;
        }
    });

    // Atajos globales para compilar (respetando rebind en custom_keybindings), F5 y Buscar/Reemplazar (Ctrl+F, Ctrl+H)
    window.addEventListener('keydown', (e) => {
        if (window.__natexRecordingShortcut) return;

        const getBound = (id, def) => {
            if (typeof window.natexGetActiveKeybinding === 'function') {
                return window.natexGetActiveKeybinding(id) || def;
            }
            const custom = window.natexFeaturePrefs && window.natexFeaturePrefs.custom_keybindings;
            return (custom && typeof custom[id] === 'string' && custom[id].trim()) ? custom[id].trim() : def;
        };

        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 's' || e.key === 'S' || e.code === 'KeyS' || e.keyCode === 83)) {
            if (getBound('compile', 'Ctrl+S').toUpperCase() === 'CTRL+S') {
                e.preventDefault();
                e.stopPropagation();
                if (typeof compileDocument === 'function') {
                    compileDocument();
                }
                return false;
            }
            return;
        }

        if (e.key === 'F5' || e.code === 'F5' || e.keyCode === 116) {
            if (!e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
                e.preventDefault();
                e.stopPropagation();
                if (typeof compileDocument === 'function') {
                    compileDocument();
                }
                return false;
            }
        }

        // Ctrl+F -> Abrir barra de búsqueda del editor (NO capturar Ctrl+Shift+F -> búsqueda global)
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'f' || e.key === 'F' || e.code === 'KeyF')) {
            if (!document.body.classList.contains('view-home') && getBound('find', 'Ctrl+F').toUpperCase() === 'CTRL+F') {
                e.preventDefault();
                e.stopPropagation();
                openFindReplaceBar(false);
                return false;
            }
        }

        // Ctrl+H -> Abrir barra de búsqueda y reemplazo del editor
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'h' || e.key === 'H' || e.code === 'KeyH')) {
            if (!document.body.classList.contains('view-home') && getBound('replace', 'Ctrl+H').toUpperCase() === 'CTRL+H') {
                e.preventDefault();
                e.stopPropagation();
                openFindReplaceBar(true);
                return false;
            }
        }

        // Alt+Z -> Conmutar Word Wrap (si estamos en vista editor)
        if (e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey && (e.key === 'z' || e.key === 'Z')) {
            if (!document.body.classList.contains('view-home') && getBound('toggle_wrap', 'Alt+Z').toUpperCase() === 'ALT+Z') {
                e.preventDefault();
                e.stopPropagation();
                setWordWrap(!isWordWrapEnabled, true);
                const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
                showToast(isWordWrapEnabled ? 
                    (isEn ? 'Word wrap: ON' : 'Ajuste de texto: ACTIVADO') : 
                    (isEn ? 'Word wrap: OFF' : 'Ajuste de texto: DESACTIVADO'), 'info');
                return false;
            }
        }
    }, true);

    // Inicializar estado de Word Wrap, Syntax Highlight y observar cambios de tamaño del contenedor
    setWordWrap(isWordWrapEnabled, false);
    if (window.NaTexSyntaxHighlight) window.NaTexSyntaxHighlight.init();
    if (window.ResizeObserver && codeEditor) {
        let wrapResizeTimer = null;
        const ro = new ResizeObserver(() => {
            if (isWordWrapEnabled) {
                clearTimeout(wrapResizeTimer);
                wrapResizeTimer = setTimeout(() => {
                    updateLineNumbers();
                    positionAutocompletePopup();
                }, 35);
            } else {
                positionAutocompletePopup();
            }
        });
        ro.observe(codeEditor);
    }
}

// =========================================================================
// PUNTO 1: BUSCADOR Y REEMPLAZO FLOTANTE (Ctrl+F / Ctrl+H)
// =========================================================================
function initFindReplaceBar() {
    const btnToggle = document.getElementById('btnToggleFindBar');
    const btnToggleRep = document.getElementById('btnToggleReplaceRow');
    const findInput = document.getElementById('findInput');
    const replaceInput = document.getElementById('replaceInput');
    const btnCase = document.getElementById('btnFindCase');
    const btnPrev = document.getElementById('btnFindPrev');
    const btnNext = document.getElementById('btnFindNext');
    const btnClose = document.getElementById('btnCloseFindBar');
    const btnRepOne = document.getElementById('btnReplaceOne');
    const btnRepAll = document.getElementById('btnReplaceAll');

    if (btnToggle) {
        btnToggle.onclick = () => {
            const bar = document.getElementById('editorFindBar');
            if (bar && !bar.classList.contains('hidden')) {
                closeFindReplaceBar();
            } else {
                openFindReplaceBar(false);
            }
        };
    }

    if (btnToggleRep) {
        btnToggleRep.onclick = () => {
            const repRow = document.getElementById('replaceRow');
            if (!repRow) return;
            const isHidden = repRow.classList.toggle('hidden');
            btnToggleRep.innerHTML = typeof window.natexIcon === 'function' ? window.natexIcon(isHidden ? 'chevronRight' : 'chevronDown', 13) : (isHidden ? '>' : 'v');
            if (!isHidden && replaceInput) replaceInput.focus();
        };
    }

    if (btnCase) {
        btnCase.onclick = () => {
            findCaseSensitive = !findCaseSensitive;
            btnCase.classList.toggle('active', findCaseSensitive);
            runFindMatches(true);
        };
    }

    if (findInput) {
        findInput.addEventListener('input', () => runFindMatches(true));
        findInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                navigateFindMatch(e.shiftKey ? -1 : 1);
            } else if (e.key === 'Escape') {
                e.preventDefault();
                closeFindReplaceBar();
            }
        });
    }

    if (replaceInput) {
        replaceInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                replaceCurrentMatch();
            } else if (e.key === 'Escape') {
                e.preventDefault();
                closeFindReplaceBar();
            }
        });
    }

    if (btnPrev) btnPrev.onclick = () => navigateFindMatch(-1);
    if (btnNext) btnNext.onclick = () => navigateFindMatch(1);
    if (btnClose) btnClose.onclick = () => closeFindReplaceBar();
    if (btnRepOne) btnRepOne.onclick = () => replaceCurrentMatch();
    if (btnRepAll) btnRepAll.onclick = () => replaceAllMatches();
}

function openFindReplaceBar(showReplace = false) {
    const bar = document.getElementById('editorFindBar');
    const repRow = document.getElementById('replaceRow');
    const btnToggleRep = document.getElementById('btnToggleReplaceRow');
    const findInput = document.getElementById('findInput');
    if (!bar || !findInput) return;

    bar.classList.remove('hidden');
    if (repRow) {
        if (showReplace) {
            repRow.classList.remove('hidden');
            if (btnToggleRep) btnToggleRep.innerHTML = typeof window.natexIcon === 'function' ? window.natexIcon('chevronDown', 13) : 'v';
        }
    }

    const selStart = codeEditor.selectionStart;
    const selEnd = codeEditor.selectionEnd;
    if (selStart !== selEnd) {
        const selectedText = codeEditor.value.substring(selStart, selEnd);
        if (selectedText && !selectedText.includes('\n') && selectedText.length < 120) {
            findInput.value = selectedText;
        }
    }

    findInput.focus();
    findInput.select();
    runFindMatches(false);
}

function closeFindReplaceBar() {
    const bar = document.getElementById('editorFindBar');
    if (bar) bar.classList.add('hidden');
    if (typeof window.setEditorFindHighlights === 'function') {
        window.setEditorFindHighlights('', false);
    }
    codeEditor.focus();
}

function runFindMatches(selectFirst = false) {
    const findInput = document.getElementById('findInput');
    const countSpan = document.getElementById('findMatchCount');
    if (!findInput || !countSpan) return;

    const query = findInput.value;
    findMatches = [];
    if (!query) {
        findCurrentIdx = -1;
        countSpan.textContent = '0/0';
        if (typeof window.setEditorFindHighlights === 'function') {
            window.setEditorFindHighlights('', false);
        }
        return;
    }

    if (typeof window.setEditorFindHighlights === 'function') {
        window.setEditorFindHighlights(query, findCaseSensitive);
    }

    const text = codeEditor.value;
    const hay = findCaseSensitive ? text : text.toLowerCase();
    const needle = findCaseSensitive ? query : query.toLowerCase();

    let pos = 0;
    while (pos <= hay.length - needle.length) {
        const idx = hay.indexOf(needle, pos);
        if (idx === -1) break;
        findMatches.push({ start: idx, end: idx + needle.length });
        pos = idx + (needle.length || 1);
    }

    if (findMatches.length === 0) {
        findCurrentIdx = -1;
        countSpan.textContent = '0/0';
        return;
    }

    if (findCurrentIdx < 0 || findCurrentIdx >= findMatches.length) {
        const curPos = codeEditor.selectionStart;
        const nextIdx = findMatches.findIndex(m => m.start >= curPos);
        findCurrentIdx = nextIdx !== -1 ? nextIdx : 0;
    }

    countSpan.textContent = `${findCurrentIdx + 1}/${findMatches.length}`;
    if (selectFirst) {
        highlightFindMatch(findMatches[findCurrentIdx], false);
    }
}

function navigateFindMatch(delta) {
    if (findMatches.length === 0) {
        runFindMatches(true);
        return;
    }
    findCurrentIdx = (findCurrentIdx + delta + findMatches.length) % findMatches.length;
    const countSpan = document.getElementById('findMatchCount');
    if (countSpan) countSpan.textContent = `${findCurrentIdx + 1}/${findMatches.length}`;
    highlightFindMatch(findMatches[findCurrentIdx], true);
}

function highlightFindMatch(match, focusEditor = false) {
    if (!match) return;
    const lineNum = codeEditor.value.substring(0, match.start).split('\n').length;
    let targetScroll = 0;
    const lineElem = lineNumbers && lineNumbers.children && lineNumbers.children[lineNum - 1];
    if (lineElem && typeof lineElem.offsetTop === 'number') {
        targetScroll = Math.max(0, lineElem.offsetTop - 115);
    } else {
        const lineHeight = 23;
        targetScroll = Math.max(0, (lineNum - 5) * lineHeight);
    }
    codeEditor.scrollTop = targetScroll;
    lineNumbers.scrollTop = targetScroll;
    if (window.NaTexSyntaxHighlight) window.NaTexSyntaxHighlight.syncScroll();
    if (focusEditor) codeEditor.focus();
    codeEditor.setSelectionRange(match.start, match.end);
    if (window.NaTexSyntaxHighlight) window.NaTexSyntaxHighlight.updateActiveLine();
}

function replaceCurrentMatch() {
    const findInput = document.getElementById('findInput');
    const replaceInput = document.getElementById('replaceInput');
    if (!findInput || !replaceInput || !findInput.value) return;

    if (findMatches.length === 0) {
        runFindMatches(true);
        if (findMatches.length === 0) return;
    }

    if (findCurrentIdx < 0 || findCurrentIdx >= findMatches.length) {
        findCurrentIdx = 0;
    }

    const match = findMatches[findCurrentIdx];
    const repText = replaceInput.value;
    const newCursor = match.start + repText.length;
    editorInsertTextUndoSafe(codeEditor, match.start, match.end, repText, newCursor, newCursor);
    updateLineNumbers();
    triggerAutoSave();
    runFindMatches(true);
}

function replaceAllMatches() {
    const findInput = document.getElementById('findInput');
    const replaceInput = document.getElementById('replaceInput');
    if (!findInput || !replaceInput || !findInput.value) return;

    runFindMatches(false);
    const total = findMatches.length;
    if (total === 0) return;

    const repText = replaceInput.value;
    let updated = codeEditor.value;
    for (let i = findMatches.length - 1; i >= 0; i--) {
        const m = findMatches[i];
        updated = updated.substring(0, m.start) + repText + updated.substring(m.end);
    }
    codeEditor.value = updated;
    updateLineNumbers();
    triggerAutoSave();
    runFindMatches(false);

    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    showToast(
        isEn ? `Replaced ${total} occurrences` : `Se reemplazaron ${total} coincidencias`,
        'success'
    );
}

// =========================================================================
// PUNTO 2: AUTOCOMPLETADO INTELIGENTE (LaTeX + Typst + Caret Mirror)
// =========================================================================
// Cache cross-file labels & bibitems per project (debounced background fetch)
let _projectRefsCache = { project: '', typst: false, ts: 0, labels: [], bibitems: [], inflight: false };
let _projectRefsTimer = null;

function scheduleProjectRefBibScan(isTypst) {
    if (typeof currentProject === 'undefined' || !currentProject) return;
    const proj = currentProject;
    const now = Date.now();
    if (_projectRefsCache.project === proj && _projectRefsCache.typst === !!isTypst && (now - _projectRefsCache.ts) < 15000) {
        return;
    }
    if (_projectRefsCache.inflight && _projectRefsCache.project === proj) return;
    clearTimeout(_projectRefsTimer);
    _projectRefsTimer = setTimeout(async () => {
        if (_projectRefsCache.inflight && _projectRefsCache.project === proj) return;
        _projectRefsCache.inflight = true;
        try {
            const labels = [];
            const seenLabels = new Set();
            const bibitems = [];
            const seenBib = new Set();

            if (isTypst) {
                const res = await fetch(`/api/project/search?name=${encodeURIComponent(proj)}&q=${encodeURIComponent('<')}&case=1`);
                if (res.ok) {
                    const data = await res.json();
                    const list = Array.isArray(data.matches) ? data.matches : [];
                    const re = /<([a-zA-Z][a-zA-Z0-9_.:-]*)>/g;
                    list.forEach(item => {
                        const file = item && item.file ? String(item.file) : '';
                        if (!file.toLowerCase().endsWith('.typ')) return;
                        const text = item && item.text ? String(item.text) : '';
                        let m;
                        re.lastIndex = 0;
                        while ((m = re.exec(text)) !== null) {
                            const lbl = m[1].trim();
                            if (lbl && !seenLabels.has(lbl)) {
                                seenLabels.add(lbl);
                                labels.push({ key: lbl, file });
                            }
                        }
                    });
                }
            } else {
                const [lblRes, bibRes] = await Promise.all([
                    fetch(`/api/project/search?name=${encodeURIComponent(proj)}&q=${encodeURIComponent('\\label{')}&case=1`).catch(() => null),
                    fetch(`/api/project/search?name=${encodeURIComponent(proj)}&q=${encodeURIComponent('\\bibitem')}&case=1`).catch(() => null)
                ]);
                if (lblRes && lblRes.ok) {
                    const data = await lblRes.json();
                    const list = Array.isArray(data.matches) ? data.matches : [];
                    const labelRe = /\\label\{([^,\}\s]+)\}/g;
                    list.forEach(item => {
                        const file = item && item.file ? String(item.file) : '';
                        const text = item && item.text ? String(item.text) : '';
                        let m;
                        labelRe.lastIndex = 0;
                        while ((m = labelRe.exec(text)) !== null) {
                            const lbl = m[1].trim();
                            if (lbl && !seenLabels.has(lbl)) {
                                seenLabels.add(lbl);
                                labels.push({ key: lbl, file });
                            }
                        }
                    });
                }
                if (bibRes && bibRes.ok) {
                    const data = await bibRes.json();
                    const list = Array.isArray(data.matches) ? data.matches : [];
                    const bibRe = /\\bibitem(?:\[[^\]]*\])?\{([^,\}\s]+)\}/g;
                    list.forEach(item => {
                        const file = item && item.file ? String(item.file) : '';
                        const text = item && item.text ? String(item.text) : '';
                        let m;
                        bibRe.lastIndex = 0;
                        while ((m = bibRe.exec(text)) !== null) {
                            const bkey = m[1].trim();
                            if (bkey && !seenBib.has(bkey)) {
                                seenBib.add(bkey);
                                bibitems.push({ key: bkey, type: 'bibitem', title: '', file });
                            }
                        }
                    });
                }
            }

            if (typeof currentProject !== 'undefined' && currentProject === proj) {
                _projectRefsCache = { project: proj, typst: !!isTypst, ts: Date.now(), labels, bibitems, inflight: false };
            } else {
                _projectRefsCache.inflight = false;
            }
        } catch (_) {
            _projectRefsCache.inflight = false;
        }
    }, 150);
}

function collectDocumentLabelsAndBibitems() {
    const code = codeEditor.value || '';
    const labels = [];
    const seenLabels = new Set();
    const labelMeta = new Map();
    const labelRe = /\\label\{([^,\}\s]+)\}/g;
    let m;
    while ((m = labelRe.exec(code)) !== null) {
        const lbl = m[1].trim();
        if (lbl && !seenLabels.has(lbl)) {
            seenLabels.add(lbl);
            labels.push(lbl);
        }
    }

    const bibitems = [];
    const seenBib = new Set();
    const bibitemRe = /\\bibitem(?:\[[^\]]*\])?\{([^,\}\s]+)\}/g;
    while ((m = bibitemRe.exec(code)) !== null) {
        const bkey = m[1].trim();
        if (bkey && !seenBib.has(bkey)) {
            seenBib.add(bkey);
            bibitems.push({ key: bkey, type: 'bibitem', title: (typeof currentLanguage !== 'undefined' && currentLanguage === 'en') ? 'Defined in document' : 'Definido en el documento', file: currentOpenFile || 'main.tex' });
        }
    }

    if (typeof currentProject !== 'undefined' && _projectRefsCache.project === currentProject && !_projectRefsCache.typst) {
        _projectRefsCache.labels.forEach(entry => {
            if (entry && entry.key && !seenLabels.has(entry.key)) {
                seenLabels.add(entry.key);
                labels.push(entry.key);
                if (entry.file) labelMeta.set(entry.key, entry.file);
            }
        });
        _projectRefsCache.bibitems.forEach(b => {
            if (b && b.key && !seenBib.has(b.key)) {
                seenBib.add(b.key);
                bibitems.push({ key: b.key, type: 'bibitem', title: '', file: b.file || '' });
            }
        });
    }
    return { labels, labelMeta, bibitems };
}

function collectTypstLabels() {
    const code = codeEditor.value || '';
    const labels = [];
    const labelMeta = new Map();
    const seen = new Set();
    const re = /<([a-zA-Z][a-zA-Z0-9_.:-]*)>/g;
    let m;
    while ((m = re.exec(code)) !== null) {
        const lbl = m[1].trim();
        if (lbl && !seen.has(lbl)) {
            seen.add(lbl);
            labels.push(lbl);
        }
    }
    if (typeof currentProject !== 'undefined' && _projectRefsCache.project === currentProject && _projectRefsCache.typst) {
        _projectRefsCache.labels.forEach(entry => {
            if (entry && entry.key && !seen.has(entry.key)) {
                seen.add(entry.key);
                labels.push(entry.key);
                if (entry.file) labelMeta.set(entry.key, entry.file);
            }
        });
    }
    return { labels, labelMeta };
}

function isInsideTypstMathMode(textBefore) {
    let count = 0;
    let inLineComment = false;
    let inBlockComment = 0;
    for (let i = 0; i < textBefore.length; i++) {
        const ch = textBefore[i];
        const next = textBefore[i + 1];
        if (inLineComment) {
            if (ch === '\n') inLineComment = false;
            continue;
        }
        if (inBlockComment > 0) {
            if (ch === '/' && next === '*') { inBlockComment++; i++; }
            else if (ch === '*' && next === '/') { inBlockComment--; i++; }
            continue;
        }
        if (ch === '/' && next === '/') { inLineComment = true; i++; continue; }
        if (ch === '/' && next === '*') { inBlockComment++; i++; continue; }
        if (ch === '\\') { i++; continue; }
        if (ch === '$') count++;
    }
    return (count % 2) === 1;
}

function getCaretCoordinatesInEditor(editor, pos) {
    if (!editor) return null;
    if (!acCaretMirror) {
        acCaretMirror = document.createElement('div');
        acCaretMirror.id = 'editorCaretMirror';
        acCaretMirror.setAttribute('aria-hidden', 'true');
        acCaretMirror.style.position = 'fixed';
        acCaretMirror.style.top = '-9999px';
        acCaretMirror.style.left = '-9999px';
        acCaretMirror.style.visibility = 'hidden';
        acCaretMirror.style.pointerEvents = 'none';
        acCaretMirror.style.overflow = 'hidden';
        acCaretMirror.style.contain = 'layout style';
        document.body.appendChild(acCaretMirror);
    }

    const cs = window.getComputedStyle(editor);
    const props = [
        'boxSizing', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle',
        'fontVariant', 'letterSpacing', 'wordSpacing', 'lineHeight',
        'textIndent', 'textTransform', 'paddingTop', 'paddingRight',
        'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth',
        'borderBottomWidth', 'borderLeftWidth', 'tabSize'
    ];
    for (let i = 0; i < props.length; i++) {
        acCaretMirror.style[props[i]] = cs[props[i]];
    }
    const isNoWrap = editor.classList.contains('no-wrap');
    acCaretMirror.style.whiteSpace = isNoWrap ? 'pre' : 'pre-wrap';
    acCaretMirror.style.wordBreak = 'normal';
    acCaretMirror.style.overflowWrap = isNoWrap ? 'normal' : 'break-word';
    acCaretMirror.style.width = editor.clientWidth + 'px';

    const textBefore = editor.value.substring(0, pos);
    acCaretMirror.textContent = textBefore;

    const marker = document.createElement('span');
    marker.textContent = editor.value.substring(pos, pos + 1) || '\u200b';
    acCaretMirror.appendChild(marker);

    const lineHeight = parseFloat(cs.lineHeight) || 23;
    const x = marker.offsetLeft - editor.scrollLeft;
    const y = marker.offsetTop - editor.scrollTop;

    acCaretMirror.textContent = '';
    return { x, y, lineHeight };
}

function positionAutocompletePopup() {
    const popup = document.getElementById('editorAutocompletePopup');
    const wrapper = document.getElementById('editorWrapper');
    if (!popup || !wrapper || !codeEditor || popup.classList.contains('hidden')) return;

    const pos = codeEditor.selectionStart || 0;
    const coords = getCaretCoordinatesInEditor(codeEditor, pos);
    if (!coords) return;

    const editorRect = codeEditor.getBoundingClientRect();
    const wrapperRect = wrapper.getBoundingClientRect();

    // Anchor coordinates relative to #editorWrapper
    const rawLeft = (editorRect.left - wrapperRect.left) + coords.x;
    const rawTop = (editorRect.top - wrapperRect.top) + coords.y;

    popup.style.bottom = 'auto';
    const popupW = popup.offsetWidth || Math.min(440, wrapper.clientWidth - 24);
    const popupH = popup.offsetHeight || 200;

    // Clamp horizontally inside #editorWrapper
    const maxLeft = Math.max(8, wrapper.clientWidth - popupW - 12);
    const left = Math.max(8, Math.min(rawLeft, maxLeft));

    // Place below caret; flip above if overflowing bottom of wrapper or viewport
    const spaceBelow = wrapper.clientHeight - (rawTop + coords.lineHeight + 4);
    const vpSpaceBelow = window.innerHeight - (editorRect.top + coords.y + coords.lineHeight + 4);
    let top;
    if (spaceBelow < popupH && rawTop > popupH + 8) {
        top = rawTop - popupH - 4;
    } else if (vpSpaceBelow < popupH && (editorRect.top + coords.y) > popupH + 16) {
        top = rawTop - popupH - 4;
    } else {
        top = rawTop + coords.lineHeight + 4;
    }

    const maxTop = Math.max(4, wrapper.clientHeight - popupH - 4);
    top = Math.max(4, Math.min(top, maxTop));

    popup.style.left = Math.round(left) + 'px';
    popup.style.top = Math.round(top) + 'px';
}

function updateAutocompleteSuggestions() {
    if (window.natexFeaturePrefs && window.natexFeaturePrefs.enable_autocomplete === false) {
        hideAutocompletePopup();
        return;
    }
    if (!codeEditor) return;
    const pos = codeEditor.selectionStart;
    if (pos !== codeEditor.selectionEnd) {
        hideAutocompletePopup();
        return;
    }

    const before = codeEditor.value.substring(0, pos);
    const lineStart = before.lastIndexOf('\n') + 1;
    const lineBefore = before.substring(lineStart);
    const typstMode = typeof isTypstProject === 'function' && isTypstProject();

    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    if (typstMode) {
        // Caso T1: @referencias (labels <...> del documento + claves .bib del proyecto)
        const atMatch = lineBefore.match(/(?:^|[\s(\[{,;])@([a-zA-Z0-9_.:-]*)$/);
        if (atMatch) {
            scheduleProjectRefBibScan(true);
            const prefix = atMatch[1].toLowerCase();
            const replaceStart = pos - atMatch[1].length;
            const { labels, labelMeta } = collectTypstLabels();
            const projectBibs = Array.isArray(window.projectBibEntries) ? window.projectBibEntries : [];

            const combined = [];
            const seen = new Set();
            labels.forEach(lbl => {
                if (!seen.has(lbl)) {
                    seen.add(lbl);
                    const srcFile = labelMeta && labelMeta.get(lbl);
                    const desc = srcFile
                        ? `<${lbl}> • ${srcFile}`
                        : ((isEn ? 'Label <' : 'Etiqueta <') + lbl + '>');
                    combined.push({ key: lbl, desc });
                }
            });
            projectBibs.forEach(b => {
                if (b && b.key && !seen.has(b.key)) {
                    seen.add(b.key);
                    combined.push({ key: b.key, desc: b.title ? `${b.title} (${b.type || 'bib'})` : `@${b.type || 'bib'}` });
                }
            });

            const matches = combined.filter(item => item.key.toLowerCase().includes(prefix));
            if (matches.length > 0) {
                acTriggerInfo = { type: 'typst-ref', replaceStart, replaceEnd: pos };
                acActiveItems = matches.slice(0, 12).map(item => ({
                    title: '@' + item.key,
                    desc: item.desc,
                    insertText: item.key
                }));
                acSelectedIndex = 0;
                renderAutocompletePopup(isEn ? 'Typst References & Citations (@)' : 'Referencias y Citas Typst (@)');
                return;
            }
        }

        // Caso T2: #directivas y funciones Typst
        const hashMatch = lineBefore.match(/(?:^|[\s(\[{,;])(#[a-zA-Z_][a-zA-Z0-9_-]*)$/);
        if (hashMatch) {
            const prefix = hashMatch[1].toLowerCase();
            const replaceStart = pos - hashMatch[1].length;
            const matches = TYPST_DIRECTIVES.filter(d => d.label.toLowerCase().startsWith(prefix) || d.cmd.toLowerCase().startsWith(prefix));
            if (matches.length > 0) {
                acTriggerInfo = { type: 'typst-cmd', replaceStart, replaceEnd: pos };
                acActiveItems = matches.slice(0, 12).map(d => ({
                    title: d.label,
                    desc: d.desc,
                    cmdObj: d
                }));
                acSelectedIndex = 0;
                renderAutocompletePopup(isEn ? 'Typst Directives (#)' : 'Directivas Typst (#)');
                return;
            }
        }

        // Caso T3: Palabras matemáticas dentro de $ ... $
        if (isInsideTypstMathMode(before)) {
            const mathMatch = lineBefore.match(/([a-zA-Z]{2,})$/);
            if (mathMatch) {
                const prefix = mathMatch[1].toLowerCase();
                const replaceStart = pos - mathMatch[1].length;
                const matches = TYPST_MATH_WORDS.filter(w => w.word.toLowerCase().startsWith(prefix) && w.word.toLowerCase() !== prefix);
                if (matches.length > 0) {
                    acTriggerInfo = { type: 'typst-math', replaceStart, replaceEnd: pos };
                    acActiveItems = matches.slice(0, 12).map(w => ({
                        title: w.word,
                        desc: w.desc,
                        insertText: w.word
                    }));
                    acSelectedIndex = 0;
                    renderAutocompletePopup(isEn ? 'Typst Math ($...$)' : 'Matemáticas Typst ($...$)');
                    return;
                }
            }
        }

        hideAutocompletePopup();
        return;
    }

    // Caso A: \begin{prefijo
    const beginMatch = lineBefore.match(/\\begin\{([a-zA-Z0-9\*]*)$/);
    if (beginMatch) {
        const prefix = beginMatch[1].toLowerCase();
        const replaceStart = pos - beginMatch[0].length;
        let replaceEnd = pos;
        if (codeEditor.value.charAt(pos) === '}') replaceEnd = pos + 1;

        const matches = LATEX_ENVIRONMENTS.filter(env => env.name.toLowerCase().startsWith(prefix));
        if (matches.length > 0) {
            acTriggerInfo = { type: 'env', replaceStart, replaceEnd, indent: (lineBefore.match(/^(\s*)/) || ['', ''])[1] };
            acActiveItems = matches.map(env => ({
                title: `\\begin{${env.name}}...\\end{${env.name}}`,
                desc: env.desc,
                env
            }));
            acSelectedIndex = 0;
            renderAutocompletePopup(isEn ? 'LaTeX Environments (Enter or Tab to autocomplete)' : 'Entornos LaTeX (Enter o Tab para autocompletar)');
            return;
        }
    }

    // Caso B: \cite{prefijo (soporta múltiples citas separadas por coma \cite{k1,prefijo)
    const citeMatch = lineBefore.match(/\\(?:cite|parencite|footcite|textcite|citep|citet|autocite|supercite|nocite|Cite)\{([^\}]*)$/);
    if (citeMatch) {
        scheduleProjectRefBibScan(false);
        const fullArg = citeMatch[1];
        const lastComma = fullArg.lastIndexOf(',');
        const keyPrefix = (lastComma !== -1 ? fullArg.substring(lastComma + 1) : fullArg).trim().toLowerCase();
        const replaceStart = pos - (lastComma !== -1 ? (fullArg.length - lastComma - 1) : fullArg.length);
        let replaceEnd = pos;
        if (codeEditor.value.charAt(pos) === '}') replaceEnd = pos + 1;

        const { bibitems } = collectDocumentLabelsAndBibitems();
        const projectBibs = Array.isArray(window.projectBibEntries) ? window.projectBibEntries : [];
        const allBibs = [...projectBibs];
        const existingKeys = new Set(allBibs.map(b => b.key));
        bibitems.forEach(b => { if (!existingKeys.has(b.key)) allBibs.push(b); });

        const matches = allBibs.filter(b => b.key.toLowerCase().includes(keyPrefix));
        if (matches.length > 0) {
            acTriggerInfo = { type: 'cite', replaceStart, replaceEnd };
            acActiveItems = matches.slice(0, 12).map(b => ({
                title: b.key,
                desc: b.title ? `${b.title} (${b.type})` : `@${b.type} • ${b.file}`,
                insertText: `${b.key}}`
            }));
            acSelectedIndex = 0;
            renderAutocompletePopup(isEn ? 'Bibliography Citations (.bib / \\bibitem)' : 'Citas Bibliográficas (.bib / \\bibitem)');
            return;
        }
    }

    // Caso C: \ref{prefijo o \eqref{prefijo
    const refMatch = lineBefore.match(/\\(?:ref|eqref|autoref|pageref|cref|Cref|vref)\{([^\}]*)$/);
    if (refMatch) {
        scheduleProjectRefBibScan(false);
        const prefix = refMatch[1].trim().toLowerCase();
        const replaceStart = pos - refMatch[1].length;
        let replaceEnd = pos;
        if (codeEditor.value.charAt(pos) === '}') replaceEnd = pos + 1;

        const { labels, labelMeta } = collectDocumentLabelsAndBibitems();
        const matches = labels.filter(l => l.toLowerCase().includes(prefix));
        if (matches.length > 0) {
            acTriggerInfo = { type: 'ref', replaceStart, replaceEnd };
            acActiveItems = matches.slice(0, 12).map(lbl => {
                const srcFile = labelMeta && labelMeta.get(lbl);
                return {
                    title: lbl,
                    desc: srcFile ? `\\label{${lbl}} • ${srcFile}` : ((isEn ? 'Label \\label{' : 'Etiqueta \\label{') + lbl + '}'),
                    insertText: `${lbl}}`
                };
            });
            acSelectedIndex = 0;
            renderAutocompletePopup(isEn ? 'Cross References (\\label)' : 'Referencias Cruzadas (\\label)');
            return;
        }
    }

    // Caso D: Comandos LaTeX generales (\sec, \fra, \inc, etc., mínimo 2 letras tras \)
    const cmdMatch = lineBefore.match(/(\\[a-zA-Z]{2,})$/);
    if (cmdMatch) {
        const prefix = cmdMatch[1].toLowerCase();
        const replaceStart = pos - prefix.length;
        const matches = LATEX_COMMANDS.filter(c => {
            const cLower = c.cmd.toLowerCase();
            const lLower = c.label.toLowerCase();
            return (cLower.startsWith(prefix) || lLower.startsWith(prefix)) && cLower !== prefix;
        });
        if (matches.length > 0) {
            acTriggerInfo = { type: 'cmd', replaceStart, replaceEnd: pos };
            acActiveItems = matches.slice(0, 10).map(c => ({
                title: c.label,
                desc: c.desc,
                cmdObj: c
            }));
            acSelectedIndex = 0;
            renderAutocompletePopup(isEn ? 'LaTeX Commands (Tab / Enter)' : 'Comandos LaTeX (Tab / Enter)');
            return;
        }
    }

    hideAutocompletePopup();
}

const AC_DESC_EN = {
    'Lista con viñetas (\\item)': 'Bulleted list (\\item)',
    'Lista numerada (\\item)': 'Numbered list (\\item)',
    'Ecuación numerada en bloque': 'Numbered display equation',
    'Ecuaciones alineadas (&)': 'Aligned equations (&)',
    'Figura flotante con caption': 'Floating figure with caption',
    'Tabla flotante con caption': 'Floating table with caption',
    'Cuadrícula de tabla {c|c}': 'Table grid {c|c}',
    'Matriz con paréntesis ( )': 'Parenthesized matrix ( )',
    'Matriz con corchetes [ ]': 'Bracketed matrix [ ]',
    'Determinante | |': 'Determinant | |',
    'Función definida por tramos': 'Piecewise function',
    'Resumen del documento': 'Document abstract',
    'Diapositiva Beamer': 'Beamer slide',
    'Columnas en Beamer': 'Beamer columns',
    'Bloque centrado': 'Centered block',
    'Cita textual en bloque': 'Block quote',
    'Texto/código sin formato': 'Unformatted text/code',
    'Lienzo de dibujo TikZ': 'TikZ drawing canvas',
    'Parte del documento': 'Document part',
    'Capítulo (book/report)': 'Chapter (book/report)',
    'Sección principal': 'Main section',
    'Subsección': 'Subsection',
    'Sub-subsección': 'Sub-subsection',
    'Párrafo con título': 'Titled paragraph',
    'Tabla de contenidos': 'Table of contents',
    'Título del documento': 'Document title',
    'Autor del documento': 'Document author',
    'Fecha del documento': 'Document date',
    'Renderizar portada/título': 'Render title block',
    'Insertar archivo .tex': 'Insert .tex file',
    'Incluir archivo .tex en nueva pág.': 'Include .tex file on new page',
    'Importar paquete LaTeX': 'Import LaTeX package',
    'Definir nuevo comando': 'Define new command',
    'Nota al pie': 'Footnote',
    'Entorno ecuaciones alineadas': 'Aligned equations environment',
    'Texto en negrita': 'Bold text',
    'Texto en cursiva': 'Italic text',
    'Énfasis (cursiva contextual)': 'Emphasis (contextual italic)',
    'Texto monoespaciado': 'Monospace text',
    'Texto subrayado': 'Underlined text',
    'Texto con color': 'Colored text',
    'Hipervínculo con texto': 'Hyperlink with text',
    'URL formateada': 'Formatted URL',
    'Elemento de lista': 'List item',
    'Insertar imagen': 'Insert image',
    'Cita bibliográfica (.bib)': 'Bibliography citation (.bib)',
    'Referencia cruzada (\\label)': 'Cross reference (\\label)',
    'Referencia a ecuación': 'Equation reference',
    'Etiqueta para referencia': 'Label for reference',
    'Título de figura o tabla': 'Figure or table caption',
    'Archivo BibTeX (.bib)': 'BibTeX file (.bib)',
    'Fracción matemática': 'Math fraction',
    'Raíz cuadrada': 'Square root',
    'Sumatoria': 'Summation',
    'Integral definida': 'Definite integral',
    'Límite': 'Limit',
    'Negrita matemática': 'Math bold',
    'Romana matemática': 'Math roman',
    'Pizarra (R, N, Z, C)': 'Blackboard bold (R, N, Z, C)',
    'Caligráfica matemática': 'Math calligraphic',
    'Delimitadores escalables': 'Scalable delimiters',
    'Cierre delimitador escalable': 'Closing scalable delimiter',
    'Producto punto': 'Dot product',
    'Producto cruz / por': 'Cross product / times',
    'Derivada parcial': 'Partial derivative',
    'Operador nabla / gradiente': 'Nabla / gradient operator',
    'Infinito': 'Infinity',
    'Aproximadamente igual': 'Approximately equal',
    'Equivalente / idéntico': 'Equivalent / identical',
    'Para todo': 'For all',
    'Existe': 'There exists',
    'Menor o igual': 'Less than or equal',
    'Mayor o igual': 'Greater than or equal',
    'Distinto de': 'Not equal',
    'Flecha derecha': 'Right arrow',
    'Configurar regla de estilo': 'Set style rule',
    'Transformar elementos': 'Transform elements',
    'Declarar variable o función': 'Declare variable or function',
    'Importar paquete o módulo': 'Import package or module',
    'Incluir archivo .typ': 'Include .typ file',
    'Tabla estructurada': 'Structured table',
    'Figura con caption': 'Figure with caption',
    'Cuadrícula de layout': 'Layout grid',
    'Diseño en columnas': 'Multi-column layout',
    'Bibliografía (.bib / .yml)': 'Bibliography (.bib / .yml)',
    'Contenedor de bloque': 'Block container',
    'Rectángulo con borde': 'Bordered rectangle',
    'Alineación de contenido': 'Content alignment',
    'Propiedades de texto': 'Text properties',
    'Encabezado explícito': 'Explicit heading',
    'Salto de página': 'Page break',
    'Salto de columna': 'Column break',
    'Enlace URL': 'URL link',
    'Resaltado de texto': 'Text highlight',
    'Subrayado': 'Underline',
    'Tachado': 'Strikethrough',
    'Énfasis / cursiva': 'Emphasis / italic',
    'Negrita': 'Bold',
    'Secuencia numérica': 'Number sequence',
    'Funciones matemáticas': 'Math functions',
    'Color RGB/hex': 'RGB/hex color',
    'Escala de grises': 'Grayscale',
    'Productoria': 'Product',
    'Fracción frac(a, b)': 'Fraction frac(a, b)',
    'Raíz cuadrada sqrt(x)': 'Square root sqrt(x)',
    'Matriz mat(a, b; c, d)': 'Matrix mat(a, b; c, d)',
    'Vector columna vec(x, y)': 'Column vector vec(x, y)',
    'Función por tramos': 'Piecewise function',
    'Diferencial d': 'Differential d',
    'Operador nabla': 'Nabla operator',
    'Espacio ancho quad': 'Wide space quad',
    'Equivalente': 'Equivalent'
};

function acLocalizeDesc(desc) {
    if (!desc) return '';
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    if (!isEn) return desc;
    if (AC_DESC_EN[desc]) return AC_DESC_EN[desc];
    if (desc.startsWith('Letra griega ')) {
        return 'Greek letter ' + desc.slice('Letra griega '.length).replace('alfa', 'alpha').replace('épsilon', 'epsilon').replace('ípsilon', 'upsilon');
    }
    return desc;
}

function renderAutocompletePopup(headerTitle) {
    const popup = document.getElementById('editorAutocompletePopup');
    if (!popup || acActiveItems.length === 0) {
        hideAutocompletePopup();
        return;
    }
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const currentHeader = headerTitle || popup.getAttribute('data-header') || (isEn ? 'Autocomplete' : 'Autocompletado');
    popup.setAttribute('data-header', currentHeader);

    let html = `<div class="ac-header"><span style="display:inline-flex;align-items:center;gap:4px;">${typeof window.natexIcon === 'function' ? window.natexIcon('sparkles', 12) : ''}${escapeHtml(currentHeader)}</span><span>Enter/Tab</span></div>`;
    acActiveItems.forEach((item, idx) => {
        const activeClass = idx === acSelectedIndex ? ' active' : '';
        html += `
            <div class="ac-item${activeClass}" data-idx="${idx}">
                <span class="ac-item-main">${escapeHtml(item.title)}</span>
                <span class="ac-item-desc">${escapeHtml(acLocalizeDesc(item.desc || ''))}</span>
            </div>
        `;
    });
    popup.innerHTML = html;
    popup.classList.remove('hidden');
    positionAutocompletePopup();

    popup.querySelectorAll('.ac-item').forEach(el => {
        el.onmousedown = (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (acBlurTimer) {
                clearTimeout(acBlurTimer);
                acBlurTimer = null;
            }
            const idx = parseInt(el.getAttribute('data-idx'), 10);
            if (!isNaN(idx) && acActiveItems[idx]) {
                applyAutocompleteItem(acActiveItems[idx]);
            }
        };
    });

    const activeEl = popup.querySelector('.ac-item.active');
    if (activeEl) {
        activeEl.scrollIntoView({ block: 'nearest' });
    }
}

function applyAutocompleteItem(item) {
    if (!item || !acTriggerInfo) return;
    if (acBlurTimer) {
        clearTimeout(acBlurTimer);
        acBlurTimer = null;
    }
    const { type, replaceStart, replaceEnd, indent } = acTriggerInfo;
    const before = codeEditor.value.substring(0, replaceStart);
    const after = codeEditor.value.substring(replaceEnd);

    if (type === 'env' && item.env) {
        const env = item.env;
        const baseIndent = indent || '';
        const extra = env.extraArgs || '';
        const bodyLines = (env.body || '    ').split('\n').map(l => baseIndent + l).join('\n');
        const block = `\\begin{${env.name}}${extra}\n${bodyLines}\n${baseIndent}\\end{${env.name}}`;
        codeEditor.value = before + block + after;
        const firstLineEnd = replaceStart + `\\begin{${env.name}}${extra}\n`.length + (bodyLines.indexOf('\n') !== -1 ? bodyLines.indexOf('\n') : bodyLines.length);
        codeEditor.selectionStart = codeEditor.selectionEnd = firstLineEnd;
    } else if ((type === 'cite' || type === 'ref' || type === 'typst-ref' || type === 'typst-math') && item.insertText) {
        codeEditor.value = before + item.insertText + after;
        const newPos = replaceStart + item.insertText.length;
        codeEditor.selectionStart = codeEditor.selectionEnd = newPos;
    } else if ((type === 'cmd' || type === 'typst-cmd') && item.cmdObj) {
        const c = item.cmdObj;
        codeEditor.value = before + c.cmd + after;
        const newPos = replaceStart + c.cmd.length - (c.cursorBack || 0);
        codeEditor.selectionStart = codeEditor.selectionEnd = newPos;
    }

    hideAutocompletePopup();
    codeEditor.focus();
    updateLineNumbers();
    triggerAutoSave();
    triggerLivePreviewCompile();
}

function hideAutocompletePopup() {
    const popup = document.getElementById('editorAutocompletePopup');
    if (popup) popup.classList.add('hidden');
    acActiveItems = [];
    acTriggerInfo = null;
}

window.updateAutocompleteSuggestions = updateAutocompleteSuggestions;
window.hideAutocompletePopup = hideAutocompletePopup;
window.positionAutocompletePopup = positionAutocompletePopup;


let livePreviewTimer = null;
function triggerLivePreviewCompile() {
    if (typeof livePreviewEnabled === 'undefined' || !livePreviewEnabled) return;
    if (typeof isTypstProject !== 'function' || !isTypstProject()) return;
    clearTimeout(livePreviewTimer);
    livePreviewTimer = setTimeout(() => {
        if (typeof compileDocument === 'function' && typeof livePreviewEnabled !== 'undefined' && livePreviewEnabled && isTypstProject()) {
            compileDocument({ live: true });
        }
    }, 180);
}
window.triggerLivePreviewCompile = triggerLivePreviewCompile;

function triggerAutoSave() {
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const fileToSave = currentOpenFile;
    if (typeof window.setFileTabDirty === 'function' && fileToSave) {
        window.setFileTabDirty(fileToSave, true);
    }
    editorStatus.innerText = isEn ? 'Saving...' : 'Guardando...';
    editorStatus.style.color = '#FF6B35';
    clearTimeout(autoSaveTimer);

    autoSaveTimer = setTimeout(async () => {
        try {
            const res = await fetch('/api/project/save', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({
                    name: currentProject,
                    file: fileToSave,
                    code: codeEditor.value
                })
            });
            const data = await res.json();
            if (data.success) {
                lastMtime = data.mtime;
                if (typeof window.setFileTabDirty === 'function' && fileToSave) {
                    window.setFileTabDirty(fileToSave, false);
                }
                const enNow = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
                editorStatus.innerHTML = `<span data-i18n="status_auto_saved">${enNow ? 'Auto-saved' : 'Guardado automático'}</span> ${typeof window.natexIcon === 'function' ? window.natexIcon('check', 12, 'nx-icon-ok') : ''}`;
                editorStatus.style.color = '#10B981';
            }
        } catch (err) {
            const enNow = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
            editorStatus.innerText = enNow ? 'Auto-save error' : 'Error al auto-guardar';
            editorStatus.style.color = '#EF4444';
            if (typeof handleHeartbeatFailure === 'function') handleHeartbeatFailure();
        }
    }, 1200);
}

// Sincronización en tiempo real para colaboradores
function setupCollaborationPolling() {
    setInterval(async () => {
        if (isUserTyping || isCompiling) return;
        try {
            const res = await fetch(`/api/project/check_update?name=${encodeURIComponent(currentProject)}&file=${encodeURIComponent(currentOpenFile)}&since=${lastMtime}`);
            if (!res.ok) {
                if (typeof handleHeartbeatFailure === 'function') handleHeartbeatFailure();
                return;
            }
            const data = await res.json();
            if (data.updated) {
                lastMtime = data.mtime;
                const start = codeEditor.selectionStart;
                const end = codeEditor.selectionEnd;
                codeEditor.value = data.code;
                codeEditor.selectionStart = start;
                codeEditor.selectionEnd = end;
                updateLineNumbers();
                const enNow = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
                editorStatus.innerHTML = `${enNow ? 'Synced with collaborator' : 'Sincronizado con colaborador'} ${typeof window.natexIcon === 'function' ? window.natexIcon('check', 12, 'nx-icon-ok') : ''}`;
                editorStatus.style.color = '#10B981';
                setTimeout(() => {
                    const enLater = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
                    editorStatus.innerHTML = `<span data-i18n="status_auto_saved">${enLater ? 'Auto-saved' : 'Guardado automático'}</span> ${typeof window.natexIcon === 'function' ? window.natexIcon('check', 12, 'nx-icon-ok') : ''}`;
                }, 3000);
            }
        } catch (e) {
            if (typeof handleHeartbeatFailure === 'function') handleHeartbeatFailure();
        }
    }, 2500);
}

function updateLineNumbers() {
    if (!codeEditor || !lineNumbers) return;
    const lines = codeEditor.value.split('\n');
    const lineCount = lines.length;

    if (!isWordWrapEnabled) {
        let numsHtml = '';
        for (let i = 1; i <= lineCount; i++) {
            numsHtml += `<div class="line-num" style="height:23px; line-height:23px;">${i}</div>`;
        }
        lineNumbers.innerHTML = numsHtml;
        updateEditorMetrics();
        if (window.NaTexSyntaxHighlight) {
            window.NaTexSyntaxHighlight.refresh();
            if (typeof window.NaTexSyntaxHighlight.syncErrorGutter === 'function') {
                window.NaTexSyntaxHighlight.syncErrorGutter();
            }
        }
        return;
    }

    // Word Wrap Activado: sincronización visual exacta de líneas partidas (Overleaf style)
    const measureBox = document.getElementById('editorLineMeasure');
    // clientWidth del textarea excluye scrollbars pero incluye padding (padding izq 16px + dcha 16px = 32px)
    const editorWidth = Math.max(80, (codeEditor.clientWidth || codeEditor.offsetWidth || 400) - 32);

    if (measureBox) {
        measureBox.style.width = editorWidth + 'px';
        const charWrapThreshold = Math.max(10, Math.floor(editorWidth / 8.5));

        let hasAnyLongLine = false;
        for (let i = 0; i < lineCount; i++) {
            if (lines[i].length > charWrapThreshold) {
                hasAnyLongLine = true;
                break;
            }
        }

        if (!hasAnyLongLine) {
            let numsHtml = '';
            for (let i = 1; i <= lineCount; i++) {
                numsHtml += `<div class="line-num" style="height:23px; line-height:23px;">${i}</div>`;
            }
            lineNumbers.innerHTML = numsHtml;
            updateEditorMetrics();
            if (window.NaTexSyntaxHighlight) window.NaTexSyntaxHighlight.refresh();
            return;
        }

        let measureHtml = '';
        for (let i = 0; i < lineCount; i++) {
            const line = lines[i];
            const escaped = line ? line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;') : '&#8203;';
            measureHtml += `<div class="m-line">${escaped}</div>`;
        }
        measureBox.innerHTML = measureHtml;

        const measuredLines = measureBox.children;
        let numsHtml = '';
        for (let i = 0; i < lineCount; i++) {
            const h = measuredLines[i] ? Math.max(23, measuredLines[i].offsetHeight) : 23;
            numsHtml += `<div class="line-num" style="height:${h}px; line-height:23px;">${i + 1}</div>`;
        }
        lineNumbers.innerHTML = numsHtml;
    } else {
        let numsHtml = '';
        for (let i = 1; i <= lineCount; i++) {
            numsHtml += `<div class="line-num" style="height:23px; line-height:23px;">${i}</div>`;
        }
        lineNumbers.innerHTML = numsHtml;
    }

    updateEditorMetrics();
    if (window.NaTexSyntaxHighlight) window.NaTexSyntaxHighlight.refresh();
}

// =========================================================================
// PUNTO 3: CONTADOR EN VIVO DE PALABRAS, CARACTERES Y LÍNEA/COLUMNA
// =========================================================================
function updateCursorMetricsOnly() {
    const cursorSpan = document.getElementById('metricCursorPos');
    if (!cursorSpan || !codeEditor) return;
    const pos = codeEditor.selectionStart || 0;
    const before = codeEditor.value.substring(0, pos);
    const lines = before.split('\n');
    const ln = lines.length;
    const col = lines[lines.length - 1].length + 1;
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    cursorSpan.innerHTML = `${typeof window.natexIcon === 'function' ? window.natexIcon('pin', 12) : ''} <span>${isEn ? `Ln ${ln}, Col ${col}` : `Lín ${ln}, Col ${col}`}</span>`;
    if (window.NaTexSyntaxHighlight) window.NaTexSyntaxHighlight.updateActiveLine();
}

function updateEditorMetrics() {
    updateCursorMetricsOnly();
    const wordSpan = document.getElementById('metricWordCount');
    const charSpan = document.getElementById('metricCharCount');
    if (!wordSpan || !charSpan || !codeEditor) return;

    const raw = codeEditor.value || '';
    const chars = raw.length;
    const activeFileStr = String(typeof currentOpenFile === 'string' ? currentOpenFile : '').toLowerCase();
    const isTypstDoc = (typeof isTypstProject === 'function' && isTypstProject()) || activeFileStr.endsWith('.typ');

    let cleanText;
    if (isTypstDoc) {
        // Typst: quitar comentarios //, /* ... */, directivas #import/#include/#set/#show/#let y puntuación de sintaxis
        cleanText = raw
            .replace(/\/\*[\s\S]*?\*\//g, ' ')
            .replace(/\/\/.*$/gm, ' ')
            .replace(/^\s*#(?:import|include|set|show|let)\b[^\n]*/gm, ' ')
            .replace(/#[a-zA-Z_][a-zA-Z0-9_-]*/g, ' ')
            .replace(/<[a-zA-Z][a-zA-Z0-9_.:-]*>/g, ' ')
            .replace(/[\{\}\[\]\(\)\$=#*`_~]/g, ' ');
    } else {
        // LaTeX: filtrar comentarios %, entornos de preámbulo y comandos LaTeX para contar palabras reales
        let bodyText = raw;
        const beginDocIdx = bodyText.indexOf('\\begin{document}');
        if (beginDocIdx !== -1) {
            bodyText = bodyText.substring(beginDocIdx + 16);
        }
        const endDocIdx = bodyText.lastIndexOf('\\end{document}');
        if (endDocIdx !== -1) {
            bodyText = bodyText.substring(0, endDocIdx);
        }

        cleanText = bodyText
            .replace(/(^|[^\\])%.*$/gm, '$1 ')
            .replace(/\\(?:begin|end|label|ref|eqref|cite|parencite|usepackage|documentclass|includegraphics|bibliographystyle|bibliography)\{[^\}]*\}/g, ' ')
            .replace(/\\[a-zA-Z@]+(\*?)/g, ' ')
            .replace(/[\{\}\[\]\$\^&_~]/g, ' ');
    }

    const wordsArr = cleanText.trim().split(/\s+/).filter(w => w.length > 0 && /[a-zA-Z0-9áéíóúÁÉÍÓÚñÑüÜ]/.test(w));
    const words = wordsArr.length;

    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    wordSpan.innerHTML = `${typeof window.natexIcon === 'function' ? window.natexIcon('fileText', 12) : ''} <span>${isEn ? `${words} words` : `${words} palabras`}</span>`;
    charSpan.innerHTML = `${typeof window.natexIcon === 'function' ? window.natexIcon('type', 12) : ''} <span>${isEn ? `${chars} chars` : `${chars} caracteres`}</span>`;
}

// =========================================================================
// PUNTO 4: HISTORIAL LOCAL DE VERSIONES / SNAPSHOTS
// =========================================================================
let selectedSnapshotObj = null;

function initVersionHistoryModal() {
    const btnOpen = document.getElementById('btnOpenVersionHistory');
    const btnClose = document.getElementById('btnCloseVersionHistory');
    const btnCreate = document.getElementById('btnCreateManualSnapshot');
    const btnRestore = document.getElementById('btnRestoreSnapshot');

    if (btnOpen) {
        btnOpen.onclick = () => openVersionHistoryModal();
    }
    if (btnClose) {
        btnClose.onclick = () => {
            const modal = document.getElementById('modalVersionHistory');
            if (modal) modal.classList.add('hidden');
        };
    }
    if (btnCreate) {
        btnCreate.onclick = async () => {
            const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
            try {
                const res = await fetch('/api/project/snapshot', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({
                        name: currentProject,
                        file: currentOpenFile || 'main.tex',
                        code: codeEditor.value,
                        label: isEn ? 'Manual snapshot' : 'Copia manual'
                    })
                });
                const data = await res.json();
                if (data.success) {
                    showToast(isEn ? 'Snapshot saved' : 'Punto de restauración guardado', 'success');
                    await loadVersionHistoryList();
                }
            } catch (e) {
                showToast(String(e), 'error');
            }
        };
    }
    if (btnRestore) {
        btnRestore.onclick = async () => {
            if (!selectedSnapshotObj || typeof selectedSnapshotObj.code !== 'string') return;
            const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
            const confirmed = await showAppConfirm({
                title: isEn ? 'Restore Version' : 'Restaurar Versión',
                message: isEn
                    ? `Restore "${currentOpenFile || 'main.tex'}" to the version from ${new Date(selectedSnapshotObj.timestamp * 1000).toLocaleString()}?`
                    : `¿Deseas restaurar "${currentOpenFile || 'main.tex'}" a la versión del ${new Date(selectedSnapshotObj.timestamp * 1000).toLocaleString()}?`,
                confirmText: isEn ? 'Restore' : 'Restaurar',
                cancelText: isEn ? 'Cancel' : 'Cancelar',
                danger: false
            });
            if (!confirmed) return;

            editorInsertTextUndoSafe(codeEditor, 0, codeEditor.value.length, selectedSnapshotObj.code, 0, 0);
            updateLineNumbers();
            triggerAutoSave();
            parseDocumentOutline(codeEditor.value);
            const modal = document.getElementById('modalVersionHistory');
            if (modal) modal.classList.add('hidden');
            showToast(isEn ? 'Version restored' : 'Versión restaurada correctamente', 'success');
        };
    }
}

async function openVersionHistoryModal() {
    const modal = document.getElementById('modalVersionHistory');
    const fileSpan = document.getElementById('historyModalFileName');
    if (!modal) return;
    if (fileSpan) fileSpan.textContent = currentOpenFile || 'main.tex';
    modal.classList.remove('hidden');
    await loadVersionHistoryList();
}

async function loadVersionHistoryList() {
    const listDiv = document.getElementById('historySnapshotsList');
    const previewArea = document.getElementById('historyPreviewCode');
    const previewHeader = document.getElementById('historyPreviewHeader');
    const btnRestore = document.getElementById('btnRestoreSnapshot');
    if (!listDiv) return;

    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    listDiv.innerHTML = `<div style="padding:14px; font-size:12px; color:var(--text-muted);">${isEn ? 'Loading versions...' : 'Cargando historial...'}</div>`;
    selectedSnapshotObj = null;
    if (previewArea) previewArea.value = '';
    if (btnRestore) btnRestore.classList.add('hidden');

    try {
        const res = await fetch(`/api/project/history?name=${encodeURIComponent(currentProject)}&file=${encodeURIComponent(currentOpenFile || 'main.tex')}`);
        const data = await res.json();
        const snaps = data.snapshots || [];

        if (snaps.length === 0) {
            listDiv.innerHTML = `
                <div style="padding:18px 12px; text-align:center; font-size:12px; color:var(--text-muted);">
                    ${isEn
                        ? 'No snapshots yet for this file. Compile (Ctrl+S) or click "Save snapshot now" above.'
                        : 'Aún no hay copias guardadas de este archivo. Compila el documento (Ctrl+S) o pulsa "Guardar copia ahora".'}
                </div>
            `;
            return;
        }

        listDiv.innerHTML = '';
        snaps.forEach((s, idx) => {
            const card = document.createElement('div');
            card.className = 'history-snap-item' + (idx === 0 ? ' active' : '');
            const dateStr = s.timestamp ? new Date(s.timestamp * 1000).toLocaleString() : '';
            card.innerHTML = `
                <div style="font-size:12px; font-weight:600; color:var(--text-main); margin-bottom:2px;">${escapeHtml(s.label || 'Snapshot')}</div>
                <div style="font-size:11px; color:var(--fox-orange); font-family:monospace; display:flex; align-items:center; gap:4px;">${typeof window.natexIcon === 'function' ? window.natexIcon('clock', 11) : ''} ${escapeHtml(dateStr)}</div>
                <div style="font-size:11px; color:var(--text-muted); margin-top:3px; display:flex; align-items:center; gap:4px;">${typeof window.natexIcon === 'function' ? window.natexIcon('fileGeneric', 11) : ''} ${s.lines || 0} ${isEn ? 'lines' : 'líneas'} • ${s.chars || 0} chars</div>
            `;
            card.onclick = () => {
                listDiv.querySelectorAll('.history-snap-item').forEach(el => el.classList.remove('active'));
                card.classList.add('active');
                selectSnapshotItem(s.id, dateStr);
            };
            listDiv.appendChild(card);
        });

        // Previsualizar automáticamente la versión más reciente
        const firstDate = snaps[0].timestamp ? new Date(snaps[0].timestamp * 1000).toLocaleString() : '';
        await selectSnapshotItem(snaps[0].id, firstDate);
    } catch (e) {
        listDiv.innerHTML = `<div style="padding:12px; color:#ef4444; font-size:12px;">Error: ${escapeHtml(String(e))}</div>`;
    }
}

async function selectSnapshotItem(snapId, dateStr) {
    const previewArea = document.getElementById('historyPreviewCode');
    const previewHeader = document.getElementById('historyPreviewHeader');
    const btnRestore = document.getElementById('btnRestoreSnapshot');
    try {
        const res = await fetch(`/api/project/history_content?name=${encodeURIComponent(currentProject)}&id=${encodeURIComponent(snapId)}`);
        const data = await res.json();
        if (data.success && data.snapshot) {
            selectedSnapshotObj = data.snapshot;
            if (previewArea) previewArea.value = data.snapshot.code || '';
            if (previewHeader) previewHeader.innerHTML = `${typeof window.natexIcon === 'function' ? window.natexIcon('pin', 12) : ''} ${escapeHtml(data.snapshot.label || 'Snapshot')} — ${escapeHtml(dateStr)}`;
            if (btnRestore) btnRestore.classList.remove('hidden');
        }
    } catch (e) {
        console.warn('Error loading snapshot content:', e);
    }
}

// Proyectos
function initSyncTeX() {
    const btnSync = document.getElementById('btnSyncToPdf');
    if (btnSync) {
        btnSync.onclick = () => syncEditorToPdf();
    }
}

async function syncEditorToPdf() {
    const cursor = codeEditor.selectionStart;
    const textBefore = codeEditor.value.substring(0, cursor);
    const currentLine = textBefore.split('\n').length;

    try {
        const res = await fetch(`/api/synctex/forward?project=${encodeURIComponent(currentProject)}&file=${encodeURIComponent(currentOpenFile)}&line=${currentLine}`);
        const data = await res.json();
        if (data.success && data.page) {
            const pageNum = data.page;
            const customViewer = document.getElementById('pdfCustomViewer');
            if (customViewer && !customViewer.classList.contains('hidden') && typeof scrollToPdfPage === 'function') {
                scrollToPdfPage(pageNum, true);
            } else if (typeof pdfViewer !== 'undefined' && pdfViewer) {
                const currentSrc = pdfViewer.src.split('#')[0];
                pdfViewer.src = `${currentSrc}#page=${pageNum}`;
            }

            const dict = i18n[currentLanguage] || i18n.es;
            const isEn = currentLanguage === 'en';
            editorStatus.innerHTML = `${typeof window.natexIcon === 'function' ? window.natexIcon('pin', 12) : ''} ${isEn ? `Line ${currentLine} → p. ${pageNum}` : `Línea ${currentLine} → Pág. ${pageNum}`} ${typeof window.natexIcon === 'function' ? window.natexIcon('check', 12, 'nx-icon-ok') : ''}`;
            editorStatus.style.color = '#10B981';
            setTimeout(() => {
                const curDict = i18n[currentLanguage] || i18n.es;
                editorStatus.innerHTML = `<span data-i18n="status_auto_saved">${curDict.status_auto_saved}</span> ${typeof window.natexIcon === 'function' ? window.natexIcon('check', 12, 'nx-icon-ok') : ''}`;
            }, 2500);
        } else {
            showToast(currentLanguage === 'en' ? 'Compile the document first (Ctrl+S) to generate SyncTeX data.' : 'Compila primero el documento (Ctrl+S) para generar los datos de sincronización SyncTeX.', 'info');
        }
    } catch (e) {
        console.error('Error SyncTeX:', e);
    }
}

