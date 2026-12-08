# PRD-v5 backend foundation (oRPC, naming, task type, projects)

Opens Fase 1 of `docs/PRD-v5.md` §12. Before the seven new namespaces of §12.3
land, the two foundations they stand on get fixed: the RPC layer the PRD assumes
but the code does not have, and the word that means two different things.
Branch: `develop`.

## Specs

S1. The API serves its procedures through a real oRPC server, not through the
hand-written dispatch table of `apps/api/src/http/router.ts:128-147`. That
comment records the decision verbatim: "Después de 7 rounds peleando con
`RPCHandler` (que reportaba 'could not match' para paths correctos), decidimos
bypasearlo y hacer dispatch manual con un Map<key, procedure>". The restoration
starts by finding out **why** `RPCHandler` could not match, with evidence, and
states the cause before changing anything: a fix without a diagnosis is the
eighth round.

S2. The routers in `packages/contract` stop being dead code. Today
`tasksContract` (`packages/contract/src/task/contracts.ts:229`), `authContract`
(`auth/contracts.ts:118`) and `configContract` (`config/contracts.ts:44`) are
imported by nothing; only their zod schemas are used
(`apps/api/src/http/schedules/schedules-routes.ts:3-7`). After S1 the server is
built from the contract, so a procedure that is not in the contract cannot be
served and a contract that nobody serves fails a check.

S3. Behaviour does not change while the transport does. Every existing
procedure keeps its wire path, its input, its output and its errors, and the
integration suites of `apps/api/src/http/**/*.integration.test.ts` pass
unmodified. The frontend keeps working through
`apps/web/app/shared/vendor/orpc/client.ts` without a screen changing.

S4. One word, one meaning. `time/*` is the timer and `schedules/*` is the
recurring financial rules, in **every** layer, not only in the contract
(owner decision, L2):
- the closed module set of `007_types_multi_module.ts:27`
  (`["tasks","incomes","expenses","schedules"]`), where `schedules` today means
  the timer, and the seeded type "Evento" that carries it
  (`apps/api/src/infrastructure/kysely/user-seed-service.ts:76-80`);
- the wire paths `/timers/*` (`router.ts:604`) and the frontend segments
  (`apps/web/app/shared/vendor/orpc/client.ts:708`);
- the i18n keys (`apps/web/i18n/i18n.config.ts`: `nav.schedules` "Temporizador"
  at :14, `config.modules.schedules` at :258, the `schedules.*` block
  :267-313);
- the frontend route `/schedules` (`apps/web/app/router/routes.ts:56-60`) that
  shows the timer, and its view `app/ui/views/schedules.vue`.
Renaming the data requires a migration: the module set is a CHECK constraint
and existing rows carry the old value.

S5. `task_type_id` is nullable, as `docs/PRD-v5.md` §12.1-3 decides. §12.2 lists
no migration for it, so this feature adds one: the column is `NOT NULL` in the
database today (`002_tasks.ts:77`), the API rejects its absence with 400
(`apps/api/src/http/tasks/tasks-routes.ts:197-201`), the domain type is
non-nullable (`apps/api/src/application/tasks/create-task.ts:14`), and the
update path silently turns `null` into `undefined`
(`tasks-routes.ts:236`), so a type cannot be cleared. The drawer also blocks
saving without a type (`apps/web/app/ui/organisms/task-drawer.vue:87`, `:206`),
which is the exact friction the decision removes. All four layers change
together.

S6. `011_projects` lands with the repository's own conventions, not with the
ones written in §12.2, which contradict the code:
- every column carries the table's 4-letter prefix, including the timestamps
  (`sche_created_at`, not `created_at`);
- money is `NUMERIC(19,4)` read as a string
  (`006_schedules.ts:27`, `packages/contract/src/shared/money/index.ts:17`),
  never `NUMERIC(12,2)`;
- `<p>_user_id UUID NOT NULL REFERENCES "user"(user_id)`, soft delete
  `<p>_deleted_at TIMESTAMPTZ` with partial indexes `WHERE … IS NULL`;
- raw `sql` templates, `CREATE TABLE IF NOT EXISTS`, and a `down`.
A convention the PRD breaks is a PRD defect, recorded in the Log and fixed
here.

S7. The vertical slice of a namespace is the one the code already has
(`packages/contract/src/<ctx>/contracts.ts` → `apps/api/src/http/<ctx>/` →
`application/` → `domain/ports/` → `infrastructure/kysely/` →
`apps/web/app/shared/vendor/orpc/client.ts` → `app/infrastructure/<ctx>/` →
composable → view), with its integration test written the way
`apps/api/src/http/timers/timer-routes.integration.test.ts` is.

## Tasks

| ID | Specs | Route | Commit |
| --- | --- | --- | --- |
| T1 | S1 | explore | |
| T2 | S1, S2, S3 | worker | |
| T3 | S4 | worker | |
| T4 | S5 | worker | |
| T5 | S6, S7 | worker | |

T1 — Diagnose the seven rounds: why `RPCHandler` answered "could not match" for
correct paths. Read-only, with evidence. Its verdict decides T2's shape.

T2 — Restore the oRPC server over the existing contracts, keeping every wire
path, input, output and error, with the integration suites unmodified.

T3 — The rename, in every layer, with the data migration the module set needs.

T4 — `task_type_id` nullable across database, API, domain and drawer.

T5 — `011_projects`: migration, contract, routes and the frontend slice.

## Log

L1 (user, verbatim): "Ok, cuales son los siguiente pasos?" — asked to choose,
the owner picked "§12.1 saneamiento + 011_projects" over the full backend,
TanStack Query and the screen migration.

L2 (user decisions, after the exploration found the contradictions):
- oRPC: **"Restaurar oRPC de verdad"** — mount the `RPCHandler` that was
  abandoned and migrate the dispatch table to real procedures. The option the
  owner chose carried its own warning: "es el trabajo que ya falló siete veces:
  hay que entender por qué antes". Hence T1 before T2.
- Naming: **"Completo: base, i18n, rutas y contrato"** — one meaning per word in
  every layer, accepting that it touches a data migration and a URL already in
  use.

L3 (exploration evidence, `path:line` in the Specs): there is no oRPC server;
the contract routers are dead code; `schedules` means the timer in the database,
the seed, the i18n and the frontend route, while the recurring-rules namespace
has **zero** frontend consumers; `task_type_id` is `NOT NULL` with no migration
planned; and §12.2 breaks four conventions of the repository (unprefixed
timestamps, `NUMERIC(12,2)` money, unprefixed join-table columns, and a `016`
rename of `timer_run` that breaks code matching on the constraint name at
`apps/api/src/infrastructure/kysely/timer-run-repository.ts:39`).

L4 (already true, no work needed): §12.1-4 "el vencimiento queda visible" is
implemented (`apps/web/app/ui/organisms/task-drawer.vue:224-234`).

L5 (consequence for the skills): `.pi/skills/orpc/SKILL.md` describes a
contract-first oRPC flow the backend does not run today. T2 makes it true
again; until then the skill is aspirational, not descriptive.
