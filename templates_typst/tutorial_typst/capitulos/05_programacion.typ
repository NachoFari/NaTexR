// capitulos/05_programacion.typ
#import "../config/estilo.typ": color-acento, tip, x

= Programar Valores y Cálculos Automáticos

Una de las mayores ventajas de Typst sobre LaTeX es que trae un lenguaje de programación real integrado: variables, funciones, condicionales (`if`), bucles (`for`) y listas.

== Variables compartidas en vivo (`#let`)
La variable `x = #x` viene importada desde `config/estilo.typ`. *Prueba cambiar `#let x = 2` por otro número (ej. `5`)* y verás cómo cambian *todas* las respuestas aquí y en los demás archivos:

#let doble = x * 2
#let cuadrado = calc.pow(x, 2)
#let f(n) = n * n + 3

- Valor base actual: *`x = #x`*
- Su doble: *#doble*
- Su cuadrado: *#cuadrado*
- Evaluación: $f(#x) = #x^2 + 3 = #f(x)$

== Funciones propias y condicionales (`if / else`)
Puedes crear una función que clasifique o coloree resultados automáticamente:

#let evaluar-nota(nota) = {
  let estado = if nota >= 5.5 { ("Aprobado", rgb("#059669")) }
               else if nota >= 4.0 { ("Suficiente", rgb("#D97706")) }
               else { ("Pendiente", rgb("#DC2626")) }
  text(weight: "bold", fill: estado.at(1))[#nota — #estado.at(0)]
}

- Laboratorio 1: #evaluar-nota(6.4)
- Laboratorio 2: #evaluar-nota(4.5)
- Control 1: #evaluar-nota(3.2)

== Tablas generadas automáticamente con `for`
En lugar de copiar y pegar filas a mano, genera toda la tabla con un ciclo `for`:

#figure(
  table(
    columns: (auto, auto, auto, auto),
    inset: 6pt,
    align: center,
    fill: (_, row) => if row == 0 { color-acento.lighten(85%) } else { none },
    table.header([*$n$*], [*$n dot x$*], [*$n^2$*], [*$f(n) = n^2 + 3$*]),
    ..for n in range(1, 6) {
      ([#n], [#(n * x)], [#(n * n)], [#f(n)])
    }
  ),
  caption: [Tabla recalculada automáticamente según `x = #x` (definida en `config/estilo.typ`).]
) <tbl-dinamica>

#tip("Ideal para informes de laboratorio")[
  Guarda tus mediciones en un arreglo (`#let datos = (1.2, 1.5, 1.9)`) o un archivo `.csv` (`csv("datos.csv")`), y calcula promedios y filas de tabla sin errores de transcripción.
]
