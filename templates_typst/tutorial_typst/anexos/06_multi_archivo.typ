// anexos/06_multi_archivo.typ
#import "../config/estilo.typ": nota, color-acento

= Organización Multi-Archivo (Estilo Overleaf)

Cuando escribes una tesis o un informe largo, dividir el documento en carpetas mantiene todo ordenado. Así está organizado este mismo tutorial:

```text
tutorial_typst/
├── main.typ                      # Archivo maestro (#import + #include + índices)
├── config/
│   └── estilo.typ                # Plantilla, colores, cajas y variable x
├── capitulos/
│   ├── 01_de_latex_a_typst.typ
│   ├── 02_texto_y_formato.typ
│   ├── 03_matematicas.typ
│   ├── 04_tablas_y_figuras.typ
│   └── 05_programacion.typ
├── anexos/
│   ├── 06_multi_archivo.typ
│   ├── 07_bibliografia.typ
│   └── referencias.bib
└── img/
    ├── curva_gaussiana.png
    ├── comparativa_motores.png
    └── arquitectura_multifile.png
```

#figure(
  image("../img/arquitectura_multifile.png", width: 90%),
  caption: [Arquitectura modular de un proyecto multi-archivo en NaTexR.],
) <fig-arquitectura>

== ¿Cuándo usar `#include` vs `#import`?

#figure(
  table(
    columns: (auto, 1.2fr, 1.4fr),
    inset: 6pt,
    fill: (_, row) => if row == 0 { color-acento.lighten(85%) } else { none },
    table.header([*Instrucción*], [*Qué hace*], [*Ejemplo*]),
    [`#include`], [Pega el contenido renderizado del archivo (como `\input{}`).], [`#include "capitulos/01_intro.typ"`],
    [`#import`], [Trae variables, funciones y estilos para usarlos en el archivo actual.], [`#import "../config/estilo.typ": x, tip`],
  ),
  caption: [Diferencia entre `#include` e `#import` en Typst.]
) <tbl-include-import>

#nota("Cómo lo compila NaTexR")[
  Si abres y editas cualquier capítulo incluido en `main.typ` (como `capitulos/03_matematicas.typ`), NaTexR detecta automáticamente el `#include` en `main.typ` y compila el *proyecto completo* — sin tener que volver a `main.typ` cada vez.
]

Las referencias cruzadas atraviesan archivos sin problema: desde este anexo podemos apuntar a @tbl-equivalencias (Capítulo 1), @eq-gauss (Capítulo 3) o @tbl-dinamica (Capítulo 5).
