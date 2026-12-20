---
title: Tasks (kanban) — modelo de datos
owner: TBD
sources:
  - apps/api/src/infrastructure/kysely/database.ts
  - apps/api/src/infrastructure/kysely/migrations/001_initial.ts
  - apps/api/src/infrastructure/kysely/migrations/002_tasks.ts
  - apps/api/src/infrastructure/kysely/migrations/010_profile_due_date_and_data_colors.ts
  - apps/api/src/infrastructure/kysely/migrations/010c_task_type_nullable.ts
  - apps/api/src/infrastructure/kysely/migrations/011_projects.ts
  - apps/api/src/infrastructure/kysely/task-repository.ts
  - apps/api/src/infrastructure/kysely/task-state-repository.ts
  - apps/api/src/infrastructure/kysely/attachment-repository.ts
  - apps/api/src/domain/types.ts
  - packages/contract/src/task/contracts.ts
verified: 340e51f
status: current
---

# Modelo de datos

## Entidades

```mermaid
erDiagram
    task_state ||--o{ task : "task_tast_id"
    client ||--o{ task : "task_clie_id"
    types ||--o{ task : "task_type_id"
    categories ||--o{ task : "task_cate_id"
    task ||--o{ task_attachments : "taat_task_id"
    attachments ||--o{ task_attachments : "taat_atta_id"
    types ||--o{ categories : "cate_type_id"

    task {
        uuid task_id PK
        uuid task_user_id FK
        string task_title
        string task_description
        uuid task_clie_id FK
        uuid task_type_id FK
        uuid task_cate_id FK
        uuid task_tast_id FK
        double task_kanban_order
        timestamptz task_due_date
        timestamptz task_created_at
        timestamptz task_updated_at
        timestamptz task_deleted_at
    }
    task_state {
        uuid tast_id PK
        uuid tast_user_id FK
        string tast_name
        int tast_order
        string tast_color
        timestamptz tast_created_at
        timestamptz tast_deleted_at
    }
    task_attachments {
        uuid taat_task_id PK
        uuid taat_atta_id PK
        timestamptz taat_created_at
    }
    attachments {
        uuid atta_id PK
        uuid atta_user_id FK
        string atta_s3id
        string atta_title
        string atta_format
        timestamptz atta_created_at
        timestamptz atta_updated_at
        timestamptz atta_deleted_at
    }
    client {
        uuid clie_id PK
    }
    types {
        uuid type_id PK
    }
    categories {
        uuid cate_id PK
    }
```

La tabla `project` (`migrations/011_projects.ts`) aparece en este documento
solo como referencia: **no hay ninguna relación implementada entre
`project` y `task`** — `task` no tiene columna de proyecto ni de
identificador. El vínculo llega con la migración `012_task_linear_fields`
(`task_proj_id`, `task_number`, `task_identifier`), que sigue pendiente
(`docs/PRD-v5.md` §12.2 y su nota de estado). Tampoco hay relación entre
`task` y `type_categories_client`: esa tabla de join (`002_tasks.ts`) sirve
para el formulario de tipos y categorías, no para las tareas.

> Inferred: `project` se incluye en el diagrama para dejar explícito que la
> dependencia es de plan y no de esquema.

## Diccionario de datos

### `task`

Migraciones: `002_tasks.ts` (creación), `010_profile_due_date_and_data_colors.ts`
(`task_due_date`), `010c_task_type_nullable.ts` (`task_type_id` nullable).

| Campo | Tipo | Significado | Valores válidos | Unidades / precisión | Quién lo escribe |
|---|---|---|---|---|---|
| `task_id` | `UUID` PK | Identificador de la tarea | UUID v4 | — | `CreateTask.execute` (`IdGenerator.generate`) |
| `task_user_id` | `UUID` NOT NULL FK → `user(user_id)` | Dueño de la tarea; todas las queries filtran por él | — | — | `CreateTask.execute` |
| `task_title` | `TEXT` NOT NULL | Título de la tarea | 1–200 caracteres (`taskTitleSchema` en `packages/contract/src/task/contracts.ts`; `TASK_TITLE_MAX = 200` en `apps/api/src/application/tasks/constants.ts`) | — | `CreateTask.execute`, `UpdateTask.execute` |
| `task_description` | `TEXT` NULL | Descripción (rich text del drawer) | `null` o hasta 50 000 caracteres (`taskDescriptionSchema`; `TASK_DESCRIPTION_MAX = 50_000`) | — | `CreateTask.execute`, `UpdateTask.execute` |
| `task_clie_id` | `UUID` NULL FK → `client(clie_id)` | Cliente de la tarea (opcional) | `null` = sin cliente | — | `CreateTask.execute`, `UpdateTask.execute` |
| `task_type_id` | `UUID` NULL FK → `types(type_id)` | Tipo de la tarea; **opcional** desde `010c_task_type_nullable.ts` | `null` = tarea sin tipo (captura rápida, PRD-v5 §12.1-3) | — | `CreateTask.execute`, `UpdateTask.execute` |
| `task_cate_id` | `UUID` NULL FK → `categories(cate_id)` | Categoría de la tarea | `null` = sin categoría. Regla de dominio: **sin tipo no hay categoría** (la categoría cuelga del tipo) | — | `CreateTask.execute`, `UpdateTask.execute` |
| `task_tast_id` | `UUID` NOT NULL FK → `task_state(tast_id)` | La **columna** en la que vive la tarea (el "estado") | Debe existir en `task_state` | — | `CreateTask.execute` (nacimiento), `MoveTask.execute` (`KyselyTaskRepository.moveTask`) |
| `task_kanban_order` | `DOUBLE PRECISION` NOT NULL DEFAULT 0 | Orden manual dentro de la columna | Fraccional. Gap por defecto `KANBAN_DEFAULT_STEP = 1024` (`constants.ts`); tras un rebalanceo son múltiplos de 1024 | Double precision | `CreateTask.execute` (append), `MoveTask.execute` (`persistOrders`) |
| `task_due_date` | `TIMESTAMPTZ` NULL | Vencimiento | `null` = sin vencimiento. Es un **instante con hora**, no un día (`010_profile_due_date_and_data_colors.ts`) | — | `CreateTask.execute`, `UpdateTask.execute` |
| `task_created_at` | `TIMESTAMPTZ` NOT NULL DEFAULT NOW() | Alta | — | — | `CreateTask.execute` (reloj del caso de uso, `Clock.now()`); en la base, `DEFAULT NOW()` |
| `task_updated_at` | `TIMESTAMPTZ` NOT NULL DEFAULT NOW() | Última modificación | — | — | En el INSERT, `CreateTask.execute`. **Después, nadie**: `KyselyTaskRepository.update` no escribe esta columna (ver [hallazgos](states.md#hallazgos)) |
| `task_deleted_at` | `TIMESTAMPTZ` NULL | Soft delete | `null` = viva. El listado filtra `task_deleted_at IS NULL` | — | `DeleteTask.execute` → `KyselyTaskRepository.softDelete` |

Índices: `idx_task_user` (`task_user_id` parcial sobre no borradas),
`idx_task_kanban` (`task_user_id`, `task_tast_id`, `task_kanban_order`) e
`idx_task_due` (parcial: no borradas y con vencimiento), los tres en
`002_tasks.ts` y `010_profile_due_date_and_data_colors.ts`.

### `task_state` — la columna del tablero

Migraciones: `001_initial.ts` (creación) y
`010_profile_due_date_and_data_colors.ts` (`tast_color`).

| Campo | Tipo | Significado | Valores válidos | Unidades / precisión | Quién lo escribe |
|---|---|---|---|---|---|
| `tast_id` | `UUID` PK | Identificador de la columna | UUID v4 | — | `CreateTaskState.execute` |
| `tast_user_id` | `UUID` NOT NULL FK → `user(user_id)` | Dueño de la columna | — | — | `CreateTaskState.execute` |
| `tast_name` | `TEXT` NOT NULL | Nombre visible de la columna | 1–50 caracteres (`taskStateTitleSchema`) | — | `CreateTaskState.execute`, `UpdateTaskState.execute` |
| `tast_order` | `SMALLINT` NOT NULL | Posición de la columna en el tablero | Entero ≥ 0 (`tastOrderSchema`). `UNIQUE (tast_user_id, tast_order)`: el orden es único por usuario | — | `CreateTaskState.execute` (`max + 1`), `ReorderTaskStates.execute` (dos pasadas), `UpdateTaskState.execute` (directo) |
| `tast_color` | `TEXT` NULL | Token de color del design system (no hex) | `data-blue`, `data-green`, `data-pink`, `data-cyan`, `data-amber`, `data-purple`, `data-red`, `data-gray` (`dataColorSchema`); `null` = sin color | — | `CreateTaskState.execute`, `UpdateTaskState.execute` |
| `tast_created_at` | `TIMESTAMPTZ` NOT NULL DEFAULT NOW() | Alta | — | — | `DEFAULT` de la base / `CreateTaskState.execute` |
| `tast_deleted_at` | `TIMESTAMPTZ` NULL | Soft delete de la columna | `null` = viva. El listado filtra `tast_deleted_at IS NULL` | — | `DeleteTaskState.execute` → `KyselyTaskStateRepository.softDelete` |

La tabla `task_state` no tiene columna de **categoría** (el `CHECK` de
`backlog`/`unstarted`/… de `D-v5-7`): el estado de una tarea es la fila de
`task_state` a la que apunta `task.task_tast_id`
(detalle en [states](states.md)).

### `task_attachments` y `attachments`

Migración `002_tasks.ts` (Fase 2).

| Campo | Tipo | Significado | Valores válidos | Unidades / precisión | Quién lo escribe |
|---|---|---|---|---|---|
| `taat_task_id` | `UUID` NOT NULL FK → `task(task_id)` | Tarea del adjunto (PK compuesta) | — | — | Nadie: la tabla no tiene endpoint |
| `taat_atta_id` | `UUID` NOT NULL FK → `attachments(atta_id)` | Adjunto (PK compuesta) | — | — | Nadie: la tabla no tiene endpoint |
| `taat_created_at` | `TIMESTAMPTZ` NOT NULL DEFAULT NOW() | Alta del vínculo | — | — | `DEFAULT` de la base |
| `atta_id` | `UUID` PK | Identificador del adjunto | UUID v4 | — | Nadie: sin endpoint |
| `atta_user_id` | `UUID` NOT NULL FK → `user(user_id)` | Dueño del adjunto | — | — | Nadie: sin endpoint |
| `atta_s3id` | `TEXT` NOT NULL | Identificador del objeto en el bucket | — | — | Nadie: sin endpoint |
| `atta_title` | `TEXT` NOT NULL | Título del archivo | — | — | Nadie: sin endpoint |
| `atta_format` | `TEXT` NOT NULL | Formato del archivo | — | — | Nadie: sin endpoint |
| `atta_created_at` | `TIMESTAMPTZ` NOT NULL DEFAULT NOW() | Alta | — | — | `DEFAULT` de la base |
| `atta_updated_at` | `TIMESTAMPTZ` NOT NULL DEFAULT NOW() | Última modificación | — | — | Nadie |
| `atta_deleted_at` | `TIMESTAMPTZ` NULL | Soft delete | `null` = vivo | — | Nadie |

> El adaptador `KyselyAttachmentRepository`
> (`apps/api/src/infrastructure/kysely/attachment-repository.ts`) es un
> **stub de Fase 2**: existe el gate
> `apps/api/src/domain/ports/__attachment-not-in-composition.test.ts` que
> falla si algún handler lo cablea. Por eso el drawer de tarea no tiene
> adjuntos (`apps/web/app/ui/organisms/task-drawer.vue`, nota I-05).

### Columnas referenciadas por `task`

| Campo | Tipo | Entidad | Significado | Quién lo escribe |
|---|---|---|---|---|
| `clie_id` | `UUID` PK | `client` | Cliente de la tarea | Feature `clients` |
| `type_id` | `UUID` PK | `types` | Tipo de la tarea | Feature `config` (tipos) |
| `cate_id` | `UUID` PK | `categories` | Categoría de la tarea; cuelga de un tipo (`cate_type_id`) | Feature `config` (categorías) |
| `proj_id` | `UUID` PK | `project` | **Sin relación implementada** con `task` | Feature `projects` |

## Reglas de dinero

No aplican: la feature de tareas no maneja importes, monedas ni saldos.
El módulo de finanzas vive aparte (feature `finance`).

## Retención

- `task` y `task_state` se borran **en soft**: se escribe `task_deleted_at`
  / `tast_deleted_at` y las queries de listado los excluyen
  (`KyselyTaskRepository.listByUser`, `KyselyTaskStateRepository.findByUser`).
- No hay ninguna tarea programada de purga, ni política de retención, ni
  respaldo/restauración de borrados en el código leído: la fila queda en la
  base de forma indefinida.
- `TBD (owner: producto)` — ¿cuánto tiempo se conservan las tareas borradas
  y quién las purga?
- `TBD (owner: producto)` — ¿debe haber una papelera (restaurar una tarea
  borrada)? El código no la tiene.
