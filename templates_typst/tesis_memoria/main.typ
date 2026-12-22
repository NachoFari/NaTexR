#set page(paper: "a4", margin: (x: 2.5cm, y: 2.5cm))
#set text(font: "New Computer Modern", size: 11pt, lang: "es")
#set heading(numbering: "1.1")
#set par(justify: true, leading: 0.7em)

// --- PORTADA ---
#page(numbering: none)[
  #align(center)[
    #v(1.5cm)
    #text(size: 13pt, weight: "bold")[UNIVERSIDAD NACIONAL DE INGENIERÍA Y CIENCIAS] \
    #text(size: 11pt, fill: luma(80))[Facultad de Ciencias Físicas y Matemáticas]
    #v(3.5cm)
    #line(length: 85%, stroke: 1.5pt + rgb("#1e3a8a"))
    #v(12pt)
    #text(size: 20pt, weight: "bold")[
      Título de la Tesis o Memoria de Grado
    ]
    #v(8pt)
    #text(size: 12pt, style: "italic", fill: luma(70))[
      Subtítulo descriptivo de la investigación desarrollada
    ]
    #v(12pt)
    #line(length: 85%, stroke: 1.5pt + rgb("#1e3a8a"))
    #v(3.5cm)
    *Autor:* Nombre del Estudiante \
    *Profesor Guía:* Dr. Nombre del Tutor
    #v(1fr)
    Diciembre de 2026
  ]
]

#set page(numbering: "i")
#counter(page).update(1)

#heading(numbering: none)[Resumen]
En esta memoria se presenta el desarrollo, modelado matemático y validación experimental de la propuesta principal. Los resultados demuestran una mejora significativa respecto al estado del arte.

#outline(title: "Índice General", indent: auto)

#pagebreak()
#set page(numbering: "1")
#counter(page).update(1)

= Introducción
El presente trabajo aborda la problemática actual en el área de estudio, estableciendo los objetivos generales y específicos de la investigación.

= Marco Teórico
Se define el operador principal mediante la ecuación fundamental:
$ cal(L)[u] = -nabla dot (kappa nabla u) + sigma u = f $

= Resultados y Discusión
#figure(
  table(
    columns: (1fr, auto, auto),
    inset: 7pt,
    [*Escenario*], [*Error Relativo*], [*Tiempo (ms)*],
    [Modelo Base], [4.82%], [142],
    [Propuesta], [0.91%], [38],
  ),
  caption: [Comparación de desempeño entre el modelo base y la propuesta.]
)

= Conclusiones
Se cumplieron satisfactoriamente los objetivos planteados, abriendo nuevas líneas de trabajo futuro.
