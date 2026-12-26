---
title: Clients — modelo de datos
owner: TBD
sources:
  - apps/api/src/infrastructure/kysely/migrations/002_tasks.ts
  - apps/api/src/infrastructure/kysely/migrations/001_initial.ts
  - apps/api/src/infrastructure/kysely/migrations/008_timer_runs.ts
  - apps/api/src/infrastructure/kysely/migrations/011_projects.ts
  - apps/api/src/infrastructure/kysely/database.ts
  - apps/api/src/infrastructure/kysely/client-repository.ts
  - apps/api/src/infrastructure/kysely/client-lookup-repository.ts
  - apps/api/src/infrastructure/kysely/_mappers.ts
  - apps/api/src/domain/types.ts
  - apps/api/src/domain/ports/client-repository.ts
  - packages/contract/src/client/contracts.ts
  - packages/contract/src/client/index.ts
verified: 340e51f
status: current
---

# Modelo de datos

Las dos tablas de la feature —`client` y `type_categories_client`— las crea
la migración `002_tasks.ts`
(`apps/api/src/infrastructure/kysely/migrations/002_tasks.ts`), junto con
`task` y `attachments`. `client` **no** tiene columna de estado: su única
"transición" es el soft delete, y por eso esta feature no tiene documento
`states.md`.

## Entidades

```mermaid
erDiagram
    user ||--o{ client : "clie_user_id"
    client ||--o{ task : "task_clie_id"
    client ||--o{ project : "proj_clie_id"
    client ||--o{ type_categories_client : "tccl_clie_id"
    user ||--o{ type_categories_client : "tccl_user_id"
    types ||--o{ type_categories_client : "tccl_type_id"
    categories ||--o{ type_categories_client : "tccl_cate_id"
    types ||--o{ categories : "cate_type_id"

    client {
        uuid clie_id PK
        uuid clie_user_id FK
        string clie_name
        string clie_email
        string clie_areaphone
        string clie_phone
        timestamptz clie_created_at
        timestamptz clie_updated_at
        timestamptz clie_deleted_at
    }
    type_categories_client {
        uuid tccl_id PK
        uuid tccl_user_id FK
        uuid tccl_type_id FK
        uuid tccl_cate_id FK
        uuid tccl_clie_id FK
        timestamptz tccl_created_at
        timestamptz tccl_updated_at
        timestamptz tccl_deleted_at
    }
    task {
        uuid task_id PK
        uuid task_clie_id FK
    }
    project {
        uuid proj_id PK
        uuid proj_clie_id FK
    }
    user {
        uuid user_id PK
    }
    types {
        uuid type_id PK
    }
    categories {
        uuid cate_id PK
    }
```

`timer_run` no aparece en el diagrama a propósito: su columna
`timr_clie_id` apunta al cliente **sin foreign key**
(`apps/api/src/infrastructure/kysely/migrations/008_timer_runs.ts`), así que
no es una relación del modelo relacional.

Las entidades referenciadas se crean en otras migraciones: `user`, `types`
y `categories` en `001_initial.ts`; `task` en `002_tasks.ts`; `project` en
`011_projects.ts`. El módulo de un tipo (`types.type_modules`, cerrado en
`{tasks, incomes, expenses, time}` desde
`apps/api/src/infrastructure/kysely/migrations/010b_type_modules_time.ts`)
**no incluye `clients`**: la feature de clientes no tiene tipos ni
categorías propias.

> Inferred: `type_categories_client` está en este documento porque comparte
> la tabla `client` y su columna `tccl_clie_id`; la tabla en sí la consume
> la feature de tasks (el formulario de tipos y categorías), no la de
> clientes.

## Diccionario de datos

### `client`

Migración: `002_tasks.ts` (creación). Tipo en kysely:
`apps/api/src/infrastructure/kysely/database.ts:ClientTable`.

| Campo | Tipo | Significado | Valores válidos | Unidades / precisión | Quién lo escribe |
|---|---|---|---|---|---|
| `clie_id` | `UUID` PK | Identificador del cliente | UUID generado por `gen_random_uuid()` en el `INSERT` | — | `KyselyClientRepository.insert` |
| `clie_user_id` | `UUID` NOT NULL FK → `user(user_id)` | Dueño del cliente; **todas** las queries filtran por él | — | — | `KyselyClientRepository.insert` (el `userId` sale de la sesión, nunca del input) |
| `clie_name` | `TEXT` NOT NULL | Nombre del cliente | 1–100 caracteres tras `trim` (`clientNameSchema` en `packages/contract/src/client/contracts.ts`; repetido en `CreateClient.execute` y `UpdateClient.execute`) | — | `insert`, `update` |
| `clie_email` | `TEXT` NULL | Email | `null` o un email válido (`clientEmailSchema`: `z.string().email()`); además ≤ 254 caracteres en el caso de uso | — | `insert`, `update` (`null` explícito lo vacía) |
| `clie_areaphone` | `TEXT` NULL | Prefijo de área telefónica | **Nunca expuesto**: el contrato del wire no lo tiene y el `INSERT` escribe siempre `null` | — | Nadie: siempre `null` (`KyselyClientRepository.insert`) |
| `clie_phone` | `TEXT` NULL | Teléfono: un solo campo libre, para que "+54 9 11 0000-1111" vuelva igual | `null` o texto de hasta 40 caracteres (`clientPhoneSchema`; repetido en el caso de uso) | — | `insert`, `update` (`null` explícito lo vacía) |
| `clie_created_at` | `TIMESTAMPTZ` NOT NULL DEFAULT NOW() | Alta del cliente | — | — | `DEFAULT` de la base (el `INSERT` no escribe la columna) |
| `clie_updated_at` | `TIMESTAMPTZ` NOT NULL DEFAULT NOW() | Última modificación | — | — | `KyselyClientRepository.insert` y `.update` (reloj de la app: `new Date()`) |
| `clie_deleted_at` | `TIMESTAMPTZ` NULL | Soft delete | `null` = vivo. Listado, búsqueda y lectura por id filtran `clie_deleted_at IS NULL` | — | `KyselyClientRepository.softDelete` (`new Date()`) |

Índice: `idx_client_user`, parcial sobre `clie_user_id` donde
`clie_deleted_at IS NULL` (`002_tasks.ts`).

El `INSERT` escribe `clie_updated_at` con el reloj de la app y deja
`clie_created_at` en el `DEFAULT NOW()` de la base: son dos relojes
distintos, y el propio adapter lo anota
(`apps/api/src/infrastructure/kysely/client-repository.ts:insert`).

### `type_categories_client`

Migración: `002_tasks.ts` (creación). Tipo en kysely:
`apps/api/src/infrastructure/kysely/database.ts:TypeCategoriesClientTable`.

| Campo | Tipo | Significado | Valores válidos | Unidades / precisión | Quién lo escribe |
|---|---|---|---|---|---|
| `tccl_id` | `UUID` PK | Identificador de la fila de join | UUID | — | Nadie: no hay caso de uso ni procedure que la escriba |
| `tccl_user_id` | `UUID` NOT NULL FK → `user(user_id)` | Dueño de la fila | — | — | Nadie |
| `tccl_type_id` | `UUID` NOT NULL FK → `types(type_id)` | Tipo al que aplica la combinación | — | — | Nadie |
| `tccl_cate_id` | `UUID` NOT NULL FK → `categories(cate_id)` | Categoría de la combinación | — | — | Nadie |
| `tccl_clie_id` | `UUID` NULL FK → `client(clie_id)` | Cliente al que aplica la combinación. **`NULL` = fila global** (vale para cualquier cliente) | `null` o un cliente del mismo usuario | — | Nadie |
| `tccl_created_at` | `TIMESTAMPTZ` NOT NULL DEFAULT NOW() | Alta de la fila | — | — | `DEFAULT` de la base |
| `tccl_updated_at` | `TIMESTAMPTZ` NOT NULL DEFAULT NOW() | Última modificación | — | — | `DEFAULT` de la base |
| `tccl_deleted_at` | `TIMESTAMPTZ` NULL | Soft delete de la fila | `null` = viva; la lectura del form filtra `tccl_deleted_at IS NULL` | — | Nadie |

Restricción: `uq_tccl_combo UNIQUE NULLS NOT DISTINCT
(tccl_user_id, tccl_type_id, tccl_cate_id, tccl_clie_id)`. Con
`NULLS NOT DISTINCT` (Postgres 15+) el `NULL` de `tccl_clie_id` **no** rompe
la unicidad: solo puede haber una fila global por tipo y categoría.

Quién la lee: `KyselyTypeLookupRepository.listForForm`
(`apps/api/src/infrastructure/kysely/type-lookup-repository.ts`), que la usa
`ListTypesForForm` para el formulario de tareas: sin `clieId` devuelve las
filas globales (`tccl_clie_id IS NULL`) y con `clieId` las de ese cliente.

### Columnas que referencian al cliente

| Campo | Entidad | Tipo | Significado | Quién lo escribe |
|---|---|---|---|---|
| `task_clie_id` | `task` | `UUID` NULL FK → `client(clie_id)` | Cliente de la tarea (opcional) | Feature tasks |
| `proj_clie_id` | `project` | `UUID` NULL FK → `client(clie_id)` | Cliente del proyecto | Feature projects (`apps/api/src/infrastructure/kysely/migrations/011_projects.ts`) |
| `timr_clie_id` | `timer_run` | `UUID` NULL, **sin FK** | Cliente de la corrida del timer | Feature time (`apps/api/src/infrastructure/kysely/migrations/008_timer_runs.ts`) |

## Reglas de dinero

No aplican: la feature de clientes no maneja importes, monedas ni saldos. Los
ingresos, gastos, transferencias y reglas recurrentes cuelgan de la cuenta,
no del cliente (ver [README](README.md#dependencias)).

## Retención

- `client` se borra **en soft**: se escribe `clie_deleted_at` y el listado,
  la búsqueda y la lectura por id lo excluyen. La fila queda en la base; las
  tareas, los proyectos y las corridas de timer que la referencian **siguen
  apuntando a ella** (la FK sigue siendo válida porque la fila no se borra).
- `type_categories_client` también tiene `tccl_deleted_at`, pero **nadie lo
  escribe**: la tabla no tiene caso de uso ni procedure.
- No hay ninguna tarea programada de purga, ni política de retención, ni
  respaldo/restauración de borrados en el código leído.
- `TBD (owner: producto)` — ¿cuánto tiempo se conservan los clientes borrados
  y quién los purga?
- `TBD (owner: producto)` — ¿debe haber una papelera (restaurar un cliente
  borrado)? El código no la tiene.

## Hallazgos

- **`clie_areaphone` no está en el contrato.** La columna existe en la
  tabla, en `ClientRow.areaPhone`
  (`apps/api/src/domain/types.ts:ClientRow`) y en el schema interno
  `packages/contract/src/client/index.ts` (`areaPhone`), pero el wire
  (`clientSchema`) no la expone y el `INSERT` la deja siempre en `null`: es
  una columna sin uso. *Open question (owner: producto + API):* ¿el
  teléfono con prefijo de área se separa en dos campos o se elimina la
  columna?
- **Hay dos formas de `Client` en el mismo paquete.**
  `packages/contract/src/client/index.ts` define un `Client` en camelCase con
  `attachmentId`, `accountId` y `deletedAt` y un nombre de hasta 255
  caracteres; el wire (`packages/contract/src/client/contracts.ts`) define
  otro sin esos campos y con el nombre de hasta 100. La tabla `client`
  no tiene columnas de adjunto ni de cuenta. El router del contrato solo
  usa el segundo. *Open question (owner: API):* ¿se alinea el schema
  interno o se elimina?
- **`type_categories_client` no la escribe nadie.** La leen
  `KyselyTypeLookupRepository` y el form de tareas; no hay `INSERT` en todo
  `apps/api/src`. *Open question (owner: producto):* ¿quién puebla la
  combinación tipo + categoría + cliente?
- **El borrado no es idempotente aunque el código lo diga.** El puerto
  (`apps/api/src/domain/ports/client-repository.ts:softDelete`) y el adapter
  lo describen como idempotente, pero el `UPDATE` filtra por
  `clie_deleted_at IS NULL`: un segundo borrado del mismo cliente no
  encuentra fila y responde 404 `CLIENT_NOT_FOUND`. El propio caso de uso lo
  contradice (`apps/api/src/application/clients/delete-client.ts`).
  *Open question (owner: API):* ¿se hace idempotente o se corrige el
  comentario?
- **Sin estado y sin papelera.** `client` no tiene columna de estado (ni
  tipo, ni rubro, ni ciudad): el catálogo del diseño los muestra, la base
  no los tiene (lo dice el propio `client-card.vue`). Por eso esta feature
  no tiene `states.md`.
