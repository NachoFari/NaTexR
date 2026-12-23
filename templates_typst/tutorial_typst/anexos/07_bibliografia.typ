// anexos/07_bibliografia.typ
#import "../config/estilo.typ": tip

= Bibliografía y Citas

Typst soporta archivos `.bib` de BibTeX directamente — puedes reutilizar exactamente el mismo `referencias.bib` que ya usas en Overleaf o Zotero.

Para citar una referencia usa `@clave`, por ejemplo:
- El sistema TeX original fue creado por Donald Knuth @knuth1984.
- Para escribir documentos científicos modernos en Typst, revisa el trabajo de sus autores @madje2022 y la guía clásica de LaTeX @lamport1994.

#tip("Cambiar el estilo de cita en 1 línea")[
  Puedes cambiar `style: "ieee"` por `"apa"`, `"chicago-author-date"`, `"vancouver"`, etc. dentro de `#bibliography(...)`.
]

#bibliography("referencias.bib", title: "Referencias", style: "ieee")
