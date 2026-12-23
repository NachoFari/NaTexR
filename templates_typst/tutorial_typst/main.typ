// ============================================================================
// TUTORIAL COMPLETO DE TYPST PARA USUARIOS DE LATEX — NaTexR
// ============================================================================
// Proyecto multi-archivo estilo Overleaf:
//   - #import  -> importa estilos, variables y funciones desde otro archivo
//   - #include -> inserta el contenido de cada capítulo en este documento
//
// Consejo: Activa "Vivo" arriba del visor derecho para ver cada cambio al
// instante, y haz doble clic en el PDF/SVG para saltar a la línea del código.
// ============================================================================

#import "config/estilo.typ": aplicar-guia, autor, color-acento, nota, tip, teorema, eq-card, x

#show: aplicar-guia.with(
  titulo: "Guía Completa de Typst",
  subtitulo: "Para estudiantes y académicos que vienen de LaTeX",
  autor: autor,
  curso: "NaTexR · Manual Interactivo Multi-Archivo",
)

// Índices automáticos (toman títulos, tablas y figuras de TODOS los archivos)
#outline(title: "Índice de contenidos", indent: auto, depth: 3)
#v(10pt)
#outline(title: "Índice de figuras y tablas", target: figure)

#pagebreak()

// Capítulos y anexos organizados en carpetas (como \input{} en Overleaf)
#include "capitulos/01_de_latex_a_typst.typ"
#include "capitulos/02_texto_y_formato.typ"
#include "capitulos/03_matematicas.typ"
#include "capitulos/04_tablas_y_figuras.typ"
#include "capitulos/05_programacion.typ"

#pagebreak()
#include "anexos/06_multi_archivo.typ"
#include "anexos/07_bibliografia.typ"
