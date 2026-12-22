#set document(
  title: "Análisis de Métodos Numéricos para Ecuaciones Diferenciales",
  author: ("Elena Martínez", "Carlos Navarro"),
)

#set page(
  paper: "a4",
  margin: (x: 1.6cm, y: 2cm),
  columns: 2,
  numbering: "1",
  header: context {
    if counter(page).get().first() > 1 [
      #set text(size: 8pt, fill: luma(110))
      Revista Ibérica de Ingeniería Computacional
      #h(1fr)
      Martínez y Navarro
      #line(length: 100%, stroke: 0.4pt + luma(200))
    ]
  },
)

#set text(lang: "es", size: 9.5pt)
#set par(justify: true, leading: 0.58em)
#set heading(numbering: "I.A.")
#set math.equation(numbering: "(1)")

#show heading.where(level: 1): it => {
  set align(center)
  set text(size: 10.5pt, weight: "bold")
  v(0.8em)
  smallcaps(it)
  v(0.4em)
}

#show heading.where(level: 2): it => {
  set text(size: 9.5pt, style: "italic", weight: "bold")
  v(0.5em)
  it
  v(0.25em)
}

#place(
  top + center,
  scope: "parent",
  float: true,
  [
    #align(center)[
      #text(size: 16pt, weight: "bold")[
        Análisis Comparativo de Esquemas Runge-Kutta Adaptativos en Sistemas Rígidos
      ]
      #v(0.7em)
      #grid(
        columns: (1fr, 1fr),
        gutter: 1em,
        [
          *Elena Martínez* \
          #text(size: 8.5pt, style: "italic")[
            Dept. de Matemática Aplicada \
            Universidad Politécnica de Madrid \
            `e.martinez@ejemplo.edu`
          ]
        ],
        [
          *Carlos Navarro* \
          #text(size: 8.5pt, style: "italic")[
            Centro de Computación Científica \
            Universidad de Valencia \
            `c.navarro@ejemplo.edu`
          ]
        ],
      )
      #v(0.9em)
    ]

    #block(
      width: 100%,
      inset: (x: 1em, y: 0.8em),
      fill: luma(246),
      stroke: (left: 2.5pt + rgb("#1d4ed8")),
      [
        #text(weight: "bold", size: 9pt)[Resumen — ]
        #text(size: 8.8pt)[
          Este artículo evalúa la estabilidad numérica y el coste computacional de esquemas Runge-Kutta explícitos e implícitos con control adaptativo de paso aplicados a sistemas de ecuaciones diferenciales ordinarias rígidas. Mediante experimentos reproducibles sobre modelos de cinética química y circuitos no lineales, se demuestra que las formulaciones diagono-implícitas reducen en un 42 % el número de evaluaciones del jacobiano manteniendo una tolerancia relativa de $10^(-8)$.
        ]
        #v(0.4em)
        #text(weight: "bold", size: 8.5pt)[Palabras clave — ]
        #text(size: 8.5pt, style: "italic")[
          ecuaciones rígidas, Runge-Kutta, estabilidad A, control de paso, análisis numérico.
        ]
      ],
    )
    #v(0.8em)
  ],
)

= Introducción

La simulación de fenómenos físicos acoplados con múltiples escalas temporales da lugar de forma natural a sistemas de ecuaciones diferenciales ordinarias (EDO) rígidas [1]. En estos sistemas, la presencia de modos transitorios muy rápidos restringe severamente el tamaño de paso $h$ admisible por los integradores explícitos clásicos, aun cuando la solución global varíe lentamente.

Consideremos el problema de valor inicial estándar:
$ frac(d y, d t) = f(t, y), quad y(t_0) = y_0, quad y in RR^n. $ <eq:pvi>

En @eq:pvi, la rigidez se manifiesta cuando el espectro de la matriz jacobiana $J = (partial f) / (partial y)$ presenta autovalores $lambda_i$ con parte real negativa y cociente $|Re(lambda_max)| / |Re(lambda_min)| >> 1$.

= Formulación Matemática

Un método Runge-Kutta de $s$ etapas con matriz de Butcher $A = (a_(i j))$, pesos $b = (b_1, dots, b_s)^T$ y nodos $c = (c_1, dots, c_s)^T$ avanza la solución desde $t_n$ hasta $t_(n+1) = t_n + h$ mediante:
$ y_(n+1) = y_n + h sum_(i=1)^s b_i k_i, $ <eq:rk>
donde cada pendiente intermedia $k_i$ satisface el sistema no lineal:
$ k_i = f(t_n + c_i h, y_n + h sum_(j=1)^s a_(i j) k_j). $

== Estabilidad Lineal

Aplicando @eq:rk a la ecuación de prueba de Dahlquist $y' = lambda y$ con $z = h lambda in CC$, se obtiene la función de estabilidad:
$ R(z) = 1 + z b^T (I - z A)^(-1) bold(1). $

Un esquema es *A-estable* si $|R(z)| <= 1$ para todo $z$ con $Re(z) <= 0$, y *L-estable* si además $lim_(Re(z) -> -oo) |R(z)| = 0$.

= Resultados Experimentales

En la @tab:resultados se resumen las métricas de rendimiento obtenidas al integrar el oscilador de Van der Pol con parámetro de rigidez $mu = 10^3$ en el intervalo $t in [0, 2000]$.

#figure(
  table(
    columns: (auto, auto, auto, auto),
    inset: 5pt,
    align: (left, right, right, right),
    stroke: 0.5pt + luma(180),
    fill: (_, row) => if row == 0 { rgb("#e2e8f0") } else if calc.odd(row) { luma(250) } else { white },
    [*Método*], [*Pasos*], [*Eval. $f$*], [*Tiempo (ms)*],
    [RK45 (Explícito)], [184 210], [1 105 260], [412.4],
    [ESDIRK34], [1 420], [6 890], [18.7],
    [Radau IIA (3 etapas)], [612], [4 210], [14.2],
  ),
  caption: [Comparativa de rendimiento para $mu = 10^3$ con tolerancia $10^(-6)$.],
) <tab:resultados>

La @fig:esquema ilustra el diagrama conceptual de la arquitectura del integrador con estimación embebida del error local y ajuste dinámico del tamaño de paso.

#figure(
  rect(
    width: 100%,
    height: 3.4cm,
    fill: rgb("#f8fafc"),
    stroke: (dash: "dashed", paint: rgb("#64748b"), thickness: 0.8pt),
    radius: 4pt,
    align(center + horizon)[
      #text(size: 8.5pt, fill: rgb("#475569"))[
        *Marcador de figura*: Diagrama de flujo del controlador PI de paso adaptativo \
        (Reemplazar este bloque con `#image("ruta.svg", width: 95%)`)
      ]
    ],
  ),
  caption: [Arquitectura del bucle predictor-corrector con control PI del paso $h$.],
) <fig:esquema>

= Conclusiones

Los métodos implícitos con estructura diagono-implícita (ESDIRK) y Radau IIA superan ampliamente a los esquemas explícitos en régimen rígido, reduciendo el tiempo de cómputo en más de un orden de magnitud sin sacrificar precisión.

#v(0.6em)
#text(size: 8.5pt)[
  *Referencias* \
  #[1] E. Hairer y G. Wanner, _Solving Ordinary Differential Equations II: Stiff and Differential-Algebraic Problems_, Springer, 1996. \
  #[2] J. C. Butcher, _Numerical Methods for Ordinary Differential Equations_, 3.ª ed., Wiley, 2016.
]
