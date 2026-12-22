#set document(
  title: "Currículum Vitae — Lucía Fernández",
  author: "Lucía Fernández",
)

#set page(
  paper: "a4",
  margin: (x: 1.8cm, y: 1.7cm),
)

#set text(lang: "es", size: 9.8pt, fill: rgb("#1e293b"))
#set par(justify: true, leading: 0.55em)

#let acento = rgb("#2563eb")

#let seccion(titulo) = {
  v(0.75em)
  text(size: 11pt, weight: "bold", fill: acento, tracking: 0.6pt)[#upper(titulo)]
  v(-0.55em)
  line(length: 100%, stroke: 1pt + acento)
  v(0.35em)
}

#let experiencia(puesto, empresa, periodo, ubicacion, puntos) = {
  grid(
    columns: (1fr, auto),
    [*#puesto* · #text(fill: rgb("#475569"))[#empresa]],
    [#text(size: 9pt, fill: luma(100))[#periodo | #ubicacion]],
  )
  v(0.2em)
  for p in puntos [
    - #p
  ]
  v(0.45em)
}

// Encabezado principal
#grid(
  columns: (1fr, auto),
  align: (left + horizon, right + horizon),
  [
    #text(size: 22pt, weight: "bold", fill: rgb("#0f172a"))[Lucía Fernández Gómez] \
    #text(size: 11pt, weight: "semibold", fill: acento)[Ingeniera de Software Senior · Sistemas Distribuidos y Rust]
  ],
  [
    #set text(size: 8.8pt, fill: rgb("#475569"))
    Madrid, España \
    `lucia.fernandez@ejemplo.dev` \
    `github.com/lucia-fernandez` \
    `+34 600 123 456`
  ],
)

#v(0.4em)
#block(
  width: 100%,
  inset: (x: 0.9em, y: 0.7em),
  fill: rgb("#f8fafc"),
  radius: 4pt,
  stroke: (left: 3pt + acento),
  [
    Ingeniera de software con más de 6 años de experiencia diseñando servicios concurrentes de baja latencia, compiladores y herramientas de productividad técnica. Especializada en Rust, Tokio, arquitecturas locales de alto rendimiento y automatización de flujos científicos.
  ],
)

#seccion("Experiencia Profesional")

#experiencia(
  "Ingeniera de Sistemas Principal",
  "Núcleo Digital S.L.",
  "2023 – Actualidad",
  "Madrid",
  (
    "Lideró la migración del motor de procesamiento documental de Python a Rust (Axum + Tokio), reduciendo la latencia media p95 de 420 ms a 68 ms.",
    "Diseñó el sistema de aislamiento de subprocesos multiplataforma con recuperación automática y análisis de diagnósticos en tiempo real.",
    "Mentorizó a un equipo de 5 desarrolladores en buenas prácticas de concurrencia, pruebas de integración y observabilidad con `tracing`.",
  ),
)

#experiencia(
  "Desarrolladora Backend Senior",
  "Aether Cloud Analytics",
  "2020 – 2023",
  "Barcelona (Remoto)",
  (
    "Implementó pipelines de ingestión de telemetría capaces de sostener 120 000 eventos/segundo con garantía de entrega al menos una vez.",
    "Optimizó consultas analíticas y serialización binaria, disminuyendo el consumo de memoria del clúster en un 38 %.",
  ),
)

#seccion("Formación Académica")

#grid(
  columns: (1fr, auto),
  [*Máster Universitario en Ingeniería del Software* · Universidad Politécnica de Madrid],
  [#text(size: 9pt, fill: luma(100))[2018 – 2020]],
)
#text(size: 9pt, fill: luma(90))[Trabajo de Fin de Máster: _Análisis estático de seguridad en memoria para sistemas embebidos_ (Matrícula de Honor).]

#v(0.4em)

#grid(
  columns: (1fr, auto),
  [*Grado en Ingeniería Informática* · Universidad Carlos III de Madrid],
  [#text(size: 9pt, fill: luma(100))[2014 – 2018]],
)

#seccion("Competencias Técnicas")

#grid(
  columns: (1fr, 1fr),
  gutter: 1.2em,
  [
    - *Lenguajes:* Rust, TypeScript, Python, C, SQL
    - *Frameworks y Runtime:* Tokio, Axum, Serde, WebAssembly
    - *Composición Científica:* Typst, LaTeX, Pandoc
  ],
  [
    - *Infraestructura:* Docker, Linux, GitHub Actions, Cloudflare Tunnels
    - *Bases de datos:* PostgreSQL, SQLite, Redis
    - *Idiomas:* Español (Nativo), Inglés (C1 Avanzado)
  ],
)

#seccion("Proyectos Destacados")

- *NaTexR Engine:* Entorno de edición científica local con compilación híbrida LaTeX/Typst, vista previa PDF instantánea y colaboración por voz.
- *Typst-Diag:* Biblioteca ligera en Rust para parsear diagnósticos humanos de Typst y mapear errores directamente en editores web.
