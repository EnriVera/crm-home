# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Definido en `docs/PRD-v4.md` §11.1 (stack del frontend, bloqueado) y en `docs/PRD-v2.md` §10 (decisión ya tomada, no delegada): monolito-monorepo con turborepo; backend nitro + h3 + orpc + kysely + PostgreSQL sobre bun; frontend `apps/web` en Nuxt 4 + Vue 3.5 (SPA, `ssr: false`) con TypeScript estricto, Tailwind CSS v4, Pinia, XState v5, TanStack Query (vue) sobre orpc, vee-validate + zod y @orpc/client contra `@crm/contract`. Reglas arquitectónicas vinculantes: ports & adapters en backend y wrappers de librerías en frontend — ninguna herramienta de terceros se importa desde la lógica de negocio.

**Hoy:** `@tanstack/vue-query` y `@orpc/tanstack-query` están instalados pero ningún archivo de `apps/web/app` los usa: los adapters de `app/infrastructure/` llaman al cliente oRPC directo (`app/shared/vendor/orpc/`). El estado de cliente vive en tres stores de Pinia (`app/stores/auth.ts`, `app/stores/sidebar.ts`, `app/stores/theme.ts`). Los gráficos están dibujados a mano, el texto rico es Tiptap y el arrastre es `vue-draggable-plus`, cada uno detrás de su wrapper en `app/shared/vendor/`.

**Decidido (2026-12-25), objetivo del frontend** (detalle en `docs/frontend-stack.md`):

- **PrimeUI Pro for Vue** (https://vue.primeuipro.dev/), obligatorio para sus familias: DataGrid (toda tabla de datos), Scheduler (calendario de tareas y entradas del timer), Gantt (vista Timeline), Task Board (vista Board) y Text Editor (descripción de tarea y comentarios). Licencia comercial; la clave está pendiente.
- **TanStack**, obligatorio: Query (server state, sobre oRPC), DB (colecciones normalizadas, joins y escrituras optimistas sobre Query), Store (estado solo de UI) y Charts (todo gráfico de la app). DB está en RC y Store y Charts en alpha: versiones fijadas y riesgo de cambio de API registrado.
- **Pinia queda reemplazado por TanStack Store.** Contradice el stack bloqueado de PRD-v4 §11.1; la decisión posterior manda. Los tres stores de Pinia migran como trabajo de implementación. XState sigue para los flujos con estados.
- La regla de wrappers sigue vigente: cada librería entra por `apps/web/app/shared/vendor/<tool>/`.

## Users

- **Primario:** freelancer / consultor independiente que trabaja con varios clientes y hoy gestiona tareas (Trello), tiempo (Toggl/Clockify) y finanzas (Excel/Notion) en herramientas fragmentadas. Su trabajo: ejecutar tareas, trackear su tiempo y entender su rentabilidad sin duplicar carga de datos.
- **Secundario:** profesional que quiere CRM + time-tracking + finanzas personales unificado, aunque no facture por hora.
- **Planificado:** compañeros de un workspace que el usuario invita (colaboración, decidida el 2026-12-22).

## Product Purpose

Una sola aplicación web donde tareas, tiempo trackeado y movimientos de dinero comparten los mismos tipos, categorías y clientes. Responde dos preguntas sin exportar nada: "¿en qué se me fue el día?" y "¿qué cliente me deja más dinero?".

Éxito medible (PRD §4): primer timer trackeado dentro de las 24 h de registrado; retención ≥ 4 días/semana con actividad; ≥ 60 % de tareas completadas con tiempo asociado; ≥ 5 movimientos financieros/semana por usuario activo (Fase 2).

## Positioning

A diferencia de las herramientas puntuales que el usuario combina hoy, CRM-HOME conecta nativamente qué hace, cuánto tiempo le lleva y cuánto dinero genera, sobre el mismo modelo de datos — la rentabilidad por cliente es una consulta, no una exportación.

## Operating Context

- Uso web desktop-first, responsive (sin app mobile nativa — no-goal explícito).
- El timer es un ritual central del día: arranca/para muchas veces, debe sobrevivir cierres de browser y cruce de medianoche (heartbeat por websocket cada 30 s).
- Producto multi-user. Hoy cada usuario está aislado y no hay colaboración ni workspaces. **Decidido (2026-12-22): el producto será colaborativo** (responsable, miembros, Ajustes de Workspace, comentarios), con el **workspace** como límite de datos; es capacidad planificada.
- Registro implícito passwordless: el primer OTP validado crea la cuenta y siembra datos por defecto. Hoy, tras el código, la app va directo a `/dashboard` (`apps/web/app/ui/views/login-verification.vue`). **Decidido (2026-12-25):** un primer uso (Setup) crea el workspace antes del Dashboard.
- Páginas legales públicas (términos, privacidad, cookies) con aceptación registrada al registrarse.

## Capabilities and Constraints

- **Fase 1 (MVP):** login OTP, config (usuario, apariencia, tipos, categorías, cuentas, apps, monedas, adjuntos), clients, tasks (grilla/kanban/lista con drag & drop), schedule (timer + historial + gráfico), dashboard mínimo, modo oscuro persistido, páginas legales, telemetría backend OpenTelemetry (OTLP vendor-neutral).
- **Fase 2:** finance completo (income, expenses, transfers), dashboard financiero, adjuntos en todos los módulos, re-aceptación de términos versionados.
- **Fase 3:** reportes avanzados, más módulos vía tabla `apps`, telemetría frontend.
- **No-goals:** app mobile nativa, conversión de monedas, facturación electrónica/invoices, notificaciones push. La colaboración entre usuarios dejó de ser no-goal (2026-12-22).
- **Idioma de UI:** hoy un solo locale `es` (`apps/web/nuxt.config.ts`), cadenas en `apps/web/i18n/i18n.config.ts`. **Decidido (2026-12-22):** dos locales, `en` + `es`; el copy de las maquetas está en inglés. Implementarlo exige agregar `en`, traducir las claves y revisar las pruebas que fijan textos en español. **Abierto:** locale por defecto.
- **Moneda default del seed:** ARS para la cuenta "Efectivo" inicial (el usuario puede crear cuentas en otras monedas).
- **Capacidades planificadas (rediseño 2026, no existen todavía).** Las muestran las maquetas de `docs/design/redesign-2026/` (notas n1–n6 de `canvas.json`):
  - **Tareas (n1):** proyectos como padre de las tareas, con estado ("On track"), descripción y progreso; selector de proyecto en el sidebar con búsqueda y "New project"; clave de tarea por proyecto (`DAT-145`); prioridad (Low, Medium, High, Urgent) con glifos; responsable y miembros; etiquetas (varias por tarea); relación Blocks / Blocked by; subtareas con estado, responsable y progreso; actividad con comentarios y registro de cambios de campo (hoy solo `createdAt` y el evento `TaskMoved`); vistas Timeline y Calendar; filtros por Assignee, Label y Priority; Copy link y Open as full page (una ruta por tarea).
  - **Shell, Timer y Ajustes (n3, n4):** búsqueda de registros (tareas, clientes, proyectos) desde la barra global (hoy la paleta solo llega a pantallas, creaciones y acciones); timer ligado a una subtarea (hoy a una tarea); Ajustes en grupos Account y Workspace; estado On / Off por App.
  - **Nueva tarea, Dashboard e Incomes (n5):** nueva tarea en el panel lateral con Create fijo al pie; estado vacío de subtareas; Dashboard con horas por día, tarifa por cliente (ingresos ÷ horas trackeadas), tiempo por tipo y vencimientos de la semana; Incomes con gráficos por mes y por cliente, filtros por Client, Account y Category y rango de fechas; tooltip en hover; la vista de tabla de cada gráfico está por diseñar.
  - **Acceso y primer uso (n6):** Login y Code ya existen (email + código de 6 dígitos, reenvío a los 30 s) y el rediseño solo los reviste. **Setup** es nuevo: nombre, workspace, idioma (English, Español), moneda principal, tema e invitación de compañeros por email; se guardan desde el primer uso. Necesita **workspaces e invitaciones** en el backend.
  - **Colaboración:** responsable, miembros del workspace, Ajustes de Workspace y comentarios. Los miembros comparten todo lo que hay dentro del workspace; **los roles y permisos dentro del workspace están por definir**.
- **Decisiones abiertas:** redacción final de textos legales (pendiente revisión profesional), backend de observabilidad en producción, locale por defecto, roles dentro del workspace, clave de licencia de PrimeUI Pro.

## Brand Commitments

Vinculantes por decisión del usuario (PRD §9 y decisiones posteriores):

- Diseño **minimalista**: mucho aire, una acción primaria por pantalla, sin ornamento: sin degradados, resplandores, halos, fondos de grilla, eyebrow labels ni vidrio.
- **Color de marca.** Hoy, verde `#166534` claro / `#22c55e` oscuro (`apps/web/app/assets/css/tokens.css`). **Decidido (2026-12-25):** índigo `#4f46e5` (hover `#4338ca`, texto `#4338ca`, suave `#eef0ff`, borde `#dfe2ff`; panel de marca de acceso `#312e81`) en botón primario, nav activa, pestaña activa, sub-nav de Ajustes, checkboxes, foco de la búsqueda y tiles de proyecto. El índigo `#5b5bd6` marca "en curso" y el foco, el verde `#3db56b` "hecho" y el naranja `#e8772e` "urgente". Valores y reglas en `DESIGN.md`.
- **Rediseño 2026 (aprobado, no implementado en esta rama):** shell gris con el contenido en una tarjeta blanca, búsqueda global centrada (Ctrl K), sin topbar ni breadcrumb, selector de proyecto en lugar del logo, Finance colapsable, radio 5 px en todo control, panel de tarea no modal, íconos solo Keyline, micro-interacciones obligatorias en todo elemento interactivo. Fuente: `DESIGN.md` y `docs/design/redesign-2026/`.
- **Tipografía Inter** (`@fontsource-variable/inter`, self-hosted) más monoespaciada para IDs. El compromiso original nombraba Poppins y se corrigió: a 11-14 px Poppins es geométrica y ancha, y en tablas densas eso se paga en ancho de columna y en lectura de cifras. `apps/web/app/assets/css/main.css` importa `@fontsource-variable/inter` y `apps/web/app/assets/css/tokens.css` declara `--font-family`. Decisión D3 de `odd/tasks/linear-rize-redesign.md`.
- **Modo oscuro** soportado en toda la app. Hoy: tema más siete paletas en Ajustes › Apariencia. **Decidido (2026-12-22):** solo Light / Dark / System; las seis paletas extra se retiran.

## Evidence on Hand

- `docs/PRD-v2.md` — PRD corregido por revisión dual (schema SQL, auth, reglas de negocio, marco de producto). Fuente única de verdad del producto.
- `docs/PRD-v4.md` — PRD del frontend actual (rutas, módulos, stack); su contrato visual quedó reemplazado por `DESIGN.md`.
- `docs/PRD.md` — versión original (histórico).
- `DESIGN.md` — autoridad visual de `apps/web` (hoy y objetivo).
- `docs/frontend-stack.md` — cómo se usan PrimeUI Pro y TanStack en esta app.
- `docs/design/redesign-2026/` — maquetas del rediseño 2026 (10 pantallas) y su generador.
- No hay testimonios ni contenido legal final: el trabajo futuro no debe fabricarlos.

## Product Principles

1. **Un solo modelo de datos para trabajo, tiempo y dinero** — toda feature que rompa esa conexión va contra el producto.
2. **El timer nunca pierde tiempo** — la confianza en el tracking es la activación.
3. **Aislamiento de herramientas** — cambiar una librería o proveedor es cambiar un adapter, nunca el negocio.
4. **Aislamiento de datos** — hoy ninguna query cruza usuarios, jamás. Con la colaboración, el límite pasa a ser el **workspace** (decidido el 2026-12-22): ninguna query cruza de un workspace a otro.
5. **Saldos y estado calculados, no mutados** — editar o borrar nunca requiere "revertir" nada.

## Accessibility & Inclusion

Compromiso **WCAG 2.2 AA** en foco visible, navegación completa por teclado (crítico en el tablero, el DataGrid y el panel de tarea), labels y roles correctos, y `prefers-reduced-motion` en toda micro-interacción. El contraste de color dejó de ser una compuerta (2026-12-22): los valores del rediseño son la referencia y los textos por debajo de 4.5:1 son una concesión aceptada por el responsable del producto (tabla informativa en `DESIGN.md` §2.4). El foco visible y el teclado siguen siendo vinculantes.
