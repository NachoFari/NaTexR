<div align="center">

<img src="static/img/logo_128.png" width="96" height="96" alt="NaTexR" />

# NaTex<span style="color:#EF4444;">R</span> — La Evolución

**NaSuite • La evolución de [NaTex Studio](https://github.com/NachoFari/NaTex): LaTeX y Typst nativos en Rust.**

[![Descargar](https://img.shields.io/badge/DESCARGAR-NATEXR--SETUP--V1.2.0.EXE-2ea44f?style=for-the-badge)](https://github.com/NachoFari/NaTexR/releases/latest/download/NaTexR-Setup-v1.2.0.exe)

[![Suite](https://img.shields.io/badge/ecosistema-NaSuite-f3f4f8.svg)](https://github.com/NachoFari)
[![Version](https://img.shields.io/badge/version-v1.2.0-EF4444.svg)](https://github.com/NachoFari/NaTexR/releases)
[![Rust](https://img.shields.io/badge/Rust-native-orange.svg)](https://www.rust-lang.org/)
[![LaTeX](https://img.shields.io/badge/LaTeX-TinyTeX%20%2B%20Tectonic-blue.svg)](https://yihui.org/tinytex/)
[![Typst](https://img.shields.io/badge/Typst-0.15%20Live-239DAD.svg)](https://typst.app/)
[![WebView2](https://img.shields.io/badge/desktop-WebView2%20Nativo-purple.svg)](https://github.com/tauri-apps/wry)
[![Collab](https://img.shields.io/badge/collab-TryCloudflare-brightgreen.svg)](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/)

*El siguiente paso natural de NaTex: descarga, instala en 1 clic y escribe en LaTeX o Typst sin configurar nada.*

</div>

---

## Galería

| Inicio (Tema Zorro Clásico — Oscuro) | Inicio (Tema Flor de Cerezo — Claro) |
| :---: | :---: |
| [![Inicio Fox](docs/screenshots/home_fox.png)](docs/screenshots/home_fox.png) | [![Inicio Sakura](docs/screenshots/home_sakura.png)](docs/screenshots/home_sakura.png) |

| Editor LaTeX + Esquema Multi-Archivo | Editor Typst en Vivo (SVG) |
| :---: | :---: |
| [![Editor LaTeX](docs/screenshots/editor_latex.png)](docs/screenshots/editor_latex.png) | [![Editor Typst](docs/screenshots/editor_typst.png)](docs/screenshots/editor_typst.png) |

<div align="center">

[![Ajustes: Funciones & Atajos](docs/screenshots/settings_features.png)](docs/screenshots/settings_features.png)

*Panel **Funciones & Atajos**: activa o desactiva cada herramienta y personaliza combinaciones de teclas.*

</div>

---

## Descarga e Instalación (1 Clic)

### Instalador de Windows (`.exe` — Recomendado)
1. Descarga el instalador oficial: **[NaTexR-Setup-v1.2.0.exe](https://github.com/NachoFari/NaTexR/releases/latest/download/NaTexR-Setup-v1.2.0.exe)**
2. Haz doble clic para instalar *(no requiere permisos de administrador)*.
3. ¡Listo! Crea acceso directo en tu Escritorio y Menú Inicio, incluye **TinyTeX**, **Tectonic**, **Typst 0.15** y **Cloudflared**, los **4 tutoriales bilingües** y abre **NaTexR** automáticamente al finalizar.

### Peso Real
- **Descarga del instalador:** `~220 MB` *(compresión LZMA2)*
- **Instalado en disco:** `~688 MB` *(la app en sí + interfaz + tutoriales son solo **~23 MB**; el resto son los compiladores `TinyTeX`, `Tectonic`, `Typst` y `Cloudflared` listos sin configurar nada)*

### Compilación desde Código Fuente
> [!NOTE]
> Este repositorio solo contiene lo necesario (código fuente, interfaz, capturas y plantillas). Los binarios pesados (`compiler/`, `tools/cloudflared.exe`, `NaTexR.exe`, `WebView2Loader.dll` y el instalador) se distribuyen exclusivamente en **[Releases](https://github.com/NachoFari/NaTexR/releases)**.

```bash
git clone https://github.com/NachoFari/NaTexR.git
cd NaTexR
cargo build --release
iscc installer.iss   # opcional: genera el instalador de 1 clic con Inno Setup 6
```

---

## NaTex Normal vs NaTexR — ¿Por qué es *la evolución*?

### Comparativa de Rendimiento (Mediciones Reales)

| Métrica | NaTex Normal (v1.3.1 • Python) | NaTexR (Rust) | Mejora |
| :--- | :---: | :---: | :---: |
| **RAM privada** *(backend)* | `64.5 MB` (2 procesos) | **`3.0 MB`** (1 proceso) | **95.3% menos** |
| **Working Set** *(backend)* | `98.8 MB` | **`17.05 MB`** | **82.7% menos** |
| **CPU (arranque + 50 llamadas API)** | `2.25 s` | **`0.328 s`** | **85.4% menos** |
| **Arranque hasta HTTP 200** | `2,366 ms` | **`2,079 ms`** | **12.1% más rápido** |
| **Compilación Typst vs Tectonic** | `3,625 ms` (Tectonic) | **`190 ms`** (Typst) | **94.8% más rápido** |

*Mediciones reales tomadas en el mismo equipo Windows antes del empaquetado de WebView2.*

### Comparativa de Funciones

| Característica | NaTex Normal (v1.3.1) | NaTexR v1.2.0 (La Evolución) |
| :--- | :---: | :---: |
| **Backend / Servidor** | Python + Flask | **Rust + Axum** (modular en 4 crates) |
| **Ventana de escritorio** | pywebview / navegador externo | **WebView2 nativa** (`tao` + `wry`) con icono embebido |
| **Procesos al cerrar** | Podían quedar en segundo plano | **Windows Job Object** (cierre limpio garantizado) |
| **Motor LaTeX** | Solo Tectonic | **TinyTeX incluido (`pdfLaTeX`, `XeLaTeX`, `LuaLaTeX`) + Tectonic + `Auto` con respaldo multi-motor y caché** |
| **Compatibilidad Overleaf** | Básica | **`tlmgr install` automático + `bibtex`/`biber` + multi-pasada** *(desactivable en Ajustes)* |
| **Motor Typst** | No disponible | **Typst 0.15 incluido + vista previa SVG en vivo (`180 ms`)** |
| **Esquema (Outline)** | Solo archivo actual (LaTeX) | **Multi-archivo (`#include` / `\input`) para LaTeX y Typst** |
| **Búsqueda y Paleta** | Buscar en archivo | **Búsqueda global (`Ctrl+Shift+F`) + Paleta de comandos (`Ctrl+K`)** |
| **Editor Pro** | Texto plano | **Resaltado offline, subrayado rojo de errores, snippets, auto-cierre (`$, (), [], {}`), autocompletado LaTeX/Typst y `Ctrl+V` imágenes** |
| **Historial de versiones** | Snapshots | **Snapshots + comparador Diff visual (`+`/`-`)** |
| **Auto-actualizador** | Solo Git | **Descarga e instala `.exe` desde GitHub sin Git + pop-ups de novedades** |
| **Menús y UI** | Emojis + menú nativo WebView2 | **95 iconos SVG propios + menú contextual NaTexR en toda la app + ES/EN completo** |
| **Inicio** | Tarjetas simples | **Tabla 70/30 con preview PDF *sticky*, etiquetas persistentes y menú clic derecho** |
| **Tutoriales incluidos** | 10 plantillas LaTeX | **4 tutoriales multi-archivo con imágenes (LaTeX ES/EN y Typst ES/EN) + 20 plantillas** |
| **Seguridad Cloudflare** | Básica | **Endurecida** (bloqueo `403` de IA/admin a invitados, `-no-shell-escape`, escritura atómica) |

---

## Novedades de `v1.2.0`

- **Seguridad integral (auditoría completa corregida):**
  - Servidor enlazado exclusivamente a `127.0.0.1` con token de sesión `HttpOnly; SameSite=Strict`.
  - API keys cifradas en disco con **Windows DPAPI** y enmascaradas en `GET /api/config`.
  - Auto-updater endurecido con allowlist HTTPS de GitHub, redirecciones restringidas y verificación **SHA-256** (`SHA256SUMS.txt` / digest).
  - Vistas previas SVG de Typst aisladas vía `<img src="blob:...">`, cabeceras `nosniff`/CSP/sandbox en recursos y `-shell-escape` desactivado por defecto.
  - Protección contra zip bombs, symlinks/junctions, inyección de argumentos (`-` inicial), SSRF y acceso de invitados a `/api/voice/process`.
- **Carpetas y subcarpetas en Inicio:** organiza tus proyectos con drag-and-drop, breadcrumbs, menú de clic derecho, etiquetas colapsables, paginador multi-página con zoom y navegación por teclado (`↑/↓/Enter/F2/Del`).
- **Compilación y Outline más sólidos:** eliminada la condición de carrera en vistas previas paralelas de Typst, detección exacta de `error_line` en Tectonic y Outline sin encabezados fantasma (`\verb`/verbatim).
- **Editor y temas pulidos:** `Ctrl+Z` intacto al expandir snippets/auto-cierre, menú contextual unificado en el sidebar con atajos dinámicos, autocompletado multi-archivo (`\label`/`\bibitem`/`<label>`), Diff por hunks (±3 líneas), contador de palabras Typst, pill de diagnósticos, resaltado `Ctrl+F`, dirty dot `•` y clic central en pestañas, y contraste **WCAG AA** (`--accent-text`) en temas claros (`sakura`, `rabbit`, `unicorn`).
- **Versión estandarizada:** `NaTexR v1.2.0` en cabecera, splash, ventana nativa, ajustes, instalador y Cargo workspace.

### Anteriormente en `v1.1.0`

- **Compatibilidad Overleaf reforzada:** `tlmgr install` automático para paquetes `.sty`/`.cls`/`.def` faltantes, `bibtex`/`biber` + pasadas múltiples automáticas y modo `Auto` con respaldo rápido multi-motor y caché por proyecto.
- **Auto-updater real sin Git:** descarga e instala `NaTexR-Setup-*.exe` desde GitHub Releases con barra de progreso, pop-up *"Nueva actualización disponible"* y pop-up *"Esto es lo nuevo"*.
- **Editor Pro configurable en Ajustes → *Funciones & Atajos*:**
  - Autocompletado mejorado para LaTeX y nuevo para Typst (`#`, `@`, matemáticas).
  - Subrayado rojo ondulado en errores sin desfase del cursor.
  - Snippets con `Tab` y auto-cierre (`$`, `()`, `[]`, `{}`, `"`).
  - Pegar capturas directo con `Ctrl + V` (`img/captura_...png`).
  - Búsqueda global en todo el proyecto (`Ctrl + Shift + F`).
  - Paleta de comandos (`Ctrl + K`).
  - **Atajos de teclado personalizados** con detección de conflictos.
- **Esquema multi-archivo** para LaTeX (`\input`/`\include`) y Typst (`#include`).
- **Comparador Diff visual** en el modal de Historial de Versiones.
- **Vista previa *sticky* en Inicio** + **menú de clic derecho propio de NaTexR** en toda la aplicación (eliminando el menú nativo de WebView2).
- **4 tutoriales completos bilingües** (LaTeX ES/EN y Typst ES/EN) con gráficos/diagramas PNG integrados.
- **Traducciones ES/EN completas** (`465` claves sincronizadas sin faltantes).

---

## Atajos de Teclado (Personalizables en Ajustes)

| Atajo | Acción |
| :--- | :--- |
| `Ctrl + S` / `F5` | **Compilar Documento** y guardar Snapshot |
| `Ctrl + K` | Abrir **Paleta de Comandos** |
| `Ctrl + Shift + F` | **Búsqueda global** en todo el proyecto |
| `Ctrl + F` / `Ctrl + H` | **Buscar / Reemplazar** en el archivo actual |
| `Ctrl + Espacio` | Abrir **Autocompletado** |
| `Ctrl + V` *(con imagen)* | Pegar captura directo en `img/` e insertarla |
| `Ctrl + /` | **Comentar / Descomentar** (`%` LaTeX / `//` Typst) |
| `Alt + Z` | Activar / desactivar **ajuste de línea (Word Wrap)** |
| `Alt + M` / `Alt + T` | **Constructor Matemático** / **Editor Visual de Tablas** |
| `Ctrl + Rueda` | **Zoom** en el visor PDF / Typst en vivo |
| `Doble clic` *(en PDF/SVG)* | **Salto inverso** a la línea del código |

---

<div align="center">
Desarrollado con ❤️ por <b>NachoFari</b> — <b>NaTexR</b> (La Evolución de NaTex)
</div>

---

## Licencia

Este proyecto está licenciado bajo la **GNU General Public License v3.0 (GPLv3)**. Consulta el archivo [LICENSE](LICENSE) para más información.
