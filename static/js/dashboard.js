// NaTex Studio - Dashboard & Project Management Module

let dashboardCachedProjects = [];
let dashboardCachedFolders = [];
let dashboardCurrentFolder = '';
let heroProjectCanonicalName = '';
let pendingNewProjectFolder = '';
let dashboardTagsExpanded = false;
const DASH_VISIBLE_TAGS_LIMIT = 8;
let lastDashboardWideTags = (typeof window !== 'undefined' && window.innerWidth >= 1440);
let lastDashboardNowSec = Date.now() / 1000;
let templatesModalSource = 'editor';
let dashboardEngineFilter = 'all';
let dashboardSelectedTag = 'all';
let activeTagModalProject = null;
let templatesEngineFilter = 'all';
let templatesCachedData = null;
let newProjectSelectedEngine = 'latex';

function normalizeVirtualFolderPath(raw) {
    const parts = String(raw ?? '')
        .replace(/\\/g, '/')
        .split('/')
        .map(s => s.trim())
        .filter(Boolean);
    if (parts.some(seg => seg === '.' || seg === '..')) return null;
    return parts.join('/');
}

function dashIcon(name, size = 14, cls = '') {
    return typeof window.natexIcon === 'function' ? window.natexIcon(name, size, cls) : '';
}

function safeEscHtml(value) {
    if (typeof escapeHtml === 'function') return escapeHtml(String(value ?? ''));
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function getProjectTags(p) {
    if (!p || !Array.isArray(p.tags)) return [];
    return p.tags.map(t => String(t).trim()).filter(Boolean);
}

function formatCompilerLabel(p) {
    const eng = inferProjectEngine(p);
    if (eng === 'typst') return 'typst 0.15';
    const raw = String(p?.latex_compiler || 'auto').toLowerCase();
    const map = {
        auto: 'auto',
        tectonic: 'tectonic',
        pdflatex: 'pdfLaTeX',
        xelatex: 'XeLaTeX',
        lualatex: 'LuaLaTeX'
    };
    return map[raw] || raw;
}

function formatRelativeTime(mtimeSec, isEn, nowSec = Date.now() / 1000) {
    if (!mtimeSec || !Number.isFinite(mtimeSec)) return '—';
    const diff = Math.max(0, Math.floor(nowSec - mtimeSec));
    if (diff < 60) return isEn ? 'Just now' : 'Ahora';
    if (diff < 3600) {
        const m = Math.floor(diff / 60);
        return isEn ? `${m}m ago` : `Hace ${m}m`;
    }
    if (diff < 86400) {
        const h = Math.floor(diff / 3600);
        return isEn ? `${h}h ago` : `Hace ${h}h`;
    }
    if (diff < 172800) return isEn ? 'Yesterday' : 'Ayer';
    if (diff < 86400 * 7) {
        const d = Math.floor(diff / 86400);
        return isEn ? `${d}d ago` : `Hace ${d}d`;
    }
    const dt = new Date(mtimeSec * 1000);
    const sameYear = dt.getFullYear() === new Date(nowSec * 1000).getFullYear();
    return dt.toLocaleDateString(isEn ? 'en-US' : 'es-ES', sameYear
        ? { day: 'numeric', month: 'short' }
        : { day: 'numeric', month: 'short', year: 'numeric' });
}

function getAllUniqueTags(projects) {
    const map = new Map();
    (projects || []).forEach(p => {
        const seenInProj = new Set();
        getProjectTags(p).forEach(tag => {
            const key = tag.toLowerCase();
            if (!map.has(key)) {
                map.set(key, { tag, count: 0 });
            }
            if (!seenInProj.has(key)) {
                seenInProj.add(key);
                map.get(key).count += 1;
            }
        });
    });
    return Array.from(map.values()).sort((a, b) => a.tag.localeCompare(b.tag));
}

function renderDashboardTagsFilter(sourceProjects) {
    const wrap = document.getElementById('dashboardTagsFilter');
    if (!wrap) return;
    const tags = getAllUniqueTags(sourceProjects);

    if (tags.length === 0) {
        dashboardSelectedTag = 'all';
        wrap.innerHTML = '';
        wrap.classList.add('hidden');
        return;
    }

    if (dashboardSelectedTag !== 'all' && !tags.some(t => t.tag.toLowerCase() === dashboardSelectedTag.toLowerCase())) {
        dashboardSelectedTag = 'all';
    }

    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    wrap.classList.remove('hidden');
    wrap.innerHTML = '';

    const lbl = document.createElement('span');
    lbl.className = 'dash-tags-filter-label';
    lbl.innerHTML = `${dashIcon('tag', 12)} ${isEn ? 'Tags:' : 'Etiquetas:'}`;
    wrap.appendChild(lbl);

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'tag-filter-pill' + (dashboardSelectedTag === 'all' ? ' active' : '');
    allBtn.textContent = isEn ? 'All' : 'Todas';
    allBtn.onclick = () => {
        dashboardSelectedTag = 'all';
        renderDashboardProjects(dashboardCachedProjects);
    };
    wrap.appendChild(allBtn);

    const sortedTags = [...tags].sort((a, b) => (b.count - a.count) || a.tag.localeCompare(b.tag));
    const hasOverflow = sortedTags.length > DASH_VISIBLE_TAGS_LIMIT;
    let displayTags = dashboardTagsExpanded || !hasOverflow
        ? sortedTags
        : sortedTags.slice(0, DASH_VISIBLE_TAGS_LIMIT);

    if (!dashboardTagsExpanded && hasOverflow && dashboardSelectedTag !== 'all') {
        const activeEntry = sortedTags.find(t => t.tag.toLowerCase() === dashboardSelectedTag.toLowerCase());
        if (activeEntry && !displayTags.some(t => t.tag.toLowerCase() === activeEntry.tag.toLowerCase())) {
            displayTags = [...displayTags, activeEntry];
        }
    }

    displayTags.forEach(({ tag, count }) => {
        const isActive = dashboardSelectedTag !== 'all' && dashboardSelectedTag.toLowerCase() === tag.toLowerCase();
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tag-filter-pill' + (isActive ? ' active' : '');
        btn.innerHTML = `${safeEscHtml(tag)} <span class="tag-filter-count">${count}</span>`;
        btn.onclick = () => {
            dashboardSelectedTag = isActive ? 'all' : tag;
            renderDashboardProjects(dashboardCachedProjects);
        };
        wrap.appendChild(btn);
    });

    if (hasOverflow) {
        const hiddenCount = Math.max(0, sortedTags.length - displayTags.length);
        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'tag-filter-pill dash-tag-toggle-btn';
        if (dashboardTagsExpanded) {
            toggleBtn.textContent = isEn ? 'Less' : 'Menos';
            toggleBtn.setAttribute('aria-expanded', 'true');
        } else {
            toggleBtn.textContent = isEn ? `More (+${hiddenCount})` : `Más (+${hiddenCount})`;
            toggleBtn.setAttribute('aria-expanded', 'false');
        }
        toggleBtn.onclick = () => {
            dashboardTagsExpanded = !dashboardTagsExpanded;
            renderDashboardProjects(dashboardCachedProjects);
        };
        wrap.appendChild(toggleBtn);
    }
}

function inferProjectEngine(p) {
    if (!p) return 'latex';
    if (p.engine && String(p.engine).toLowerCase() === 'typst') return 'typst';
    if (p.main_file && String(p.main_file).toLowerCase().endsWith('.typ')) return 'typst';
    return 'latex';
}

function inferTemplateEngine(t) {
    if (!t) return 'latex';
    if (t.engine && String(t.engine).toLowerCase() === 'typst') return 'typst';
    if (t.id && String(t.id).toLowerCase().startsWith('typst')) return 'typst';
    if (t.file && String(t.file).toLowerCase().endsWith('.typ')) return 'typst';
    return 'latex';
}

async function loadProjects() {
    const urlParams = new URLSearchParams(window.location.search);
    const lockedProject = urlParams.get('p');

    try {
        const res = await fetch('/api/projects');
        const data = await res.json();
        const projectSelect = document.getElementById('projectSelect');
        if (!projectSelect) return;

        projectSelect.innerHTML = '';
        const isGuest = window.isNaTexGuestMode || (lockedProject && lockedProject.length > 0);

        if (isGuest && lockedProject) {
            const opt = document.createElement('option');
            opt.value = lockedProject;
            opt.textContent = `${lockedProject.replace(/_/g, ' ')} (Shared)`;
            projectSelect.appendChild(opt);
            projectSelect.disabled = true;
            projectSelect.title = (typeof currentLanguage !== 'undefined' && currentLanguage === 'en')
                ? 'Project shared by host (Collaborative Mode)'
                : 'Proyecto compartido por el anfitrión (Modo Colaborativo)';
            currentProject = lockedProject;
            if (typeof loadProject === 'function') {
                await loadProject(currentProject);
            }
            return;
        }

        projectSelect.disabled = false;
        data.projects.forEach(p => {
            const opt = document.createElement('option');
            opt.value = p;
            opt.textContent = p.replace(/_/g, ' ');
            projectSelect.appendChild(opt);
        });

        if (data.projects.includes(currentProject)) {
            projectSelect.value = currentProject;
        } else if (data.projects.length > 0) {
            currentProject = data.projects[0];
            projectSelect.value = currentProject;
        }

        if (typeof loadProject === 'function') {
            await loadProject(currentProject);
        }
    } catch (e) {
        console.error('Error cargando proyectos:', e);
    }
}

async function loadDashboardData() {
    try {
        const res = await fetch('/api/projects/details');
        const data = await res.json();
        const projects = data.projects || [];
        dashboardCachedProjects = projects;
        dashboardCachedFolders = Array.isArray(data.folders) ? data.folders : [];
        window.dashboardCachedProjects = dashboardCachedProjects;
        window.dashboardCachedFolders = dashboardCachedFolders;
        const current = data.current || currentProject;

        const currentData = projects.find(p => p.name === current) || projects[0];
        if (currentData) {
            heroProjectCanonicalName = currentData.name || '';
            const hName = document.getElementById('heroProjectName');
            const hPrev = document.getElementById('heroProjectPreview');
            const hMtime = document.getElementById('heroProjectMtime');
            const hLines = document.getElementById('heroProjectLines');
            const hFiles = document.getElementById('heroProjectFiles');
            if (hName) hName.innerText = currentData.name.replace(/_/g, ' ');
            const eng = inferProjectEngine(currentData);
            if (hPrev) hPrev.innerText = currentData.preview || (eng === 'typst' ? '= Documento...' : '\\begin{document}...');
            if (hMtime) hMtime.innerText = currentData.mtime ? new Date(currentData.mtime * 1000).toLocaleString() : '-';
            if (hLines) hLines.innerText = currentData.lines || 0;
            if (hFiles) hFiles.innerText = currentData.files || 0;

            const hEngBadge = document.getElementById('heroProjectEngineBadge');
            if (hEngBadge) {
                hEngBadge.className = `engine-badge engine-${eng}`;
                hEngBadge.innerHTML = eng === 'typst' ? `${dashIcon('typst', 12)} Typst` : `${dashIcon('latex', 12)} LaTeX`;
            }
        } else {
            heroProjectCanonicalName = '';
        }

        renderDashboardProjects(dashboardCachedProjects);
    } catch (e) {
        console.error('Error loading dashboard:', e);
    }
}

let dashboardSelectedProjectName = null;
let dashPreviewRenderToken = 0;
let dashPreviewPdfDoc = null;
let dashPreviewPdfKey = '';
let dashPreviewPageNum = 1;
let dashPreviewTotalPages = 0;
let dashPreviewZoom = 1.0;

function ensureDashboardPreviewPager() {
    let pager = document.getElementById('dashPrevPager');
    if (pager) return pager;
    const stage = document.getElementById('dashPrevStage');
    if (!stage || !stage.parentNode) return null;

    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    pager = document.createElement('div');
    pager.id = 'dashPrevPager';
    pager.className = 'dash-prev-pager hidden';
    pager.innerHTML = `
        <button type="button" class="dash-prev-pager-btn" id="dashPrevPagePrev" title="${isEn ? 'Previous page' : 'Página anterior'}" aria-label="${isEn ? 'Previous page' : 'Página anterior'}">&lsaquo;</button>
        <span class="dash-prev-page-label" id="dashPrevPageLabel">1 / 1</span>
        <button type="button" class="dash-prev-pager-btn" id="dashPrevPageNext" title="${isEn ? 'Next page' : 'Página siguiente'}" aria-label="${isEn ? 'Next page' : 'Página siguiente'}">&rsaquo;</button>
        <span class="dash-prev-pager-sep" aria-hidden="true"></span>
        <button type="button" class="dash-prev-pager-btn" id="dashPrevZoomOut" title="${isEn ? 'Zoom out' : 'Alejar'}" aria-label="${isEn ? 'Zoom out' : 'Alejar'}">&minus;</button>
        <button type="button" class="dash-prev-zoom-label" id="dashPrevZoomLabel" title="${isEn ? 'Reset zoom' : 'Restablecer zoom'}">100%</button>
        <button type="button" class="dash-prev-pager-btn" id="dashPrevZoomIn" title="${isEn ? 'Zoom in' : 'Acercar'}" aria-label="${isEn ? 'Zoom in' : 'Acercar'}">+</button>
    `;
    stage.parentNode.insertBefore(pager, stage.nextSibling);

    pager.querySelector('#dashPrevPagePrev').onclick = () => {
        if (!dashPreviewPdfDoc || dashPreviewPageNum <= 1) return;
        dashPreviewPageNum -= 1;
        renderDashboardPreviewPdfPage(++dashPreviewRenderToken);
    };
    pager.querySelector('#dashPrevPageNext').onclick = () => {
        if (!dashPreviewPdfDoc || dashPreviewPageNum >= dashPreviewTotalPages) return;
        dashPreviewPageNum += 1;
        renderDashboardPreviewPdfPage(++dashPreviewRenderToken);
    };
    pager.querySelector('#dashPrevZoomOut').onclick = () => {
        if (!dashPreviewPdfDoc) return;
        dashPreviewZoom = Math.max(0.6, Math.round((dashPreviewZoom - 0.2) * 10) / 10);
        renderDashboardPreviewPdfPage(++dashPreviewRenderToken);
    };
    pager.querySelector('#dashPrevZoomIn').onclick = () => {
        if (!dashPreviewPdfDoc) return;
        dashPreviewZoom = Math.min(2.0, Math.round((dashPreviewZoom + 0.2) * 10) / 10);
        renderDashboardPreviewPdfPage(++dashPreviewRenderToken);
    };
    pager.querySelector('#dashPrevZoomLabel').onclick = () => {
        if (!dashPreviewPdfDoc || dashPreviewZoom === 1.0) return;
        dashPreviewZoom = 1.0;
        renderDashboardPreviewPdfPage(++dashPreviewRenderToken);
    };

    return pager;
}

function updateDashboardPreviewPagerUI() {
    const pager = ensureDashboardPreviewPager();
    if (!pager) return;
    if (!dashPreviewPdfDoc || dashPreviewTotalPages <= 0) {
        pager.classList.add('hidden');
        return;
    }
    pager.classList.remove('hidden');
    const prevBtn = pager.querySelector('#dashPrevPagePrev');
    const nextBtn = pager.querySelector('#dashPrevPageNext');
    const pageLbl = pager.querySelector('#dashPrevPageLabel');
    const zoomLbl = pager.querySelector('#dashPrevZoomLabel');
    const zoomOutBtn = pager.querySelector('#dashPrevZoomOut');
    const zoomInBtn = pager.querySelector('#dashPrevZoomIn');

    if (pageLbl) pageLbl.textContent = `${dashPreviewPageNum} / ${dashPreviewTotalPages}`;
    if (prevBtn) prevBtn.disabled = dashPreviewPageNum <= 1;
    if (nextBtn) nextBtn.disabled = dashPreviewPageNum >= dashPreviewTotalPages;
    if (zoomLbl) zoomLbl.textContent = `${Math.round(dashPreviewZoom * 100)}%`;
    if (zoomOutBtn) zoomOutBtn.disabled = dashPreviewZoom <= 0.6;
    if (zoomInBtn) zoomInBtn.disabled = dashPreviewZoom >= 2.0;
}

async function renderDashboardPreviewPdfPage(myToken) {
    const canvas = document.getElementById('dashPrevCanvas');
    const loadingEl = document.getElementById('dashPrevLoading');
    if (!dashPreviewPdfDoc || !canvas) return;
    try {
        const clampedPage = Math.max(1, Math.min(dashPreviewTotalPages, dashPreviewPageNum));
        dashPreviewPageNum = clampedPage;
        const page = await dashPreviewPdfDoc.getPage(clampedPage);
        if (myToken !== dashPreviewRenderToken) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const vpBase = page.getViewport({ scale: 1.0 });
        const fitScale = Math.max(0.65, Math.min(1.6, 360 / Math.max(1, vpBase.width)));
        const cssScale = fitScale * dashPreviewZoom;
        const vp = page.getViewport({ scale: cssScale * dpr });
        canvas.width = Math.floor(vp.width);
        canvas.height = Math.floor(vp.height);
        canvas.style.width = `${Math.floor(vpBase.width * cssScale)}px`;
        canvas.style.height = `${Math.floor(vpBase.height * cssScale)}px`;
        canvas.classList.toggle('is-zoomed', dashPreviewZoom > 1.01);
        const ctx = canvas.getContext('2d');
        if (ctx) {
            await page.render({ canvasContext: ctx, viewport: vp }).promise;
        }
        if (myToken !== dashPreviewRenderToken) return;
        if (loadingEl) loadingEl.classList.add('hidden');
        canvas.classList.remove('hidden');
        updateDashboardPreviewPagerUI();
    } catch (_) {
        if (myToken !== dashPreviewRenderToken) return;
        if (loadingEl) loadingEl.classList.add('hidden');
    }
}

function clearDashboardPreviewPdf() {
    if (dashPreviewPdfDoc) {
        try { dashPreviewPdfDoc.destroy(); } catch (_) {}
    }
    dashPreviewPdfDoc = null;
    dashPreviewPdfKey = '';
    dashPreviewPageNum = 1;
    dashPreviewTotalPages = 0;
    dashPreviewZoom = 1.0;
    const pager = document.getElementById('dashPrevPager');
    if (pager) pager.classList.add('hidden');
    const canvas = document.getElementById('dashPrevCanvas');
    if (canvas) {
        canvas.classList.remove('is-zoomed');
        canvas.style.width = '';
        canvas.style.height = '';
    }
}

async function updateDashboardPreview(projObj, nowSecOverride) {
    const titleEl = document.getElementById('dashPrevTitle');
    const engineEl = document.getElementById('dashPrevEngine');
    const metaEl = document.getElementById('dashPrevMeta');
    const canvas = document.getElementById('dashPrevCanvas');
    const codeEl = document.getElementById('dashPrevCodeFallback');
    const emptyEl = document.getElementById('dashPrevEmpty');
    const emptyTextEl = document.getElementById('dashPrevEmptyText');
    const loadingEl = document.getElementById('dashPrevLoading');
    const tagsEl = document.getElementById('dashPrevTags');
    const btnOpen = document.getElementById('btnDashPrevOpen');
    const btnTags = document.getElementById('btnDashPrevTags');
    if (!titleEl) return;

    const myToken = ++dashPreviewRenderToken;
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const nowSec = Number.isFinite(nowSecOverride) ? nowSecOverride : lastDashboardNowSec || (Date.now() / 1000);

    if (!projObj) {
        clearDashboardPreviewPdf();
        titleEl.textContent = isEn ? 'Select a project' : 'Selecciona un proyecto';
        if (engineEl) engineEl.classList.add('hidden');
        if (metaEl) metaEl.textContent = isEn ? 'Click a row to preview. Double-click to open.' : 'Haz clic en una fila para previsualizar. Doble clic para abrir.';
        if (canvas) canvas.classList.add('hidden');
        if (codeEl) codeEl.classList.add('hidden');
        if (loadingEl) loadingEl.classList.add('hidden');
        if (emptyEl) emptyEl.classList.remove('hidden');
        if (emptyTextEl) emptyTextEl.textContent = isEn ? 'Click a project to preview it here' : 'Haz clic en un proyecto para ver su vista previa';
        if (tagsEl) tagsEl.innerHTML = '';
        if (btnOpen) { btnOpen.disabled = true; btnOpen.onclick = null; }
        if (btnTags) { btnTags.disabled = true; btnTags.onclick = null; }
        return;
    }

    const eng = inferProjectEngine(projObj);
    const displayName = (projObj.name || '').replace(/_/g, ' ');
    titleEl.textContent = displayName;
    if (engineEl) {
        engineEl.className = `engine-badge engine-${eng}`;
        engineEl.innerHTML = eng === 'typst' ? `${dashIcon('typst', 12)} Typst` : `${dashIcon('latex', 12)} LaTeX`;
        engineEl.classList.remove('hidden');
    }
    const comp = formatCompilerLabel(projObj);
    const rel = formatRelativeTime(projObj.mtime, isEn, nowSec);
    const linesTxt = `${projObj.lines || 0} ${isEn ? 'lines' : 'líneas'}`;
    if (metaEl) metaEl.textContent = `${comp} · ${linesTxt} · ${rel}`;

    if (tagsEl) {
        const tags = getProjectTags(projObj);
        tagsEl.innerHTML = tags.map(t => `<span class="proj-tag-chip">${safeEscHtml(t)}</span>`).join('');
    }
    if (btnOpen) {
        btnOpen.disabled = false;
        btnOpen.onclick = async () => {
            if (typeof loadProject === 'function') await loadProject(projObj.name);
            if (typeof setView === 'function') setView('editor');
        };
    }
    if (btnTags) {
        btnTags.disabled = false;
        btnTags.onclick = () => openProjectTagsModal(projObj.name);
    }

    if (canvas) canvas.classList.add('hidden');
    if (codeEl) codeEl.classList.add('hidden');
    if (emptyEl) emptyEl.classList.add('hidden');

    if (projObj.has_pdf && window.pdfjsLib && canvas) {
        const nextKey = `${projObj.name}|${Math.floor(projObj.mtime || 0)}`;
        if (dashPreviewPdfDoc && dashPreviewPdfKey === nextKey) {
            await renderDashboardPreviewPdfPage(myToken);
            return;
        }
        clearDashboardPreviewPdf();
        if (loadingEl) loadingEl.classList.remove('hidden');
        try {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = '/static/vendor/pdfjs/pdf.worker.min.js';
            const pdfUrl = `/api/pdf?name=${encodeURIComponent(projObj.name)}&file=main.pdf&t=${Math.floor(projObj.mtime || Date.now())}`;
            const pdfDoc = await window.pdfjsLib.getDocument(pdfUrl).promise;
            if (myToken !== dashPreviewRenderToken) {
                try { pdfDoc.destroy(); } catch (_) {}
                return;
            }
            dashPreviewPdfDoc = pdfDoc;
            dashPreviewPdfKey = nextKey;
            dashPreviewPageNum = 1;
            dashPreviewTotalPages = pdfDoc.numPages || 1;
            dashPreviewZoom = 1.0;
            await renderDashboardPreviewPdfPage(myToken);
            return;
        } catch (err) {
            if (myToken !== dashPreviewRenderToken) return;
            clearDashboardPreviewPdf();
            if (loadingEl) loadingEl.classList.add('hidden');
        }
    } else {
        clearDashboardPreviewPdf();
    }

    if (loadingEl) loadingEl.classList.add('hidden');
    if (codeEl && projObj.preview) {
        codeEl.textContent = projObj.preview;
        codeEl.classList.remove('hidden');
    } else if (emptyEl) {
        emptyEl.classList.remove('hidden');
        if (emptyTextEl) {
            emptyTextEl.textContent = isEn ? 'No PDF compiled yet' : 'Aún no hay PDF compilado';
        }
    }
}

function renderDashboardProjects(projectsList) {
    const grid = document.getElementById('dashboardProjectsGrid');
    const countBadge = document.getElementById('dashboardProjectsCountBadge');
    if (!grid) return;

    const sourceProjects = projectsList || dashboardCachedProjects || [];
    window.dashboardCachedProjects = sourceProjects;
    renderDashboardTagsFilter(sourceProjects);

    const query = (document.getElementById('dashboardSearchInput')?.value || '').trim().toLowerCase();
    const dateFilter = document.getElementById('dashboardFilterDate')?.value || 'all';
    const statusFilter = (document.getElementById('dashboardFilterPdf') || document.getElementById('dashboardFilterStatus'))?.value || 'all';
    const sortSelectEl = document.getElementById('dashboardSortSelect') || document.getElementById('dashboardSortBy');
    const sortBy = sortSelectEl?.value || 'recent';
    const nowSec = Date.now() / 1000;
    lastDashboardNowSec = nowSec;
    const selectedTagLower = dashboardSelectedTag !== 'all' ? dashboardSelectedTag.toLowerCase() : null;

    let filtered = sourceProjects.filter(p => {
        if (dashboardEngineFilter !== 'all') {
            if (inferProjectEngine(p) !== dashboardEngineFilter) return false;
        }
        const tags = getProjectTags(p);
        if (selectedTagLower) {
            if (!tags.some(t => t.toLowerCase() === selectedTagLower)) return false;
        }
        if (query) {
            const cleanName = (p.name || '').replace(/_/g, ' ').toLowerCase();
            const rawName = (p.name || '').toLowerCase();
            const prev = (p.preview || '').toLowerCase();
            const comp = formatCompilerLabel(p).toLowerCase();
            const tagMatch = tags.some(t => t.toLowerCase().includes(query));
            if (!cleanName.includes(query) && !rawName.includes(query) && !prev.includes(query) && !comp.includes(query) && !tagMatch) {
                return false;
            }
        }
        if (dateFilter !== 'all') {
            const mtime = p.mtime || 0;
            const ageSec = nowSec - mtime;
            if (dateFilter === 'today' && ageSec > 86400) return false;
            if (dateFilter === 'week' && ageSec > 86400 * 7) return false;
            if (dateFilter === 'month' && ageSec > 86400 * 30) return false;
        }
        if (statusFilter === 'with_pdf' && !p.has_pdf) return false;
        if (statusFilter === 'no_pdf' && p.has_pdf) return false;
        return true;
    });

    filtered.sort((a, b) => {
        if (sortBy === 'oldest') return (a.mtime || 0) - (b.mtime || 0);
        if (sortBy === 'name_asc') return (a.name || '').localeCompare(b.name || '');
        if (sortBy === 'name_desc') return (b.name || '').localeCompare(a.name || '');
        if (sortBy === 'lines_desc') return (b.lines || 0) - (a.lines || 0);
        return (b.mtime || 0) - (a.mtime || 0);
    });

    if (countBadge) {
        countBadge.textContent = filtered.length === sourceProjects.length
            ? `${filtered.length}`
            : `${filtered.length} / ${sourceProjects.length}`;
    }

    grid.innerHTML = '';
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const hasActiveSearch = Boolean(query || dateFilter !== 'all' || statusFilter !== 'all' || dashboardEngineFilter !== 'all' || selectedTagLower);

    // Ensure current folder still exists; if deleted, walk up to root
    if (dashboardCurrentFolder && !dashboardCachedFolders.includes(dashboardCurrentFolder)) {
        const hasChild = sourceProjects.some(p => (p.folder || '') === dashboardCurrentFolder || (p.folder || '').startsWith(dashboardCurrentFolder + '/'));
        if (!hasChild) dashboardCurrentFolder = '';
    }

    const curFolder = hasActiveSearch ? '' : dashboardCurrentFolder;
    const immediateSubfolders = [];
    if (!hasActiveSearch) {
        const seenSubs = new Set();
        const prefix = curFolder ? curFolder + '/' : '';
        dashboardCachedFolders.forEach(fp => {
            if (!fp) return;
            if (curFolder && !fp.startsWith(prefix)) return;
            const rest = curFolder ? fp.slice(prefix.length) : fp;
            if (!rest) return;
            const seg = rest.split('/')[0];
            if (seg && !seenSubs.has(seg)) {
                seenSubs.add(seg);
                immediateSubfolders.push(curFolder ? `${curFolder}/${seg}` : seg);
            }
        });
        immediateSubfolders.sort((a, b) => a.localeCompare(b));
    }

    const visibleProjects = hasActiveSearch
        ? filtered
        : filtered.filter(p => (p.folder || '') === curFolder);

    // Breadcrumbs + "+ New folder" bar
    const folderBar = buildDashboardFolderBar(curFolder, hasActiveSearch, isEn);
    grid.appendChild(folderBar);

    if (visibleProjects.length === 0 && immediateSubfolders.length === 0) {
        const emptyDiv = document.createElement('div');
        emptyDiv.className = 'projects-table-empty';
        if (sourceProjects.length === 0) {
            emptyDiv.innerHTML = isEn
                ? `<div>${dashIcon('fileGeneric', 16)} No projects yet.</div><div class="projects-table-empty-hint">Click <strong>+ New Project</strong> or import a <strong>.zip</strong> to get started.</div>`
                : `<div>${dashIcon('fileGeneric', 16)} Aún no tienes proyectos.</div><div class="projects-table-empty-hint">Haz clic en <strong>+ Nuevo Proyecto</strong> o importa un <strong>.zip</strong> para comenzar.</div>`;
        } else if (curFolder && !hasActiveSearch) {
            emptyDiv.innerHTML = isEn
                ? `<div>${dashIcon('folderOpen', 16)} This folder is empty.</div><div class="projects-table-empty-hint">Drag a project here or right-click a project &rarr; <strong>Move to folder...</strong></div><button type="button" class="btn-primary-compact dash-empty-new-proj-btn">${dashIcon('plus', 13)} <span>+ New project here</span></button>`
                : `<div>${dashIcon('folderOpen', 16)} Esta carpeta está vacía.</div><div class="projects-table-empty-hint">Arrastra un proyecto aquí o usa clic derecho en un proyecto &rarr; <strong>Mover a carpeta...</strong></div><button type="button" class="btn-primary-compact dash-empty-new-proj-btn">${dashIcon('plus', 13)} <span>+ Nuevo proyecto aquí</span></button>`;
            const btnNewHere = emptyDiv.querySelector('.dash-empty-new-proj-btn');
            if (btnNewHere) {
                btnNewHere.onclick = () => openNewProjectModal('latex', curFolder);
            }
        } else {
            emptyDiv.innerHTML = isEn
                ? `<div>${dashIcon('search', 15)} No projects match your current filters.</div>`
                : `<div>${dashIcon('search', 15)} Ningún proyecto coincide con tus filtros actuales.</div>`;
        }
        grid.appendChild(emptyDiv);
        updateDashboardPreview(null, nowSec);
        return;
    }

    const nameSortArrow = sortBy === 'name_asc' ? ` ${dashIcon('arrowUp', 11)}` : sortBy === 'name_desc' ? ` ${dashIcon('arrowDown', 11)}` : '';
    const editedSortArrow = sortBy === 'recent' ? ` ${dashIcon('arrowDown', 11)}` : sortBy === 'oldest' ? ` ${dashIcon('arrowUp', 11)}` : '';

    const table = document.createElement('table');
    table.className = 'projects-table';
    table.innerHTML = `
        <thead>
            <tr>
                <th class="col-name col-sortable${sortBy === 'name_asc' || sortBy === 'name_desc' ? ' is-sorted' : ''}" data-sort-col="name">${isEn ? 'NAME' : 'NOMBRE'}${nameSortArrow}</th>
                <th class="col-engine">${isEn ? 'ENGINE' : 'MOTOR'}</th>
                <th class="col-tags">${isEn ? 'TAGS' : 'ETIQUETAS'}</th>
                <th class="col-compiler">${isEn ? 'COMPILER' : 'COMPILADOR'}</th>
                <th class="col-pdf">PDF</th>
                <th class="col-edited col-sortable${sortBy === 'recent' || sortBy === 'oldest' ? ' is-sorted' : ''}" data-sort-col="edited">${isEn ? 'EDITED' : 'EDITADO'}${editedSortArrow}</th>
                <th class="col-actions">${isEn ? 'ACTIONS' : 'ACCIONES'}</th>
            </tr>
        </thead>
        <tbody></tbody>
    `;

    const nameTh = table.querySelector('th[data-sort-col="name"]');
    if (nameTh) {
        nameTh.onclick = () => {
            const next = sortBy === 'name_asc' ? 'name_desc' : 'name_asc';
            if (sortSelectEl) sortSelectEl.value = next;
            renderDashboardProjects(dashboardCachedProjects);
        };
    }
    const editedTh = table.querySelector('th[data-sort-col="edited"]');
    if (editedTh) {
        editedTh.onclick = () => {
            const next = sortBy === 'recent' ? 'oldest' : 'recent';
            if (sortSelectEl) sortSelectEl.value = next;
            renderDashboardProjects(dashboardCachedProjects);
        };
    }

    const tbody = table.querySelector('tbody');

    const openProjectInEditor = async (projName) => {
        if (typeof loadProject === 'function') {
            await loadProject(projName);
        }
        if (typeof setView === 'function') {
            setView('editor');
        }
    };

    // Render immediate subfolders first (with drag-drop targets & right-click menu)
    immediateSubfolders.forEach(folderPath => {
        const segName = folderPath.split('/').pop();
        const projCount = sourceProjects.filter(p => (p.folder || '') === folderPath || (p.folder || '').startsWith(folderPath + '/')).length;
        const subCount = dashboardCachedFolders.filter(fp => fp.startsWith(folderPath + '/')).length;
        const tr = document.createElement('tr');
        tr.className = 'dash-folder-row';
        tr.setAttribute('data-folder-path', folderPath);

        const countParts = [];
        if (projCount > 0) countParts.push(`${projCount} ${isEn ? (projCount === 1 ? 'project' : 'projects') : (projCount === 1 ? 'proyecto' : 'proyectos')}`);
        if (subCount > 0) countParts.push(`${subCount} ${isEn ? (subCount === 1 ? 'subfolder' : 'subfolders') : (subCount === 1 ? 'subcarpeta' : 'subcarpetas')}`);
        const countLabel = countParts.length > 0 ? countParts.join(' · ') : (isEn ? 'Empty' : 'Vacía');

        tr.innerHTML = `
            <td class="col-name" colspan="2">
                <div class="dash-folder-name-cell">
                    ${dashIcon('folder', 16, 'dash-folder-icon')}
                    <span class="dash-folder-label">${safeEscHtml(segName)}</span>
                </div>
            </td>
            <td class="col-tags" colspan="4">
                <span class="dash-folder-meta">${safeEscHtml(countLabel)}</span>
            </td>
            <td class="col-actions">
                <div class="project-row-actions">
                    <button type="button" class="btn-row-action btn-folder-newsub" title="${isEn ? 'New subfolder' : 'Nueva subcarpeta'}">${dashIcon('plus', 14)}</button>
                    <button type="button" class="btn-row-action btn-folder-rename" title="${isEn ? 'Rename folder' : 'Renombrar carpeta'}">${dashIcon('edit', 14)}</button>
                    <button type="button" class="btn-row-action btn-folder-del" title="${isEn ? 'Delete folder' : 'Eliminar carpeta'}">${dashIcon('trash', 14)}</button>
                </div>
            </td>
        `;

        tr.onclick = () => {
            dashboardCurrentFolder = folderPath;
            renderDashboardProjects(dashboardCachedProjects);
        };
        tr.oncontextmenu = (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            openFolderDashboardContextMenu(folderPath, ev.clientX, ev.clientY);
        };
        bindFolderDropTarget(tr, folderPath);

        const bSub = tr.querySelector('.btn-folder-newsub');
        if (bSub) bSub.onclick = (ev) => { ev.stopPropagation(); createDashboardFolderFlow(folderPath); };
        const bRen = tr.querySelector('.btn-folder-rename');
        if (bRen) bRen.onclick = (ev) => { ev.stopPropagation(); renameDashboardFolderFlow(folderPath); };
        const bDel = tr.querySelector('.btn-folder-del');
        if (bDel) bDel.onclick = (ev) => { ev.stopPropagation(); deleteDashboardFolderFlow(folderPath); };

        tbody.appendChild(tr);
    });

    const selectedObj = (dashboardSelectedProjectName && visibleProjects.find(p => p.name === dashboardSelectedProjectName))
        || visibleProjects[0]
        || null;
    dashboardSelectedProjectName = selectedObj ? selectedObj.name : null;

    visibleProjects.forEach(p => {
        const tr = document.createElement('tr');
        const isActive = p.name === currentProject;
        const isSelected = p.name === dashboardSelectedProjectName;
        tr.className = 'project-row' + (isActive ? ' active-project' : '') + (isSelected ? ' is-selected' : '');
        tr.setAttribute('data-proj-name', p.name);
        tr.setAttribute('tabindex', isSelected ? '0' : '-1');
        tr.setAttribute('draggable', 'true');
        tr.ondragstart = (ev) => {
            try {
                ev.dataTransfer.setData('text/natex-project', p.name);
                ev.dataTransfer.effectAllowed = 'move';
            } catch (_) {}
            tr.classList.add('is-dragging');
        };
        tr.ondragend = () => tr.classList.remove('is-dragging');

        const eng = inferProjectEngine(p);
        const engBadgeHtml = eng === 'typst'
            ? '<span class="engine-badge engine-typst">Typst</span>'
            : '<span class="engine-badge engine-latex">LaTeX</span>';
        const displayName = (p.name || '').replace(/_/g, ' ');
        const safeTitle = safeEscHtml(displayName);
        const folderChipHtml = (hasActiveSearch && p.folder)
            ? `<span class="proj-folder-badge" title="${safeEscHtml(p.folder)}">${dashIcon('folder', 10)} ${safeEscHtml(p.folder.split('/').pop())}</span>`
            : '';
        const compilerLabel = safeEscHtml(formatCompilerLabel(p));
        const editedRel = safeEscHtml(formatRelativeTime(p.mtime, isEn, nowSec));
        const editedFull = p.mtime ? safeEscHtml(new Date(p.mtime * 1000).toLocaleString()) : '';
        const pdfHtml = p.has_pdf
            ? `<span class="pdf-status-ok">${dashIcon('check', 12, 'nx-icon-ok')} PDF</span>`
            : '<span class="pdf-status-none">—</span>';

        const tags = getProjectTags(p);
        const maxVisibleTags = (typeof window !== 'undefined' && window.innerWidth >= 1440) ? 3 : 2;
        const visibleTags = tags.slice(0, maxVisibleTags);
        const extraTags = tags.slice(maxVisibleTags);
        const tagsChipsHtml = visibleTags.map(tag => {
            const isTagFiltered = selectedTagLower && tag.toLowerCase() === selectedTagLower;
            return `<button type="button" class="proj-tag-chip${isTagFiltered ? ' is-active-filter' : ''}" data-tag="${safeEscHtml(tag)}" title="${safeEscHtml(isEn ? `Filter by "${tag}"` : `Filtrar por "${tag}"`)}">${safeEscHtml(tag)}</button>`;
        }).join('');
        const extraHtml = extraTags.length > 0
            ? `<span class="proj-tag-more" title="${safeEscHtml(tags.join(', '))}">+${extraTags.length}</span>`
            : '';

        const openTitle = isEn ? 'Open project' : 'Abrir proyecto';
        const editTagsTitle = isEn ? 'Edit tags' : 'Editar etiquetas';
        const zipTitle = isEn ? 'Export project as .zip' : 'Exportar proyecto como .zip';

        tr.innerHTML = `
            <td class="col-name">
                <div class="project-name-cell">
                    <span class="project-row-dot engine-${eng}" aria-hidden="true"></span>
                    <span class="project-row-name" title="${safeTitle}">${safeTitle}</span>
                    ${folderChipHtml}
                    ${isActive ? `<span class="project-row-active-pill">${isEn ? 'Active' : 'Activo'}</span>` : ''}
                </div>
            </td>
            <td class="col-engine">${engBadgeHtml}</td>
            <td class="col-tags">
                <div class="project-tags-cell">
                    ${tagsChipsHtml}
                    ${extraHtml}
                    <button type="button" class="btn-tag-add-inline" title="${editTagsTitle}" aria-label="${editTagsTitle}">+</button>
                </div>
            </td>
            <td class="col-compiler"><span class="project-compiler-text">${compilerLabel}</span></td>
            <td class="col-pdf">${pdfHtml}</td>
            <td class="col-edited"><span class="project-edited-text" title="${editedFull}">${editedRel}</span></td>
            <td class="col-actions">
                <div class="project-row-actions">
                    <button type="button" class="btn-row-action btn-row-open" title="${openTitle}" aria-label="${openTitle}">${dashIcon('external', 14)}</button>
                    <button type="button" class="btn-row-action btn-row-tags" title="${editTagsTitle}" aria-label="${editTagsTitle}">${dashIcon('tag', 14)}</button>
                    <button type="button" class="btn-row-action btn-row-zip" title="${zipTitle}" aria-label="${zipTitle}">${dashIcon('zip', 14)}</button>
                </div>
            </td>
        `;

        tr.onclick = () => {
            dashboardSelectedProjectName = p.name;
            tbody.querySelectorAll('.project-row').forEach(r => {
                const sel = r === tr;
                r.classList.toggle('is-selected', sel);
                r.setAttribute('tabindex', sel ? '0' : '-1');
            });
            updateDashboardPreview(p, lastDashboardNowSec);
        };
        tr.ondblclick = () => openProjectInEditor(p.name);
        tr.oncontextmenu = (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            dashboardSelectedProjectName = p.name;
            tbody.querySelectorAll('.project-row').forEach(r => {
                const sel = r === tr;
                r.classList.toggle('is-selected', sel);
                r.setAttribute('tabindex', sel ? '0' : '-1');
            });
            updateDashboardPreview(p, lastDashboardNowSec);
            openProjectContextMenu(p, ev.clientX, ev.clientY);
        };

        tr.querySelectorAll('.proj-tag-chip').forEach(chip => {
            chip.onclick = (ev) => {
                ev.stopPropagation();
                const tagVal = chip.getAttribute('data-tag') || '';
                dashboardSelectedTag = (selectedTagLower && tagVal.toLowerCase() === selectedTagLower) ? 'all' : tagVal;
                renderDashboardProjects(dashboardCachedProjects);
            };
        });

        const btnInlineTag = tr.querySelector('.btn-tag-add-inline');
        if (btnInlineTag) {
            btnInlineTag.onclick = (ev) => {
                ev.stopPropagation();
                openProjectTagsModal(p.name);
            };
        }
        const btnOpen = tr.querySelector('.btn-row-open');
        if (btnOpen) {
            btnOpen.onclick = (ev) => {
                ev.stopPropagation();
                openProjectInEditor(p.name);
            };
        }
        const btnTags = tr.querySelector('.btn-row-tags');
        if (btnTags) {
            btnTags.onclick = (ev) => {
                ev.stopPropagation();
                openProjectTagsModal(p.name);
            };
        }
        const btnZip = tr.querySelector('.btn-row-zip');
        if (btnZip) {
            btnZip.onclick = (ev) => {
                ev.stopPropagation();
                exportProjectZip(p.name);
            };
        }

        tbody.appendChild(tr);
    });

    grid.appendChild(table);
    updateDashboardPreview(selectedObj, nowSec);
}

function setTagsModalStatus(msg, kind = '') {
    const el = document.getElementById('projectTagsStatusMsg');
    if (!el) return;
    el.textContent = msg || '';
    el.className = 'tags-status-msg' + (kind ? ` is-${kind}` : '');
}

function renderProjectTagsModal() {
    if (!activeTagModalProject) return;
    const proj = dashboardCachedProjects.find(p => p.name === activeTagModalProject);
    if (!proj) return;

    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const currentTags = getProjectTags(proj);

    const nameEl = document.getElementById('projectTagsModalName');
    const countEl = document.getElementById('projectTagsCountHint');
    const currentWrap = document.getElementById('projectCurrentTags');
    const suggestSection = document.getElementById('projectSuggestedTagsWrap');
    const suggestWrap = document.getElementById('projectSuggestedTags');

    if (nameEl) nameEl.textContent = proj.name.replace(/_/g, ' ');
    if (countEl) countEl.textContent = `${currentTags.length} / 12`;

    if (currentWrap) {
        currentWrap.innerHTML = '';
        if (currentTags.length === 0) {
            const empty = document.createElement('span');
            empty.className = 'tags-empty-hint';
            empty.textContent = isEn ? 'No tags yet. Type one above to add it.' : 'Sin etiquetas aún. Escribe una arriba para añadirla.';
            currentWrap.appendChild(empty);
        } else {
            currentTags.forEach(tag => {
                const chip = document.createElement('span');
                chip.className = 'tag-edit-chip';
                chip.innerHTML = `<span>${safeEscHtml(tag)}</span><button type="button" class="tag-edit-remove" title="${isEn ? 'Remove tag' : 'Quitar etiqueta'}" aria-label="${isEn ? 'Remove tag' : 'Quitar etiqueta'}">&times;</button>`;
                const btnRem = chip.querySelector('.tag-edit-remove');
                if (btnRem) {
                    btnRem.onclick = () => {
                        const next = currentTags.filter(t => t.toLowerCase() !== tag.toLowerCase());
                        saveProjectTags(proj.name, next);
                    };
                }
                currentWrap.appendChild(chip);
            });
        }
    }

    if (suggestSection && suggestWrap) {
        const allTags = getAllUniqueTags(dashboardCachedProjects);
        const currentLower = new Set(currentTags.map(t => t.toLowerCase()));
        const otherTags = allTags.filter(item => !currentLower.has(item.tag.toLowerCase()));

        suggestWrap.innerHTML = '';
        if (otherTags.length === 0) {
            suggestSection.classList.add('hidden');
        } else {
            suggestSection.classList.remove('hidden');
            otherTags.forEach(({ tag }) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'tag-suggest-chip';
                btn.textContent = `+ ${tag}`;
                btn.onclick = () => {
                    if (currentTags.length >= 12) {
                        setTagsModalStatus(isEn ? 'Maximum of 12 tags per project.' : 'Máximo 12 etiquetas por proyecto.', 'error');
                        return;
                    }
                    saveProjectTags(proj.name, [...currentTags, tag]);
                };
                suggestWrap.appendChild(btn);
            });
        }
    }
}

async function saveProjectTags(projName, nextTags) {
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const proj = dashboardCachedProjects.find(p => p.name === projName);
    if (!proj) return;

    const clean = [];
    (nextTags || []).forEach(raw => {
        const t = String(raw || '').trim();
        if (!t || t.length > 24) return;
        if (!clean.some(x => x.toLowerCase() === t.toLowerCase()) && clean.length < 12) {
            clean.push(t);
        }
    });

    const prevTags = getProjectTags(proj);
    proj.tags = clean;
    renderProjectTagsModal();
    renderDashboardProjects(dashboardCachedProjects);

    try {
        const res = await fetch('/api/project/tags', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: projName, tags: clean })
        });
        const data = await res.json();
        if (res.ok && data.success) {
            proj.tags = Array.isArray(data.tags) ? data.tags : clean;
            renderProjectTagsModal();
            renderDashboardProjects(dashboardCachedProjects);
            setTagsModalStatus(isEn ? 'Saved' : 'Guardado', 'ok');
        } else {
            proj.tags = prevTags;
            renderProjectTagsModal();
            renderDashboardProjects(dashboardCachedProjects);
            const errMsg = data.error || (isEn ? 'Could not save tags.' : 'No se pudieron guardar las etiquetas.');
            setTagsModalStatus(errMsg, 'error');
            if (typeof showToast === 'function') showToast(errMsg, 'error');
        }
    } catch (err) {
        proj.tags = prevTags;
        renderProjectTagsModal();
        renderDashboardProjects(dashboardCachedProjects);
        const errMsg = String(err);
        setTagsModalStatus(errMsg, 'error');
        if (typeof showToast === 'function') showToast(errMsg, 'error');
    }
}

function openProjectTagsModal(projName) {
    const modal = document.getElementById('modalProjectTags');
    const input = document.getElementById('projectTagInput');
    if (!modal) return;
    activeTagModalProject = projName;
    setTagsModalStatus('');
    renderProjectTagsModal();
    modal.classList.remove('hidden');
    if (input) {
        input.value = '';
        input.focus();
    }
}

function closeProjectTagsModal() {
    const modal = document.getElementById('modalProjectTags');
    if (modal) modal.classList.add('hidden');
    activeTagModalProject = null;
    setTagsModalStatus('');
}

function renderDashboardProjectsGrid() {
    renderDashboardProjects(dashboardCachedProjects);
}

function exportProjectZip(projName) {
    const target = projName || currentProject;
    if (!target) return;
    window.open(`/api/project/export_zip?name=${encodeURIComponent(target)}`, '_blank');
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    if (typeof showToast === 'function') {
        showToast(isEn ? `Exporting ${target}.zip...` : `Exportando ${target}.zip...`, 'info');
    }
}

async function importProjectZipFile(file) {
    if (!file) return;
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const defaultName = file.name.replace(/\.zip$/i, '').replace(/\s+/g, '_') || (isEn ? 'Imported_Project' : 'Proyecto_Importado');
    const projName = await showAppPrompt({
        title: isEn ? `${dashIcon('zip', 16)} Import Project (.zip)` : `${dashIcon('zip', 16)} Importar Proyecto (.zip)`,
        message: isEn ? 'Name for the imported project:' : 'Nombre para el proyecto importado:',
        defaultValue: defaultName,
        placeholder: isEn ? 'Overleaf_Project' : 'Proyecto_Overleaf',
        confirmText: isEn ? 'Import' : 'Importar',
        cancelText: isEn ? 'Cancel' : 'Cancelar'
    });
    if (!projName) return;

    const reader = new FileReader();
    reader.onload = async (ev) => {
        try {
            if (typeof showToast === 'function') {
                showToast(isEn ? 'Importing .zip project...' : 'Importando proyecto .zip...', 'info');
            }
            const res = await fetch('/api/project/import_zip', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({
                    filename: file.name,
                    project_name: projName.trim().replace(/\s+/g, '_'),
                    data: ev.target.result
                })
            });
            const data = await res.json();
            if (data.success) {
                const importedName = data.name || data.project || projName.trim().replace(/\s+/g, '_');
                const count = data.files_count ?? data.extracted_count ?? 0;
                if (typeof showToast === 'function') {
                    showToast(
                        isEn
                            ? `Project "${importedName}" imported (${count} files)`
                            : `Proyecto "${importedName}" importado (${count} archivos)`,
                        'success'
                    );
                }
                await loadProjects();
                if (typeof loadProject === 'function') {
                    await loadProject(importedName);
                }
                if (typeof setView === 'function') {
                    setView('editor');
                }
                if (typeof compileDocument === 'function') {
                    compileDocument();
                }
            } else {
                if (typeof showToast === 'function') {
                    showToast(data.error || (isEn ? 'Could not import .zip' : 'No se pudo importar el .zip'), 'error');
                }
            }
        } catch (err) {
            if (typeof showToast === 'function') {
                showToast(String(err), 'error');
            }
        }
    };
    reader.readAsDataURL(file);
}

const TEMPLATE_META_CATALOG = {
    'poster_congreso_a0': { icon: 'megaphone', name: 'Póster Congreso A0 (3 Col)', name_en: 'Conference Poster A0 (3 Col)', engine: 'latex' },
    'poster_academico_a3': { icon: 'image', name: 'Póster Académico A3 (2 Col)', name_en: 'Academic Poster A3 (2 Col)', engine: 'latex' },
    'presentacion_slides': { icon: 'presentation', name: 'Presentación Slides (PPT 16:9)', name_en: 'Slide Presentation (PPT 16:9)', engine: 'latex' },
    'informe_laboratorio': { icon: 'fileText', name: 'Informe Técnico y Lab', name_en: 'Technical & Lab Report', engine: 'latex' },
    'paper_1col': { icon: 'fileTex', name: 'Paper Científico (1 Columna)', name_en: 'Scientific Paper (1 Column)', engine: 'latex' },
    'paper_2col': { icon: 'flask', name: 'Paper Científico IEEE (2 Col)', name_en: 'IEEE Scientific Paper (2 Col)', engine: 'latex' },
    'tesis_universitaria': { icon: 'graduation', name: 'Tesis y Memoria de Título', name_en: 'University Thesis / Dissertation', engine: 'latex' },
    'curriculum_vitae': { icon: 'briefcase', name: 'Curriculum Vitae (CV)', name_en: 'Curriculum Vitae (CV)', engine: 'latex' },
    'guia_examen': { icon: 'editor', name: 'Examen y Guía Ejercicios', name_en: 'Exam & Problem Set', engine: 'latex' },
    'cheat_sheet_formulas': { icon: 'math', name: 'Cheat Sheet / Fórmulas (3 Col)', name_en: 'Formula Cheat Sheet (3 Col)', engine: 'latex' },
    'typst_paper': { icon: 'bolt', name: 'Paper Académico (Typst)', name_en: 'Academic Paper (Typst)', engine: 'typst' },
    'typst_informe': { icon: 'fileTyp', name: 'Informe Técnico (Typst)', name_en: 'Technical Report (Typst)', engine: 'typst' },
    'typst_slides': { icon: 'presentation', name: 'Presentación Moderna (Typst)', name_en: 'Modern Slides (Typst)', engine: 'typst' },
    'typst_cv': { icon: 'briefcase', name: 'Curriculum Vitae (Typst)', name_en: 'Curriculum Vitae (Typst)', engine: 'typst' },
    'typst_cheat_sheet': { icon: 'math', name: 'Formulario / Cheat Sheet (Typst)', name_en: 'Formula Cheat Sheet (Typst)', engine: 'typst' }
};

function getTemplateDisplayName(meta, fallbackName) {
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    if (!meta) return fallbackName || '';
    return isEn ? (meta.name_en || meta.name || fallbackName) : (meta.name || fallbackName);
}

async function populateNewProjectTemplates(engine) {
    const sel = document.getElementById('newProjectTemplateSelect');
    if (!sel) return;
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const blankText = isEn ? 'Blank (Minimal document)' : 'En blanco (Documento mínimo)';
    sel.innerHTML = `<option value="">${blankText}</option>`;

    let builtIn = [];
    let userTpls = [];
    try {
        if (!templatesCachedData) {
            const res = await fetch('/api/templates');
            templatesCachedData = await res.json();
        }
        builtIn = templatesCachedData.built_in || [];
        userTpls = templatesCachedData.user || [];
    } catch (e) {
        builtIn = Object.entries(TEMPLATE_META_CATALOG).map(([id, m]) => ({ id, name: m.name, engine: m.engine }));
    }

    const matchingBuiltIn = builtIn.filter(t => inferTemplateEngine(t) === engine);
    const matchingUser = userTpls.filter(t => inferTemplateEngine(t) === engine);

    if (matchingBuiltIn.length > 0) {
        const grp = document.createElement('optgroup');
        grp.label = isEn ? 'Built-in Templates' : 'Plantillas Integradas';
        matchingBuiltIn.forEach(t => {
            const meta = TEMPLATE_META_CATALOG[t.id] || { icon: 'fileGeneric', name: t.name };
            const opt = document.createElement('option');
            opt.value = t.id;
            opt.textContent = getTemplateDisplayName(meta, t.name);
            grp.appendChild(opt);
        });
        sel.appendChild(grp);
    }

    if (matchingUser.length > 0) {
        const grp = document.createElement('optgroup');
        grp.label = isEn ? 'My Templates' : 'Mis Plantillas';
        matchingUser.forEach(t => {
            const opt = document.createElement('option');
            opt.value = t.id;
            opt.textContent = t.name;
            grp.appendChild(opt);
        });
        sel.appendChild(grp);
    }
}

async function openNewProjectModal(defaultEngine = 'latex', targetFolder = '') {
    const modal = document.getElementById('modalNewProject');
    if (!modal) return;
    newProjectSelectedEngine = defaultEngine === 'typst' ? 'typst' : 'latex';
    const normFolder = normalizeVirtualFolderPath(targetFolder);
    pendingNewProjectFolder = normFolder || '';

    const nameInput = document.getElementById('newProjectNameInput');
    if (nameInput) {
        const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
        nameInput.value = isEn ? 'My_New_Project' : 'Mi_Nuevo_Proyecto';
    }

    document.querySelectorAll('#newProjectEngineCards .engine-choice-card').forEach(card => {
        card.classList.toggle('active', card.getAttribute('data-engine') === newProjectSelectedEngine);
    });

    modal.classList.remove('hidden');
    await populateNewProjectTemplates(newProjectSelectedEngine);
    if (nameInput) {
        nameInput.focus();
        nameInput.select();
    }
}

function createNewProjectPrompt() {
    return openNewProjectModal('latex');
}

async function saveAsTemplatePrompt() {
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const name = await showAppPrompt({
        title: isEn ? `${dashIcon('star', 16)} Save as Template` : `${dashIcon('star', 16)} Guardar como Plantilla`,
        message: isEn ? 'Name for your custom template:' : 'Nombre para tu plantilla personalizada:',
        defaultValue: (typeof currentProject !== 'undefined' ? currentProject : (isEn ? 'My_Project' : 'Mi_Proyecto')) + (isEn ? '_Template' : '_Plantilla'),
        placeholder: isEn ? 'My_Template' : 'Mi_Plantilla',
        confirmText: isEn ? 'Save' : 'Guardar',
        cancelText: isEn ? 'Cancel' : 'Cancelar'
    });
    if (!name) return;
    const res = await fetch('/api/templates/save', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({project: currentProject, name: name.trim().replace(/\s+/g, '_')})
    });
    const data = await res.json();
    if (data.success) {
        if (typeof editorStatus !== 'undefined' && editorStatus) {
            editorStatus.innerText = isEn ? 'Template saved' : 'Plantilla guardada';
            setTimeout(() => {
                const enNow = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
                const checkIcon = typeof window.natexIcon === 'function' ? window.natexIcon('check', 12, 'nx-icon-ok') : '';
                editorStatus.innerHTML = `<span data-i18n="status_auto_saved">${enNow ? 'Auto-saved' : 'Guardado automático'}</span> ${checkIcon}`;
            }, 2000);
        }
        if (typeof showToast === 'function') {
            showToast(isEn ? 'Template saved successfully!' : '¡Plantilla guardada con éxito!', 'success');
        }
    }
}

function renderTemplatesModalLists() {
    const data = templatesCachedData;
    if (!data) return;
    const builtInDiv = document.getElementById('builtInTemplates');
    const userDiv = document.getElementById('userTemplates');
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';

    if (builtInDiv) {
        builtInDiv.innerHTML = '';
        const list = (data.built_in || []).filter(t => templatesEngineFilter === 'all' || inferTemplateEngine(t) === templatesEngineFilter);
        if (list.length === 0) {
            builtInDiv.innerHTML = `<p class="text-muted">${isEn ? 'No templates for this engine.' : 'No hay plantillas para este motor.'}</p>`;
        } else {
            list.forEach(t => {
                const eng = inferTemplateEngine(t);
                const meta = TEMPLATE_META_CATALOG[t.id] || { icon: eng === 'typst' ? 'typst' : 'fileTex', name: t.name };
                const card = document.createElement('div');
                card.className = 'template-card';
                card.innerHTML = `
                    <span class="engine-badge engine-${eng} template-card-badge">${eng === 'typst' ? 'Typst' : 'LaTeX'}</span>
                    <div class="template-icon">${dashIcon(meta.icon, 22)}</div>
                    <div class="template-title">${safeEscHtml(getTemplateDisplayName(meta, t.name))}</div>
                `;
                card.onclick = () => applyTemplate(t.id, eng);
                builtInDiv.appendChild(card);
            });
        }
    }

    if (userDiv) {
        userDiv.innerHTML = '';
        const uList = (data.user || []).filter(t => templatesEngineFilter === 'all' || inferTemplateEngine(t) === templatesEngineFilter);
        if (uList.length === 0) {
            userDiv.innerHTML = `<p class="text-muted">${isEn ? 'No custom templates yet.' : 'Aún no has guardado plantillas propias.'}</p>`;
        } else {
            uList.forEach(t => {
                const eng = inferTemplateEngine(t);
                const card = document.createElement('div');
                card.className = 'template-card';
                card.innerHTML = `
                    <span class="engine-badge engine-${eng} template-card-badge">${eng === 'typst' ? 'Typst' : 'LaTeX'}</span>
                    <div class="template-icon">${dashIcon('star', 22)}</div>
                    <div class="template-title">${safeEscHtml(t.name)}</div>
                `;
                card.onclick = () => applyTemplate(t.id, eng);
                userDiv.appendChild(card);
            });
        }
    }
}

async function openTemplatesModal(source = 'editor') {
    templatesModalSource = source;
    const modalTemplates = document.getElementById('modalTemplates');
    if (!modalTemplates) return;

    const res = await fetch('/api/templates');
    templatesCachedData = await res.json();
    renderTemplatesModalLists();

    modalTemplates.classList.remove('hidden');
}

async function applyTemplate(templateId, templateEngine = null) {
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const modalTemplates = document.getElementById('modalTemplates');
    const resolvedEngine = templateEngine || (TEMPLATE_META_CATALOG[templateId]?.engine) || (String(templateId).startsWith('typst') ? 'typst' : 'latex');

    // Regla de Oro: Si venimos desde el Home Dashboard, SIEMPRE creamos un documento/proyecto nuevo
    if (templatesModalSource === 'home') {
        const defaultName = (templateId || (isEn ? 'My_Document' : 'Mi_Documento')).replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase()).replace(/\s+/g, '_');
        const projName = await showAppPrompt({
            title: isEn ? `${dashIcon('template', 16)} New Document from Template` : `${dashIcon('template', 16)} Nuevo Documento desde Plantilla`,
            message: isEn ? 'Enter a name for your new project:' : 'Introduce un nombre para tu nuevo proyecto:',
            defaultValue: defaultName,
            placeholder: isEn ? 'My_Project' : 'Mi_Proyecto',
            confirmText: isEn ? 'Create' : 'Crear',
            cancelText: isEn ? 'Cancel' : 'Cancelar'
        });
        if (!projName) return;

        const cleanName = projName.trim().replace(/\s+/g, '_');
        try {
            const res = await fetch('/api/project/create', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({ name: cleanName, engine: resolvedEngine, template: templateId })
            });
            const data = await res.json();
            if (data.success) {
                if (modalTemplates) modalTemplates.classList.add('hidden');
                const initialFile = data.main_file || (resolvedEngine === 'typst' ? 'main.typ' : 'main.tex');
                await loadProjects();
                if (typeof loadProject === 'function') {
                    await loadProject(cleanName, initialFile);
                }
                if (typeof setView === 'function') {
                    setView('editor');
                }
                if (typeof compileDocument === 'function') {
                    compileDocument();
                }
            } else {
                if (typeof showToast === 'function') {
                    showToast(data.error || (isEn ? 'Error creating project' : 'Error al crear proyecto'), 'error');
                }
            }
        } catch (err) {
            if (typeof showToast === 'function') {
                showToast(String(err), 'error');
            }
        }
        return;
    }

    // Si venimos desde el Editor, damos las dos opciones: Reemplazar actual o Crear archivo nuevo
    const defaultExt = resolvedEngine === 'typst' ? 'typ' : 'tex';
    const targetFile = (typeof currentOpenFile !== 'undefined' && currentOpenFile) ? currentOpenFile : `main.${defaultExt}`;
    const choice = await showTemplateChoiceModal({
        templateId,
        templateName: templateId,
        currentFile: targetFile
    });
    if (!choice) return;

    try {
        const res = await fetch('/api/templates/apply', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
                project: currentProject, 
                template: templateId,
                engine: resolvedEngine,
                target_file: targetFile,
                mode: choice,
                new_filename: `${templateId}.${defaultExt}`
            })
        });
        const data = await res.json();
        if (data.success) {
            if (typeof codeEditor !== 'undefined' && codeEditor) {
                codeEditor.value = data.code;
            }
            currentOpenFile = data.file || targetFile;
            if (typeof updateEditorFileTitle === 'function') updateEditorFileTitle();
            if (typeof updateLineNumbers === 'function') updateLineNumbers();
            if (modalTemplates) modalTemplates.classList.add('hidden');
            if (typeof setView === 'function') setView('editor');
            if (typeof compileDocument === 'function') compileDocument();
            if (typeof loadProjectCode === 'function') {
                await loadProjectCode(currentProject, currentOpenFile);
            }
        } else {
            if (typeof showToast === 'function') {
                showToast(data.error || (isEn ? 'Error applying template' : 'Error al aplicar plantilla'), 'error');
            }
        }
    } catch (err) {
        if (typeof showToast === 'function') {
            showToast(String(err), 'error');
        }
    }
}

function initDashboard() {
    const tabHome = document.getElementById('navTabHome');
    const tabEditor = document.getElementById('navTabEditor');
    const brandLogo = document.getElementById('brandLogo');
    const brandText = document.getElementById('brandText');

    if (tabHome) tabHome.onclick = () => { if (typeof setView === 'function') setView('home'); };
    if (tabEditor) tabEditor.onclick = () => { if (typeof setView === 'function') setView('editor'); };
    if (brandLogo) brandLogo.onclick = () => { if (typeof setView === 'function') setView('home'); };
    if (brandText) brandText.onclick = () => { if (typeof setView === 'function') setView('home'); };

    const btnHeroContinue = document.getElementById('btnHeroContinue');
    if (btnHeroContinue) {
        btnHeroContinue.onclick = async () => {
            const hName = heroProjectCanonicalName || currentProject;
            if (!hName) return;
            if (typeof loadProject === 'function') await loadProject(hName);
            if (typeof setView === 'function') setView('editor');
        };
    }

    const heroCard = document.getElementById('heroCard');
    if (heroCard) {
        heroCard.style.cursor = 'pointer';
        heroCard.onclick = async (e) => {
            if (e.target.closest('#btnHeroContinue')) return;
            const hName = heroProjectCanonicalName || currentProject;
            if (!hName) return;
            if (typeof loadProject === 'function') await loadProject(hName);
            if (typeof setView === 'function') setView('editor');
        };
    }

    const btnDashNew = document.getElementById('btnDashboardNewProject');
    if (btnDashNew) btnDashNew.onclick = createNewProjectPrompt;

    const btnDashImportZip = document.getElementById('btnDashboardImportZip');
    const zipInput = document.getElementById('zipProjectInput');
    if (btnDashImportZip && zipInput) {
        btnDashImportZip.onclick = () => zipInput.click();
    }
    if (zipInput) {
        zipInput.onchange = async (e) => {
            if (e.target.files && e.target.files[0]) {
                const file = e.target.files[0];
                zipInput.value = '';
                await importProjectZipFile(file);
            }
        };
    }

    const qBlank = document.getElementById('quickBlankProject');
    if (qBlank) qBlank.onclick = createNewProjectPrompt;

    const qTpl = document.getElementById('quickFromTemplate');
    if (qTpl) qTpl.onclick = () => openTemplatesModal('home');

    const qVoice = document.getElementById('quickVoiceDictate');
    if (qVoice) qVoice.onclick = () => {
        if (typeof openVoiceDictateModal === 'function') openVoiceDictateModal();
    };

    const qGal = document.getElementById('quickOpenGallery');
    if (qGal) qGal.onclick = () => {
        if (typeof openGalleryModal === 'function') openGalleryModal();
    };

    // Controles de búsqueda y filtrado de "Tus Proyectos"
    const searchInput = document.getElementById('dashboardSearchInput');
    const btnClearSearch = document.getElementById('btnClearDashboardSearch');
    const filterDate = document.getElementById('dashboardFilterDate');
    const filterPdf = document.getElementById('dashboardFilterPdf') || document.getElementById('dashboardFilterStatus');
    const sortBy = document.getElementById('dashboardSortSelect') || document.getElementById('dashboardSortBy');

    if (searchInput) {
        searchInput.addEventListener('input', () => {
            if (btnClearSearch) {
                btnClearSearch.classList.toggle('hidden', !searchInput.value);
            }
            renderDashboardProjectsGrid();
        });
    }
    if (btnClearSearch && searchInput) {
        btnClearSearch.onclick = () => {
            searchInput.value = '';
            btnClearSearch.classList.add('hidden');
            renderDashboardProjectsGrid();
            searchInput.focus();
        };
    }
    if (filterDate) filterDate.onchange = () => renderDashboardProjectsGrid();
    if (filterPdf) filterPdf.onchange = () => renderDashboardProjectsGrid();
    if (sortBy) sortBy.onchange = () => renderDashboardProjectsGrid();

    // Modal de Etiquetas Personalizadas (#modalProjectTags)
    const modalTags = document.getElementById('modalProjectTags');
    const btnCloseTags = document.getElementById('btnCloseProjectTagsModal');
    const btnDoneTags = document.getElementById('btnDoneProjectTagsModal');
    const btnAddTag = document.getElementById('btnAddProjectTag');
    const tagInput = document.getElementById('projectTagInput');

    if (btnCloseTags) btnCloseTags.onclick = closeProjectTagsModal;
    if (btnDoneTags) btnDoneTags.onclick = closeProjectTagsModal;
    if (modalTags) {
        modalTags.addEventListener('click', (ev) => {
            if (ev.target === modalTags) closeProjectTagsModal();
        });
    }

    function submitAddTag() {
        if (!activeTagModalProject || !tagInput) return;
        const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
        const raw = tagInput.value.trim();
        if (!raw) {
            tagInput.focus();
            return;
        }
        if (raw.length > 24) {
            setTagsModalStatus(isEn ? 'Tags must be 24 characters or fewer.' : 'Las etiquetas pueden tener hasta 24 caracteres.', 'error');
            return;
        }
        const proj = dashboardCachedProjects.find(p => p.name === activeTagModalProject);
        if (!proj) return;
        const current = getProjectTags(proj);
        if (current.some(t => t.toLowerCase() === raw.toLowerCase())) {
            tagInput.value = '';
            setTagsModalStatus(isEn ? 'Tag already added.' : 'Esa etiqueta ya existe en este proyecto.', '');
            tagInput.focus();
            return;
        }
        if (current.length >= 12) {
            setTagsModalStatus(isEn ? 'Maximum of 12 tags per project.' : 'Máximo 12 etiquetas por proyecto.', 'error');
            return;
        }
        tagInput.value = '';
        saveProjectTags(proj.name, [...current, raw]);
        tagInput.focus();
    }

    if (btnAddTag) btnAddTag.onclick = submitAddTag;
    if (tagInput) {
        tagInput.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter') {
                ev.preventDefault();
                submitAddTag();
            } else if (ev.key === 'Escape') {
                ev.preventDefault();
                closeProjectTagsModal();
            }
        });
    }
    document.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape' && modalTags && !modalTags.classList.contains('hidden')) {
            closeProjectTagsModal();
        }
    });

    // Filtro rápido por motor (Todos / LaTeX / Typst)
    const engineFilterWrap = document.getElementById('dashboardEngineFilter');
    if (engineFilterWrap) {
        engineFilterWrap.querySelectorAll('.engine-filter-btn').forEach(btn => {
            btn.onclick = () => {
                engineFilterWrap.querySelectorAll('.engine-filter-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                dashboardEngineFilter = btn.getAttribute('data-engine-filter') || 'all';
                renderDashboardProjectsGrid();
            };
        });
    }

    // Tabs de motor en Modal Plantillas
    const tplEngineTabs = document.getElementById('templatesEngineTabs');
    if (tplEngineTabs) {
        tplEngineTabs.querySelectorAll('.engine-filter-btn').forEach(btn => {
            btn.onclick = () => {
                tplEngineTabs.querySelectorAll('.engine-filter-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                templatesEngineFilter = btn.getAttribute('data-tpl-engine') || 'all';
                renderTemplatesModalLists();
            };
        });
    }

    // Modal Nuevo Proyecto (LaTeX vs Typst)
    const modalNewProj = document.getElementById('modalNewProject');
    const btnCloseNewProj = document.getElementById('btnCloseNewProjectModal');
    const btnCancelNewProj = document.getElementById('btnCancelNewProjectModal');
    const btnConfirmNewProj = document.getElementById('btnConfirmNewProject');
    const newProjNameInput = document.getElementById('newProjectNameInput');

    if (btnCloseNewProj && modalNewProj) {
        btnCloseNewProj.onclick = () => {
            pendingNewProjectFolder = '';
            modalNewProj.classList.add('hidden');
        };
    }
    if (btnCancelNewProj && modalNewProj) {
        btnCancelNewProj.onclick = () => {
            pendingNewProjectFolder = '';
            modalNewProj.classList.add('hidden');
        };
    }

    document.querySelectorAll('#newProjectEngineCards .engine-choice-card').forEach(card => {
        card.onclick = () => {
            document.querySelectorAll('#newProjectEngineCards .engine-choice-card').forEach(c => c.classList.remove('active'));
            card.classList.add('active');
            newProjectSelectedEngine = card.getAttribute('data-engine') || 'latex';
            populateNewProjectTemplates(newProjectSelectedEngine);
        };
    });

    async function submitNewProjectModal() {
        const rawName = newProjNameInput ? newProjNameInput.value.trim() : '';
        if (!rawName) {
            if (newProjNameInput) newProjNameInput.focus();
            return;
        }
        const cleanName = rawName.replace(/\s+/g, '_');
        const tplVal = document.getElementById('newProjectTemplateSelect')?.value || '';
        const payload = {
            name: cleanName,
            engine: newProjectSelectedEngine
        };
        if (tplVal) payload.template = tplVal;

        try {
            const res = await fetch('/api/project/create', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            if (data.success) {
                if (modalNewProj) modalNewProj.classList.add('hidden');
                const folderToAssign = pendingNewProjectFolder;
                pendingNewProjectFolder = '';
                if (folderToAssign) {
                    try {
                        await fetch('/api/project/move_folder', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ name: cleanName, folder: folderToAssign })
                        });
                    } catch (_) {}
                }
                const initialFile = data.main_file || (newProjectSelectedEngine === 'typst' ? 'main.typ' : 'main.tex');
                await loadProjects();
                if (typeof loadProject === 'function') {
                    await loadProject(cleanName, initialFile);
                }
                if (typeof setView === 'function') {
                    setView('editor');
                }
                if (tplVal && typeof compileDocument === 'function') {
                    compileDocument({ live: false });
                }
            } else if (typeof showToast === 'function') {
                const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
                showToast(data.error || (isEn ? 'Error creating project' : 'Error al crear proyecto'), 'error');
            }
        } catch (err) {
            if (typeof showToast === 'function') {
                showToast(String(err), 'error');
            }
        }
    }

    if (btnConfirmNewProj) btnConfirmNewProj.onclick = submitNewProjectModal;
    if (newProjNameInput) {
        newProjNameInput.onkeydown = (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                submitNewProjectModal();
            }
        };
    }

    ensureProjectContextMenu();
    ensureDashboardPreviewPager();

    // Keyboard navigation on Home project table (ArrowUp/ArrowDown/Enter/F2/Delete)
    document.addEventListener('keydown', async (ev) => {
        const homeEl = document.getElementById('homeDashboard');
        if (!homeEl || homeEl.classList.contains('hidden')) return;
        if (document.body && !document.body.classList.contains('view-home')) return;
        if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
        const active = document.activeElement;
        if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT' || active.isContentEditable)) return;
        if (document.querySelector('.modal:not(.hidden), .nx-pro-overlay:not(.hidden)')) return;
        if (ctxMenuEl && !ctxMenuEl.classList.contains('hidden')) return;

        const rows = Array.from(document.querySelectorAll('#dashboardProjectsGrid .project-row'));
        if (rows.length === 0) return;

        const key = ev.key;
        if (key === 'ArrowDown' || key === 'ArrowUp') {
            ev.preventDefault();
            let idx = rows.findIndex(r => r.getAttribute('data-proj-name') === dashboardSelectedProjectName);
            if (idx < 0) idx = key === 'ArrowDown' ? -1 : rows.length;
            const nextIdx = key === 'ArrowDown'
                ? Math.min(rows.length - 1, idx + 1)
                : Math.max(0, idx - 1);
            const nextRow = rows[nextIdx];
            const nextName = nextRow.getAttribute('data-proj-name');
            const nextProj = dashboardCachedProjects.find(p => p.name === nextName);
            if (!nextProj) return;
            dashboardSelectedProjectName = nextName;
            rows.forEach(r => {
                const sel = r === nextRow;
                r.classList.toggle('is-selected', sel);
                r.setAttribute('tabindex', sel ? '0' : '-1');
            });
            nextRow.focus({ preventScroll: true });
            nextRow.scrollIntoView({ block: 'nearest' });
            updateDashboardPreview(nextProj, lastDashboardNowSec);
        } else if (key === 'Enter') {
            if (active && (active.tagName === 'BUTTON' || active.tagName === 'A')) return;
            const target = dashboardSelectedProjectName || rows[0]?.getAttribute('data-proj-name');
            if (!target) return;
            ev.preventDefault();
            if (typeof loadProject === 'function') await loadProject(target);
            if (typeof setView === 'function') setView('editor');
        } else if (key === 'F2') {
            const target = dashboardSelectedProjectName;
            if (!target) return;
            ev.preventDefault();
            await renameProjectFromMenu(target);
        } else if (key === 'Delete') {
            const target = dashboardSelectedProjectName;
            if (!target) return;
            ev.preventDefault();
            await deleteProjectFromMenu(target);
        }
    });

    // Re-render project rows only when crossing the 1440px col-tags breakpoint
    let resizeTimer = null;
    window.addEventListener('resize', () => {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
            const isWide = window.innerWidth >= 1440;
            if (isWide !== lastDashboardWideTags) {
                lastDashboardWideTags = isWide;
                renderDashboardProjects(dashboardCachedProjects);
            }
        }, 120);
    });
}

// =========================================================================
// Menú Contextual de Clic Derecho en Proyectos (Inicio)
// =========================================================================
let ctxMenuEl = null;
let ctxMenuProject = null;

function closeProjectContextMenu() {
    if (ctxMenuEl) ctxMenuEl.classList.add('hidden');
    ctxMenuProject = null;
}

function ensureProjectContextMenu() {
    if (ctxMenuEl) return ctxMenuEl;
    const menu = document.createElement('div');
    menu.id = 'dashboardContextMenu';
    menu.className = 'nx-context-menu hidden';
    menu.setAttribute('role', 'menu');
    document.body.appendChild(menu);

    document.addEventListener('click', (e) => {
        if (ctxMenuEl && !ctxMenuEl.classList.contains('hidden') && !ctxMenuEl.contains(e.target)) {
            closeProjectContextMenu();
        }
    });
    document.addEventListener('contextmenu', (e) => {
        if (ctxMenuEl && !ctxMenuEl.classList.contains('hidden') && !e.target.closest('.project-row')) {
            closeProjectContextMenu();
        }
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeProjectContextMenu();
    });
    window.addEventListener('scroll', closeProjectContextMenu, true);
    window.addEventListener('resize', closeProjectContextMenu);

    ctxMenuEl = menu;
    return menu;
}

async function copyTextSafe(text) {
    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch (_) {}
    try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        return ok;
    } catch (_) {
        return false;
    }
}

async function renameProjectFromMenu(projName) {
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const currentDisplay = projName.replace(/_/g, ' ');
    const nextRaw = typeof showAppPrompt === 'function'
        ? await showAppPrompt({
            title: isEn ? 'Rename Project' : 'Renombrar Proyecto',
            message: isEn ? 'Enter the new name for this project:' : 'Escribe el nuevo nombre para este proyecto:',
            defaultValue: currentDisplay,
            placeholder: isEn ? 'Project name' : 'Nombre del proyecto',
            confirmText: isEn ? 'Rename' : 'Renombrar',
            cancelText: isEn ? 'Cancel' : 'Cancelar'
        })
        : prompt(isEn ? 'New project name:' : 'Nuevo nombre del proyecto:', currentDisplay);

    if (!nextRaw || !nextRaw.trim()) return;
    try {
        const res = await fetch('/api/project/rename', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: projName, new_name: nextRaw.trim() })
        });
        const data = await res.json();
        if (data.success) {
            if (currentProject === projName) currentProject = data.name;
            dashboardSelectedProjectName = data.name;
            if (typeof showToast === 'function') {
                showToast(isEn ? 'Project renamed' : 'Proyecto renombrado', 'success');
            }
            await loadProjects();
        } else if (typeof showToast === 'function') {
            showToast(data.error || (isEn ? 'Could not rename project' : 'No se pudo renombrar el proyecto'), 'error');
        }
    } catch (err) {
        if (typeof showToast === 'function') showToast(String(err), 'error');
    }
}

async function duplicateProjectFromMenu(projName) {
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    try {
        const res = await fetch('/api/project/duplicate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: projName })
        });
        const data = await res.json();
        if (data.success) {
            dashboardSelectedProjectName = data.name;
            if (typeof showToast === 'function') {
                showToast(
                    isEn ? `Duplicated as "${data.name.replace(/_/g, ' ')}"` : `Duplicado como "${data.name.replace(/_/g, ' ')}"`,
                    'success'
                );
            }
            await loadProjects();
        } else if (typeof showToast === 'function') {
            showToast(data.error || (isEn ? 'Could not duplicate project' : 'No se pudo duplicar el proyecto'), 'error');
        }
    } catch (err) {
        if (typeof showToast === 'function') showToast(String(err), 'error');
    }
}

async function openProjectFolderFromMenu(projName) {
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    try {
        const res = await fetch('/api/project/open_folder', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: projName })
        });
        const data = await res.json();
        if (!data.success && typeof showToast === 'function') {
            showToast(data.error || (isEn ? 'Could not open folder' : 'No se pudo abrir la carpeta'), 'error');
        }
    } catch (err) {
        if (typeof showToast === 'function') showToast(String(err), 'error');
    }
}

async function copyProjectPathFromMenu(projName) {
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    try {
        const res = await fetch(`/api/project/path?name=${encodeURIComponent(projName)}`);
        const data = await res.json();
        if (data.success && data.path) {
            const ok = await copyTextSafe(data.path);
            if (typeof showToast === 'function') {
                showToast(
                    ok ? (isEn ? 'Path copied to clipboard' : 'Ruta copiada al portapapeles') : data.path,
                    ok ? 'success' : 'info'
                );
            }
        } else if (typeof showToast === 'function') {
            showToast(data.error || (isEn ? 'Could not get path' : 'No se pudo obtener la ruta'), 'error');
        }
    } catch (err) {
        if (typeof showToast === 'function') showToast(String(err), 'error');
    }
}

async function deleteProjectFromMenu(projName) {
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const displayName = projName.replace(/_/g, ' ');
    const confirmed = typeof showAppConfirm === 'function'
        ? await showAppConfirm({
            title: isEn ? 'Delete Project' : 'Eliminar Proyecto',
            message: isEn
                ? `Permanently delete "${displayName}" and all its files? This action cannot be undone.`
                : `¿Eliminar permanentemente "${displayName}" y todos sus archivos? Esta acción no se puede deshacer.`,
            confirmText: isEn ? 'Delete' : 'Eliminar',
            cancelText: isEn ? 'Cancel' : 'Cancelar',
            danger: true
        })
        : confirm(isEn ? `Delete "${displayName}"?` : `¿Eliminar "${displayName}"?`);

    if (!confirmed) return;
    try {
        const res = await fetch('/api/project/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: projName })
        });
        const data = await res.json();
        if (data.success) {
            if (dashboardSelectedProjectName === projName) dashboardSelectedProjectName = null;
            if (currentProject === projName) currentProject = '';
            if (typeof showToast === 'function') {
                showToast(isEn ? 'Project deleted' : 'Proyecto eliminado', 'success');
            }
            await loadProjects();
        } else if (typeof showToast === 'function') {
            showToast(data.error || (isEn ? 'Could not delete project' : 'No se pudo eliminar el proyecto'), 'error');
        }
    } catch (err) {
        if (typeof showToast === 'function') showToast(String(err), 'error');
    }
}

function openProjectContextMenu(proj, clientX, clientY) {
    const menu = ensureProjectContextMenu();
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    ctxMenuProject = proj.name;
    const displayName = (proj.name || '').replace(/_/g, ' ');

    const items = [
        { id: 'open', icon: 'external', label: isEn ? 'Open in Editor' : 'Abrir en Editor', kbd: 'Enter' },
        { id: 'rename', icon: 'edit', label: isEn ? 'Rename...' : 'Renombrar...', kbd: 'F2' },
        { id: 'move_folder', icon: 'folder', label: isEn ? 'Move to folder...' : 'Mover a carpeta...' },
        { id: 'duplicate', icon: 'copy', label: isEn ? 'Duplicate project' : 'Duplicar proyecto' },
        { id: 'tags', icon: 'tag', label: isEn ? 'Edit tags...' : 'Editar etiquetas...' },
        { id: 'zip', icon: 'zip', label: isEn ? 'Export as .zip' : 'Exportar como .zip' },
        { divider: true },
        { id: 'folder', icon: 'folderOpen', label: isEn ? 'Open folder in Explorer' : 'Abrir carpeta en Explorador' },
        { id: 'path', icon: 'clipboard', label: isEn ? 'Copy folder path' : 'Copiar ruta de carpeta' },
        { divider: true },
        { id: 'delete', icon: 'trash', label: isEn ? 'Delete project' : 'Eliminar proyecto', danger: true, kbd: 'Del' }
    ];

    menu.innerHTML = `<div class="nx-ctx-header" title="${safeEscHtml(displayName)}">${safeEscHtml(displayName)}</div>` +
        items.map(it => {
            if (it.divider) return '<div class="nx-ctx-divider"></div>';
            const kbdHtml = it.kbd ? `<kbd class="nx-ctx-kbd">${safeEscHtml(it.kbd)}</kbd>` : '';
            return `<button type="button" class="nx-ctx-item${it.danger ? ' is-danger' : ''}" data-action="${it.id}" role="menuitem">${dashIcon(it.icon, 14)}<span>${safeEscHtml(it.label)}</span>${kbdHtml}</button>`;
        }).join('');

    menu.querySelectorAll('.nx-ctx-item').forEach(btn => {
        btn.onclick = async () => {
            const action = btn.getAttribute('data-action');
            const targetName = ctxMenuProject;
            closeProjectContextMenu();
            if (!targetName) return;

            if (action === 'open') {
                await loadProject(targetName);
                if (typeof setView === 'function') setView('editor');
            } else if (action === 'rename') {
                await renameProjectFromMenu(targetName);
            } else if (action === 'move_folder') {
                await openMoveProjectFolderModal(targetName);
            } else if (action === 'duplicate') {
                await duplicateProjectFromMenu(targetName);
            } else if (action === 'tags') {
                openProjectTagsModal(targetName);
            } else if (action === 'zip') {
                exportProjectZip(targetName);
            } else if (action === 'folder') {
                await openProjectFolderFromMenu(targetName);
            } else if (action === 'path') {
                await copyProjectPathFromMenu(targetName);
            } else if (action === 'delete') {
                await deleteProjectFromMenu(targetName);
            }
        };
    });

    menu.classList.remove('hidden');
    menu.style.left = '0px';
    menu.style.top = '0px';
    const rect = menu.getBoundingClientRect();
    const maxX = Math.max(8, window.innerWidth - rect.width - 8);
    const maxY = Math.max(8, window.innerHeight - rect.height - 8);
    menu.style.left = Math.min(clientX, maxX) + 'px';
    menu.style.top = Math.min(clientY, maxY) + 'px';
}

// =========================================================================
// Carpetas y Subcarpetas Virtuales de Proyectos (Inicio)
// =========================================================================
function buildDashboardFolderBar(curFolder, hasActiveSearch, isEn) {
    const bar = document.createElement('div');
    bar.className = 'dash-folder-bar';

    const crumbs = document.createElement('div');
    crumbs.className = 'dash-breadcrumbs';

    const rootBtn = document.createElement('button');
    rootBtn.type = 'button';
    rootBtn.className = 'dash-crumb-btn' + (!curFolder && !hasActiveSearch ? ' is-current' : '');
    rootBtn.innerHTML = `${dashIcon('home', 12)} <span>${isEn ? 'All' : 'Inicio'}</span>`;
    rootBtn.onclick = () => {
        dashboardCurrentFolder = '';
        renderDashboardProjects(dashboardCachedProjects);
    };
    bindFolderDropTarget(rootBtn, '');
    crumbs.appendChild(rootBtn);

    if (curFolder) {
        const segs = curFolder.split('/');
        let acc = '';
        segs.forEach((seg, idx) => {
            acc = acc ? `${acc}/${seg}` : seg;
            const targetPath = acc;
            const sep = document.createElement('span');
            sep.className = 'dash-crumb-sep';
            sep.innerHTML = dashIcon('chevronRight', 12);
            crumbs.appendChild(sep);

            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'dash-crumb-btn' + (idx === segs.length - 1 ? ' is-current' : '');
            btn.textContent = seg;
            btn.onclick = () => {
                dashboardCurrentFolder = targetPath;
                renderDashboardProjects(dashboardCachedProjects);
            };
            bindFolderDropTarget(btn, targetPath);
            crumbs.appendChild(btn);
        });
    } else if (hasActiveSearch) {
        const note = document.createElement('span');
        note.className = 'dash-crumb-search-note';
        note.textContent = isEn ? '· Searching all folders' : '· Buscando en todas las carpetas';
        crumbs.appendChild(note);
    }

    const newBtn = document.createElement('button');
    newBtn.type = 'button';
    newBtn.className = 'dash-btn-new-folder';
    newBtn.innerHTML = `${dashIcon('folder', 13)} <span>${isEn ? '+ New folder' : '+ Nueva carpeta'}</span>`;
    newBtn.onclick = () => createDashboardFolderFlow(curFolder);

    bar.appendChild(crumbs);
    bar.appendChild(newBtn);
    return bar;
}

function bindFolderDropTarget(el, targetFolderPath) {
    el.addEventListener('dragover', (ev) => {
        if (!ev.dataTransfer || !Array.from(ev.dataTransfer.types || []).includes('text/natex-project')) return;
        ev.preventDefault();
        ev.dataTransfer.dropEffect = 'move';
        el.classList.add('is-drop-target');
    });
    el.addEventListener('dragleave', () => el.classList.remove('is-drop-target'));
    el.addEventListener('drop', async (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        el.classList.remove('is-drop-target');
        const projName = ev.dataTransfer ? ev.dataTransfer.getData('text/natex-project') : '';
        if (!projName) return;
        const normTarget = normalizeVirtualFolderPath(targetFolderPath);
        if (normTarget === null) return;
        const proj = dashboardCachedProjects.find(p => p.name === projName);
        const curNorm = normalizeVirtualFolderPath(proj?.folder || '') || '';
        if (curNorm === normTarget) return;
        await moveProjectToFolder(projName, normTarget);
    });
}

async function moveProjectToFolder(projName, targetFolder) {
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const normTarget = normalizeVirtualFolderPath(targetFolder);
    if (normTarget === null) {
        if (typeof showToast === 'function') {
            showToast(isEn ? 'Invalid folder path' : 'Ruta de carpeta inválida', 'error');
        }
        return;
    }
    const existingProj = dashboardCachedProjects.find(p => p.name === projName);
    if (existingProj && (normalizeVirtualFolderPath(existingProj.folder || '') || '') === normTarget) {
        return;
    }
    try {
        const res = await fetch('/api/project/move_folder', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: projName, folder: normTarget })
        });
        const data = await res.json();
        if (data.success) {
            if (Array.isArray(data.folders)) dashboardCachedFolders = data.folders;
            const proj = dashboardCachedProjects.find(p => p.name === projName);
            if (proj) proj.folder = data.folder || '';
            renderDashboardProjects(dashboardCachedProjects);
            if (typeof showToast === 'function') {
                const destLabel = data.folder ? data.folder : (isEn ? 'Root' : 'Inicio');
                showToast(
                    isEn ? `Moved to "${destLabel}"` : `Movido a "${destLabel}"`,
                    'success'
                );
            }
        } else if (typeof showToast === 'function') {
            showToast(data.error || (isEn ? 'Could not move project' : 'No se pudo mover el proyecto'), 'error');
        }
    } catch (err) {
        if (typeof showToast === 'function') showToast(String(err), 'error');
    }
}

async function createDashboardFolderFlow(parentFolder = '') {
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const raw = typeof showAppPrompt === 'function'
        ? await showAppPrompt({
            title: parentFolder
                ? (isEn ? 'New Subfolder' : 'Nueva Subcarpeta')
                : (isEn ? 'New Folder' : 'Nueva Carpeta'),
            message: parentFolder
                ? (isEn ? `Create subfolder inside "${parentFolder}":` : `Crear subcarpeta dentro de "${parentFolder}":`)
                : (isEn ? 'Folder name (use "/" for nested subfolders):' : 'Nombre de la carpeta (usa "/" para crear subcarpetas):'),
            defaultValue: '',
            placeholder: isEn ? 'e.g. University/Physics' : 'ej. Universidad/Física',
            confirmText: isEn ? 'Create' : 'Crear',
            cancelText: isEn ? 'Cancel' : 'Cancelar'
        })
        : prompt(isEn ? 'Folder name:' : 'Nombre de la carpeta:');

    if (!raw || !raw.trim()) return;
    const normParent = normalizeVirtualFolderPath(parentFolder);
    const normRaw = normalizeVirtualFolderPath(raw);
    if (normParent === null || normRaw === null || !normRaw) {
        if (typeof showToast === 'function') {
            showToast(isEn ? 'Invalid folder name (cannot contain "." or "..")' : 'Nombre de carpeta inválido (no puede contener "." ni "..")', 'error');
        }
        return;
    }
    const fullPath = normParent ? `${normParent}/${normRaw}` : normRaw;
    try {
        const res = await fetch('/api/project/folders/create', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path: fullPath })
        });
        const data = await res.json();
        if (data.success) {
            if (Array.isArray(data.folders)) dashboardCachedFolders = data.folders;
            renderDashboardProjects(dashboardCachedProjects);
            if (typeof showToast === 'function') {
                showToast(isEn ? `Folder "${data.path}" created` : `Carpeta "${data.path}" creada`, 'success');
            }
        } else if (typeof showToast === 'function') {
            showToast(data.error || (isEn ? 'Could not create folder' : 'No se pudo crear la carpeta'), 'error');
        }
    } catch (err) {
        if (typeof showToast === 'function') showToast(String(err), 'error');
    }
}

async function renameDashboardFolderFlow(folderPath) {
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const currentSeg = folderPath.split('/').pop();
    const raw = typeof showAppPrompt === 'function'
        ? await showAppPrompt({
            title: isEn ? 'Rename Folder' : 'Renombrar Carpeta',
            message: isEn ? 'New name for this folder:' : 'Nuevo nombre para esta carpeta:',
            defaultValue: currentSeg,
            placeholder: isEn ? 'Folder name' : 'Nombre de carpeta',
            confirmText: isEn ? 'Rename' : 'Renombrar',
            cancelText: isEn ? 'Cancel' : 'Cancelar'
        })
        : prompt(isEn ? 'New folder name:' : 'Nuevo nombre de carpeta:', currentSeg);

    if (!raw || !raw.trim()) return;
    const trimmed = raw.trim();
    if (trimmed.includes('/') || trimmed.includes('\\')) {
        if (typeof showToast === 'function') {
            showToast(isEn ? 'Folder name cannot contain "/"' : 'El nombre de la carpeta no puede contener "/"', 'error');
        }
        return;
    }
    if (trimmed === '.' || trimmed === '..') {
        if (typeof showToast === 'function') {
            showToast(isEn ? 'Invalid folder name' : 'Nombre de carpeta inválido', 'error');
        }
        return;
    }
    if (trimmed === currentSeg) return;
    try {
        const res = await fetch('/api/project/folders/rename', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path: folderPath, new_name: trimmed })
        });
        const data = await res.json();
        if (data.success) {
            const newPath = data.path;
            if (Array.isArray(data.folders)) {
                dashboardCachedFolders = data.folders;
            } else {
                dashboardCachedFolders = dashboardCachedFolders.map(fp => {
                    if (fp === folderPath) return newPath;
                    if (fp.startsWith(folderPath + '/')) return newPath + fp.slice(folderPath.length);
                    return fp;
                });
            }
            dashboardCachedProjects.forEach(p => {
                const pf = p.folder || '';
                if (pf === folderPath) p.folder = newPath;
                else if (pf.startsWith(folderPath + '/')) p.folder = newPath + pf.slice(folderPath.length);
            });
            window.dashboardCachedFolders = dashboardCachedFolders;
            if (dashboardCurrentFolder === folderPath) dashboardCurrentFolder = newPath;
            else if (dashboardCurrentFolder.startsWith(folderPath + '/')) {
                dashboardCurrentFolder = newPath + dashboardCurrentFolder.slice(folderPath.length);
            }
            renderDashboardProjects(dashboardCachedProjects);
            if (typeof showToast === 'function') {
                showToast(isEn ? 'Folder renamed' : 'Carpeta renombrada', 'success');
            }
            await loadDashboardData();
        } else if (typeof showToast === 'function') {
            showToast(data.error || (isEn ? 'Could not rename folder' : 'No se pudo renombrar la carpeta'), 'error');
        }
    } catch (err) {
        if (typeof showToast === 'function') showToast(String(err), 'error');
    }
}

async function deleteDashboardFolderFlow(folderPath) {
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const confirmed = typeof showAppConfirm === 'function'
        ? await showAppConfirm({
            title: isEn ? 'Delete Folder' : 'Eliminar Carpeta',
            message: isEn
                ? `Remove folder "${folderPath}"? Projects inside will NOT be deleted — they move to the parent folder.`
                : `¿Quitar la carpeta "${folderPath}"? Los proyectos dentro NO se borran: se moverán a la carpeta superior.`,
            confirmText: isEn ? 'Remove folder' : 'Quitar carpeta',
            cancelText: isEn ? 'Cancel' : 'Cancelar',
            danger: true
        })
        : confirm(isEn ? `Remove folder "${folderPath}"?` : `¿Quitar carpeta "${folderPath}"?`);

    if (!confirmed) return;
    try {
        const res = await fetch('/api/project/folders/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path: folderPath })
        });
        const data = await res.json();
        if (data.success) {
            if (dashboardCurrentFolder === folderPath || dashboardCurrentFolder.startsWith(folderPath + '/')) {
                dashboardCurrentFolder = data.parent || '';
            }
            if (typeof showToast === 'function') {
                showToast(isEn ? 'Folder removed' : 'Carpeta eliminada', 'success');
            }
            await loadDashboardData();
        } else if (typeof showToast === 'function') {
            showToast(data.error || (isEn ? 'Could not remove folder' : 'No se pudo quitar la carpeta'), 'error');
        }
    } catch (err) {
        if (typeof showToast === 'function') showToast(String(err), 'error');
    }
}

function openFolderDashboardContextMenu(folderPath, clientX, clientY) {
    const menu = ensureProjectContextMenu();
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const segName = folderPath.split('/').pop();

    const items = [
        { id: 'open', icon: 'folderOpen', label: isEn ? 'Open folder' : 'Abrir carpeta' },
        { id: 'sub', icon: 'plus', label: isEn ? 'New subfolder...' : 'Nueva subcarpeta...' },
        { id: 'rename', icon: 'edit', label: isEn ? 'Rename folder...' : 'Renombrar carpeta...' },
        { divider: true },
        { id: 'delete', icon: 'trash', label: isEn ? 'Delete folder (keep projects)' : 'Eliminar carpeta (conservar proyectos)', danger: true }
    ];

    menu.innerHTML = `<div class="nx-ctx-header" title="${safeEscHtml(folderPath)}">${dashIcon('folder', 12)} ${safeEscHtml(segName)}</div>` +
        items.map(it => {
            if (it.divider) return '<div class="nx-ctx-divider"></div>';
            return `<button type="button" class="nx-ctx-item${it.danger ? ' is-danger' : ''}" data-action="${it.id}" role="menuitem">${dashIcon(it.icon, 14)}<span>${safeEscHtml(it.label)}</span></button>`;
        }).join('');

    menu.querySelectorAll('.nx-ctx-item').forEach(btn => {
        btn.onclick = async () => {
            const action = btn.getAttribute('data-action');
            closeProjectContextMenu();
            if (action === 'open') {
                dashboardCurrentFolder = folderPath;
                renderDashboardProjects(dashboardCachedProjects);
            } else if (action === 'sub') {
                await createDashboardFolderFlow(folderPath);
            } else if (action === 'rename') {
                await renameDashboardFolderFlow(folderPath);
            } else if (action === 'delete') {
                await deleteDashboardFolderFlow(folderPath);
            }
        };
    });

    menu.classList.remove('hidden');
    menu.style.left = '0px';
    menu.style.top = '0px';
    const rect = menu.getBoundingClientRect();
    menu.style.left = Math.min(clientX, Math.max(8, window.innerWidth - rect.width - 8)) + 'px';
    menu.style.top = Math.min(clientY, Math.max(8, window.innerHeight - rect.height - 8)) + 'px';
}

async function openMoveProjectFolderModal(projName) {
    const isEn = typeof currentLanguage !== 'undefined' && currentLanguage === 'en';
    const proj = dashboardCachedProjects.find(p => p.name === projName);
    const curFolder = proj ? (proj.folder || '') : '';
    const existing = document.getElementById('modalMoveProjectFolder');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'modalMoveProjectFolder';
    modal.className = 'modal';

    const options = [{ path: '', label: isEn ? 'Root (All projects)' : 'Inicio (raíz)' }]
        .concat(dashboardCachedFolders.map(fp => ({ path: fp, label: fp })));

    modal.innerHTML = `
        <div class="modal-content dialog-modal-card dash-move-folder-card">
            <div class="modal-header">
                <h3 class="dialog-modal-title">${dashIcon('folder', 16)} <span>${isEn ? 'Move to folder' : 'Mover a carpeta'}</span></h3>
                <button type="button" class="modal-close" id="btnCloseMoveFolder">&times;</button>
            </div>
            <div class="dash-move-folder-sub">${safeEscHtml(projName.replace(/_/g, ' '))}</div>
            <div class="dash-move-folder-list" id="moveFolderOptionsList">
                ${options.map(opt => `
                    <button type="button" class="dash-move-folder-opt${opt.path === curFolder ? ' is-current' : ''}" data-folder="${safeEscHtml(opt.path)}">
                        ${dashIcon(opt.path ? 'folder' : 'home', 14)}
                        <span>${safeEscHtml(opt.label)}</span>
                        ${opt.path === curFolder ? `<span class="dash-move-current-badge">${isEn ? 'Current' : 'Actual'}</span>` : ''}
                    </button>
                `).join('')}
            </div>
            <div class="dash-move-folder-create">
                <input type="text" id="inputMoveNewFolder" class="dialog-modal-input" placeholder="${isEn ? 'Or create new folder (e.g. Uni/Math)' : 'O crear nueva carpeta (ej. U/Cálculo)'}" />
                <button type="button" id="btnMoveCreateFolder" class="btn-primary-compact">${isEn ? 'Move' : 'Mover'}</button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);
    const close = () => modal.remove();
    modal.onclick = (e) => { if (e.target === modal) close(); };
    modal.querySelector('#btnCloseMoveFolder').onclick = close;
    modal.querySelectorAll('.dash-move-folder-opt').forEach(btn => {
        btn.onclick = async () => {
            const target = btn.getAttribute('data-folder') || '';
            close();
            await moveProjectToFolder(projName, target);
        };
    });
    const inp = modal.querySelector('#inputMoveNewFolder');
    const doCreateAndMove = async () => {
        const val = normalizeVirtualFolderPath(inp.value || '');
        if (val === null) {
            if (typeof showToast === 'function') {
                showToast(isEn ? 'Invalid folder path' : 'Ruta de carpeta inválida', 'error');
            }
            return;
        }
        if (!val) return;
        close();
        await moveProjectToFolder(projName, val);
    };
    modal.querySelector('#btnMoveCreateFolder').onclick = doCreateAndMove;
    inp.onkeydown = (e) => {
        if (e.key === 'Enter') { e.preventDefault(); doCreateAndMove(); }
        if (e.key === 'Escape') close();
    };
    setTimeout(() => inp.focus(), 40);
}

window.openNewProjectModal = openNewProjectModal;
window.openProjectTagsModal = openProjectTagsModal;
window.closeProjectTagsModal = closeProjectTagsModal;
window.renderProjectTagsModal = renderProjectTagsModal;
window.renderTemplatesModalLists = renderTemplatesModalLists;
window.populateNewProjectTemplates = populateNewProjectTemplates;
window.updateDashboardPreview = updateDashboardPreview;

window.dashboardCachedProjects = dashboardCachedProjects;
window.loadProjects = loadProjects;
window.loadDashboardData = loadDashboardData;
window.renderDashboardProjects = renderDashboardProjects;
window.renderDashboardProjectsGrid = renderDashboardProjectsGrid;
window.createNewProjectPrompt = createNewProjectPrompt;
window.exportProjectZip = exportProjectZip;
window.importProjectZipFile = importProjectZipFile;
window.openTemplatesModal = openTemplatesModal;
window.applyTemplate = applyTemplate;
window.saveAsTemplatePrompt = saveAsTemplatePrompt;
window.initDashboard = initDashboard;
