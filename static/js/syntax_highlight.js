/* ==========================================================================
   NaTexR v2 - Offline Instant Syntax Highlighter
   Zero-dependency, XSS-safe, single-pass tokenizers for:
   - LaTeX (.tex, .sty, .cls, .ltx, .dtx, .ins)
   - BibTeX (.bib)
   - Typst (.typ)
   ========================================================================== */
(function (global) {
    'use strict';

    const HTML_ESC_MAP = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    };

    const HTML_ESC_RE = /[&<>"']/;
    const HTML_ESC_GLOBAL_RE = /[&<>"']/g;

    function escapeHtml(str) {
        if (!str) return '';
        const s = typeof str === 'string' ? str : String(str);
        if (!HTML_ESC_RE.test(s)) return s;
        return s.replace(HTML_ESC_GLOBAL_RE, (ch) => HTML_ESC_MAP[ch]);
    }

    function span(cls, text) {
        if (!text) return '';
        return `<span class="${cls}">${escapeHtml(text)}</span>`;
    }

    function isIdentStart(ch) {
        if (!ch) return false;
        const c = ch.charCodeAt(0);
        return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || ch === '_';
    }

    function isIdentChar(ch) {
        if (!ch) return false;
        const c = ch.charCodeAt(0);
        return (
            (c >= 65 && c <= 90) ||
            (c >= 97 && c <= 122) ||
            (c >= 48 && c <= 57) ||
            ch === '_' ||
            ch === '-'
        );
    }

    function isAlpha(ch) {
        if (!ch) return false;
        const c = ch.charCodeAt(0);
        return (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
    }

    function isAlphaNum(ch) {
        if (!ch) return false;
        const c = ch.charCodeAt(0);
        return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57);
    }

    function isDigit(ch) {
        if (!ch) return false;
        const c = ch.charCodeAt(0);
        return c >= 48 && c <= 57;
    }

    function isWhitespace(ch) {
        return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
    }

    function detectLanguage(filename, engine) {
        const name = (
            filename !== undefined && filename !== null
                ? String(filename)
                : (typeof global.currentOpenFile === 'string' ? global.currentOpenFile : '')
        ).toLowerCase();
        const dot = name.lastIndexOf('.');
        const ext = dot !== -1 ? name.slice(dot + 1) : '';

        if (ext === 'bib') return 'bibtex';
        if (ext === 'typ') return 'typst';
        if (ext === 'tex' || ext === 'sty' || ext === 'cls' || ext === 'ltx' || ext === 'dtx' || ext === 'ins') {
            return 'latex';
        }

        if (engine === 'typst') return 'typst';
        if (engine === 'latex') return 'latex';
        if (typeof global.isTypstProject === 'function' && global.isTypstProject()) {
            return 'typst';
        }
        return 'latex';
    }

    /* ----------------------------------------------------------------------
       LATEX TOKENIZER
       ---------------------------------------------------------------------- */
    const LATEX_HEADING_CMDS = new Set([
        '\\part', '\\chapter', '\\section', '\\subsection',
        '\\subsubsection', '\\paragraph', '\\subparagraph'
    ]);

    const LATEX_KEYWORD_CMDS = new Set([
        '\\documentclass', '\\usepackage', '\\RequirePackage', '\\LoadClass',
        '\\input', '\\include', '\\includeonly', '\\bibliography',
        '\\bibliographystyle', '\\addbibresource', '\\printbibliography',
        '\\newcommand', '\\renewcommand', '\\providecommand',
        '\\newenvironment', '\\renewenvironment', '\\DeclareMathOperator',
        '\\def', '\\edef', '\\gdef', '\\xdef', '\\let',
        '\\label', '\\ref', '\\eqref', '\\autoref', '\\pageref', '\\nameref',
        '\\cite', '\\citep', '\\citet', '\\parencite', '\\textcite', '\\footcite',
        '\\nocite', '\\item', '\\caption', '\\title', '\\author', '\\date',
        '\\maketitle', '\\tableofcontents', '\\listoffigures', '\\listoftables',
        '\\appendix', '\\frontmatter', '\\mainmatter', '\\backmatter',
        '\\includegraphics', '\\graphicspath', '\\hypersetup', '\\geometry',
        '\\theoremstyle', '\\newtheorem', '\\setlength', '\\setcounter'
    ]);

    function readLatexBalancedBraces(src, startIdx) {
        if (src[startIdx] !== '{') return -1;
        let depth = 0;
        let i = startIdx;
        while (i < src.length) {
            const ch = src[i];
            if (ch === '\\' && i + 1 < src.length) {
                i += 2;
                continue;
            }
            if (ch === '%') {
                const nl = src.indexOf('\n', i);
                i = nl === -1 ? src.length : nl + 1;
                continue;
            }
            if (ch === '{') depth++;
            else if (ch === '}') {
                depth--;
                if (depth === 0) return i;
            }
            i++;
        }
        return -1;
    }

    function readLatexOptionalBracket(src, startIdx) {
        if (src[startIdx] !== '[') return -1;
        let depth = 0;
        let i = startIdx;
        while (i < src.length) {
            const ch = src[i];
            if (ch === '\\' && i + 1 < src.length) {
                i += 2;
                continue;
            }
            if (ch === '%') {
                const nl = src.indexOf('\n', i);
                i = nl === -1 ? src.length : nl + 1;
                continue;
            }
            if (ch === '\n' && i + 1 < src.length && src[i + 1] === '\n') return -1;
            if (ch === '[') depth++;
            else if (ch === ']') {
                depth--;
                if (depth === 0) return i;
            }
            i++;
        }
        return -1;
    }

    function highlightLatexMathInner(inner) {
        let out = '';
        let i = 0;
        const n = inner.length;
        while (i < n) {
            const ch = inner[i];
            if (ch === '%') {
                const nl = inner.indexOf('\n', i);
                const end = nl === -1 ? n : nl;
                out += span('tok-comment', inner.slice(i, end));
                i = end;
                continue;
            }
            if (ch === '\\') {
                if (i + 1 < n && isAlpha(inner[i + 1])) {
                    let j = i + 2;
                    while (j < n && (isAlpha(inner[j]) || inner[j] === '@')) j++;
                    if (j < n && inner[j] === '*') j++;
                    out += span('tok-math-cmd', inner.slice(i, j));
                    i = j;
                    continue;
                }
                const end = Math.min(n, i + 2);
                out += span('tok-escape', inner.slice(i, end));
                i = end;
                continue;
            }
            if (isDigit(ch) || (ch === '.' && i + 1 < n && isDigit(inner[i + 1]))) {
                let j = i + 1;
                while (j < n && (isDigit(inner[j]) || inner[j] === '.')) j++;
                out += span('tok-number', inner.slice(i, j));
                i = j;
                continue;
            }
            if (ch === '{' || ch === '}' || ch === '[' || ch === ']') {
                out += span('tok-bracket', ch);
                i++;
                continue;
            }
            if (ch === '^' || ch === '_' || ch === '&' || ch === '=' || ch === '+' || ch === '-' || ch === '*' || ch === '/') {
                out += span('tok-math-op', ch);
                i++;
                continue;
            }
            // Accumulate plain math characters
            let j = i + 1;
            while (j < n) {
                const c = inner[j];
                if (
                    c === '%' || c === '\\' || isDigit(c) ||
                    c === '{' || c === '}' || c === '[' || c === ']' ||
                    c === '^' || c === '_' || c === '&' || c === '=' ||
                    c === '+' || c === '-' || c === '*' || c === '/' ||
                    (c === '.' && j + 1 < n && isDigit(inner[j + 1]))
                ) break;
                j++;
            }
            out += escapeHtml(inner.slice(i, j));
            i = j;
        }
        return out;
    }

    function findLatexMathEnd(src, startIdx, closeToken, stopOnBlankLine) {
        let i = startIdx;
        const n = src.length;
        const clen = closeToken.length;
        while (i < n) {
            const ch = src[i];
            if (ch === '\\' && i + 1 < n) {
                if (clen === 2 && closeToken[0] === '\\' && src[i + 1] === closeToken[1]) {
                    return i;
                }
                i += 2;
                continue;
            }
            if (ch === '%') {
                const nl = src.indexOf('\n', i);
                if (nl === -1) return -1;
                i = nl + 1;
                continue;
            }
            if (stopOnBlankLine && ch === '\n') {
                let k = i + 1;
                while (k < n && (src[k] === ' ' || src[k] === '\t' || src[k] === '\r')) k++;
                if (k < n && src[k] === '\n') return -1;
            }
            if (clen === 1 && ch === closeToken) return i;
            if (clen === 2 && ch === closeToken[0] && src[i + 1] === closeToken[1]) return i;
            i++;
        }
        return -1;
    }

    function highlightLatex(src) {
        let out = '';
        let i = 0;
        const n = src.length;

        while (i < n) {
            const ch = src[i];

            // % comment
            if (ch === '%') {
                const nl = src.indexOf('\n', i);
                const end = nl === -1 ? n : nl;
                out += span('tok-comment', src.slice(i, end));
                i = end;
                continue;
            }

            // $$ ... $$ display math
            if (ch === '$' && src[i + 1] === '$') {
                const endIdx = findLatexMathEnd(src, i + 2, '$$', false);
                if (endIdx !== -1) {
                    out += `<span class="tok-math">${span('tok-math-delim', '$$')}${highlightLatexMathInner(src.slice(i + 2, endIdx))}${span('tok-math-delim', '$$')}</span>`;
                    i = endIdx + 2;
                    continue;
                }
                out += span('tok-math-delim', '$$');
                i += 2;
                continue;
            }

            // $ ... $ inline math
            if (ch === '$') {
                const endIdx = findLatexMathEnd(src, i + 1, '$', true);
                if (endIdx !== -1) {
                    out += `<span class="tok-math">${span('tok-math-delim', '$')}${highlightLatexMathInner(src.slice(i + 1, endIdx))}${span('tok-math-delim', '$')}</span>`;
                    i = endIdx + 1;
                    continue;
                }
                out += span('tok-math-delim', '$');
                i++;
                continue;
            }

            // Backslash sequences
            if (ch === '\\') {
                // \[ ... \] display math
                if (src[i + 1] === '[') {
                    const endIdx = findLatexMathEnd(src, i + 2, '\\]', false);
                    if (endIdx !== -1) {
                        out += `<span class="tok-math">${span('tok-math-delim', '\\[')}${highlightLatexMathInner(src.slice(i + 2, endIdx))}${span('tok-math-delim', '\\]')}</span>`;
                        i = endIdx + 2;
                        continue;
                    }
                    out += span('tok-math-delim', '\\[');
                    i += 2;
                    continue;
                }

                // \( ... \) inline math
                if (src[i + 1] === '(') {
                    const endIdx = findLatexMathEnd(src, i + 2, '\\)', true);
                    if (endIdx !== -1) {
                        out += `<span class="tok-math">${span('tok-math-delim', '\\(')}${highlightLatexMathInner(src.slice(i + 2, endIdx))}${span('tok-math-delim', '\\)')}</span>`;
                        i = endIdx + 2;
                        continue;
                    }
                    out += span('tok-math-delim', '\\(');
                    i += 2;
                    continue;
                }

                // Named command \foo or \foo*
                if (i + 1 < n && (isAlpha(src[i + 1]) || src[i + 1] === '@')) {
                    let j = i + 2;
                    while (j < n && (isAlpha(src[j]) || src[j] === '@')) j++;
                    const baseCmd = src.slice(i, j);
                    const hasStar = j < n && src[j] === '*';
                    const cmdEnd = hasStar ? j + 1 : j;
                    const fullCmd = src.slice(i, cmdEnd);

                    // \verb|...| or \verb*|...|
                    if (baseCmd === '\\verb' && cmdEnd < n && src[cmdEnd] !== '\n') {
                        const delim = src[cmdEnd];
                        const closeIdx = src.indexOf(delim, cmdEnd + 1);
                        const nl = src.indexOf('\n', cmdEnd + 1);
                        if (closeIdx !== -1 && (nl === -1 || closeIdx < nl)) {
                            out += span('tok-command', fullCmd);
                            out += span('tok-code-inline', src.slice(cmdEnd, closeIdx + 1));
                            i = closeIdx + 1;
                            continue;
                        }
                    }

                    // \begin{env} / \end{env}
                    if ((baseCmd === '\\begin' || baseCmd === '\\end') && !hasStar) {
                        out += span('tok-env-cmd', fullCmd);
                        let k = cmdEnd;
                        while (k < n && (src[k] === ' ' || src[k] === '\t')) k++;
                        if (k > cmdEnd) out += escapeHtml(src.slice(cmdEnd, k));
                        if (k < n && src[k] === '{') {
                            const closeBrace = src.indexOf('}', k + 1);
                            const nl = src.indexOf('\n', k + 1);
                            if (closeBrace !== -1 && (nl === -1 || closeBrace < nl)) {
                                out += span('tok-bracket', '{');
                                out += span('tok-env-name', src.slice(k + 1, closeBrace));
                                out += span('tok-bracket', '}');
                                i = closeBrace + 1;
                                continue;
                            }
                        }
                        i = k;
                        continue;
                    }

                    // Sectioning commands
                    if (LATEX_HEADING_CMDS.has(baseCmd)) {
                        out += span('tok-heading-cmd', fullCmd);
                        let k = cmdEnd;
                        while (k < n && (src[k] === ' ' || src[k] === '\t')) k++;
                        if (k > cmdEnd) out += escapeHtml(src.slice(cmdEnd, k));
                        if (k < n && src[k] === '[') {
                            const closeOpt = readLatexOptionalBracket(src, k);
                            if (closeOpt !== -1) {
                                out += span('tok-bracket', '[');
                                out += span('tok-heading-text', src.slice(k + 1, closeOpt));
                                out += span('tok-bracket', ']');
                                k = closeOpt + 1;
                                const wsStart = k;
                                while (k < n && (src[k] === ' ' || src[k] === '\t')) k++;
                                if (k > wsStart) out += escapeHtml(src.slice(wsStart, k));
                            }
                        }
                        if (k < n && src[k] === '{') {
                            const closeBrace = readLatexBalancedBraces(src, k);
                            if (closeBrace !== -1) {
                                out += span('tok-bracket', '{');
                                out += span('tok-heading-text', src.slice(k + 1, closeBrace));
                                out += span('tok-bracket', '}');
                                i = closeBrace + 1;
                                continue;
                            }
                        }
                        i = k;
                        continue;
                    }

                    // Structural / reference / preamble keywords
                    if (LATEX_KEYWORD_CMDS.has(baseCmd)) {
                        out += span('tok-keyword', fullCmd);
                        i = cmdEnd;
                        continue;
                    }

                    out += span('tok-command', fullCmd);
                    i = cmdEnd;
                    continue;
                }

                // Escaped single character (\%, \$, \{, \}, \\, \ , etc.)
                const end = Math.min(n, i + 2);
                out += span('tok-escape', src.slice(i, end));
                i = end;
                continue;
            }

            // Brackets
            if (ch === '{' || ch === '}' || ch === '[' || ch === ']') {
                out += span('tok-bracket', ch);
                i++;
                continue;
            }

            // Alignment & non-breaking space operators
            if (ch === '&' || ch === '~') {
                out += span('tok-operator', ch);
                i++;
                continue;
            }

            // Plain text chunk
            let j = i + 1;
            while (j < n) {
                const c = src[j];
                if (
                    c === '%' || c === '$' || c === '\\' ||
                    c === '{' || c === '}' || c === '[' || c === ']' ||
                    c === '&' || c === '~'
                ) break;
                j++;
            }
            out += escapeHtml(src.slice(i, j));
            i = j;
        }

        return out;
    }

    /* ----------------------------------------------------------------------
       BIBTEX TOKENIZER
       ---------------------------------------------------------------------- */
    function highlightBibtex(src) {
        let out = '';
        let i = 0;
        const n = src.length;
        let state = 'top'; // 'top' | 'expectKey' | 'body' | 'expectValue'
        let entryClose = '}';
        let braceDepth = 0;

        while (i < n) {
            const ch = src[i];

            // Outside entry: comments & @entries
            if (state === 'top') {
                if (ch === '%') {
                    const nl = src.indexOf('\n', i);
                    const end = nl === -1 ? n : nl;
                    out += span('tok-comment', src.slice(i, end));
                    i = end;
                    continue;
                }
                if (ch === '@') {
                    let j = i + 1;
                    while (j < n && isAlpha(src[j])) j++;
                    if (j > i + 1) {
                        const entryRaw = src.slice(i, j);
                        const entryLower = entryRaw.slice(1).toLowerCase();

                        if (entryLower === 'comment') {
                            let k = j;
                            while (k < n && isWhitespace(src[k])) k++;
                            if (k < n && (src[k] === '{' || src[k] === '(')) {
                                const openCh = src[k];
                                const closeCh = openCh === '{' ? '}' : ')';
                                let d = 1;
                                let p = k + 1;
                                while (p < n && d > 0) {
                                    if (src[p] === openCh) d++;
                                    else if (src[p] === closeCh) d--;
                                    p++;
                                }
                                out += span('tok-comment', src.slice(i, p));
                                i = p;
                                continue;
                            }
                            const nl = src.indexOf('\n', i);
                            const end = nl === -1 ? n : nl;
                            out += span('tok-comment', src.slice(i, end));
                            i = end;
                            continue;
                        }

                        out += span('tok-entry-type', entryRaw);
                        let k = j;
                        while (k < n && isWhitespace(src[k])) k++;
                        if (k > j) out += escapeHtml(src.slice(j, k));
                        if (k < n && (src[k] === '{' || src[k] === '(')) {
                            entryClose = src[k] === '{' ? '}' : ')';
                            braceDepth = 1;
                            out += span('tok-bracket', src[k]);
                            i = k + 1;
                            state = (entryLower === 'string' || entryLower === 'preamble') ? 'body' : 'expectKey';
                            continue;
                        }
                        i = k;
                        continue;
                    }
                    out += escapeHtml(ch);
                    i++;
                    continue;
                }
                let j = i + 1;
                while (j < n && src[j] !== '@' && src[j] !== '%') j++;
                out += escapeHtml(src.slice(i, j));
                i = j;
                continue;
            }

            // Skip whitespace inside entry
            if (isWhitespace(ch)) {
                let j = i + 1;
                while (j < n && isWhitespace(src[j])) j++;
                out += escapeHtml(src.slice(i, j));
                i = j;
                continue;
            }

            // % comment inside entry
            if (ch === '%') {
                const nl = src.indexOf('\n', i);
                const end = nl === -1 ? n : nl;
                out += span('tok-comment', src.slice(i, end));
                i = end;
                continue;
            }

            // Entry close
            if (ch === entryClose) {
                out += span('tok-bracket', ch);
                i++;
                braceDepth = 0;
                state = 'top';
                continue;
            }

            if (state === 'expectKey') {
                let j = i;
                while (j < n && src[j] !== ',' && src[j] !== entryClose && !isWhitespace(src[j])) j++;
                if (j > i) {
                    out += span('tok-bib-key', src.slice(i, j));
                    i = j;
                }
                // After key, expect comma
                state = 'body';
                continue;
            }

            if (ch === ',') {
                out += span('tok-operator', ',');
                i++;
                state = 'body';
                continue;
            }

            if (ch === '=') {
                out += span('tok-operator', '=');
                i++;
                state = 'expectValue';
                continue;
            }

            if (ch === '#') {
                out += span('tok-operator', '#');
                i++;
                continue;
            }

            if (state === 'body') {
                if (isIdentStart(ch)) {
                    let j = i + 1;
                    while (j < n && isIdentChar(src[j])) j++;
                    out += span('tok-bib-field', src.slice(i, j));
                    i = j;
                    continue;
                }
                out += escapeHtml(ch);
                i++;
                continue;
            }

            // expectValue
            if (ch === '"') {
                let j = i + 1;
                let innerBrace = 0;
                while (j < n) {
                    const c = src[j];
                    if (c === '\\' && j + 1 < n) {
                        j += 2;
                        continue;
                    }
                    if (c === '{') innerBrace++;
                    else if (c === '}' && innerBrace > 0) innerBrace--;
                    else if (c === '"' && innerBrace === 0) {
                        j++;
                        break;
                    }
                    j++;
                }
                out += span('tok-string', src.slice(i, j));
                i = j;
                continue;
            }

            if (ch === '{') {
                let d = 1;
                let j = i + 1;
                while (j < n && d > 0) {
                    if (src[j] === '\\' && j + 1 < n) {
                        j += 2;
                        continue;
                    }
                    if (src[j] === '{') d++;
                    else if (src[j] === '}') d--;
                    j++;
                }
                if (d === 0) {
                    out += span('tok-bracket', '{');
                    out += span('tok-string', src.slice(i + 1, j - 1));
                    out += span('tok-bracket', '}');
                    i = j;
                    continue;
                }
                out += span('tok-bracket', '{');
                out += span('tok-string', src.slice(i + 1));
                i = n;
                continue;
            }

            if (isDigit(ch)) {
                let j = i + 1;
                while (j < n && isDigit(src[j])) j++;
                out += span('tok-number', src.slice(i, j));
                i = j;
                continue;
            }

            if (isIdentStart(ch)) {
                let j = i + 1;
                while (j < n && isIdentChar(src[j])) j++;
                out += span('tok-keyword', src.slice(i, j));
                i = j;
                continue;
            }

            out += escapeHtml(ch);
            i++;
        }

        return out;
    }

    /* ----------------------------------------------------------------------
       TYPST TOKENIZER
       ---------------------------------------------------------------------- */
    const TYPST_KEYWORDS = new Set([
        'let', 'set', 'show', 'import', 'include',
        'if', 'else', 'for', 'in', 'return', 'while',
        'as', 'and', 'or', 'not', 'context', 'break', 'continue', 'with'
    ]);

    const TYPST_CONSTANTS = new Set(['true', 'false', 'none', 'auto']);

    const TYPST_UNITS_RE = /^(?:pt|mm|cm|in|em|fr|deg|rad|ms|s|%)(?![a-zA-Z0-9_])/;

    function findTypstBlockCommentEnd(src, startIdx) {
        let depth = 1;
        let i = startIdx;
        const n = src.length;
        while (i < n && depth > 0) {
            if (src[i] === '/' && src[i + 1] === '*') {
                depth++;
                i += 2;
                continue;
            }
            if (src[i] === '*' && src[i + 1] === '/') {
                depth--;
                i += 2;
                continue;
            }
            i++;
        }
        return i;
    }

    function readTypstStringEnd(src, startIdx) {
        let i = startIdx + 1;
        const n = src.length;
        while (i < n) {
            const c = src[i];
            if (c === '\\' && i + 1 < n) {
                i += 2;
                continue;
            }
            if (c === '"') return i + 1;
            i++;
        }
        return n;
    }

    function highlightTypstMathInner(inner) {
        let out = '';
        let i = 0;
        const n = inner.length;
        while (i < n) {
            const ch = inner[i];
            if (ch === '/' && inner[i + 1] === '/') {
                const nl = inner.indexOf('\n', i);
                const end = nl === -1 ? n : nl;
                out += span('tok-comment', inner.slice(i, end));
                i = end;
                continue;
            }
            if (ch === '/' && inner[i + 1] === '*') {
                const end = findTypstBlockCommentEnd(inner, i + 2);
                out += span('tok-comment', inner.slice(i, end));
                i = end;
                continue;
            }
            if (ch === '"') {
                const end = readTypstStringEnd(inner, i);
                out += span('tok-string', inner.slice(i, end));
                i = end;
                continue;
            }
            if (ch === '\\') {
                const end = Math.min(n, i + 2);
                out += span('tok-escape', inner.slice(i, end));
                i = end;
                continue;
            }
            if (ch === '#') {
                let j = i + 1;
                if (j < n && isIdentStart(inner[j])) {
                    j++;
                    while (j < n && (isIdentChar(inner[j]) || inner[j] === '.')) {
                        if (inner[j] === '.' && !isIdentStart(inner[j + 1])) break;
                        j++;
                    }
                    const raw = inner.slice(i, j);
                    const base = raw.slice(1);
                    if (TYPST_KEYWORDS.has(base)) out += span('tok-keyword', raw);
                    else if (TYPST_CONSTANTS.has(base)) out += span('tok-constant', raw);
                    else out += span('tok-func', raw);
                    i = j;
                    continue;
                }
            }
            if (isDigit(ch)) {
                let j = i + 1;
                while (j < n && (isDigit(inner[j]) || inner[j] === '.')) j++;
                out += span('tok-number', inner.slice(i, j));
                i = j;
                continue;
            }
            if (ch === '(' || ch === ')' || ch === '[' || ch === ']' || ch === '{' || ch === '}') {
                out += span('tok-bracket', ch);
                i++;
                continue;
            }
            if (ch === '^' || ch === '_' || ch === '&' || ch === '=' || ch === '+' || ch === '-' || ch === '*' || ch === '/') {
                out += span('tok-math-op', ch);
                i++;
                continue;
            }
            if (isIdentStart(ch)) {
                let j = i + 1;
                while (j < n && isIdentChar(inner[j])) j++;
                const word = inner.slice(i, j);
                if (j < n && inner[j] === '(') {
                    out += span('tok-math-cmd', word);
                } else if (word.length >= 2) {
                    out += span('tok-math-cmd', word);
                } else {
                    out += escapeHtml(word);
                }
                i = j;
                continue;
            }
            out += escapeHtml(ch);
            i++;
        }
        return out;
    }

    function readTypstCodeExpr(src, startIdx) {
        // Highlights a Typst code expression right after # (e.g. #let x = 1, #if cond { ... }, #func(a, b)[c])
        // For clean, zero-drift single-pass highlighting, we highlight the #token and handle
        // balanced (...) and {...} code blocks via a lightweight stack in the main loop!
        let j = startIdx + 1;
        const n = src.length;
        if (j < n && isIdentStart(src[j])) {
            j++;
            while (j < n && (isIdentChar(src[j]) || src[j] === '.')) {
                if (src[j] === '.' && !isIdentStart(src[j + 1])) break;
                j++;
            }
            return j;
        }
        return startIdx + 1;
    }

    function highlightTypst(src) {
        let out = '';
        let i = 0;
        const n = src.length;
        let atLineStart = true;

        // Mode stack: 'markup' | 'code-brace' | 'code-paren' | 'code-line'
        // Using a simple stack lets us highlight keywords/strings/numbers inside #{...}, #(...), and #let/#set/#show/#if/#for/#while/#import/#include lines!
        const stack = [];
        let pendingCodeBlock = false; // true after #keyword so next { or ( enters code mode

        function currentMode() {
            return stack.length === 0 ? 'markup' : stack[stack.length - 1];
        }

        while (i < n) {
            const ch = src[i];
            const mode = currentMode();

            if (ch === '\n') {
                out += '\n';
                i++;
                atLineStart = true;
                pendingCodeBlock = false;
                if (stack.length > 0 && stack[stack.length - 1] === 'code-line') {
                    stack.pop();
                }
                continue;
            }

            // Line comment //
            if (ch === '/' && src[i + 1] === '/') {
                const nl = src.indexOf('\n', i);
                const end = nl === -1 ? n : nl;
                out += span('tok-comment', src.slice(i, end));
                i = end;
                continue;
            }

            // Block comment /* ... */ (supports nesting)
            if (ch === '/' && src[i + 1] === '*') {
                const end = findTypstBlockCommentEnd(src, i + 2);
                const seg = src.slice(i, end);
                out += span('tok-comment', seg);
                atLineStart = seg.endsWith('\n');
                i = end;
                continue;
            }

            // Fenced code block ``` ... ```
            if (ch === '`' && src[i + 1] === '`' && src[i + 2] === '`') {
                let langEnd = i + 3;
                while (langEnd < n && src[langEnd] !== '\n' && src[langEnd] !== '`') langEnd++;
                const closeFence = src.indexOf('```', langEnd);
                const end = closeFence === -1 ? n : closeFence + 3;
                if (closeFence === -1) {
                    out += span('tok-code-fence', src.slice(i, langEnd));
                    out += span('tok-code-block', src.slice(langEnd, n));
                } else {
                    out += span('tok-code-fence', src.slice(i, langEnd));
                    out += span('tok-code-block', src.slice(langEnd, closeFence));
                    out += span('tok-code-fence', '```');
                }
                atLineStart = false;
                i = end;
                continue;
            }

            // Inline code `...`
            if (ch === '`') {
                const close = src.indexOf('`', i + 1);
                if (close !== -1) {
                    out += span('tok-code-inline', src.slice(i, close + 1));
                    i = close + 1;
                    atLineStart = false;
                    continue;
                }
                out += span('tok-code-inline', '`');
                i++;
                atLineStart = false;
                continue;
            }

            // Math mode $ ... $
            if (ch === '$') {
                let j = i + 1;
                let found = -1;
                while (j < n) {
                    if (src[j] === '\\' && j + 1 < n) {
                        j += 2;
                        continue;
                    }
                    if (src[j] === '"') {
                        j = readTypstStringEnd(src, j);
                        continue;
                    }
                    if (src[j] === '/' && src[j + 1] === '/') {
                        const nl = src.indexOf('\n', j);
                        if (nl === -1) break;
                        j = nl + 1;
                        continue;
                    }
                    if (src[j] === '/' && src[j + 1] === '*') {
                        j = findTypstBlockCommentEnd(src, j + 2);
                        continue;
                    }
                    if (src[j] === '$') {
                        found = j;
                        break;
                    }
                    j++;
                }
                if (found !== -1) {
                    out += `<span class="tok-math">${span('tok-math-delim', '$')}${highlightTypstMathInner(src.slice(i + 1, found))}${span('tok-math-delim', '$')}</span>`;
                    i = found + 1;
                    atLineStart = false;
                    continue;
                }
                out += span('tok-math-delim', '$');
                i++;
                atLineStart = false;
                continue;
            }

            // Leading indentation preserves atLineStart
            if (atLineStart && (ch === ' ' || ch === '\t')) {
                let j = i + 1;
                while (j < n && (src[j] === ' ' || src[j] === '\t')) j++;
                out += escapeHtml(src.slice(i, j));
                i = j;
                continue;
            }

            // Typst heading: = Heading, == Subheading, etc. (in markup mode at start of line)
            if (mode === 'markup' && atLineStart && ch === '=') {
                let eqEnd = i;
                while (eqEnd < n && src[eqEnd] === '=') eqEnd++;
                if (eqEnd < n && (src[eqEnd] === ' ' || src[eqEnd] === '\t')) {
                    let lineEnd = src.indexOf('\n', eqEnd);
                    if (lineEnd === -1) lineEnd = n;
                    // Stop heading text before inline comment or label
                    let textEnd = lineEnd;
                    const commentPos = src.indexOf('//', eqEnd);
                    if (commentPos !== -1 && commentPos < textEnd) textEnd = commentPos;
                    const labelMatch = src.slice(eqEnd, textEnd).search(/\s<[a-zA-Z0-9_.:-]+>\s*$/);
                    if (labelMatch !== -1) {
                        textEnd = eqEnd + labelMatch;
                    }
                    out += span('tok-heading-marker', src.slice(i, eqEnd));
                    out += span('tok-heading-text', src.slice(eqEnd, textEnd));
                    i = textEnd;
                    atLineStart = false;
                    continue;
                }
            }

            // Escaped character
            if (ch === '\\' && i + 1 < n) {
                out += span('tok-escape', src.slice(i, i + 2));
                i += 2;
                atLineStart = false;
                continue;
            }

            // # expressions (#let, #set, #func, #{...}, #(...))
            if (ch === '#') {
                atLineStart = false;
                if (src[i + 1] === '{') {
                    out += span('tok-func', '#');
                    out += span('tok-bracket', '{');
                    stack.push('code-brace');
                    i += 2;
                    continue;
                }
                if (src[i + 1] === '(') {
                    out += span('tok-func', '#');
                    out += span('tok-bracket', '(');
                    stack.push('code-paren');
                    i += 2;
                    continue;
                }
                if (src[i + 1] === '[') {
                    out += span('tok-func', '#');
                    out += span('tok-bracket', '[');
                    stack.push('markup');
                    i += 2;
                    continue;
                }
                const end = readTypstCodeExpr(src, i);
                if (end > i + 1) {
                    const raw = src.slice(i, end);
                    const ident = raw.slice(1);
                    if (TYPST_KEYWORDS.has(ident)) {
                        out += span('tok-keyword', raw);
                        if (ident === 'let' || ident === 'set' || ident === 'show' || ident === 'import' || ident === 'include' || ident === 'if' || ident === 'for' || ident === 'while' || ident === 'return' || ident === 'context') {
                            if (mode === 'markup') {
                                stack.push('code-line');
                            }
                            pendingCodeBlock = true;
                        }
                    } else if (TYPST_CONSTANTS.has(ident)) {
                        out += span('tok-constant', raw);
                    } else {
                        out += span('tok-func', raw);
                        pendingCodeBlock = true;
                    }
                    i = end;
                    continue;
                }
                out += span('tok-func', '#');
                i++;
                continue;
            }

            // Code mode tokens (inside #{}, #(), or #keyword line)
            if (mode !== 'markup') {
                if (ch === '"') {
                    const end = readTypstStringEnd(src, i);
                    out += span('tok-string', src.slice(i, end));
                    i = end;
                    atLineStart = false;
                    continue;
                }
                if (ch === '{') {
                    out += span('tok-bracket', '{');
                    stack.push('code-brace');
                    i++;
                    atLineStart = false;
                    continue;
                }
                if (ch === '}') {
                    out += span('tok-bracket', '}');
                    if (stack.length > 0 && stack[stack.length - 1] === 'code-brace') stack.pop();
                    else if (stack.length > 0 && stack[stack.length - 1] === 'code-line') stack.pop();
                    i++;
                    atLineStart = false;
                    continue;
                }
                if (ch === '(') {
                    out += span('tok-bracket', '(');
                    stack.push('code-paren');
                    i++;
                    atLineStart = false;
                    continue;
                }
                if (ch === ')') {
                    out += span('tok-bracket', ')');
                    if (stack.length > 0 && stack[stack.length - 1] === 'code-paren') stack.pop();
                    i++;
                    atLineStart = false;
                    continue;
                }
                if (ch === '[') {
                    out += span('tok-bracket', '[');
                    stack.push('markup');
                    i++;
                    atLineStart = false;
                    continue;
                }
                if (ch === ']') {
                    out += span('tok-bracket', ']');
                    i++;
                    atLineStart = false;
                    continue;
                }
                if (ch === ';') {
                    out += span('tok-operator', ';');
                    if (mode === 'code-line') stack.pop();
                    i++;
                    atLineStart = false;
                    continue;
                }
                // Label <name>
                if (ch === '<' && i + 1 < n && isAlpha(src[i + 1])) {
                    let j = i + 1;
                    while (j < n && (isAlphaNum(src[j]) || src[j] === '_' || src[j] === '-' || src[j] === ':' || src[j] === '.')) j++;
                    if (j < n && src[j] === '>') {
                        out += span('tok-label', src.slice(i, j + 1));
                        i = j + 1;
                        atLineStart = false;
                        continue;
                    }
                }
                // Reference @name
                if (ch === '@' && (i === 0 || !isAlphaNum(src[i - 1]))) {
                    let j = i + 1;
                    if (j < n && (isAlphaNum(src[j]) || src[j] === '_')) {
                        while (j < n && (isAlphaNum(src[j]) || src[j] === '_' || src[j] === '-' || src[j] === ':')) j++;
                        out += span('tok-ref', src.slice(i, j));
                        i = j;
                        atLineStart = false;
                        continue;
                    }
                }
                // Numbers with optional Typst units
                if (isDigit(ch)) {
                    let j = i + 1;
                    while (j < n && (isDigit(src[j]) || src[j] === '.')) j++;
                    const unitMatch = src.slice(j, j + 6).match(TYPST_UNITS_RE);
                    if (unitMatch) j += unitMatch[0].length;
                    out += span('tok-number', src.slice(i, j));
                    i = j;
                    atLineStart = false;
                    continue;
                }
                // Keywords, constants, function calls
                if (isIdentStart(ch)) {
                    let j = i + 1;
                    while (j < n && isIdentChar(src[j])) j++;
                    const word = src.slice(i, j);
                    if (TYPST_KEYWORDS.has(word)) {
                        out += span('tok-keyword', word);
                    } else if (TYPST_CONSTANTS.has(word)) {
                        out += span('tok-constant', word);
                    } else if (j < n && src[j] === '(') {
                        out += span('tok-func', word);
                    } else {
                        out += escapeHtml(word);
                    }
                    i = j;
                    atLineStart = false;
                    continue;
                }
                // Multi-char operators
                const two = src.slice(i, i + 2);
                if (two === '=>' || two === '==' || two === '!=' || two === '<=' || two === '>=' || two === '+=' || two === '-=' || two === '*=' || two === '/=' || two === '..') {
                    out += span('tok-operator', two);
                    i += 2;
                    atLineStart = false;
                    continue;
                }
                if ('=+-*/<>!:,.'.indexOf(ch) !== -1) {
                    out += span('tok-operator', ch);
                    i++;
                    atLineStart = false;
                    continue;
                }
                out += escapeHtml(ch);
                i++;
                atLineStart = false;
                continue;
            }

            // MARKUP MODE
            if (pendingCodeBlock) {
                if (ch === '(') {
                    out += span('tok-bracket', '(');
                    stack.push('code-paren');
                    i++;
                    pendingCodeBlock = false;
                    continue;
                }
                if (ch === '{') {
                    out += span('tok-bracket', '{');
                    stack.push('code-brace');
                    i++;
                    pendingCodeBlock = false;
                    continue;
                }
                if (ch === '[') {
                    out += span('tok-bracket', '[');
                    stack.push('markup');
                    i++;
                    continue;
                }
                if (!isWhitespace(ch)) {
                    pendingCodeBlock = false;
                }
            }

            if (ch === '[' || ch === '{') {
                out += span('tok-bracket', ch);
                if (ch === '[') stack.push('markup');
                i++;
                atLineStart = false;
                continue;
            }
            if (ch === ']' || ch === '}') {
                out += span('tok-bracket', ch);
                if (ch === ']' && stack.length > 0 && stack[stack.length - 1] === 'markup') {
                    stack.pop();
                }
                i++;
                atLineStart = false;
                continue;
            }

            // Quoted string on single line
            if (ch === '"') {
                let j = i + 1;
                let closed = false;
                while (j < n && src[j] !== '\n') {
                    if (src[j] === '\\' && j + 1 < n) {
                        j += 2;
                        continue;
                    }
                    if (src[j] === '"') {
                        j++;
                        closed = true;
                        break;
                    }
                    j++;
                }
                if (closed) {
                    out += span('tok-string', src.slice(i, j));
                    i = j;
                    atLineStart = false;
                    continue;
                }
                out += escapeHtml('"');
                i++;
                atLineStart = false;
                continue;
            }

            // Label <name>
            if (ch === '<' && i + 1 < n && isAlpha(src[i + 1])) {
                let j = i + 1;
                while (j < n && (isAlphaNum(src[j]) || src[j] === '_' || src[j] === '-' || src[j] === ':' || src[j] === '.')) j++;
                if (j < n && src[j] === '>') {
                    out += span('tok-label', src.slice(i, j + 1));
                    i = j + 1;
                    atLineStart = false;
                    continue;
                }
            }

            // Reference @ref (skip email addresses)
            if (ch === '@' && (i === 0 || !isAlphaNum(src[i - 1]))) {
                let j = i + 1;
                if (j < n && (isAlphaNum(src[j]) || src[j] === '_')) {
                    while (j < n && (isAlphaNum(src[j]) || src[j] === '_' || src[j] === '-' || src[j] === ':')) j++;
                    out += span('tok-ref', src.slice(i, j));
                    i = j;
                    atLineStart = false;
                    continue;
                }
            }

            // *bold* markup
            if (ch === '*' && i + 1 < n && !isWhitespace(src[i + 1]) && src[i + 1] !== '*') {
                let j = i + 1;
                while (j < n && src[j] !== '\n') {
                    if (src[j] === '\\' && j + 1 < n) {
                        j += 2;
                        continue;
                    }
                    if (src[j] === '*' && !isWhitespace(src[j - 1])) {
                        out += span('tok-bold', src.slice(i, j + 1));
                        i = j + 1;
                        j = -1;
                        break;
                    }
                    j++;
                }
                if (j === -1) {
                    atLineStart = false;
                    continue;
                }
            }

            // _italic_ markup (avoid snake_case identifiers)
            if (
                ch === '_' &&
                (i === 0 || !isAlphaNum(src[i - 1])) &&
                i + 1 < n &&
                !isWhitespace(src[i + 1]) &&
                src[i + 1] !== '_'
            ) {
                let j = i + 1;
                while (j < n && src[j] !== '\n') {
                    if (src[j] === '\\' && j + 1 < n) {
                        j += 2;
                        continue;
                    }
                    if (
                        src[j] === '_' &&
                        !isWhitespace(src[j - 1]) &&
                        (j + 1 >= n || !isAlphaNum(src[j + 1]))
                    ) {
                        out += span('tok-italic', src.slice(i, j + 1));
                        i = j + 1;
                        j = -1;
                        break;
                    }
                    j++;
                }
                if (j === -1) {
                    atLineStart = false;
                    continue;
                }
            }

            out += escapeHtml(ch);
            i++;
            atLineStart = false;
        }

        return out;
    }

    function highlightCode(code, lang) {
        const src = typeof code === 'string' ? code : String(code || '');
        if (!src) return '';
        if (lang === 'bibtex') return highlightBibtex(src);
        if (lang === 'typst') return highlightTypst(src);
        return highlightLatex(src);
    }

    /* ----------------------------------------------------------------------
       DOM OVERLAY SYNC CONTROLLER
       ---------------------------------------------------------------------- */
    let initialized = false;
    let editorEl = null;
    let highlightPreEl = null;
    let highlightCodeEl = null;
    let activeLineEl = null;
    let stackEl = null;
    let lineNumsEl = null;
    let lastCode = null;
    let lastLang = null;
    let lastDiagSig = '';
    let lastActiveLineNum = -1;
    let rafTimer = null;
    let basePadding = { top: 14, right: 16, bottom: 14, left: 16 };
    let baseLineHeight = 23;
    let currentDiagnostics = [];
    let currentDiagnosticsFile = null;
    let findHighlightQuery = '';
    let findHighlightCase = false;
    let lastFindSig = '';

    function normalizeDiagPath(p) {
        if (!p || typeof p !== 'string') return '';
        return p.trim().replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
    }

    function squigglesEnabled() {
        return !(global.natexFeaturePrefs && global.natexFeaturePrefs.enable_error_squiggles === false);
    }

    function getActiveDiagnosticsMap() {
        const map = new Map();
        if (!squigglesEnabled() || currentDiagnostics.length === 0) return map;

        const targetNorm = normalizeDiagPath(currentDiagnosticsFile);
        const openNorm = normalizeDiagPath(typeof global.currentOpenFile === 'string' ? global.currentOpenFile : '');
        if (targetNorm && openNorm && targetNorm !== openNorm) {
            const targetBase = targetNorm.split('/').pop();
            const openBase = openNorm.split('/').pop();
            if (targetNorm.includes('/') || openNorm.includes('/') || targetBase !== openBase) {
                if (targetBase !== openBase) return map;
                if (targetNorm.includes('/') && openNorm.includes('/')) return map;
            }
        }

        for (let i = 0; i < currentDiagnostics.length; i++) {
            const d = currentDiagnostics[i];
            const ln = Number(d && d.line);
            if (!Number.isFinite(ln) || ln < 1) continue;
            const lineInt = Math.floor(ln);
            const sev = (d && d.severity === 'warning') ? 'warning' : 'error';
            const msg = (d && d.message) ? String(d.message) : '';
            const prev = map.get(lineInt);
            if (!prev) {
                map.set(lineInt, { severity: sev, messages: msg ? [msg] : [] });
            } else {
                if (sev === 'error') prev.severity = 'error';
                if (msg && !prev.messages.includes(msg)) prev.messages.push(msg);
            }
        }
        return map;
    }

    function getDiagSignature(diagMap) {
        if (!diagMap || diagMap.size === 0) return '';
        const parts = [];
        diagMap.forEach((info, ln) => {
            parts.push(`${ln}:${info.severity}:${info.messages.length}`);
        });
        return parts.join('|');
    }

    /**
     * Wraps matching 1-based lines in highlighted HTML with diagnostic spans
     * while preserving valid nesting of multi-line token spans (zero caret drift).
     */
    function wrapDiagnosticLines(html, diagMap) {
        if (!diagMap || diagMap.size === 0 || !html) return html;
        const lines = html.split('\n');
        const openTags = [];

        for (let i = 0; i < lines.length; i++) {
            const lineNum = i + 1;
            const rawLine = lines[i];
            const diag = diagMap.get(lineNum);

            const openTagsBefore = openTags.slice();
            const tagRe = /<\/?span(?:\s[^>]*)?>/g;
            let m;
            while ((m = tagRe.exec(rawLine)) !== null) {
                const tag = m[0];
                if (tag.startsWith('</')) {
                    if (openTags.length > 0) openTags.pop();
                } else {
                    openTags.push(tag);
                }
            }

            if (!diag) continue;

            const cls = diag.severity === 'warning' ? 'nx-diag-warning' : 'nx-diag-error';
            const titleText = diag.messages.join(' | ');
            const titleAttr = titleText ? ` title="${escapeHtml(titleText)}"` : '';
            const closeBefore = '</span>'.repeat(openTagsBefore.length);
            const reopenBefore = openTagsBefore.join('');
            const closeAfter = '</span>'.repeat(openTags.length);
            const reopenAfter = openTags.join('');

            // Keep an empty line safe without changing line height/width
            const body = rawLine || '';
            lines[i] = `${closeBefore}<span class="${cls}"${titleAttr}>${reopenBefore}${body}${closeAfter}</span>${reopenAfter}`;
        }

        return lines.join('\n');
    }

    function updateDiagnosticsStatusPill() {
        const bar = document.getElementById('editorMetricsBar');
        if (!bar) return;

        let sep = document.getElementById('metricDiagSep');
        let pill = document.getElementById('metricDiagCount');
        if (!pill) {
            sep = document.createElement('span');
            sep.id = 'metricDiagSep';
            sep.className = 'metric-sep';
            sep.textContent = '•';
            pill = document.createElement('span');
            pill.id = 'metricDiagCount';
            pill.className = 'metric-item';
            pill.style.cssText = 'cursor:pointer;display:inline-flex;align-items:center;gap:4px;font-weight:600;';
            bar.appendChild(sep);
            bar.appendChild(pill);
        }

        const isEn = typeof global.currentLanguage !== 'undefined' && global.currentLanguage === 'en';
        const diagMap = getActiveDiagnosticsMap();
        let errorCount = 0;
        let warnCount = 0;
        let firstLine = null;
        diagMap.forEach((info, ln) => {
            if (firstLine === null || ln < firstLine) firstLine = ln;
            if (info.severity === 'warning') warnCount++;
            else errorCount++;
        });

        const iconFn = typeof global.natexIcon === 'function' ? global.natexIcon : null;
        if (errorCount > 0) {
            const label = isEn
                ? `${errorCount} ${errorCount === 1 ? 'error' : 'errors'}`
                : `${errorCount} ${errorCount === 1 ? 'error' : 'errores'}`;
            const warnSuffix = warnCount > 0
                ? (isEn ? `, ${warnCount} warn` : `, ${warnCount} adv`)
                : '';
            pill.innerHTML = `${iconFn ? iconFn('warning', 12) : ''} <span>${label}${warnSuffix}</span>`;
            pill.style.color = '#EF4444';
            pill.title = isEn
                ? `Click to jump to line ${firstLine}`
                : `Clic para ir a la línea ${firstLine}`;
            pill.onclick = () => {
                if (firstLine && typeof global.jumpToLine === 'function') global.jumpToLine(firstLine);
            };
        } else if (warnCount > 0) {
            const label = isEn
                ? `${warnCount} ${warnCount === 1 ? 'warning' : 'warnings'}`
                : `${warnCount} ${warnCount === 1 ? 'advertencia' : 'advertencias'}`;
            pill.innerHTML = `${iconFn ? iconFn('warning', 12) : ''} <span>${label}</span>`;
            pill.style.color = '#F59E0B';
            pill.title = isEn
                ? `Click to jump to line ${firstLine}`
                : `Clic para ir a la línea ${firstLine}`;
            pill.onclick = () => {
                if (firstLine && typeof global.jumpToLine === 'function') global.jumpToLine(firstLine);
            };
        } else {
            pill.innerHTML = `${iconFn ? iconFn('check', 12) : ''} <span>${isEn ? '0 errors' : '0 errores'}</span>`;
            pill.style.color = '#10B981';
            pill.title = isEn ? 'No diagnostics in this file' : 'Sin errores en este archivo';
            pill.onclick = null;
        }
    }

    function applyFindHighlightsToElement(container, query, caseSensitive) {
        if (!container || !query) return;
        const needle = caseSensitive ? query : query.toLowerCase();
        if (!needle) return;

        const doc = container.ownerDocument || document;
        const walker = doc.createTreeWalker(container, NodeFilter.SHOW_TEXT, null);
        const textNodes = [];
        let node;
        while ((node = walker.nextNode())) {
            if (node.nodeValue && node.nodeValue.length > 0) {
                textNodes.push(node);
            }
        }

        let matchBudget = 2000;
        for (let i = 0; i < textNodes.length && matchBudget > 0; i++) {
            const tn = textNodes[i];
            const raw = tn.nodeValue;
            const hay = caseSensitive ? raw : raw.toLowerCase();
            let idx = hay.indexOf(needle, 0);
            if (idx === -1) continue;

            const frag = doc.createDocumentFragment();
            let pos = 0;
            while (idx !== -1 && matchBudget > 0) {
                if (idx > pos) {
                    frag.appendChild(doc.createTextNode(raw.slice(pos, idx)));
                }
                const mark = doc.createElement('mark');
                mark.className = 'nx-find-match';
                mark.style.cssText = 'background:rgba(255,107,53,0.34);color:inherit;border-radius:2px;';
                mark.textContent = raw.slice(idx, idx + needle.length);
                frag.appendChild(mark);
                pos = idx + needle.length;
                matchBudget--;
                idx = hay.indexOf(needle, pos);
            }
            if (pos < raw.length) {
                frag.appendChild(doc.createTextNode(raw.slice(pos)));
            }
            if (tn.parentNode) {
                tn.parentNode.replaceChild(frag, tn);
            }
        }
    }

    function setEditorFindHighlights(query, caseSensitive) {
        const nextQuery = typeof query === 'string' ? query : '';
        const nextCase = Boolean(caseSensitive);
        if (nextQuery === findHighlightQuery && nextCase === findHighlightCase) return;
        findHighlightQuery = nextQuery;
        findHighlightCase = nextCase;
        renderNow(true);
    }

    function syncErrorGutter() {
        updateDiagnosticsStatusPill();
        if (!lineNumsEl) lineNumsEl = document.getElementById('lineNumbers');
        if (!lineNumsEl) return;
        const children = lineNumsEl.children;
        if (!children || children.length === 0) return;

        const diagMap = getActiveDiagnosticsMap();
        for (let i = 0; i < children.length; i++) {
            const el = children[i];
            const ln = i + 1;
            const diag = diagMap.get(ln);
            el.classList.remove('has-error', 'has-warning');
            if (!diag) {
                if (el.hasAttribute('data-diag-title')) {
                    el.removeAttribute('title');
                    el.removeAttribute('data-diag-title');
                }
                if (el.hasAttribute('data-diag-bound')) {
                    el.onclick = null;
                    el.removeAttribute('data-diag-bound');
                }
                continue;
            }
            el.classList.add(diag.severity === 'warning' ? 'has-warning' : 'has-error');
            const msg = diag.messages.join('\n') || (diag.severity === 'warning' ? `Warning on line ${ln}` : `Error on line ${ln}`);
            el.setAttribute('title', msg);
            el.setAttribute('data-diag-title', '1');
            el.setAttribute('data-diag-bound', '1');
            el.onclick = () => {
                if (typeof global.jumpToLine === 'function') {
                    global.jumpToLine(ln);
                }
            };
        }
    }

    function setErrorDiagnostics(file, errors) {
        currentDiagnosticsFile = (typeof file === 'string' && file.trim()) ? file.trim() : null;
        currentDiagnostics = Array.isArray(errors) ? errors.filter(e => e && Number(e.line) >= 1) : [];
        renderNow(true);
        syncErrorGutter();
    }

    function clearErrorDiagnostics() {
        currentDiagnostics = [];
        currentDiagnosticsFile = null;
        renderNow(true);
        syncErrorGutter();
    }

    function resolveElements() {
        editorEl = document.getElementById('codeEditor');
        highlightPreEl = document.getElementById('codeHighlightLayer');
        highlightCodeEl = highlightPreEl ? highlightPreEl.querySelector('code') : null;
        activeLineEl = document.getElementById('codeActiveLine');
        stackEl = document.getElementById('editorCodeStack');
        lineNumsEl = document.getElementById('lineNumbers');
        return Boolean(editorEl && highlightPreEl && highlightCodeEl);
    }

    function syncLayout() {
        if (!editorEl || !highlightPreEl) return;
        const cs = global.getComputedStyle(editorEl);
        const pt = parseFloat(cs.paddingTop) || 14;
        const pr = parseFloat(cs.paddingRight) || 16;
        const pb = parseFloat(cs.paddingBottom) || 14;
        const pl = parseFloat(cs.paddingLeft) || 16;
        const lh = parseFloat(cs.lineHeight) || 23;
        basePadding = { top: pt, right: pr, bottom: pb, left: pl };
        baseLineHeight = lh;

        // Compensate for Windows/desktop scrollbars so wrapped lines break at the exact same column
        const sbW = Math.max(0, editorEl.offsetWidth - editorEl.clientWidth);
        const sbH = Math.max(0, editorEl.offsetHeight - editorEl.clientHeight);

        highlightPreEl.style.fontFamily = cs.fontFamily;
        highlightPreEl.style.fontSize = cs.fontSize;
        highlightPreEl.style.lineHeight = cs.lineHeight;
        highlightPreEl.style.tabSize = cs.tabSize || '4';
        highlightPreEl.style.letterSpacing = cs.letterSpacing;
        highlightPreEl.style.wordSpacing = cs.wordSpacing;
        highlightPreEl.style.paddingTop = pt + 'px';
        highlightPreEl.style.paddingLeft = pl + 'px';
        highlightPreEl.style.paddingRight = (pr + sbW) + 'px';
        highlightPreEl.style.paddingBottom = (pb + sbH) + 'px';
        if (lineNumsEl) {
            lineNumsEl.style.paddingBottom = (pb + sbH) + 'px';
        }
    }

    function syncWrap(enabled) {
        if (!editorEl && !resolveElements()) return;
        const wrapOn = enabled !== undefined ? Boolean(enabled) : !editorEl.classList.contains('no-wrap');
        if (highlightPreEl) highlightPreEl.classList.toggle('no-wrap', !wrapOn);
        if (stackEl) stackEl.classList.toggle('no-wrap', !wrapOn);
        syncLayout();
        syncScroll();
        updateActiveLine();
    }

    function syncScroll() {
        if (!editorEl || !highlightPreEl) return;
        highlightPreEl.scrollTop = editorEl.scrollTop;
        highlightPreEl.scrollLeft = editorEl.scrollLeft;
        if (lineNumsEl) {
            lineNumsEl.scrollTop = editorEl.scrollTop;
        }
        updateActiveLinePosition();
    }

    function getCurrentLineNumber() {
        if (!editorEl) return 1;
        const pos = editorEl.selectionStart || 0;
        const val = editorEl.value || '';
        let line = 1;
        for (let i = 0; i < pos && i < val.length; i++) {
            if (val.charCodeAt(i) === 10) line++;
        }
        return line;
    }

    function updateActiveLinePosition() {
        if (!editorEl || !activeLineEl) return;
        const lineNum = getCurrentLineNumber();
        let top = basePadding.top + (lineNum - 1) * baseLineHeight;
        let height = baseLineHeight;

        if (lineNumsEl && lineNumsEl.children && lineNumsEl.children.length >= lineNum) {
            const el = lineNumsEl.children[lineNum - 1];
            if (el && el.offsetHeight > 0) {
                top = el.offsetTop;
                height = el.offsetHeight;
            }
        }

        const visualY = top - editorEl.scrollTop;
        activeLineEl.style.transform = `translateY(${visualY}px)`;
        activeLineEl.style.height = `${height}px`;
    }

    function updateActiveLine() {
        if (!editorEl) return;
        const lineNum = getCurrentLineNumber();
        updateActiveLinePosition();

        if (lineNumsEl && lineNumsEl.children && lineNumsEl.children.length > 0) {
            if (lastActiveLineNum > 0 && lastActiveLineNum <= lineNumsEl.children.length) {
                lineNumsEl.children[lastActiveLineNum - 1].classList.remove('active-line');
            }
            if (lineNum > 0 && lineNum <= lineNumsEl.children.length) {
                lineNumsEl.children[lineNum - 1].classList.add('active-line');
            }
            lastActiveLineNum = lineNum;
        }
    }

    function renderNow(force) {
        if (!resolveElements()) return;
        const code = editorEl.value || '';
        const lang = detectLanguage();
        const diagMap = getActiveDiagnosticsMap();
        const diagSig = getDiagSignature(diagMap);
        const findSig = findHighlightQuery ? `${findHighlightCase ? '1' : '0'}:${findHighlightQuery}` : '';

        if (!force && code === lastCode && lang === lastLang && diagSig === lastDiagSig && findSig === lastFindSig) {
            syncScroll();
            updateActiveLine();
            syncErrorGutter();
            return;
        }

        lastCode = code;
        lastLang = lang;
        lastDiagSig = diagSig;
        lastFindSig = findSig;
        lastActiveLineNum = -1;

        highlightPreEl.setAttribute('data-lang', lang);
        if (stackEl) stackEl.setAttribute('data-lang', lang);

        let html = highlightCode(code, lang);
        if (diagMap.size > 0) {
            html = wrapDiagnosticLines(html, diagMap);
        }
        // Ensure a trailing newline creates a matching empty visual line just like <textarea>
        if (code.endsWith('\n')) {
            html += ' ';
        }
        highlightCodeEl.innerHTML = html;
        if (findHighlightQuery) {
            applyFindHighlightsToElement(highlightCodeEl, findHighlightQuery, findHighlightCase);
        }

        syncWrap(!editorEl.classList.contains('no-wrap'));
        syncScroll();
        updateActiveLine();
        syncErrorGutter();
    }

    function refresh(force) {
        if (!editorEl && !resolveElements()) return;
        const len = (editorEl.value || '').length;
        // Synchronous for normal files (instant feel); rAF coalesce for very large (>40KB) files
        if (len > 40000 && !force && typeof global.requestAnimationFrame === 'function') {
            if (rafTimer !== null) return;
            rafTimer = global.requestAnimationFrame(() => {
                rafTimer = null;
                renderNow(false);
            });
            return;
        }
        renderNow(Boolean(force));
    }

    function init() {
        if (initialized) {
            refresh(true);
            return;
        }
        if (!resolveElements()) return;
        initialized = true;

        syncLayout();
        renderNow(true);

        editorEl.addEventListener('scroll', syncScroll, { passive: true });
        editorEl.addEventListener('mousedown', () => {
            if (typeof global.requestAnimationFrame === 'function') {
                global.requestAnimationFrame(updateActiveLine);
            }
        });
        editorEl.addEventListener('mouseup', updateActiveLine);
        editorEl.addEventListener('focus', () => {
            if (stackEl) stackEl.classList.add('editor-focused');
            updateActiveLine();
        });
        editorEl.addEventListener('blur', () => {
            if (stackEl) stackEl.classList.remove('editor-focused');
        });

        document.addEventListener('selectionchange', () => {
            if (document.activeElement === editorEl) {
                updateActiveLine();
            }
        });

        if (typeof global.ResizeObserver === 'function') {
            const ro = new global.ResizeObserver(() => {
                syncLayout();
                syncScroll();
                updateActiveLine();
            });
            ro.observe(editorEl);
        }
    }

    global.NaTexSyntaxHighlight = {
        init,
        refresh,
        syncScroll,
        syncWrap,
        syncLayout,
        updateActiveLine,
        detectLanguage,
        highlightCode,
        escapeHtml,
        setErrorDiagnostics,
        clearErrorDiagnostics,
        syncErrorGutter,
        setEditorFindHighlights
    };
    global.setEditorErrorDiagnostics = setErrorDiagnostics;
    global.setEditorFindHighlights = setEditorFindHighlights;
})(typeof window !== 'undefined' ? window : globalThis);
