// capitulos/01_de_latex_a_typst.typ
#import "../config/estilo.typ": color-acento, nota, eq-card

= De LaTeX a Typst: Equivalencia Rápida

Si en tu universidad casi todo se entrega en LaTeX, esta guía te permite traducir lo que ya sabes en minutos. En *Typst* no necesitas `\documentclass`, ni `\begin{document}`, ni instalar 5 GB de paquetes: todo compila en milisegundos.

#figure(
  table(
    columns: (1.1fr, 1.25fr, 1.25fr),
    inset: 6pt,
    align: (left, left, left),
    fill: (_, row) => if row == 0 { color-acento.lighten(84%) } else if calc.even(row) { luma(248) } else { none },
    table.header([*Concepto*], [*En LaTeX*], [*En Typst*]),
    [Sección / subsección], [`\section{A}` / `\subsection{B}`], [`= A` / `== B`],
    [Negrita / cursiva], [`\textbf{a}` / `\textit{a}`], [`*a*` / `_a_`],
    [Código en línea], [`\texttt{x}`], [`` `x` ``],
    [Viñetas / numerada], [`itemize` / `enumerate`], [`- item` / `+ item`],
    [Salto de línea / pág.], [`\\` / `\newpage`], [`\` / `#pagebreak()`],
    [Ecuación en línea], [`$a + b$`], [`$a + b$` (sin espacios internos)],
    [Ecuación en bloque], [`\begin{equation}...\end{equation}`], [`$ a + b $` (con espacios)],
    [Fracción], [`\frac{a}{b}`], [`a / b` o `frac(a, b)`],
    [Etiqueta / referencia], [`\label{eq:a}` / `\ref{eq:a}`], [`<eq-a>` / `@eq-a`],
    [Cita bibliográfica], [`\cite{knuth}`], [`@knuth`],
    [Incluir otro archivo], [`\input{cap1.tex}`], [`#include "cap1.typ"`],
    [Importar macros/estilo], [`\usepackage{miestilo}`], [`#import "estilo.typ": *`],
    [Comentarios], [`% comentario`], [`// línea` o `/* bloque */`],
    [Índice automático], [`\tableofcontents`], [`#outline()`],
  ),
  caption: [Tabla de traducción rápida entre LaTeX y Typst.]
) <tbl-equivalencias>

#nota("La regla de oro de Typst")[
  En Typst hay *dos modos* muy claros:
  - *Modo documento* (normal): escribes texto como en Markdown.
  - *Modo código* (empieza con `#`): llamas funciones como `#set`, `#let`, `#table`, `#figure`, `#include`.
]

== Ejemplo lado a lado: un artículo mínimo

#eq-card(
  "\\documentclass{article}\n\\usepackage[utf8]{inputenc}\n\\begin{document}\n\\section{Hola}\nTexto en \\textbf{negrita}.\n\\end{document}",
  "= Hola\nTexto en *negrita*.",
)
