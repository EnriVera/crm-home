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
| T1 | S1 | explore | veredicto en L6 |
| T2a | S1, S2, S3 | worker | 2798e67 |
| T2b | S1, S2, S3 | worker | 222ee30 |
| T3 | S4 | worker | 3512225, 011172f |
| T4 | S5 | worker | c9ea087 |
| T5a | S6, S7 | worker | 121eca9 |
| T5b | S7 | worker | bcaf5c9 |

T1 — Diagnose the seven rounds: why `RPCHandler` answered "could not match" for
correct paths. Read-only, with evidence. Its verdict decides T2's shape.

T2a — The server, over `auth` alone: the hardest namespace (session cookie,
one GET), so the pattern is proven where it can break silently.

T2b — The remaining eleven namespaces onto the same server, retiring the
dispatch table.

T3 — The rename, in every layer, with the data migration the module set needs.

T4 — `task_type_id` nullable across database, API, domain and drawer.

T5a — `011_projects`, backend half: the table, the contract with the seven
procedures of §12.3, the API, the use cases, the port and the repository.

T5b — The web half of the same slice: the client segment, the adapter and the
composable. **No screen**: §10.5 does not list a projects screen and the nav
has no entry for it, so a view would be a separate unit with its own route and
design decisions.

## Log

L26 (native review, the slice that started): the reduced scope works and the
review **started**: lineage `review-1fba6d9516f16f81`, tier `high`, 10 files,
1,088 changed lines. The recipe that makes it work is worth recording: the
`baseRef` goes in the **inspect**, not in the start — `inspect` with
`{"baseRef": "<parent>", "committedOnly": true}` returns the projection of the
slice (10 paths), and the start that follows with the same baseRef is the one
that starts. Passing the baseRef only at start time leaves the facade on its
own tracked base and the candidate stays the whole branch.

L28 (native review, what works and what does not): three facts, each
established by running it, not by reading about it.

1. **The `baseRef` goes in the `inspect`, not in the `start`.** `inspect` with
   `{"baseRef": "<parent sha>", "committedOnly": true}` returns the projection
   of that slice — ten paths for the auth slice instead of the whole branch —
   and the `start` that follows with the same `baseRef` is the one that
   starts. Passing the baseRef only at start time leaves the facade on its own
   tracked base and the candidate stays the accumulated range, which then
   exceeds the reviewer's context budget.
2. **A low-risk candidate takes no agent lenses.** Passing `lenses` for one
   that the provider tiers as `low` is rejected, and the rejection arrives
   masked as `lenses-invalid` — the real message is "an agent lens selection
   needs a medium or high risk review". The slice of the last commit (one
   documentation file, tier `low`, `non_executable_only`) reviewed and closed
   **approved** with no lenses at all.
3. **The capture of a lens result never reaches the provider — at all.** Two
   independent lineages, each with its own fresh binding, each in a different
   worktree, each never attempted before: the auth slice (tier `high`, lens
   `review-risk`) and the optional-task-type slice (tier `medium`, lens
   `review-reliability`). Both start, both reach state `reviewing`, and both
   refuse the capture with `capture-route-registration-rejected` /
   `selector-mismatch`; the group answers "Provider collectBinding collides
   with a different registered route". Tried with the exact provider-issued
   binding: as an object, as the serialized string, with the run
   acknowledgement, as a group of one, and `advance`.

   The pattern that separates the working case from the failing one is **not**
   the tier and **not** the worktree: the only review that completed is the
   documentation slice, which the provider closed **without any lens**
   (`selected_lenses: []`, `lenses_required: false`, tier `low`,
   `non_executable_only`). Every candidate that needs a lens run fails at the
   capture. The capture route is what materializes the lens model run, and it
   is the route that is not registered.

   No capture was recorded in any lineage, so no lens ever ran, nothing was
   approved, no finding was admitted and no correction was requested. Both
   lineages stay open in state `reviewing`, each bound to its worktree.

   What does work, and is worth keeping: `inspect` with an explicit `baseRef`
   reduces the candidate to the slice, and a `start` that **omits** the lenses
   lets the provider choose them from the tier (medium → `review-reliability`,
   high → `review-risk`). Passing lenses yourself is only valid when the
   provider asks for them, and the rejection for that arrives masked as
   `lenses-invalid`.

L27 (native review, blocked in the provider): the capture of the reviewer
result never reaches the provider. Every supported continuation was tried with
the exact provider-issued binding: `gentle_review_capture` as an object, as
the serialized string, and with the run acknowledgement; `gentle_review_capture_group`
with the complete set of one; `gentle_review advance` with the transition the
status offers. The answers were `capture-route-registration-rejected` /
`selector-mismatch` and, for the group, "Provider collectBinding collides
with a different registered route". The blocker names the cause itself: "the
current authority or routing evidence is incomplete", and it forbids rebuilding
the authority locally. No capture was recorded, so nothing was approved and no
finding was admitted; the lineage stays open in state `reviewing` and its
candidate view lives in the main clone's `.git/gentle-ai/candidate-views/`.

The remaining native moves — RESET, RECOVER, ABANDON, REPAIR — all need the
owner's explicit authorization, and the contract says to use only the supported
continuation, so the review step is left open and reported rather than forced.

L25 (native review, the accumulated range cannot be reviewed): the RDD switch
is on and the worktree held an unreviewed candidate, so the native review was
started for the range `fe4b0ce..HEAD`. It **did not start**: the provider
answered `lens_context_budget_exceeded` — "the candidate's complete reviewer
evidence exceeds the native context budget, so no review authority was
created; review this change as smaller candidates that each fit under it".
The first two attempts reported it as `lenses-invalid` and only the third
revealed the real cause.

No authority was created (`lineage_created: false`, `mutation_outcome:
not_started`), so there is nothing to abandon or repair, and the provider says
that retrying this exact candidate cannot succeed. The continuation it offers
is a **new sequence over smaller candidates**, each under the budget.

The candidate was `fe4b0ce..HEAD`: 218 paths, and — measured with
`git diff --numstat` — **13,364 insertions of code in 176 files plus 3,066
insertions and 2,381 deletions of generated `graphify-out/` artifacts in 42
files**. The generated files are a quarter of the insertions and are noise for
a reviewer; they were committed only in `bcaf5c9` (the graph rebuild that T5b
carried), whose real code is 970 insertions in 10 files.

The work-unit commits are the natural slices, and their real sizes (without the
generated files) are: `121eca9` projects backend 2,464/30 · `222ee30` the whole
API on oRPC 1,744+2,758/29 · `d32ae9a` Apariencia 1,021/8 · `bcaf5c9` projects
web 970/10 · `c9ea087` optional type 902/23 · `2798e67` auth on oRPC 892/10 ·
`fe4b0ce` tokens 782/12 · `5c22eaa` Keyline icons 767/7 · `d7517a6` the shell
662/6 · `265ca29` PrimeVue wiring 614/8 · `864b4e0` the AA fix 610/8 ·
`3512225` the rename 567/60 · `f90cb38` the component tier 318/4. The largest
single unit is 2,464 insertions.

This is the same conclusion L9 of the UI foundation recorded before the
provider enforced it: the accumulated branch is not a reviewable unit, and the
delivery shape — how the branch is cut into reviewable slices — is the owner's
decision.

L24 (T5b evidence): commit `bcaf5c9`. The client segment `["projects",
procedure]`, the adapter and the composable. `apps/web` 293 pass (270 before +
23 new), `apps/api` 436 pass / 2 skip / 0 fail (untouched), `lint`, `typecheck`
and the build at exit 0. The wire types come from the contract, not from a
second declaration, so the client cannot drift; the update input has no
`proj_key` because the contract is strict; the rate stays a decimal string
end to end (a float holds neither four decimals nor fifteen integer digits
exactly).

**L23 decided**: the composable offers exactly the four filter values §7
declares for the route — `all`, `active`, `paused`, `completed` — and `all` is
**the absence of a status** on the wire, not a fifth status. So `planned` and
`canceled` are reachable under `all` and under nothing else, and `all` is the
default so nothing is hidden by default. The reasoning: the route's typed
query params are the composable's contract, and a fifth value would be one the
route does not accept — widening it is a change of §7, not of the composable.

The parent added the `projects.loadError` key the composable's error state
references (it had no message, and the i18n gate only scans `t("…")` literals,
so nothing failed — a screen would have shown the raw key) and ran
`graphify update .`, which the workers had skipped because `graphify-out/` is
outside their surfaces and the repository's AGENTS.md asks for it after
changing code.

L21 (T5a evidence): commit `121eca9`. The table `project` with `proj_` columns,
`proj_hourly_rate NUMERIC(19,4)`, the partial unique index on
`(proj_user_id, proj_key)` and the soft delete; the contract namespace with
the seven procedures of §12.3 and its `.errors()` map; the seven use cases,
the port, the adapter and the procedures. `apps/api` 436 pass / 2 skip / 0
fail, `apps/web` 270, `lint`, `typecheck` and the build at exit 0, and
`information_schema` on the development database confirms the prefixed columns,
the NUMERIC(19,4) and the three partial indexes.

Two surfaces were authorized mid-task: `composition-root.ts` (it builds the
dependencies, so without it the procedures are never assembled and
`/rpc/projects/*` answers 404) and `error-mapping.ts`. The second one was
authorized **against** the worker's alternative: `STATUS_BY_CODE` is an
allow-list, so a project code outside it would be treated as a server failure
— `PROJECT_NOT_FOUND` would answer 500 instead of 404 and `PROJECT_KEY_TAKEN`
500 instead of 409. The eleven other namespaces throw domain errors and rely
on that map; a twelfth with its own path is a trap.

L22 (T5a, the decisions the PRD left open): **archive sets `canceled`** — the
closed set is `planned, active, paused, completed, canceled`, and canceled is
the only value that says "not in play" without asserting the goal was met;
`completed` stays for what the user declares through `update`. It is one
string in `archive-project.ts` and one in the contract's enum, so the owner can
flip it. The key is normalised to uppercase, two to five letters, and is
**immutable after creation** (the contract is strict): moving it would break
the identifiers already handed out. `remove` soft-deletes, and because the
unique index is partial that frees the key — with the consequence that
reusing a freed key restarts the project's numbering, which D-v5-6 forbids
("the number is never reused"); that resolution belongs to `012`/`014`
(`task_key_alias`).

L23 (T5a, what T5b inherits): PRD-v5 §7 gives the web route the filter
`status=active|paused|completed|all`, which does not name `canceled` nor
`planned` — with `all` covering them. A project archived by T5a is therefore
reachable only under `all`, and T5b owns that decision.

L17 (T4 evidence): commit `c9ea087`. The column drops its NOT NULL
(`010c_task_type_nullable`, so it runs after the `010b` of the rename and
before `011_projects`), the API stops answering "task_type_id is required", the
update tells `null` (clear) from absent (leave alone), the domain types are
nullable and the repository always writes the column. `apps/api` 406 pass / 2
skip / 0 fail, `apps/web` 270, `lint`, `typecheck` and the build at exit 0, and
`information_schema` reports `task.task_type_id` as nullable on the
development database.

Three files had to be changed outside the unit's surfaces, and the parent
ratified them after reading the diffs: `apps/api/src/domain/types.ts` (the
domain types live there, one level above the port that only re-exports them —
without it the domain cannot represent a typeless task), `apps/web/app/ui/
views/tasks.vue` (the screen still refused a typeless task and would have
shown an error for one the API had just allowed) and
`apps/web/app/shared/composables/use-tasks.ts` (the composable's `add()`
declared `typeId: string` and could not pass the null the view now sends).

L18 (T4, the category rule): a task without a type has no category — the
categories hang from the type. The drawer clears the category when the type
changes or is empty, and so do `CreateTask` and `UpdateTask`, so no layer can
produce a task with a category and no type. The API does **not** reject the
combination: quick capture must not fail over a field the user did not choose.

L19 (T4, open debt): the update path still reads `task_cate_id`/`task_clie_id`
with `?? undefined`, so a null for the category or the client means "leave it
alone"; only the type was made clearable, as scoped. The `down` of the
migration is destructive (it deletes the typeless tasks), the same convention
as the `down` of `002_tasks`.

L20 (T4, the copy that had to change): the select's first option carried
"Elegí un tipo" while its value was null — it read as a prompt to choose, not
as a choice to leave the task untyped — and the hint said "Creá un tipo
primero para poder guardar tareas", which the optional type just made false.
Commit `2c7886f`: the option says "Sin tipo", the hint says the task saves
without a type and simply has no category, and the dead "choose a type to
save" message went with the guard that used it. The owner's antislop mode for
this session is **after** (session override), so no filter was applied while
writing: the audit of the whole surface runs at the end of the work.

L16 (T3, verification and what it left): an independent verifier confirmed the
data migration is safe — the new set is the old one minus `schedules` plus
`time`, so the only element the new set rejects is `schedules`, and the
backfill covers every row containing it; a whole-table scan found 0 violating
rows. It also found **a fourth live copy** of the closed module set (the
frontend's `TYPE_MODULES`), aligned but unguarded, and that the wire rename
was not verified at runtime (its probe hung). The parent closed both:
`/rpc/time/current` answers 401 (matched, wants a session), `/rpc/timers/current`
answers 404 in plain text and `/rpc/schedules/list` is untouched, verified
against the running API; and the three regression tests the verifier wrote
out are now in the suite (the whole-table invariant, the wire's 404, and the
drift guard across the four copies).

Two advisories that stay open, both about the migration's shape rather than
its result: outside the kysely migrator (which wraps each migration in a
transaction) the DROP→ADD window is open, so a concurrent insert of
`{schedules}` in that window would make `ADD CONSTRAINT` fail and leave the
table unconstrained — only reachable by hand-applying the migration. And the
deploy order matters: the new API accepts `time` before the migration runs,
so a write in that window is rejected by the old constraint. Apply the
migration first.

The verifier also flagged that the documentation layer still said `/schedules`
is the timer. That was not debt: `routes-table.test.ts` declares PRD-v4 §7.2
the canonical route table and says the PRD and the route table change
together, so the repo contradicted its own canonical doc. PRD-v4 and
PRD-DESIGN now name `/time`.

L13 (T3 evidence): commit `3512225`. The timer's namespace is `time` in every
layer and `schedules` is freed. `apps/api` 384 pass / 2 skip / 0 fail, `apps/web`
258, `lint`, `typecheck` and the build at exit 0.

The worker hit its surface on the third copy of the closed module set — the
contract and the database's CHECK were in reach, the API's domain port
(`apps/api/src/domain/ports/type-repository.ts:22`) was not — and stopped with
the tree red rather than shipping a partial rename. The parent closed it: three
one-line edits (the port's `TYPE_MODULE_NAMES`, an import in
`application/timers/heartbeat-timer.test.ts`, a fixture in
`application/types/list-types.test.ts`), which is what the derivation of S4
demanded; the alternative the worker offered was to drop the module rename and
leave the database saying `schedules` for the timer, which would have shipped
S4 half done.

**The migration was checked against real data, not only against the test
suite**: on `crm_home`, the row that carried `{schedules}` (the seeded type
"Evento") now carries `{time}`, the rows `{tasks}` and `{incomes}` were not
written, the constraint reads
`CHECK (type_modules = '{}' OR type_modules <@ ARRAY['tasks','incomes','expenses','time'])`
— the same semantics as the one migration 007 created, with one name
swapped — and a second run changed nothing.

L14 (T3, what changed for a user): `/schedules` was the timer's route and now
falls to the not-found view; there is no redirect. `/rpc/timers/*` answers 404
in plain text. The recurring rules keep `/rpc/schedules/*` and get no route.
`brand.timer` stays where it is: it is not the timer's screen block but one of
the three feature highlights of the login page, and folding it into `time.*`
would break that trio.

L15 (T3 follow-ups, debt not bugs): comments in
`apps/api/src/application/timers/errors.ts` and
`apps/api/src/domain/ports/timer-run-repository.ts` still say "/schedules →
timer"; `docs/PRD-v4.md` §7.2 and `docs/PRD-DESIGN.md` still list `/schedules`
as the timer; `packages/contract/package.json` does not expose `./time`, so the
API imports the timer's schemas from the package root; `graphify-out/` is stale
for the renamed paths.

L12 (T3, what is already right): on the wire the naming is already the one S4
wants — `rootContract` has `schedules: schedulesContract` (the recurring rules)
and `timers: timerContract` (the timer), and the frontend calls
`["timers", procedure]` (`apps/web/app/shared/vendor/orpc/client.ts:713`). What
is wrong is the other layers: the route `/schedules` shows the timer, the
module in the database means the timer, and the i18n labels it that way. T3
therefore renames the timer's namespace to `time` and frees `schedules` for the
recurring rules, whose namespace on the wire never moves.

The recurring rules get **no route**: they have no screen and no frontend
caller, and `tests/unit/structure.test.ts` requires a view per route, so an
empty route would break the suite. `/schedules` ends up free for them.

L10 (T2b evidence): commit `222ee30`. All twelve namespaces on the server and
the dispatch table deleted; the hybrid H3 machinery (`buildH3Event`,
`buildH3EventFromBase`, `invokeH3HandlerAndParse`, `BridgeHttpError`) is gone.
`apps/api` 378 pass / 2 skip / 0 fail, `apps/web` 257, `lint` and `typecheck` at
exit 0. RED was the transport discriminator again (a GET to a POST-only
procedure: 404 on the base, 405 on the change), observed against a scratch copy
of the base commit. A 77-request differential against base and change shows
identical status and payload everywhere except the five deltas below.

**The contract was wrong in four places and the wire won**, because the wire
is what the frontend and the suites depend on: `tasks.move` answers `{ok}`,
`types.remove` answers the deleted type, `config.listApps` answers `{id,name}`,
and `tasks.states.create` ignores `tast_order` (relaxed so the wire does not
move). Every procedure now declares its `.errors({})` map; without one oRPC
degrades a defined error to an undefined one.

Five deltas on the wire, measured, none a break for the app: a GET to a
POST-only procedure answers 405 instead of 404 (unreachable from the app); the
error body loses the `data` mirror nobody read; dates arrive as `Date` objects
where the contract already declared `z.coerce.date()`; two error messages got
better; and `tasks/clients/search` reads its input from the body instead of a
query string it could never have used — it answered 500 to every oRPC call.

**The date delta was checked by hand, not taken on trust**: every field the
contract coerces (`*_created_at`, `*_updated_at`) is wrapped in `new Date(...)`
in `apps/web/app/infrastructure/*/orpc-*.ts`, and the date-only fields
(`inco_date`, `expe_date`, `tran_date`) are `z.string()` in the contract and
`string` in the domain, so they stay strings.

L11 (T2b carry-overs): three endpoints stay hand-served with the reasons in
the code — `tasks/types-for-form` and `tasks/categories-by-type` return a bare
array and read a query string (the frontend consumes one with a raw `fetch`
that expects the array unwrapped), and `health` answers plain JSON. Only the
two legacy tasks endpoints still hold the h3 machinery (`readUserId` and
`withRequestHeader`). `apps/api/src/http/orpc-bridge.ts` no longer bridges
anything: it holds only the context, and its rename to `rpc-context.ts` is
naming debt left because a worker may not delete files. Pre-existing, not
fixed: `/rpc/health` answers `{}` (it serialises a Promise), and the oRPC
client cannot parse the API's flat error envelope, so it falls back to the
status — unchanged by T2b, and the frontend maps by status anyway.

L8 (T2a evidence): commit `2798e67`. The server is built from `rootContract`
(`packages/contract/src/index.ts`), whose keys are the segments the frontend
sends, and mounted with `handle(request, { prefix: "/rpc" })`. The router asks
it first and falls through to the dispatch table for the other eleven
namespaces; both paths coexist and are tested. The hand-written protocol
envelope is gone (native in `StandardRPCCodec`); the error shape the frontend
reads is preserved.

RED was the transport discriminator, not the preservation assertions: the four
checks the handoff asked for (six paths, session GET, `Set-Cookie`, plain-text
404) **pass on the base too**, because they assert that nothing moved. The real
RED is `GET /rpc/auth/session` answering 405 instead of 404 — 405 is oRPC's
strict-GET plugin, 404 is the dispatch table not knowing methods — observed
against a scratch copy of the base commit. Evidence: `apps/api` 375 pass / 0
fail with `TEST_DATABASE_URL`, `apps/web` 257, `lint` and `typecheck` at exit 0,
and a differential check driving the real `@orpc/client` the frontend uses.

L9 (T2a decisions and carry-overs): `session` declares
`.route({ method: "GET" })` and every auth procedure declares its `.errors({})`
map — without it oRPC degrades `defined: true` to `defined: false`. One
behaviour changes: a GET to a POST-only auth procedure answers 405 instead of
the plain-text 404; verified unreachable from the app, which sends no GET other
than the session (`apps/web/app/shared/vendor/orpc/client.ts` has no GET at
all). The error body no longer mirrors `data`; neither the frontend nor the
suites read it. `packages/contract` now declares `@orpc/contract`, which it
imports in ten files and had been resolving by hoisting — a latent break on any
clean install.

L6 (T1 verdict — the cause, reproduced): **oRPC is exonerated; the fault was
the repository's composition.** In v1 the RPC path is *structural*: it is the
server router's own property path. `oc.prefix` and `oc.route` are OpenAPI-only
and inert for RPC matching (`@orpc/contract/dist/index.mjs:16-24`), and the
mount prefix belongs to `handle()`, not to the constructor
(`StandardHandleOptions`, `@orpc/server/dist/shared/server.BqadksTP.d.mts:33-62`).

The exploration left one residual uncertainty — the failing configuration was
never committed — and named the experiment that settles it. It was run against
the installed 1.15.4 (`/tmp/orpc-probe/probe.mjs`), and it reproduces the
symptom exactly:

| Configuration | Result |
| --- | --- |
| Structural keys, no `oc.prefix`, prefix on `handle()` | `matched: true`, 200 |
| Same, with `oc.prefix("/auth")` on the contract | `matched: true`, 200 |
| Same, `prefix` passed to `new RPCHandler(router, { prefix })` | **`matched: false`** |

So `oc.prefix` never broke anything, and the one configuration that produces
"could not match" for a correct path is the prefix in the constructor. The
round-7 hypothesis recorded in `c60d644` (contract path metadata, kebab vs
camelCase) was chasing the wrong layer, which is why fixing the contract did not
help.

Second trap, also reproduced (`/tmp/orpc-probe/probe2.mjs`): `GET
/rpc/auth/session` returns **405 METHOD_NOT_SUPPORTED** under the default
`StrictGetMethodPlugin` unless the procedure declares
`.route({ method: "GET" })`, which makes it 200. `router.ts:299-310` serves that
GET today, so the contract has to declare it or the plugin has to be disabled.

L7 (T1, shape of the restoration): the root contract is assembled so that its
**keys are the segments the frontend already sends**
(`apps/web/app/shared/vendor/orpc/client.ts:573-608`): `auth, tasks, clients,
incomes, expenses, accounts, transfers, schedules, config, types, categories,
timers`. The protocol wrapping the dispatch table does by hand
(`router.ts:139-147`) is native in `StandardRPCCodec` and gets deleted. The
hybrid `H3Event` of `buildH3EventFromBase` is no longer needed — a procedure
receives its input as an argument — but **the problems it solved are real**:
cookies have to travel in the oRPC context and `Set-Cookie` has to be attached
to the oRPC response, or login silently loses the session. The 12
`apps/api/src/http/*/*-routes.ts` files become procedures; the application and
domain layers are untouched. Three endpoints are in no contract
(`tasks/types-for-form`, `tasks/categories-by-type`, `health`,
`router.ts:677-702`): they are added to the contract or stay hand-served, and
the plain-text `"Not Found"` fallback keeps its shape (S3).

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
