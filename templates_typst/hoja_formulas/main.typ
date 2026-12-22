#set page(
  paper: "a4",
  flipped: true,
  margin: 1cm,
  columns: 3,
)
#set text(font: "New Computer Modern", size: 9pt, lang: "es")
#set par(leading: 0.55em)

#let bloque(titulo, color, cuerpo) = block(
  width: 100%,
  stroke: 0.8pt + color,
  radius: 4pt,
  below: 8pt,
  clip: true,
)[
  #block(width: 100%, fill: color, inset: (x: 7pt, y: 4pt))[
    #text(fill: white, weight: "bold", size: 9.5pt)[#titulo]
  ]
  #block(width: 100%, inset: 7pt)[#cuerpo]
]

#place(top + center, scope: "parent", float: true)[
  #text(size: 15pt, weight: "bold")[Hoja de Fórmulas — Cálculo, Álgebra y Física]
  #v(4pt)
  #line(length: 100%, stroke: 0.7pt + luma(180))
  #v(4pt)
]

#bloque("Álgebra y Logaritmos", rgb("#2563eb"))[
  - $(a plus.minus b)^2 = a^2 plus.minus 2a b + b^2$
  - $x = (-b plus.minus sqrt(b^2 - 4a c)) / (2a)$
  - $log_b(x y) = log_b(x) + log_b(y)$
]

#bloque("Derivadas", rgb("#059669"))[
  - $(dif)/(dif x) (x^n) = n x^(n-1)$
  - $(dif)/(dif x) (e^x) = e^x$, $(dif)/(dif x) ln(x) = 1/x$
  - $(f g)' = f' g + f g'$
  - $(f / g)' = (f' g - f g') / g^2$
]

#bloque("Integrales", rgb("#d97706"))[
  - $integral x^n dif x = x^(n+1)/(n+1) + C quad (n != -1)$
  - $integral u dif v = u v - integral v dif u$
  - $integral_a^b f(x) dif x = F(b) - F(a)$
]

#bloque("Álgebra Lineal", rgb("#7c3aed"))[
  - $det(A B) = det(A) det(B)$
  - $(A B)^(-1) = B^(-1) A^(-1)$
  - $A v = lambda v arrow.r.double det(A - lambda I) = 0$
]

#bloque("Física Clásica", rgb("#dc2626"))[
  - $arrow(F) = m arrow(a) = (dif arrow(p))/(dif t)$
  - $E_c = 1/2 m v^2$, $U_g = m g h$
  - $F_e = k (q_1 q_2) / r^2$
]

#bloque("Probabilidad", rgb("#0891b2"))[
  - $P(A | B) = (P(B | A) P(A)) / P(B)$
  - $EE[X] = sum x_i p_i$, $"Var"(X) = EE[X^2] - (EE[X])^2$
]
