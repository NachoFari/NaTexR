// Barra Lateral Estilo Overleaf (Archivos + Esquema)
function sbIcon(name, size = 14, cls = '') {
    return typeof window.natexIcon === 'function' ? window.natexIcon(name, size, cls) : '';
}

function initProjectSidebar() {
    const sidebar = document.getElementById('projectSidebar');
    const btnToggle = document.getElementById('btnToggleSidebar');
    const btnCollapse = document.getElementById('btnCollapseSidebar');
    const btnNewFile = document.getElementById('btnSidebarNewFile');
    const btnNewFolder = document.getElementById('btnSidebarNewFolder');
    const btnUpload = document.getElementById('btnSidebarUpload');
    const fileInput = document.getElementById('sidebarFileInput');
    const hResizer = document.getElementById('sidebarHResizer');

    const titleFileTree = document.getElementById('titleFileTree');
    const titleOutline = document.getElementById('titleOutline');
    const treeContainer = document.getElementById('fileTreeContainer');
    const outlineContainer = document.getElementById('outlineContainer');

    // Toggle ocultar / mostrar barra lateral
    if (btnToggle && sidebar) {
        btnToggle.onclick = () => {
            sidebar.classList.toggle('collapsed');
        };
    }
    if (btnCollapse && sidebar) {
        btnCollapse.onclick = () => {
            sidebar.classList.add('collapsed');
        };
    }

    // Colapsar secciones individualmente con flechita ⌵
    if (titleFileTree && treeContainer) {
        titleFileTree.onclick = () => {
            titleFileTree.classList.toggle('collapsed');
            treeContainer.style.display = titleFileTree.classList.contains('collapsed') ? 'none' : 'block';
        };
    }
    if (titleOutline && outlineContainer) {
        titleOutline.onclick = () => {
            titleOutline.classList.toggle('collapsed');
            outlineContainer.style.display = titleOutline.classList.contains('collapsed') ? 'none' : 'block';
        };
    }

    // Resizer horizontal entre árbol de archivos y esquema
    if (hResizer && sidebar) {
        let isDraggingH = false;
        let startY = 0;
        let startTreeH = 0;

        hResizer.onmousedown = (e) => {
            isDraggingH = true;
            startY = e.clientY;
            const treeSec = document.getElementById('sidebarSectionTree');
            startTreeH = treeSec ? treeSec.offsetHeight : 200;
            hResizer.classList.add('dragging');
            document.body.style.cursor = 'row-resize';
            e.preventDefault();
        };

        window.addEventListener('mousemove', (e) => {
            if (!isDraggingH) return;
            const dy = e.clientY - startY;
            const treeSec = document.getElementById('sidebarSectionTree');
            const outlineSec = document.getElementById('sidebarSectionOutline');
            if (treeSec && outlineSec) {
                const newTreeH = Math.max(70, Math.min(sidebar.offsetHeight - 120, startTreeH + dy));
                treeSec.style.flex = 'none';
                treeSec.style.height = `${newTreeH}px`;
                outlineSec.style.flex = '1';
            }
        });

        window.addEventListener('mouseup', () => {
            if (isDraggingH) {
                isDraggingH = false;
                hResizer.classList.remove('dragging');
                document.body.style.cursor = '';
            }
        });
    }

    // Botón Nuevo Archivo 📄+
    if (btnNewFile) {
        btnNewFile.onclick = async () => {
            const isEn = currentLanguage === 'en';
            const isTypst = typeof isTypstProject === 'function' && isTypstProject();
            const defaultExt = isTypst ? '.typ' : '.tex';
            const exName = isTypst ? (isEn ? 'section1.typ' : 'seccion1.typ') : (isEn ? 'chapter1.tex' : 'capitulo1.tex');
            const filename = await showAppPrompt({
                title: isEn ? 'New File' : 'Nuevo Archivo',
                message: isEn ? `Name for new file (e.g. ${exName}, refs.bib):` : `Nombre del nuevo archivo (ej. ${exName}, referencias.bib):`,
                placeholder: exName,
                confirmText: isEn ? 'Create' : 'Crear',
                cancelText: isEn ? 'Cancel' : 'Cancelar'
            });
            if (!filename || !filename.trim()) return;
            let clean = filename.trim().replace(/\\/g, '/').replace(/\s+/g, '_');
            if (!clean.includes('.')) {
                clean += defaultExt;
            }
            if (clean.includes('/')) {
                const parentDir = clean.substring(0, clean.lastIndexOf('/'));
                expandedFolders.add(parentDir);
                saveExpandedFolders();
            }

            try {
                if (codeEditor && currentOpenFile) {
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

                const res = await fetch('/api/project/file/create', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({ name: currentProject, filename: clean, is_folder: false })
                });
                const data = await res.json();
                if (data.success) {
                    await loadProjectCode(currentProject, clean);
                } else {
                    showToast(data.error || (isEn ? 'Error creating file' : 'Error al crear archivo'), 'error');
                }
            } catch (err) {
                showToast(String(err), 'error');
            }
        };
    }

    // Botón Nueva Carpeta 📁+
    if (btnNewFolder) {
        btnNewFolder.onclick = async () => {
            const isEn = currentLanguage === 'en';
            const foldername = await showAppPrompt({
                title: isEn ? 'New Folder' : 'Nueva Carpeta',
                message: isEn ? 'Name for new folder (e.g. images):' : 'Nombre de la nueva carpeta (ej. imagenes):',
                placeholder: isEn ? 'images' : 'imagenes',
                confirmText: isEn ? 'Create' : 'Crear',
                cancelText: isEn ? 'Cancel' : 'Cancelar'
            });
            if (!foldername || !foldername.trim()) return;
            const clean = foldername.trim().replace(/\\/g, '/').replace(/\s+/g, '_');

            try {
                const res = await fetch('/api/project/file/create', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({ name: currentProject, filename: clean, is_folder: true })
                });
                const data = await res.json();
                if (data.success) {
                    expandedFolders.add(clean);
                    saveExpandedFolders();
                    await loadProjectCode(currentProject, currentOpenFile);
                } else {
                    showToast(data.error || (isEn ? 'Error creating folder' : 'Error al crear carpeta'), 'error');
                }
            } catch (err) {
                showToast(String(err), 'error');
            }
        };
    }

    // Botón Subir Archivo ⬆️
    if (btnUpload && fileInput) {
        btnUpload.onclick = () => fileInput.click();
        fileInput.onchange = async (e) => {
            if (e.target.files && e.target.files.length > 0) {
                for (let file of e.target.files) {
                    await uploadFileToProject(file);
                }
                fileInput.value = '';
                await loadProjectCode(currentProject, currentOpenFile);
            }
        };
    }

    // Soporte Drag and Drop sobre la barra lateral
    if (sidebar) {
        sidebar.addEventListener('dragover', (e) => {
            if (e.target.closest('.file-tree-container') || e.target.closest('.file-tree-item')) return;
            e.preventDefault();
            sidebar.style.borderColor = 'var(--fox-orange)';
        });
        sidebar.addEventListener('dragleave', (e) => {
            sidebar.style.borderColor = '';
        });
        sidebar.addEventListener('drop', async (e) => {
            if (e.target.closest('.file-tree-container') || e.target.closest('.file-tree-item')) return;
            e.preventDefault();
            sidebar.style.borderColor = '';
            if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                for (let file of e.dataTransfer.files) {
                    await uploadFileToProject(file);
                }
                await loadProjectCode(currentProject, currentOpenFile);
            }
        });
    }
}

async function uploadFileToProject(file, targetFolder = '') {
    return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = async (event) => {
            const base64Data = event.target.result;
            const destFilename = targetFolder ? `${targetFolder}/${file.name}` : file.name;
            try {
                const res = await fetch('/api/project/upload_base64', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({
                        project: currentProject,
                        filename: destFilename,
                        data: base64Data
                    })
                });
                const data = await res.json();
                if (data.success) {
                    showToast((currentLanguage === 'en' ? 'Uploaded ' : '¡Subido: ') + file.name, 'success');
                } else {
                    showToast(data.error || (currentLanguage === 'en' ? 'Error uploading file' : 'Error al subir archivo'), 'error');
                }
            } catch (err) {
                console.error('Error al subir archivo:', err);
                showToast(String(err), 'error');
            }
            resolve();
        };
        reader.readAsDataURL(file);
    });
}

function loadExpandedFolders() {
    try {
        const raw = localStorage.getItem('natex_expanded_folders');
        if (!raw) return new Set(['Test']);
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return new Set(['Test']);
        return new Set(parsed.filter(item => typeof item === 'string' && item.trim().length > 0));
    } catch (_) {
        return new Set(['Test']);
    }
}

const expandedFolders = loadExpandedFolders();
function saveExpandedFolders() {
    try {
        localStorage.setItem('natex_expanded_folders', JSON.stringify([...expandedFolders]));
    } catch(e) {}
}

function remapExpandedFoldersPrefix(oldPath, newPath) {
    const cleanOld = String(oldPath || '').replace(/\\/g, '/').replace(/\/+$/, '');
    if (!cleanOld) return;
    const cleanNew = newPath ? String(newPath).replace(/\\/g, '/').replace(/\/+$/, '') : null;
    const nextEntries = [];
    for (const entry of expandedFolders) {
        if (entry === cleanOld || entry.startsWith(cleanOld + '/')) {
            if (cleanNew) {
                const suffix = entry.slice(cleanOld.length);
                nextEntries.push(cleanNew + suffix);
            }
        } else {
            nextEntries.push(entry);
        }
    }
    expandedFolders.clear();
    nextEntries.forEach(p => expandedFolders.add(p));
    saveExpandedFolders();
}

function remapOpenTabsAndCurrentFile(oldPath, newPath) {
    const cleanOld = String(oldPath || '').replace(/\\/g, '/').replace(/\/+$/, '');
    if (!cleanOld) return;
    const cleanNew = newPath ? String(newPath).replace(/\\/g, '/').replace(/\/+$/, '') : null;
    const fallbackMain = (typeof isTypstProject === 'function' && isTypstProject()) ? 'main.typ' : 'main.tex';

    if (typeof openFileTabs !== 'undefined' && Array.isArray(openFileTabs)) {
        const remapped = [];
        const seen = new Set();
        for (const tab of openFileTabs) {
            if (typeof tab !== 'string') continue;
            const normTab = tab.replace(/\\/g, '/');
            let target = normTab;
            if (normTab === cleanOld || normTab.startsWith(cleanOld + '/')) {
                if (!cleanNew) continue;
                target = cleanNew + normTab.slice(cleanOld.length);
            }
            if (!seen.has(target)) {
                seen.add(target);
                remapped.push(target);
            }
        }
        openFileTabs.length = 0;
        remapped.forEach(t => openFileTabs.push(t));
    }

    if (typeof currentOpenFile === 'string' && currentOpenFile) {
        const normCur = currentOpenFile.replace(/\\/g, '/');
        if (normCur === cleanOld || normCur.startsWith(cleanOld + '/')) {
            if (cleanNew) {
                currentOpenFile = cleanNew + normCur.slice(cleanOld.length);
            } else {
                const remaining = (typeof openFileTabs !== 'undefined' && Array.isArray(openFileTabs) && openFileTabs.length > 0)
                    ? openFileTabs[0]
                    : fallbackMain;
                currentOpenFile = remaining;
            }
        }
    }

    if (typeof renderOpenFileTabs === 'function') {
        renderOpenFileTabs();
    }
}

async function openProjectFolderInExplorer(pathHint) {
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    try {
        const res = await fetch('/api/project/open_folder', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: currentProject, file: pathHint || '' })
        });
        const data = await res.json();
        if (!data.success && typeof showToast === 'function') {
            showToast(data.error || (isEn ? 'Could not open folder' : 'No se pudo abrir la carpeta'), 'error');
        }
    } catch (err) {
        if (typeof showToast === 'function') showToast(String(err), 'error');
    }
}

let draggedItemPath = null;

async function moveTreeItem(srcPath, destFolder = '') {
    const isProtectedMain = srcPath === 'main.tex' || srcPath === 'main.typ';
    if (!srcPath || isProtectedMain) {
        showToast(currentLanguage === 'en' ? `Cannot move ${srcPath || 'main file'}` : `No se puede mover el archivo principal ${srcPath || ''}`.trim(), 'error');
        return;
    }
    const cleanSrc = srcPath.replace(/\\/g, '/');
    const cleanDest = (destFolder || '').replace(/\\/g, '/');
    const lastSlash = cleanSrc.lastIndexOf('/');
    const currentFolder = lastSlash === -1 ? '' : cleanSrc.substring(0, lastSlash);
    if (currentFolder === cleanDest) {
        return;
    }

    try {
        const res = await fetch('/api/project/file/move', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
                name: currentProject,
                src: cleanSrc,
                dest_folder: cleanDest
            })
        });
        const data = await res.json();
        if (data.success) {
            const isEn = currentLanguage === 'en';
            showToast(isEn ? 'Moved successfully!' : '¡Movido con éxito!', 'success');
            if (cleanDest) {
                expandedFolders.add(cleanDest);
                saveExpandedFolders();
            }
            const targetNewPath = data.new_path || (cleanDest ? `${cleanDest}/${cleanSrc.split('/').pop()}` : cleanSrc.split('/').pop());
            remapExpandedFoldersPrefix(cleanSrc, targetNewPath);
            remapOpenTabsAndCurrentFile(cleanSrc, targetNewPath);
            await loadProjectCode(currentProject, currentOpenFile);
        } else {
            showToast(data.error || (currentLanguage === 'en' ? 'Error moving item' : 'Error al mover elemento'), 'error');
        }
    } catch (err) {
        showToast(String(err), 'error');
    }
}

function setupTreeContainerDnD() {
    const treeContainer = document.getElementById('fileTreeContainer');
    if (!treeContainer || treeContainer._hasDnD) return;
    treeContainer._hasDnD = true;

    treeContainer.addEventListener('dragover', (e) => {
        if (e.target.closest('.folder-item')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        treeContainer.classList.add('drag-over');
    });

    treeContainer.addEventListener('dragleave', (e) => {
        if (!treeContainer.contains(e.relatedTarget)) {
            treeContainer.classList.remove('drag-over');
        }
    });

    treeContainer.addEventListener('drop', async (e) => {
        if (e.target.closest('.folder-item')) return;
        e.preventDefault();
        treeContainer.classList.remove('drag-over');

        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            for (let file of e.dataTransfer.files) {
                await uploadFileToProject(file, '');
            }
            await loadProjectCode(currentProject, currentOpenFile);
            return;
        }

        const srcPath = draggedItemPath || e.dataTransfer.getData('text/plain');
        if (!srcPath || srcPath === 'main.tex' || srcPath === 'main.typ') return;
        await moveTreeItem(srcPath, '');
    });
}

function renderFileTree(files) {
    const container = document.getElementById('fileTreeList');
    if (!container) return;
    container.innerHTML = '';

    let fileList = Array.isArray(files) ? [...files] : [];
    fileList = fileList.map(f => typeof f === 'string' ? { name: f, path: f, is_dir: false } : f);

    // Filtrar archivos auxiliares del compilador
    const IGNORED = ['.synctex.gz', '.synctex', '.aux', '.log', '.out', '.toc', '.fls', '.fdb_latexmk', '.bbl', '.blg', '.xdv', '.pdf'];
    fileList = fileList.filter(f => !IGNORED.some(ext => (f.name || '').toLowerCase().endsWith(ext)));

    // main.typ (Typst) o main.tex (LaTeX) siempre visible en la raíz según motor del proyecto
    const isTypst = typeof isTypstProject === 'function' && isTypstProject();
    const hasAnyMain = fileList.some(f => {
        const p = f.path || f.name;
        return p === 'main.tex' || p === 'main.typ';
    });
    if (!hasAnyMain) {
        const defaultMain = isTypst ? 'main.typ' : 'main.tex';
        fileList.unshift({ name: defaultMain, path: defaultMain, is_dir: false });
    }

    function sortNodes(nodes, isRoot = false) {
        return nodes.sort((a, b) => {
            const aPath = a.path || a.name;
            const bPath = b.path || b.name;
            const aIsMain = isRoot && (aPath === 'main.typ' || aPath === 'main.tex');
            const bIsMain = isRoot && (bPath === 'main.typ' || bPath === 'main.tex');
            if (aIsMain && !bIsMain) return -1;
            if (!aIsMain && bIsMain) return 1;
            if (a.is_dir && !b.is_dir) return -1;
            if (!a.is_dir && b.is_dir) return 1;
            return a.name.localeCompare(b.name);
        });
    }

    function createNodeElement(node, isRoot = false) {
        const nodePath = node.path || node.name;
        const wrapper = document.createElement('div');
        wrapper.className = 'tree-node-wrapper';

        if (node.is_dir) {
            const isExpanded = expandedFolders.has(nodePath);
            const folderRow = document.createElement('div');
            folderRow.className = 'file-tree-item folder-item';
            folderRow.dataset.path = nodePath;

            const optsTitle = (typeof currentLanguage !== 'undefined' && currentLanguage === 'en') ? 'Options' : 'Opciones';
            folderRow.innerHTML = `
                <div class="file-label">
                    <span class="folder-chevron">${sbIcon(isExpanded ? 'chevronDown' : 'chevronRight', 12)}</span>
                    <span class="file-icon">${sbIcon(isExpanded ? 'folderOpen' : 'folder', 14)}</span>
                    <span class="file-name" title="${escapeHtml(node.name)}">${escapeHtml(node.name)}</span>
                </div>
                <button class="file-more-btn" title="${optsTitle}">⋮</button>
            `;

            // Drag and Drop para carpetas
            folderRow.setAttribute('draggable', 'true');
            folderRow.addEventListener('dragstart', (e) => {
                draggedItemPath = nodePath;
                e.dataTransfer.setData('text/plain', nodePath);
                e.dataTransfer.effectAllowed = 'move';
                folderRow.classList.add('is-dragging');
            });
            folderRow.addEventListener('dragend', () => {
                draggedItemPath = null;
                folderRow.classList.remove('is-dragging');
            });

            folderRow.addEventListener('dragover', (e) => {
                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = 'move';
                folderRow.classList.add('drag-over');
            });
            folderRow.addEventListener('dragleave', (e) => {
                if (!folderRow.contains(e.relatedTarget)) {
                    folderRow.classList.remove('drag-over');
                }
            });
            folderRow.addEventListener('drop', async (e) => {
                e.preventDefault();
                e.stopPropagation();
                folderRow.classList.remove('drag-over');

                // Archivos externos de Windows
                if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                    for (let file of e.dataTransfer.files) {
                        await uploadFileToProject(file, nodePath);
                    }
                    expandedFolders.add(nodePath);
                    saveExpandedFolders();
                    await loadProjectCode(currentProject, currentOpenFile);
                    return;
                }

                // Mover archivo/carpeta interno
                const srcPath = draggedItemPath || e.dataTransfer.getData('text/plain');
                if (!srcPath || srcPath === nodePath || srcPath === 'main.tex' || srcPath === 'main.typ') return;
                if (nodePath.startsWith(srcPath + '/')) {
                    showToast(currentLanguage === 'en' ? 'Cannot move folder into itself' : 'No puedes mover una carpeta dentro de sí misma', 'error');
                    return;
                }

                await moveTreeItem(srcPath, nodePath);
            });

            const childrenContainer = document.createElement('div');
            childrenContainer.className = 'folder-children';
            childrenContainer.style.display = isExpanded ? 'block' : 'none';

            let children = node.children || [];
            children = children.filter(f => !IGNORED.some(ext => (f.name || '').toLowerCase().endsWith(ext)));
            sortNodes(children, false);

            if (children.length === 0) {
                const emptyItem = document.createElement('div');
                emptyItem.className = 'file-tree-empty-folder';
                emptyItem.innerText = currentLanguage === 'en' ? '(empty folder)' : '(carpeta vacía)';
                childrenContainer.appendChild(emptyItem);
            } else {
                children.forEach(child => {
                    childrenContainer.appendChild(createNodeElement(child, false));
                });
            }

            // Click en la fila de la carpeta para expandir/colapsar
            folderRow.onclick = (e) => {
                if (e.target.closest('.file-more-btn')) {
                    e.stopPropagation();
                    openFolderContextMenu(node, e);
                    return;
                }
                const nowExpanded = !expandedFolders.has(nodePath);
                if (nowExpanded) {
                    expandedFolders.add(nodePath);
                } else {
                    expandedFolders.delete(nodePath);
                }
                saveExpandedFolders();

                const chevron = folderRow.querySelector('.folder-chevron');
                const icon = folderRow.querySelector('.file-icon');
                if (chevron) chevron.innerHTML = sbIcon(nowExpanded ? 'chevronDown' : 'chevronRight', 12);
                if (icon) icon.innerHTML = sbIcon(nowExpanded ? 'folderOpen' : 'folder', 14);
                childrenContainer.style.display = nowExpanded ? 'block' : 'none';
            };

            // Menú contextual clic derecho en carpeta
            folderRow.addEventListener('contextmenu', (e) => {
                e.preventDefault();
                e.stopPropagation();
                openFolderContextMenu(node, e);
            });

            wrapper.appendChild(folderRow);
            wrapper.appendChild(childrenContainer);
            return wrapper;

        } else {
            // Es archivo
            const fileRow = document.createElement('div');
            const isActive = (nodePath === currentOpenFile || node.name === currentOpenFile);
            fileRow.className = 'file-tree-item' + (isActive ? ' active' : '');
            fileRow.dataset.path = nodePath;

            let icon = sbIcon('fileGeneric', 14);
            const ext = node.name.split('.').pop().toLowerCase();
            if (ext === 'typ') icon = sbIcon('fileTyp', 14, 'nx-icon-typst');
            else if (ext === 'tex') icon = sbIcon('fileTex', 14, 'nx-icon-latex');
            else if (ext === 'bib') icon = sbIcon('fileBib', 14);
            else if (isImageFile(node.name)) icon = sbIcon('image', 14);
            else if (['sty', 'cls'].includes(ext)) icon = sbIcon('settings', 14);

            const optsTitle = (typeof currentLanguage !== 'undefined' && currentLanguage === 'en') ? 'Options' : 'Opciones';
            const isMainRootFile = (nodePath === 'main.tex' || nodePath === 'main.typ');
            fileRow.innerHTML = `
                <div class="file-label">
                    <span style="width: 10px; display: inline-block; flex-shrink: 0;"></span>
                    <span class="file-icon">${icon}</span>
                    <span class="file-name" title="${escapeHtml(nodePath)}">${escapeHtml(node.name)}</span>
                </div>
                ${!isMainRootFile ? `<button class="file-more-btn" title="${optsTitle}">⋮</button>` : ''}
            `;

            // Drag and Drop para archivos
            if (!isMainRootFile) {
                fileRow.setAttribute('draggable', 'true');
                fileRow.addEventListener('dragstart', (e) => {
                    draggedItemPath = nodePath;
                    e.dataTransfer.setData('text/plain', nodePath);
                    e.dataTransfer.effectAllowed = 'move';
                    fileRow.classList.add('is-dragging');
                });
                fileRow.addEventListener('dragend', () => {
                    draggedItemPath = null;
                    fileRow.classList.remove('is-dragging');
                });
            }

            fileRow.onclick = async (e) => {
                if (e.target.closest('.file-more-btn')) {
                    e.stopPropagation();
                    openFileContextMenu(node, e);
                    return;
                }

                if (isImageFile(node.name)) {
                    showImagePreviewModal(nodePath);
                    return;
                }

                if (currentOpenFile !== nodePath) {
                    if (codeEditor && currentOpenFile) {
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

                    await loadProjectCode(currentProject, nodePath);
                    if (codeEditor) codeEditor.focus();
                }
            };

            // Menú contextual clic derecho en archivo (incluye main.tex / main.typ)
            fileRow.addEventListener('contextmenu', (e) => {
                e.preventDefault();
                e.stopPropagation();
                openFileContextMenu(node, e);
            });

            wrapper.appendChild(fileRow);
            return wrapper;
        }
    }

    sortNodes(fileList, true);
    fileList.forEach(node => {
        container.appendChild(createNodeElement(node, true));
    });
    setupTreeContainerDnD();
}

let _activeFileCtxCleanup = null;

function closeAllFileContextMenus() {
    if (typeof _activeFileCtxCleanup === 'function') {
        _activeFileCtxCleanup();
        _activeFileCtxCleanup = null;
    }
    const existing = document.getElementById('activeFileContextMenu');
    if (existing) existing.remove();
}

function positionSidebarContextMenu(menu, event) {
    const MARGIN = 8;
    menu.style.visibility = 'hidden';
    menu.style.left = '0px';
    menu.style.top = '0px';
    document.body.appendChild(menu);

    let anchorX = MARGIN;
    let anchorY = MARGIN;
    if (event && event.type === 'contextmenu' && typeof event.clientX === 'number' && typeof event.clientY === 'number') {
        anchorX = event.clientX;
        anchorY = event.clientY;
    } else if (event && event.target && typeof event.target.getBoundingClientRect === 'function') {
        const btnRect = event.target.getBoundingClientRect();
        anchorX = Math.max(MARGIN, btnRect.right - 160);
        anchorY = btnRect.bottom + 4;
    }

    const rect = menu.getBoundingClientRect();
    const maxLeft = Math.max(MARGIN, window.innerWidth - rect.width - MARGIN);
    const maxTop = Math.max(MARGIN, window.innerHeight - rect.height - MARGIN);
    const clampedLeft = Math.max(MARGIN, Math.min(anchorX, maxLeft));
    const clampedTop = Math.max(MARGIN, Math.min(anchorY, maxTop));

    menu.style.left = `${clampedLeft}px`;
    menu.style.top = `${clampedTop}px`;
    menu.style.visibility = '';

    const onOutsideClick = (e) => {
        if (!menu.contains(e.target)) closeAllFileContextMenus();
    };
    const onKeyDown = (e) => {
        if (e.key === 'Escape') closeAllFileContextMenus();
    };
    const onViewportChange = () => closeAllFileContextMenus();

    const timer = setTimeout(() => {
        document.addEventListener('mousedown', onOutsideClick, true);
        document.addEventListener('keydown', onKeyDown, true);
        window.addEventListener('resize', onViewportChange);
        window.addEventListener('scroll', onViewportChange, true);
    }, 0);

    _activeFileCtxCleanup = () => {
        clearTimeout(timer);
        document.removeEventListener('mousedown', onOutsideClick, true);
        document.removeEventListener('keydown', onKeyDown, true);
        window.removeEventListener('resize', onViewportChange);
        window.removeEventListener('scroll', onViewportChange, true);
    };
}

function createSidebarCtxItem(iconName, label, opts = {}) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nx-ctx-item' + (opts.danger ? ' is-danger' : '');
    btn.setAttribute('role', 'menuitem');
    if (opts.title) btn.title = opts.title;
    if (opts.disabled) {
        btn.disabled = true;
        btn.setAttribute('aria-disabled', 'true');
        btn.style.opacity = '0.45';
        btn.style.cursor = 'not-allowed';
        btn.style.pointerEvents = 'none';
    }
    btn.innerHTML = sbIcon(iconName, 14) + ' <span>' + escapeHtml(label) + '</span>';
    return btn;
}

function createSidebarCtxDivider() {
    const div = document.createElement('div');
    div.className = 'nx-ctx-divider';
    div.setAttribute('role', 'separator');
    return div;
}

function openFolderContextMenu(folder, event) {
    closeAllFileContextMenus();
    if (typeof window.closeGlobalContextMenu === 'function') window.closeGlobalContextMenu();

    const menu = document.createElement('div');
    menu.className = 'nx-context-menu';
    menu.id = 'activeFileContextMenu';
    menu.setAttribute('role', 'menu');

    const folderPath = folder.path || folder.name;
    const isEn = currentLanguage === 'en';

    const header = document.createElement('div');
    header.className = 'nx-ctx-header';
    header.textContent = folder.name;
    menu.appendChild(header);

    // 1. Nuevo archivo aquí
    const btnNewFile = createSidebarCtxItem('fileGeneric', isEn ? 'New File Here' : 'Nuevo Archivo Aquí');
    btnNewFile.onclick = async (e) => {
        e.stopPropagation();
        closeAllFileContextMenus();
        const isTypst = typeof isTypstProject === 'function' && isTypstProject();
        const defaultExt = isTypst ? '.typ' : '.tex';
        const exPlaceholder = isTypst ? (isEn ? 'section.typ' : 'seccion.typ') : (isEn ? 'chapter.tex' : 'capitulo.tex');
        const fname = await showAppPrompt({
            title: isEn ? 'New File' : 'Nuevo Archivo',
            message: isEn ? `New file name in ${folder.name}/:` : `Nombre del nuevo archivo en ${folder.name}/:`,
            placeholder: exPlaceholder,
            confirmText: isEn ? 'Create' : 'Crear',
            cancelText: isEn ? 'Cancel' : 'Cancelar'
        });
        if (!fname || !fname.trim()) return;
        let clean = fname.trim().replace(/\s+/g, '_');
        if (!clean.includes('.')) clean += defaultExt;
        const fullRelPath = `${folderPath}/${clean}`;
        try {
            const res = await fetch('/api/project/file/create', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({ name: currentProject, filename: fullRelPath, is_folder: false })
            });
            const data = await res.json();
            if (data.success) {
                expandedFolders.add(folderPath);
                saveExpandedFolders();
                await loadProjectCode(currentProject, fullRelPath);
            } else {
                showToast(data.error || 'Error al crear archivo', 'error');
            }
        } catch (err) { showToast(String(err), 'error'); }
    };

    // 2. Nueva subcarpeta aquí
    const btnNewSubfolder = createSidebarCtxItem('folder', isEn ? 'New Subfolder' : 'Nueva Subcarpeta');
    btnNewSubfolder.onclick = async (e) => {
        e.stopPropagation();
        closeAllFileContextMenus();
        const subname = await showAppPrompt({
            title: isEn ? 'New Subfolder' : 'Nueva Subcarpeta',
            message: isEn ? `New subfolder in ${folder.name}/:` : `Nombre de la subcarpeta en ${folder.name}/:`,
            placeholder: isEn ? 'sections' : 'secciones',
            confirmText: isEn ? 'Create' : 'Crear',
            cancelText: isEn ? 'Cancel' : 'Cancelar'
        });
        if (!subname || !subname.trim()) return;
        const clean = subname.trim().replace(/\s+/g, '_');
        const fullRelPath = `${folderPath}/${clean}`;
        try {
            const res = await fetch('/api/project/file/create', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({ name: currentProject, filename: fullRelPath, is_folder: true })
            });
            const data = await res.json();
            if (data.success) {
                expandedFolders.add(folderPath);
                expandedFolders.add(fullRelPath);
                saveExpandedFolders();
                await loadProjectCode(currentProject, currentOpenFile);
            } else {
                showToast(data.error || (isEn ? 'Error creating subfolder' : 'Error al crear subcarpeta'), 'error');
            }
        } catch (err) { showToast(String(err), 'error'); }
    };

    // 3. Copiar ruta / Abrir en explorador
    const btnCopyPath = createSidebarCtxItem('copy', isEn ? 'Copy Path' : 'Copiar Ruta');
    btnCopyPath.onclick = (e) => {
        e.stopPropagation();
        closeAllFileContextMenus();
        navigator.clipboard?.writeText(folderPath).catch(() => {});
        showToast(isEn ? 'Path copied to clipboard!' : '¡Ruta copiada al portapapeles!', 'success');
    };

    const btnOpenExplorer = createSidebarCtxItem('folderOpen', isEn ? 'Open in Explorer' : 'Abrir en explorador');
    btnOpenExplorer.onclick = (e) => {
        e.stopPropagation();
        closeAllFileContextMenus();
        openProjectFolderInExplorer(folderPath);
    };

    // 4. Renombrar carpeta
    const btnRename = createSidebarCtxItem('edit', isEn ? 'Rename Folder' : 'Renombrar Carpeta');
    btnRename.onclick = async (e) => {
        e.stopPropagation();
        closeAllFileContextMenus();
        const newName = await showAppPrompt({
            title: isEn ? 'Rename Folder' : 'Renombrar Carpeta',
            message: isEn ? 'New folder name:' : 'Nuevo nombre para la carpeta:',
            defaultValue: folder.name
        });
        if (!newName || !newName.trim() || newName === folder.name) return;
        const cleanName = newName.trim().replace(/\s+/g, '_');
        try {
            const res = await fetch('/api/project/file/rename', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({
                    name: currentProject,
                    old_filename: folderPath,
                    new_filename: cleanName
                })
            });
            const data = await res.json();
            if (data.success) {
                const updatedPath = data.new_filename || (folderPath.includes('/')
                    ? folderPath.slice(0, folderPath.lastIndexOf('/') + 1) + cleanName
                    : cleanName);
                remapExpandedFoldersPrefix(folderPath, updatedPath);
                remapOpenTabsAndCurrentFile(folderPath, updatedPath);
                await loadProjectCode(currentProject, currentOpenFile);
            } else {
                showToast(data.error || (isEn ? 'Error renaming folder' : 'Error al renombrar carpeta'), 'error');
            }
        } catch (err) { showToast(String(err), 'error'); }
    };

    // 5. Eliminar carpeta
    const btnDelete = createSidebarCtxItem('trash', isEn ? 'Delete Folder' : 'Eliminar Carpeta', { danger: true });
    btnDelete.onclick = async (e) => {
        e.stopPropagation();
        closeAllFileContextMenus();
        const ok = await showAppConfirm({
            title: isEn ? 'Delete Folder' : 'Eliminar Carpeta',
            message: isEn ? `Are you sure you want to delete folder "${folder.name}" and all its contents?` : `¿Estás seguro de que deseas eliminar la carpeta "${folder.name}" y todos sus contenidos?`,
            confirmText: isEn ? 'Delete' : 'Eliminar',
            cancelText: isEn ? 'Cancel' : 'Cancelar'
        });
        if (!ok) return;
        try {
            const res = await fetch('/api/project/file/delete', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({
                    name: currentProject,
                    filename: folderPath
                })
            });
            const data = await res.json();
            if (data.success) {
                remapExpandedFoldersPrefix(folderPath, null);
                remapOpenTabsAndCurrentFile(folderPath, null);
                await loadProjectCode(currentProject, currentOpenFile);
            } else {
                showToast(data.error || (isEn ? 'Error deleting folder' : 'Error al eliminar carpeta'), 'error');
            }
        } catch (err) { showToast(String(err), 'error'); }
    };

    menu.appendChild(btnNewFile);
    menu.appendChild(btnNewSubfolder);
    menu.appendChild(createSidebarCtxDivider());
    menu.appendChild(btnCopyPath);
    menu.appendChild(btnOpenExplorer);
    menu.appendChild(createSidebarCtxDivider());
    menu.appendChild(btnRename);
    menu.appendChild(btnDelete);

    positionSidebarContextMenu(menu, event);
}

function openFileContextMenu(file, event) {
    closeAllFileContextMenus();
    if (typeof window.closeGlobalContextMenu === 'function') window.closeGlobalContextMenu();

    const menu = document.createElement('div');
    menu.className = 'nx-context-menu';
    menu.id = 'activeFileContextMenu';
    menu.setAttribute('role', 'menu');

    const filePath = file.path || file.name;
    const isMainRootFile = (filePath === 'main.tex' || filePath === 'main.typ');
    const isEn = currentLanguage === 'en';

    const header = document.createElement('div');
    header.className = 'nx-ctx-header';
    header.textContent = file.name;
    menu.appendChild(header);

    const btnRename = createSidebarCtxItem('edit', isEn ? 'Rename' : 'Renombrar', {
        disabled: isMainRootFile,
        title: isMainRootFile
            ? (isEn ? 'Main document file cannot be renamed' : 'El archivo principal no puede renombrarse')
            : ''
    });
    if (!isMainRootFile) {
        btnRename.onclick = async (e) => {
            e.stopPropagation();
            closeAllFileContextMenus();
            const newName = await showAppPrompt({
                title: isEn ? 'Rename File' : 'Renombrar Archivo',
                message: isEn ? 'New file name:' : 'Nuevo nombre para el archivo:',
                defaultValue: file.name
            });
            if (!newName || !newName.trim() || newName === file.name) return;
            const cleanName = newName.trim().replace(/\s+/g, '_');
            try {
                const res = await fetch('/api/project/file/rename', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({
                        name: currentProject,
                        old_filename: filePath,
                        new_filename: cleanName
                    })
                });
                const data = await res.json();
                if (data.success) {
                    const updatedPath = data.new_filename || (filePath.includes('/')
                        ? filePath.slice(0, filePath.lastIndexOf('/') + 1) + cleanName
                        : cleanName);
                    remapOpenTabsAndCurrentFile(filePath, updatedPath);
                    await loadProjectCode(currentProject, currentOpenFile);
                } else {
                    showToast(data.error || (isEn ? 'Error renaming file' : 'Error al renombrar archivo'), 'error');
                }
            } catch (err) {
                showToast(isEn ? 'Connection error while renaming' : 'Error de conexión al renombrar', 'error');
            }
        };
    }

    const btnCopyPath = createSidebarCtxItem('copy', isEn ? 'Copy Path' : 'Copiar Ruta');
    btnCopyPath.onclick = (e) => {
        e.stopPropagation();
        closeAllFileContextMenus();
        navigator.clipboard?.writeText(filePath).catch(() => {});
        showToast(isEn ? 'Path copied to clipboard!' : '¡Ruta copiada al portapapeles!', 'success');
    };

    const btnOpenExplorer = createSidebarCtxItem('folderOpen', isEn ? 'Open in Explorer' : 'Abrir en explorador');
    btnOpenExplorer.onclick = (e) => {
        e.stopPropagation();
        closeAllFileContextMenus();
        openProjectFolderInExplorer(filePath);
    };

    const btnDelete = createSidebarCtxItem('trash', isEn ? 'Delete' : 'Eliminar', {
        danger: true,
        disabled: isMainRootFile,
        title: isMainRootFile
            ? (isEn ? 'Main document file cannot be deleted' : 'El archivo principal no puede eliminarse')
            : ''
    });
    if (!isMainRootFile) {
        btnDelete.onclick = async (e) => {
            e.stopPropagation();
            closeAllFileContextMenus();
            const ok = await showAppConfirm({
                title: isEn ? 'Delete File' : 'Eliminar Archivo',
                message: isEn ? `Are you sure you want to delete "${file.name}"?` : `¿Estás seguro de que deseas eliminar "${file.name}"?`,
                confirmText: isEn ? 'Delete' : 'Eliminar',
                cancelText: isEn ? 'Cancel' : 'Cancelar'
            });
            if (!ok) return;
            try {
                const res = await fetch('/api/project/file/delete', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({
                        name: currentProject,
                        filename: filePath
                    })
                });
                const data = await res.json();
                if (data.success) {
                    remapOpenTabsAndCurrentFile(filePath, null);
                    await loadProjectCode(currentProject, currentOpenFile);
                } else {
                    showToast(data.error || (isEn ? 'Error deleting file' : 'Error al eliminar archivo'), 'error');
                }
            } catch (err) {
                showToast(isEn ? 'Connection error while deleting' : 'Error de conexión al eliminar', 'error');
            }
        };
    }

    menu.appendChild(btnCopyPath);
    menu.appendChild(btnOpenExplorer);
    menu.appendChild(createSidebarCtxDivider());
    menu.appendChild(btnRename);
    menu.appendChild(btnDelete);

    positionSidebarContextMenu(menu, event);
}

function showImagePreviewModal(filename) {
    const assetUrl = `/api/project/asset?name=${encodeURIComponent(currentProject)}&file=${encodeURIComponent(filename)}&t=${Date.now()}`;
    const snippet = getFigureSnippet(filename);

    let modal = document.getElementById('modalImagePreview');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'modalImagePreview';
        modal.className = 'modal hidden';
        document.body.appendChild(modal);
    }

    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    modal.innerHTML = `
        <div class="modal-content" style="max-width: 480px; text-align: center;">
            <div class="modal-header">
                <h3>${sbIcon('image', 16)} ${escapeHtml(filename)}</h3>
                <button class="modal-close" id="btnCloseImgPrev" title="${isEn ? 'Close' : 'Cerrar'}">&times;</button>
            </div>
            <div class="modal-body" style="padding: 16px;">
                <div style="background: #090a0d; border: 1px solid var(--border-color); border-radius: 8px; padding: 12px; margin-bottom: 14px; display: flex; justify-content: center; align-items: center; min-height: 180px; max-height: 300px; overflow: hidden;">
                    <img src="${assetUrl}" alt="${escapeHtml(filename)}" style="max-width: 100%; max-height: 270px; object-fit: contain; border-radius: 4px;">
                </div>
                <div style="display: flex; gap: 8px; justify-content: center;">
                    <button class="btn-primary" id="btnInsertFigureDoc" style="display:inline-flex;align-items:center;gap:6px;">${sbIcon('plus', 14)} ${isEn ? 'Insert into Document' : 'Insertar en Documento'}</button>
                    <button class="btn-secondary" id="btnCopyFigureCode" style="display:inline-flex;align-items:center;gap:6px;">${sbIcon('copy', 14)} ${isEn ? 'Copy Code' : 'Copiar Código'}</button>
                </div>
            </div>
        </div>
    `;

    modal.classList.remove('hidden');

    const btnClose = modal.querySelector('#btnCloseImgPrev');
    if (btnClose) btnClose.onclick = () => modal.classList.add('hidden');

    const btnInsert = modal.querySelector('#btnInsertFigureDoc');
    if (btnInsert) {
        btnInsert.onclick = () => {
            if (!(typeof isTypstProject === 'function' && isTypstProject())) {
                ensureGraphicxPackage();
            }
            insertAtCursor('\n' + snippet + '\n');
            modal.classList.add('hidden');
            editorStatus.innerHTML = (isEn ? `Figure "${escapeHtml(filename)}" inserted into code ` : `Figura "${escapeHtml(filename)}" insertada en el código `) + sbIcon('check', 12, 'nx-icon-ok');
            editorStatus.style.color = '#10B981';
            setTimeout(() => {
                const enNow = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
                editorStatus.innerHTML = `<span data-i18n="status_auto_saved">${enNow ? 'Auto-saved' : 'Guardado automático'}</span> ${sbIcon('check', 12, 'nx-icon-ok')}`;
            }, 2500);
        };
    }

    const btnCopy = modal.querySelector('#btnCopyFigureCode');
    if (btnCopy) {
        btnCopy.onclick = async () => {
            try {
                await navigator.clipboard.writeText(snippet);
            } catch (err) {
                fallbackCopyText(snippet);
            }
            const orig = btnCopy.innerHTML;
            btnCopy.innerHTML = (currentLanguage === 'en') ? `${sbIcon('check', 13, 'nx-icon-ok')} Copied!` : `${sbIcon('check', 13, 'nx-icon-ok')} ¡Copiado!`;
            setTimeout(() => { btnCopy.innerHTML = orig; }, 1800);
        };
    }
}

// Live Multi-File Parser del Esquema del Documento (LaTeX + Typst)
let _outlineFetchTimer = null;
let _outlineReqSeq = 0;

function normalizeOutlinePath(p) {
    return String(p || '').replace(/\\/g, '/').replace(/^\.\//, '').trim();
}

function getOutlineBasename(p) {
    const norm = normalizeOutlinePath(p);
    const parts = norm.split('/');
    return parts[parts.length - 1] || norm;
}

function stripLatexInlineNonCode(line) {
    if (!line) return '';
    // Strip unescaped % comments first
    let s = line.replace(/(^|[^\\])%.*$/, '$1');
    // Strip \verb<delim>...<delim> and \verb*<delim>...<delim>
    s = s.replace(/\\verb\*?([^a-zA-Z\s]).*?\1/g, '');
    // Strip \texttt{...} handling nested braces
    let idx;
    let guard = 0;
    while ((idx = s.indexOf('\\texttt{')) !== -1 && guard++ < 50) {
        let depth = 1;
        let p = idx + 8;
        while (p < s.length && depth > 0) {
            if (s[p] === '\\' && p + 1 < s.length) { p += 2; continue; }
            if (s[p] === '{') depth++;
            else if (s[p] === '}') depth--;
            p++;
        }
        s = s.slice(0, idx) + s.slice(p);
    }
    return s;
}

function parseLocalOutline(code, isTypst, activeFile) {
    const headings = [];
    if (!code || !code.trim()) return headings;

    const lines = code.split('\n');
    const latexHeadingRegex = /\\(part|chapter|section|subsection|subsubsection)\*?\s*\{([^}]+)\}/;
    const typstHeadingRegex = /^(=+)\s+(.+)$/;
    const LATEX_SKIP_ENV_SET = new Set(['verbatim', 'verbatim*', 'lstlisting', 'minted', 'comment']);

    let chapCount = 0;
    let secCount = 0;
    let subsecCount = 0;
    let subsubsecCount = 0;
    let inTypstBlockComment = false;
    let inTypstFence = false;
    let typstFenceChar = '';
    let typstFenceLen = 0;
    let activeLatexSkipEnv = null;

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmed = line.trim();

        if (isTypst) {
            // Skip fenced code blocks (``` or ~~~)
            const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed);
            if (fenceMatch) {
                const marker = fenceMatch[1];
                if (!inTypstFence) {
                    inTypstFence = true;
                    typstFenceChar = marker[0];
                    typstFenceLen = marker.length;
                } else if (marker[0] === typstFenceChar && marker.length >= typstFenceLen && trimmed === marker) {
                    inTypstFence = false;
                    typstFenceChar = '';
                    typstFenceLen = 0;
                }
                continue;
            }
            if (inTypstFence) continue;

            // Strip /* ... */ block comments and track multi-line comment state
            let scan = line;
            if (inTypstBlockComment) {
                const closeIdx = scan.indexOf('*/');
                if (closeIdx === -1) continue;
                scan = scan.slice(closeIdx + 2);
                inTypstBlockComment = false;
            }
            while (scan.includes('/*')) {
                const openIdx = scan.indexOf('/*');
                const closeIdx = scan.indexOf('*/', openIdx + 2);
                if (closeIdx === -1) {
                    scan = scan.slice(0, openIdx);
                    inTypstBlockComment = true;
                    break;
                }
                scan = scan.slice(0, openIdx) + scan.slice(closeIdx + 2);
            }

            const cleaned = scan.trim();
            if (!cleaned || cleaned.startsWith('//')) continue;

            const tMatch = typstHeadingRegex.exec(cleaned);
            if (tMatch) {
                const depth = tMatch[1].length;
                const rawTitle = tMatch[2].replace(/\s*\/\/.*$/, '').replace(/<[^>]+>\s*$/, '').trim();
                if (!rawTitle) continue;
                let type = 'section';
                let num = '';
                if (depth === 1) {
                    type = 'section';
                    secCount++;
                    subsecCount = 0;
                    subsubsecCount = 0;
                    num = `${secCount}. `;
                } else if (depth === 2) {
                    type = 'subsection';
                    subsecCount++;
                    subsubsecCount = 0;
                    num = `${secCount || 1}.${subsecCount}. `;
                } else {
                    type = 'subsubsection';
                    subsubsecCount++;
                    num = `${secCount || 1}.${subsecCount || 1}.${subsubsecCount}. `;
                }
                headings.push({ type, title: rawTitle, num, line: i + 1, file: activeFile });
            }
            continue;
        }

        // LaTeX: skip commented lines & verbatim/lstlisting/minted/comment environments
        if (trimmed.startsWith('%')) continue;
        const uncommentedRaw = line.replace(/(^|[^\\])%.*$/, '$1');

        if (activeLatexSkipEnv) {
            const endRe = new RegExp(`\\\\end\\{${activeLatexSkipEnv.replace('*', '\\*')}\\}`);
            const endMatch = endRe.exec(uncommentedRaw);
            if (!endMatch) continue;
            activeLatexSkipEnv = null;
            const afterEnd = uncommentedRaw.slice(endMatch.index + endMatch[0].length);
            const cleanedAfter = stripLatexInlineNonCode(afterEnd);
            const matchAfter = latexHeadingRegex.exec(cleanedAfter);
            if (!matchAfter) continue;
            // fall through using cleanedAfter
            const type = matchAfter[1];
            const title = matchAfter[2].trim();
            const isStarred = matchAfter[0].includes('*');
            let num = '';
            if (!isStarred) {
                if (type === 'chapter') {
                    chapCount++; secCount = 0; subsecCount = 0; subsubsecCount = 0;
                    num = `${chapCount}. `;
                } else if (type === 'section') {
                    secCount++; subsecCount = 0; subsubsecCount = 0;
                    num = chapCount > 0 ? `${chapCount}.${secCount}. ` : `${secCount}. `;
                } else if (type === 'subsection') {
                    subsecCount++; subsubsecCount = 0;
                    num = chapCount > 0 ? `${chapCount}.${secCount}.${subsecCount}. ` : `${secCount}.${subsecCount}. `;
                } else if (type === 'subsubsection') {
                    subsubsecCount++;
                    num = chapCount > 0 ? `${chapCount}.${secCount}.${subsecCount}.${subsubsecCount}. ` : `${secCount}.${subsecCount}.${subsubsecCount}. `;
                }
            }
            headings.push({ type, title, num, line: i + 1, file: activeFile });
            continue;
        }

        // Check for start of skipped verbatim-like environment (ignore headings inside it)
        const beginSkipRe = /\\begin\{(verbatim\*?|lstlisting|minted|comment)\}/g;
        let scanLine = uncommentedRaw;
        let skipMatch = beginSkipRe.exec(scanLine);
        if (skipMatch) {
            const envName = skipMatch[1];
            const beforeBegin = scanLine.slice(0, skipMatch.index);
            const rest = scanLine.slice(skipMatch.index + skipMatch[0].length);
            const endRe = new RegExp(`\\\\end\\{${envName.replace('*', '\\*')}\\}`);
            const endMatch = endRe.exec(rest);
            if (endMatch) {
                scanLine = beforeBegin + rest.slice(endMatch.index + endMatch[0].length);
            } else {
                activeLatexSkipEnv = LATEX_SKIP_ENV_SET.has(envName) ? envName : null;
                scanLine = beforeBegin;
            }
        }

        const sanitized = stripLatexInlineNonCode(scanLine);
        const match = latexHeadingRegex.exec(sanitized);
        if (match) {
            const type = match[1];
            const title = match[2].trim();
            const isStarred = match[0].includes('*');

            let num = '';
            if (!isStarred) {
                if (type === 'chapter') {
                    chapCount++;
                    secCount = 0;
                    subsecCount = 0;
                    subsubsecCount = 0;
                    num = `${chapCount}. `;
                } else if (type === 'section') {
                    secCount++;
                    subsecCount = 0;
                    subsubsecCount = 0;
                    num = chapCount > 0 ? `${chapCount}.${secCount}. ` : `${secCount}. `;
                } else if (type === 'subsection') {
                    subsecCount++;
                    subsubsecCount = 0;
                    num = chapCount > 0 ? `${chapCount}.${secCount}.${subsecCount}. ` : `${secCount}.${subsecCount}. `;
                } else if (type === 'subsubsection') {
                    subsubsecCount++;
                    num = chapCount > 0 ? `${chapCount}.${secCount}.${subsecCount}.${subsubsecCount}. ` : `${secCount}.${subsecCount}.${subsubsecCount}. `;
                }
            }

            headings.push({ type, title, num, line: i + 1, file: activeFile });
        }
    }

    return headings;
}

function normalizeServerHeadings(rawItems, fallbackFile) {
    if (!Array.isArray(rawItems)) return [];
    let chapCount = 0;
    let secCount = 0;
    let subsecCount = 0;
    let subsubsecCount = 0;

    return rawItems.map((item) => {
        const levelVal = Number(item.level || item.depth || 0);
        let type = String(item.type || item.kind || '').toLowerCase();
        if (!['part', 'chapter', 'section', 'subsection', 'subsubsection'].includes(type)) {
            if (levelVal === 0) type = 'part';
            else if (levelVal === 1) type = 'section';
            else if (levelVal === 2) type = 'subsection';
            else type = 'subsubsection';
        }
        const title = String(item.title || item.text || '').trim();
        const line = Number(item.line) || 1;
        const file = normalizeOutlinePath(item.file || item.source_file || item.path || fallbackFile);
        const isStarred = Boolean(item.starred);

        let num = '';
        if (typeof item.num === 'string' && item.num.trim()) {
            num = item.num.endsWith(' ') ? item.num : item.num + ' ';
        } else if (typeof item.number === 'string' && item.number.trim()) {
            num = item.number.endsWith(' ') ? item.number : item.number + ' ';
        } else if (!isStarred) {
            if (type === 'chapter') {
                chapCount++;
                secCount = 0;
                subsecCount = 0;
                subsubsecCount = 0;
                num = `${chapCount}. `;
            } else if (type === 'section') {
                secCount++;
                subsecCount = 0;
                subsubsecCount = 0;
                num = chapCount > 0 ? `${chapCount}.${secCount}. ` : `${secCount}. `;
            } else if (type === 'subsection') {
                subsecCount++;
                subsubsecCount = 0;
                num = chapCount > 0 ? `${chapCount}.${secCount}.${subsecCount}. ` : `${secCount}.${subsecCount}. `;
            } else if (type === 'subsubsection') {
                subsubsecCount++;
                num = chapCount > 0 ? `${chapCount}.${secCount}.${subsecCount}.${subsubsecCount}. ` : `${secCount}.${subsecCount}.${subsubsecCount}. `;
            }
        }

        return { type, title, num, line, file };
    }).filter(h => h.title);
}

function renderOutlineItems(headings, emptyHint, activeFileNorm) {
    const list = document.getElementById('outlineTreeList');
    const badge = document.getElementById('outlineCountBadge');
    if (!list) return;

    if (badge) badge.innerText = String(headings.length);

    if (headings.length === 0) {
        list.innerHTML = `<p class="text-muted outline-empty">${emptyHint}</p>`;
        return;
    }

    list.innerHTML = '';
    headings.forEach((h) => {
        const item = document.createElement('div');
        const itemFileNorm = normalizeOutlinePath(h.file || activeFileNorm);
        const isOtherFile = Boolean(itemFileNorm && activeFileNorm && itemFileNorm !== activeFileNorm);
        item.className = `outline-tree-item level-${h.type}` + (isOtherFile ? ' has-file-badge' : '');
        const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
        item.title = isOtherFile
            ? `${itemFileNorm}:${h.line} — ${h.title}`
            : (isEn ? `Line ${h.line}: ${h.title} (click to jump)` : `Línea ${h.line}: ${h.title} (clic para ir)`);

        const arrow = (h.type === 'section' || h.type === 'chapter')
            ? `<span class="outline-arrow">${sbIcon('chevronDown', 11)}</span>`
            : '<span class="outline-arrow"></span>';
        const formatOutlineFileBadge = (p) => {
            const base = getOutlineBasename(p);
            const stem = base.replace(/\.(tex|typ|bib)$/i, '');
            const compact = stem.length > 10 ? stem.slice(0, 9) + '…' : stem;
            return compact || base;
        };
        const fileBadge = isOtherFile
            ? `<span class="outline-file-badge" style="flex-shrink:0;max-width:68px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10px;padding:1px 5px;margin-left:auto;opacity:0.78;" title="${escapeHtml(itemFileNorm)}">${escapeHtml(formatOutlineFileBadge(itemFileNorm))}</span>`
            : '';

        item.innerHTML = `
            ${arrow}
            ${h.num ? `<span class="outline-num" style="flex-shrink:0;">${escapeHtml(h.num)}</span>` : ''}
            <span class="outline-text" style="flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(h.title)}</span>
            ${fileBadge}
        `;

        item.onclick = async () => {
            if (isOtherFile && typeof loadProjectCode === 'function' && typeof currentProject !== 'undefined' && currentProject) {
                await loadProjectCode(currentProject, itemFileNorm);
                requestAnimationFrame(() => {
                    setTimeout(() => jumpToLine(h.line), 35);
                });
            } else {
                jumpToLine(h.line);
            }
        };
        list.appendChild(item);
    });
}

function parseDocumentOutline(latexCode) {
    const list = document.getElementById('outlineTreeList');
    if (!list) return;

    const activeFile = normalizeOutlinePath(typeof currentOpenFile !== 'undefined' && currentOpenFile ? currentOpenFile : '');
    const isTypst = (typeof isTypstProject === 'function' && isTypstProject()) || activeFile.toLowerCase().endsWith('.typ');
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const emptyHint = isTypst
        ? (isEn ? 'No headings found yet (= Heading)' : 'No hay secciones aún (= Título)')
        : (i18n[currentLanguage]?.outline_empty || 'No hay secciones aún (\\section{...})');

    // 1. Instant local fallback render (Typst + LaTeX)
    const localHeadings = parseLocalOutline(latexCode || '', isTypst, activeFile);
    renderOutlineItems(localHeadings, emptyHint, activeFile);

    // 2. Debounced multi-file backend outline fetch
    if (typeof currentProject === 'undefined' || !currentProject) return;
    if (_outlineFetchTimer) clearTimeout(_outlineFetchTimer);

    const reqId = ++_outlineReqSeq;
    const projSnapshot = currentProject;
    const fileSnapshot = activeFile || (isTypst ? 'main.typ' : 'main.tex');

    _outlineFetchTimer = setTimeout(async () => {
        try {
            const url = `/api/project/outline?name=${encodeURIComponent(projSnapshot)}&file=${encodeURIComponent(fileSnapshot)}`;
            const res = await fetch(url);
            if (!res.ok) return;
            const data = await res.json();
            if (reqId !== _outlineReqSeq) return;
            if (typeof currentProject === 'undefined' || currentProject !== projSnapshot) return;

            const rawList = Array.isArray(data)
                ? data
                : (data && data.success && Array.isArray(data.headings)
                    ? data.headings
                    : (data && Array.isArray(data.items) ? data.items : null));

            if (rawList && rawList.length > 0) {
                const normalized = normalizeServerHeadings(rawList, fileSnapshot);
                if (normalized.length > 0) {
                    const liveFile = normalizeOutlinePath(typeof currentOpenFile !== 'undefined' ? currentOpenFile : fileSnapshot);
                    renderOutlineItems(normalized, emptyHint, liveFile);
                }
            }
        } catch (_) {
            // Backend endpoint unavailable or offline — local fallback stays active
        }
    }, 220);
}

function jumpToLine(lineNumber) {
    if (!codeEditor) return;
    const lines = codeEditor.value.split('\n');
    if (lineNumber > lines.length) return;

    let charPos = 0;
    for (let i = 0; i < lineNumber - 1; i++) {
        charPos += lines[i].length + 1;
    }

    codeEditor.focus();
    codeEditor.setSelectionRange(charPos, charPos + lines[lineNumber - 1].length);

    let targetScroll = 0;
    const lineElem = lineNumbers && lineNumbers.children && lineNumbers.children[lineNumber - 1];
    if (lineElem && typeof lineElem.offsetTop === 'number') {
        targetScroll = Math.max(0, lineElem.offsetTop - 115);
    } else {
        const lineHeight = 23;
        targetScroll = Math.max(0, (lineNumber - 6) * lineHeight);
    }

    codeEditor.scrollTo({ top: targetScroll, behavior: 'smooth' });
    if (lineNumbers) lineNumbers.scrollTop = targetScroll;
    if (window.NaTexSyntaxHighlight) {
        if (typeof window.NaTexSyntaxHighlight.updateActiveLine === 'function') {
            window.NaTexSyntaxHighlight.updateActiveLine();
        }
        if (typeof window.NaTexSyntaxHighlight.syncScroll === 'function') {
            window.NaTexSyntaxHighlight.syncScroll();
        }
    }

    const activeLineBar = document.getElementById('codeActiveLine');
    if (activeLineBar) {
        activeLineBar.classList.remove('nx-jump-flash');
        void activeLineBar.offsetWidth;
        activeLineBar.classList.add('nx-jump-flash');
        setTimeout(() => activeLineBar.classList.remove('nx-jump-flash'), 1200);
    }

    codeEditor.classList.remove('editor-flash-highlight');
    void codeEditor.offsetWidth;
    codeEditor.classList.add('editor-flash-highlight');
    setTimeout(() => codeEditor.classList.remove('editor-flash-highlight'), 1200);
}

// ==========================================================================
// EDITOR VISUAL DE TABLAS / VISUAL TABLE STUDIO
// ==========================================================================

