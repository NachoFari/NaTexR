// ============================================================================
// config/estilo.typ — Variables globales, tema visual y componentes
// ============================================================================

#let autor = "Equipo NaTexR"
#let color-acento = rgb("#FF6B35")
#let color-info = rgb("#0284C7")
#let color-ok = rgb("#059669")
#let color-teorema = rgb("#6D28D9")

// Variable global de ejemplo: prueba cambiar este número (ej. 2 -> 5)
// y observa cómo se recalculan fórmulas, ejemplos y tablas en TODO el PDF.
#let x = 2

// Plantilla principal del documento (similar a un preámbulo .sty en LaTeX)
#let aplicar-guia(
  titulo: "",
  subtitulo: "",
  autor: "",
  curso: "",
  doc,
) = {
  set document(title: titulo, author: autor)
  set page(
    paper: "a4",
    margin: (x: 2cm, top: 2.1cm, bottom: 2cm),
    numbering: "1 / 1",
    header: context {
      if counter(page).get().first() > 1 [
        #set text(size: 8.5pt, fill: luma(110))
        #titulo #h(1fr) #curso
        #v(-4pt)
        #line(length: 100%, stroke: 0.4pt + luma(210))
      ]
    },
    footer: context {
      if counter(page).get().first() > 1 [
        #set text(size: 8.5pt, fill: luma(110))
        #line(length: 100%, stroke: 0.4pt + luma(210))
        #v(-4pt)
        Hecho en NaTexR con Typst #h(1fr) Página #counter(page).display("1 de 1", both: true)
      ]
    },
  )

  set text(font: "New Computer Modern", size: 9.8pt, lang: "es")
  set heading(numbering: "1.1")
  set math.equation(numbering: "(1)")
  set par(justify: true, leading: 0.6em)

  // Estilo visual para títulos de nivel 1
  show heading.where(level: 1): it => {
    v(10pt)
    block(below: 8pt)[
      #text(size: 14.5pt, weight: "bold", fill: color-acento.darken(10%))[
        #if it.numbering != none {
          [#counter(heading).display(it.numbering) #h(6pt)]
        }
        #it.body
      ]
      #v(-4pt)
      #line(length: 100%, stroke: 1pt + color-acento.lighten(45%))
    ]
  }

  // Estilo para bloques de código inline y multilínea
  show raw.where(block: false): box.with(
    fill: luma(240),
    inset: (x: 3pt, y: 0pt),
    outset: (y: 2pt),
    radius: 3pt,
  )
  show raw.where(block: true): block.with(
    width: 100%,
    fill: rgb("#F8FAFC"),
    stroke: 0.6pt + rgb("#CBD5E1"),
    inset: 9pt,
    radius: 5pt,
  )

  // Portada limpia y universitaria
  align(center)[
    #v(2.6cm)
    #rect(
      fill: color-acento.lighten(88%),
      stroke: 0.8pt + color-acento,
      radius: 99pt,
      inset: (x: 12pt, y: 4pt),
    )[
      #text(size: 8.5pt, weight: "bold", fill: color-acento.darken(15%))[#upper(curso)]
    ]
    #v(0.7cm)
    #text(size: 27pt, weight: "bold", fill: rgb("#111827"))[#titulo]
    #v(0.35cm)
    #text(size: 13pt, fill: luma(90))[#subtitulo]
    #v(1cm)
    #line(length: 40%, stroke: 1.8pt + color-acento)
    #v(1cm)
    #text(size: 11pt, weight: "bold")[#autor] \
    #v(3pt)
    #text(size: 10pt, fill: luma(100))[#datetime.today().display("[day]/[month]/[year]")]
    #v(1.8cm)
    #block(
      width: 82%,
      fill: rgb("#FFF7ED"),
      stroke: (left: 3pt + color-acento, rest: 0.6pt + rgb("#FED7AA")),
      radius: 6pt,
      inset: 12pt,
    )[
      #align(left)[
        *Cómo sacar el máximo provecho en NaTexR:*
        + Activa el botón *Vivo* arriba del visor derecho.
        + Abre cualquier archivo en la barra lateral (`config/`, `capitulos/`, `anexos/`).
        + Prueba cambiar `x = #x` en `config/estilo.typ` y mira cómo se actualiza todo el PDF.
        + Haz *doble clic* sobre cualquier párrafo del PDF para saltar a su línea de código.
      ]
    ]
  ]

  pagebreak()
  doc
}

// --- Componentes reutilizables ---

#let nota(titulo, cuerpo) = block(
  width: 100%,
  breakable: false,
  fill: rgb("#F0F9FF"),
  stroke: (left: 3pt + color-info, rest: 0.5pt + rgb("#BAE6FD")),
  radius: 5pt,
  inset: 10pt,
  above: 9pt,
  below: 9pt,
)[
  #text(weight: "bold", fill: color-info.darken(15%))[#titulo] \
  #cuerpo
]

#let tip(titulo, cuerpo) = block(
  width: 100%,
  breakable: false,
  fill: rgb("#ECFDF5"),
  stroke: (left: 3pt + color-ok, rest: 0.5pt + rgb("#A7F3D0")),
  radius: 5pt,
  inset: 10pt,
  above: 9pt,
  below: 9pt,
)[
  #text(weight: "bold", fill: color-ok.darken(15%))[#titulo] \
  #cuerpo
]

#let teorema(titulo, cuerpo) = block(
  width: 100%,
  breakable: false,
  fill: rgb("#F5F3FF"),
  stroke: (left: 3pt + color-teorema, rest: 0.5pt + rgb("#DDD6FE")),
  radius: 5pt,
  inset: 10pt,
  above: 9pt,
  below: 9pt,
)[
  #text(weight: "bold", fill: color-teorema)[Teorema (#titulo).] #emph(cuerpo)
]

// Tarjeta compacta para comparar LaTeX vs Typst lado a lado
#let eq-card(latex-code, typst-code) = grid(
  columns: (1fr, 1fr),
  gutter: 8pt,
  block(width: 100%, fill: rgb("#FEF2F2"), stroke: 0.5pt + rgb("#FECACA"), radius: 4pt, inset: 7pt)[
    #text(size: 7.5pt, weight: "bold", fill: rgb("#B91C1C"))[LATEX] \
    #raw(latex-code, lang: "tex")
  ],
  block(width: 100%, fill: rgb("#ECFEFF"), stroke: 0.5pt + rgb("#A5F3FC"), radius: 4pt, inset: 7pt)[
    #text(size: 7.5pt, weight: "bold", fill: rgb("#0E7490"))[TYPST] \
    #raw(typst-code, lang: "typ")
  ],
)
