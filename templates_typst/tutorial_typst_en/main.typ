// ============================================================================
// COMPLETE TYPST GUIDE FOR LATEX USERS — NaTexR
// ============================================================================
// Overleaf-style multi-file project:
//   - #import  -> imports styles, variables, and functions from another file
//   - #include -> inserts the rendered content of each chapter here
//
// Tip: Turn on "Live" above the right preview pane to see every change
// instantly, and double-click the PDF/SVG to jump straight to source lines.
// ============================================================================

#import "config/style.typ": apply-guide, author, accent-color, note, tip, theorem, eq-card, x

#show: apply-guide.with(
  title: "Complete Typst Guide",
  subtitle: "For students and researchers coming from LaTeX",
  author: author,
  course: "NaTexR · Interactive Multi-File Handbook",
)

// Automatic outlines (collected across ALL included files)
#outline(title: "Table of Contents", indent: auto, depth: 3)
#v(10pt)
#outline(title: "List of Figures & Tables", target: figure)

#pagebreak()

// Chapters and appendices organized in folders (just like \input{} in Overleaf)
#include "chapters/01_latex_to_typst.typ"
#include "chapters/02_text_and_formatting.typ"
#include "chapters/03_mathematics.typ"
#include "chapters/04_tables_and_figures.typ"
#include "chapters/05_programming.typ"

#pagebreak()
#include "appendices/06_multi_file.typ"
#include "appendices/07_bibliography.typ"
