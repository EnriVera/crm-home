---
title: Feature — proyectos: modelo de datos
owner: TBD
sources:
  - apps/api/src/application/projects/**
  - apps/api/src/application/shared/money.ts
  - apps/api/src/infrastructure/kysely/migrations/011_projects.ts
  - apps/api/src/infrastructure/kysely/migrations/002_tasks.ts
  - apps/api/src/infrastructure/kysely/database.ts
  - apps/api/src/infrastructure/kysely/_mappers.ts
  - apps/api/src/infrastructure/kysely/project-repository.ts
  - apps/api/src/domain/ports/project-repository.ts
  - apps/api/src/domain/types.ts
  - packages/contract/src/project/contracts.ts
  - packages/contract/src/shared/money/index.ts
  - packages/contract/src/task/contracts.ts
verified: 340e51f
status: current
---

# Modelo de datos — proyectos

La tabla es `project`, creada por la migración
`apps/api/src/infrastructure/kysely/migrations/011_projects.ts:up` (Postgres
17). Los tipos de Kysely están en
`apps/api/src/infrastructure/kysely/database.ts:ProjectTable` y el mapeo
fila → dominio en
`apps/api/src/infrastructure/kysely/_mappers.ts:mapProjectRow`.

## Entidades y relaciones

```mermaid
erDiagram
    USER ||--o{ PROJECT : "proj_user_id"
    USER ||--o{ CLIENT : "clie_user_id"
    CLIENT o|--o{ PROJECT : "proj_clie_id, opcional"
    USER {
        uuid user_id PK
        text user_email UK
    }
    CLIENT {
        uuid clie_id PK
        uuid clie_user_id FK
        text clie_name
    }
    PROJECT {
        uuid proj_id PK
        uuid proj_user_id FK
        text proj_name
        text proj_key
        text proj_description
        uuid proj_clie_id FK
        text proj_status
        date proj_start_date
        date proj_target_date
        text proj_color
        text proj_icon
        numeric proj_hourly_rate
        double proj_order
        int proj_next_number
        timestamptz proj_created_at
        timestamptz proj_updated_at
        timestamptz proj_deleted_at
    }
```

Relaciones que **no** están en el esquema:

- `PROJECT → TASK`: la tabla `task`
  (`apps/api/src/infrastructure/kysely/migrations/002_tasks.ts:up`) no tiene
  columna ni FK hacia `project`, y ningún caso de uso de `tasks` lee
  `project`. La relación existe solo como intención de producto (la clave es
  el prefijo del identificador `<KEY>-<n>`).
- `PROJECT → CURRENCY`: la tarifa horaria no tiene columna de moneda (ver
  [Reglas de dinero](#reglas-de-dinero)).

## Diccionario de datos — `project`

| Campo | Tipo | Significado | Valores válidos | Unidades / precisión | Quién lo escribe |
|---|---|---|---|---|---|
| `proj_id` | `UUID` PK | Identificador del proyecto | UUID generado por la base | — | `KyselyProjectRepository.insert` (`gen_random_uuid()`) |
| `proj_user_id` | `UUID` NOT NULL, FK `user(user_id)` | Dueño del proyecto; frontera de aislamiento multi-tenant | UUID de un usuario existente | — | La API, desde `requireUserId(context)` (`apps/api/src/http/project/project-routes.ts`) |
| `proj_name` | `TEXT` NOT NULL | Nombre del proyecto | 1 a 100 caracteres después de `trim` | — | `CreateProject` (crea) y `UpdateProject` (edita) |
| `proj_key` | `TEXT` NOT NULL | Clave corta del proyecto; prefijo de los identificadores de sus tareas | `/^[A-Z]{2,5}$/` tras normalizar (`trim` + `toUpperCase`); única por usuario entre los proyectos no borrados | — | Solo `CreateProject` (`apps/api/src/application/projects/project-key.ts:normalizeProjectKey`). **Inmutable**: no está en el schema de update |
| `proj_description` | `TEXT` NULL | Descripción libre | Hasta 500 caracteres | — | `CreateProject` / `UpdateProject` |
| `proj_clie_id` | `UUID` NULL, FK `client(clie_id)` | Cliente opcional del proyecto | UUID de un cliente existente | — | `CreateProject` / `UpdateProject` |
| `proj_status` | `TEXT` NOT NULL, `CHECK` | Estado del ciclo de vida | `planned`, `active`, `paused`, `completed`, `canceled` (cerrados) | — | `CreateProject` escribe `planned`; `UpdateProject` y `ArchiveProject` escriben el estado ([estados](states.md)) |
| `proj_start_date` | `DATE` NULL | Fecha de inicio | `YYYY-MM-DD`, fecha real del calendario | — | `CreateProject` / `UpdateProject` (`::date` en el SQL) |
| `proj_target_date` | `DATE` NULL | Fecha objetivo | `YYYY-MM-DD`, fecha real del calendario | — | `CreateProject` / `UpdateProject` (`::date` en el SQL) |
| `proj_color` | `TEXT` NULL | Token de color de dato del design system | Lista cerrada de `dataColorSchema` (`packages/contract/src/task/contracts.ts`); `NULL` = sin color | — | `CreateProject` / `UpdateProject` |
| `proj_icon` | `TEXT` NULL | Nombre de un icono Keyline vendorizado | Hasta 50 caracteres | — | `CreateProject` / `UpdateProject` |
| `proj_hourly_rate` | `NUMERIC(19,4)` NULL | Tarifa horaria propia del proyecto | `NULL` = el proyecto no tiene tarifa propia | Hasta 4 decimales, hasta 15 dígitos enteros; **viaja como string** | `CreateProject` / `UpdateProject`, tras `normalizeAmount` (`apps/api/src/application/shared/money.ts:normalizeAmount`) |
| `proj_order` | `DOUBLE PRECISION` NOT NULL DEFAULT 0 | Orden manual en la lista | `DOUBLE PRECISION` (admite fracciones, para insertar entre dos filas) | — | `CreateProject` (`nextOrder` = último + 1) y `ReorderProjects` (`setOrder`) |
| `proj_next_number` | `INT` NOT NULL DEFAULT 1 | Siguiente número que el proyecto dará a un identificador de tarea `<KEY>-<n>` | Entero ≥ 1 | — | **Nadie en esta feature**: la base lo deja en 1 y el módulo lo lee y lo devuelve, sin escribirlo |
| `proj_created_at` | `TIMESTAMPTZ` NOT NULL DEFAULT `NOW()` | Alta del proyecto | — | — | La base (`DEFAULT NOW()`) |
| `proj_updated_at` | `TIMESTAMPTZ` NOT NULL DEFAULT `NOW()` | Última modificación | — | — | `KyselyProjectRepository.insert` / `update` / `setOrder` (`new Date()`) |
| `proj_deleted_at` | `TIMESTAMPTZ` NULL | Borrado lógico | `NULL` = vivo; `NOT NULL` = borrado | — | `KyselyProjectRepository.softDelete` (procedimiento `remove`) |

### Índices

Definidos en `apps/api/src/infrastructure/kysely/migrations/011_projects.ts:up`:

| Índice | Definición | Para qué |
|---|---|---|
| `idx_project_user` | `(proj_user_id)` parcial (`proj_deleted_at IS NULL`) | Filtro por usuario de todas las lecturas |
| `idx_project_user_order` | `(proj_user_id, proj_order)` parcial | El orden de la lista (`ORDER BY proj_order`) |
| `uq_project_user_key` | **único** `(proj_user_id, proj_key)` parcial | Unicidad de la clave por usuario entre los proyectos vivos |

> `uq_project_user_key` es parcial a propósito: al borrar lógicamente un
> proyecto su clave queda libre y otro proyecto puede reutilizarla
> (`apps/api/src/application/projects/remove-project.ts:RemoveProject`,
> comentario de cabecera).

### Reglas de dinero

- `proj_hourly_rate` es `NUMERIC(19,4)` y **el driver lo devuelve como
  string** (`apps/api/src/infrastructure/kysely/_mappers.ts:ProjectDbRow`): no
  pasa por `Number`, porque un float no representa 4 decimales ni 15 dígitos
  enteros con exactitud.
- El contrato valida el formato con
  `packages/contract/src/shared/money/index.ts:decimalAmountSchema` (hasta 4
  decimales, hasta 15 dígitos enteros, `allowZero = true`: el proyecto puede
  tener tarifa `0`) y el caso de uso lo repite en defensa en profundidad
  (`apps/api/src/application/projects/create-project.ts:RATE_PATTERN`).
- **No hay redondeo**: `normalizeAmount`
  (`apps/api/src/application/shared/money.ts:normalizeAmount`) completa la
  parte fraccionaria con ceros (`"12.5"` → `"12.5000"`) sin pasar por un
  double. El valor guardado es el valor escrito, con 4 decimales.
- **La tarifa no tiene moneda**: la tabla no tiene columna de moneda ni FK a
  `currency`. La intención de producto es que la tarifa efectiva se resuelva
  por cascada (proyecto → cliente) y que el snapshot se tome al cerrar una
  entrada de tiempo (D-v5-8), pero esa resolución **no está implementada en
  esta feature**. Pregunta abierta en [Hallazgos](#hallazgos).

### Retención

No hay borrado físico: `remove` marca `proj_deleted_at` y ninguna lectura de
la feature ve esa fila (`apps/api/src/infrastructure/kysely/project-repository.ts`).
No se encontró en el repositorio ningún job que purgue filas borradas de
`project`; el `down` de la migración sí hace `DROP TABLE`, pero es
destructivo y solo corresponde a un rollback de esquema.

> **TBD (owner: producto/backend)** — plazo de retención y quién purga las
> filas con `proj_deleted_at` de `project`.

## Hallazgos

- **La unicidad de la clave es por usuario, no global**: `uq_project_user_key`
  cubre `(proj_user_id, proj_key)`, y el índice es parcial. Dos usuarios
  distintos pueden usar la misma clave (`"WEB"`), lo que hace que el
  identificador `<KEY>-<n>` solo sea único dentro de una cuenta.
- **`proj_clie_id` no se valida contra el usuario**: el caso de uso escribe el
  `clientId` que llega del contrato sin comprobar que el cliente pertenezca a
  la cuenta autenticada; la FK solo garantiza que la fila de `client` exista
  (`clie_id` es un UUID global). Un usuario que conozca el UUID de un cliente
  ajeno podría vincularlo a su proyecto.
- **`proj_next_number` es un contador huérfano en esta feature**: se crea con
  `DEFAULT 1`, se lee y se devuelve en el wire
  (`apps/api/src/http/project/project-routes.ts:mapProjectRowToContract`), pero
  ningún caso de uso de `projects` lo incrementa.
- **`proj_order` no tiene unicidad ni cota**: el `CHECK` no lo restringe y
  `projectOrderSchema` acepta cualquier número; dos proyectos pueden compartir
  orden y el desempate lo hace el nombre (`ORDER BY proj_order, proj_name`).

## Ver también

- [Feature — proyectos](README.md) · [Estados](states.md) · [Flujos](flows.md)
- [Clasificación de datos](../../security/data-classification.md) ·
  [Errores de la API](../../operations/errors.md)
- ADR [0005 — Kysely con migraciones escritas a mano](../../adr/0005-kysely-migraciones-manuales.md)
  (de dónde sale la convención de prefijo de columna y el `NUMERIC(19,4)`).
