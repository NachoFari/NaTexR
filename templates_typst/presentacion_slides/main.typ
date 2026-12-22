#set document(
  title: "Introducción a la Computación Científica en Typst",
  author: "NaTexR Studio",
)

#set page(
  paper: "presentation-16-9",
  margin: (x: 1.8cm, y: 1.5cm),
  footer: context {
    if counter(page).get().first() > 1 [
      #set text(size: 10pt, fill: luma(120))
      Computación Científica Moderna
      #h(1fr)
      Diapositiva #counter(page).display("1 / 1", both: true)
    ]
  },
)

#set text(lang: "es", size: 16pt, fill: rgb("#1e293b"))
#set par(leading: 0.65em)

#let primario = rgb("#1d4ed8")
#let fondo-caja = rgb("#eff6ff")

#let slide-titulo(titulo, subtitulo) = {
  v(0.2em)
  text(size: 26pt, weight: "bold", fill: primario)[#titulo]
  if subtitulo != none [
    \ #text(size: 14pt, fill: rgb("#64748b"))[#subtitulo]
  ]
  v(-0.4em)
  line(length: 100%, stroke: 1.5pt + primario)
  v(0.6em)
}

// --- Diapositiva 1: Portada ---
#align(center + horizon)[
  #block(
    width: 88%,
    inset: 2em,
    radius: 10pt,
    fill: rgb("#f8fafc"),
    stroke: (top: 6pt + primario, rest: 0.8pt + luma(215)),
    [
      #text(size: 13pt, weight: "bold", fill: primario, tracking: 1pt)[
        SEMINARIO DE HERRAMIENTAS CIENTÍFICAS
      ]
      #v(0.5em)
      #text(size: 32pt, weight: "bold", fill: rgb("#0f172a"))[
        Composición de Documentos Técnicos con Typst
      ]
      #v(0.6em)
      #text(size: 16pt, fill: rgb("#475569"))[
        Velocidad incremental, tipografía moderna y matemáticas expresivas 100 % offline
      ]
      #v(1.2em)
      #text(size: 13pt, fill: luma(100))[
        Ponente: Dra. Sofía Herrera · Diciembre de 2026
      ]
    ],
  )
]

#pagebreak()

// --- Diapositiva 2: Agenda y Ventajas ---
#slide-titulo("¿Por qué elegir Typst?", "Comparativa práctica frente a flujos tradicionales")

#grid(
  columns: (1fr, 1fr),
  gutter: 1.4em,
  [
    #block(
      width: 100%,
      inset: 1em,
      radius: 6pt,
      fill: fondo-caja,
      stroke: (left: 4pt + primario),
      [
        *Ventajas principales*
        - Compilación en milisegundos con retroalimentación instantánea.
        - Sintaxis limpia basada en marcado y funciones programables.
        - Mensajes de error claros con ubicación exacta de línea y columna.
        - Sin archivos auxiliares dispersos (`.aux`, `.log`, `.toc`).
      ],
    )
  ],
  [
    #block(
      width: 100%,
      inset: 1em,
      radius: 6pt,
      fill: rgb("#f8fafc"),
      stroke: 0.8pt + luma(200),
      [
        *Casos de uso ideales*
        1. Artículos académicos y tesis.
        2. Apuntes de clase con cajas de teoremas.
        3. Informes técnicos automatizados.
        4. Presentaciones 16:9 sin dependencias externas.
      ],
    )
  ],
)

#pagebreak()

// --- Diapositiva 3: Matemáticas y Tablas ---
#slide-titulo("Notación Matemática y Datos", "Soporte nativo de ecuaciones y tablas estilizadas")

La transformada continua de Fourier de una función integrable $f in L^1(RR)$ se expresa como:
$ hat(f)(xi) = integral_(-oo)^(+oo) f(x) e^(-2 pi i x xi) thin d x, quad xi in RR. $

#v(0.5em)

#table(
  columns: (1.2fr, 1fr, 1fr),
  inset: 9pt,
  stroke: 0.6pt + luma(190),
  fill: (_, row) => if row == 0 { rgb("#dbeafe") } else { white },
  [*Característica*], [*Typst Nativo*], [*Estado*],
  [Formato 16:9 offline], [`presentation-16-9`], [Activo],
  [Ecuaciones en bloque], [Modo matemático `$ ... $`], [Activo],
  [Idioma y guionado], [`#set text(lang: "es")`], [Activo],
)

#pagebreak()

// --- Diapositiva 4: Conclusiones ---
#slide-titulo("Conclusiones y Siguientes Pasos", "Listo para producción en NaTexR")

#v(0.8em)
#align(center)[
  #block(
    width: 85%,
    inset: 1.5em,
    radius: 8pt,
    fill: rgb("#f0fdf4"),
    stroke: 1.2pt + rgb("#16a34a"),
    [
      #text(size: 20pt, weight: "bold", fill: rgb("#15803d"))[
        ¡Gracias por su atención!
      ]
      #v(0.5em)
      #text(size: 15pt)[
        Edite este archivo `main.typ` en NaTexR para generar nuevas diapositivas de forma instantánea.
      ]
    ],
  )
]
