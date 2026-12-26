# DESIGN.md: CRM-HOME

> Autoridad visual única de `apps/web`. Rutas relativas a la raíz del repo.
>
> **Dos capas.** **Hoy** describe lo que el código de esta rama hace; cada regla nombra
> el archivo o el test que la sostiene. **Objetivo** describe el rediseño 2026 aprobado
> (maquetas en `docs/design/redesign-2026/`, canvas
> https://claude.ai/artifact/E2d3vXy9qpTSKRnwGxsuWf): todavía no está implementado y es
> la fuente de verdad para todo trabajo nuevo de UI. Si Hoy y Objetivo chocan, el código
> nuevo sigue el Objetivo y la capa Hoy se actualiza al aterrizar.
>
> Reemplaza a `docs/DESIGN.md` (ahora un puntero) y al contrato visual de
> `docs/PRD-v4.md` §7–§9 y §11.3 en las pantallas que las maquetas cubren. Las
> librerías y su cableado están en `docs/frontend-stack.md`. Modo: Operate.
> El código cita estas secciones (`§1`, `§2`, `§2.1`–`§2.4`, `§3`–`§8`, `§11`, `§12`):
> la numeración se conserva a propósito.

## 1. Mundo visual

**Tesis.** Una herramienta de trabajo serena y densa: superficies neutras, una acción
primaria por pantalla, ningún ornamento. La jerarquía la llevan el peso tipográfico, el
espacio y los cambios de fondo.

**Hoy.** Neutros sin tinte más un solo verde de marca (`#166534` claro, `#22c55e`
oscuro, §2.5), usado solo en: relleno de la acción primaria, verde como texto
(`primary-text`), par suave (`primary-subtle` + `primary-text`), borde de campo enfocado
y anillo de foco. Ocho colores de dato `--color-data-*` con su `-fg` (`tokens.css`).
Siete paletas de neutros (§2.3).

**Objetivo.** Neutros + **índigo de marca** + tres colores de estado que no decoran.

| Rol | Valor (claro) | Dónde se pinta |
| --- | --- | --- |
| Marca | `brand #4f46e5`, `brandHover #4338ca`, `brandText #4338ca`, `brandSoft #eef0ff`, `brandLine #dfe2ff` | Botón primario, item de nav activo, subrayado de pestaña activa, sub-nav de Ajustes seleccionada, acento de checkbox, anillo de foco de la búsqueda, tiles de proyecto |
| Panel de marca (auth) | `#312e81` | Mitad derecha de Login y Code (§6.9) |
| En curso / corriendo | índigo `#5b5bd6` (texto `#4747c2`) | Glifo en curso, barra de progreso, punto del timer, foco de campo y OTP |
| Hecho | verde `#3db56b` (texto `#18794e`, fondo `#e9f7ee`, borde `#cdeedb`) | Glifo hecho, progreso |
| Review | ámbar `#e3a008` | Glifo de review |
| Urgente / vencido | naranja `#e8772e` | Prioridad Urgent, vencimiento |

**Etiquetas:** un matiz por etiqueta, como terna fondo / borde / texto (objeto `LABEL`
de `generate.ts`; por ejemplo Dashboards `#eff6ff` / `#dbeafe` / `#1d4ed8`). **Colores
de entidad** (estados, tipos, cuentas, proyectos, etiquetas) son datos del usuario:
siempre con etiqueta de texto, nunca solo color.

**Escena física.** Freelancer en su escritorio, de día y de noche, en sesiones largas:
claro y oscuro son de primera clase. Objetivo: Light, Dark y System, sin paletas (§5).

## 2. Tokens

Fuente única: `apps/web/app/assets/css/tokens.css`; `apps/web/app/assets/css/main.css`
los mapea al `@theme` de Tailwind con los mismos nombres. Objetivo: los valores del
objeto `C` de `docs/design/redesign-2026/generate.ts` se asignan a los nombres
existentes donde el rol coincide y entran como tokens nuevos donde no hay nombre
(`brand*`, `line`, `line-strong`, `text-tertiary`, `progress*`, `done*`, `urgent`).

### 2.0 Un valor, un nombre

No hay capa de alias (Hoy y Objetivo). Lo sostienen
`apps/web/tests/unit/token-aliases.test.ts` y la regla `app/no-legacy-token-utilities`
de `apps/web/eslint.config.ts` (Guard 3). `--color-success` no existe. Guard 3 tiene un
`ignores` temporal sobre `app/ui/organisms/finance-drawers/**`, cuyos drawers usan
utilidades que ya no existen en el `@theme`. Ningún token se deriva con `color-mix`
contra un ancla blanca o negra: con matiz `0` rota el tono (medido en Chromium); se usa
la sintaxis relativa `oklch(from var(--x) …)`.

### 2.1 Tokens semánticos

| Token | Hoy (Neutro, claro / oscuro) | Objetivo (claro) | Uso objetivo |
| --- | --- | --- | --- |
| `background` | `oklch(0.985 0 0)` / `oklch(0.185 0 0)` | `#f1f1f3` | Shell gris detrás de la tarjeta |
| `sidebar` | `oklch(0.965 0 0)` / `oklch(0.145 0 0)` | `#f1f1f3` | Columna de navegación, sin borde |
| `surface` | `oklch(0.998 0 0)` / `oklch(0.245 0 0)` | `#ffffff` | Tarjeta de contenido, panel, campos |
| `zone` | derivado de `background` | `#f7f7f8` | Encabezado de grupo, solo lectura, `kbd` |
| `hover` | derivado | `#f4f4f6` | Hover de filas y botones ghost |
| `selected` | `oklch(0.935 0 0)` / `oklch(0.27 0 0)` | `#efeff2` | Fila abierta |
| `text-primary` | `oklch(0.18 0 0)` / `oklch(0.965 0 0)` | `#18181b` | Texto principal |
| `text-secondary` | `oklch(0.45 0 0)` / `oklch(0.72 0 0)` | `#62626b` | Labels, metadatos |
| `text-tertiary` | no existe | `#71717a` | Contadores, ejes, placeholder |
| `line` / `line-strong` | no existen (`rule` al 44 %) | `#ebebee` / `#e2e2e6` | Separadores / borde de control |
| `primary` | `#166534` / `#22c55e` | `#4f46e5` (`brand`) | Botón primario |
| `primary-hover` | derivado de `primary` | `#4338ca` | Hover del primario |
| `primary-foreground` | `#ffffff` / `oklch(0.16 0 0)` | `#ffffff` | Label sobre `primary` |
| `brand-text` / `brand-soft` / `brand-line` | no existen (`primary-text`, `primary-subtle`) | `#4338ca` / `#eef0ff` / `#dfe2ff` | Texto de marca, fondo suave, borde suave |
| `focus` | `var(--primary)` | `#5b5bd6` | Anillo de foco (§11) |
| `progress` / `done` / `urgent` | no existen | `#5b5bd6` / `#3db56b` / `#e8772e` | Estado (§1) |
| `error`, `error-fill`, `error-foreground`, `warning` | `tokens.css` | sin cambio | Error, borrar, atención |
| `scrim` | `--scrim` | sin cambio | Velo de `edit-drawer.vue` (pantallas sin panel no modal) |

El tema oscuro del Objetivo no está dibujado: se deriva por rol (la marca sube un
escalón de luminosidad para leerse sobre `surface` oscuro) y se fija en la tarea que
implemente los tokens (§12).

### 2.2 Elevación

| Token | Claro | Oscuro | Uso |
| --- | --- | --- | --- |
| `shadow-sm` | `0 1px 2px rgb(0 0 0 / 6%)` | `… 35%` | `kbd`, segmento activo, item de nav activo (Objetivo) |
| `shadow-md` | `0 1px 2px rgb(0 0 0 / 6%), 0 4px 12px rgb(0 0 0 / 5%)` | `… 40% … 25%` | Panel elevado |
| `shadow-lg` | `0 8px 28px rgb(0 0 0 / 12%)` | `… 50%` | Popover, paleta, hoja de atajos, drawer |
| `shadow-panel` (Objetivo) | `-12px 0 32px rgb(0 0 0 / 8%)` | por fijar | Panel de tarea no modal |

Solo sombras neutras: ningún resplandor de color.

### 2.3 Paletas

**Hoy:** siete paletas (Neutro y Nord, Catppuccin, Gruvbox, Solarized, Tokyo Night,
One) que redeclaran solo neutros bajo `:root[data-palette="<id>"]`
(`app/domain/theme/palettes.ts`, `app/domain/theme/palette-colors.ts`,
`app/ui/molecules/palette-swatch.vue`, `tests/unit/palettes.test.ts`). La rampa
`--color-primary-50…900` se deriva de `--primary` y ningún `.vue` la nombra
(`tests/unit/brand-ramp.test.ts`).

**Objetivo (decidido 2026-12-22):** sin paletas. Se borran los bloques `data-palette`,
la lectura del atributo en el script anti-FOUC, los archivos de paletas, la clave
`user_palette` y `palettes.test.ts`.

### 2.4 Contraste

**Hoy:** `apps/web/tests/e2e/contrast.spec.ts` mide los tokens en Chromium sobre 7
paletas × 2 temas, bloqueante a 4.5:1 para texto y 3:1 para no texto, y fija el acento
`{ light: "#166534", dark: "#22c55e" }`.

**Objetivo (decidido 2026-12-22):** el diseño nuevo manda sobre las reglas de contraste
anteriores y sobre los tests que las fijan. Se mide y se informa; los textos por debajo
de 4.5:1 son un compromiso aceptado. Siguen bloqueantes los pares que el rediseño no
cambia (`error`, `warning`) y todo lo de foco visible y teclado (§9, §11).

| Par (claro, WCAG sobre sRGB) | Ratio | Frente a AA (informativo) |
| --- | --- | --- |
| Blanco sobre `brand #4f46e5` | 6.29 | Pasa |
| `brandText #4338ca` sobre `brandSoft #eef0ff` | 6.98 | Pasa |
| `#18181b` sobre `#ffffff` / `#f1f1f3` | 17.72 / 15.71 | Pasa |
| `#62626b` sobre `#ffffff` / `#f1f1f3` | 6.04 / 5.35 | Pasa |
| `#71717a` sobre `#ffffff` / `#f1f1f3` | 4.83 / 4.28 | Pasa justo / **falla texto** |
| `#e8772e` como texto sobre `#ffffff` | 2.95 | **Falla texto** |
| `#3db56b` sobre `#ffffff` | 2.62 | **Falla 3:1** |
| `#ebebee` / `#e2e2e6` sobre `#ffffff` | 1.19 / 1.29 | **Falla 3:1** si es el único límite |
| Foco `#5b5bd6` sobre blanco / shell | 5.37 / 4.76 | Pasa |

### 2.5 El acento

**Hoy:** `--primary` se declara una vez por tema (bloque "Global accent" de
`tokens.css`): `#166534` claro, `#22c55e` oscuro; ninguna paleta lo redeclara.

**Objetivo (decidido 2026-12-25):** el acento es el índigo `brand #4f46e5` (hover
`#4338ca`). Sustituye a la tinta oscura que las primeras maquetas usaban en el botón
primario. El detector `impeccable` lo marca como "purple accent": es una elección
aceptada, no un hallazgo.

## 3. Tipografía

- **Inter**, self-hosted (Hoy y Objetivo): `main.css` importa
  `@fontsource-variable/inter`; `tokens.css` declara `--font-family`. Nada desde un CDN
  (las maquetas usan Google Fonts solo para el canvas). El detector marca Inter como
  sobreusada: elección aceptada.
- **Monoespaciada** `--font-family-mono` para código en texto rico (Hoy) y para claves
  de tarea como `DAT-145` (Objetivo).
- **Cifras tabulares** en montos, duraciones, relojes y ejes (`table` en `main.css` y
  `tabular-nums`). **Pesos** 400, 500, 600; ningún `font-bold`.
- **Escala Hoy:** 11 · 12 · 13 · 14 · 15 · 16 · 18 · 20 · 24 · 32; tracking −0.006em
  hasta 18 px y −0.02em desde 20 px; cuerpo 16 / 1.5.
- **Objetivo** (suma 17, 22, 30 y 40): h1 de página 30/600/−0.02em; título de panel y
  cifra de stat 22/600; sección y título de gráfico 17/600; subtítulo 17/400
  `text-secondary`; filas 16; botón y campo 15; nav 14; leyenda y eje 12–13; titular
  del panel de marca 40/600/−0.025em.

## 4. Espaciado, forma y elevación

**Radios.**

| Token | Hoy | Objetivo | Uso objetivo |
| --- | --- | --- | --- |
| `--radius-sm` | 6 px | 3 px | Control anidado (segmento del segmented control) |
| `--radius-md` | 8 px | 5 px | **Todo control**: botón, campo, búsqueda, pill, item de nav, opción, chip, `kbd`, tooltip, caja OTP |
| `--radius-lg` | 10 px | 10 px | Burbuja de comentario, aviso de Login |
| `--radius-xl` | 12 px | 12 px | Cajas: gráfico, stat strip, tablas, tarjeta de auth |
| `--radius-2xl` | no existe | 16 px | Tarjeta del shell (solo arriba), panel de tarea (arriba izquierda), panel de marca |
| `--radius-full` | 9999 px | 9999 px | Avatares, puntos, barras de progreso |

Hoy `--radius` es alias de `--radius-lg` (`rounded-[var(--radius)]` en muchos call
sites) y `rounded-full` aparece en botones y campos. Objetivo: ningún control redondo.

**Medidas objetivo.** Sidebar 248 px (Hoy: ancho y arrastre en
`app/stores/sidebar.ts`); búsqueda alto 40, ancho máx. 560; tarjeta del shell a 16 px
del borde, 8 px arriba y abajo de la búsqueda; filas de tabla 56; encabezado de grupo
46; item de nav 36; pestaña 48; botón 40 (42 en bloque de auth); campo 42; icon button
36; fila de propiedad mín. 40; segmento 34; caja OTP 48 × 56; tarjeta de auth máx.
400 px (Setup 520).

**Piso táctil** (Hoy y Objetivo): 44 px en pantalla chica,
`apps/web/tests/e2e/touch-targets.spec.ts` y `apps/web/tests/unit/touch-targets.test.ts`.

**Separación.** Hoy: `border-rule` (`--rule` al 44 %, 3:1 medido). Objetivo:
separadores en `line`, bordes de control en `line-strong`; `rule` se retira.

## 5. Temas

- **Tema** (Hoy y Objetivo): clase `.dark` en `<html>` y
  `@custom-variant dark (&:where(.dark, .dark *))` en `main.css`.
- **Páginas públicas** (layouts `auth` y `legal`): `prefers-color-scheme`
  (`apps/web/app/app.vue`, `app/stores/theme.ts`).
- **Anti-FOUC:** script inline en `apps/web/nuxt.config.ts`.
- **Persistencia Hoy:** `localStorage`, `user_theme` y `user_palette`; Ajustes ›
  Apariencia con dos grupos de radios (`appearance-settings.vue`,
  `tests/e2e/appearance-keyboard.spec.ts`).
- **Objetivo:** solo Light / Dark / System en un segmented control, elegible también en
  Setup (§6.9); sin `data-palette`.

## 6. Componentes, vistas y estados

### 6.1 Hoy

- **Una acción primaria por pantalla**, en verde sólido (`app/ui/molecules/button.vue`).
- **Shell:** barra superior de 44 px (`app-topbar.vue`) con el nombre de la pantalla
  (`app/composables/screen-label.ts`) y la píldora del timer; sidebar
  (`app-sidebar.vue`, `app/stores/sidebar.ts`) con logo (`app-logomark.vue`).
- **Paleta de comandos** (⌘K, Ctrl+K, `/`): `command-palette.vue`, entradas de
  `app/router/routes.ts` vía `app/composables/use-palette-entries.ts`
  (`tests/unit/command-palette.test.ts`). No busca registros.
- **Drawers** con velo `--scrim` sobre `edit-drawer.vue` (`tests/unit/drawer-scrim.test.ts`).
- **Listas:** `base-view.vue`, `view-switcher.vue` (grilla o lista), `record-list.vue`,
  `record-row.vue`; tablero `kanban-board.vue` sobre `app/shared/vendor/dnd/DragList.vue`.
- **Gráficos** dibujados a mano en SVG/CSS: `finance-bars.vue`, `time-donut.vue`,
  `time-rail.vue`.
- **Texto rico:** `app/shared/vendor/richtext/RichTextEditor.vue` (Tiptap).
- **Íconos: Keyline Icons** vendorizados en `app/shared/vendor/icons/`, registrados
  offline (`tests/unit/icons.test.ts`).
- **Estados:** carga, error y vacío en cada vista de datos.

### 6.2 Shell (Objetivo)

- Shell gris `#f1f1f3`; sidebar del mismo gris, sin borde. Contenido en una **tarjeta
  blanca** con borde `line` sin borde inferior y radio 16 px solo arriba.
- **Sin topbar ni breadcrumb**: el h1 dice dónde se está.
- **Búsqueda global** centrada sobre la tarjeta, con pista `kbd` "Ctrl K"; abre la
  paleta de comandos. Foco: borde `brand` + halo `rgb(79 70 229 / 12%)`.
- **Selector de proyecto** en lugar del logo, con búsqueda y "New project"; tiles de
  proyecto en `brand` sólido con ícono blanco.
- **Nav:** Dashboard, Tasks, Timer, Clients, **Finance** colapsable (`aria-expanded`;
  Incomes, Expenses, Transfers; chevron que rota) y Settings al pie. Item 36 px;
  hover `#e7e7ea`; **activo:** `surface`, texto `brandText`, 500, sombra
  `0 1px 2px rgb(0 0 0 / 6%)` + anillo `0 0 0 1px line`, `aria-current="page"`.

### 6.3 Lista de tareas (Objetivo)

- **Encabezado de proyecto:** tile, nombre, badge de estado ("On track"), descripción,
  progreso hechas / en curso / total.
- **Pestañas** (`role="tablist"`): List, Board, Timeline, Calendar; activa en
  `brandText` 500 con subrayado interior de 2 px `brand`. "New task" primario.
- **Filtros:** pills de Assignee, Label, Priority y vencimiento, borde `line-strong`.
- **Grupos por estado:** botón con `aria-expanded` dentro de un h2, chevron, glifo,
  nombre y contador; fondo `zone`, borde `line`, 46 px.
- **Fila** 56 px: Priority, ID (mono), Status, Title, Labels (chips de `LABEL`),
  Assignee, Due; hover `hover`, abierta `selected`. Con el panel abierto quedan
  Priority, ID, Status y Title.
- **Glifos** dibujados: estado (punteado, medio círculo, punto, check) y prioridad
  (barras, cuadrado naranja para Urgent), con `role="img"` y `aria-label`.

### 6.4 Panel de tarea no modal (Objetivo)

Sin scrim, sin `aria-modal`, sin trampa de foco: la tarjeta y la lista quedan vivas y la
fila abierta marcada. 620 px a la derecha, radio 16 px arriba a la izquierda,
`shadow-panel`; bajo 900 px ocupa todo el ancho sin radio. Encabezado con clave, "in
<proyecto>", Copy link, Open as full page y Close. Filas de propiedad (grilla
`142px 1fr`): State, Priority, Assignee, Labels, Due date, Type, Category, Client.
Description (Text Editor), Subtasks (con estado vacío), Activity (comentarios en Text
Editor y cambios de campo). Pie fijo: Cancel / Create en tarea nueva; Escape cierra y
devuelve el foco.

### 6.5 Timer y Ajustes (Objetivo)

- **Timer corriendo:** caja radio 12, punto índigo, "What are you working on?", tarea o
  subtarea, reloj 30/600 tabular, "Stop timer" primario. "Your day", línea del día,
  sesiones del día con Resume, Time by type.
- **Ajustes:** sub-nav agrupada en **Account** (Profile, Appearance) y **Workspace**
  (Task states, Types, Categories, Apps, Currencies, miembros); seleccionado con fondo
  `brandSoft` y texto `brandText`. Apps con estado On / Off. Tablas de 56 px en cajas
  radio 12. Checkboxes con `accent-color: brand`.
- **Campos:** 42 px, borde `line-strong`, radio 5; enfocado con borde índigo y halo,
  además del anillo de §11.

### 6.6 Gráficos (Objetivo)

Todos con TanStack Charts (§6.8). Panel radio 12 con título 17/600 y subtítulo de
período y moneda; leyenda con 2+ series; una serie por moneda, nunca se suman monedas;
barras con extremo superior de 4 px, grilla discontinua `line`, un solo eje; tooltip en
hover **y** en `focus-visible`, con cada marca alcanzable por teclado. Falta diseñar la
vista de tabla de cada gráfico (§12).

### 6.7 Mapa de componentes (Objetivo)

| Pantalla / elemento | Librería | Hoy |
| --- | --- | --- |
| Tasks, vista List (grupos por estado) | PrimeUI Pro **DataGrid** | vista lista de `tasks.vue` sobre `record-list.vue` |
| Clients, Incomes, Expenses, Transfers | **DataGrid** | `record-list.vue`, `record-row.vue` |
| Tablas de Ajustes (estados, tipos, categorías, apps, monedas, miembros) | **DataGrid** | `config.vue` sobre `record-list.vue` |
| Sesiones del día, "Rate per client" del Dashboard | **DataGrid** | `time.vue`; la tabla no existe |
| Tasks, vista Board | PrimeUI Pro **Task Board** | `kanban-board.vue` + `vendor/dnd` |
| Tasks, vista Timeline | PrimeUI Pro **Gantt** | no existe |
| Tasks, vista Calendar; entradas del timer | PrimeUI Pro **Scheduler** | no existe |
| Description, comentarios de Activity | PrimeUI Pro **Text Editor** | `vendor/richtext` (Tiptap) |
| Todo gráfico: Dashboard, Incomes, Timer, futuros | **TanStack Charts** | `finance-bars.vue`, `time-donut.vue`, `time-rail.vue` |
| Botones, campos, pills, nav, segmented, OTP | Componentes propios (`app/ui`) | `app/ui/molecules` |

Toda librería entra por un wrapper en `apps/web/app/shared/vendor/<tool>/` y hereda los
tokens, los radios, los íconos Keyline y las micro-interacciones de este documento. El
cómo está en `docs/frontend-stack.md` y en la skill `.agents/skills/primeui-pro/SKILL.md`.

### 6.8 Datos en la UI (Objetivo)

Server state con TanStack Query; colecciones normalizadas, joins y escrituras
optimistas con TanStack DB; estado solo de UI con TanStack Store; flujos con estados
(timer, auth, wizards) con XState. Detalle en `docs/frontend-stack.md`.

### 6.9 Pantallas de acceso y primer uso (Objetivo)

- **Login** y **Code**: pantalla partida. Izquierda, formulario sobre blanco (ancho
  máx. 380 px, marca arriba, pie con enlaces legales); derecha, panel de marca `#312e81`
  con radio 16 y margen 12, titular "Tasks, time and money in one place." y una tajada
  blanca de la tabla "Rate per client". Bajo 900 px el panel se oculta.
- **Login:** solo email, h1 "Welcome back", botón "Continue" en bloque y aviso
  `brandSoft` / `brandLine` de que el mismo código crea la cuenta.
- **Code:** 6 cajas OTP en dos grupos de 3, enlace "Change email", "Verify", "Back" y
  "Resend code in 0:24". Hoy existe el flujo email + código y el reenvío a los 30 s
  (`apps/web/app/ui/views/login.vue`, `apps/web/app/ui/views/login-verification.vue`,
  `app/shared/vendor/otp-input/`); el rediseño lo reviste.
- **Setup** (primer uso, nuevo: hoy el código va directo a `/dashboard`): tarjeta
  centrada de 520 px con encabezado `brandSoft`; campos Your name, Workspace name,
  Language (English / Español), Main currency, Theme (Light / Dark / System) e Invite
  teammates (opcional); "Skip for now" (secundario) y "Go to Dashboard" (primario).
  Necesita workspaces e invitaciones en el backend (`PRODUCT.md`).

## 7. Motion

### 7.1 Contrato

- Tokens en `tokens.css` (Hoy y Objetivo): `--duration-hover: 150ms`,
  `--duration-drawer: 250ms`, `--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1)`,
  `--ease-out-strong: cubic-bezier(0.23, 1, 0.32, 1)`.
- Se anima para comunicar estado, no para decorar. Hoy: `transition-colors`,
  `transition-opacity`, `transition-transform duration-100`.
- `prefers-reduced-motion` se respeta globalmente en `main.css`; el bucle del OTP se
  apaga por su cuenta.
- Nunca `transition: all`, nunca `ease-in` en UI, nunca entrar desde `scale(0)`
  (mínimo `scale(0.95)` con opacidad), todo por debajo de 300 ms salvo el arrastre.
- **Nada se anima cuando la acción es de teclado y frecuente** (abrir la paleta con
  Ctrl K, moverse con flechas): aparece en el acto.

### 7.2 Micro-interacciones (Objetivo, obligatorias)

Decisión del 2026-12-25: todo elemento interactivo tiene hover, press, `focus-visible`
y transición de estado diseñados. **La implementación sigue la skill
`.agents/skills/emil-design-eng/SKILL.md`** como referencia (con
`.agents/skills/animation-vocabulary/` y `.agents/skills/improve-animations/` para
nombrar y auditar). Columna "reducido": efecto con `prefers-reduced-motion: reduce`.

| Elemento | Disparador | Efecto | Duración / curva | Reducido |
| --- | --- | --- | --- | --- |
| Botón (todas las variantes) | hover / press | color de fondo; `scale(0.97)` en `:active` | 150 ms color, 160 ms transform, `--ease-out-strong` | solo color |
| Icon button, pill de filtro, item de nav | hover / press | fondo `hover`; `scale(0.97)` | 150 ms / 160 ms | solo color |
| Cualquier control | `focus-visible` | anillo de §11, sin animar | instantáneo | igual |
| Chevron (Finance, grupos, propiedades) | expandir / colapsar | `rotate(90deg)` | 150 ms `--ease-out-strong` | sin rotación animada |
| Grupo de la lista | expandir / colapsar | alto + opacidad de las filas | 200 ms `--ease-out-strong` | opacidad |
| Panel de tarea | abrir / cerrar | `translateX(100%)` → 0 | 250 ms `--ease-drawer`; cierre 200 ms | fundido 150 ms |
| Drawer con velo | abrir / cerrar | slide + velo en opacidad | 250 ms `--ease-drawer` | fundido |
| Popover, menú de fila, tooltip | abrir | `scale(0.95)` + opacidad desde el origen del disparador | 150 ms (tooltip 125 ms) | opacidad |
| Paleta de comandos | Ctrl K | sin animación | 0 | igual |
| Pestaña de vista | cambio | subrayado `brand` se desliza a la nueva | 200 ms `--ease-out-strong` | cambio directo |
| Segmented control | cambio | el segmento activo se desliza | 200 ms `--ease-out-strong` | cambio directo |
| Checkbox, toggle On / Off | cambio | check dibujado / perilla desplazada | 150 ms `--ease-out-strong` | cambio directo |
| Fila de lista | reordenar, crear, borrar | FLIP de posición; alta y baja en alto + opacidad | 200 ms `--ease-out-strong` | opacidad |
| Tarjeta del tablero | arrastrar / soltar | levanta con `shadow-lg` y `scale(1.02)`; destino marcado; asienta al soltar | 150 ms; asiento 200 ms | sin escala |
| Copy link | clic | ícono pasa a check y vuelve a los 1.5 s, anunciado | 150 ms | sin transición |
| Toast | entrar / salir | desliza desde el borde + opacidad | 200 ms `--ease-out-strong` | opacidad |
| Skeleton → contenido | datos listos | fundido cruzado, sin saltos de layout | 150 ms | instantáneo |
| Cifras (stat, reloj, totales) | cambio de valor | cifras tabulares; sin conteo animado salvo stat del Dashboard al cargar | ≤ 300 ms | instantáneo |
| Marca de gráfico | hover / foco | baja la opacidad de las demás; tooltip | 125 ms | igual |
| Caja OTP | dígito / error | foco a la siguiente; borde `error` | instantáneo | igual |

## 8. Qué NO hacer

- Ningún color fuera de `tokens.css` (convención).
- Ninguna utilidad de alias legacy (Guard 3, `token-aliases.test.ts`).
- Ningún `outline-none` (§11).
- Ningún color de estado como decoración; ningún color de entidad sin texto.
- Ningún label blanco fijo sobre `error` oscuro (2.27:1): existe `--error-foreground`.
- Ninguna acción primaria duplicada en una pantalla.
- Ninguna otra familia tipográfica y ningún `font-bold`.
- Objetivo: ningún degradado, resplandor, halo radial, fondo de grilla, eyebrow label
  ni vidrio (se quitaron a propósito; el detector `impeccable` los marca). Ninguna
  sombra de color. Ningún velo al abrir una tarea, ningún breadcrumb, ningún radio de
  control distinto de 5 px (3 px anidado). Ningún ícono que no sea Keyline, tampoco los
  PrimeIcons de las piezas copiadas de PrimeUI Pro.
- Objetivo: ninguna librería importada fuera de `app/shared/vendor/`.

## 9. Teclado

Registro único en `app/composables/use-keymap.ts`; la hoja de `?` lee el mismo registro.
Contratos (`tests/unit/use-keymap.test.ts`): un atajo no roba teclas de un campo salvo
`allowInInput`; un scope solo dispara activo; un evento ya resuelto (`defaultPrevented`)
se deja pasar. Vinculante en Hoy y Objetivo.

| Tecla | Scope | Qué hace |
| --- | --- | --- |
| `?` | global | Hoja de atajos |
| `⌘K` / `Ctrl+K` | global (`allowInInput`) | Paleta de comandos (Objetivo: también desde la búsqueda global) |
| `/` | global | Paleta, salvo que un scope activo sea dueño de `/` |
| `Escape`, `↑`, `↓`, `Enter` | `palette` | Cierra, mueve, ejecuta |
| `n` | `tasks` | Tarea nueva, si no hay un drawer abierto |
| `/` | `tasks` | Foco al buscador |
| `Escape` | `tasks-filter` | Cierra el popover de filtros |
| `↑`, `↓`, `←`, `→` | `kanban` | Mueve la tarjeta enfocada y lo anuncia |
| `Escape` | `shortcuts` | Cierra la hoja |
| `[` | `sidebar` | Colapsa el panel lateral (listener propio de `app-sidebar.vue`) |

`t` y `c` no existen. Objetivo: el DataGrid es un solo tab stop con flechas dentro; el
Task Board conserva el movimiento por teclado y el anuncio de `kanban-board.vue`.

## 10. Feedback

- **Toasts:** `vue-sonner` detrás de `app/shared/vendor/toast`; seam
  `app/composables/use-toast.ts` (`success`, `error`; un éxito con acción dura 8000 ms)
  (`tests/unit/feedback-layer.test.ts`). El Toaster se monta en `app/app.vue` y ya es
  región viva: una sola vía por mensaje.
- **Región viva:** `app/shared/composables/use-announcer.ts`
  (`tests/unit/live-region.test.ts`).
- **Confirmación destructiva** inline, sin modal, en `bg-error`:
  `app/ui/molecules/inline-confirm.vue` (`tests/unit/inline-confirm.test.ts`). Borrar
  una tarea no ofrece deshacer.

## 11. Foco visible

Vinculante en Hoy y Objetivo (decisión 2026-12-22).

- **Anillo canónico:** `outline: 2px solid var(--focus); outline-offset: 2px`. Hoy
  `--focus` es el verde; Objetivo, índigo `#5b5bd6`. Un campo enfocado puede sumar
  borde y halo, nunca en lugar del anillo.
- **Patrón:** `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus`.
- **`outline-none` prohibido:** en Tailwind v4 anula el anillo.
- **Guardas:** `tests/unit/a11y-focus.test.ts` y `tests/unit/focus-audit.test.ts`
  (resto de `app/ui` y `app/layouts`, con un test que falla si un archivo queda sin
  auditar). Leen controles nativos, `role="button"`, `tabindex="0"` y `a[href]`; todavía
  no leen `role="tab"`, `role="switch"`, `role="option"` ni `:tabindex`.
- Las piezas de PrimeUI Pro copiadas al repo entran en esas guardas como cualquier
  archivo de `app/ui`.

## 12. Pendiente

- **Implementar el rediseño:** tokens (§2), radios (§4), shell (§6.2), vistas (§6.3–6.6,
  §6.9) y micro-interacciones (§7.2). Plan de referencia: `odd/tasks/linear-rize-redesign.md`
  en la rama `feat/redesign-2026`.
- **Tema oscuro del Objetivo:** las maquetas solo dibujan el claro.
- **Vista de tabla de cada gráfico:** por diseñar.
- **Locale por defecto:** decididos `en` + `es`; hoy un solo locale `es`
  (`apps/web/nuxt.config.ts`).
- **Tests que contradicen el Objetivo:** `tests/e2e/contrast.spec.ts` (verde fijo, 7
  paletas, bloqueante), `tests/unit/palettes.test.ts`, `tests/e2e/appearance-keyboard.spec.ts`
  (grupos de radios), `tests/unit/drawer-scrim.test.ts` para el panel de tarea, y
  `tests/unit/primevue-removal.test.ts`, que prohíbe `@primeuix/themes` y
  `tailwindcss-primeui`, dependencias de las piezas Tailwind de PrimeUI Pro. Se ajustan
  con la tarea que implementa cada parte.
- **Roles dentro del workspace:** por definir.
- **Licencia de PrimeUI Pro:** falta la clave (`docs/frontend-stack.md`).
- **Pantallas sin maqueta** (Clients, Expenses, Transfers, páginas legales): heredan
  tokens, radios, tipografía y micro-interacciones; siguen con el drawer con velo hasta
  tener maqueta.

## 13. Maquetas del rediseño

Fuentes en `docs/design/redesign-2026/` (índice en su `README.md`). Lo que muestran y el
producto no tiene es **planificado** (`PRODUCT.md`; notas n1–n6 de `canvas.json`).

| # | Pantalla | Archivo | Qué dibuja | Librerías |
| --- | --- | --- | --- | --- |
| 1 | Tasks, lista | `Main.dc.html` | Shell, encabezado de proyecto, pestañas, filtros, lista agrupada (§6.2, §6.3) | DataGrid |
| 2 | Tasks, panel abierto | `Detail.dc.html` | Panel no modal, propiedades, subtareas, actividad; tabla reducida (§6.4) | DataGrid, Text Editor |
| 3 | Tasks, nueva tarea | `Create.dc.html` | Panel vacío, subtareas vacías, pie Cancel / Create | Text Editor |
| 4 | Dashboard | `Dashboard.dc.html` | Stat strip, Income vs expenses, Hours tracked, Rate per client, Time by type, Due this week, Balance by account | TanStack Charts, DataGrid |
| 5 | Incomes | `Incomes.dc.html` | Stat strip, Income by month, By client, filtros, tabla | TanStack Charts, DataGrid |
| 6 | Timer | `Timer.dc.html` | Timer corriendo, Your day, línea del día, sesiones, Time by type (§6.5) | TanStack Charts, DataGrid |
| 7 | Settings | `Settings.dc.html` | Sub-nav Account / Workspace, Profile, Appearance, tablas de Workspace (§6.5) | DataGrid |
| 8 | Login | `Login.dc.html` | Pantalla partida, email, Continue, aviso de alta (§6.9) | propios |
| 9 | Code | `Code.dc.html` | OTP 3 + 3, Change email, Verify, Back, reenvío (§6.9) | propios |
| 10 | Setup | `Setup.dc.html` | Primer uso: perfil, workspace, idioma, moneda, tema, invitaciones (§6.9) | propios |

Board, Timeline y Calendar no tienen maqueta: usan Task Board, Gantt y Scheduler con
los tokens de este documento. **Íconos:** solo Keyline (`keyline-icons.json` lista los
dibujos de las maquetas; la app los vendoriza en `app/shared/vendor/icons/`).

## 14. Decisiones registradas

| Fecha | Decisión |
| --- | --- |
| 2026-12-22 | Dos locales `en` + `es` (default abierto). Solo Light / Dark / System; se quitan las seis paletas. |
| 2026-12-22 | Producto colaborativo (responsable, miembros, Ajustes de Workspace, comentarios); el workspace es el límite de datos. |
| 2026-12-22 | El diseño nuevo manda sobre las reglas de contraste y los tests previos; foco visible y teclado siguen vinculantes. |
| 2026-12-22 | Radios (§4), shell y nav (§6.2), panel no modal (§6.4), Inter + mono para IDs (§3), solo Keyline. |
| 2026-12-25 | Color de marca índigo (§1, §2.5); sin degradados, resplandores ni vidrio. |
| 2026-12-25 | Pantallas Login, Code y Setup (§6.9). |
| 2026-12-25 | Micro-interacciones obligatorias según `emil-design-eng` (§7.2). |
| 2026-12-25 | PrimeUI Pro obligatorio para DataGrid, Scheduler, Gantt, Task Board y Text Editor (§6.7). |
| 2026-12-25 | TanStack Query, DB, Store y Charts obligatorios; Pinia migra a TanStack Store (§6.8, `docs/frontend-stack.md`). |
