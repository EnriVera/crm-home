# DESIGN.md — CRM-HOME

> Autoridad visual del producto. Mundo visual **fijado por el usuario** (2026-12-07):
> Inter, Keyline Icons, verde como única acción primaria, zonas sin bordes
> (cambios de fondo + sombras suaves), grises OKLCH + 6 paletas elegibles.
> Este documento lo registra y operacionaliza. No es un menú de opciones: es la regla.
> Referencia de estilo: el registro Linear / Vercel / Raycast (inspiración tomada de
> `croffasia/itsaplan`, licencia AGPL-3.0: **solo inspiración, nunca copiar su código**).
> Modo de las superficies: **Operate** (app de gestión: lectura rápida, consistencia y
> expectativas nativas primero; la marca vive en detalles precisos). Login: puerta de
> entrada (onboarding liviano, cero fricción).
> Prototipo de referencia: canvas «CRM-HOME — mejora de diseño» (Tareas, Clientes, Apariencia).
> Aplica a `apps/web` (Nuxt + PrimeVue 5, ver `docs/PRD-v5.md`). `docs/DESIGN.md` baja
> estas reglas a cada pantalla de Tareas y Tiempo; si los dos chocan, gana este archivo.

## 1. Mundo visual

**Tesis:** una herramienta de trabajo serena y densa. Superficies monocromas, una
acción primaria por pantalla, ningún ornamento. La jerarquía la llevan el peso
tipográfico, el espacio y leves cambios de fondo, no cajas ni líneas. El verde
aparece solo donde hay algo que hacer o algo que confirmar.

**Estrategia de color:** *Restrained*: grises OKLCH sin tinte + un solo acento (verde).
El acento se usa **solo** en este elenco cerrado:

1. **Acción primaria**: relleno del único botón primario por pantalla
   (`Button` variante `primary`).
2. **Selección actual de navegación**: texto e ícono del item activo del sidebar
   (`NavItem` con `aria-current="page"`); el fondo del item activo es `selected`
   (gris), no verde.
3. **Foco visible**: anillo `outline-focus` de 2 px con offset 2 px.
4. **Éxito y algo en marcha**: mensajes de éxito inline (`StatusMessage` variante
   `success`), el estado «Hecho» de una tarea, el timer corriendo (píldora con
   `primary-subtle`, duración en `primary-text`, línea de «ahora» en la línea de
   tiempo) y las barras/anillos de progreso.
5. **Links inline**: anchors dentro de prosa o de breadcrumbs.

Nunca como decoración. La prueba: si un elemento no encaja en uno de los cinco
casos, no lleva verde.

**Colores de dato** (no son acento y no compiten con el verde): los 8 de proyectos,
clientes, etiquetas y tipos (`data-blue|green|pink|cyan|amber|purple|red|gray`),
estado «En curso» (`warning`), «En revisión» (`data-blue`), vencido (`error`),
prioridad urgente (`data-orange`), bloqueada (`data-rose`). Viven en `tokens.css`
como `data-*` y se usan solo como punto de 6–8 px, ícono, texto de estado, fondo al
16 % (avatar, bloque de tiempo) o la barra izquierda de 2 px de un bloque de la
línea de tiempo (codifica el proyecto). Nunca como relleno grande.

**Escena física:** freelancer en su escritorio, de día y de noche; la app se usa en
sesiones largas. Claro y oscuro son ciudadanos de primera clase, y cada paleta tiene
ambas versiones.

## 2. Tokens (fuente única: `apps/web/app/assets/css/tokens.css`)

Ningún valor de color, tipografía o sombra hardcodeado en componentes. Todo estilo
se define como token semántico en ese único archivo. Los valores se escriben en
`oklch()` (salvo los verdes de marca, en hex por exactitud).

### 2.1 Tokens semánticos: paleta Neutro (por defecto)

| Token | Claro | Oscuro | Uso |
| --- | --- | --- | --- |
| `background` | `oklch(0.985 0 0)` | `oklch(0.185 0 0)` | Fondo de página (nunca blanco ni negro puro) |
| `sidebar` | `oklch(0.965 0 0)` | `oklch(0.145 0 0)` | Columna de navegación |
| `zone` | `oklch(0.955 0 0)` | `oklch(0.205 0 0)` | Zona agrupadora: columna de kanban, panel lateral |
| `surface` | `oklch(0.998 0 0)` | `oklch(0.245 0 0)` | Superficie elevada: tarjeta, tabla, popover, modal |
| `fill` | `oklch(0.95 0 0)` | `oklch(0.29 0 0)` | Relleno discreto: chips, input de búsqueda, kbd |
| `hover` | `oklch(0.955 0 0)` | `oklch(0.25 0 0)` | Hover de filas, items y botones ghost |
| `selected` | `oklch(0.935 0 0)` | `oklch(0.27 0 0)` | Pestaña/segmento/item activo (fondo) |
| `text-primary` | `oklch(0.18 0 0)` | `oklch(0.965 0 0)` | Texto principal |
| `text-secondary` | `oklch(0.45 0 0)` | `oklch(0.72 0 0)` | Texto secundario, labels, metadatos |
| `primary` | `oklch(0.5023 0.1371 150.07)` | `#22c55e` | Relleno de la acción primaria |
| `primary-hover` | derivado (§2.3) | derivado (§2.3) | Hover y pressed del primario |
| `primary-foreground` | `#ffffff` | `oklch(0.16 0 0)` | Label sobre `primary` |
| `primary-subtle` | `rgb(21 128 61 / 10%)` | `rgb(34 197 94 / 12%)` | Fondo de la píldora del timer corriendo (único fondo verde permitido) |
| `primary-text` | = `primary` | = `primary-hover` | Verde como texto: nav activo, links, éxito |
| `focus` | = `primary` | = `primary-hover` | Anillo de foco visible |
| `error` | `oklch(0.505 0.21 27)` | `oklch(0.87 0.14 25)` | Error, vencido, borrar |
| `error-foreground` | `#ffffff` | `oklch(0.16 0 0)` | Label sobre un relleno `error` sólido (botón de borrar) |
| `error-fill` | `rgb(220 38 38 / 9%)` | `rgb(248 113 113 / 16%)` | Fondo del chip de vencido |
| `warning` | `oklch(0.463 0.12 72)` | `oklch(0.814 0.15 80)` | Atención sin bloqueo; estado «En curso» |
| `rule` | `rgb(0 0 0 / 44%)` | `rgb(255 255 255 / 44%)` | Línea fina, solo en la excepción del §4 |

El 44 % de `rule` no es gusto: cuando la línea es el **único** límite de un
control, WCAG 1.4.11 le exige 3:1 contra su superficie. Medido, 43 % no pasa
(2.95:1 en claro) y 44 % deja el peor par en 3.02:1. Por eso mismo, un bloque
que ya se separa con superficie y sombra **no** lleva además la línea: a este
alfa, sumar las dos lo hace leer como caja delineada, que es lo que el §4
evita.

### 2.2 Elevación

| Token | Claro | Oscuro | Uso |
| --- | --- | --- | --- |
| `shadow-sm` | `0 1px 2px rgb(0 0 0 / 6%)` | `0 1px 2px rgb(0 0 0 / 35%)` | Tarjeta en reposo, kbd |
| `shadow-md` | `0 1px 2px rgb(0 0 0 / 6%), 0 4px 12px rgb(0 0 0 / 5%)` | `0 1px 2px rgb(0 0 0 / 40%), 0 4px 12px rgb(0 0 0 / 25%)` | Tabla/panel elevado, tarjeta en hover |
| `shadow-lg` | `0 8px 28px rgb(0 0 0 / 12%)` | `0 8px 28px rgb(0 0 0 / 50%)` | Popover, menú, paleta de comandos, modal |

### 2.3 Paletas elegibles

Siete en total: **Neutro** (por defecto, la del §2.1) + seis. Cada paleta redefine
los tokens de color bajo `:root[data-palette="<id>"]` y
`:root[data-palette="<id>"].dark`, y retiñe el verde con el verde propio de la
paleta. Los tokens de elevación y de error/warning no cambian por paleta.

Valores núcleo (`background` · `sidebar` · `surface` · `selected` · `text-primary` ·
`text-secondary` · `primary` · `primary-foreground`):

| Paleta (`id`) | Claro | Oscuro |
| --- | --- | --- |
| Nord (`nord`) | `#eceff4` `#e5e9f0` `#f8f9fb` `#d8dee9` `#2e3440` `#4c566a` `oklch(0.4831 0.1048 136.09)` `#fff` | `#2e3440` `#272c36` `#3b4252` `#434c5e` `#eceff4` `#c0c7d4` `#a3be8c` `#2e3440` |
| Catppuccin (`catppuccin`) | `#eff1f5` `#e6e9ef` `#ffffff` `#dce0e8` `#4c4f69` `#5c5f77` `oklch(0.4834 0.1489 140.61)` `#fff` | `#1e1e2e` `#181825` `#313244` `#45475a` `#cdd6f4` `oklch(0.7844 0.0396 273.93)` `#a6e3a1` `#1e1e2e` |
| Gruvbox (`gruvbox`) | `#fbf1c7` `#f2e5bc` `#fdf6dc` `#ebdbb2` `#3c3836` `#5f554d` `#66620c` `#fff` | `#282828` `#1d2021` `#3c3836` `#504945` `#ebdbb2` `oklch(0.793 0.041 82.28)` `#b8bb26` `#282828` |
| Solarized (`solarized`) | `#fdf6e3` `#eee8d5` `#fffbf0` `#e6dfc8` `#073642` `#4f6369` `#586800` `#fff` | `#002b36` `#00212b` `#073642` `#0d4552` `#eee8d5` `#a3b1b1` `#859900` `#002b36` |
| Tokyo Night (`tokyo`) | `#e6e7ed` `#dcdee6` `#f2f3f7` `#d0d3de` `#343b58` `#565a6e` `oklch(0.4574 0.1244 134.5)` `#fff` | `#1a1b26` `#16161e` `#24283b` `#2f3549` `#c0caf5` `#9aa5ce` `#9ece6a` `#1a1b26` |
| One (`one`) | `#fafafa` `#f0f0f1` `#ffffff` `#e5e5e6` `#383a42` `#5c5f69` `oklch(0.4955 0.1177 143.41)` `#fff` | `#282c34` `#21252b` `#2f343e` `#3a404b` `#d7dae0` `oklch(0.7455 0.0199 265.94)` `#98c379` `#282c34` |

`zone`, `fill`, `hover` y `primary-hover` de cada paleta se derivan con **sintaxis
de color relativo**, no por mezcla:

```css
/* claro */                              /* oscuro */
--zone:  oklch(from var(--background) calc(l - 0.03) c h);   /* calc(l + 0.02), desde background */
--fill:  oklch(from var(--background) calc(l - 0.035) c h);  /* calc(l + 0.045), desde surface */
--hover: oklch(from var(--background) calc(l - 0.03) c h);   /* calc(l + 0.005), desde surface */
--primary-hover: oklch(from var(--primary) calc(l * 0.85) calc(c * 0.85) h);
                 /* oscuro: calc(l * 0.74 + 0.26) calc(c * 0.74) */
```

`color-mix` contra un ancla blanca o negra **no** sirve y no debe volver: un matiz
`0` se interpola y rota el tono de todo lo derivado, y escribirlo `none` depende
del motor — Chromium conserva el tono y WebKit no, con la zona pintada rojiza. La
sintaxis relativa dice la intención (mismo tono, mismo croma, un paso de
luminosidad) y no interpola nada.

Un color que no pasa el §2.4 se mueve **solo en luminosidad OKLCH**, manteniendo
tono y croma. Los valores de arriba ya son los medidos: ningún par bloqueante
queda por debajo del umbral en las 14 combinaciones.

### 2.4 Regla de contraste WCAG 2.2 AA (vinculante)

- Texto de cuerpo y `text-secondary` ≥ **4.5:1** sobre `background`, `sidebar`,
  `zone` y `surface`, en cada paleta y cada tema.
- Label sobre `primary` ≥ **4.5:1**. Por eso en claro el verde de relleno es
  oscuro (`oklch(0.5023 0.1371 150.07)`, ≈5:1 con blanco) y **nunca** `#16a34a`
  (≈3.3:1); en oscuro el relleno es un verde claro con label casi negro.
- Un relleno sólido lleva su propio label: `primary-foreground` sobre `primary`,
  `error-foreground` sobre `error`. `text-white` fijo sobre el `error` oscuro
  mide 2.27:1.
- La regla se verifica en `apps/web/tests/e2e/contrast.spec.ts`, que resuelve
  cada token en un motor real, compone el alfa y mide las 7 paletas × 2 temas.
  Es la única prueba válida: la tabla de este documento es referencia, no
  medición.
- `primary-text` ≥ 4.5:1 como texto pequeño (nav activo, links, éxito).
- `error` y `warning` ≥ 4.5:1 como texto pequeño sobre la página y sobre su chip.
- Elementos de UI no textuales (íconos solos, anillo de foco, barras de prioridad)
  ≥ **3:1**.
- **Foco visible canónico:** `outline: 2px solid var(--focus); outline-offset: 2px`.
  Jamás `outline: none` sin reemplazo equivalente.
- El contraste se **mide** (herramienta o test), no se estima a ojo.

## 3. Tipografía

- **Familia única: Inter** (`@fontsource-variable/inter` o equivalente
  self-hosted; nada desde un CDN en runtime). Lleva headings, labels, botones,
  cuerpo, datos e identificadores (`WEB-42` en Inter con `tabular-nums`). No hay
  pairing display/body. Única excepción: código dentro de texto enriquecido, en la
  pila monoespaciada del sistema (`ui-monospace, SFMono-Regular, Menlo, monospace`).
- **Escala fija en px/rem** (nada fluido): 11 · 12 · 13 · 14 (base) · 15 · 16 · 18 · 20 · 24 · 32.
  32 solo para la duración grande del timer en la vista Día.
  Cromo denso (nav, chips, tablas, toolbars): 12–14. Lectura (ayuda, legales): 16.
  Títulos de página: 15 en la barra superior de vistas, 20–24 en páginas de
  ajustes. No hay display sizes en superficies de gestión.
- **Interlineado:** cuerpo 1.45–1.6; títulos más apretados (1.25 a 24 px).
- **Tracking:** −0.006em en cuerpo; −0.02em desde 20 px.
- **Pesos:** 400 cuerpo, 500 labels/nav/chips, 600 títulos y acción primaria,
  700 excepcional (marca).
- Cifras en tablas y montos: `font-variant-numeric: tabular-nums`.
- Medida de prosa ≤ 65–75ch donde haya texto corrido.

## 4. Espaciado, forma y elevación

- Grilla de 4 px (spacing de tailwind). Relación por proximidad: dentro de un grupo
  < entre grupos < entre secciones. Padding de página 24 px en vistas densas
  (tablero, tabla), 32–56 px en páginas de ajustes.
- **Sin bordes primero.** Separar superficies, en este orden: espacio → cambio de
  fondo (`background` → `zone` → `surface`) → sombra suave (`shadow-*`). La
  diferencia entre capas es de 2–5 % de luminosidad.
- **Excepción de línea:** una `rule` de 1 px solo cuando las tres anteriores
  fallan (ej.: separar grupos en una página de ajustes, o el inferior de una
  cabecera de tabla muy larga). Nunca una caja gris alrededor de cada bloque.
- Sin tarjeta dentro de tarjeta. Sin franja de acento a la izquierda.
- Controles: inputs y búsqueda usan `fill` como fondo (sin borde); el foco los
  distingue con el anillo `focus`.
- **Radios:** 6 px chips, kbd, checkbox, celdas · 8 px botones, inputs, items de nav,
  filas en hover · 10 px tarjetas · 12 px zonas, tablas, paneles, popovers, menús,
  paleta, modales y drawer (solo esquinas del lado abierto) · 9999 px avatares y
  puntos. `padding ≥ radio`.
- **Alturas:** barra superior 44 px · botón/input normal 32 px, chico 26 px · item de
  nav 32 px · fila de lista densa (tareas) 36 px · encabezado de grupo 32 px · fila de
  hoja de horas 40 px · fila de tabla de entidades con dos líneas 52–56 px. Objetivo
  táctil ≥ 44 px en layouts de pantalla chica.
- **Barra izquierda de 2 px:** solo para codificar un dato (proyecto en un bloque de
  tiempo) o marcar el cursor del teclado en una lista (en `focus`). Nunca decorativa.

## 5. Temas y paletas

- **Tema:** estrategia de **clase** (`.dark` en `<html>`); `dark:` de tailwind
  responde a la clase vía `@custom-variant`. Opciones del usuario: Claro / Oscuro /
  Sistema (`prefers-color-scheme`).
- **Paleta:** atributo `data-palette="<id>"` en `<html>`; sin atributo = Neutro.
  Tema y paleta son independientes (7 × 2 combinaciones).
- Páginas públicas (login, OTP, legales) siguen `prefers-color-scheme` y paleta
  Neutro.
- Shell: tema y paleta se eligen en **Ajustes › Apariencia** (se guarda al instante
  y lo informa inline: «Guardado»); persistencia hoy en `localStorage`, mañana en la
  cuenta (`user_theme`, `user_palette`): una sola frontera de tema absorbe el cambio.
- Script inline anti-FOUC en el `<head>` (Nuxt: `app.head` en `nuxt.config.ts`) que
  aplica clase y atributo antes del primer pintado.
- El preset de PrimeVue (generado desde `tokens.css`, PRD-v5) referencia las
  variables CSS (`var(--…)`): tema y paleta cambian sin regenerar el preset.
- Todo componente se verifica en claro y oscuro con **Neutro y al menos una paleta
  cálida (Gruvbox o Solarized)**; ninguno asume fondo claro ni gris puro.

## 6. Componentes, vistas y estados

- Todo componente interactivo tiene: **default, hover, focus, active, disabled,
  loading, error** (no se entregan a medias).
- Una **única acción primaria por pantalla** (verde sólido). El resto son ghost
  (transparente → `hover`) o secundarios (`fill`), con `text-primary` /
  `text-secondary`, sin acento.
- **Shell:** sidebar en `sidebar` con selector de espacio de trabajo arriba, grupos
  con título pequeño (`text-secondary`, 12 px) y la cuenta abajo. Barra superior
  con botón de colapsar, título, búsqueda «Buscar o ejecutar un comando… ⌘K»,
  notificaciones, tema y la acción primaria.
- **Vistas de colecciones** (tareas; luego clientes y finanzas donde aplique):
  pestañas **Tablero · Tabla · Línea de tiempo · Calendario** + vistas guardadas +
  «Nueva vista»; a la derecha **Filtrar** y **Mostrar** (agrupar, ordenar, campos
  visibles). La pestaña activa usa `selected`.
- **Tarjeta de tarea:** ID (`TAR-21`), barras de prioridad, ícono de estado + título,
  chips (vencimiento, etiquetas con punto de color), cliente + avatar. Selección
  múltiple → barra de acciones flotante (`surface` + `shadow-lg`).
- **Paleta de comandos** (⌘K) como popover `shadow-lg`; menú contextual con clic
  derecho para las acciones de la tarjeta/fila.
- Mismo vocabulario en todas las pantallas: misma forma de botón, mismo control,
  mismo set de íconos. Si «guardar» se ve distinto en dos lugares, uno está mal.
- Mensajes de estado inline (tokens `error` / `primary-text`), nunca toasts para
  errores de formulario. Estados vacíos que enseñan (qué aparecerá aquí + CTA),
  nunca «no hay nada».
- **Íconos: Keyline Icons** (colección Iconify `keyline-icons`, MIT, 24×24, trazo).
  - Solo la variante de trazo base (sin `-duotone`, `-fill`, `-sharp`, `-two-tone`).
  - Se **vendorizan** en `apps/web/app/shared/vendor/icons/` como unión cerrada
    `IconName` (subconjunto usado, cuerpos SVG locales): sin llamadas a la API de
    Iconify en runtime. Se registran con `addCollection` de `@iconify/vue` desde ese
    subconjunto local; `primeicons` no se instala y los slots de ícono de PrimeVue
    reciben ese componente.
  - Tamaños: 18 px en nav, 16 px en barras y botones, 14 px dentro de filas, 12 px
    dentro de chips; trazo 1.75 a esos tamaños. Color `currentColor`.
  - Ícono + label en el nav expandido; ícono solo (con `aria-label`) en el
    colapsado y en botones de ícono.
  - **Estado y prioridad** son SVG propios de 14 px dibujados en la grilla de Keyline
    (trazo 1.75), porque deben leerse como un sistema. El color lo da la categoría:
    backlog círculo punteado (`text-secondary`) · sin empezar círculo vacío
    (`text-secondary`) · en curso medio relleno (`warning`) · en revisión ¾
    (`data-blue`) · hecha relleno con check (`primary-text`) · cancelada relleno con
    cruz (`text-secondary`). Prioridad: tres barras crecientes (activas en
    `text-primary`/`text-secondary`, inactivas tenues); urgente, cuadrado con `!` en
    `data-orange`.

## 7. Motion

- Hover y cambios de estado 120–200 ms; aparición de popovers/paneles 200–300 ms.
  Solo para **comunicar estado** (hover, colapso del sidebar, arrastre en el
  tablero, aparición de mensajes). Nada decorativo, nada coreografiado al cargar.
- Animar solo `transform`, `opacity`, `background-color` y `box-shadow`.
- Respeta `prefers-reduced-motion`.

## 8. Qué NO hacer (bans absolutos)

- No verde fuera de los cinco usos del §1: no en ghost buttons, fondos de item
  activo, cabeceras de grupo, caret de input, chips, barras de reportes ni fill del
  skip-link. El único fondo verde no sólido es `primary-subtle` del timer.
- No dos señales cromáticas para el mismo hecho visual.
- Ningún color, fuente o sombra fuera de `tokens.css`.
- No bordes de 1 px para separar regiones (ver excepción del §4); no cajas grises
  alrededor de cada bloque; no card-in-card; no franjas de acento.
- No sombras duras ni de color; solo los tres niveles `shadow-*`.
- Ninguna librería de UI importada fuera de `app/shared/vendor/` (PRD-v5 D-v5-2).
- No otra familia tipográfica; no gradientes decorativos; no glassmorphism; no
  icon tiles genéricos; no mezclar sets de íconos ni variantes de Keyline.
- No código copiado de `itsaplan` u otros proyectos AGPL/GPL.
- No modales como primera opción: agotar alternativas inline/progresivas.
- No más de una acción primaria por pantalla.
- No reinventar affordances estándar (scrollbars custom, form controls exóticos);
  el producto es Operate: la familiaridad ganada es la feature.
- No texto blanco sobre `#16a34a` ni ningún par que no pase el §2.4.
- No estados de interfaz entregados por la mitad (un botón sin disabled/loading
  es un componente sin terminar).
