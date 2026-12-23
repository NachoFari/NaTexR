// capitulos/03_matematicas.typ
#import "../config/estilo.typ": teorema, eq-card

= Matemáticas: Fórmulas, Matrices y Teoremas

La sintaxis matemática de Typst es más corta y legible que LaTeX. *Recuerda:*
- Sin espacios dentro de `$...$` → ecuación en línea: $E = m c^2$, $alpha + beta = gamma$, $x_1^2 + x_2^2 = r^2$.
- Con espacio después de abrir `$` y antes de cerrar `$` → ecuación centrada en bloque.

== Fracciones, raíces, límites, integrales y sumatorias

$ integral_0^infinity e^(-x^2) dif x = sqrt(pi) / 2 $ <eq-gauss>

#figure(
  image("../img/curva_gaussiana.png", width: 82%),
  caption: [Curva gaussiana $f(x) = e^(-x^2)$ y área sombreada bajo la integral de @eq-gauss.],
) <fig-gauss>

$ sum_(k=1)^n k^2 = (n(n + 1)(2n + 1)) / 6 $ <eq-suma>

$ lim_(x -> 0) (sin x) / x = 1, quad (partial^2 u) / (partial t^2) = c^2 nabla^2 u $

== Comparativa matemática LaTeX vs Typst

#eq-card(
  "\\int_a^b \\frac{x^2}{\\sqrt{1+x}}\\,dx",
  "integral_a^b x^2 / sqrt(1 + x) dif x",
)

== Matrices, sistemas y funciones por tramos

$ A = mat(
  1,  0, -2;
  3,  1,  4;
  0,  5,  1
), quad det(A) = -19, quad vec(x, y, z) $

$ f(x) = cases(
  x^2 & "si " x >= 0,
  -x  & "si " x < 0
) $ <eq-casos>

== Ecuaciones alineadas (equivalente a `align`)

Usa `&` para alinear el signo `=` y `\` para cambiar de fila:

$ (a + b)^2 &= (a + b)(a + b) \
            &= a^2 + 2 a b + b^2 $

== Teoremas y referencias cruzadas

#teorema("Identidad de Euler")[
  Para todo número complejo se cumple que $e^(i pi) + 1 = 0$, conectando las cinco constantes fundamentales de la matemática.
]

Puedes citar cualquier ecuación o figura numerada con `@etiqueta`: como vimos en @eq-gauss y su gráfica (@fig-gauss), la integral gaussiana converge; la suma de cuadrados está en @eq-suma y la función por tramos en @eq-casos.
