#set document(
  title: "Informe Técnico de Arquitectura y Rendimiento",
  author: "Equipo de Ingeniería de Sistemas",
)

#set page(
  paper: "a4",
  margin: (x: 2.2cm, y: 2.4cm),
  numbering: "1",
  header: context {
    if counter(page).get().first() > 1 [
      #set text(size: 8.5pt, fill: luma(110))
      Informe Técnico · NT-2026-04
      #h(1fr)
      Arquitectura de Compilación Concurrente
      #v(-0.4em)
      #line(length: 100%, stroke: 0.4pt + luma(200))
    ]
  },
)

#set text(lang: "es", size: 10.5pt)
#set par(justify: true, leading: 0.65em)
#set heading(numbering: "1.1.")

#show raw.where(block: true): it => block(
  width: 100%,
  fill: rgb("#0f172a"),
  inset: 10pt,
  radius: 4pt,
  text(fill: rgb("#e2e8f0"), size: 8.8pt, it),
)

// Cabecera de portada limpia en la primera página
#block(
  width: 100%,
  inset: 1.4em,
  radius: 6pt,
  fill: rgb("#f8fafc"),
  stroke: (top: 4pt + rgb("#0f766e"), rest: 0.6pt + luma(210)),
  [
    #text(size: 9pt, weight: "bold", fill: rgb("#0f766e"))[
      INFORME TÉCNICO · CÓDIGO NT-2026-04
    ]
    #v(0.4em)
    #text(size: 20pt, weight: "bold", fill: rgb("#0f172a"))[
      Evaluación de Latencia y Concurrencia en Motores de Composición Documental
    ]
    #v(0.6em)
    #grid(
      columns: (1fr, 1fr, 1fr),
      gutter: 1em,
      [
        #text(size: 8pt, fill: luma(110))[AUTORES] \
        #text(size: 9.5pt, weight: "semibold")[Equipo de Sistemas NaTex]
      ],
      [
        #text(size: 8pt, fill: luma(110))[FECHA] \
        #text(size: 9.5pt, weight: "semibold")[Diciembre de 2026]
      ],
      [
        #text(size: 8pt, fill: luma(110))[ESTADO] \
        #text(size: 9.5pt, weight: "semibold", fill: rgb("#0f766e"))[Aprobado · v2.0]
      ],
    )
  ],
)

#v(0.8em)
#outline(title: "Índice de Contenidos", indent: auto)
#v(0.8em)

= Resumen Ejecutivo

Este informe documenta las pruebas de carga realizadas sobre el nuevo servicio de compilación asíncrona basado en Rust y Tokio. El objetivo principal es garantizar tiempos de respuesta inferiores a 150 ms en ediciones incrementales de documentos técnicos medianos, manteniendo un aislamiento estricto de procesos y control de tiempo límite por petición.

= Arquitectura de Ejecución

Cada solicitud de compilación se ejecuta en un proceso hijo aislado con directorio de trabajo fijado al proyecto activo. En sistemas Windows se aplica la bandera `CREATE_NO_WINDOW` para evitar parpadeos de consola y se impone un límite de 60 segundos mediante temporizadores asíncronos.

```rust
use std::process::Stdio;
use tokio::process::Command;
use tokio::time::{timeout, Duration};

pub async fn run_isolated_build(exe: &str, cwd: &std::path::Path) -> Result<(), String> {
    let mut cmd = Command::new(exe);
    cmd.args(["compile", "--diagnostic-format", "human", "main.typ", "main.pdf"])
        .current_dir(cwd)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);

    let output = timeout(Duration::from_secs(60), cmd.output())
        .await
        .map_err(|_| "Tiempo límite excedido".to_string())?
        .map_err(|e| format!("Error de ejecución: {e}"))?;

    if output.status.success() { Ok(()) } else { Err("Fallo de compilación".into()) }
}
```

= Métricas de Rendimiento

La siguiente tabla recoge los tiempos medios ($p_{50}$) y el percentil 95 ($p_{95}$) medidos sobre 500 compilaciones consecutivas en estación de trabajo estándar.

#figure(
  table(
    columns: (1.4fr, 1fr, 1fr, 1fr),
    inset: 7pt,
    align: (left, right, right, right),
    stroke: 0.5pt + luma(185),
    fill: (_, row) => if row == 0 { rgb("#ccfbf1") } else if calc.odd(row) { luma(250) } else { white },
    [*Escenario de prueba*], [*Páginas*], [*$p_(50)$ (ms)*], [*$p_(95)$ (ms)*],
    [Documento mínimo], [1], [34], [48],
    [Informe con tablas y código], [8], [62], [89],
    [Apuntes con 40 ecuaciones], [15], [95], [134],
    [Memoria técnica extensa], [45], [210], [275],
  ),
  caption: [Latencia de compilación medida en frío y en caliente.],
)

= Recomendaciones Operativas

1. Mantener el binario del compilador en un directorio local verificable antes de recurrir al `PATH` del sistema.
2. Utilizar `kill_on_drop(true)` en todos los procesos hijos para evitar procesos huérfanos ante cancelaciones del cliente.
3. Registrar las advertencias del compilador por separado para no bloquear la visualización del PDF generado.
