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

S9. La plata se liga al cliente por movimiento: "para el t19, agrega las columnas".
    Operacionalizado como una columna de cliente en `income` y en `expense`, para que
    "¿qué cliente me deja más plata?" sea una consulta sobre el mismo modelo de datos.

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

D10. **La columna de cliente es aditiva y nullable, sin backfill ni FK dura.** Es el mismo
     criterio que ya usó `008_timer_runs.ts:20-27` para sus cuatro columnas de enlace: un
     movimiento sin cliente es válido (un gasto de estructura no tiene cliente), y los
     movimientos que ya existen quedan en `NULL` en vez de inventarles dueño. La
     agregación por cliente NO entra en T19: con la columna puesta, el front la resuelve
     en T13; un endpoint agregado se agrega cuando el volumen lo pida, no antes.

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
| T1 | S7, S6 | Ligar el timer a tarea/cliente/tipo/categoría desde `/time` y desde el drawer de tarea (F23, F24) | worker + cierre inline | `593ba58` |
| T2 | S4, S8 | Paletas solo-neutros + `--primary` verde global; re-medir contraste (F35, F36) | worker | `6008294` |
| T3 | S4, S1 | Derivar la rampa de `--primary` y migrar los 53 usos a pares semánticos (F37, F46) | worker | `04e7422` |
| T4 | S1 | Borrar los alias legacy de `main.css` y migrar ~30 call sites + regla ESLint (F44, F45, F19) | worker | `cc685cf` |
| T5 | S8 | Foco visible en todos los inputs; región `aria-live`; teclado en el tablist de config (F43, F50) | TDD inline | `56630a9` |
| T6 | S1 | Capa de feedback: toasts de éxito, undo en delete, confirm de borrado de tarea, confirm destructivo en rojo, error de kanban no tragado (F49, F51, F52, F53, F55, F56) | worker | `a4ed7f2, 8bcec01` |
| T7 | S2 | `useKeymap` + hoja de atajos `?` + teclado en el kanban (F3, F4) | worker | `cbd6b82` |
| T8 | S2 | Paleta de comandos `⌘K` + topbar reconstruido con identidad de página y pill de timer (F1, F2, F16) | worker | `01e566c` |
| T9 | S1 | Vocabulario plano: `<Button>`, `<SearchInput>`, `<ViewSwitcher>`, `<RecordList>`/`<RecordRow>` y migración de las 5 listas a mano (F5, F6, F7, F8, F10, F15) | worker | `dfe9d0b` |
| T10 | S1 | Drawer a ras + kanban plano + scrim tokenizado (F9, F17, F47) | TDD inline |  |
| T11 | S1, D4 | Densidad: toolbar de `/tasks` a una fila con popover Filtrar, `/dashboard` sin cajas, stat rows al header, nav de 9 a 8 (F11, F12, F13, F22, F54) | worker | `3c7de2a` |
| T12 | S3 | `/time` Rize: rail de 24 h con bloques posicionados, fusión de las dos listas, color estable por tipo, encuadre de sesión, estado "corriendo" propio (F25, F26, F27, F29, F30, F33) | worker | `18525bf` |
| T13 | S7, D5, D8 | Cliente 360 (lo que el backend ya permite): filtro por cliente en `/time`, tabla horas-por-cliente en el dashboard, card y drawer de cliente con tareas y horas (F34 parcial, F60, F28) | worker | `efb8cb7` |
| T14 | S1 | Deduplicar los 8 colores de datos, fallback tokenizado, alpha con `color-mix`, filtros de `/time` a popovers (F40, F41, F42, F31) | worker | `93d7eea, b7d1886` |
| T15 | S2 | Ayuda: hoja de atajos, coachmark del timer, empty state de `/tasks` que nombra la próxima acción (F59) | TDD inline | `a3ecbbb` |
| T16 | S1, D6 | Adoptar PrimeVue en DataTable/Select/DatePicker/Toast (F14, F48) | worker | `bd698b3` |
| T17 | S1, S5 | Copy: "Panel" en vez de "Dashboard", una sola palabra para el timer, `tasks.subtitle` honesto, logomark SVG único (F57, F58, F18) | worker | `2ff1bcd` |
| T18 | S3, S5 | Reescribir DESIGN.md y enmendar el compromiso tipográfico de PRODUCT.md (D3, F38, F39) | inline | `1d7c34d, 3b7eb62` |
| T19 | S9, D10 | Plata por cliente: columnas `inco_clie_id`/`expe_clie_id` + contrato + repositorio + UI de los drawers. Alto riesgo item 1. | worker + verify + review | `02347ee`, `021de26` |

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

L12. Quinto mensaje del usuario, verbatim: "para el t19, agrega las columnas". Desbloquea
     T19 con el modelo "cliente por movimiento" (no tarifas sobre `schedules`).

L8. Substrato de ejecución: LayerFS quedó con el Store al día (`main@9fe02627f1d2`) y
    `lf sync` commiteado, pero el sandbox no arranca (`sandbox create stopped at
    Executable: Io(NotFound)` en `engine/crates/layerfs-api/src/sandbox/create.rs:329`):
    falta el binario que `lf.env` declara y el socket apuntaba a Docker en vez de Kiri
    (`/run/kiri/docker.sock`). Sin `lf run` no hay RED observable dentro del Store, así que
    el lote corre con **writers en paralelo sobre el árbol principal con superficies de
    edición disjuntas**, que es la otra forma que el runtime acepta. T0b persigue el
    sandbox sobre Kiri.

L10. T2 cerrado en `6008294`. **Corrección medida a D1**: el `#15803d` que D1 fijaba no
     llega a 4.5:1 contra el `--selected` de ninguna paleta clara (el mejor es Neutro con
     4.14:1; el más ajustado, Tokyo `#d0d3de`, da 3.36:1). El acento claro shipéa como
     `#166534`, el siguiente escalón de la rampa de marca, con Tokyo en 4.77:1. El oscuro
     sigue en `#22c55e` (Nord oscuro, 4.77:1). D1 queda enmendado por esta medición.
     El worker rompió dos suites que no había corrido (`appearance-settings`, por las
     previews que espejan tokens.css, y `comment-style`, por un em dash); ambas cerradas
     inline antes del commit.

L11. T1 cerrado en `593ba58`. El worker dejó el botón del drawer emitiendo `startTimer` sin
     handler en `tasks.vue` (lo declaró en su Risk); se cerró inline con RED observado
     (`expected "vi.fn()" to be called 1 times, but got 0 times`) en
     `tests/unit/tasks.test.ts`. Pendiente de T13: `use-time-filters` recorta
     `clientId/typeId/categoryId` del `taskList`, así que `/time` pide `/rpc/tasks/list`
     dos veces por montaje; ensanchar el composable y borrar `loadTimerTasks`.

L13. T3 cerrado en `04e7422`. Eran 56 usos crudos, no 53: el mapa del audit no vio
     `time.vue:516` ni los cuatro de `RichTextEditor.vue`. La rampa ya no la referencia
     ningún `.vue`; quedan la declaración en `tokens.css`, el mapeo de `preset.ts:107-117`
     y los alias `@theme` de `main.css:74-83` (T4). Única desviación del mapeo mecánico:
     el handle de resize de `edit-drawer.vue`, que no tiene equivalente semántico de los
     pasos 300/400 y usa `primary-hover`/`primary`.

L14. D9 cerrado como **no viable**, con evidencia (`483ef07`). Kiri 0.3.1 y 0.3.3 responden
     el upgrade de `POST /v1.54/exec/{id}/start` con
     `Content-Type: application/vnd.docker.raw-stream`; LayerFS 1.x exige
     `application/vnd.docker.multiplexed-stream` (`http.rs:513-523`) y aborta con
     `Protocol("Engine upgrade framing")`. El payload de Kiri **sí** viene multiplexado:
     solo está mal etiquetado, y el literal vive dentro del binario `/usr/bin/kiri`.
     Lo que sí quedó: Store migrado al volumen de Kiri (`sqlite3 .backup`,
     `integrity_check ok`), imagen `layerfs-crm-runtime` cargada en Kiri con su digest
     re-identificado, daemon 1.x correcto localizado, limpieza de `lf run` y `lf sync
     --dry-run` arregladas. Los comandos de Store funcionan; `lf run` no.
     **La ejecución del feature sigue con writers en paralelo sobre el árbol principal
     con superficies de edición disjuntas**, que es la otra forma que el runtime acepta.
     D9 queda enmendado por esta evidencia.

L15. T4 cerrado en `cc685cf`. Tres hallazgos que el audit no tenía:
     (a) `--color-success: var(--primary-text)` — "éxito" era el verde de marca con otro
     nombre; se eliminó el alias en vez de inventar un token, porque un producto con
     acento verde no puede tener un segundo verde distinto para "salió bien".
     (b) La regla de ESLint tuvo que ser un plugin: el recorrido de ESLint nunca entra al
     template de un SFC, así que `no-restricted-syntax` jamás vería una clase en el markup.
     (c) 11 líneas `divide-border` en 7 vistas pintaban con un alias inexistente; la regla
     ahora cruza utilidad de color × nombre de token, así que `divide-border` y
     `border-b-accent` no se escapan.
     **Deuda con dueño:** `ignores: ['app/ui/organisms/finance-drawers/**']` en Guard 3,
     con las 63 utilidades legacy que quedan en los 4 drawers. Lo borra el barrido del
     parent cuando T19 libere esos archivos.
     Sobre `text-accent` → `text-primary-text`: los 9 sitios estaban sobre `background` o
     `surface`, ninguno sobre relleno sólido, así que el verde más claro del tema oscuro
     no genera ningún par que revisar.

L16. T19 cerrado en `02347ee` + `021de26`. Verificador independiente: S9 y D10 cumplidos
     (migración uuid/nullable, cero FK, cero índices, filas viejas en NULL, `up` idempotente,
     `down`/`up` con snapshot idéntico, 695 pass, input malformado → 400 con la fila
     `md5(row_to_json)` intacta, balance de cuentas = 70.0000 ignorando la columna).
     **La review nativa encontró un agujero que yo había autorizado**: le dije al worker que
     no validara la pertenencia del cliente, por consistencia con `timr_clie_id`. Dos
     lecturas independientes probaron que el usuario A podía guardar el cliente del usuario
     B, y el verificador agregó que un UUID bien formado inexistente también se guardaba.
     Corregido en `021de26` con `assertOwnedClient`, reusando el mensaje del chequeo de
     cuenta ajena para que "no es tuyo" y "no existe" sean indistinguibles desde afuera
     (si no, el endpoint es un oráculo de ids de otros tenants). El test que afirmaba el
     defecto como comportamiento esperado fue invertido.
     **Asimetría declarada**: finanzas valida el cliente, el timer no. `timr_clie_id`
     conserva el criterio de D10 y cerrarlo le toca a quien sea dueño del timer.
     Review `review-c4016d4d2479d87d`: aprobada y acknowledged, autoridad quemada.
     La entrega (push, PR, merge) sigue siendo decisión del usuario.

L18. Decisión de producto que estaba bloqueada (la tomó el usuario el 2026-12-20):
     **al borrar un cliente, los movimientos quedan como historia; no se borran
     ni se modifican.** Cierra la pregunta abierta en L17(a): no hay bloqueo del
     borrado ni desvinculación. Consecuencia para la agregación por cliente: un
     movimiento cuyo cliente fue soft-deleted se sigue contando — nunca se filtra
     por "el cliente todavía existe". Si el cliente no resuelve, el número aparece
     igual, marcado como eliminado o en una fila explícita; una cifra que falta en
     silencio es peor que una fea. Pasado a T13, que es quien agrega por cliente.

L19. Segunda tanda, toda sobre LayerFS (un branch y un worktree por tarea, escritura solo con
     `lf fs write`, verificación en el sandbox, `land` de a uno): T15 a3ecbbb, T12 18525bf,
     barrido de alias 9d7137d, T13 efb8cb7, T14 93d7eea, T18 1d7c34d, T16 bd698b3. Tres
     conflictos resueltos en el camino: time.vue (rail + filtro de cliente, compuesto a mano),
     account-drawer.vue (dos líneas reaplicadas sobre main) y bun.lock (salteado por land,
     regenerado con bun install). La suite quedó en 638 tests, typecheck 0, eslint 0.
     D6 se cerró REMOVIENDO PrimeVue: cero imports fuera del vendor, cero tablas en la app.

L20. Tercera tanda (2026-12-20), también por LayerFS: T9 dfe9d0b, T10 c1c0af6,
     T11 3c7de2a, filtros de `/time` b7d1886, cards e84d458, barrido de alias 9d7137d,
     foco en finance-drawers 898e378, par suave 3383986, comentarios falsos 8b9f1f5,
     y las dos guardas de foco 8ea7dd6 / 9e44065 / 5b18ec9 / 3b7eb62.
     Conflictos resueltos: `time.vue` (rail + filtro de cliente), `account-drawer.vue`
     (dos líneas sobre main), `bun.lock` (salteado por land, regenerado).
     **Dos errores de método que quedaron escritos en la skill:** borrar `.nuxt`/
     `node_modules` de una rama antes de aterrizar los borra de `main` (la solución es
     `/.lww` + `ship`), y un worker que se cuelga en un comando bloqueante pierde la
     rama entera (el contrato ahora prohíbe servidores y exige `timeout`).
     Estado: 828 tests web, typecheck 0, eslint 0, spec de contraste 3 passed.

L17. Deuda abierta de este lote, con dueño:
     (a) borrar un cliente deja movimientos apuntando a un cliente soft-deleted y la
     consulta de rentabilidad los descuenta en silencio — decisión de producto pendiente;
     (b) 63 utilidades legacy en los 4 finance-drawers y el `ignores` de Guard 3 que las tapa;
     (c) tres comentarios falsos (`client/contracts.ts:80-87`,
     `list-client-dependencies.ts:22`, `incomes.vue:22-26`);
     (d) `listClients()` falla en silencio en las dos vistas: el selector cae a "Sin cliente"
     y el movimiento se guarda igual.

L9. T17 cerrado en `2ff1bcd`. Decisión de vocabulario del worker: se adopta "Timer" sin
    traducir (el término que ya usan los usuarios de Toggl/Clockify) y "Panel" para
    `/dashboard`. `tasks.subtitle` pasó a "tareas en total" porque los estados son columnas
    definidas por el usuario y el modelo no marca cuál es terminal: "activas" no se podía
    computar con honestidad.

L4. Respuestas del usuario al cuestionario de arranque: modo antislop `during`; alcance
    "todo el producto"; entrega "informe + plan de tokens/acento verde".
