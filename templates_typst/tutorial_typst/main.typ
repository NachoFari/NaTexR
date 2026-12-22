// ============================================================================
// Tutorial Interactivo de Typst en NaTexR
// Modifica este documento y mira los cambios al instante en el visor en vivo.
// ============================================================================

#set document(title: "Tutorial de Typst — NaTexR", author: "NaTexR Studio")
#set page(
  paper: "a4",
  margin: (x: 1.8cm, y: 1.5cm),
  numbering: "1 / 1",
  header: align(right, text(size: 8.5pt, fill: luma(110))[NaTexR · Guía Rápida de Typst]),
)
#set text(font: "New Computer Modern", size: 9.8pt, lang: "es")
#set heading(numbering: "1.1")
#set math.equation(numbering: "(1)")
#set par(justify: true, leading: 0.55em)

// Función personalizada para crear cajas de consejo / nota
#let consejo(titulo, cuerpo) = block(
  width: 100%,
  fill: rgb("#fff7ed"),
  stroke: (left: 3pt + rgb("#ea580c"), rest: 0.6pt + rgb("#fed7aa")),
  radius: 4pt,
  inset: 10pt,
)[
  #text(weight: "bold", fill: rgb("#c2410c"))[#titulo] \
  #cuerpo
]

#align(center)[
  #text(size: 19pt, weight: "bold")[Tutorial Rápido de Typst] \
  #v(2pt)
  #text(size: 10pt, fill: luma(90))[Aprende lo esencial editando este documento en vivo]
]
#v(4pt)
#line(length: 100%, stroke: 0.8pt + luma(200))
#v(4pt)

#consejo("¿Cómo usar este tutorial?")[
  Activa el botón *⚡ Vivo* arriba del visor. Cada cambio que hagas en el código de la izquierda se reflejará automáticamente aquí en milisegundos.
]

= Texto, títulos y listas

En Typst no necesitas `\section{...}` ni `\begin{document}`:
- Los títulos se escriben con `= Título`, `== Subtítulo`, `=== Sección`.
- El formato usa *negrita* (`*texto*`), _cursiva_ (`_texto_`) y `código inline` (`` `código` ``).
- Las listas con viñetas usan `-` y las listas numeradas usan `+`:

+ Primer paso: escribir contenido limpio.
+ Segundo paso: aplicar estilos globales con `#set`.
+ Tercer paso: exportar a PDF con `Ctrl + S`.

= Matemáticas (fórmulas y matrices)

Las fórmulas en línea van entre signos de dólar sin espacios internos: $E = m c^2$, $alpha + beta = gamma$.

Si dejas un espacio después de abrir `$` y antes de cerrar `$`, la ecuación se centra en bloque:

$ integral_0^infinity e^(-x^2) dif x = sqrt(pi) / 2 $ <eq-gauss>

También puedes escribir matrices y sistemas de forma muy legible, y citar ecuaciones usando su etiqueta (`@eq-gauss`):

$ A = mat(
  1, 0, -2;
  3, 1,  4;
  0, 5,  1
), quad det(A) = -19 $

Como vimos en @eq-gauss, la integral gaussiana converge a $sqrt(pi)/2$.

= Tablas y figuras

Las tablas se construyen con `#table(columns: ..., ...)` y se pueden envolver en `#figure(...)` para tener título y numeración automática:

#figure(
  table(
    columns: (auto, 1fr, auto),
    inset: 7pt,
    align: (left, left, right),
    fill: (_, y) => if y == 0 { rgb("#f1f5f9") } else { none },
    [*Sintaxis*], [*Descripción*], [*Ejemplo*],
    [`= Título`], [Encabezado de nivel 1], [Sección],
    [`$ x^2 $`], [Ecuación centrada], [$x^2$],
    [`#table(...)`], [Tabla nativa], [Esta tabla],
  ),
  caption: [Resumen de comandos básicos en Typst.],
) <tbl-resumen>

= Programar valores y cálculos automáticos

En Typst puedes definir variables con `#let`. *Prueba cambiar `x = 2` por otro número* (ej. `5`) y verás cómo se recalcula todo el documento en vivo:

#let x = 2
#let cuadrado = calc.pow(x, 2)
#let doble = x * 2
#let f(n) = n * n + 3

- Valor base actual: *x = #x*
- Su doble es *#doble*, su cuadrado es *#cuadrado*, y $f(#x) = #x^2 + 3 = #f(x)$.

Incluso puedes generar filas de una tabla automáticamente con un ciclo `for`:

#table(
  columns: (auto, auto, auto),
  inset: 5pt,
  [*$n$*], [*$n dot x$*], [*$f(n) = n^2 + 3$*],
  ..for n in range(1, 5) {
    ([#n], [#(n * x)], [#f(n)])
  }
)

= Bloques de código y reglas `#set`

```rust
fn main() {
    println!("¡Hola desde NaTexR + Typst!");
}
```

#consejo("Próximo paso")[
  Explora las demás plantillas (*Apuntes de Clase*, *Artículo Académico*, *Póster Científico*, *Examen* o *CV*) desde *Archivo → Cargar Plantilla*.
]
