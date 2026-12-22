<div align="center">

<img src="static/img/logo_128.png" width="96" height="96" alt="NaTexR" />

# NaTex<span style="color:#EF4444;">R</span> — La Evolución

**NaSuite • La evolución de [NaTex Studio](https://github.com/NachoFari/NaTex): LaTeX y Typst nativos en Rust.**

[![Suite](https://img.shields.io/badge/ecosistema-NaSuite-f3f4f8.svg)](https://github.com/NachoFari)
[![Version](https://img.shields.io/badge/version-v1.0.0-EF4444.svg)](https://github.com/NachoFari/NaTexR/releases)
[![Rust](https://img.shields.io/badge/Rust-native-orange.svg)](https://www.rust-lang.org/)
[![LaTeX](https://img.shields.io/badge/LaTeX-TinyTeX%20%2B%20Tectonic-blue.svg)](https://yihui.org/tinytex/)
[![Typst](https://img.shields.io/badge/Typst-0.15%20Live-239DAD.svg)](https://typst.app/)
[![WebView2](https://img.shields.io/badge/desktop-WebView2%20Nativo-purple.svg)](https://github.com/tauri-apps/wry)
[![Collab](https://img.shields.io/badge/collab-TryCloudflare-brightgreen.svg)](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/)

*El siguiente paso natural de NaTex: más rápido, mucho más liviano, con ventana nativa en Rust, soporte dual LaTeX + Typst y compatibilidad real con Overleaf.*

</div>

---

## ¿Por qué NaTexR es *la evolución*?

**NaTexR** reescribe el motor de escritorio de [NaTex v1.3.1](https://github.com/NachoFari/NaTex) (Python + pywebview) completamente en **Rust**, añadiendo un motor **Typst** con vista previa en vivo, **TinyTeX** integrado para máxima compatibilidad con Overleaf y una interfaz rediseñada desde cero manteniendo los **21 temas** y mascotas pixel-art de NaTex.

### Comparativa Real (NaTex v1.3.1 vs NaTexR)

| Métrica | NaTex v1.3.1 (Python) | NaTexR (Rust) | Mejora |
| :--- | :---: | :---: | :---: |
| **RAM privada** | `64.5 MB` (2 procesos) | `3.0 MB` (1 proceso) | **95.3% menos** |
| **Working Set** | `98.8 MB` | `17.05 MB` | **82.7% menos** |
| **CPU (arranque + 50 llamadas API)** | `2.25 s` | `0.328 s` | **85.4% menos** |
| **Arranque hasta HTTP 200** | `2,366 ms` | `2,079 ms` | **12.1% más rápido** |
| **Compilación Typst vs Tectonic** | `3,625 ms` (Tectonic) | `190 ms` (Typst) | **94.8% más rápido** |

*Mediciones reales tomadas en el mismo equipo Windows antes del empaquetado de WebView2.*

---

## Novedades de NaTexR V1 (La Evolución)

### Arquitectura Nativa en Rust
- **Workspace modular:** `natex-core`, `natex-latex`, `natex-typst` y `natex-server` (Axum).
- **Ventana de escritorio propia (WebView2 vía `tao` + `wry`):** ya no abre pestañas externas del navegador ni sufre cierres tipo `RESULT_CODE_KILLED`.
- **Cierre limpio sin procesos fantasma:** usa Windows **Job Object** (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`) para finalizar automáticamente cualquier subproceso (como túneles de Cloudflare) al cerrar la app.
- **Icono nativo embebido (`natex.ico`)** en ejecutable, barra de título y barra de tareas.
- **Ventana de vista previa independiente:** botón para separar el visor PDF/SVG en una segunda ventana nativa (ideal para 2 monitores), sincronizada en tiempo real.

### Soporte Dual: LaTeX + Typst
- **Selector de motor en el mismo entorno:** trabaja proyectos **LaTeX** y **Typst** desde el mismo estudio.
- **5 motores listos para usar:**
  - `Auto` (elige inteligentemente según el documento)
  - `Tectonic` (incluido, rápido y descarga paquetes automáticamente)
  - `pdfLaTeX`, `XeLaTeX` y `LuaLaTeX` vía **TinyTeX** incluido por defecto (máxima compatibilidad con paquetes e Overleaf)
  - `Typst 0.15` (ultra rápido)
- **Vista previa en vivo para Typst (SVG):** compilación reactiva con doble búfer (`180 ms`), zoom con `Ctrl + rueda` (50%–250%) y render fluido similar al editor web oficial de Typst.
- **Salto inverso (doble clic en PDF/SVG → código):** haz doble clic en cualquier parte de la vista previa para ir a la línea exacta del código con destello de resaltado.

### Interfaz Evolucionada (Sin Emojis Genéricos)
- **Pantalla de Inicio compacta (70/30):** tabla estilo Overleaf Pro con búsqueda, filtro por motor (`Todos` / `LaTeX` / `Typst`), filtro por estado de PDF, **etiquetas personalizadas persistentes** y vista previa del PDF al hacer un clic en el costado derecho.
- **Editor con resaltado de sintaxis offline:** coloreado instantáneo en una sola pasada para **LaTeX**, **BibTeX** y **Typst**, resaltado de línea activa, numeración sincronizada con ajuste de línea (`Alt + Z`) y alineación exacta del cursor.
- **95 iconos SVG diseñados desde cero** para toda la interfaz (manteniendo las mascotas pixel-art de 32×32).
- **21 temas completos** (17 oscuros + 4 claros) con efectos ambientales detrás del texto y paleta de sintaxis adaptada a cada tema.
- **Pantalla de carga real:** barra de progreso conectada a las etapas reales de arranque (configuración, proyectos, motores LaTeX/Typst y fuentes).

### Seguridad Reforzada en Colaboración Cloudflare
- **Aislamiento real para invitados:** bloqueo (`403`) en endpoints administrativos y de IA (`/api/gemini`, `/api/ai/chat`) y ocultamiento de IP local / estado de API keys.
- **Compilación segura:** `-no-shell-escape` forzado para sesiones de invitados.
- **Escrituras atómicas** (`config.json.bak`) y validación estricta contra *path traversal* (`400`).

---

## Plantillas Integradas

- **10 plantillas LaTeX:** papers IEEE (1 y 2 columnas), Tesis Universitaria, Informes de Laboratorio, Pósters A0/A3, Presentaciones Beamer 16:9, CV, Exámenes y Cheat Sheets de fórmulas.
- **11 plantillas Typst en español:** incluyendo un **Tutorial Interactivo** que muestra cómo programar variables (`#let x = 2`) y bucles `for` para recalcular valores y tablas automáticamente.

---

## Funcionalidades Principales

### 1. 100% Locales (Sin conexión ni claves de IA)
- **Compilación local instantánea** con TinyTeX, Tectonic y Typst.
- **Constructor y Teclado Matemático Científico (`Alt + M`)** con vista previa en vivo KaTeX.
- **Editor Visual de Tablas (Mini-Excel)** compatible con copiar/pegar desde Excel / Google Sheets (`Ctrl + V`).
- **Galería de Imágenes y Recursos** con inserción rápida de figuras y renombrado sincronizado.
- **Buscador y Reemplazo (`Ctrl + F` / `Ctrl + H`)** y autocompletado inteligente (`\begin`, `\cite`, `\ref`, comandos).
- **Historial Local de Versiones (Snapshots)** en cada compilación.
- **Importación y exportación `.zip`** compatible con Overleaf.
- **Colaboración P2P en tiempo real** vía túneles efímeros TryCloudflare + código QR.

### 2. Potenciadas por Inteligencia Artificial (Multi-Proveedor)
- **Copiloto Académico Universal:** compatible con Gemini, OpenAI, Claude, NVIDIA y modelos locales (Ollama).
- **Dictáfono Inteligente (Móvil / QR):** transcripción y generación de notas/ecuaciones desde voz.

---

## Compilación desde Código Fuente

> [!NOTE]
> Por tamaño, los binarios empaquetados (`compiler/` con TinyTeX/Tectonic/Typst, `tools/cloudflared.exe`, `NaTexR-v2.exe` y `WebView2Loader.dll`) están excluidos de Git (ver `.gitignore`). Colócalos junto al ejecutable o descárgalos desde los [Releases](https://github.com/NachoFari/NaTexR/releases).

1. Clona el repositorio:
   ```bash
   git clone https://github.com/NachoFari/NaTexR.git
   cd NaTexR
   ```
2. Compila el workspace en Rust:
   ```bash
   cargo build --release
   ```
3. Copia `WebView2Loader.dll` junto a `NaTexR-v2.exe` (junto con `static/`, `templates/`, `templates_typst/`, `compiler/` y `tools/`) y ejecútalo.

---

## Atajos de Teclado

| Atajo | Acción |
| :--- | :--- |
| `Ctrl + S` / `F5` | **Compilar Documento** y guardar Snapshot en el historial |
| `Ctrl + F` | Abrir **Buscador** en el editor |
| `Ctrl + H` | Abrir **Buscar y Reemplazar** en el editor |
| `Ctrl + /` | **Comentar / Descomentar** líneas (`%` en LaTeX, `//` en Typst) |
| `Alt + Z` | Activar / desactivar **ajuste de línea (Word Wrap)** |
| `Alt + M` | Abrir el **Constructor de Ecuaciones Matemáticas** |
| `Ctrl + Rueda` | Hacer **zoom** en el visor PDF / Typst en vivo |
| `Doble clic` *(en PDF/SVG)* | **Salto inverso** hacia la línea correspondiente del código |
| `{` *(con texto seleccionado)* | Envolver selección automáticamente entre llaves `{...}` |
| `Tab` | Indentar 4 espacios o aceptar sugerencia de autocompletado |

---

## Estructura del Repositorio

```text
NaTexR/
├── crates/
│   ├── natex-core/       # Proyectos, etiquetas, config atómica, snapshots e import/export ZIP
│   ├── natex-latex/      # TinyTeX (pdfLaTeX/XeLaTeX/LuaLaTeX), Tectonic y SyncTeX
│   ├── natex-typst/      # Motor Typst (PDF + vista previa SVG en vivo)
│   └── natex-server/     # Servidor Axum, Job Object y ventana nativa WebView2 (tao + wry)
├── static/               # Frontend (HTML, CSS, JS, 95 iconos SVG, resaltador offline, KaTeX, PDF.js)
├── templates/            # Plantillas académicas LaTeX
├── templates_typst/      # Plantillas académicas Typst (incl. tutorial interactivo)
├── natex.ico             # Icono oficial de NaTexR
├── Cargo.toml
├── LICENSE
└── README.md
```

---

<div align="center">
Desarrollado con ❤️ por <b>NachoFari</b> — <b>NaTexR</b> (La Evolución de NaTex)
</div>

---

## Licencia

Este proyecto está licenciado bajo la **GNU General Public License v3.0 (GPLv3)**. Consulta el archivo [LICENSE](LICENSE) para más información.
