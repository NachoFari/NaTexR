#set document(
  title: "Apuntes de Cálculo Vectorial",
  author: "Departamento de Matemáticas",
)

#set page(
  paper: "a4",
  margin: (x: 2.2cm, y: 2.4cm),
  numbering: "1 / 1",
  header: context {
    set text(size: 8.5pt, fill: luma(110))
    [Cálculo Vectorial — Tema 4: Integrales de Línea y Teorema de Stokes]
    h(1fr)
    [Curso 2026]
    v(-0.4em)
    line(length: 100%, stroke: 0.4pt + luma(200))
  },
)

#set text(lang: "es", size: 10.5pt)
#set par(justify: true, leading: 0.65em)
#set heading(numbering: "1.1.")

#let callout(titulo, color-borde, color-fondo, cuerpo) = block(
  width: 100%,
  inset: 1em,
  radius: 4pt,
  fill: color-fondo,
  stroke: (left: 3pt + color-borde, rest: 0.5pt + color-borde.lighten(60%)),
  [
    #text(weight: "bold", fill: color-borde.darken(15%))[#titulo]
    #v(0.35em)
    #cuerpo
  ],
)

#let definicion(titulo, cuerpo) = callout(
  "Definición — " + titulo,
  rgb("#0284c7"),
  rgb("#f0f9ff"),
  cuerpo,
)

#let teorema(titulo, cuerpo) = callout(
  "Teorema — " + titulo,
  rgb("#7c3aed"),
  rgb("#f5f3ff"),
  cuerpo,
)

#let ejemplo(titulo, cuerpo) = callout(
  "Ejemplo — " + titulo,
  rgb("#059669"),
  rgb("#ecfdf5"),
  cuerpo,
)

#align(left)[
  #text(size: 9pt, weight: "bold", fill: rgb("#0284c7"))[APUNTES DE CLASE · ANÁLISIS MATEMÁTICO II]
  #v(0.2em)
  #text(size: 20pt, weight: "bold")[Campos Vectoriales e Integrales de Línea]
  #v(0.3em)
  #text(size: 10pt, fill: luma(100))[Profesorado de Ciencias Exactas · Guía de estudio con teoremas y ejercicios resueltos]
  #line(length: 100%, stroke: 1pt + rgb("#0284c7"))
]

#v(0.6em)

= Campos Conservativos y Potenciales

En física e ingeniería, numerosos campos de fuerzas (como el campo gravitatorio o el electrostático) tienen la propiedad de que el trabajo realizado al desplazar una partícula entre dos puntos depende únicamente de los extremos y no de la trayectoria seguida.

#definicion("Campo vectorial conservativo")[
  Un campo vectorial continuo $bold(F) : U subset RR^n -> RR^n$ definido sobre un abierto conexo $U$ se denomina *conservativo* si existe una función escalar diferenciable $f : U -> RR$, llamada *función potencial*, tal que:
  $ bold(F)(bold(x)) = nabla f(bold(x)) quad forall bold(x) in U. $
]

== Integral de línea de un campo vectorial

Dada una curva suave a trozos $cal(C)$ parametrizada por $bold(r) : [a, b] -> U$, la integral de línea de $bold(F)$ a lo largo de $cal(C)$ se define como:
$ integral_cal(C) bold(F) dot d bold(r) = integral_a^b bold(F)(bold(r)(t)) dot bold(r)'(t) thin d t. $

#teorema("Teorema fundamental de las integrales de línea")[
  Sea $bold(F) = nabla f$ un campo conservativo sobre $U$ y sea $cal(C)$ una curva suave a trozos contenida en $U$ con punto inicial $bold(r)(a) = A$ y punto final $bold(r)(b) = B$. Entonces:
  $ integral_cal(C) nabla f dot d bold(r) = f(B) - f(A). $
  En particular, si $cal(C)$ es una curva cerrada ($A = B$), se cumple $integral.cont_cal(C) bold(F) dot d bold(r) = 0$.
]

= Criterio de Rotacional Nulo y Teorema de Stokes

Cuando trabajamos en $RR^3$ sobre un dominio simplemente conexo, la condición necesaria y suficiente para que un campo $bold(F) = (P, Q, R)$ de clase $C^1$ sea conservativo es que su rotacional se anule idénticamente:
$ nabla times bold(F) = mat(
  bold(i), bold(j), bold(k);
  partial / (partial x), partial / (partial y), partial / (partial z);
  P, Q, R
) = bold(0). $

#teorema("Teorema de Stokes")[
  Sea $S$ una superficie orientada suave a trozos cuya frontera $partial S$ es una curva cerrada simple orientada positivamente. Si $bold(F)$ es un campo vectorial de clase $C^1$ en un abierto que contiene a $S$, entonces:
  $ integral.cont_(partial S) bold(F) dot d bold(r) = integral.double_S (nabla times bold(F)) dot bold(n) thin d S. $
]

#ejemplo("Cálculo de trabajo mediante función potencial")[
  Considere el campo $bold(F)(x, y, z) = (2x y + z^3, x^2, 3x z^2)$ y la hélice $bold(r)(t) = (cos t, sin t, t)$ para $t in [0, 2pi]$.
  1. Verificamos que $nabla times bold(F) = bold(0)$, por lo que el campo es conservativo en todo $RR^3$.
  2. Integramos componente a componente para hallar el potencial:
     $ f(x, y, z) = x^2 y + x z^3. $
  3. Evaluamos en los extremos $A = bold(r)(0) = (1, 0, 0)$ y $B = bold(r)(2pi) = (1, 0, 2pi)$:
     $ integral_cal(C) bold(F) dot d bold(r) = f(1, 0, 2pi) - f(1, 0, 0) = (2pi)^3 - 0 = 8pi^3. $
]

= Resumen de Fórmulas Clave

#table(
  columns: (1fr, 1.4fr),
  inset: 7pt,
  stroke: 0.5pt + luma(190),
  fill: (_, row) => if row == 0 { rgb("#e0f2fe") } else { white },
  [*Concepto*], [*Expresión matemática*],
  [Longitud de arco], [$L = integral_a^b norm(bold(r)'(t)) thin d t$],
  [Flujo a través de $S$], [$Phi = integral.double_S bold(F) dot bold(n) thin d S$],
  [Teorema de Gauss], [$integral.double_(partial V) bold(F) dot bold(n) thin d S = integral.triple_V (nabla dot bold(F)) thin d V$],
)
