// capitulos/02_texto_y_formato.typ
#import "../config/estilo.typ": tip

= Texto, Formato y Diseño de Página

== Encabezados y jerarquía
Los niveles de título usan signos `=`: `= Nivel 1`, `== Nivel 2`, `=== Nivel 3`. Si quieres un título *sin numerar* (como un Prefacio), usa `#heading(numbering: none)[Título]`.

== Énfasis, listas, enlaces y notas al pie
- Puedes combinar *negrita*, _cursiva_, *_ambas_*, #underline[subrayado], #strike[tachado] y #highlight[resaltado].
- También puedes añadir notas al pie con `#footnote[...]`#footnote[¡Así de simple es una nota al pie en Typst!].
- Los enlaces funcionan directo: #link("https://typst.app/docs")[Documentación oficial de Typst].
- Listas anidadas usando indentación:
  + Primer paso: define el formato con `#set page(...)` y `#set text(...)`.
  + Segundo paso: organiza capítulos con `#include`.
    - Sub-nota A
    - Sub-nota B

== Bloques de código
Con tres comillas invertidas y el nombre del lenguaje obtienes resaltado de sintaxis automático:

```python
def fibonacci(n):
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return a
```

== Texto en varias columnas
Ideal para apuntes, *cheat sheets* o papers IEEE. En lugar de `multicol`, basta con `#columns(2)[...]`:

#columns(2, gutter: 14pt)[
  *Columna 1.* Las reglas `#set` definen valores por defecto hacia adelante. Por ejemplo, `#set text(lang: "es")` activa la separación silábica en español.

  #colbreak()

  *Columna 2.* Las reglas `#show` transforman cómo se renderiza un elemento. Por ejemplo, en `config/estilo.typ` usamos `#show heading.where(level: 1)` para darle línea naranja a cada capítulo.
]

#tip("Atajo en NaTexR")[
  Usa `Ctrl + /` para comentar o descomentar líneas con `//` y `Alt + Z` para activar o desactivar el ajuste de línea en el editor.
]
