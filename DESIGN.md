# DESIGN.md: CRM-HOME

> Autoridad visual de `apps/web`. Describe lo que el código hace hoy, no lo que el
> producto promete. Cada regla nombra el archivo o el test que la sostiene: una frase
> que no se puede comprobar contra el repositorio no es una regla.
> Se reescribió al cerrar la feature de `odd/tasks/linear-rize-redesign.md` (T18). La
> versión anterior describía un producto que ya no existe.
> Modo de las superficies: Operate (lectura rápida, consistencia, expectativas nativas).
> `docs/DESIGN.md` baja estas reglas a cada pantalla y sigue describiendo `apps/web-v3`;
> si los dos chocan, gana este archivo.
> Los comentarios del código citan los números de sección de este archivo (`§2`, `§2.4`,
> `§4`, `§5`): mover una sección es romper esas citas.

## 1. Mundo visual

**Tesis.** Una herramienta de trabajo serena y densa. Superficies neutras, una acción
primaria por pantalla, ningún ornamento. La jerarquía la llevan el peso tipográfico, el
espacio y los cambios de fondo.

**Estrategia de color.** Neutros sin tinte más un solo verde, declarado una vez para
toda la app (§2.5). El verde aparece solo en estos cinco lugares, y cada uno se cuenta
con un `rg` sobre `app/**/*.vue`:

1. **Relleno sólido de la acción primaria.** `bg-primary` con `text-primary-foreground`
   (19 usos) y `bg-primary-hover` en el hover (15 usos).
2. **Verde como texto.** `text-primary-text` (45 usos). `text-primary` no tiene ningún
   uso: el verde nunca se pinta como texto con el token de relleno.
3. **Par suave.** `bg-primary-subtle` con `text-primary-text` (21 usos): avatares,
   chips seleccionados, la píldora del timer corriendo, los avisos de configuración.
4. **Borde verde.** `focus:border-primary` en los campos (27 usos) y cuatro estados
   seleccionado o corriendo (`color-swatches.vue`, `palette-swatch.vue`, `timer-bar.vue`,
   `config-type-drawer.vue`); `border-primary-hover` en 9 usos.
5. **Anillo de foco.** `outline-focus` (44 usos, §11).

Nunca como decoración. Si un elemento no encaja en uno de los cinco casos, no lleva verde.

**Colores de dato.** Ocho tokens `--color-data-*` (blue, green, pink, cyan, amber,
purple, red, gray) con su par `--color-data-*-fg` para el texto sobre un chip sólido
(`tokens.css`). Son datos, no acento, y no compiten con el verde. No existen
`data-orange` ni `data-rose`: las versiones anteriores de este documento los nombraban
y ningún token los declara.

**Escena física.** Freelancer en su escritorio, de día y de noche, en sesiones largas.
Claro y oscuro son ciudadanos de primera clase y las siete paletas tienen ambas
versiones.

## 2. Tokens

Fuente única: `apps/web/app/assets/css/tokens.css`. `main.css` mapea esos tokens al
`@theme` de Tailwind con los mismos nombres semánticos. El archivo de tokens no está
dentro de una capa de cascada, así que la capa `theme` nunca lo pisa.

### 2.0 Un valor, un nombre: no hay capa de alias

La app tuvo un segundo juego de nombres (`bg`, `surface-2`, `border`, `text`, `text-2`,
`accent`, `accent-hover`, `accent-fg`, `success`) que apuntaba a los mismos valores.
Dos nombres para un valor es la raíz de los hallazgos de consistencia: un componente
pintaba con `text-text` y el de al lado con `text-text-primary`, y ningún refactor podía
distinguirlos. La capa se borró y hoy se sostiene con dos guardas:

- `tests/unit/token-aliases.test.ts` lee `main.css` y falla si el `@theme` declara
  cualquiera de los nueve alias, o si falta uno de los veinte nombres semánticos.
- La regla `app/no-legacy-token-utilities` de `apps/web/eslint.config.ts` (Guard 3) cruza
  utilidad de color con nombre de token, así que `divide-border` y `border-b-accent`
  tampoco se escapan. Es un plugin propio porque el recorrido de ESLint nunca entra al
  template de un SFC.

Dos consecuencias que conviene no perder de vista:

- `--color-success` no existe. "Éxito" era el verde de marca con otro nombre, y un
  producto con acento verde no puede tener un segundo verde para "salió bien". El único
  call site que quedaba pinta con `primary-text`.
- Guard 3 tiene un `ignores` temporal sobre `app/ui/organisms/finance-drawers/**`. Los
  cuatro drawers siguen usando utilidades que ya no existen en el `@theme`
  (`border-border`, `bg-accent`, `text-text`, `text-text-2`) y por lo tanto no pintan.
  El barrido que las migra es dueño de borrar ese `ignores`.

### 2.1 Tokens semánticos: paleta Neutro (por defecto)

| Token | Claro | Oscuro | Uso |
| --- | --- | --- | --- |
| `background` | `oklch(0.985 0 0)` | `oklch(0.185 0 0)` | Fondo de página |
| `sidebar` | `oklch(0.965 0 0)` | `oklch(0.145 0 0)` | Columna de navegación |
| `surface` | `oklch(0.998 0 0)` | `oklch(0.245 0 0)` | Superficie elevada: panel, tabla, popover, diálogo |
| `selected` | `oklch(0.935 0 0)` | `oklch(0.27 0 0)` | Fondo del item, pestaña o segmento activo |
| `text-primary` | `oklch(0.18 0 0)` | `oklch(0.965 0 0)` | Texto principal |
| `text-secondary` | `oklch(0.45 0 0)` | `oklch(0.72 0 0)` | Texto secundario, labels, metadatos |
| `zone` | derivado de `background` | derivado de `background` | Zona agrupadora |
| `fill` | derivado de `background` | derivado de `surface` | Relleno discreto: chips, inputs, kbd |
| `hover` | derivado de `background` | derivado de `surface` | Hover de filas, items y botones ghost |
| `primary` | `#166534` | `#22c55e` | Relleno de la acción primaria (§2.5) |
| `primary-hover` | derivado de `primary` | derivado de `primary` | Hover y pressed del primario |
| `primary-foreground` | `#ffffff` | `oklch(0.16 0 0)` | Label sobre `primary` |
| `primary-subtle` | `color-mix(in oklch, var(--primary) 10%, transparent)` | `… 12% …` | Fondo del par suave (§1.3) |
| `primary-text` | `var(--primary)` | `var(--primary-hover)` | Verde como texto |
| `focus` | `var(--primary)` | `var(--primary-hover)` | Anillo de foco visible |
| `error` | `oklch(0.505 0.21 27)` | `oklch(0.87 0.14 25)` | Error, vencido, borrar |
| `error-fill` | `rgb(220 38 38 / 9%)` | `rgb(248 113 113 / 16%)` | Fondo del chip de error |
| `error-foreground` | `#ffffff` | `oklch(0.16 0 0)` | Label sobre un relleno `error` sólido |
| `warning` | `oklch(0.463 0.12 72)` | `oklch(0.814 0.15 80)` | Atención sin bloqueo |
| `rule` | `rgb(0 0 0 / 44%)` | `rgb(255 255 255 / 44%)` | Línea fina de 1 px |

Los tokens derivados usan sintaxis de color relativo, no mezcla:

```css
/* claro */                                                  /* oscuro */
--zone:  oklch(from var(--background) calc(l - 0.03) c h);   /* calc(l + 0.02) */
--fill:  oklch(from var(--background) calc(l - 0.035) c h);  /* desde surface, calc(l + 0.045) */
--hover: oklch(from var(--background) calc(l - 0.03) c h);   /* desde surface, calc(l + 0.005) */
--primary-hover: oklch(from var(--primary) calc(l * 0.85) calc(c * 0.85) h);
/* oscuro: calc(l * 0.74 + 0.26) calc(c * 0.74) */
```

`color-mix` contra un ancla blanca o negra no sirve y no debe volver: un matiz `0` se
interpola y rota el tono de todo lo derivado (el `--primary-hover` oscuro resolvía a
116.67° en vez de 149.57°, medido en Chromium), y escribirlo `none` depende del motor
(la `zone` de Tokyo salía rojiza en el Chromium de Playwright). La sintaxis relativa
dice la intención, mismo tono y mismo croma con un paso de luminosidad, y no interpola
nada.

### 2.2 Elevación

| Token | Claro | Oscuro | Uso |
| --- | --- | --- | --- |
| `shadow-sm` | `0 1px 2px rgb(0 0 0 / 6%)` | `0 1px 2px rgb(0 0 0 / 35%)` | kbd, elevación mínima |
| `shadow-md` | `0 1px 2px rgb(0 0 0 / 6%), 0 4px 12px rgb(0 0 0 / 5%)` | `… 40% … 25%` | Panel elevado |
| `shadow-lg` | `0 8px 28px rgb(0 0 0 / 12%)` | `0 8px 28px rgb(0 0 0 / 50%)` | Popover, paleta de comandos, hoja de atajos, drawer |

`main.css` mapea además `--shadow` a `shadow-sm` y `--shadow-elevation` a `shadow-lg`.
No hay un cuarto nivel.

### 2.3 Paletas elegibles

Siete: Neutro (por defecto, la del §2.1) más seis. Cada paleta declara **solo neutros**
(`background`, `sidebar`, `surface`, `selected`, `text-primary`, `text-secondary`) bajo
`:root[data-palette="<id>"]` y `:root[data-palette="<id>"].dark`. El acento, sus
derivados, la elevación y `error`/`warning` son globales y no cambian por paleta.
Los ids viven en `app/domain/theme/palettes.ts`, y `tests/unit/palettes.test.ts` verifica
que cada id del store tenga sus dos selectores en `tokens.css` y que `tokens.css` no
declare una paleta que el store no conoce.

| Paleta (`id`) | `background` | `sidebar` | `surface` | `selected` | `text-primary` | `text-secondary` |
| --- | --- | --- | --- | --- | --- | --- |
| Nord (`nord`) | `#eceff4` / `#2e3440` | `#e5e9f0` / `#272c36` | `#f8f9fb` / `#3b4252` | `#d8dee9` / `#434c5e` | `#2e3440` / `#eceff4` | `#4c566a` / `#c0c7d4` |
| Catppuccin (`catppuccin`) | `#eff1f5` / `#1e1e2e` | `#e6e9ef` / `#181825` | `#ffffff` / `#313244` | `#dce0e8` / `#45475a` | `#4c4f69` / `#cdd6f4` | `#5c5f77` / `oklch(0.7844 0.0396 273.93)` |
| Gruvbox (`gruvbox`) | `#fbf1c7` / `#282828` | `#f2e5bc` / `#1d2021` | `#fdf6dc` / `#3c3836` | `#ebdbb2` / `#504945` | `#3c3836` / `#ebdbb2` | `#5f554d` / `oklch(0.793 0.041 82.28)` |
| Solarized (`solarized`) | `#fdf6e3` / `#002b36` | `#eee8d5` / `#00212b` | `#fffbf0` / `#073642` | `#e6dfc8` / `#0d4552` | `#073642` / `#eee8d5` | `#4f6369` / `#a3b1b1` |
| Tokyo Night (`tokyo`) | `#e6e7ed` / `#1a1b26` | `#dcdee6` / `#16161e` | `#f2f3f7` / `#24283b` | `#d0d3de` / `#2f3549` | `#343b58` / `#c0caf5` | `#565a6e` / `#9aa5ce` |
| One (`one`) | `#fafafa` / `#282c34` | `#f0f0f1` / `#21252b` | `#ffffff` / `#2f343e` | `#e5e5e6` / `#3a404b` | `#383a42` / `#d7dae0` | `#5c5f69` / `oklch(0.7455 0.0199 265.94)` |

Cada celda es `claro / oscuro`. Los tres `text-secondary` oscuros escritos en `oklch()`
están subidos de luminosidad para llegar a 4.5:1 sobre `selected`; el comentario de
`tokens.css` dice de qué valor se subió cada uno.

La rampa de marca `--color-primary-50` a `--color-primary-900` se deriva de `--primary`
con la misma sintaxis relativa. Su único consumidor es el preset de PrimeVue
(`app/shared/vendor/primevue/preset.ts`): ningún `.vue` la referencia, y
`tests/unit/brand-ramp.test.ts` lo verifica recorriendo todos los `.vue` de `app/`.

### 2.4 Regla de contraste WCAG 2.2 AA (vinculante)

El contraste se mide, no se estima. La prueba es
`apps/web/tests/e2e/contrast.spec.ts`, que carga `tokens.css` en un navegador real
(jsdom no calcula `color-mix()` ni la sintaxis de color relativo), convierte cada token
a sRGB con un canvas de 1x1, compone el alfa y compara luminancias en las 7 paletas por
2 temas. La página medida lleva solo `tokens.css`: lo que se mide es la hoja de estilos
como está en el disco.

Umbrales: 4.5:1 para texto, 3:1 para elementos no textuales.

Pares que el test mide, todos bloqueantes salvo el último grupo:

- `text-primary` y `text-secondary` sobre `background`, `sidebar`, `zone`, `surface`,
  `fill`, `hover` y `selected`.
- `primary-foreground` sobre `primary` y sobre `primary-hover`; `primary` sobre
  `background`.
- `primary-text` sobre `background`, `surface`, `selected`, `zone`, `sidebar` y `fill`.
- `error` sobre `background`, `surface`, `zone` y `fill`, y sobre su propio chip
  (`error-fill` sobre `background` y sobre `surface`).
- `error-foreground` sobre `error`.
- `warning` sobre `background`, `zone` y `surface`, y sobre su chip al 10 % sobre
  `surface` y sobre `zone`.
- `focus` sobre las siete superficies, a 3:1.
- El borde del chip de `warning` sobre el chip y sobre `surface`, a 3:1.
- `rule` sobre `background`, `sidebar`, `zone`, `surface`, `fill` y `selected`, a 3:1.
- Asesorados, no rompen el test: `error-fill` sobre `background`, `sidebar`, `surface` y
  `selected` a 3:1. `error-fill` es el fondo de un chip, no un límite.

El mismo archivo tiene dos pruebas más:

- El acento es el mismo verde en las siete paletas: `#166534` en claro y `#22c55e` en
  oscuro, con un único `primary-foreground` por tema.
- Los dos componentes que pintan con estos tokens no pueden volver a un color fijo:
  `client-drawer.vue` usa `bg-error` con `text-error-foreground` y no `text-white`;
  `transfer-drawer.vue` usa `border-warning` y no `border-warning/40`.

Y una aserción de existencia: los veinte tokens que el test mide tienen que estar
declarados en `tokens.css`. Un token que no existe no se puede medir, y el test lo dice
en vez de medir el color heredado por accidente.

**El par suave tiene regla, y una frontera.** `primary-text` sobre `primary-subtle` se
usa en 21 lugares. Medido en Chromium sobre las siete paletas y los dos temas con el
método del test, aguanta 4.5:1 sobre `background` (4.98:1 en el peor caso) y sobre
`surface` (4.65:1), que son los fondos donde se pinta: esos dos entran en `PAIRS` como
bloqueantes. **No aguanta sobre `selected`** (Nord oscuro 4.07:1, Catppuccin oscuro
4.28:1, Gruvbox oscuro 4.17:1, Tokyo claro 4.16:1) **ni sobre `fill`** (Nord oscuro
3.94:1, Gruvbox oscuro 4.49:1), así que esos dos entran como consultivos: se miden y se
reportan, pero no rompen, porque el par no se pinta ahí. La píldora del run corriendo de
`/time` era el único caso real —sobre la fila seleccionada— y ahora usa `bg-surface`
cuando la fila está seleccionada. El acento global no se movió (§2.5).

### 2.5 El acento: un solo verde

`--primary` se declara una vez para toda la app (`tokens.css`, bloque "Global accent") y
ninguna paleta lo redeclara: `#166534` en claro, `#22c55e` en oscuro. El
`--primary-foreground` también es global (`#ffffff` y `oklch(0.16 0 0)`).

El valor claro no es el que pedía la decisión original (`#15803d`) por una medición, no
por gusto: contra los siete `selected` claros, `#15803d` llega a 4.14:1 en el mejor caso
(Neutro) y a 3.36:1 en el más ajustado (Tokyo, `#d0d3de`), por debajo del piso de 4.5:1
que exige §2.4. `#166534` es el escalón siguiente de la rampa de marca y el primero que
limpia el piso en las siete: su par más ajustado es el `selected` de Tokyo, con 4.77:1.
El oscuro sigue en `#22c55e`, y su `primary-text` derivado limpia 4.5:1 sobre los siete
`selected` oscuros (el más ajustado, Nord `#434c5e`, con 4.77:1).

Lo sostienen dos cosas: la declaración de `tokens.css` y la prueba "el acento es el mismo
verde en las 7 paletas" de `contrast.spec.ts`, que compara el valor medido con
`{ light: "#166534", dark: "#22c55e" }`.

## 3. Tipografía

- **Familia única: Inter**, self-hosted. `main.css` importa `@fontsource-variable/inter`
  y `tokens.css` declara `--font-family: "Inter Variable", ui-sans-serif, system-ui,
  sans-serif`. No se carga nada desde un CDN en runtime. Única excepción: el código
  dentro de texto enriquecido usa la pila monoespaciada del sistema
  (`--font-family-mono`).
- **Escala fija en px**, declarada en el `@theme` de `main.css`: 11 · 12 · 13 · 14 · 15 ·
  16 · 18 · 20 · 24 · 32, cada tamaño con su interlineado (1.45 hasta 13 px, 1.5 en 14 a
  16, 1.4 en 18, 1.3 en 20, 1.25 en 24 y 32).
- **Tracking:** −0.006em hasta 18 px y −0.02em desde 20 px. El cuerpo usa
  `var(--text-base)` (16 px), interlineado 1.5 y antialiasing; los encabezados llevan
  −0.02em.
- **Pesos en uso:** `font-medium` (127 usos) y `font-semibold` (84). No hay un solo
  `font-bold` en las vistas.
- **Cifras:** `table { font-variant-numeric: tabular-nums }` en la capa base de
  `main.css`, más `tabular-nums` explícito en los montos y relojes.

## 4. Espaciado, forma y elevación

- **Radios**, declarados en `tokens.css`: `--radius-sm` 6 px (chips, kbd, checkbox,
  celdas), `--radius-md` 8 px (botones, inputs, items de nav), `--radius-lg` 10 px
  (tarjetas), `--radius-xl` 12 px (zonas, tablas, paneles, popovers, diálogos) y
  `--radius-full` 9999 px (avatares, puntos).
- `--radius` es un alias legacy de `--radius-lg` y sigue vivo: 81 usos de
  `rounded-[var(--radius)]`. No se puede borrar sin migrarlos.
- **La línea de 1 px es la separación por defecto, no la excepción.** `border-rule`
  aparece en 113 usos y casi todas las superficies elevadas se dibujan como
  `border border-rule bg-surface`. La versión anterior de este documento pedía separar
  sin bordes y el código no lo hace: donde la línea es el único límite de un control,
  WCAG 1.4.11 pide 3:1 contra su superficie, y por eso `--rule` está al 44 %. Ese alfa no
  es gusto: al 43 % el peor par claro baja a 2.95:1 y el peor oscuro a 2.97:1; al 44 %
  los dos quedan en 3.02:1 (`contrast.spec.ts` los mide).
- **No hay tokens de altura.** La barra superior mide 44 px (`h-11` en
  `app-topbar.vue`); el resto de los controles usa utilidades de altura de Tailwind. El
  piso táctil de 44 px se mide, no se supone: `tests/e2e/touch-targets.spec.ts` y
  `tests/unit/touch-targets.test.ts` preguntan al navegador qué elemento recibe el
  puntero.
- **Radios en uso:** `rounded-full` aparece 70 veces, sobre todo en botones y campos.
  El vocabulario plano (`rounded-md h-8`, un único componente de botón) todavía no
  existe (§12).

## 5. Temas y paletas

- **Tema:** estrategia de clase. `.dark` en `<html>` y
  `@custom-variant dark (&:where(.dark, .dark *))` en `main.css`; sin ese variant,
  `dark:` seguiría atado a `prefers-color-scheme` y no haría nada cuando el usuario
  elige el tema a mano.
- **Paleta:** atributo `data-palette="<id>"` en `<html>`; sin atributo, Neutro. Tema y
  paleta son independientes: 7 por 2 combinaciones.
- **Páginas públicas** (layouts `auth` y `legal`): siguen `prefers-color-scheme` y la
  paleta Neutro, pase lo que pase dentro de la app (`app.vue` y `theme.setPublicPage`).
- **Anti-FOUC:** script inline en `<head>` (`nuxt.config.ts`) que aplica clase y
  atributo antes del primer pintado, leyendo las mismas claves que escribe el store.
- **Persistencia:** `localStorage`, claves `user_theme` y `user_palette`. Se eligen en
  Ajustes › Apariencia, se guardan al instante y la pantalla lo informa inline
  (`config.appearance.saved`, "Guardado", en `appearance-settings.vue`).
- **Teclado en Apariencia:** cada grupo de radios es un solo tab stop y las flechas
  mueven la selección (`tests/e2e/appearance-keyboard.spec.ts`).
- **PrimeVue:** el preset referencia las variables CSS (`var(--…)`), así que tema y
  paleta cambian sin regenerarlo.

## 6. Componentes, vistas y estados

- **Una única acción primaria por pantalla**, en verde sólido. El resto son botones
  ghost o secundarios, con `text-primary` o `text-secondary`. En `/dashboard` hay dos
  botones primarios en el código, pero son excluyentes (`v-if` de la invitación y del
  encabezado): nunca se ven juntos.
- **Shell:** barra superior de 44 px que dice dónde estás y qué está corriendo. El
  nombre de la pantalla sale de la tabla de rutas (`composables/screen-label.ts`), no de
  un título escrito a mano. La píldora del timer muestra el título y el reloj del
  dominio; es información, no un control, y no es una región viva porque el reloj cambia
  cada segundo. El botón de tema mide 32 px dibujados con un área táctil de 44 px.
- **Paleta de comandos** (⌘K, Ctrl+K, `/`): superficie de acción primaria. Sus entradas
  se derivan de `app/router/routes.ts` y de los esquemas de búsqueda
  (`composables/use-palette-entries.ts`), en tres grupos: navegar, crear y acciones de
  shell. `tests/unit/command-palette.test.ts` recorre las mismas tablas.
- **Hoja de atajos** (`?`): documenta el teclado leyendo el registro de §9.
- **Estados:** las vistas de datos tienen estado de carga, de error y de vacío. En
  `/time` son `time-loading`, `time-error`, `time-empty` y `detail-empty`.
- **Íconos: Keyline Icons**, vendorizados en `app/shared/vendor/icons/` y registrados
  con `addCollection` desde `@iconify/vue/offline`: los dibujos son locales y nada
  llega a la API de Iconify en runtime. El barril conserva los nombres `Ph*` y acepta
  `weight` por compatibilidad, pero Keyline tiene una sola variante de trazo y el peso
  no cambia el dibujo. `tests/unit/icons.test.ts` fija ese contrato. `primeicons` no
  está en las dependencias.
- **No existen todavía** componentes compartidos de botón, de fila ni de selector de
  vista: cada vista escribe sus botones (§12).

## 7. Motion

- Tokens en `tokens.css`: `--duration-hover: 150ms`, `--duration-drawer: 250ms`,
  `--ease-drawer` y `--ease-out-strong`.
- Se anima para comunicar estado (hover, colapso del panel lateral, aparición de
  mensajes), no para decorar. En las vistas se usa `transition-colors`,
  `transition-opacity` y `transition-transform duration-100`.
- `prefers-reduced-motion` se respeta de forma global en `main.css` (transiciones y
  animaciones a 0.01 ms) y el bucle con keyframe del OTP se apaga por su cuenta.

## 8. Qué NO hacer

Cada ban dice qué lo sostiene. Los que no tienen guarda son convención, y se anotan como
tales.

- **Ningún color fuera de `tokens.css`.** No hay literales de color (hex, `rgb()`,
  `hsl()`, `oklch()`) en ningún `.vue`; el único hex de un `.vue` está dentro de un
  comentario, en `finance-bars.vue`. El scrim del drawer era la última excepción viva
  (`bg-black/40`); hoy es `--scrim`, pintado con `bg-scrim`. No hay regla de lint que
  sostenga este ban: es convención más la guarda de alias.
- **Ninguna utilidad de alias legacy** (`bg-accent`, `text-text`, `divide-border`…):
  Guard 3 de `eslint.config.ts` y `tests/unit/token-aliases.test.ts`, con el `ignores`
  temporal de los finance drawers (§2.0).
- **Ningún `outline-none`** (§11).
- **Ningún verde fuera de los cinco usos del §1**, y ningún `text-primary` como color de
  texto: hay cero usos.
- **Ningún segundo verde para "éxito"**: `--color-success` no existe (§2.0).
- **Ningún label blanco fijo sobre el `error` oscuro**: mide 2.27:1, y por eso existe
  `--error-foreground`; `contrast.spec.ts` verifica que `client-drawer.vue` no use
  `text-white`.
- **Ninguna acción primaria duplicada** en una misma pantalla.
- **Ninguna otra familia tipográfica** y ningún `font-bold`.
- **Ningún par de contraste por debajo del piso del §2.4**, y ninguno escrito como regla
  sin estar en `PAIRS`. El par suave (`primary-text` sobre `primary-subtle`) no se pinta
  sobre `selected` ni sobre `fill`: ahí no llega al piso y sus entradas en `PAIRS` son
  consultivas.

## 9. Teclado

La capa es un registro único: `app/composables/use-keymap.ts`. Un atajo declara su
tecla, sus modificadores, su scope, una descripción legible, su handler y si puede
dispararse dentro de un campo. La hoja de `?` lee ese mismo registro, así que no hay una
segunda lista que pueda mentir.

Tres contratos, fijados por `tests/unit/use-keymap.test.ts`:

- un atajo nunca roba una tecla de un campo en el que se está escribiendo, salvo que el
  binding lo declare (`allowInInput`);
- un atajo de un scope solo dispara mientras ese scope está activo;
- un evento que el navegador ya resolvió (`defaultPrevented`) se deja pasar.

Hay un solo listener de `keydown` en `document`, y existe solo mientras hay algo
registrado. Un binding reclama el evento con `preventDefault()`; mientras nadie lo
reclame, la capa sigue buscando, y así una superficie que ignora una tecla se la deja a
la que sí la posee.

Atajos que existen hoy:

| Tecla | Scope | Qué hace |
| --- | --- | --- |
| `?` | global | Abre o cierra la hoja de atajos |
| `⌘K` / `Ctrl+K` | global (`allowInInput`) | Abre o cierra la paleta de comandos |
| `/` | global | Abre la paleta, salvo que un scope activo ya sea dueño de `/` |
| `Escape`, `↑`, `↓`, `Enter` | `palette` | Cierra, mueve, ejecuta |
| `n` | `tasks` | Abre el formulario de tarea nueva, si no hay un drawer abierto |
| `/` | `tasks` | Lleva el foco al buscador |
| `Escape` | `tasks-filter` | Cierra el popover de filtros, solo si está abierto |
| `↑`, `↓`, `←`, `→` | `kanban` | Mueve la tarjeta enfocada y lo anuncia (§10.2) |
| `Escape` | `shortcuts` | Cierra la hoja de atajos |
| `[` | `sidebar` | Colapsa o expande el panel lateral (`app-sidebar.vue`, fijado por `tests/unit/app-sidebar.test.ts`) |

`/` se resuelve contra el registro (`useKeymapScopedOwner`): la paleta no lleva una lista
de pantallas que ya usan esa tecla.

Dos cosas que no existen y no deben documentarse como atajos: `t` y `c`. Ninguna de las
dos está registrada. El `[` sí, pero no en esta capa: lo registra `app-sidebar.vue` con
su propio listener, que es dueño de la tecla.

## 10. Feedback

### 10.1 Toasts

- La librería es `vue-sonner`, detrás del wrapper `app/shared/vendor/toast`. Ninguna
  vista la importa directo.
- El seam es `app/composables/use-toast.ts`: `success(mensaje, accion?)` y
  `error(mensaje)`. Un error nunca lleva acción; un éxito con acción (un deshacer) dura
  8000 ms en pantalla, porque el default de la librería (4 s) no alcanza para leer y
  llegar al botón.
- **Una sola vía por mensaje.** El contenedor del Toaster ya es una región `aria-live`,
  así que el seam nunca escribe además en la región viva de §10.2. Lo que no tiene toast
  (el error inline de un drawer abierto) llama a `announce` desde la vista.
- El Toaster se monta una sola vez, en `app/app.vue`, con
  `container-aria-label="feedback.containerLabel"` ("Notificaciones"): la librería
  trae el nombre accesible en inglés y el producto habla español. No se le pasa
  `position`, así que la posición es la de la librería.
- Las palabras viven en `i18n/i18n.config.ts`, bajo `feedback.*`, y las llaman las cinco
  vistas que mutan datos: tareas, clientes, ingresos, gastos y transferencias.
- Hoy ningún call site pasa una acción: el seam la soporta y el test la fija
  (`tests/unit/feedback-layer.test.ts`), pero no hay un deshacer en producción.
- El `Toast` de PrimeVue está themeado en el preset y exportado desde el barrel de
  vendor, pero ningún componente lo monta.

### 10.2 Región viva

`app/shared/composables/use-announcer.ts` crea dos regiones fuera del árbol de
componentes, porque un lector solo anuncia un cambio dentro de una región que ya estaba
en el documento: `#live-region-polite` y `#live-region-assertive`, con `aria-atomic`,
ocultas del layout y creadas en el primer import.

`announce(mensaje, { politeness })` limpia la región y escribe el texto en una tarea
posterior, que es lo que hace que un mensaje repetido se vuelva a anunciar. Un mensaje
vacío se ignora. `tests/unit/live-region.test.ts` fija todo eso.

Quién anuncia: el tablero de tareas (movimiento y borde, en `polite`) y los errores
inline de guardado y borrado de las cinco vistas de datos (en `assertive`).

### 10.3 Confirmación destructiva

Borrar nunca sale de un solo clic. `app/ui/molecules/inline-confirm.vue` reemplaza el
área de acción del llamador por una pregunta con dos botones, sin modal, y emite
`confirm` solo con el sí explícito.

El sí se pinta con `bg-error` y `text-error-foreground`, no con el acento: con el
acento verde el botón más destructivo del producto se leía como la acción segura. El
cancelar es neutro y silencioso. `tests/unit/inline-confirm.test.ts` fija el contrato.

El borrado de una tarea no ofrece deshacer: la API hace soft delete y ningún endpoint
restaura la fila, así que una tarea recreada perdería su id, su lugar en la columna y
los runs del timer que apuntan a ella.

## 11. Foco visible

- **Anillo canónico:** `outline: 2px solid var(--focus); outline-offset: 2px`. El
  contraste del anillo se mide a 3:1 sobre las siete superficies (§2.4).
- **Patrón de utilidades:**
  `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus`
  (44 usos).
- **`outline-none` está prohibido.** En Tailwind v4 escribe `--tw-outline-style: none`, y
  `focus-visible:outline-2` solo lee esa propiedad, así que el par no pinta nada: el
  anillo de los dos inputs de `config.vue` que llevaban ambos era invisible.
- Lo sostiene `tests/unit/a11y-focus.test.ts` sobre dieciocho archivos:
  `search-input.vue`, `view-switcher.vue`, `button.vue`, `timer-bar.vue`,
  `client-drawer.vue`, `edit-drawer.vue`, los cuatro drawers de configuración,
  `config.vue`, `tasks.vue`, `time.vue`, `RichTextEditor.vue` y los cuatro drawers de
  `app/ui/organisms/finance-drawers/`. El test exige que **todo** control alcanzable con
  teclado lleve el patrón, que es lo que encontró los botones sin anillo que no tenían
  ninguna utilidad de outline. Un `:disabled` reactivo no exime: el control vuelve cuando
  el estado cambia.
- **La guarda lee controles custom** (`role="button"`, `tabindex="0"`, `a[href]`) además de
  los nativos, y `tests/unit/focus-audit.test.ts` cubre el resto de `app/ui` y
  `app/layouts`: ningún archivo apaga el outline y todo control alcanzable con teclado
  lleva el patrón. Un archivo nuevo sin auditar hace fallar el test de cobertura.
- **Lo que las guardas todavía no leen:** `role="tab"`, `role="switch"`, `role="option"` y
  un `tabindex` ligado (`:tabindex`). Hoy no se escapa nada, porque esos widgets son
  botones nativos, pero uno no nativo se escaparía. Y el scrim de `edit-drawer.vue` es un
  fondo con `@click`, no un target de teclado: el drawer ya tiene su botón de cerrar, y
  darle un tab stop sería una parada más para una capa decorativa.

## 12. Lo que este documento todavía no cubre

Esto no es una regla: es la lista de lo que el código todavía no hace, para que nadie lo
lea como si existiera.

- **La regla de foco todavía no es de toda la app**: las guardas no leen `role="tab"`,
  `role="switch"`, `role="option"` ni un `tabindex` ligado (§11).
- **"Ningún color fuera de `tokens.css`"** no tiene regla de lint. El scrim del drawer
  ya es un token (`--scrim`) y no quedan excepciones conocidas.
- **El acento de `PRODUCT.md`**: ese archivo sigue nombrando `#16a34a` como referencia
  del verde claro. El valor real es `#166534` (§2.5).

Ya no está en esta lista, y se sacó al aterrizar: el rail de 24 horas de `/time`
(`time-rail.vue`), PrimeVue —que se removió en vez de adoptarse, con
`tests/unit/primevue-removal.test.ts` de guardia—, la deduplicación de los colores de
dato y los `finance-drawers` dentro de Guard 3.
