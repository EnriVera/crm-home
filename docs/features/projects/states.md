---
title: Feature — proyectos: estados
owner: TBD
sources:
  - packages/contract/src/project/contracts.ts
  - apps/api/src/application/projects/**
  - apps/api/src/domain/types.ts
  - apps/api/src/infrastructure/kysely/migrations/011_projects.ts
  - apps/api/src/infrastructure/kysely/project-repository.ts
  - apps/web/app/domain/project/entities.ts
verified: 340e51f
status: current
---

# Estados — `project.proj_status`

## El campo de estado

`proj_status` es un `TEXT` **NOT NULL** con `DEFAULT 'planned'` y un `CHECK`
que cierra el conjunto
(`apps/api/src/infrastructure/kysely/migrations/011_projects.ts:up`):

```sql
proj_status TEXT NOT NULL DEFAULT 'planned'
  CHECK (proj_status IN ('planned', 'active', 'paused', 'completed', 'canceled'))
```

El mismo conjunto cerrado está declarado tres veces más, y las tres copias
coinciden:

| Dónde | Símbolo | Valores |
|---|---|---|
| Base de datos | `CHECK` de la migración `011_projects.ts` | `planned`, `active`, `paused`, `completed`, `canceled` |
| Contrato | `packages/contract/src/project/contracts.ts:projectStatusSchema` | los mismos cinco |
| Dominio API | `apps/api/src/domain/types.ts:ProjectStatus` | los mismos cinco |
| Dominio web | `apps/web/app/domain/project/entities.ts:PROJECT_STATUSES` | los mismos cinco |

## Ciclo de vida

```mermaid
stateDiagram-v2
    direction LR
    [*] --> planned: create
    planned --> active: update
    planned --> paused: update
    planned --> completed: update
    planned --> canceled: update / archive
    active --> planned: update
    active --> paused: update
    active --> completed: update
    active --> canceled: update / archive
    paused --> planned: update
    paused --> active: update
    paused --> completed: update
    paused --> canceled: update / archive
    completed --> planned: update
    completed --> active: update
    completed --> paused: update
    completed --> canceled: update / archive
    canceled --> planned: update
    canceled --> active: update
    canceled --> paused: update
    canceled --> completed: update
    note right of canceled
        archive escribe "canceled".
        remove es otra cosa: proj_deleted_at.
    end note
```

## Transiciones

| Desde | Hacia | Disparador | Guarda | Código |
|---|---|---|---|---|
| — (nuevo) | `planned` | `projects.create` | Nombre de 1 a 100 caracteres, clave `^[A-Z]{2,5}$` normalizada y libre; el estado **no** es elegible por el cliente | `apps/api/src/application/projects/create-project.ts:CreateProject.execute` (`status: "planned"`) |
| cualquiera | cualquiera | `projects.update` con `proj_status` | **Ninguna guarda de transición**: solo que el valor esté en el enum del contrato y en el `CHECK` de la base | `apps/api/src/application/projects/update-project.ts:UpdateProject.execute` → `apps/api/src/infrastructure/kysely/project-repository.ts:KyselyProjectRepository.update` |
| cualquiera | `canceled` | `projects.archive` | El proyecto existe, no está borrado y es del usuario | `apps/api/src/application/projects/archive-project.ts:ArchiveProject.execute` (`status: "canceled"`) |
| cualquiera | (fuera del ciclo) | `projects.remove` | El proyecto existe, no está borrado y es del usuario | `apps/api/src/application/projects/remove-project.ts:RemoveProject.execute` → `KyselyProjectRepository.softDelete` (escribe `proj_deleted_at`, **no** cambia `proj_status`) |

## `archive` no es un estado

Hay que separar dos cosas que el código llama distinto pero que se confunden
fácilmente:

- **Archivar es una operación que escribe un estado**: `ArchiveProject`
  escribe `proj_status = "canceled"`. `canceled` es un valor del `CHECK`, no
  un estado extra, y el propio `archive-project.ts` lo dice: *"`canceled` es
  el único estado de PRD-v5 §8.1 que significa 'este proyecto ya no está en
  juego' sin afirmar que el objetivo se cumplió"*.
- **Borrar lógicamente es otra operación**: `RemoveProject` escribe
  `proj_deleted_at` y **no toca** `proj_status`. Desde ese momento la fila
  desaparece de `list`, de `get` y de `findByKey` (todas las consultas del
  repositorio filtran `proj_deleted_at IS NULL`).

Consecuencia observable: un proyecto archivado **sigue apareciendo** en la
lista (con estado `canceled`) y puede volver a `active` con un `update`; un
proyecto borrado desaparece y libera su clave para otro proyecto
(`uq_project_user_key` es un índice parcial).

## Hallazgos

- **No hay restricción de transiciones.** `UpdateProject` no mira el estado
  actual: escribe el estado que llega. El único filtro es el enum de zod
  (`projectStatusSchema`) y el `CHECK` de la base, es decir, ambos limitan
  *qué valores* son válidos, no *cuándo* se puede pasar de uno a otro. En
  concreto, el código permite `completed → planned` y `completed → active`,
  y `docs/PRD-v5.md` §8.1 solo enumera los estados: no describe transiciones.
- **`canceled → active` sí es intencional**: el comentario de cabecera de
  `apps/api/src/application/projects/archive-project.ts:ArchiveProject` dice
  que el estado es reversible y que `update` con `proj_status` devuelve el
  proyecto a `active`. Es la única transición documentada que no sea la de
  `create`.
- **`completed` y `canceled` no son estados terminales**: los dos admiten
  salida hacia cualquier otro estado por `update`.
- **No existe una transición "empezar"**: `create` deja siempre el proyecto en
  `planned` y no hay ningún procedimiento que lo pase a `active`; el usuario
  lo hace con un `update` más, que es la misma operación genérica de campos
  parciales.
- **La creación no admite estado inicial**: el schema de create
  (`createProjectInputSchema`) no tiene `proj_status`, y el caso de uso
  escribe `planned` de forma fija.
- **Dos estados no son filtrables desde la UI**: el filtro del frontend
  (`PROJECT_STATUS_FILTERS`) solo ofrece `active`, `paused`, `completed` y
  `all`; `planned` y `canceled` solo se ven bajo `all`
  (`apps/web/app/domain/project/entities.ts:PROJECT_STATUS_FILTERS`). La
  lista, en cambio, no los oculta: el `CHECK` no tiene nada que ver con el
  filtro.
- **El estado no deja rastro temporal**: la tabla no tiene
  `proj_completed_at` ni `proj_started_at`, así que no se puede saber cuándo
  pasó un proyecto por `active` o por `completed`.

## Preguntas abiertas

> **TBD (owner: producto)** — ¿Cuál es el ciclo de vida permitido entre
> `planned`, `active`, `paused`, `completed` y `canceled`? Hoy el código
> acepta cualquier salto y solo el comentario de
> `apps/api/src/application/projects/archive-project.ts:ArchiveProject` declara
> una transición concreta. Si el producto define un grafo, la guarda debería
> vivir en `UpdateProject` (o en el contrato), no solo en el `CHECK`.

> **TBD (owner: producto)** — ¿`canceled` es el estado final de un proyecto
> archivado, o debería existir un estado `archived` que lo distinga de un
> proyecto cancelado por el usuario?
