// ============================================================================
// config/style.typ — Global variables, visual theme, and reusable components
// ============================================================================

#let author = "NaTexR Team"
#let accent-color = rgb("#FF6B35")
#let info-color = rgb("#0284C7")
#let ok-color = rgb("#059669")
#let theorem-color = rgb("#6D28D9")

// Shared example variable: try changing this number (e.g. 2 -> 5)
// and watch formulas, examples, and tables recalculate across the ENTIRE PDF.
#let x = 2

// Main document template (equivalent to a .sty preamble in LaTeX)
#let apply-guide(
  title: "",
  subtitle: "",
  author: "",
  course: "",
  doc,
) = {
  set document(title: title, author: author)
  set page(
    paper: "a4",
    margin: (x: 2cm, top: 2.1cm, bottom: 2cm),
    numbering: "1 / 1",
    header: context {
      if counter(page).get().first() > 1 [
        #set text(size: 8.5pt, fill: luma(110))
        #title #h(1fr) #course
        #v(-4pt)
        #line(length: 100%, stroke: 0.4pt + luma(210))
      ]
    },
    footer: context {
      if counter(page).get().first() > 1 [
        #set text(size: 8.5pt, fill: luma(110))
        #line(length: 100%, stroke: 0.4pt + luma(210))
        #v(-4pt)
        Built in NaTexR with Typst #h(1fr) Page #counter(page).display("1 of 1", both: true)
      ]
    },
  )

  set text(font: "New Computer Modern", size: 9.8pt, lang: "en")
  set heading(numbering: "1.1")
  set math.equation(numbering: "(1)")
  set par(justify: true, leading: 0.6em)

  // Styling for level-1 headings
  show heading.where(level: 1): it => {
    v(10pt)
    block(below: 8pt)[
      #text(size: 14.5pt, weight: "bold", fill: accent-color.darken(10%))[
        #if it.numbering != none {
          [#counter(heading).display(it.numbering) #h(6pt)]
        }
        #it.body
      ]
      #v(-4pt)
      #line(length: 100%, stroke: 1pt + accent-color.lighten(45%))
    ]
  }

  // Styling for inline and block code
  show raw.where(block: false): box.with(
    fill: luma(240),
    inset: (x: 3pt, y: 0pt),
    outset: (y: 2pt),
    radius: 3pt,
  )
  show raw.where(block: true): block.with(
    width: 100%,
    fill: rgb("#F8FAFC"),
    stroke: 0.6pt + rgb("#CBD5E1"),
    inset: 9pt,
    radius: 5pt,
  )

  // Clean university-grade cover page
  align(center)[
    #v(2.6cm)
    #rect(
      fill: accent-color.lighten(88%),
      stroke: 0.8pt + accent-color,
      radius: 99pt,
      inset: (x: 12pt, y: 4pt),
    )[
      #text(size: 8.5pt, weight: "bold", fill: accent-color.darken(15%))[#upper(course)]
    ]
    #v(0.7cm)
    #text(size: 27pt, weight: "bold", fill: rgb("#111827"))[#title]
    #v(0.35cm)
    #text(size: 13pt, fill: luma(90))[#subtitle]
    #v(1cm)
    #line(length: 40%, stroke: 1.8pt + accent-color)
    #v(1cm)
    #text(size: 11pt, weight: "bold")[#author] \
    #v(3pt)
    #text(size: 10pt, fill: luma(100))[#datetime.today().display("[year]-[month]-[day]")]
    #v(1.8cm)
    #block(
      width: 82%,
      fill: rgb("#FFF7ED"),
      stroke: (left: 3pt + accent-color, rest: 0.6pt + rgb("#FED7AA")),
      radius: 6pt,
      inset: 12pt,
    )[
      #align(left)[
        *Getting the most out of NaTexR:*
        + Toggle *Live* above the right preview pane for instant rebuilds.
        + Browse any file in the sidebar (`config/`, `chapters/`, `appendices/`, `img/`).
        + Try changing `x = #x` in `config/style.typ` and watch the whole PDF update.
        + *Double-click* any paragraph in the preview to jump to its exact source line.
      ]
    ]
  ]

  pagebreak()
  doc
}

// --- Reusable callout & comparison components ---

#let note(title, body) = block(
  width: 100%,
  breakable: false,
  fill: rgb("#F0F9FF"),
  stroke: (left: 3pt + info-color, rest: 0.5pt + rgb("#BAE6FD")),
  radius: 5pt,
  inset: 10pt,
  above: 9pt,
  below: 9pt,
)[
  #text(weight: "bold", fill: info-color.darken(15%))[#title] \
  #body
]

#let tip(title, body) = block(
  width: 100%,
  breakable: false,
  fill: rgb("#ECFDF5"),
  stroke: (left: 3pt + ok-color, rest: 0.5pt + rgb("#A7F3D0")),
  radius: 5pt,
  inset: 10pt,
  above: 9pt,
  below: 9pt,
)[
  #text(weight: "bold", fill: ok-color.darken(15%))[#title] \
  #body
]

#let theorem(title, body) = block(
  width: 100%,
  breakable: false,
  fill: rgb("#F5F3FF"),
  stroke: (left: 3pt + theorem-color, rest: 0.5pt + rgb("#DDD6FE")),
  radius: 5pt,
  inset: 10pt,
  above: 9pt,
  below: 9pt,
)[
  #text(weight: "bold", fill: theorem-color)[Theorem (#title).] #emph(body)
]

// Compact side-by-side LaTeX vs Typst comparison card
#let eq-card(latex-code, typst-code) = grid(
  columns: (1fr, 1fr),
  gutter: 8pt,
  block(width: 100%, fill: rgb("#FEF2F2"), stroke: 0.5pt + rgb("#FECACA"), radius: 4pt, inset: 7pt)[
    #text(size: 7.5pt, weight: "bold", fill: rgb("#B91C1C"))[LATEX] \
    #raw(latex-code, lang: "tex")
  ],
  block(width: 100%, fill: rgb("#ECFEFF"), stroke: 0.5pt + rgb("#A5F3FC"), radius: 4pt, inset: 7pt)[
    #text(size: 7.5pt, weight: "bold", fill: rgb("#0E7490"))[TYPST] \
    #raw(typst-code, lang: "typ")
  ],
)
