// chapters/04_tables_and_figures.typ
#import "../config/style.typ": accent-color, note

= Advanced Tables and Figures

== Tables with Headers and Merged Cells
In Typst you do not need `multirow` or `multicolumn` — simply use `table.cell(colspan: 2)[...]` and `rowspan`. Below are real verified benchmarks measured in NaTexR (Windows x64):

#figure(
  table(
    columns: (1.25fr, 1fr, 1fr, 1.15fr),
    inset: 6pt,
    align: (left, center, center, center),
    stroke: 0.6pt + rgb("#CBD5E1"),
    fill: (col, row) => if row <= 1 { accent-color.lighten(86%) } else if calc.odd(row) { luma(248) } else { none },
    table.header(
      table.cell(rowspan: 2, align: horizon)[*Engine*],
      table.cell(colspan: 2)[*Verified Benchmarks*],
      table.cell(rowspan: 2, align: horizon)[*Typst Advantage*],
      [*Peak RAM (MB)*], [*Compile Time (ms)*],
    ),
    [Tectonic (LaTeX)], [64.5], [3 625], [Baseline],
    [Typst 0.15], [*3.0*], [*190*], [*21.5× RAM / 19.1× speed*],
  ),
  caption: [Table with merged cells (`colspan` and `rowspan`) displaying verified NaTexR benchmarks.]
) <tbl-comparison>

== Embedding Real Images (`#image`)
Images stored inside `img/` are inserted with `#image(...)` wrapped in `#figure(...)` so they receive automatic numbering and appear in the List of Figures:

#figure(
  image("../img/comparativa_motores.png", width: 88%),
  caption: [Peak RAM and compile-time comparison between Tectonic and Typst on NaTexR.],
) <fig-engines>

```typ
#figure(
  image("../img/comparativa_motores.png", width: 88%),
  caption: [Caption describing the figure.],
) <fig-engines>
```

== Side-by-Side Figures (`#grid`)
To place two images side by side (like `subfigure` in LaTeX), use `#grid`:

#figure(
  grid(
    columns: (1fr, 1fr),
    gutter: 10pt,
    block(width: 100%, stroke: 0.6pt + rgb("#CBD5E1"), radius: 4pt, inset: 4pt)[
      #image("../img/curva_gaussiana.png", width: 100%)
      #v(2pt)
      #align(center)[#text(size: 8pt, fill: luma(90))[(a) Gaussian integral]]
    ],
    block(width: 100%, stroke: 0.6pt + rgb("#CBD5E1"), radius: 4pt, inset: 4pt)[
      #image("../img/comparativa_motores.png", width: 100%)
      #v(2pt)
      #align(center)[#text(size: 8pt, fill: luma(90))[(b) NaTexR benchmarks]]
    ],
  ),
  caption: [Two real figures arranged side by side using `#grid`.]
) <fig-panels>

Cross-references work across every chapter: see @tbl-comparison, @fig-engines, @fig-panels, @fig-gauss (Chapter 3), and @fig-architecture (Appendix).

#note("Tip on Image Paths")[
  Paths passed to `image("...")` are relative to the `.typ` file where they appear (just like `#include` and `#import`). Inside `chapters/` use `"../img/file.png"`; inside `main.typ` use `"img/file.png"`.
]
