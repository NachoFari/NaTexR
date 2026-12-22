#set page(
  paper: "a4",
  margin: (x: 2cm, y: 2cm),
  numbering: "Página 1 de 1",
)
#set text(font: "New Computer Modern", size: 10.5pt, lang: "es")
#set par(justify: true, leading: 0.65em)

#let pregunta(num, pts, enunciado) = block(
  width: 100%,
  below: 12pt,
)[
  *Pregunta #num* #h(1fr) #box(fill: luma(240), inset: (x: 6pt, y: 2pt), radius: 3pt)[*#pts pts*] \
  #v(4pt)
  #enunciado
]

#box(
  width: 100%,
  stroke: 1pt + luma(60),
  inset: 12pt,
  radius: 4pt,
)[
  #grid(
    columns: (1fr, auto),
    [
      #text(size: 14pt, weight: "bold")[Evaluación Parcial — Cálculo y Álgebra] \
      Departamento de Ciencias Exactas · Semestre 2026-2
    ],
    align(right)[
      *Puntaje Total:* 60 pts \
      *Tiempo:* 90 min
    ]
  )
  #v(8pt)
  #line(length: 100%, stroke: 0.5pt + luma(160))
  #v(6pt)
  *Nombre:* #box(width: 7cm, line(length: 100%, stroke: 0.5pt))
  #h(1cm)
  *RUT / Matrícula:* #box(width: 4cm, line(length: 100%, stroke: 0.5pt))
]

#v(8pt)
*Instrucciones:* Desarrolle cada ejercicio de forma clara y ordenada. Justifique todos sus pasos matemáticos.

#v(10pt)

#pregunta(1, 20)[
  Calcule la siguiente integral definida y simplifique el resultado al máximo:
  $ I = integral_0^1 x e^(2x) dif x $
]

#pregunta(2, 20)[
  Determine los valores propios (_eigenvalues_) de la matriz $A$ y verifique la traza:
  $ A = mat(4, 1; 2, 3) $
]

#pregunta(3, 20)[
  Analice la convergencia de la serie numérica:
  $ sum_(n=1)^infinity n / (2^n) $
]
