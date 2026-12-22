/* ==========================================================================
   NaTexR Studio — Custom Inline SVG Icon Library
   Cohesive 24×24 stroke icons that inherit currentColor across all 21 themes.
   ========================================================================== */
(function (global) {
    'use strict';

    const NATEX_ICONS = {
        /* Navigation & Workspace */
        home: '<path d="M3 10.5L12 3l9 7.5"/><path d="M5.5 9.5V20a1 1 0 0 0 1 1h4v-5.5a1 1 0 0 1 1-1h1a1 1 0 0 1 1 1V21h4a1 1 0 0 0 1-1V9.5"/>',
        editor: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/><path d="M14.5 5.5l3 3"/>',
        folder: '<path d="M3 7a2 2 0 0 1 2-2h4.2a2 2 0 0 1 1.4.6l1.3 1.3a2 2 0 0 0 1.4.6H19a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
        folderOpen: '<path d="M3 19V7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v2"/><path d="M3 19l2.4-7.2A2 2 0 0 1 7.3 10h13a1.5 1.5 0 0 1 1.4 2l-2 6A2 2 0 0 1 17.8 19H3Z"/>',
        sidebar: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/><path d="M5.5 8.5h1.5M5.5 12h1.5"/>',
        menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',

        /* Files & Documents */
        fileTex: '<path d="M14 2.5H7a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7.5Z"/><path d="M14 2.5V8h5"/><path d="M8.5 13h7M8.5 16.5h4.5"/>',
        fileTyp: '<path d="M14 2.5H7a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7.5Z"/><path d="M14 2.5V8h5"/><path d="M13 10.5l-3.2 4.3h3L11 18.5l4.2-4.7h-3l.8-3.3Z"/>',
        fileBib: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/><path d="M9 7h7M9 11h5"/>',
        fileGeneric: '<path d="M14 2.5H7a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7.5Z"/><path d="M14 2.5V8h5"/>',
        fileText: '<path d="M14 2.5H7a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7.5Z"/><path d="M14 2.5V8h5"/><path d="M8.5 12h7M8.5 15.5h7M8.5 19h3.5"/>',
        book: '<path d="M2 5.5A2.5 2.5 0 0 1 4.5 3H12v18H4.5A2.5 2.5 0 0 1 2 18.5Z"/><path d="M22 5.5A2.5 2.5 0 0 0 19.5 3H12v18h7.5a2.5 2.5 0 0 0 2.5-2.5Z"/>',
        template: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M9 9v12"/>',
        layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12.5 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
        presentation: '<rect x="2.5" y="4" width="19" height="12.5" rx="2"/><path d="M12 16.5V21M8 21h8"/><path d="M7 11.5l2.8-2.8 2.4 2.4L17 6.8"/>',
        graduation: '<path d="m2 9.5 10-5 10 5-10 5-10-5Z"/><path d="M6 11.5v5c0 1.4 2.7 3 6 3s6-1.6 6-3v-5"/><path d="M22 9.5v6"/>',
        briefcase: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/><path d="M3 12.5h18"/>',
        flask: '<path d="M9 3h6M10 3v5.5L4.8 18A2 2 0 0 0 6.5 21h11a2 2 0 0 0 1.7-3L14 8.5V3"/><path d="M7.5 14.5h9"/>',
        megaphone: '<path d="m3 11 13-5v12L3 13v-2Z"/><path d="M16 9a3 3 0 0 1 0 6"/><path d="M6.5 14.2 8 20a1 1 0 0 0 1 .8h1.2a1 1 0 0 0 1-1.2L10 15.2"/>',

        /* Engines */
        latex: '<path d="M4.5 5.5h5M7 5.5V16a2 2 0 0 0 2 2h1.5"/><path d="M13 8.5l6 9M19 8.5l-6 9"/>',
        typst: '<path d="M6.5 5.5h11"/><path d="M12 5.5v13"/><path d="M10.2 18.5h3.6"/><circle cx="17.8" cy="17.8" r="1.4" fill="currentColor" stroke="none"/>',
        bolt: '<path d="M13 2.5L4.5 13.5h6l-1 8L19.5 10.5h-6l-.5-8Z"/>',
        live: '<circle cx="12" cy="12" r="3.2"/><path d="M6.6 17.4a7.6 7.6 0 0 1 0-10.8"/><path d="M17.4 6.6a7.6 7.6 0 0 1 0 10.8"/><path d="M3.8 20.2a11.6 11.6 0 0 1 0-16.4"/><path d="M20.2 3.8a11.6 11.6 0 0 1 0 16.4"/>',
        compile: '<path d="M13 2.5L4.5 13.5h6l-1 8L19.5 10.5h-6l-.5-8Z"/>',
        code: '<path d="m8.5 7-5 5 5 5"/><path d="m15.5 7 5 5-5 5"/><path d="m13.5 5-3 14"/>',

        /* Editing, Math & Tables */
        eye: '<path d="M2.2 12s3.7-6.5 9.8-6.5S21.8 12 21.8 12s-3.7 6.5-9.8 6.5S2.2 12 2.2 12Z"/><circle cx="12" cy="12" r="2.8"/>',
        insert: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M12 8v8M8 12h8"/>',
        math: '<path d="M18 5H7l6.5 7L7 19h11"/><path d="M18 5v2M18 17v2"/>',
        sigma: '<path d="M18 5H6l6.5 7L6 19h12"/>',
        table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9.5h18M3 14.5h18M9.5 4v16M14.5 4v16"/>',
        matrix: '<path d="M7 4H4.5v16H7"/><path d="M17 4h2.5v16H17"/><circle cx="9.5" cy="9" r="1" fill="currentColor" stroke="none"/><circle cx="14.5" cy="9" r="1" fill="currentColor" stroke="none"/><circle cx="9.5" cy="15" r="1" fill="currentColor" stroke="none"/><circle cx="14.5" cy="15" r="1" fill="currentColor" stroke="none"/>',
        chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
        atom: '<circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none"/><ellipse cx="12" cy="12" rx="9" ry="3.8"/><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(120 12 12)"/>',
        eraser: '<path d="m7 21-4.3-4.3a2 2 0 0 1 0-2.8L13.6 3a2 2 0 0 1 2.8 0l4.9 4.9a2 2 0 0 1 0 2.8L11.5 21Z"/><path d="M22 21H7"/><path d="m6.5 11.5 6 6"/>',
        undo: '<path d="M3 7v6h6"/><path d="M3 13a9 9 0 0 1 15.4-6.4L21 9"/>',
        redo: '<path d="M21 7v6h-6"/><path d="M21 13a9 9 0 0 0-15.4-6.4L3 9"/>',

        /* Media & Devices */
        mic: '<rect x="9" y="2.5" width="6" height="11" rx="3"/><path d="M5.5 10.5a6.5 6.5 0 0 0 13 0"/><path d="M12 17v4.5M8.5 21.5h7"/>',
        image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.8" cy="9.2" r="1.8"/><path d="m21 16-4.8-4.8a1.5 1.5 0 0 0-2.1 0L6 19.3"/>',
        camera: '<path d="M14.5 4h-5L7.5 6.5H4a2 2 0 0 0-2 2V18a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8.5a2 2 0 0 0-2-2h-3.5L14.5 4Z"/><circle cx="12" cy="13" r="3.5"/>',
        smartphone: '<rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M10.5 18.5h3"/>',
        monitor: '<rect x="2.5" y="3.5" width="19" height="13" rx="2"/><path d="M8 20.5h8M12 16.5v4"/>',
        wifi: '<path d="M2 8.8a15.5 15.5 0 0 1 20 0"/><path d="M5.5 12.5a10.5 10.5 0 0 1 13 0"/><path d="M9 16a5.5 5.5 0 0 1 6 0"/><circle cx="12" cy="19.2" r="1" fill="currentColor" stroke="none"/>',
        wifiOff: '<path d="M2 2l20 20"/><path d="M8.5 16.4a5 5 0 0 1 7 0"/><path d="M5 12.8a10 10 0 0 1 5.2-2.6"/><path d="M16.7 11a10 10 0 0 1 2.3 1.8"/><path d="M2 8.8a15 15 0 0 1 4.2-2.6"/><path d="M10.7 5a15 15 0 0 1 11.3 3.8"/><circle cx="12" cy="19.2" r="1" fill="currentColor" stroke="none"/>',
        globe: '<circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19"/><path d="M12 2.5a14.5 14.5 0 0 1 0 19"/><path d="M12 2.5a14.5 14.5 0 0 0 0 19"/>',

        /* Actions & Files Transfer */
        refresh: '<path d="M20.5 11.5A8.5 8.5 0 1 1 18 5.5L20.5 8"/><path d="M20.5 3.5V8H16"/>',
        sync: '<path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 21v-5h5"/>',
        download: '<path d="M12 3v12.5"/><path d="m7.5 11 4.5 4.5 4.5-4.5"/><path d="M4 18.5v1A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5v-1"/>',
        upload: '<path d="M12 16V3.5"/><path d="m7.5 8 4.5-4.5L16.5 8"/><path d="M4 18.5v1A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5v-1"/>',
        external: '<path d="M14.5 3.5h6v6"/><path d="M10.5 13.5l10-10"/><path d="M19 13.5v5a2 2 0 0 1-2 2H5.5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"/>',
        zip: '<path d="M20 7.5v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-11"/><path d="M2.5 4.5h19a1 1 0 0 1 1 1v1a1 1 0 0 1-1 1h-19a1 1 0 0 1-1-1v-1a1 1 0 0 1 1-1Z"/><path d="M10 12h4"/><path d="M12 7.5v1.8"/>',
        save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><path d="M17 21v-7.5H7V21"/><path d="M7 3v5h8"/>',
        copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
        edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
        trash: '<path d="M3.5 6.5h17"/><path d="M8.5 6.5V4.5a1.5 1.5 0 0 1 1.5-1.5h4a1.5 1.5 0 0 1 1.5 1.5v2"/><path d="M6 6.5l1 13a2 2 0 0 0 2 1.8h6a2 2 0 0 0 2-1.8l1-13"/><path d="M10 11v6M14 11v6"/>',
        plus: '<path d="M12 5v14M5 12h14"/>',
        close: '<path d="M18 6 6 18M6 6l12 12"/>',
        search: '<circle cx="11" cy="11" r="7.2"/><path d="m20.5 20.5-4.3-4.3"/>',
        zoomIn: '<circle cx="11" cy="11" r="7.2"/><path d="m20.5 20.5-4.3-4.3"/><path d="M11 8v6M8 11h6"/>',
        zoomOut: '<circle cx="11" cy="11" r="7.2"/><path d="m20.5 20.5-4.3-4.3"/><path d="M8 11h6"/>',
        tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z"/><circle cx="7.8" cy="7.8" r="1.4" fill="currentColor" stroke="none"/>',
        pin: '<path d="M12 21.5s7-5.8 7-11.2a7 7 0 1 0-14 0c0 5.4 7 11.2 7 11.2Z"/><circle cx="12" cy="10.2" r="2.6"/>',
        target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/>',
        link: '<path d="M10 13.5a4.5 4.5 0 0 0 6.4 0l2.8-2.8a4.5 4.5 0 0 0-6.4-6.4L11.2 6"/><path d="M14 10.5a4.5 4.5 0 0 0-6.4 0l-2.8 2.8a4.5 4.5 0 0 0 6.4 6.4L12.8 18"/>',
        history: '<path d="M3 12a9 9 0 1 0 2.6-6.4L3 8"/><path d="M3 3.5V8h4.5"/><path d="M12 7.5V12l3 2"/>',
        clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',

        /* Navigation Arrows & Chevrons */
        chevronUp: '<path d="m18 15-6-6-6 6"/>',
        chevronDown: '<path d="m6 9 6 6 6-6"/>',
        chevronLeft: '<path d="m15 18-6-6 6-6"/>',
        chevronRight: '<path d="m9 18 6-6-6-6"/>',
        arrowRight: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
        arrowUp: '<path d="M12 19V5"/><path d="m6 11 6-6 6 6"/>',
        arrowDown: '<path d="M12 5v14"/><path d="m6 13 6 6 6-6"/>',

        /* Status & Feedback */
        check: '<path d="m4.5 12.5 5 5 10-10"/>',
        checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8.5 12.3 2.5 2.5 4.8-5"/>',
        warning: '<path d="M10.3 3.9 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4.5"/><circle cx="12" cy="17.2" r="0.9" fill="currentColor" stroke="none"/>',
        error: '<circle cx="12" cy="12" r="9"/><path d="m15 9-6 6M9 9l6 6"/>',
        info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r="0.9" fill="currentColor" stroke="none"/>',
        lock: '<rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 1 1 8 0v3"/>',
        loader: '<path d="M12 2.5a9.5 9.5 0 0 1 9.5 9.5"/>',
        hourglass: '<path d="M6 3h12M6 21h12"/><path d="M7.5 3c0 4.5 4.5 6 4.5 9s-4.5 4.5-4.5 9"/><path d="M16.5 3c0 4.5-4.5 6-4.5 9s4.5 4.5 4.5 9"/>',
        star: '<path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1L12 16.9 6.6 19.8l1-6.1-4.4-4.3 6.1-.9Z"/>',

        /* Settings, Themes & AI */
        settings: '<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3h.1a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8v.1a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1Z"/>',
        key: '<circle cx="8" cy="14" r="4.5"/><path d="m11.3 10.7 8.2-8.2"/><path d="m16.5 5.5 2.5 2.5M14 8l2 2"/>',
        moon: '<path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z"/>',
        sun: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"/>',
        contrast: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18Z" fill="currentColor" stroke="none"/>',
        palette: '<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.8 1.8-1.8 0-.5-.2-.9-.5-1.3-.3-.3-.5-.8-.5-1.3a1.8 1.8 0 0 1 1.8-1.8h2.1A4.3 4.3 0 0 0 21 10.5C21 6.3 17 3 12 3Z"/><circle cx="7.8" cy="10.2" r="1.1" fill="currentColor" stroke="none"/><circle cx="11.2" cy="7.2" r="1.1" fill="currentColor" stroke="none"/><circle cx="15.5" cy="8.2" r="1.1" fill="currentColor" stroke="none"/>',
        sparkles: '<path d="M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6Z"/><path d="M19 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8Z"/><path d="M5 14l.6 1.6 1.6.6-1.6.6L5 18.4l-.6-1.6L2.8 16.2l1.6-.6Z"/>',
        bot: '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 8V4"/><circle cx="12" cy="3.2" r="1.2"/><circle cx="9" cy="13.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="13.5" r="1.2" fill="currentColor" stroke="none"/><path d="M9.5 17h5"/>',
        rocket: '<path d="M4.5 16.5c-1.5 1.3-2 4.5-2 4.5s3.2-.5 4.5-2c.7-.8.7-2 0-2.7a1.9 1.9 0 0 0-2.5.2Z"/><path d="M12 15l-3-3c1-4.8 5.2-8.4 10-9-.6 4.8-4.2 9-9 10Z"/><path d="M9 12l-3.8-.8c-.5-.1-.7-.7-.3-1.1L8.5 7"/><path d="M12 15l.8 3.8c.1.5.7.7 1.1.3L17 15.5"/>',
        leaf: '<path d="M20 4c-6 0-11 2.2-13.5 6.8A8 8 0 0 0 6 18c2.6 1.2 6.2 1.2 9.2-.8C18.8 14.8 20.5 9.5 20 4Z"/><path d="M5 19c3-4 7-7.5 12-10"/>',
        bulb: '<path d="M9.5 18h5M10.2 21h3.6"/><path d="M12 3a6 6 0 0 0-3.8 10.6c.7.6 1.3 1.5 1.3 2.4h5c0-.9.6-1.8 1.3-2.4A6 6 0 0 0 12 3Z"/>',
        clipboard: '<rect x="5" y="4.5" width="14" height="16.5" rx="2"/><path d="M9 4.5V3.2A1.2 1.2 0 0 1 10.2 2h3.6A1.2 1.2 0 0 1 15 3.2v1.3"/><path d="M8.5 10.5h7M8.5 14h7M8.5 17.5h4.5"/>',
        type: '<path d="M5 6.5V4.5h14v2"/><path d="M12 4.5v15"/><path d="M9 19.5h6"/>',
        wrap: '<path d="M3.5 6h17"/><path d="M3.5 12h13a3 3 0 1 1 0 6h-3.5"/><path d="m15 16-2 2 2 2"/><path d="M3.5 18H9"/>'
    };

    /**
     * Returns an inline SVG markup string for a given icon name.
     * Inherits currentColor so it adapts seamlessly across all 21 NaTex themes.
     */
    function natexIcon(name, size, cls) {
        const key = (name && NATEX_ICONS[name]) ? name : 'fileGeneric';
        const px = (typeof size === 'number' && size > 0) ? size : (parseInt(size, 10) || 15);
        const extra = cls ? ' ' + String(cls).trim() : '';
        const safeName = String(key).replace(/[^a-zA-Z0-9_-]/g, '');
        return `<svg class="nx-icon nx-icon-${safeName}${extra}" width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${NATEX_ICONS[key]}</svg>`;
    }

    /**
     * Hydrates all <span data-icon="name" data-icon-size="15" data-icon-class="..."></span>
     * placeholders inside the given DOM root.
     */
    function hydrateIcons(root) {
        const scope = root || document;
        if (!scope || typeof scope.querySelectorAll !== 'function') return;
        const nodes = scope.querySelectorAll('[data-icon]');
        nodes.forEach((el) => {
            const name = el.getAttribute('data-icon');
            if (!name || !NATEX_ICONS[name]) return;
            const sizeAttr = el.getAttribute('data-icon-size');
            const clsAttr = el.getAttribute('data-icon-class') || '';
            const size = sizeAttr ? parseInt(sizeAttr, 10) || 15 : 15;
            el.innerHTML = natexIcon(name, size, clsAttr);
            el.classList.add('nx-icon-slot');
        });
    }

    global.NATEX_ICONS = NATEX_ICONS;
    global.natexIcon = natexIcon;
    global.hydrateIcons = hydrateIcons;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => hydrateIcons(document));
    } else {
        hydrateIcons(document);
    }
})(window);
