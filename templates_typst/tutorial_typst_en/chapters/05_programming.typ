// chapters/05_programming.typ
#import "../config/style.typ": accent-color, tip, x

= Programming Values and Automatic Calculations

One of Typst's biggest advantages over LaTeX is its built-in scripting language: variables, functions, conditionals (`if`), loops (`for`), and arrays.

== Live Shared Variables (`#let`)
The variable `x = #x` is imported from `config/style.typ`. *Try changing `#let x = 2` to another value (e.g. `5`)* and watch *every* computed output below update across the project:

#let doubled = x * 2
#let squared = calc.pow(x, 2)
#let f(n) = n * n + 3

- Current base value: *`x = #x`*
- Doubled: *#doubled*
- Squared: *#squared*
- Evaluation: $f(#x) = #x^2 + 3 = #f(x)$

== Custom Functions and Conditionals (`if / else`)
Write reusable helpers to classify and color-code results automatically:

#let grade-badge(score) = {
  let state = if score >= 5.5 { ("Pass", rgb("#059669")) }
              else if score >= 4.0 { ("Borderline", rgb("#D97706")) }
              else { ("Pending", rgb("#DC2626")) }
  text(weight: "bold", fill: state.at(1))[#score — #state.at(0)]
}

- Lab Report 1: #grade-badge(6.4)
- Lab Report 2: #grade-badge(4.5)
- Quiz 1: #grade-badge(3.2)

== Tables Generated Automatically with `for`
Instead of copy-pasting table rows manually, generate them dynamically with a `for` loop:

#figure(
  table(
    columns: (auto, auto, auto, auto),
    inset: 6pt,
    align: center,
    fill: (_, row) => if row == 0 { accent-color.lighten(85%) } else { none },
    table.header([*$n$*], [*$n dot x$*], [*$n^2$*], [*$f(n) = n^2 + 3$*]),
    ..for n in range(1, 6) {
      ([#n], [#(n * x)], [#(n * n)], [#f(n)])
    }
  ),
  caption: [Table computed automatically from `x = #x` (defined in `config/style.typ`).]
) <tbl-dynamic>

#tip("Great for Lab Reports")[
  Store raw measurements in an array (`#let data = (1.2, 1.5, 1.9)`) or load a CSV file directly with `csv("data.csv")` to eliminate copy-paste transcription errors.
]
