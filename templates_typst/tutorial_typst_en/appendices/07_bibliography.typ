// appendices/07_bibliography.typ
#import "../config/style.typ": tip

= Bibliography and Citations

Typst natively reads BibTeX `.bib` files — you can reuse the exact same `references.bib` you already maintain in Overleaf or Zotero.

Cite any entry with `@key`:
- The original TeX typesetting system was created by Donald Knuth @knuth1984.
- For modern programmable typesetting with Typst, see its creator's thesis @madje2022 alongside the classic LaTeX handbook @lamport1994.

#tip("Switch Citation Styles in One Line")[
  Change `style: "ieee"` to `"apa"`, `"chicago-author-date"`, `"vancouver"`, or any CSL style inside `#bibliography(...)`.
]

#bibliography("references.bib", title: "References", style: "ieee")
