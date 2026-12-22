<div align="center">

<img src="static/img/logo_128.png" width="96" height="96" alt="NaTexR" />

# NaTex<span style="color:#EF4444;">R</span> — La Evolución

**NaSuite • La evolución de [NaTex Studio](https://github.com/NachoFari/NaTex): LaTeX y Typst nativos en Rust.**

[![Descargar](https://img.shields.io/badge/DESCARGAR-NATEXR--SETUP--V1.0.0.EXE-2ea44f?style=for-the-badge)](https://github.com/NachoFari/NaTexR/releases/latest/download/NaTexR-Setup-v1.0.0.exe)

[![Suite](https://img.shields.io/badge/ecosistema-NaSuite-f3f4f8.svg)](https://github.com/NachoFari)
[![Version](https://img.shields.io/badge/version-v1.0.0-EF4444.svg)](https://github.com/NachoFari/NaTexR/releases)
[![Rust](https://img.shields.io/badge/Rust-native-orange.svg)](https://www.rust-lang.org/)
[![LaTeX](https://img.shields.io/badge/LaTeX-TinyTeX%20%2B%20Tectonic-blue.svg)](https://yihui.org/tinytex/)
[![Typst](https://img.shields.io/badge/Typst-0.15%20Live-239DAD.svg)](https://typst.app/)
[![WebView2](https://img.shields.io/badge/desktop-WebView2%20Nativo-purple.svg)](https://github.com/tauri-apps/wry)
[![Collab](https://img.shields.io/badge/collab-TryCloudflare-brightgreen.svg)](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/)

*El siguiente paso natural de NaTex: descarga, instala en 1 clic y escribe en LaTeX o Typst sin configurar nada.*

</div>

---

## Descarga e Instalación (1 Clic)

### Instalador de Windows (`.exe` — Recomendado)
1. Descarga el instalador oficial: **[NaTexR-Setup-v1.0.0.exe](https://github.com/NachoFari/NaTexR/releases/latest/download/NaTexR-Setup-v1.0.0.exe)**
2. Haz doble clic para instalar *(no requiere permisos de administrador)*.
3. ¡Listo! Crea acceso directo en tu Escritorio y Menú Inicio, incluye **TinyTeX**, **Tectonic**, **Typst 0.15** y **Cloudflared**, y abre **NaTexR** automáticamente al finalizar.

### Compilación desde Código Fuente
> [!NOTE]
> Este repositorio solo contiene lo necesario (código fuente, interfaz y plantillas). Los binarios pesados (`compiler/`, `tools/cloudflared.exe`, `NaTexR.exe`, `WebView2Loader.dll` y el instalador) se distribuyen exclusivamente en **[Releases](https://github.com/NachoFari/NaTexR/releases)**.

1. Clona el repositorio:
   ```bash
   git clone https://github.com/NachoFari/NaTexR.git
   cd NaTexR
   ```
2. Compila el workspace en Rust:
   ```bash
   cargo build --release
   ```
3. Para generar el instalador de 1 clic con Inno Setup 6:
   ```bash
   iscc installer.iss
   ```

---

## NaTex Normal vs NaTexR — ¿Por qué es *la evolución*?

**NaTexR** reescribe el motor de escritorio de [NaTex v1.3.1](https://github.com/NachoFari/NaTex) completamente en **Rust**, añadiendo **Typst** con vista previa en vivo, **TinyTeX** incluido para máxima compatibilidad con Overleaf, ventana nativa **WebView2** y una interfaz renovada manteniendo los **21 temas** y mascotas pixel-art de NaTex.

### Comparativa de Rendimiento (Mediciones Reales)

| Métrica | NaTex Normal (v1.3.1 • Python) | NaTexR v1.0.0 (Rust) | Mejora |
| :--- | :---: | :---: | :---: |
| **RAM privada** | `64.5 MB` (2 procesos) | `3.0 MB` (1 proceso) | **95.3% menos** |
| **Working Set** | `98.8 MB` | `17.05 MB` | **82.7% menos** |
| **CPU (arranque + 50 llamadas API)** | `2.25 s` | `0.328 s` | **85.4% menos** |
| **Arranque hasta HTTP 200** | `2,366 ms` | `2,079 ms` | **12.1% más rápido** |
| **Compilación Typst vs Tectonic** | `3,625 ms` (Tectonic) | `190 ms` (Typst) | **94.8% más rápido** |

*Mediciones reales tomadas en el mismo equipo Windows antes del empaquetado de WebView2.*

### Comparativa de Funciones

| Característica | NaTex Normal (v1.3.1) | NaTexR v1.0.0 (La Evolución) |
| :--- | :---: | :---: |
| **Backend / Servidor** | Python + Flask | **Rust + Axum** (modular en 4 crates) |
| **Ventana de escritorio** | pywebview / navegador externo | **WebView2 nativa** (`tao` + `wry`) con icono embebido |
| **Procesos al cerrar** | Podían quedar en segundo plano | **Windows Job Object** (cierre limpio garantizado) |
| **Motor LaTeX** | Solo Tectonic | **TinyTeX incluido (`pdfLaTeX`, `XeLaTeX`, `LuaLaTeX`) + Tectonic + modo `Auto`** |
| **Motor Typst** | No disponible | **Typst 0.15 incluido + vista previa SVG en vivo (180 ms)** |
| **Salto inverso (PDF/SVG → código)** | SyncTeX básico | **Doble clic en PDF o SVG** con destello de línea |
| **Ventana de vista previa separada** | No disponible | **Sí** (2da ventana nativa sincronizada para 2 monitores) |
| **Resaltado de sintaxis** | Texto plano | **Offline instantáneo** (LaTeX, BibTeX y Typst) con cursor exacto |
| **Iconografía UI** | Emojis | **95 iconos SVG propios** + mascotas pixel-art 32×32 |
| **Menú de Inicio** | Tarjetas simples | **Tabla 70/30 con vista previa PDF al hacer clic y etiquetas persistentes** |
| **Pantalla de inicio** | Animación fija | **Barra de carga real** conectada al arranque |
| **Plantillas integradas** | 10 LaTeX | **10 LaTeX + 11 Typst en español (incl. tutorial interactivo)** |
| **Seguridad Cloudflare** | Básica | **Endurecida** (bloqueo `403` de IA/admin a invitados, `-no-shell-escape`, escritura atómica) |
| **Temas visuales** | 21 temas + partículas | **21 temas + partículas + paleta de sintaxis por tema** |
| **Colaboración P2P, IA, Voz y Mini-Excel** | Incluidos | **Incluidos y optimizados** |

---

## Plantillas Integradas

- **10 plantillas LaTeX:** papers IEEE (1 y 2 columnas), Tesis Universitaria, Informes de Laboratorio, Pósters A0/A3, Presentaciones Beamer 16:9, CV, Exámenes y Cheat Sheets de fórmulas.
- **11 plantillas Typst en español:** incluyendo un **Tutorial Interactivo** con variables `#let` y bucles `for` para recalcular valores y tablas automáticamente.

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
├── installer.iss         # Script de Inno Setup 6 (instalador de 1 clic)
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
