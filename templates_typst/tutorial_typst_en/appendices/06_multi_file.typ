// appendices/06_multi_file.typ
#import "../config/style.typ": note, accent-color

= Multi-File Organization (Overleaf Style)

When writing a thesis or long report, splitting content into clean folders keeps everything maintainable. Here is the exact layout of this handbook:

```text
tutorial_typst_en/
├── main.typ                      # Master entry file (#import + #include + outlines)
├── config/
│   └── style.typ                 # Theme, colors, callout boxes, and variable x
├── chapters/
│   ├── 01_latex_to_typst.typ
│   ├── 02_text_and_formatting.typ
│   ├── 03_mathematics.typ
│   ├── 04_tables_and_figures.typ
│   └── 05_programming.typ
├── appendices/
│   ├── 06_multi_file.typ
│   ├── 07_bibliography.typ
│   └── references.bib
└── img/
    ├── curva_gaussiana.png
    ├── comparativa_motores.png
    └── arquitectura_multifile.png
```

#figure(
  image("../img/arquitectura_multifile.png", width: 90%),
  caption: [Modular architecture of a multi-file project in NaTexR.],
) <fig-architecture>

== When to Use `#include` vs `#import`

#figure(
  table(
    columns: (auto, 1.2fr, 1.4fr),
    inset: 6pt,
    fill: (_, row) => if row == 0 { accent-color.lighten(85%) } else { none },
    table.header([*Directive*], [*What It Does*], [*Example*]),
    [`#include`], [Inserts the rendered content of another file (like `\input{}`).], [`#include "chapters/01_intro.typ"`],
    [`#import`], [Brings variables, functions, and styles into scope.], [`#import "../config/style.typ": x, tip`],
  ),
  caption: [Difference between `#include` and `#import` in Typst.]
) <tbl-include-import>

#note("How NaTexR Compiles Multi-File Projects")[
  When you edit any chapter included by `main.typ` (for example `chapters/03_mathematics.typ`), NaTexR automatically detects the root file and rebuilds the *entire project* — no need to switch back to `main.typ`.
]

Cross-references work seamlessly across files: from this appendix we can link to @tbl-equivalences (Chapter 1), @eq-gauss (Chapter 3), @fig-engines (Chapter 4), and @tbl-dynamic (Chapter 5).
