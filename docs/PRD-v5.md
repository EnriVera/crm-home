# CRM-HOME — PRD v5 (Tareas tipo Linear + Tiempo tipo Rize, web-v3 sobre PrimeVue 5)

> **Estado:** borrador para revisión. Reemplaza a PRD-v4 en los módulos **Tareas** y **Schedule (tiempo)**, en el **stack de UI del frontend** y en la **estrategia de caché del navegador**. Todo lo que este documento no toca se hereda de PRD-v4 (que a su vez hereda de PRD-v2): login OTP, Config, Clientes, Finanzas, páginas legales, reglas globales §6.
>
> **Referencias de producto (funcionalidad, no copia visual):**
> - Tareas: Linear, a través de la reimplementación abierta `croffasia/itsaplan` (https://github.com/croffasia/itsaplan).
> - Tiempo: Rize (https://rize.io/).
> - UI: PrimeVue 5 (https://primevue.dev/; v5.0.x es la versión vigente, v4 quedó congelada en 4.5.5 y la API es compatible).
> - Diseño: ver `docs/DESIGN.md` (documento aparte, pensado para pasarlo a Claude Design).
>
> **Alcance de backend:** a diferencia de PRD-v4, este PRD **sí cambia** `apps/api` y `packages/contract`: nuevas tablas, columnas y procedimientos orpc. Las migraciones son aditivas; nada existente se borra en v5.

---

## 0. Delta respecto de PRD-v4

| Área | PRD-v4 | PRD-v5 |
| --- | --- | --- |
| Tareas | Título, descripción, cliente, tipo, categoría, estado, vencimiento. Kanban/grilla/lista. | Modelo tipo Linear: proyectos, identificador `CRM-123`, prioridad, estimación, etiquetas, subtareas, relaciones, ciclos, vista de detalle, vistas guardadas, paleta de comandos, atajos de teclado, acciones masivas, historial de actividad. |
| Tiempo | Timer manual con barra, historial, donut. Tabla `timer_run`. | Tracker tipo Rize adaptado a la web: timer desde cualquier lugar, entradas manuales editables, línea de tiempo del día, detección de inactividad, sesiones de foco con pausas, facturable + tarifa, hoja de horas semanal, reportes por cliente/proyecto/tarea, reglas de asignación automática. Extensión de navegador opcional en Fase 2. |
| UI kit | shadcn-vue + Zag (en el papel); Tailwind escrito a mano (en el código) | **PrimeVue 5** en modo *styled* con preset propio (`definePreset` sobre `@primeuix/themes/aura-compat`, base 14 px) generado desde `tokens.css`, más `tailwindcss-primeui` para utilidades. Encapsulado en `shared/vendor/primevue/`. |
| Datos en cliente | TanStack Query declarado, sin uso real | TanStack Query **obligatorio** para toda lectura; caché persistida en IndexedDB; `KeepAlive` para vistas; service worker para assets. §11. |
| Tiempo real | Websocket (en el papel); no existe en el código | **SSE** (`/events`) para invalidación de caché y estado del timer entre pestañas. Websocket descartado (D-v5-4). |
| Heartbeat | 30 s por websocket (papel) / 60 s HTTP (código) | 60 s HTTP se mantiene; además `BroadcastChannel` entre pestañas para que solo una pestaña envíe heartbeat. |
| Rutas | Sin detalle de tarea | Nuevas rutas: `/tasks/:identifier`, `/projects`, `/projects/:id`, `/cycles`, `/time`, `/time/timesheet`, `/time/reports`. `/schedules` redirige a `/time`. |

---

## 1. Problema (refinado)

PRD-v4 resuelve "dónde anoto qué hago y cuánto tardo", pero de forma plana: una lista de tareas sin estructura y un cronómetro que depende de que la persona se acuerde de apretar play. En la práctica:

1. **Las tareas no escalan.** Con más de ~40 tareas abiertas, sin proyectos, prioridad ni filtros guardados, el kanban se vuelve una pared. El usuario vuelve a Linear/Trello.
2. **El tiempo se pierde.** El timer manual registra lo que el usuario recuerda registrar. Rize resuelve esto midiendo actividad sin intervención; en la web no podemos ver otras apps, pero sí podemos detectar inactividad, sugerir y hacer que arrancar el timer cueste una tecla.
3. **El tiempo no se convierte en dinero.** No hay tarifa ni marca de facturable, así que la promesa central de PRD-v4 §3 (tareas, tiempo y dinero comparten clientes) no se cumple en ningún reporte.

## 2. Usuario objetivo (sin cambios)

Freelancer o consultor con varios clientes. Una sola persona por cuenta. **La colaboración multiusuario sigue fuera de alcance** (PRD-v4 §5): por eso este PRD toma de Linear la estructura y la velocidad, no los equipos, asignaciones ni notificaciones a terceros.

## 3. Propuesta de valor

"Abro el CRM, aprieto `C` para crear una tarea, `T` para arrancar el timer sobre ella, y a fin de mes sé cuánto le facturo a cada cliente y cuánto me rindió cada hora."

## 4. Métricas de éxito (agregadas a las de PRD-v4 §4)

| Métrica | Objetivo |
| --- | --- |
| Tareas creadas con teclado (paleta o atajo) | ≥ 50 % de las tareas creadas tras la semana 2 |
| Tiempo con tarea o cliente asociado | ≥ 80 % de los segundos registrados por semana |
| Inactividad resuelta | ≥ 90 % de los avisos de inactividad respondidos (conservar / descartar) dentro de la sesión |
| Hoja de horas revisada | ≥ 1 apertura semanal de `/time/timesheet` |
| Navegación sin red | Volver a una vista ya visitada muestra datos en < 100 ms (desde caché) |

## 5. Fases

**Fase 1 (este PRD, obligatorio):**
- Tareas: proyectos, identificadores, prioridad, estimación, etiquetas, subtareas, relaciones, detalle, vistas lista/tablero, filtros y agrupación, vistas guardadas, paleta de comandos, atajos, acciones masivas, actividad.
- Tiempo: timer global, entradas manuales, línea de tiempo diaria, inactividad, sesiones de foco, facturable/tarifa, hoja de horas, reportes básicos.
- Frontend: migración de átomos/moléculas a PrimeVue, caché en capas.
- Backend: migraciones, contrato, SSE.

**Fase 2:**
- Ciclos (sprints semanales/quincenales) con burn-up.
- Extensión de navegador (Chrome/Firefox) que registra dominio activo y lo sugiere como tiempo.
- Reglas automáticas de asignación (dominio/palabra clave → cliente/proyecto).
- Rentabilidad: tiempo × tarifa vs. ingresos reales por cliente (cruza con Finanzas).
- Triage (bandeja de entrada para tareas creadas rápido sin clasificar).

**Fase 3:**
- Agente de escritorio opcional (captura de app activa, como Rize). Requiere decisión de producto aparte (privacidad, firma de binarios).
- Exportación CSV/PDF de hojas de horas.
- Hitos dentro de proyectos y vista roadmap.

**No-goals de v5:** asignar tareas a otras personas, comentarios de terceros, notificaciones push, integraciones con GitHub/Slack, IA que categoriza actividad, captura de pantallas.

---

## 6. Decisiones globales nuevas

Se suman a PRD-v4 §6 (todas siguen vigentes: `<prefix>_user_id` en todo, soft delete universal, ports & adapters, una moneda por cuenta).

| ID | Decisión | Motivo |
| --- | --- | --- |
| D-v5-1 | **PrimeVue 5 modo styled + preset propio sobre `aura-compat`**, no modo unstyled. | El modo unstyled obliga a escribir pass-through para ~40 componentes; el styled con `definePreset` deja cambiar tokens en un solo lugar. Alternativa: unstyled + Tailwind PT si el preset no alcanza para igualar `DESIGN.md` (se reevalúa tras el spike de §10.4). |
| D-v5-2 | **Todo componente PrimeVue se importa desde `shared/vendor/primevue/`**, nunca de `primevue/*` directo en `ui/`. Lint lo bloquea. | Regla de ports & adapters de PRD-v2 §6. Permite cambiar de librería por componente. |
| D-v5-3 | **TanStack Query es la única vía de lectura** de datos del servidor. Pinia queda para estado de UI (sidebar, preferencias, selección). | Hoy hay fetch manual en vistas; sin una sola caché no hay persistencia ni invalidación coherente. |
| D-v5-4 | **SSE en lugar de websocket** para tiempo real. | Solo necesitamos servidor → cliente (invalidaciones, timer). SSE va sobre HTTP, reconecta solo, pasa cookies y proxies sin configuración extra. El cliente → servidor sigue siendo orpc. |
| D-v5-5 | **El reloj del timer es del servidor.** El cliente muestra `now - started_at` con el offset medido en `/rpc/time/current`. | Heredado de PRD-v4 §8.5; se reafirma porque ahora hay varias pestañas y una extensión. |
| D-v5-6 | **Identificador de tarea por proyecto**: `<PROJECT_KEY>-<n>` (ej. `WEB-42`). Tareas sin proyecto usan la clave de la cuenta (`CRM-n`). El número nunca se reutiliza. | Igual que Linear; es lo que permite referenciar tareas en texto y en la paleta. |
| D-v5-7 | **Estados con categoría fija.** Cada estado configurable pertenece a una de: `backlog`, `unstarted`, `started`, `completed`, `canceled`. Los reportes y reglas usan la categoría, no el nombre. | Hoy los estados son texto libre; "¿está terminada?" depende del nombre. |
| D-v5-8 | **Tarifa resuelta por cascada**: tarea → proyecto → cliente → tarifa por defecto de la cuenta. Se guarda un *snapshot* de la tarifa en cada entrada de tiempo al cerrarla. | Cambiar la tarifa de un cliente no debe reescribir lo ya facturado. |
| D-v5-9 | **La captura de actividad es opt-in y local-first.** La extensión (Fase 2) guarda dominios, nunca URLs completas ni contenido, y el usuario puede borrar cualquier muestra. | Privacidad; Rize hace lo mismo con su modo de exclusiones. |

---

## 7. Navegación y rutas (delta sobre PRD-v4 §7)

Sidebar (orden fijo):

| Ítem | Ruta | Notas |
| --- | --- | --- |
| Inbox | `/inbox` | Fase 2 (triage). Oculto en Fase 1. |
| Mis tareas | `/tasks` | Vista por defecto: lista agrupada por estado, filtro "abiertas". |
| Proyectos | `/projects` | Lista de proyectos; clic → `/projects/:id`. |
| Ciclos | `/cycles` | Fase 2. Oculto en Fase 1. |
| Tiempo | `/time` | Reemplaza `/schedules` (redirect 301 en la tabla de rutas). |
| Clientes | `/clients` | Sin cambios funcionales; agrega tarifa por hora. |
| Finanzas | grupo | Sin cambios. |
| Dashboard | `/dashboard` | Se reordena al final; suma widgets de tiempo. |
| Config | `/config` | Nuevas pestañas: `proyectos`, `etiquetas`, `estados` (ya existe), `tiempo` (inactividad, foco, tarifa por defecto, día laboral). |

Rutas nuevas (todas en `app/router/routes.ts`, PRD-v4 §12):

| Ruta | Pantalla | Query params tipados (zod) |
| --- | --- | --- |
| `/tasks` | Lista/tablero de tareas | `view=list\|board`, `group=status\|priority\|project\|client\|label\|none`, `order=manual\|priority\|updated\|created\|due`, `f=<filtro serializado>`, `sv=<savedViewId>`, `peek=<identifier>` |
| `/tasks/:identifier` | Detalle de tarea a pantalla completa | `tab=activity\|time` |
| `/projects` | Lista de proyectos | `status=active\|paused\|completed\|all` |
| `/projects/:id` | Proyecto: tareas + resumen + tiempo | mismos params que `/tasks` |
| `/time` | Día: timer, línea de tiempo, entradas | `date=YYYY-MM-DD` |
| `/time/timesheet` | Hoja de horas semanal | `week=YYYY-Www`, `by=project\|client\|task` |
| `/time/reports` | Reportes | `from`, `to`, `by=client\|project\|type\|category\|label`, `billable=all\|yes\|no` |

El parámetro `peek` abre la tarea en un panel lateral sobre la lista (como el peek de Linear) sin cambiar de ruta; `Enter` lo abre a pantalla completa.

---

## 8. Módulo Tareas

### 8.1 Entidades

| Entidad | Qué es | Campos principales |
| --- | --- | --- |
| Proyecto | Agrupa tareas con un objetivo y, opcionalmente, un cliente. | nombre, clave (2–5 letras mayúsculas, única por cuenta), descripción, cliente opcional, estado (`planned`, `active`, `paused`, `completed`, `canceled`), fecha inicio, fecha objetivo, color (token de dato), icono (Keyline Icons, nombre del set vendorizado), tarifa por hora opcional, orden. |
| Tarea | Unidad de trabajo. | identificador, título, descripción (tiptap → JSON + markdown), estado, prioridad, estimación, proyecto, cliente, tipo, categoría, etiquetas, padre (subtarea), vencimiento, fecha de inicio, completada_en, cancelada_en, archivada_en, orden manual, tarifa opcional, facturable por defecto. |
| Estado | Columna del flujo. | nombre, color, categoría (D-v5-7), orden. Seed: Backlog (backlog), Pendiente (unstarted), En curso (started), En revisión (started), Hecha (completed), Cancelada (canceled). |
| Etiqueta | Marca transversal. | nombre, color, grupo opcional (las etiquetas de un mismo grupo son excluyentes, como en Linear). |
| Relación | Vínculo entre dos tareas. | tipo: `blocks`, `related`, `duplicate_of`. `blocked_by` es la vista inversa de `blocks`, no se guarda. |
| Actividad | Historial inmutable de cambios. | actor (siempre el usuario o `system`), campo, valor anterior, valor nuevo, fecha. |
| Nota | Comentario propio sobre la tarea (bitácora). | cuerpo rich text, fecha. Reemplaza "comentarios" de Linear en un producto de una sola persona. |
| Vista guardada | Filtro + agrupación + orden con nombre. | nombre, ícono, alcance (`tasks` o `project:<id>`), payload JSON validado por zod, fijada en sidebar sí/no. |
| Ciclo (Fase 2) | Período de tiempo con tareas comprometidas. | número, inicio, fin, nombre opcional. Duración configurable (1 o 2 semanas). Las tareas no completadas pasan al siguiente ciclo al cerrar. |

Prioridad: `0 sin prioridad`, `1 urgente`, `2 alta`, `3 media`, `4 baja` (mismos valores que Linear, para que "ordenar por prioridad" sea un `ORDER BY` numérico con 0 al final).

Estimación: escala configurable por cuenta en Config → Tareas: `none`, `fibonacci` (1, 2, 3, 5, 8), `tshirt` (XS–XL mapeado a 1–5), `hours` (horas decimales). Si la escala es `hours`, el reporte de tiempo compara estimado vs. registrado.

### 8.2 Vistas

**Lista** (por defecto):
- Filas compactas de 36 px: prioridad (icono), identificador, título, etiquetas (máx. 2 visibles + `+n`), proyecto, vencimiento, estimación, avatar de cliente (iniciales). Columnas configurables desde el menú "Mostrar".
- Agrupación con encabezados colapsables y contador. Agrupar por `status` muestra los grupos en el orden de categoría.
- Subtareas indentadas bajo su padre cuando la agrupación lo permite; contador `2/5` en el padre.
- Implementación: `DataTable` de PrimeVue con `virtualScrollerOptions` (`itemSize` fijo, modo lazy) y `rowGroupMode="subheader"`; selección múltiple con `Shift`/`Cmd`.

**Tablero:**
- Columnas por el campo de agrupación (por defecto estado). Tarjeta: identificador, título (2 líneas máx.), prioridad, etiquetas, vencimiento, estimación, indicador de timer activo.
- Arrastrar entre columnas cambia el campo agrupado (estado, prioridad, proyecto…). Arrastrar dentro de la columna cambia el orden manual. Persistencia con orden fraccional (ya existe `tasks/move`; se generaliza).
- Columnas vacías se pueden ocultar desde "Mostrar".

**Detalle (`/tasks/:identifier` y peek):**
- Columna principal: título editable en línea, descripción tiptap, subtareas (lista con checkbox que mueve la subtarea a la categoría `completed`), relaciones, notas, actividad.
- Columna lateral de propiedades: estado, prioridad, estimación, proyecto, cliente, tipo, categoría, etiquetas, vencimiento, ciclo, facturable, tarifa. Cada propiedad se edita con un popover buscable (`Popover` + `Listbox` con filtro) y tiene su atajo.
- Bloque "Tiempo": total registrado, estimado, botón de timer, últimas 5 entradas.

### 8.3 Filtros

- Barra de filtros con chips combinables por AND: estado (o categoría), prioridad, proyecto, cliente, etiqueta, tipo, categoría, vencimiento (`vencida`, `hoy`, `esta semana`, `sin fecha`, rango), creada/actualizada (rango relativo), estimación, "tiene timer activo", "tiene subtareas", "bloqueada".
- Cada chip admite `es` / `no es` / `es cualquiera de`.
- Búsqueda de texto sobre identificador, título y descripción (Postgres `tsvector` en español + trigram para identificador).
- El filtro se serializa en la URL (`f=`) para que un enlace reproduzca la vista exacta.
- "Guardar como vista" crea una Vista guardada con el estado actual.

### 8.4 Paleta de comandos y teclado

Paleta (`Cmd/Ctrl+K`): búsqueda difusa sobre comandos, tareas (por identificador o título), proyectos, clientes y vistas. Contextual: con tareas seleccionadas muestra primero acciones sobre ellas.

Atajos globales (deshabilitados dentro de inputs, excepto `Esc` y `Cmd+Enter`):

| Tecla | Acción |
| --- | --- |
| `C` | Crear tarea (abre el drawer con proyecto/estado del contexto actual) |
| `Cmd+K` | Paleta |
| `/` | Foco en búsqueda |
| `G` luego `T` / `P` / `I` / `C` | Ir a Tareas / Proyectos / Tiempo / Clientes |
| `J` / `K` | Siguiente / anterior fila |
| `X` | Seleccionar fila |
| `Enter` | Abrir detalle |
| `Espacio` | Abrir/cerrar peek |
| `S` | Cambiar estado |
| `P` | Cambiar prioridad |
| `L` | Etiquetas |
| `E` | Estimación |
| `Shift+D` | Vencimiento |
| `T` | Iniciar/detener timer sobre la tarea enfocada |
| `Cmd+Shift+.` | Archivar |
| `?` | Hoja de atajos |

Los atajos se declaran en un único registro (`app/shared/keyboard/registry.ts`) que alimenta la paleta y la hoja `?`, para que nunca diverjan.

### 8.5 Acciones masivas

Con N filas seleccionadas aparece una barra flotante abajo: cambiar estado, prioridad, proyecto, etiquetas (agregar/quitar), vencimiento, archivar, borrar. Un único request (`tasks/bulkUpdate`) con la lista de IDs y el parche; la UI aplica el cambio optimista y revierte si falla.

### 8.6 Comportamientos automáticos

- Mover a categoría `started` registra `started_at` si estaba vacío.
- Mover a `completed`/`canceled` registra la fecha correspondiente y **detiene el timer** si corría sobre esa tarea (con toast "Timer detenido: 1 h 12 min en WEB-42").
- Iniciar timer sobre una tarea en `backlog`/`unstarted` la mueve al primer estado `started` (configurable en Config → Tiempo, activado por defecto).
- Completar todas las subtareas no completa el padre; muestra una sugerencia en el detalle.
- Tareas completadas hace más de N días (por defecto 30, configurable) se archivan solas por un job diario. Archivadas no aparecen en vistas salvo filtro explícito.
- Crear tarea con texto que contiene `#etiqueta`, `!1`–`!4` (prioridad) o `@cliente` en el título los interpreta y los quita del título (atajo de captura rápida). Opcional, se desactiva en Config.

### 8.7 Estados vacíos, carga y error

| Situación | Texto | Acción |
| --- | --- | --- |
| Sin tareas (primer uso) | "Todavía no hay tareas. Creá la primera o importá desde un CSV." | Botón "Crear tarea" (`C`) |
| Filtro sin resultados | "Ninguna tarea cumple estos filtros." | "Limpiar filtros" |
| Proyecto sin tareas | "Este proyecto no tiene tareas." | "Crear tarea en <proyecto>" |
| Error de carga | "No pudimos cargar las tareas. Revisá la conexión." | "Reintentar"; si hay caché, se muestra con aviso "Mostrando datos guardados de las 14:32" |
| Carga | Skeleton de 8 filas con la altura real de la fila | — |

La importación CSV queda en Fase 2; el texto de Fase 1 omite "importá desde un CSV".

---

## 9. Módulo Tiempo

### 9.1 Qué tomamos de Rize y qué no

| Rize | v5 web | Razón |
| --- | --- | --- |
| Captura automática de apps y sitios | **No** en Fase 1. Fase 2: extensión de navegador (solo dominios). Fase 3: agente de escritorio opcional. | Una pestaña web no puede ver otras apps. |
| Sesiones de foco con objetivo | **Sí** | Se implementa sobre el timer. |
| Pausas sugeridas | **Sí** (aviso tras N minutos de foco continuo) | |
| Detección de inactividad | **Sí**, con Idle Detection API donde exista (Chromium, con permiso) y fallback por actividad dentro de la app + `visibilitychange`. | |
| Asignar tiempo a cliente/proyecto/tarea | **Sí**, núcleo del módulo | |
| Reglas automáticas | Fase 2 (con la extensión) | Sin captura no hay qué clasificar. |
| Puntaje de productividad / foco | **Simplificado**: % del día laboral con tiempo asignado + minutos en sesiones de foco. Sin puntaje opaco. | Un número sin fórmula visible no ayuda a decidir. |
| Facturable y reportes | **Sí** | |

### 9.2 Entidades

| Entidad | Campos principales |
| --- | --- |
| Entrada de tiempo (`time_entry`, evoluciona `timer_run`) | descripción, inicio, fin (null si corre), duración, tarea, proyecto, cliente, tipo, categoría, etiquetas, facturable, tarifa snapshot, moneda snapshot, origen (`timer`, `manual`, `resumed`, `focus`, `extension`, `split`), segundos de inactividad descartados, última señal (heartbeat), nota. |
| Sesión de foco | objetivo en minutos, entrada de tiempo vinculada, pausas tomadas, estado (`running`, `completed`, `abandoned`). |
| Muestra de actividad (Fase 2) | dominio, título de pestaña opcional (desactivado por defecto), inicio, fin, entrada sugerida/asignada, descartada sí/no. |
| Regla de asignación (Fase 2) | condición (dominio, palabra en título, rango horario), destino (cliente/proyecto/tarea/tipo), prioridad. |
| Preferencias de tiempo | umbral de inactividad (min, por defecto 5), duración de foco por defecto (min, 50), pausa sugerida (min, 10), día laboral (inicio, fin, días), objetivo diario (horas), tarifa por defecto, redondeo de facturación (`none`, 5, 6, 15 min, hacia arriba). |

### 9.3 Timer global

- Barra de timer fija en el encabezado de la app, visible en todas las rutas (no solo en `/time`): descripción, chip de tarea/proyecto/cliente, duración con `tabular-nums`, botón play/stop.
- Arrancar desde: la barra, la paleta (`Cmd+K` → "Iniciar timer…"), el atajo `T` sobre una tarea, el botón del detalle de tarea, una entrada anterior ("reanudar"), una fila de la hoja de horas.
- Arrancar un timer con otro corriendo cierra el anterior (regla heredada).
- **Varias pestañas:** el estado del timer llega por SSE y se replica por `BroadcastChannel`. Una sola pestaña (líder elegida con Web Locks API) envía el heartbeat.
- **Título de la pestaña** muestra `1:12:05 · WEB-42` mientras corre, para verlo con la pestaña en segundo plano.
- Corte de seguridad de 12 h (heredado): el servidor cierra entradas sin heartbeat hace > 12 h y marca la entrada para revisión.

### 9.4 Inactividad

1. Con el timer corriendo, el cliente detecta inactividad: sin eventos de teclado/mouse en la app **y** (si hay permiso) `IdleDetector` reporta `userState = idle`, durante el umbral configurado.
2. Al volver, modal: "Estuviste inactivo 23 min (14:05–14:28). ¿Qué hacemos con ese tiempo?" con tres opciones: **Conservar**, **Descartar y seguir**, **Descartar y detener**. Una cuarta opción "Asignar a otra cosa" abre el selector de tarea/cliente y divide la entrada.
3. Si el usuario no responde y cierra la pestaña, la próxima carga muestra el mismo aviso desde el servidor (la entrada queda con `idle_pending_from/to`).
4. Sin permiso de `IdleDetector`, solo se mide inactividad dentro de las pestañas de la app; el texto del modal lo aclara una sola vez ("Solo vemos actividad en esta app. Activá la detección del sistema en Config → Tiempo").

### 9.5 Sesiones de foco

- "Iniciar foco" pide objetivo (por defecto 50 min) y tarea opcional. Corre un timer normal con `origin = focus` y una cuenta regresiva visible.
- Al llegar al objetivo: toast + sonido opcional; la entrada sigue corriendo hasta que el usuario la detenga (no corta trabajo en curso).
- Tras el foco, sugerencia de pausa de N minutos. La pausa no se registra como tiempo.
- El resumen diario muestra minutos en foco y sesiones completadas vs. abandonadas.

### 9.6 Vista Día (`/time`)

- **Línea de tiempo vertical** del día (00–24, con el día laboral resaltado) donde cada entrada es un bloque coloreado por proyecto o cliente. Los huecos dentro del día laboral se marcan como "sin registrar" y un clic sobre un hueco crea una entrada manual con ese rango.
- Arrastrar los bordes de un bloque cambia inicio/fin; arrastrar el bloque lo mueve; `Alt+clic` divide en dos en ese punto.
- Lista de entradas a la derecha con edición en línea (descripción, tarea, facturable, horas).
- Resumen arriba: total del día, facturable, % del objetivo diario, minutos en foco.
- Superposiciones: el servidor rechaza entradas que se superponen con otra (salvo `extension`, que son muestras); la UI marca el conflicto y ofrece recortar.

### 9.7 Hoja de horas (`/time/timesheet`)

- Grilla semanal: filas = proyecto/cliente/tarea (según `by`), columnas = lunes a domingo + total. Celdas editables en formato `1:30` o `1.5`.
- Editar una celda crea o ajusta una entrada manual de ese día para esa fila (no reparte sobre entradas existentes; muestra la diferencia como entrada nueva "ajuste").
- Totales por fila, por día y semana; facturable vs. no facturable.
- Navegación semana anterior/siguiente con `[` y `]`.
- "Copiar filas de la semana anterior" agrega las filas sin horas.

### 9.8 Reportes (`/time/reports`)

Cada gráfico se titula con la pregunta que responde:

| Pregunta | Visual |
| --- | --- |
| "¿A qué cliente le dediqué más horas este mes?" | Barras horizontales ordenadas, con monto facturable al lado |
| "¿Cómo se repartió mi semana?" | Barras apiladas por día, color por proyecto |
| "¿Cuánto de lo que trabajé es facturable?" | Un número grande + barra 100 % facturable/no facturable |
| "¿Qué tareas se pasaron de su estimación?" | Tabla: tarea, estimado, registrado, diferencia (solo si la escala es `hours`) |
| "¿Cuánto rinde cada hora por cliente?" (Fase 2) | Tabla: cliente, horas, ingresos (Finanzas), ingreso/hora |

Tabla de detalle debajo con agrupación y exportación (Fase 3). Gráficos con Chart.js directo (el componente `Chart` de PrimeVue está deprecado en v5 y sale en v6), envuelto en `vendor/chart`; se elimina la dependencia muerta de unovis.

### 9.9 Extensión de navegador (Fase 2, especificación mínima)

- Manifest V3, permisos `tabs`, `idle`, `storage`, `alarms`. Sin `<all_urls>` de contenido.
- Registra `{ domain, start, end }` del tab activo cuando la ventana tiene foco, en bloques de ≥ 30 s. Lista de dominios excluidos editable.
- Se autentica con un token de dispositivo emitido desde Config → Tiempo → "Conectar extensión" (revocable), no con la cookie de sesión.
- Envía lotes cada 5 min a `time/activity/ingest`. Las muestras aparecen en la línea de tiempo como franja gris tenue debajo de las entradas, con botón "convertir en entrada" o "asignar a…".

---

## 10. Frontend (web-v3)

### 10.1 Stack (delta sobre PRD-v4 §11.1)

| Concern | PRD-v4 | PRD-v5 |
| --- | --- | --- |
| Componentes | shadcn-vue + Zag (papel) / Tailwind a mano | **PrimeVue 5** (`primevue`, `@primeuix/themes`, `@primevue/nuxt-module`). Preset base `aura-compat` (14 px; la variante normal de v5 usa 16 px y no da la densidad buscada). `aura-compat` tiene soporte hasta junio 2027: antes de esa fecha hay que migrar a `aura` ajustando la escala tipográfica del preset. |
| Tema | `tokens.css` | `tokens.css` sigue siendo la fuente (grises OKLCH, verde, 6 paletas bajo `data-palette`); un script genera `app/theme/preset.ts` (`definePreset(Aura, …)`) desde los mismos tokens, y el preset referencia variables CSS (`var(--…)`) para que tema y paleta cambien sin regenerarlo. Prohibido editar el preset a mano. |
| Utilidades CSS | Tailwind v4 | Tailwind v4 + `tailwindcss-primeui` (expone `bg-primary`, `text-muted-color`, etc. ligados al preset) |
| Date picker | Zag | `DatePicker` de PrimeVue |
| OTP | Zag pin-input | `InputOtp` de PrimeVue (verificar ceros a la izquierda en el spike) |
| Toasts | vue-sonner | `Toast` de PrimeVue (una sola superficie, abajo a la derecha) |
| Charts | unovis (sin uso) | Chart.js directo vía `vendor/chart` (no el `Chart` de PrimeVue, deprecado en v5) |
| Tablas | — | `DataTable` con virtual scroll |
| Overlays | — | `Drawer`, `Dialog`, `Popover`, `Menu`, `ContextMenu` |
| Paleta | — | `CommandMenu` de PrimeVue 5 (combobox accesible) dentro de `Dialog`; atajo `Cmd/Ctrl+K` cableado por nosotros (el demo usa `Cmd+L`). Ranking de resultados de tareas lo hace el servidor (`tasks/search`). |
| Drag & drop | vue-draggable-plus | Se mantiene (PrimeVue no cubre kanban) |
| Rich text | tiptap | Se mantiene (el `Editor` de PrimeVue usa Quill, está deprecado en v5 y no lee JSON de tiptap) |
| Datos | TanStack Query (sin uso) | TanStack Query + `@orpc/tanstack-query`, obligatorio (D-v5-3) |
| Persistencia de caché | — | `@tanstack/query-persist-client-core` + `idb-keyval` (IndexedDB) |
| PWA / assets | — | `@vite-pwa/nuxt` (Workbox), solo precache de assets estáticos |
| Iconos | Phosphor | **Keyline Icons** (colección Iconify `keyline-icons`, MIT, solo trazo base), vendorizados en `app/shared/vendor/icons/` y registrados con `addCollection` de `@iconify/vue`; sin llamadas a la API de Iconify en runtime. `primeicons` **no** se instala. Los slots de icono de PrimeVue reciben ese componente. Phosphor se elimina. |

### 10.2 Capas y carpetas

Se mantiene atomic design + DDD de PRD-v4. Cambio: los átomos y moléculas pasan a ser envoltorios finos sobre PrimeVue.

```
app/
  shared/
    vendor/
      primevue/        # re-export tipado: Button, InputText, DataTable… con defaults del proyecto
      query/           # QueryClient, persistencia, claves
      sse/             # EventSource con reconexión + mapeo evento → invalidación
      keyboard/        # registro de atajos (tinykeys)
      chart/
    keyboard/registry.ts
  ui/
    atoms/             # AppButton → vendor/primevue Button con variantes de DESIGN.md
    molecules/         # PropertyPicker, FilterChip, TimerBar, PriorityIcon, IdentifierBadge
    organisms/         # TaskList, TaskBoard, TaskDetail, CommandPalette, DayTimeline, TimesheetGrid
    views/
  domain/
    tasks/             # tipos, reglas puras (orden fraccional, parseo de captura rápida)
    time/              # cálculo de duración, redondeo, cascada de tarifa, detección de superposición
  theme/preset.ts      # GENERADO
```

### 10.3 Integración de PrimeVue

- Instalación vía `@primevue/nuxt-module` con `autoImport: false` (las importaciones pasan por `vendor/primevue`, D-v5-2).
- `theme.options.darkModeSelector: '.dark'` para respetar el `user_theme` existente.
- `cssLayer: { name: 'primevue', order: 'theme, base, primevue, utilities' }` para que las utilidades de Tailwind ganen sobre los estilos de PrimeVue sin `!important`.
- Accesibilidad: se usan los componentes tal cual (PrimeVue implementa WAI-ARIA y teclado); el lint prohíbe `div` con `@click` sin rol.
- Densidad: el preset fija `formField.paddingY`/`paddingX` y `list.option.padding` para filas de 32–36 px (densidad tipo Linear). Ver `DESIGN.md` §4.

### 10.4 Spike previo (bloqueante) — HECHO

**Veredicto** (`odd/tasks/prd-v5-primevue-spike.md`, L7, medido en Chromium sobre
los 8 componentes, 7 paletas × 2 temas): el preset aguanta. D-v5-1 como está
escrito sobrevive y **no** hace falta el modo unstyled. Los cambios de token
están aplicados (`e11c698`, `f90cb38`); el pass-through quedó solo para el radio
de 12 px de `Drawer` y `DataTable`, que Aura no tokeniza, por el pass-through
global de PrimeVue (`importPT`). `InputOtp` conserva los ceros a la izquierda
pero no es reemplazo directo del wrapper de Zag (L9).

**Presupuesto de bundle, re-basado sobre el shell** (decisión del dueño tras la
medición de L8). El objetivo original —«< 180 kB gzip de JS inicial en
`/tasks`»— no podía decidir nada: el shell de la app solo mide **197.9 kB gzip**,
ya por encima de ese número antes de cargar un componente. Se separan los dos
problemas:

| Presupuesto | Límite | Medido hoy |
| --- | --- | --- |
| Shell (el JS que carga toda ruta) | ≤ 198 kB gzip | 197.9 kB |
| Una ruta, **por encima** del shell | ≤ 150 kB gzip | `/tasks` a mano: 159.3 kB · los 8 componentes: 118.9 kB |

El límite por ruta sale de lo medido: queda por debajo del `/tasks` escrito a
mano de hoy y por encima del costo de los ocho componentes, así que exige
mejorar sin volver imposible usar la librería. Método de medición: `nuxt build`
de producción, cierre del grafo de imports estáticos de los chunks emitidos,
gzip nivel 9. Un número sin su método no es evidencia.

El plan original del spike, cumplido:
1. Generar el preset desde `tokens.css` y renderizar Button, InputText, Select, DatePicker, DataTable, Drawer, Popover, Toast en claro y oscuro.
2. Comparar contra las pantallas de Claude Design construidas con `DESIGN.md`.
3. Medir peso del bundle (objetivo: < 180 kB gzip de JS inicial en `/tasks`).
4. Verificar `InputOtp` con códigos que empiezan en `0`.

Si el preset no logra la densidad o el estilo, se pasa a modo unstyled con pass-through en Tailwind (D-v5-1, alternativa) solo para los componentes que fallen.

### 10.5 Plan de migración

Por pantalla, de a una, detrás de un flag de build `NUXT_PUBLIC_UI=prime` mientras dure: Login → Config → Clientes → Tareas (nueva) → Tiempo (nueva) → Finanzas → Dashboard. Cada pantalla migrada borra su versión Tailwind a mano en el mismo PR.

---

## 11. Caché en el navegador

Objetivo: volver a una vista ya visitada no hace un request bloqueante ni vuelve a montar componentes que no cambiaron.

### 11.1 Capas

| Capa | Qué guarda | Dónde | Vida |
| --- | --- | --- | --- |
| 1. Assets | JS, CSS, fuentes, iconos | Service worker (Workbox precache), generado por `@vite-pwa/nuxt` | Hasta el próximo deploy (hash en el nombre) |
| 2. Datos | Respuestas orpc | Memoria (TanStack Query) + IndexedDB (persistencia) | `maxAge` de persistencia 7 días y `gcTime` igual a 7 días (TanStack exige `gcTime ≥ maxAge`, si no la query se descarta antes de persistirse); se borra al cerrar sesión |
| 3. Componentes | Instancias de vistas ya montadas | `<KeepAlive :max="6">` alrededor de `<NuxtPage>` para rutas con `meta.keepAlive` | Mientras dure la pestaña |
| 4. Preferencias de UI | Vista elegida, columnas visibles, grupos colapsados, ancho del sidebar | `localStorage` vía Pinia persist | Indefinida |

### 11.2 Política por recurso

`staleTime` define cuándo un dato se considera viejo; mientras no lo sea, no hay request. Al volverse viejo se muestra la caché y se revalida en segundo plano (stale-while-revalidate).

| Recurso | `staleTime` | Invalida por SSE |
| --- | --- | --- |
| Estados, etiquetas, tipos, categorías, proyectos (catálogos) | 30 min | sí |
| Lista de tareas (por filtro) | 60 s | sí |
| Detalle de tarea | 30 s | sí |
| Timer actual | 0 (siempre fresco, viene por SSE) | sí |
| Entradas de un día pasado | 10 min | sí |
| Entradas de hoy | 30 s | sí |
| Reportes | 5 min | no (se recalculan al entrar) |
| Clientes | 10 min | sí |

### 11.3 Reglas

- **Clave de caché** = ruta del procedimiento + input (heredado). Las listas filtradas comparten las entidades: al editar una tarea se actualiza con `setQueriesData` en todas las listas que la contienen, no se invalida todo.
- **Mutaciones optimistas** en: mover tarjeta, cambiar estado/prioridad/etiqueta, acciones masivas, editar entrada de tiempo, start/stop del timer. Rollback con el snapshot en `onError` y toast de error.
- **Persistencia:** `persistQueryClient` con `buster = <versión de la app>-<versión del contrato>`; si cambia el contrato se descarta la caché entera. Solo se persisten queries con `meta.persist = true` (catálogos, listas, detalle); nunca reportes ni el timer.
- **Cierre de sesión:** `queryClient.clear()` + borrar la base de IndexedDB + `caches.delete` de datos (no de assets).
- **SSE** (`GET /events`, cookie de sesión): eventos `{ type: 'invalidate', keys: [...] }`, `{ type: 'timer', entry }`, `{ type: 'idle_pending', entry_id }`. Al reconectar, el cliente invalida todo lo que tenga más de `staleTime`.
- **Sin red:** las vistas muestran la caché con una franja "Sin conexión, mostrando datos de las 14:32". Las mutaciones quedan deshabilitadas (no hay cola offline en v5; se evalúa en Fase 3).
- **KeepAlive:** solo `/tasks`, `/projects/:id`, `/time`, `/clients`. El detalle de tarea no se cachea como componente (varía por id); se cachea su dato.
- **Prefetch:** al pasar el mouse 150 ms sobre una fila de tarea se hace `prefetchQuery` del detalle.

---

## 12. Backend (apps/api)

> **Estado de §12.1 y §12.2** (implementado, `odd/tasks/prd-v5-backend-foundation.md`):
> §12.1 está hecho (los cuatro puntos), §12.2 tiene `011_projects` y las
> migraciones `010b` (módulos) y `010c` (tipo de tarea opcional) que §12.1
> requería y §12.2 no listaba. `012` a `019` siguen pendientes.
> El servidor oRPC volvió a existir (§12.3): el contrato es la fuente del cable
> y la tabla de despacho manual se borró.

### 12.1 Saneamiento previo (deuda detectada entre PRD-v4 y el código)

1. PRD-v4 §13 documenta columnas que no existen (`tast_title` vs. `tast_name`, etc.). **El esquema real del código manda**; este PRD usa los nombres reales y PRD-v4 §13 queda obsoleto.
2. `schedule` en el código son reglas financieras recurrentes; el timer es `timer_run`. v5 renombra el concepto en el contrato: namespace `time/*` para el tiempo, `schedules/*` queda para finanzas recurrentes. **HECHO**: una palabra, un significado, en todas las capas — el cable, la base (el set cerrado de módulos y sus filas), el frontend, las rutas y el i18n. Las reglas recurrentes conservan `/rpc/schedules/*` y quedan sin ruta web hasta que tengan pantalla.
3. `task_type_id`: el contrato lo acepta nulo, el spec decía NOT NULL. **Decisión v5: nullable.** Con proyectos y etiquetas, exigir tipo frena la captura rápida. **HECHO**: la columna, la API, el dominio y el drawer. `null` explícito limpia el tipo y "ausente" lo deja como está; una tarea sin tipo no tiene categoría, porque las categorías cuelgan del tipo.
4. El drawer de tarea muestra vencimiento contra PRD-v4 §17. **Decisión v5: el vencimiento queda visible** (Linear lo tiene; hay filtros que los usan). **Ya estaba implementado.**

### 12.2 Migraciones (aditivas, numeración a partir de `014`)

> **Las convenciones del repositorio le ganan a las de este PRD.** Toda columna
> lleva el prefijo de su tabla, **los timestamps incluidos** (`proj_created_at`,
> no `created_at`), y el dinero es `NUMERIC(19,4)` leído como string, nunca
> `NUMERIC(12,2)`. Las tablas de join prefijan los dos lados. Cada migración
> lleva su `down`, es idempotente y usa `sql` crudo.

> **La numeración la manda el directorio, no este PRD.** Mientras se escribía
> Fase 1, la cola de email tomó `012_email_sending_queue` y
> `013_email_sending_max_attempts`. Dos migraciones con el mismo número son un
> error silencioso: el runner las ordena por número y la que pierde corre en el
> orden equivocado, o no corre. Antes de crear una, mirar
> `apps/api/src/infrastructure/kysely/migrations/` y seguir desde el último
> número real.

Prefijos de columna siguiendo la convención existente.

```
011_projects   -- HECHO
  project (proj_id, proj_user_id, proj_name, proj_key, proj_description, proj_clie_id NULL,
           proj_status, proj_start_date, proj_target_date, proj_color, proj_icon,
           proj_hourly_rate NUMERIC(12,2) NULL, proj_order DOUBLE, proj_next_number INT DEFAULT 1,
           created_at, updated_at, deleted_at)
  UNIQUE (proj_user_id, proj_key) WHERE deleted_at IS NULL

014_task_linear_fields
  task_state + tast_category TEXT CHECK IN (backlog, unstarted, started, completed, canceled)
  task + task_proj_id NULL, task_number INT, task_identifier TEXT, task_priority SMALLINT DEFAULT 0,
         task_estimate NUMERIC(6,2) NULL, task_parent_id NULL, task_start_date, task_started_at,
         task_completed_at, task_canceled_at, task_archived_at, task_billable BOOLEAN NULL,
         task_hourly_rate NUMERIC(12,2) NULL, task_search TSVECTOR (generated)
  UNIQUE (task_user_id, task_identifier)
  INDEX gin(task_search), INDEX (task_user_id, task_tast_id, task_kanban_order)
  task_settings (tase_user_id PK FK user, tase_task_key TEXT DEFAULT 'CRM',
                 tase_next_task_number INT DEFAULT 1, tase_estimate_scale TEXT,
                 tase_auto_archive_days INT DEFAULT 30)
                 -- una fila por usuario; nombrada por su dominio, como time_settings

015_labels
  label (labe_id, labe_user_id, labe_name, labe_color, labe_group_id NULL, ...)
  label_group (lagr_id, lagr_user_id, lagr_name, lagr_exclusive BOOLEAN)
  task_label (task_id, labe_id) PK compuesta

016_task_relations_notes_activity
  task_key_alias (alias_user_id, alias_identifier UNIQUE por usuario, alias_task_id)
  task_relation (tare_id, tare_user_id, tare_from_task_id, tare_to_task_id, tare_type)
  task_note (tano_id, tano_user_id, tano_task_id, tano_body JSONB, ...)
  task_activity (taac_id, taac_user_id, taac_task_id, taac_field, taac_old JSONB, taac_new JSONB,
                 taac_actor TEXT, created_at)   -- append-only, sin soft delete

017_saved_views
  saved_view (save_id, save_user_id, save_name, save_icon, save_scope, save_payload JSONB,
              save_pinned BOOLEAN, save_order DOUBLE, ...)

018_time_entries
  timer_run → se renombra a time_entry (vista de compatibilidad timer_run durante una versión)
  time_entry + tien_proj_id NULL, tien_billable BOOLEAN, tien_rate NUMERIC(12,2) NULL,
               tien_currency TEXT NULL, tien_idle_discarded_seconds INT DEFAULT 0,
               tien_idle_pending_from TIMESTAMPTZ NULL, tien_idle_pending_to TIMESTAMPTZ NULL,
               tien_note TEXT, tien_needs_review BOOLEAN DEFAULT false
  origin CHECK amplía a (timer, manual, resumed, focus, extension, split, adjustment)
  EXCLUDE USING gist (tien_user_id WITH =, tstzrange(start, end) WITH &&)
          WHERE deleted_at IS NULL AND origin <> 'extension'
  time_entry_label (tien_id, labe_id)
  client + clie_hourly_rate NUMERIC(12,2) NULL, clie_billable_default BOOLEAN DEFAULT true

019_focus_and_time_settings
  focus_session (foce_id, foce_user_id, foce_tien_id, foce_target_minutes, foce_breaks INT,
                 foce_status, ...)
  time_settings (tise_user_id PK, idle_threshold_min, focus_default_min, break_min,
                 workday_start TIME, workday_end TIME, workdays SMALLINT[], daily_goal_min,
                 default_rate, rounding_min, auto_start_task BOOLEAN)

-- Fase 2
020_cycles            cycle + task.task_cycl_id
021_activity          activity_sample, assignment_rule, device_token
```

Notas:
- El número de tarea se asigna dentro de una transacción con `UPDATE project SET proj_next_number = proj_next_number + 1 RETURNING` (o el contador de cuenta si no hay proyecto). Mover una tarea a otro proyecto le asigna un identificador nuevo del proyecto destino; el anterior se guarda en `task_key_alias (alias_user_id, alias_identifier, alias_task_id)` para que los enlaces viejos sigan resolviendo (mismo patrón que `issue_key_alias` de itsaplan).
- El `EXCLUDE` de superposición requiere la extensión `btree_gist`.
- `task_activity` se escribe desde los casos de uso, no con triggers, para mantener la lógica en la capa de aplicación (clean architecture).

### 12.3 Contrato orpc (namespaces nuevos o ampliados)

```
projects/   list | get | create | update | archive | remove | reorder
tasks/      list (filtro tipado, cursor) | get (por id o identifier) | create | update | move
            | bulkUpdate | archive | unarchive | remove | search (paleta)
tasks/labels/     list | create | update | remove
tasks/relations/  add | remove
tasks/notes/      list | create | update | remove
tasks/activity/   list (cursor)
views/      list | create | update | remove | reorder
time/       current | start | stop | heartbeat | resolveIdle
time/entries/     list (rango, filtros) | create | update | split | merge | remove
time/focus/       start | complete | abandon
time/timesheet/   get (semana, by) | setCell
time/reports/     summary (from, to, by, billable)
time/settings/    get | update
-- Fase 2
time/activity/    ingest | list | assign | discard
time/rules/       list | create | update | remove
devices/          issue | revoke
cycles/           list | current | close
```

- `tasks/list` recibe el mismo objeto de filtro que serializa la URL (un solo schema zod en `@crm/contract`, usado por cliente y servidor).
- Paginación por cursor (`updated_at, id`) con página de 100; la lista virtualizada pide más al acercarse al final.
- Cada mutación responde la entidad completa actualizada para que el cliente haga `setQueryData` sin refetch.

### 12.4 SSE

- Endpoint `GET /events` en Nitro con `createEventStream` de h3, autenticado por la cookie de sesión.
- Bus en memoria por usuario (un solo proceso). Si se escala a varios procesos, adaptador Postgres `LISTEN/NOTIFY` detrás del mismo puerto `EventBus` (ports & adapters).
- Keep-alive cada 25 s (comentario `:`).
- Los casos de uso publican en el bus después de commitear la transacción.

### 12.5 Jobs

| Job | Frecuencia | Qué hace |
| --- | --- | --- |
| Cerrar timers huérfanos | 5 min | Cierra entradas sin heartbeat hace > 12 h, `needs_review = true` |
| Autoarchivo | diario 03:00 (zona del usuario) | Archiva tareas completadas/canceladas hace > N días |
| Cierre de ciclo (Fase 2) | diario | Cierra ciclos vencidos y mueve tareas abiertas al siguiente |

Se usa el mecanismo de tasks de Nitro (`apps/api/tasks/` ya existe).

---

## 13. Diseño

Las reglas visuales viven en el **`DESIGN.md` de la raíz** (sistema visual v2, 2026-12-07): Inter, Keyline Icons, verde solo para la acción primaria (y éxito, foco, nav activo, links), zonas sin bordes (cambios de fondo + sombras suaves), grises OKLCH + 6 paletas elegibles (Neutro, Nord, Catppuccin, Gruvbox, Solarized, Tokyo Night, One), cada una clara y oscura, elegibles en Ajustes › Apariencia.

La descripción de cada pantalla de Tareas y Tiempo está en **`docs/DESIGN.md`**, que aplica esas reglas sin redefinirlas. Ese archivo:
- Reemplaza la sección visual de PRD-v4 §7–§9 y el catálogo `docs/img/CRM-HOME — Diseño UI (web-v2)/` para las pantallas de Tareas y Tiempo.
- Reemplaza la paleta verde y zinc de PRD-v4 §11.3 y la tipografía Roboto por el sistema v2.
- Está escrito para pegarse en Claude Design y obtener mockups antes de implementar. Las pantallas resultantes pasan a ser el nuevo catálogo de referencia en `docs/img/v5/`.

---

## 14. Testing (delta sobre PRD-v4 §16)

| Nivel | Qué se prueba |
| --- | --- |
| Dominio (vitest / bun test) | Orden fraccional, parseo de captura rápida (`#`, `!`, `@`), cascada de tarifa, redondeo, detección de superposición, división de entradas, cálculo de inactividad. TDD estricto. |
| Integración API (Postgres real) | Numeración de identificadores bajo concurrencia (20 creaciones en paralelo → números únicos y consecutivos), constraint de superposición, `bulkUpdate` transaccional, cierre de timers huérfanos, aislamiento por `user_id` en cada endpoint nuevo. |
| Componentes | Envoltorios de PrimeVue (variantes), `PropertyPicker`, `CommandPalette` (navegación por teclado), `TimesheetGrid` (parseo `1:30`/`1.5`). |
| Caché | Persistencia y `buster`; rollback de mutación optimista; limpieza al cerrar sesión. |
| E2E (Playwright) | Crear tarea con `C`, cambiar estado con `S`, arrastrar en tablero, abrir peek con espacio; iniciar timer con `T`, recargar y ver el timer corriendo; simular inactividad (reloj falso) y descartar; editar celda de la hoja de horas; dos pestañas: detener en una y ver detenido en la otra. |

---

## 15. Riesgos y decisiones pendientes

| # | Tema | Estado |
| --- | --- | --- |
| R1 | El preset de PrimeVue no alcanza la densidad de `DESIGN.md`. | Se mide en el spike §10.4; plan B: unstyled + PT por componente. |
| R2 | `IdleDetector` solo existe en Chromium y pide permiso. | Fallback documentado en §9.4. Firefox/Safari tendrán detección solo dentro de la app. |
| R3 | Peso del bundle con PrimeVue + Chart.js + tiptap. | Carga diferida de Chart.js (solo en reportes) y tiptap (solo al editar descripción). |
| R4 | Renombrar `timer_run` → `time_entry` rompe consultas existentes. | Vista de compatibilidad durante una versión; todos los repositorios Kysely se migran en el mismo PR. |
| R5 | Caché persistida mostrando datos de otra cuenta en un equipo compartido. | Clave de IndexedDB incluye `user_id`; limpieza total al cerrar sesión; sin persistencia si el usuario marca "equipo compartido" en el login (pendiente de diseño). |
| R7 | PrimeVue 5 pasa a licencia dual Community/Commercial (la doc de Nuxt menciona `NUXT_PUBLIC_PRIMEUI_LICENSE`). | **Bloqueante antes del spike:** leer los términos y confirmar que el uso en este producto entra en Community. Si no, evaluar quedarse en PrimeVue 4.5.5 (congelado, misma API). |
| R8 | `@vite-pwa/nuxt` documenta Nuxt 3; soporte Nuxt 4 sin confirmar. | Verificar en el spike; plan B: `vite-plugin-pwa` directo en la config de Vite de Nuxt. |
| R6 | Extensión de navegador: revisión en Chrome Web Store y política de privacidad. | Fase 2; requiere actualizar `/privacy`. |
| P1 | ¿Ciclos en Fase 1 o 2? | Propuesto Fase 2. Confirmar con producto. |
| P2 | ¿Las notas de tarea reemplazan del todo a "comentarios"? | Propuesto sí (una sola persona). |
| P3 | ¿Redondeo de facturación por entrada o por total del día? | Propuesto por entrada. Confirmar. |
| P4 | Importación CSV desde Linear/Trello. | Fase 2; definir formato. |

---

## 16. Criterios de aceptación de "PRD-v5 done" (Fase 1)

- [ ] Migraciones `011`–`017` aplicadas; tests de integración verdes, incluido el de numeración concurrente.
- [ ] Contrato `@crm/contract` con los namespaces de §12.3 (Fase 1) y schema de filtro compartido.
- [ ] `/tasks` con lista y tablero, agrupación, filtros en URL, vistas guardadas, peek y detalle.
- [ ] Paleta `Cmd+K` y todos los atajos de §8.4, con hoja `?` generada desde el registro.
- [ ] Acciones masivas con rollback.
- [ ] Timer global en el encabezado, sincronizado entre pestañas por SSE + BroadcastChannel.
- [ ] Inactividad con las cuatro opciones; aviso persistente si se cierra la pestaña.
- [ ] Sesiones de foco.
- [ ] `/time` con línea de tiempo editable, `/time/timesheet` y `/time/reports` (cuatro preguntas de Fase 1).
- [ ] Tarifa en cascada con snapshot por entrada.
- [ ] Todas las pantallas sobre PrimeVue vía `vendor/primevue`; lint bloquea imports directos.
- [ ] Sistema visual v2 aplicado (DESIGN.md raíz): Inter, Keyline vendorizado, sin bordes entre regiones; Ajustes › Apariencia con tema (Claro/Oscuro/Sistema) y las 7 paletas, persistido y sin parpadeo al cargar; contraste AA medido en cada paleta y tema.
- [ ] Caché en las cuatro capas; volver a `/tasks` desde `/time` no dispara request bloqueante (verificado con Playwright + intercepción de red).
- [ ] Pantallas coinciden con los mockups aprobados generados desde `DESIGN.md`.
