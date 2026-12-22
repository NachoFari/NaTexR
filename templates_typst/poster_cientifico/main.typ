#set page(paper: "a3", flipped: true, margin: 1.4cm)
#set text(font: "New Computer Modern", size: 11pt, lang: "es")
#set par(justify: true, leading: 0.6em)

#let tarjeta(titulo, color, cuerpo) = block(
  width: 100%,
  fill: white,
  stroke: 1.2pt + color,
  radius: 6pt,
  clip: true,
)[
  #block(width: 100%, fill: color, inset: (x: 12pt, y: 8pt))[
    #text(fill: white, weight: "bold", size: 13pt)[#titulo]
  ]
  #block(width: 100%, inset: 12pt)[#cuerpo]
]

// Banner superior del póster
#block(
  width: 100%,
  fill: rgb("#0f172a"),
  radius: 8pt,
  inset: 18pt,
)[
  #text(fill: white, size: 24pt, weight: "bold")[
    Título del Póster Científico de Congreso
  ] \
  #v(6pt)
  #text(fill: rgb("#cbd5e1"), size: 13pt)[
    Autor Principal¹, Coautor² · ¹Universidad A, ²Instituto B · contacto\@ejemplo.edu
  ]
]

#v(12pt)

#grid(
  columns: (1fr, 1fr, 1fr),
  gutter: 14pt,
  [
    #tarjeta("1. Introducción", rgb("#2563eb"))[
      Contexto del problema científico, motivación y objetivos clave del estudio presentado.
      - Hipótesis principal del proyecto.
      - Relevancia en el área aplicada.
    ]
    #v(12pt)
    #tarjeta("2. Metodología", rgb("#0d9488"))[
      Formulación matemática empleada para el análisis:
      $ J(theta) = 1 / (2m) sum_(i=1)^m (h_theta(x^((i))) - y^((i)))^2 $
    ]
  ],
  [
    #tarjeta("3. Resultados Experimentales", rgb("#ea580c"))[
      Resumen cuantitativo obtenido en las pruebas de laboratorio:
      #v(6pt)
      #table(
        columns: (1fr, auto, auto),
        inset: 6pt,
        [*Método*], [*Precisión*], [*Latencia*],
        [Referencia], [88.4%], [42 ms],
        [Propuesto], [*96.7%*], [*11 ms*],
      )
    ]
  ],
  [
    #tarjeta("4. Conclusiones", rgb("#7c3aed"))[
      + El enfoque propuesto supera la línea base en un 8.3%.
      + La arquitectura reduce el consumo de memoria y latencia.
      + Trabajo futuro: validación en entornos distribuidos.
    ]
  ]
)
