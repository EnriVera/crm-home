# Rediseño 2026 de `apps/web` (preliminar)

Fuentes exactas del canvas «CRM Home: rediseño (preliminar)», aprobado como preliminar el
2026-12-22 y ampliado el 2026-12-25 (marca índigo, Login, Code y Setup):
https://claude.ai/artifact/E2d3vXy9qpTSKRnwGxsuWf (privado del dueño del producto).

Las reglas que se derivan de estas maquetas, separadas en "hoy" y "objetivo", viven en el
`DESIGN.md` de la raíz del repo, que es la autoridad visual. Lo que las maquetas muestran
y la app no tiene está listado como planificado en `PRODUCT.md`.

## Pantallas

| # | Pantalla | Archivo |
| --- | --- | --- |
| 1 | Tasks, vista lista (página de proyecto, lista agrupada por estado) | `Main.dc.html` |
| 2 | Tasks, panel de tarea abierto (panel lateral no modal) | `Detail.dc.html` |
| 3 | Tasks, nueva tarea (mismo panel vacío, pie Cancel / Create, sin Activity) | `Create.dc.html` |
| 4 | Dashboard (gráficos de todos los módulos) | `Dashboard.dc.html` |
| 5 | Incomes | `Incomes.dc.html` |
| 6 | Timer | `Timer.dc.html` |
| 7 | Settings (Account: Profile, Appearance; Workspace: Task states, Types, Categories, Apps, Currencies) | `Settings.dc.html` |
| 8 | Login (solo email, "Welcome back", Continue; pantalla partida con panel de marca) | `Login.dc.html` |
| 9 | Code (OTP de 6 dígitos en 3 + 3, Change email, Verify, Back, reenvío) | `Code.dc.html` |
| 10 | Setup (primer uso: nombre, workspace, idioma, moneda, tema, invitaciones) | `Setup.dc.html` |

## Otros archivos

- `generate.ts`: el generador. El objeto `C` tiene cada valor de color; `helmet`,
  `extraCss`, `tipCss` y `authCss` tienen el CSS de cada componente; `LABEL`, el matiz de
  cada etiqueta. Es la fuente de valores.
- `canvas.json`: índice del canvas, posición de cada pantalla y las notas. Las notas `n1`,
  `n4`, `n5` y `n6` listan lo que la app todavía no tiene; `n2`, lo que reutiliza; `n3`,
  las decisiones de diseño.
- `keyline-icons.json`: los dibujos Keyline que usan las maquetas.

## Regenerar

```sh
bun docs/design/redesign-2026/generate.ts
```

Escribe los diez `.dc.html` junto al script.

## Cómo leer los `.dc.html`

Necesitan el runtime del canvas para renderizar (cargan `./support.js`, que no está en el
repo, y usan elementos como `<x-dc>` y `<sc-if>`): abiertos en un navegador no se ven
completos. Sus estilos inline sí son la especificación exacta de medidas, colores y
radios. La fuente Inter se carga desde Google Fonts solo para el canvas; la app la sirve
self-hosted.

El copy de UI de las maquetas está en inglés por decisión del rediseño; la app hoy habla
español (ver `PRODUCT.md`, Idioma de UI).
