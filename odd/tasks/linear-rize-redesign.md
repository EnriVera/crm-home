# Linear-Rize redesign (apps/web)

Fecha: 2026-02-14 · Owner: el Gentleman
Origen: critique impeccable sobre todo el producto (60 hallazgos, Design Health 17/40).
Alcance: `apps/web` únicamente, salvo que una tarea declare lo contrario.

## Specs

S1. El diseño se parece a Linear: "solo toma en cuenta que el diceño se parezca a linear".
    Operacionalizado como vocabulario visual: filas planas con hairline en vez de cards
    flotantes, sin `hover:-translate-y-px`, sin `shadow-sm` por registro, controles
    `rounded-md h-8` en vez de `rounded-full`, un solo componente de botón, un solo
    componente de lista.

S2. Las funcionalidades se parecen a Linear: "que las funcionalidades sean pareciada".
    Operacionalizado como: paleta de comandos en `⌘K`/`Ctrl+K` como superficie de acción
    primaria, capa de atajos globales (`n`, `t`, `c`, `/`, `?`), navegación por teclado en
    el kanban, y topbar que dice dónde estás y qué está corriendo.

S3. El scheduler se parece a Rize: "que la parte de squeduler se parezca a rize".
    Operacionalizado para `/time`: línea de tiempo vertical de 24 h con bloques posicionados
    por hora y coloreados por tipo, encuadre de sesión en el timer activo, y resumen diario
    que reemplaza las dos listas duplicadas actuales.

S4. El acento es verde: "que el acento del color sea verde".
    Vinculante en las 7 paletas. Hoy Gruvbox (`#66620c` / `#b8bb26`) y Solarized
    (`#586800` / `#859900`) son oliva.

S5. DESIGN.md no es contrato para este trabajo: "no es necesario que tomes de referencia
    el @DESIGN.md". Se usa como evidencia del look incumbente, no como restricción.
    DESIGN.md se reescribe al cerrar la feature, no antes.

S6. Las decisiones técnicas las toma el agente: "Decidi vos, cual es lo mejor para la app".
    Las decisiones tomadas están en `## Decisiones` y son vinculantes para las tareas.

S7. El timer se liga a tarea y cliente. `time.subtitle` ya promete "Registrá tu tiempo y
    ligalo a una tarea" y `brand.timer` promete "Timer libre o ligado a una tarea"; hoy
    `time.vue:152` manda solo `{ title }` y descarta la selección del datalist. El producto
    no puede cumplir su propio posicionamiento ("la rentabilidad por cliente es una consulta,
    no una exportación", PRODUCT.md) sin esto.

S8. Ninguna tarea baja el piso de accesibilidad ya medido: `--rule` a 44% (3:1 sobre
    7 paletas × 2 temas), `--primary-text` a 4.5:1 sobre `--selected`, y
    `apps/web/tests/e2e/contrast.spec.ts` sigue pasando.

## Decisiones

D1. **Las paletas pasan a ser solo neutros; el verde es global.** Una paleta declara
    `--background`, `--sidebar`, `--surface`, `--selected`, `--text-*` y nada más.
    `--primary` se declara una vez: `#15803d` claro / `#22c55e` oscuro. Arregla S4 en las
    7 paletas y borra 12 declaraciones. (Responde a la pregunta 3 del critique.)

D2. **La rampa `--color-primary-*` se deriva de `--primary`** con `oklch(from …)`, la misma
    sintaxis que ya usan `--zone`/`--fill`/`--hover`, y los 53 usos migran a pares
    semánticos (`bg-primary-subtle`, `text-primary-text`, `border-primary-hover`), que ya
    existen en `tokens.css:69` y `:50`. La rampa queda solo para el preset de PrimeVue.
    (Pregunta 5: pares semánticos, no rampa-como-sistema.)

D3. **Se queda Inter y se enmienda PRODUCT.md.** Poppins a 11–14 px es geométrica y ancha:
    es peor para tablas densas, que es el 80% de esta app. El objetivo Linear exige Inter.
    El compromiso de marca se corrige en PRODUCT.md, no en el código. (Pregunta 4.)

D4. **Entrada de acción que se borra al llegar ⌘K: los tiles "add" de las grillas y la fila
    de 5 pills de vencimiento.** Las pills se van adentro de un popover "Filtrar" con badge
    de activos. El botón "crear" del header se queda (es la afordancia descubrible para el
    usuario que no sabe que existe ⌘K). Queda una acción primaria por pantalla. (Pregunta 1.)

D5. **Orden: primero el vínculo de datos, después la piel.** T1 (timer↔tarea/cliente) y el
    cliente 360 van antes del timeline de Rize, porque un timeline de bloques sin cliente es
    un reloj bonito que no contesta la pregunta del producto. (Pregunta 2.)

D8. **El cliente 360 se parte en dos por evidencia del backend** (ver L5). Horas y tareas por
    cliente son agregación en el front sobre endpoints que ya devuelven `timer_client_id` y
    `task_clie_id`: entran en esta feature (T13). **Plata por cliente no existe a nivel
    schema** — `income`/`expense` no tienen columna de cliente y ningún endpoint agrega por
    cliente. Eso es migración + contrato + caso de uso, es alto riesgo (item 1: datos
    almacenados) y sale de esta feature: queda como T19, bloqueada hasta que el usuario
    decida si la plata se liga por movimiento o por un modelo de tarifas sobre `schedules`.

D9. **La ejecución va sobre LayerFS** (pedido del usuario, L6): una Branch por unidad de
    trabajo, writers en paralelo solo sobre superficies de edición disjuntas, y `./lf land`
    por unidad antes de commitear en git.

D6. **PrimeVue se adopta donde paga o se saca.** Decisión: se adopta en `DataTable`, `Select`,
    `DatePicker` y `Toast`, que son los cuatro lugares donde hoy hay HTML a mano peor que la
    librería ya temeada. No se adopta en filas, kanban ni drawers.

D7. **Un commit por unidad de trabajo, ~400 líneas, en rama de feature.** Push, PR y merge
    quedan como decisión del usuario.

## Tasks

| ID | S | Qué | Ruta | Commit |
|---|---|---|---|---|
| T1 | S7, S6 | Ligar el timer a tarea/cliente/tipo/categoría desde `/time` y desde el drawer de tarea (F23, F24) | TDD inline | |
| T2 | S4, S8 | Paletas solo-neutros + `--primary` verde global; re-medir contraste (F35, F36) | TDD inline | |
| T3 | S4, S1 | Derivar la rampa de `--primary` y migrar los 53 usos a pares semánticos (F37, F46) | worker | |
| T4 | S1 | Borrar los alias legacy de `main.css` y migrar ~30 call sites + regla ESLint (F44, F45, F19) | worker | |
| T5 | S8 | Foco visible en todos los inputs; región `aria-live`; teclado en el tablist de config (F43, F50) | TDD inline | |
| T6 | S1 | Capa de feedback: toasts de éxito, undo en delete, confirm de borrado de tarea, confirm destructivo en rojo, error de kanban no tragado (F49, F51, F52, F53, F55, F56) | worker | |
| T7 | S2 | `useKeymap` + hoja de atajos `?` + teclado en el kanban (F3, F4) | worker | |
| T8 | S2 | Paleta de comandos `⌘K` + topbar reconstruido con identidad de página y pill de timer (F1, F2, F16) | worker | |
| T9 | S1 | Vocabulario plano: `<Button>`, `<SearchInput>`, `<ViewSwitcher>`, `<RecordList>`/`<RecordRow>` y migración de las 5 listas a mano (F5, F6, F7, F8, F10, F15) | worker | |
| T10 | S1 | Drawer a ras + kanban plano + scrim tokenizado (F9, F17, F47) | TDD inline |  |
| T11 | S1, D4 | Densidad: toolbar de `/tasks` a una fila con popover Filtrar, `/dashboard` sin cajas, stat rows al header, nav de 9 a 8 (F11, F12, F13, F22, F54) | worker | |
| T12 | S3 | `/time` Rize: rail de 24 h con bloques posicionados, fusión de las dos listas, color estable por tipo, encuadre de sesión, estado "corriendo" propio (F25, F26, F27, F29, F30, F33) | worker | |
| T13 | S7, D5, D8 | Cliente 360 (lo que el backend ya permite): filtro por cliente en `/time`, tabla horas-por-cliente en el dashboard, card y drawer de cliente con tareas y horas (F34 parcial, F60, F28) | worker | |
| T14 | S1 | Deduplicar los 8 colores de datos, fallback tokenizado, alpha con `color-mix`, filtros de `/time` a popovers (F40, F41, F42, F31) | worker | |
| T15 | S2 | Ayuda: hoja de atajos, coachmark del timer, empty state de `/tasks` que nombra la próxima acción (F59) | TDD inline | |
| T16 | S1, D6 | Adoptar PrimeVue en DataTable/Select/DatePicker/Toast (F14, F48) | worker | |
| T17 | S1, S5 | Copy: "Panel" en vez de "Dashboard", una sola palabra para el timer, `tasks.subtitle` honesto, logomark SVG único (F57, F58, F18) | worker | `2ff1bcd` |
| T18 | S3, S5 | Reescribir DESIGN.md y enmendar el compromiso tipográfico de PRODUCT.md (D3, F38, F39) | inline | |
| T19 | S7, D8 | **Bloqueada:** plata por cliente (migración `inco_clie_id`/`expe_clie_id` + contrato + agregación). Espera decisión del usuario sobre el modelo. Alto riesgo item 1. | — | |

## Log

L1. Pedido original del usuario, verbatim:
    "usando la skill de impecable, auditame la web para mejorar el diceño de la app, no es
    necesario que tomes de referencia el @DESIGN.md , solo toma en cuenta que el diceño se
    parezca a linear y que las funcionalidades sean pareciada y que la parte de squeduler se
    parezca a rize y que el acento del color sea verde"

L2. Segundo mensaje del usuario, verbatim:
    "Decidi vos, cual es lo mejor para la app y cuando estes listo implementemos con ODD"

L3. Evidencia: critique impeccable, Assessment A en sub-agente aislado (60 hallazgos con
    `file:line`), Assessment B inline (detector `impeccable detect` sobre `app/ui` y
    `app/layouts` → `[]` exit 0; 114 literales de color fuera de `tokens.css`; 51 `.vue`,
    9.529 líneas). Sin verificación en browser: no había dev server corriendo.

L5. Evidencia de viabilidad (explorador read-only sobre contract + migraciones + API):
    `startTimerInputSchema` (`packages/contract/src/time/timer-contracts.ts:35-43`) ya acepta
    `timer_task_id/client_id/type_id/category_id`; `start-timer.ts:96-101` los inserta;
    `apps/web/app/infrastructure/time/orpc-timer.ts:43-52` ya los manda y `use-timer.ts:139-155`
    ya los acepta → T1 es solo UI. `/rpc/time/history` devuelve `timer_client_id` y
    `timer_duration_seconds` (sin filtro server por cliente, tope 500/página) y `/rpc/tasks/list`
    devuelve `task_clie_id` → horas y tareas por cliente se agregan en el front.
    `003_incomes.ts:18-32` y `004_expenses.ts:21-33` **no tienen columna de cliente** y ningún
    endpoint agrega por cliente → plata por cliente es trabajo de backend (T19).

L6. Tercer mensaje del usuario, verbatim: "Porbemos de lanzar varias tareas usando layerfs"

L7. Cuarto mensaje del usuario, verbatim: "usa kiri no docker"

L8. Substrato de ejecución: LayerFS quedó con el Store al día (`main@9fe02627f1d2`) y
    `lf sync` commiteado, pero el sandbox no arranca (`sandbox create stopped at
    Executable: Io(NotFound)` en `engine/crates/layerfs-api/src/sandbox/create.rs:329`):
    falta el binario que `lf.env` declara y el socket apuntaba a Docker en vez de Kiri
    (`/run/kiri/docker.sock`). Sin `lf run` no hay RED observable dentro del Store, así que
    el lote corre con **writers en paralelo sobre el árbol principal con superficies de
    edición disjuntas**, que es la otra forma que el runtime acepta. T0b persigue el
    sandbox sobre Kiri.

L9. T17 cerrado en `2ff1bcd`. Decisión de vocabulario del worker: se adopta "Timer" sin
    traducir (el término que ya usan los usuarios de Toggl/Clockify) y "Panel" para
    `/dashboard`. `tasks.subtitle` pasó a "tareas en total" porque los estados son columnas
    definidas por el usuario y el modelo no marca cuál es terminal: "activas" no se podía
    computar con honestidad.

L4. Respuestas del usuario al cuestionario de arranque: modo antislop `during`; alcance
    "todo el producto"; entrega "informe + plan de tokens/acento verde".
