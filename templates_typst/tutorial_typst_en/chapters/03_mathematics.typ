// chapters/03_mathematics.typ
#import "../config/style.typ": theorem, eq-card

= Mathematics: Formulas, Matrices, and Theorems

Typst's math syntax is shorter and easier to scan than LaTeX. *Remember:*
- No inner spaces inside `$...$` → inline math: $E = m c^2$, $alpha + beta = gamma$, $x_1^2 + x_2^2 = r^2$.
- A space after the opening `$` and before the closing `$` → centered display equation.

== Fractions, Roots, Limits, Integrals, and Sums

$ integral_0^infinity e^(-x^2) dif x = sqrt(pi) / 2 $ <eq-gauss>

#figure(
  image("../img/curva_gaussiana.png", width: 82%),
  caption: [Gaussian bell curve $f(x) = e^(-x^2)$ showing the shaded area of @eq-gauss.],
) <fig-gauss>

$ sum_(k=1)^n k^2 = (n(n + 1)(2n + 1)) / 6 $ <eq-suma>

$ lim_(x -> 0) (sin x) / x = 1, quad (partial^2 u) / (partial t^2) = c^2 nabla^2 u $

== Math Comparison: LaTeX vs Typst

#eq-card(
  "\\int_a^b \\frac{x^2}{\\sqrt{1+x}}\\,dx",
  "integral_a^b x^2 / sqrt(1 + x) dif x",
)

== Matrices, Vectors, and Piecewise Functions

$ A = mat(
  1,  0, -2;
  3,  1,  4;
  0,  5,  1
), quad det(A) = -19, quad vec(x, y, z) $

$ f(x) = cases(
  x^2 & "if " x >= 0,
  -x  & "if " x < 0
) $ <eq-cases>

== Aligned Equations (Equivalent to `align`)

Use `&` to align the `=` sign and `\` to start a new line:

$ (a + b)^2 &= (a + b)(a + b) \
            &= a^2 + 2 a b + b^2 $

== Theorems and Cross-References

#theorem("Euler's Identity")[
  For every complex number convention, $e^(i pi) + 1 = 0$ connects the five most fundamental constants in mathematics.
]

Reference any numbered equation or figure with `@label`: as shown in @eq-gauss and plotted in @fig-gauss, the Gaussian integral converges; the sum of squares is @eq-suma and the piecewise function is @eq-cases.
