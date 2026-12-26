# PRD-v5 task linear fields (identifier, priority, estimate, lifecycle)

Opens the task half of `docs/PRD-v5.md` §12.2 and §12.3. The task gains the
fields the list, the filters and the saved views stand on, and every task gains
a short stable name. Backend only: no screen changes here.
Branch: `develop`.

## Specs

S1. Migration `014_task_linear_fields` follows the repository's pattern, which
the migrations directory defines and this PRD does not override: a file named
`NNN_snake_case.ts` under
`apps/api/src/infrastructure/kysely/migrations/`, exporting
`up(db: Kysely<unknown>)` and `down(db)`, written as raw `sql` template tags,
idempotent in both directions (`IF NOT EXISTS` / `IF EXISTS`), with a header
docblock stating scope and idempotency. The runner orders by filename
(`migrate.ts:12-24`), so the number is the order.

S2. `task_state` gains `tast_category TEXT`, constrained to exactly these five
values: `backlog`, `unstarted`, `started`, `completed`, `canceled`. The column
says what a column *means* to the product, independently of the name the user
gave it: two users can both have a state called "Listo" and the product still
knows it is `completed`. Existing rows get a category; the migration states
which one and why, and no row is left NULL.

S3. `task` gains, all nullable or defaulted so existing rows survive:
`task_proj_id` (FK `project`, NULL), `task_number INT`, `task_identifier TEXT`,
`task_priority SMALLINT DEFAULT 0`, `task_estimate NUMERIC(6,2) NULL`,
`task_parent_id` (FK `task`, NULL), `task_start_date`, `task_started_at`,
`task_completed_at`, `task_canceled_at`, `task_archived_at`,
`task_billable BOOLEAN NULL`, `task_hourly_rate NUMERIC(19,4) NULL`, and
`task_search TSVECTOR` generated from title and description. The rate is
`NUMERIC(19,4)` because it is money and this repository stores money that way
(L5); `task_estimate` stays `NUMERIC(6,2)` because it counts hours.

S4. `UNIQUE (task_user_id, task_identifier)`, a GIN index on `task_search`, and
the existing `idx_task_kanban (task_user_id, task_tast_id, task_kanban_order)`
is kept. The unique constraint is the point of the feature: **two tasks of one
user can never share an identifier.**

S5. A new table `task_settings` holds one row per user:
`tase_user_id` (PK, FK `user`), `tase_task_key TEXT DEFAULT 'CRM'`,
`tase_next_task_number INT DEFAULT 1`, `tase_estimate_scale TEXT`,
`tase_auto_archive_days INT DEFAULT 30`. It is named by its domain, like
`time_settings` of migration `019`, not by its owner (owner decision, L2). The
primary key on the user id is what makes "one row per user" a fact the database
enforces, not a convention the code remembers.

S6. The identifier is assigned inside the same transaction that inserts the
task, with `UPDATE … SET next = next + 1 RETURNING`, quoting the PRD verbatim:
"El número de tarea se asigna dentro de una transacción con `UPDATE project SET
proj_next_number = proj_next_number + 1 RETURNING` (o el contador de cuenta si
no hay proyecto)." A task inside a project takes the project's key and counter
(`proj_key`, `proj_next_number`, already in `011_projects`); a task without a
project takes `tase_task_key` and `tase_next_task_number`.

S6b. A project may carry the same key as the account (owner decision, L11), so
two independent counters can serve one key space. The assignment therefore
increments atomically within the key space — the pair (user, uppercase key) —
and not within one counter column, or two tasks of one user end up with the
same name and the unique index of S4 rejects the second one at save time, in
front of the user. Numbers interleaving between a project and the loose tasks
of the same key is expected and accepted, not a defect.

S7. Two tasks created concurrently never receive the same identifier. This is
the spec that decides whether the feature works, so it is proven by a test that
creates tasks concurrently against a real database and asserts every identifier
is distinct, not by reading the code.

S8. Existing rows are backfilled: every task that predates the migration gets a
number and an identifier, and the counter ends above the highest number
assigned, so the next task created does not collide with a backfilled one.

S9. The Kysely interfaces (`infrastructure/kysely/database.ts`), the row mapper
(`_mappers.ts`), the domain row types (`domain/types.ts`) and the task
repository port (`domain/ports/task-repository.ts`) carry the new fields. The
existing procedures keep their wire shape: a client that does not know about
identifiers keeps working.

S12. The identifier is stored normalized to uppercase. The unique index is
case-sensitive, so without normalization `CRM-1` and `crm-1` are two different
identifiers for the same user and the constraint of S4 stops protecting
anything. `proj_key` already relies on the API for the same normalization.

S13. The search configuration is `simple`, by owner decision (L11): exact word
matching, accents preserved, no stemming. "factura" does not find "Facturas"
and "diseno" does not find "Diseño". The migration already does this, so no
code changes; what the spec requires is that the product does not pretend
otherwise. Wherever the search is offered, it matches whole words as written,
and a result that looks missing to a user is this rule, not a bug.

S10. `list-tasks.ts:25-27` carries a comment claiming "El adapter aplica
`ILIKE`" while `task-repository.ts:26-34` applies no search filter at all — the
search runs in memory over the whole list. With `task_search` in place the
filter moves to the adapter and the comment stops lying, or the comment is
corrected to say what the code does. Whichever is chosen, code and comment
agree when the task closes.

S11. The migration runs forward and backward against a database holding real
rows, and the API suite passes unmodified.

## Tasks

| ID | Specs | Route | Commit |
| --- | --- | --- | --- |
| T1 | S1, S2, S3, S4, S5 | worker — the migration and its integration test | `06444cf` |
| T2 | S8 | worker, after T1 — backfill and counter seeding | `b2e0eb2` |
| T3 | S9 | worker, after T1 — types, mapper, port, adapter | `34b83ff` |
| T4 | S6, S6b, S7 | worker, after T3 — identifier assignment, atomic per key space | `85dc03d` |
| T5 | S10 | worker, after T3 — the search filter and its comment | `e6b371f` |
| T1b | S2, S3, S4, S11 | worker — the four regression tests the verifier named | `4cb77df` |
| T6 | S7, S11 | independent verifier — concurrency and reversibility | T1 half done, L8 |
| T7 | S12 | worker, with T4 — uppercase normalization of the identifier | `85dc03d` |
| T8 | S13 | owner decision: `simple` stands, no code change | L11 |

## Log

L1. User request, verbatim: "Pimero cerra los 246 commits y luego avanza con lo
siguiente. Podes usar layerfs y moli para probar la app".

L2. Owner decision on where the account-level task settings live. The PRD said
`user_settings`; the owner answered: "si es algo de tareas , tiene que ir en el
dominio de tareas no de usuario, deveria ser 'task_settings' o estoy
confundido??". Not confused: the table is named by its domain, `task_settings`,
with prefix `tase_`. The PRD block was corrected. Note the prefix sits one
letter from `tast_` (`task_state`); the convention was kept rather than
inventing an exception.

L3. Correction to an argument I made for the owner's decision: I claimed the
separate table was better because migration `019` would add nine time settings
to it. That was wrong — the PRD already has a separate `time_settings` table,
so those fields were never going there. Read correctly, that fact supports the
owner's naming instead: settings tables in this PRD are already named by domain.

L4. Evidence from the exploration of the current schema, with the facts that
shaped the specs above:
- `task` today: `task_id, task_user_id, task_title, task_description,
  task_clie_id, task_type_id (nullable since 010c), task_cate_id, task_tast_id,
  task_kanban_order, task_due_date, task_created_at, task_updated_at,
  task_deleted_at` (`002_tasks.ts:70-84`, `010_*.ts:36-38`, `010c_*.ts:25`).
- `task_state` uses the prefix `tast_`, not `task_`: `tast_id, tast_user_id,
  tast_name, tast_order, tast_color` (`001_initial.ts:127-137`,
  `010_*.ts:58-59`).
- **No `user_settings` table exists.** Per-user settings live as columns on
  `"user"` (`user_theme`, `user_studio`). The PRD assumed a table that was
  never created.
- Nothing exists yet for priority, parent tasks, full-text search, or a
  per-user counter. `project.proj_next_number` exists but is per project
  (`011_projects.ts:43`).
- Task ordering already exists and is kept: `task_kanban_order DOUBLE` plus
  `idx_task_kanban` (`002_tasks.ts:80,93`).
- Newest migration on disk is `013_email_sending_max_attempts.ts`, which is why
  this one is `014` and not the `012` the PRD originally assigned.

L5. S3 was corrected during T1. It had copied `task_hourly_rate NUMERIC(12,2)`
from the PRD, but money in this repository is `NUMERIC(19,4)` — PRD-v5 §12.2
says so in its own opening note and `011_projects` already does it. The spec
was wrong, the implementation is right.

L6. T1 found that S3's FK `task_proj_id -> project` breaks
`migration-011-projects.integration.test.ts`, which drops `project` without
CASCADE. Decision: the FK stays and the earlier test adapts, following the
precedent the 002 test already set (it drops `project CASCADE` before dropping
`client`). A test that drops a table without handling its dependents is the
thing that is wrong, not the constraint.

L7. The category of states that predate the migration is decided by
`tast_order` (1 -> `unstarted`, 2 -> `started`, 3 -> `completed`, anything else
-> `backlog`), because the order survives a rename and the name does not. A
custom state outside the seeded order 1-3 becomes `backlog`; the rule is
written in the migration's header docblock so it is discoverable from the file.

L8. T1 was verified independently against a real database (commit `06444cf`)
and by a native review (lineage `review-ab4295ee133edaeb`, lenses risk and
reliability, approved). Verdict: S1, S2, S3, S4, S5 and the reversibility half
of S11 all pass, proven by experiment and not by reading the code; the adapted
011 test was proven non-vacuous (removing the helper makes it fail with
`2BP01`, neutering 011's `down` makes its assertion bite). No blockers. The
review's one finding, that the 011 test leaves the shared schema broken, was
refuted. Four advisories became specs or tasks:
- the unique index is case-sensitive, so `CRM-1` and `crm-1` coexist for one
  user -> S12 and T7;
- `task_search` uses the `simple` configuration: accents kept, no stemming, so
  an unaccented query never finds an accented title -> S13 and T8;
- `down` recreates `task_settings` empty, losing every user's counter, and
  re-derives `tast_category` from `tast_order`, so a category the product had
  set by hand silently reverts. Relevant to how T2 seeds the counter;
- a manual `down` does not touch the Kysely ledger, so `migrateToLatest` will
  not re-apply the migration. Shared with every other migration in the repo.
The four regression tests the verifier named became T1b.

L9. T2 numbers inside the KEY SPACE — the pair (user, uppercase key) — and not
per project, which deviates from a literal reading of S6. The reason is a
conflict between two indexes that already exist: the identifier is unique per
USER, while the key of a project is unique case SENSITIVELY, so one user can
hold `web` and `WEB`, a soft-deleted project frees its key, and a project can
be keyed `CRM` like the account. Per project, two tasks of one user would get
the same name and the migration would abort on the index.

This leaves a consequence T4 has to answer: after the backfill, two scopes
that share a key space hold the SAME counter value, and they are independent
columns. So the runtime assignment of S6 either increments atomically per key
space, or the product forbids a project from sharing the account key. That is
a decision, not an implementation detail, and the backfill cannot make it.

L10. Two parallel workers on one worktree shared the test database, and while
one of them created, deleted and recreated its migration file, the database
kept a dangling ledger row and 27 unrelated suites failed with `previously
executed migration 014b is missing`, plus one deadlock from two suites running
against the same database. The file surfaces were disjoint; the database was
not. Disjoint edit surfaces are not isolation when the work touches shared
external state.

L11. Two owner decisions, asked after T2 surfaced them:
- the search configuration stays `simple`: "simple: respeta todo, no corta
  nada". Exact words, accents preserved. S13 rewritten; no code changes.
- a project may use the account's key: "Sí: se permite y el contador se
  comparte". The runtime assignment therefore has to increment atomically per
  key space, which is S6b and binds T4. The alternative offered — forbidding
  the collision with a validation — was declined, so nothing validates the key
  and the atomicity is the only thing standing between two tasks and the same
  name.

L12. T5 moved the search into the database, which changes what a search
returns. Recorded here because it is user-visible and nobody asked for it
directly — it is the consequence of fixing the comment that lied:
- a fragment inside a word stops matching ("bill" no longer finds
  "Rebilling"); full text matches words, not substrings;
- the description is searched too, where before only the title was;
- several words are AND and order-independent;
- `websearch_to_tsquery` gives the user a syntax: quotes search a phrase, a
  leading dash excludes a term;
- with `simple` (L11) there is no stemming and accents are kept.
Together with L11 this makes the search strict: whole words, as written. The
surface that offers it has to say so, which is what S13 requires.

L13. The in-memory repository of the unit tests ignored the new search
argument, so any later unit test passing a term would have received every row
and passed while proving nothing. It now approximates the database semantics
(whole words, all of them, any order, title and description, case-insensitive)
and says in its docblock that the real semantics live in the integration test.
A fake that silently ignores an argument is worse than one that does not have
it.

L14. T4 closed S6, S6b, S7 and S12. How the key space is kept consistent: the
user's settings row is locked, the next number is the maximum over every
counter of the space and every number already used in it, and then all the
counters of the space advance together. A failed insert burns nothing, because
the counter and the insert share one transaction. Concurrency was proven by
experiment: eight tasks at once in eight real transactions, twenty rounds,
asserting the transactions overlapped, and the same with a project keyed like
the account. Removing the lock reproduces the duplicate the index catches.

What T4 leaves open, none of it a defect of T4:
- **the wire does not expose the project yet**, so a task created over HTTP
  always takes the account's key. The use case and the adapter support the
  project scope and the test proves it; exposing it needs `packages/contract`
  and `apps/api/src/http/tasks/tasks-routes.ts`. Until then S6's project half
  is reachable only from inside the API;
- numbers can have gaps, never repeats, when a counter of the space lags;
- every task creation of one user serializes on that user's settings row. A
  throughput cost, not a correctness one;
- two tables that PREDATE this feature, `project` and `timer_run`, point at
  `"user"` and are still deleted privately by their own suites instead of by
  the shared cleanup helper. The same latent gap that cost nine suites here.

L15. The independent verification of T4 **produced no verdict**: its budget
expired before a single experiment ran, so S6, S6b, S7 and S12 have the
writer's own proof and the native review, and no independent experiment. That
is recorded as a gap, not rounded up to a pass.

Reading the code, that review did find three real defects, fixed in `95cd209`:
- the key was trimmed and uppercased in TypeScript but only uppercased in SQL,
  so a key stored as ` CRM ` never matched its own space and its counter
  stopped advancing in silence;
- `update` could store a lowercase identifier and could set the identifier and
  the number independently. It now refuses: the pair is assigned once and
  never edited. Refusal over silent normalization, because normalizing accepts
  a call that must never happen and still lets the two drift apart;
- six files carried Spanish comments. Translated, and seven files added to the
  comment-style guard so the next one is caught by a check.

Still open from that review, none of it blocking:
- migration `014b` compares keys with `upper()` and no trim, the same shape as
  the defect above. It is historical and the runtime no longer depends on its
  seeding, because the used-number net protects uniqueness;
- the in-memory fake still merges any patch, identifier included, so it would
  not catch a caller the real adapter refuses. The refusal is enforced at
  runtime, not in the type: `TaskPatch` still carries both fields;
- the insert path still writes the identifier verbatim; its only production
  caller is `CreateTask`, which takes it from the assigner.
