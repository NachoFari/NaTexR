// Editor Visual de Tablas / Visual Table Studio (Cuadrícula Visual + booktabs)
let tableOutputSyntax = 'latex';

function updateTableSyntaxUI() {
    const sw = document.getElementById('tblSyntaxSwitch');
    if (sw) {
        sw.querySelectorAll('.syntax-switch-btn').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-syntax') === tableOutputSyntax);
        });
    }
    const chkBooktabs = document.getElementById('tblChkBooktabs');
    const booktabsLbl = document.getElementById('tblBooktabsLabel') || (chkBooktabs ? chkBooktabs.closest('label') : null);
    const isTypstOut = tableOutputSyntax === 'typst';
    if (chkBooktabs) {
        chkBooktabs.disabled = isTypstOut;
    }
    if (booktabsLbl) {
        booktabsLbl.style.display = isTypstOut ? 'none' : '';
    }
    const lbl = document.getElementById('tblPreviewLabel');
    if (lbl) {
        const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
        if (isTypstOut) {
            lbl.textContent = isEn ? 'Generated Typst code:' : 'Código Typst generado:';
        } else {
            lbl.textContent = isEn ? 'Generated LaTeX code:' : 'Código LaTeX generado:';
        }
    }
}

function initTableBuilder() {
    const modal = document.getElementById('modalTableBuilder');
    const btnMenu = document.getElementById('menuItemTableBuilder');
    const btnQuick = document.getElementById('btnQuickTable');
    const btnClose = document.getElementById('btnCloseTableModal');
    const btnCancel = document.getElementById('btnCancelTableModal');
    const btnInsert = document.getElementById('btnInsertTableDoc');
    const btnCopy = document.getElementById('btnCopyTableCode');

    const inputRows = document.getElementById('tblRowsInput');
    const inputCols = document.getElementById('tblColsInput');
    const btnAddRow = document.getElementById('btnTblAddRow');
    const btnRemRow = document.getElementById('btnTblRemoveRow');
    const btnAddCol = document.getElementById('btnTblAddCol');
    const btnRemCol = document.getElementById('btnTblRemoveCol');
    const btnClear = document.getElementById('btnTblClear');

    const chkHeader = document.getElementById('tblChkHeader');
    const chkBooktabs = document.getElementById('tblChkBooktabs');
    const chkBorders = document.getElementById('tblChkBorders');
    const selAlign = document.getElementById('tblAlignSelect');
    const inputCaption = document.getElementById('tblCaptionInput');
    const inputLabel = document.getElementById('tblLabelInput');

    const syntaxSwitch = document.getElementById('tblSyntaxSwitch');

    function openTableBuilder() {
        if (!modal) return;
        tableOutputSyntax = (typeof isTypstProject === 'function' && isTypstProject()) ? 'typst' : 'latex';
        updateTableSyntaxUI();
        modal.classList.remove('hidden');
        renderTableGrid();
        updateTablePreview();
    }
    window.openTableBuilder = openTableBuilder;

    if (syntaxSwitch) {
        syntaxSwitch.querySelectorAll('.syntax-switch-btn').forEach(btn => {
            btn.onclick = () => {
                tableOutputSyntax = btn.getAttribute('data-syntax') || 'latex';
                updateTableSyntaxUI();
                updateTablePreview();
            };
        });
    }

    if (btnMenu) btnMenu.onclick = openTableBuilder;
    if (btnQuick) btnQuick.onclick = openTableBuilder;
    if (btnClose) btnClose.onclick = () => modal.classList.add('hidden');
    if (btnCancel) btnCancel.onclick = () => modal.classList.add('hidden');

    window.addEventListener('keydown', (e) => {
        if (e.altKey && (e.key === 't' || e.key === 'T')) {
            if (document.body.classList.contains('view-home')) return;
            e.preventDefault();
            openTableBuilder();
        }
    });

    if (inputRows) inputRows.onchange = () => resizeTable(parseInt(inputRows.value) || 3, tableGridState.cols);
    if (inputCols) inputCols.onchange = () => resizeTable(tableGridState.rows, parseInt(inputCols.value) || 3);

    if (btnAddRow) btnAddRow.onclick = () => resizeTable(tableGridState.rows + 1, tableGridState.cols);
    if (btnRemRow) btnRemRow.onclick = () => { if (tableGridState.rows > 1) resizeTable(tableGridState.rows - 1, tableGridState.cols); };
    if (btnAddCol) btnAddCol.onclick = () => resizeTable(tableGridState.rows, tableGridState.cols + 1);
    if (btnRemCol) btnRemCol.onclick = () => { if (tableGridState.cols > 1) resizeTable(tableGridState.rows, tableGridState.cols - 1); };

    if (btnClear) btnClear.onclick = () => {
        for (let r = 0; r < tableGridState.rows; r++) {
            for (let c = 0; c < tableGridState.cols; c++) {
                tableGridState.data[r][c] = '';
            }
        }
        renderTableGrid();
        updateTablePreview();
    };

    [chkHeader, chkBooktabs, chkBorders, selAlign, inputCaption, inputLabel].forEach(el => {
        if (el) el.oninput = updateTablePreview;
    });

    if (btnInsert) {
        btnInsert.onclick = () => {
            const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
            const code = tableOutputSyntax === 'typst' ? generateTypstTable() : generateLatexTable();
            if (tableOutputSyntax === 'latex') {
                ensureBooktabsPackage();
            }
            insertAtCursor('\n' + code + '\n');
            modal.classList.add('hidden');
            triggerAutoSave();
            parseDocumentOutline(codeEditor.value);
            if (typeof showToast === 'function') {
                showToast(isEn ? 'Table inserted into document!' : '¡Tabla insertada en el documento!', 'success');
            }
        };
    }

    if (btnCopy) {
        btnCopy.onclick = () => {
            const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
            const code = tableOutputSyntax === 'typst' ? generateTypstTable() : generateLatexTable();
            if (typeof fallbackCopyText === 'function') {
                fallbackCopyText(code);
            } else if (navigator.clipboard) {
                navigator.clipboard.writeText(code);
            }
            if (typeof editorStatus !== 'undefined' && editorStatus) {
                editorStatus.innerText = isEn ? 'Table code copied!' : '¡Código de tabla copiado!';
                editorStatus.style.color = '#10B981';
                setTimeout(() => {
                    editorStatus.innerText = isEn ? 'Auto-saved' : 'Guardado automático';
                }, 2000);
            }
            if (typeof showToast === 'function') {
                showToast(isEn ? 'Table code copied!' : '¡Código de tabla copiado!', 'success');
            }
        };
    }
}

function resizeTable(newRows, newCols, keepValues = true) {
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    newRows = Math.max(1, Math.min(50, newRows));
    newCols = Math.max(1, Math.min(25, newCols));

    const newData = [];
    for (let r = 0; r < newRows; r++) {
        const row = [];
        for (let c = 0; c < newCols; c++) {
            if (keepValues && tableGridState.data[r] && tableGridState.data[r][c] !== undefined) {
                row.push(tableGridState.data[r][c]);
            } else if (r === 0) {
                row.push(isEn ? `Column ${c + 1}` : `Columna ${c + 1}`);
            } else {
                row.push(isEn ? `Data ${r},${c + 1}` : `Dato ${r},${c + 1}`);
            }
        }
        newData.push(row);
    }

    tableGridState.rows = newRows;
    tableGridState.cols = newCols;
    tableGridState.data = newData;

    const inputRows = document.getElementById('tblRowsInput');
    const inputCols = document.getElementById('tblColsInput');
    if (inputRows) inputRows.value = newRows;
    if (inputCols) inputCols.value = newCols;

    renderTableGrid();
    updateTablePreview();
}

function renderTableGrid() {
    const table = document.getElementById('excelGrid');
    if (!table) return;
    table.innerHTML = '';

    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const rows = tableGridState.rows;
    const cols = tableGridState.cols;
    const hasHeader = document.getElementById('tblChkHeader')?.checked ?? true;

    // Fila de encabezado con letras de columna (A, B, C...)
    const colHeaderRow = document.createElement('tr');
    const cornerTh = document.createElement('th');
    cornerTh.className = 'grid-corner';
    colHeaderRow.appendChild(cornerTh);

    for (let c = 0; c < cols; c++) {
        const th = document.createElement('th');
        th.className = 'grid-col-header';
        const colLetter = String.fromCharCode(65 + (c % 26)) + (c >= 26 ? Math.floor(c / 26) : '');
        th.innerText = colLetter;
        th.title = isEn ? `Column ${colLetter}` : `Columna ${colLetter}`;
        colHeaderRow.appendChild(th);
    }
    table.appendChild(colHeaderRow);

    // Filas con celdas editables
    for (let r = 0; r < rows; r++) {
        const tr = document.createElement('tr');

        // Número de fila (1, 2, 3...)
        const rowHeader = document.createElement('td');
        rowHeader.className = 'grid-row-header';
        rowHeader.innerText = r + 1;
        rowHeader.title = isEn ? `Row ${r + 1}` : `Fila ${r + 1}`;
        tr.appendChild(rowHeader);

        for (let c = 0; c < cols; c++) {
            const td = document.createElement('td');
            const input = document.createElement('input');
            input.type = 'text';
            input.className = 'excel-cell-input table-cell-input' + (r === 0 && hasHeader ? ' is-header-cell' : '');
            input.value = (tableGridState.data[r] && tableGridState.data[r][c]) || '';
            input.placeholder = (r === 0 && hasHeader)
                ? (isEn ? `Header ${c + 1}` : `Encabezado ${c + 1}`)
                : (isEn ? `Cell ${r + 1},${c + 1}` : `Celda ${r + 1},${c + 1}`);

            input.oninput = () => {
                tableGridState.data[r][c] = input.value;
                updateTablePreview();
            };

            input.onpaste = (e) => {
                handleCellPaste(e, r, c);
            };

            td.appendChild(input);
            tr.appendChild(td);
        }
        table.appendChild(tr);
    }
}

function handleCellPaste(e, startR, startC) {
    const clipboardData = e.clipboardData || window.clipboardData;
    if (!clipboardData) return;
    const text = clipboardData.getData('text');
    if (!text || (!text.includes('\t') && !text.includes('\n'))) return;

    e.preventDefault();
    const rows = text.trim().split(/\r\n|\n|\r/);
    const requiredRows = Math.max(tableGridState.rows, startR + rows.length);
    let requiredCols = tableGridState.cols;

    rows.forEach(r => {
        const cells = r.split('\t');
        requiredCols = Math.max(requiredCols, startC + cells.length);
    });

    resizeTable(requiredRows, requiredCols, true);

    rows.forEach((r, rIdx) => {
        const cells = r.split('\t');
        cells.forEach((val, cIdx) => {
            const tr = startR + rIdx;
            const tc = startC + cIdx;
            if (tr < tableGridState.rows && tc < tableGridState.cols) {
                tableGridState.data[tr][tc] = val.trim();
            }
        });
    });

    renderTableGrid();
    updateTablePreview();
}

function updateTablePreview() {
    const pre = document.getElementById('tblCodePreview');
    if (pre) {
        pre.innerText = tableOutputSyntax === 'typst' ? generateTypstTable() : generateLatexTable();
    }
}

function generateTypstTable() {
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const rows = tableGridState.rows;
    const cols = tableGridState.cols;
    const hasHeader = document.getElementById('tblChkHeader')?.checked ?? true;
    const hasBorders = document.getElementById('tblChkBorders')?.checked ?? false;
    const alignRaw = document.getElementById('tblAlignSelect')?.value || 'c';
    const typstAlign = alignRaw === 'l' ? 'left' : (alignRaw === 'r' ? 'right' : 'center');
    const defaultCaption = isEn ? 'Table Title' : 'Título de la Tabla';
    const caption = document.getElementById('tblCaptionInput')?.value?.trim() || defaultCaption;
    const rawLabel = document.getElementById('tblLabelInput')?.value?.trim() || 'tab-resultados';
    const cleanLabel = rawLabel.replace(/:/g, '-').replace(/[^a-zA-Z0-9_-]/g, '-');

    const escTypst = (str) => String(str || '').replace(/([\\\[\]#$*_`])/g, '\\$1');

    let out = '#figure(\n';
    out += '  table(\n';
    out += `    columns: ${cols},\n`;
    out += `    align: ${typstAlign},\n`;
    if (!hasBorders) {
        out += '    stroke: (x: none, y: 0.5pt + luma(180)),\n';
    }

    for (let r = 0; r < rows; r++) {
        const cells = [];
        for (let c = 0; c < cols; c++) {
            const val = escTypst((tableGridState.data[r] && tableGridState.data[r][c]) || '');
            cells.push(`[${r === 0 && hasHeader ? `*${val}*` : val}]`);
        }
        if (r === 0 && hasHeader) {
            out += `    table.header(${cells.join(', ')}),\n`;
        } else {
            out += `    ${cells.join(', ')},\n`;
        }
    }

    out += '  ),\n';
    out += `  caption: [${escTypst(caption)}],\n`;
    out += `) <${cleanLabel}>`;
    return out;
}

function generateLatexTable() {
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const rows = tableGridState.rows;
    const cols = tableGridState.cols;
    const hasHeader = document.getElementById('tblChkHeader')?.checked ?? true;
    const useBooktabs = document.getElementById('tblChkBooktabs')?.checked ?? true;
    const hasBorders = document.getElementById('tblChkBorders')?.checked ?? false;
    const align = document.getElementById('tblAlignSelect')?.value || 'c';
    const defaultCaption = isEn ? 'Table Title' : 'Título de la Tabla';
    const caption = document.getElementById('tblCaptionInput')?.value?.trim() || defaultCaption;
    const label = document.getElementById('tblLabelInput')?.value?.trim() || 'tab:resultados';

    let colSpec = '';
    if (hasBorders) {
        colSpec = '|' + Array(cols).fill(align).join('|') + '|';
    } else {
        colSpec = Array(cols).fill(align).join('');
    }

    let out = '\\begin{table}[htbp]\n';
    out += '  \\centering\n';
    out += `  \\caption{${caption}}\n`;
    out += `  \\label{${label}}\n`;
    out += `  \\begin{tabular}{${colSpec}}\n`;

    if (useBooktabs) {
        out += '    \\toprule\n';
    } else if (hasBorders) {
        out += '    \\hline\n';
    }

    for (let r = 0; r < rows; r++) {
        let rowCells = [];
        for (let c = 0; c < cols; c++) {
            let val = (tableGridState.data[r] && tableGridState.data[r][c]) || '';
            val = val.replace(/([&%$#_{}])/g, '\\$1');
            if (r === 0 && hasHeader) {
                rowCells.push(`\\textbf{${val}}`);
            } else {
                rowCells.push(val);
            }
        }
        out += '    ' + rowCells.join(' & ') + ' \\\\\n';

        if (r === 0 && hasHeader) {
            if (useBooktabs) out += '    \\midrule\n';
            else if (hasBorders) out += '    \\hline\n';
        } else if (hasBorders && r < rows - 1) {
            out += '    \\hline\n';
        }
    }

    if (useBooktabs) {
        out += '    \\bottomrule\n';
    } else if (hasBorders) {
        out += '    \\hline\n';
    }

    out += '  \\end{tabular}\n';
    out += '\\end{table}';
    return out;
}

window.insertImageCode = function(filename) {
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const isTypst = typeof isTypstProject === 'function' && isTypstProject();
    if (!isTypst) {
        // 1. Asegurar que \usepackage{graphicx} esté en el preámbulo
        ensureGraphicxPackage();
    }

    // 2. Limpiar nombre para la etiqueta label
    const labelClean = filename.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase();

    // 3. Generar el entorno figure completo
    const figDesc = isEn ? 'Figure description' : 'Descripción de la figura';
    const snippet = isTypst
        ? `\n#figure(\n  image("${filename}", width: 70%),\n  caption: [${figDesc}],\n) <fig-${labelClean.replace(/_/g, '-')}>\n`
        : `\n\\begin{figure}[h]\n  \\centering\n  \\includegraphics[width=0.7\\linewidth]{${filename}}\n  \\caption{${figDesc}}\n  \\label{fig:${labelClean}}\n\\end{figure}\n`;
    
    // 4. Insertar en la posición actual del cursor o al final
    const start = codeEditor.selectionStart !== undefined ? codeEditor.selectionStart : codeEditor.value.length;
    const end = codeEditor.selectionEnd !== undefined ? codeEditor.selectionEnd : start;

    codeEditor.value = codeEditor.value.substring(0, start) + snippet + codeEditor.value.substring(end);
    codeEditor.selectionStart = codeEditor.selectionEnd = start + snippet.length;
    codeEditor.focus();

    updateLineNumbers();
    triggerAutoSave();

    // Feedback visual amigable
    editorStatus.innerText = isEn ? `Figure "${filename}" inserted!` : `¡Figura "${filename}" insertada!`;
    editorStatus.style.color = '#FF6B35';
    setTimeout(() => {
        editorStatus.innerText = isEn ? 'Auto-saved' : 'Guardado automático';
        editorStatus.style.color = '#10B981';
    }, 2500);

    const mUpload = document.getElementById('modalUpload');
    if (mUpload) mUpload.classList.add('hidden');
};
