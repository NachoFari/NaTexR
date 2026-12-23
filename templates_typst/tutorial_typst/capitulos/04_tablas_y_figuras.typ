// capitulos/04_tablas_y_figuras.typ
#import "../config/estilo.typ": color-acento, nota

= Tablas Avanzadas y Figuras

== Tablas con encabezados y celdas combinadas
En Typst no necesitas `multirow` ni `multicolumn`: usas `table.cell(colspan: 2)[...]` y `rowspan`. La siguiente tabla resume las mediciones reales verificadas en NaTexR (Windows x64):

#figure(
  table(
    columns: (1.25fr, 1fr, 1fr, 1.05fr),
    inset: 6pt,
    align: (left, center, center, center),
    stroke: 0.6pt + rgb("#CBD5E1"),
    fill: (col, row) => if row <= 1 { color-acento.lighten(86%) } else if calc.odd(row) { luma(248) } else { none },
    table.header(
      table.cell(rowspan: 2, align: horizon)[*Motor*],
      table.cell(colspan: 2)[*Benchmarks verificados*],
      table.cell(rowspan: 2, align: horizon)[*Ventaja Typst*],
      [*RAM pico (MB)*], [*Compilación (ms)*],
    ),
    [Tectonic (LaTeX)], [64.5], [3 625], [Referencia],
    [Typst 0.15], [*3.0*], [*190*], [*21.5× RAM / 19.1× tiempo*],
  ),
  caption: [Ejemplo de tabla con celdas combinadas (`colspan` y `rowspan`) y benchmarks reales de NaTexR.]
) <tbl-comparativa>

== Insertar imágenes reales (`#image`)
Las imágenes guardadas en `img/` se insertan con `#image(...)` dentro de `#figure(...)` para obtener numeración automática y aparecer en el índice de figuras:

#figure(
  image("../img/comparativa_motores.png", width: 88%),
  caption: [Comparativa gráfica de uso de memoria RAM y tiempo de compilación entre Tectonic y Typst en NaTexR.],
) <fig-motores>

```typ
#figure(
  image("../img/comparativa_motores.png", width: 88%),
  caption: [Descripción de la figura.],
) <fig-motores>
```

== Figuras lado a lado (`#grid`)
Para colocar dos imágenes en paralelo (el equivalente a `subfigure` en LaTeX), usa `#grid`:

#figure(
  grid(
    columns: (1fr, 1fr),
    gutter: 10pt,
    block(width: 100%, stroke: 0.6pt + rgb("#CBD5E1"), radius: 4pt, inset: 4pt)[
      #image("../img/curva_gaussiana.png", width: 100%)
      #v(2pt)
      #align(center)[#text(size: 8pt, fill: luma(90))[(a) Integral gaussiana]]
    ],
    block(width: 100%, stroke: 0.6pt + rgb("#CBD5E1"), radius: 4pt, inset: 4pt)[
      #image("../img/comparativa_motores.png", width: 100%)
      #v(2pt)
      #align(center)[#text(size: 8pt, fill: luma(90))[(b) Benchmarks NaTexR]]
    ],
  ),
  caption: [Disposición de dos figuras reales en paralelo usando `#grid`.]
) <fig-paneles>

Al igual que las ecuaciones, puedes referenciar tablas y figuras desde *cualquier capítulo*: ver @tbl-comparativa, @fig-motores, @fig-paneles, @fig-gauss (Capítulo 3) y @fig-arquitectura (Anexo).

#nota("Nota sobre rutas de imágenes")[
  Las rutas en `image("...")` son relativas al archivo `.typ` donde escribes el código (igual que `#include` e `#import`). Desde `capitulos/` usamos `"../img/archivo.png"`; desde `main.typ` usarías `"img/archivo.png"`.
]
