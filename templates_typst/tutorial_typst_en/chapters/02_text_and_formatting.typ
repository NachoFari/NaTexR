// chapters/02_text_and_formatting.typ
#import "../config/style.typ": tip

= Text, Formatting, and Page Layout

== Headings and Hierarchy
Headings use `=` signs: `= Level 1`, `== Level 2`, `=== Level 3`. For an *unnumbered* heading (such as a Preface), write `#heading(numbering: none)[Title]`.

== Emphasis, Lists, Links, and Footnotes
- Combine *bold*, _italic_, *_both_*, #underline[underline], #strike[strikethrough], and #highlight[highlighted text].
- Add footnotes directly with `#footnote[...]`#footnote[Footnotes really are this simple in Typst!].
- Hyperlinks work out of the box: #link("https://typst.app/docs")[Official Typst Documentation].
- Nest lists naturally with indentation:
  + First step: configure layout with `#set page(...)` and `#set text(...)`.
  + Second step: organize chapters cleanly using `#include`.
    - Sub-note A
    - Sub-note B

== Code Blocks
Wrap code in triple backticks with a language tag to get automatic syntax highlighting:

```python
def fibonacci(n):
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return a
```

== Multi-Column Layout
Perfect for lecture notes, cheat sheets, or IEEE papers. Instead of `multicol`, simply write `#columns(2)[...]`:

#columns(2, gutter: 14pt)[
  *Column 1.* `#set` rules define defaults going forward. For instance, `#set text(lang: "en")` enables English hyphenation and smart punctuation across the document.

  #colbreak()

  *Column 2.* `#show` rules transform how an element is rendered. In `config/style.typ`, `#show heading.where(level: 1)` adds the orange accent rule under every chapter title.
]

#tip("Editor Shortcut in NaTexR")[
  Press `Ctrl + /` to toggle `//` comments on the selected lines, and `Alt + Z` to enable or disable soft word wrap.
]
