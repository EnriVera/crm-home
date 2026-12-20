---
title: 0005 — Kysely con migraciones escritas a mano, numeradas y con prefijo de columna por tabla
owner: TBD
sources:
  - apps/api/src/infrastructure/kysely/migrate.ts
  - apps/api/src/infrastructure/kysely/database.ts
  - apps/api/src/infrastructure/kysely/test-db.ts
  - apps/api/src/infrastructure/kysely/migrations/001_initial.ts
  - apps/api/src/infrastructure/kysely/migrations/002_tasks.ts
  - apps/api/src/infrastructure/kysely/migrations/011_projects.ts
  - apps/api/src/infrastructure/kysely/migrations/012_email_sending_queue.ts
  - apps/api/package.json
  - docs/PRD-v4.md
  - openspec/specs/api-auth/spec.md
  - odd/tasks/prd-v5-backend-foundation.md
verified: 340e51f
status: current
---

# 0005. Kysely con migraciones escritas a mano y numeradas, con prefijo de columna por tabla y borrado lógico

- **Status:** accepted
- **Date:** 2026-09-08 (commit `23dc8b1`, "feat(auth): wu5 kysely migration and repositories"), que introduce la migración inicial; la convención se volvió explícita con `docs/PRD-v4.md` §13 (2026-10-27) y se aplicó sin cambios al proyecto `projects` el 2026-12-08 (`121eca9`).
- **Deciders:** owner del proyecto, mediante el requisito "Migración inicial versionada con tooling explícito" de `openspec/specs/api-auth/spec.md` y las convenciones obligatorias de `docs/PRD-v4.md` §13. No hay registro de quién aprueba: TBD (owner: …).
- **Affects:** todas las features con datos: tasks, projects, clients, finance, time, schedules, config, email — y auth (sus tablas de `user`, `login` y `session`).

## Contexto

- El backend persiste en **PostgreSQL 17** con **kysely 0.29.5** y el
  dialecto `pg` (`apps/api/package.json`, `apps/api/src/infrastructure/kysely/database.ts:createDatabase`).
  kysely es un query builder **sin ORM**: no genera el esquema ni los tipos, y
  por eso el repositorio tiene que escribir ambos a mano.
- El requisito "Migración inicial versionada con tooling explícito"
  (`openspec/specs/api-auth/spec.md`) fija: el **migrator nativo de kysely**
  (`FileMigrationProvider`), archivos `.ts` bajo
  `src/infrastructure/kysely/migrations/`, ejecutados por un **script
  explícito** (`db:migrate`), y la prohibición explícita de que "las
  migraciones NUNCA DEBEN correr automáticamente al arrancar el servidor".
- `docs/PRD-v4.md` §13 fija las **convenciones obligatorias** del esquema:
  "tablas en inglés; prefijo de 4 letras por tabla (2+2 en tablas de dos
  palabras); referencias `<prefijo_origen>_<prefijo_referencia>_id`; toda tabla
  lleva `created_at`/`updated_at`/`deleted_at` salvo excepciones documentadas
  (`logs` append-only; `sino`, `apps`, `currency`: lookups globales seedeados,
  sin `deleted_at`); UUIDv7; toda tabla de negocio lleva `<prefix>_user_id NOT
  NULL` + índice; FKs siempre del hijo al padre".
- El borrado lógico es `*_deleted_at`, y los índices de las tablas de negocio
  son **parciales** sobre las filas no borradas
  (`CREATE INDEX ... WHERE <p>_deleted_at IS NULL`, visible en `002_tasks.ts` y
  `011_projects.ts`).
- El money es `NUMERIC(19,4)` leído como string, y los prefijos reales en el
  código son, entre otros, `task_`/`tast_` (tareas y estados), `emse_`
  (email_sending), `proj_` (project) y `timr_` (timer_run)
  (`apps/api/src/infrastructure/kysely/database.ts`).

## Decisión

La persistencia usa **kysely** con **migraciones escritas a mano, numeradas y
ejecutadas por un script explícito**, y el esquema sigue una **convención de
nombres de columna con prefijo por tabla** y **borrado lógico**.

En concreto:

1. **Migraciones a mano, en archivos `.ts` numerados**, en
   `apps/api/src/infrastructure/kysely/migrations/`. Hoy hay 15 archivos:
   `001_initial.ts`, `002_tasks.ts`, `003_incomes.ts`, `004_expenses.ts`,
   `005_transfers.ts`, `006_schedules.ts`, `007_types_multi_module.ts`,
   `008_timer_runs.ts`, `009_timer_run_unique_open_index.ts`,
   `010_profile_due_date_and_data_colors.ts`, `010b_type_modules_time.ts`,
   `010c_task_type_nullable.ts`, `011_projects.ts`,
   `012_email_sending_queue.ts` y `013_email_sending_max_attempts.ts`.
2. **El runner es explícito**: `bun run db:migrate`
   (`apps/api/package.json` → `bun src/infrastructure/kysely/migrate.ts`), que
   arma el `Migrator` con un `FileMigrationProvider` sobre la carpeta
   `migrations` y llama a `migrateToLatest()`. Las migraciones **no corren al
   arrancar el servidor**.
3. **Cada migración exporta `up` y `down`.** Verificado: los 15 archivos
   tienen las dos funciones. **`down` es destructivo**: dropea índices y tablas
   (`001_initial.ts:down` → "dropea todas las tablas del change"; `002_tasks.ts`
   → "dropea las cinco tablas del change en orden inverso al de creación,
   respetando las FKs"; `011_projects.ts:down` → `DROP INDEX` + `DROP TABLE`).
   Los tres comentarios de cabecera lo declaran y lo acotan: "Solo aplica en
   este stage sin datos productivos".
4. **Las migraciones son idempotentes** (`CREATE TABLE IF NOT EXISTS`,
   `ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`), salvo la `001`,
   que crea sus tablas sin `IF NOT EXISTS` (por eso el guardarraíl de la base de
   test la re-aplica desde cero: `apps/api/src/infrastructure/kysely/test-db.ts:repairSchema`).
5. **El SQL es crudo** (`sql` de kysely), no un DSL: el esquema se lee igual
   que un `CREATE TABLE` del PRD.
6. **Convención de nombres de columna con prefijo por tabla**: cada columna
   lleva el prefijo de su tabla (`task_*`, `tast_*`, `emse_*`, `proj_*`,
   `timr_*`, `clie_*`, `inco_*`, `expe_*`, `tran_*`, `acco_*`, `sche_*`,
   `type_*`, `cate_*`, `user_*`, `logi_*`, `sess_*`), incluidos los
   timestamps (`proj_created_at`, no `created_at`) y el borrado lógico
   (`*_deleted_at`).
7. **El tipo del esquema también es manual**: `DatabaseSchema` y las
   interfaces por tabla están escritas a mano en
   `apps/api/src/infrastructure/kysely/database.ts`. No hay generación de
   tipos desde las migraciones.
8. La base de datos se crea **lazy**: `createDatabase(url)` no se instancia al
   arrancar (`database.ts:createDatabase` y el comentario "The kysely adapter
   (D4): lazy by construction, it is NOT instantiated at startup").

## Alternativas consideradas

| Opción | Por qué no |
|---|---|
| Un ORM que genere el esquema y las migraciones (Prisma, Drizzle, TypeORM) | No hay registro de una discusión en el repo: el stack de `apps/api` (nitro, h3, orpc, kysely, PostgreSQL) está cerrado desde `docs/PRD-v4.md` §11. El requisito de `openspec/specs/api-auth/spec.md` elige explícitamente "kysely migrator nativo (`FileMigrationProvider`)". **No hay registro de alternativas para esta opción.** |
| Generar los tipos del esquema desde las migraciones o desde la base | No hay registro de una discusión. El tipo es manual (`database.ts:DatabaseSchema`), y el propio requisito de auth lo asume: "`DatabaseSchema` puede volver a su estado previo" cuando corre el `down`. **No hay registro de alternativas para esta opción.** |
| Correr las migraciones automáticamente al arrancar el servidor | Prohibido por el requisito de `openspec/specs/api-auth/spec.md`: "las migraciones NUNCA DEBEN correr automáticamente al arrancar el servidor"; el runner es siempre el script explícito. |
| Dejar el `down` vacío o sin `down` | El mismo requisito exige un `down` que dropee las tablas del change, documentado como destructivo. Los 15 archivos lo tienen. |
| Convenciones de otro repo (timestamps sin prefijo, `NUMERIC(12,2)`) | Rechazado explícitamente al agregar `projects`: "The PRD writes the table with the conventions of another repository […] this one follows the conventions of THIS repository" (`011_projects.ts`), y "Una convención que el PRD rompe es un PRD defecto" (`odd/tasks/prd-v5-backend-foundation.md`, S6). |

## Consecuencias

- **Good:**
  - El esquema se lee en el diff: cada cambio de columna es una migración
    revisable en code review, con el SQL explícito.
  - **El `down` existe y es reversible**: los 15 archivos lo tienen, y hay tests
    de integración que lo ejercitan (p. ej.
    `apps/api/src/infrastructure/kysely/migration-011-projects.integration.test.ts`).
  - Las migraciones idempotentes se pueden re-aplicar sobre una base que ya
    las tiene, y el guardarraíl de la base de test (`test-db.ts`) re-aplica el
    esquema desde cero cuando detecta que el ledger y el esquema no coinciden.
  - La convención de prefijos hace imposible la **colisión de nombres entre
    tablas** y da un orden lexicográfico estable al esquema.
  - El borrado lógico (`*_deleted_at`) con índices parciales mantiene las
    consultas de negocio sobre las filas vivas sin `WHERE deleted_at IS NULL`
    repetido en cada query.
- **Bad:**
  - **Nada se genera**: el tipo del esquema (`DatabaseSchema`) y las
    migraciones se escriben y se mantienen a mano, y pueden divergir. El
    guardarraíl de la base de test existe justamente por eso (detecta tablas y
    columnas faltantes contra una lista fija).
  - **El `down` es destructivo**: no hay reversión de datos, solo de estructura.
    Los tres comentarios lo acotan a "este stage sin datos productivos", lo que
    ya no es cierto si el producto llega a producción.
  - **La numeración tiene huecos y sufijos**: `010`, `010b`, `010c` conviven
    (`010b_type_modules_time.ts` y `010c_task_type_nullable.ts`), y `011_projects.ts`
    reserva numeración para adelante ("012 and 013 are now taken by the email
    queue"). El orden de aplicación es el del nombre de archivo, no un entero.
  - El `down` de `001_initial.ts` **no es simétrico con las migraciones
    posteriores**: no deshace `010`/`011`/`012`/`013`.
  - El ledger de kysely (`kysely_migration`, tabla que el migrator usa por
    defecto) puede decir "aplicado" con el esquema incompleto: el propio
    `test-db.ts` documenta ese caso (un test dropea una tabla y el ledger no
    la vuelve a crear).
- **Follow-ups:**
  - Cuando haya datos en producción, el `down` deja de ser una operación
    aceptable y necesita una política (hacia adelante, con `down` vacío).
  - La numeración con sufijos debería revisarse antes de que crezca.

## Features afectadas

tasks, projects, clients, finance, time, schedules, config, email, auth — todas
las que tienen tablas. La convención de nombres es transversal: cada feature
nueva trae su prefijo (`proj_`, `timr_`, `emse_`…) y su columna de dueño
`<prefix>_user_id`.

## Open questions

- ¿Cuál es la política de `down` cuando haya datos productivos (rollback
  permitido o solo hacia adelante)? Hoy los comentarios dicen "solo en este stage
  sin datos productivos", y ese supuesto no está fechado (`owner: TBD`).
- ¿Se va a dejar la numeración con sufijos (`010b`, `010c`) o se renumera? No
  hay registro de una decisión (`owner: TBD`).
- ¿Se genera el tipo del esquema desde las migraciones? Hoy es manual y
  depende de una lista fija de tablas y columnas requeridas en
  `test-db.ts` (`owner: TBD`).
- ¿Quién aprueba y cuándo la convención de prefijos? No hay registro
  (`owner: TBD`).

---

*Reconstruido desde el código en `340e51f`; confirmar o corregir.*
