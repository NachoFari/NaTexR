// chapters/01_latex_to_typst.typ
#import "../config/style.typ": accent-color, note, eq-card

= From LaTeX to Typst: Quick Equivalence

If your university mostly asks for LaTeX submissions, this guide lets you translate everything you already know in minutes. In *Typst*, you do not need `\documentclass`, `\begin{document}`, or a 5 GB package installation: documents compile in milliseconds.

#figure(
  table(
    columns: (1.15fr, 1.25fr, 1.2fr),
    inset: 6pt,
    align: (left, left, left),
    fill: (_, row) => if row == 0 { accent-color.lighten(84%) } else if calc.even(row) { luma(248) } else { none },
    table.header([*Concept*], [*In LaTeX*], [*In Typst*]),
    [Section / subsection], [`\section{A}` / `\subsection{B}`], [`= A` / `== B`],
    [Bold / italic], [`\textbf{a}` / `\textit{a}`], [`*a*` / `_a_`],
    [Inline code], [`\texttt{x}`], [`` `x` ``],
    [Bullet / numbered list], [`itemize` / `enumerate`], [`- item` / `+ item`],
    [Line / page break], [`\\` / `\newpage`], [`\` / `#pagebreak()`],
    [Inline equation], [`$a + b$`], [`$a + b$` (no inner spaces)],
    [Display equation], [`\begin{equation}...\end{equation}`], [`$ a + b $` (with spaces)],
    [Fraction], [`\frac{a}{b}`], [`a / b` or `frac(a, b)`],
    [Label / cross-reference], [`\label{eq:a}` / `\ref{eq:a}`], [`<eq-a>` / `@eq-a`],
    [Citation], [`\cite{knuth}`], [`@knuth`],
    [Include another file], [`\input{ch1.tex}`], [`#include "ch1.typ"`],
    [Import macros / theme], [`\usepackage{mystyle}`], [`#import "style.typ": *`],
    [Comments], [`% comment`], [`// line` or `/* block */`],
    [Table of contents], [`\tableofcontents`], [`#outline()`],
  ),
  caption: [Quick translation table from LaTeX to Typst.]
) <tbl-equivalences>

#note("The Golden Rule of Typst")[
  Typst separates *two clean modes*:
  - *Markup mode* (default): write prose cleanly, much like Markdown.
  - *Code mode* (starts with `#`): call functions such as `#set`, `#let`, `#table`, `#figure`, and `#include`.
]

== Side-by-Side Example: A Minimal Article

#eq-card(
  "\\documentclass{article}\n\\usepackage[utf8]{inputenc}\n\\begin{document}\n\\section{Hello}\nText in \\textbf{bold}.\n\\end{document}",
  "= Hello\nText in *bold*.",
)
