# Email queue on SES (fast dispatch, generic queue, one template per kind)

Replaces the 60 s `setInterval` drain that sends the OTP email today with a
queue that dispatches on demand, claims rows atomically and sends through
Amazon SES. The queue stays generic: templates only render, the queue only
moves bytes. Branch: `develop`.

## Specs

S1. **The OTP email no longer waits for a timer.** The owner's words: "El
correo del OTP sale por el drain, que corre cada minuto por defecto. No me
gusta, como hoy se esta haciendo, que tiene un interval para ejecuta las
task." and "quiero que se pience mas las mejoras que va a tener el codigo para
que el envio de correos sea rapido e eficiente". Outcome: an email that
`requestOtp` enqueues is handed to the provider without waiting for an
interval, and the interval is no longer part of the happy path.

S2. **No resource churn per send or per tick.** Today the SMTP adapter builds a
nodemailer transporter inside `send()`
(`apps/api/src/infrastructure/email/smtp-email-sender.ts`: `const t =
transporter ?? buildDefaultTransporter(config)`) with `pool: true,
maxConnections: 2` and never closes it, because `createEmailSender` passes
only `config` (`create-email-sender.ts`). Every message pays a full
TCP+TLS+AUTH handshake and leaks up to two sockets. The drain loop also builds
a new `Pool` and a new sender on every tick and destroys the pool
(`apps/api/src/http/composition-root.ts`, `database.ts:310-318`). Outcome: one
sender and one database pool per process, built once.

S3. **Detection is an atomic claim, so it scales past one user.** The owner's
words: "cuando me llega el correo para enviarle el codigo OTP, se tiene que
guardar en la BD para que luego una task detecte la cantidad de email que tiene
que enviarles el codigo y se lo envie" and "que sea escalable para multiples
usuario no solo pensado para un solo usuario". Today `findPending` is an
unlocked `SELECT` and `markSent` an unconditional `UPDATE`
(`apps/api/src/infrastructure/kysely/email-sending-repository.ts`), and
`setInterval` fires `void tick()` without waiting, so two ticks overlap and
send the same message twice. Outcome: a worker reserves rows in one statement,
and no two workers — in one process or several — ever send the same row.

S4. **Amazon SES is the only production provider.** The owner's words: "mejor
vamos por un solo servicio, SES. Nada de Brevo o Cloudflare". Outcome: SES
sits behind the existing `EmailSender` port
(`apps/api/src/domain/ports/email-sender.ts`); development keeps Mailpit over
SMTP, so the SMTP adapter stays and gets fixed rather than deleted.

S5. **One template per kind, and no sending code inside a template.** The
owner's words: "Es usar template, una de login otras de tareas, etc. Y me
gustaria que la funcionalidad del envio de coreo no este en cada template para
repetir codigo." Today the port has one method per template
(`EmailTemplateRenderer.renderOtp`, `apps/api/src/domain/ports/email-template-renderer.ts`),
so every new template changes the port, the adapter and the caller. Outcome:
adding a kind (login, tasks, …) adds a template and its registration, and
touches neither the queue, the worker nor the transport.

S6. **The queue is generic; per-kind behaviour is a policy table.** Derived
from S3 and S5: the queue moves bytes and knows nothing about templates, while
priority, maximum attempts, rate and sender identity live in one table keyed by
kind. A template never decides when or how its email is sent.

S7. **Nothing that works today breaks.** `requestOtp` still answers
`{ ok: true }` before any provider call; the e2e login flow still reads the
code from Mailpit; no log line carries `to`, `subject` or `body`; the existing
suites of `apps/api` pass, and every behaviour this feature changes gets a
test that fails before the change.

S8. **Out of scope for now.** The owner's words: "No pencemos por el momento
lo del sandbox o la region de SES". No work unit may depend on a region choice,
a production-access request or a quota assumption.

## Tasks

| ID | Specs | Route | Commit |
| --- | --- | --- | --- |
| T1 | S2, S7 | writer (parallel with T2) | `fix(api): keep one email sender per process` — done, `c7a8bcd` |
| T2 | S3, S7 | writer (parallel with T1) | `feat(api): claim email rows atomically` — done, `fed3c20`; the lease corrections landed in T3 |
| T3 | S1, S2, S3, S7 | writer, after T1 and T2 | `feat(api): drain the queue through the claim` — done, `9c43e32` |
| T4 | S1, S2, S7 | writer, after T3 | `feat(api): dispatch on demand and keep one drain in flight` — done, `c1bd98b` |
| T5 | S4, S7 | writer, after T2 and T4 | `feat(api): send through SES and record its events` — closed: four slices (`7923f3d`, `3d0ef99`, `abcadcb`, `53e52d9`) plus the corrections `4138071`, `a183def`, `7287fa7`, `b4d005f`, `c66df9b` |
| T5b | S4, S7 | writer, after T5 | `fix(api): pin the signing certificate and stop losing events` — done, `4138071` |
| T5c | S4, S7 | writer, after T5 | `fix(api): make the SES transport reach SES` — done, `7287fa7` |
| T5d | S1, S3, S7 | writer, after T5 | `fix(api): close each row as soon as it is sent` — done, `a183def`, plus the sizing `b4d005f` |
| T6 | S5, S6 | writer, after T4 | `feat(email): one template per kind, policy per kind` — done: `ed803e3` (package) and `55601d5` (API) |
| T7 | S2, S7 | writer, after T4 | `feat(api): purge sent email rows and report queue age` — done, `88b0ec2` |
| T8 | S3, S6, S7 | writer, after T7 | `feat(api): carry the attempt budget on the row and close the shutdown gaps` — done, `61c40a1` |

## Log

L1 (owner, verbatim, 2026-12-09): "Busca en tu memoria lo ultimo del proyecto y
quiero que hablemos de como mejorar lo siguiente: El correo del OTP sale por el
drain, que corre cada minuto por defecto. No me gusta, como hoy se esta
haciendo, que tiene un interval para ejecuta las task. El objectivo es el
siguiente, cuando me llega el correo para enviarle el codigo OTP, se tiene que
guardar en la BD para que luego una task detecte la cantidad de email que tiene
que enviarles el codigo y se lo envie. Me gustaria mejorar el mecanismo para
que detecte los correos que tiene que enviar pero que sea escalable para
multiples usuario no solo pensado para un solo usuario, puede ser por webhook u
otro mecanismo. No implementes, solo analiza cual puede ser la mejor soluciona
y comentamela"

L2 (owner, verbatim, same session): "Estaria bueno empezar a usar la capa
gratuita de (https://www.brevo.com/es/) que me da 300 coreos al dia, esta bien
para empezar, luego cuando se necesite mas envios de correo usamos
(https://developers.cloudflare.com/email-service/) con una subscripcion. No
pencies en postal o plunk, quiero buscar para empezar la alternativa mas
economica"

L3 (owner, verbatim, supersedes L2): "Perdon, ahora que me comentaste todo,
mejor vamos por un solo servicio, SES. Nada de Brevo o Cloudflare"

L4 (owner, verbatim): "No pencemos por el momento lo del sandbox o la region de
SES, quiero que se pience mas las mejoras que va a tener el codigo para que el
envio de correos sea rapido e eficiente"

L5 (owner, verbatim): "Bien, algo que me gustaria y lo comentaste para que lo
tengas en cuenta. Es usar template, una de login otras de tareas, etc. Y me
gustaria que la funcionalidad del envio de coreo no este en cada template para
repetir codigo. Quiero que lo tengas en cunta tambien, y guardes todo en engram
para empezar a implementar mañana"

L6 (owner, verbatim, 2026-12-09): "ok, arrancamos usa ODD"

L7 (analysis, 2026-12-09, evidence in the Specs): the outbox already exists —
`requestOtp` inserts into `email_sending` with `emse_status = 'pending'` and
`drainEmailSending` sends it — so the feature is about dispatch, claiming,
efficiency and templates, not about introducing a queue. The three defects that
matter more than the interval are the per-send transporter (S2), the unlocked
read-then-update (S3) and the two parallel drainers (`startEmailDrainLoop` plus
`scheduledTasks: "*/1 * * * *"` in `apps/api/nitro.config.ts`).

L8 (decisions taken for this feature, reversible behind ports):
- Sending through the **SES API v2** with a keep-alive agent rather than SMTP,
  because `SendEmail` returns the `MessageId` that the events carry in
  `mail.messageId`; the SMTP path stays for development.
- The renderer keeps rendering **in the request** and the row stores the
  rendered `subject`, `html` **and `text`** (today only `subject` and `html`
  are stored, so the text alternative is lost), which keeps the worker free of
  template knowledge (S5).
- Delivery is **at-least-once**: a crash between the provider accepting and the
  row being marked means the sweeper resends. Acceptable for OTP; the harmful
  case — an old code after a new one — is bounded by the TTL and the rate limit.
  Never retry on a provider-side delay; never retry a hard bounce.
- One drain path: the in-process loop wins and the nitro `scheduledTasks` entry
  goes.

L10 (schema decision, 2026-12-09, keeps T2 additive): the queue lifecycle
keeps the existing `emse_status` vocabulary (`pending` → `processing` → `sent` /
`failed`) instead of renaming it, because a rename would break every current
reader in the same commit. The two-phase state lives in two columns:
`emse_status` says where the row is in **our** queue, and a new `emse_delivery`
column carries what the **provider** reported (delivered, delayed, bounced,
complaint). New columns are additive with defaults, so the current drain keeps
compiling and passing until T3 switches it to the claim.

L9 (state of the tree, 2026-12-09): `develop` carries five modified files that
are **not** part of this feature — `packages/contract/src/config/types-contracts.ts`,
`packages/contract/src/index.ts`, `packages/contract/src/project/contracts.ts`,
`packages/contract/src/task/contracts.ts`, `packages/contract/src/time/timer-contracts.ts`
(83 insertions, 81 deletions). Work-unit commits stage explicit paths and must
not sweep them in.

L11 (T1 done, commit `c7a8bcd`): the SMTP adapter resolves its transporter once,
at construction, and exposes `close()`; the port gained an optional
`close?()`. The construction failure (neither `transporter` nor `config`) now
surfaces when the sender is built instead of on the first `send()`, still
mapped to a non-retryable `EmailSendError`. **S2 is half done at process
level**: `composition-root.ts` still rebuilds a sender and a pool on every
tick, and that file belongs to T3.

L12 (T2 done, commit `fed3c20`): migration `012_email_sending_queue` is
additive and idempotent, with a partial index for the claim; the repository
gains `claimBatch`, `markSentBatch`, `markFailedBatch` and
`releaseExpiredLeases`. Three things T3 inherits:
- the claim members are **optional** on `EmailSendingRepository`, because two
  fakes outside the unit implement the port
  (`apps/api/src/application/auth/request-otp.test.ts`,
  `apps/api/src/infrastructure/email/drain-email-sending.test.ts`); the
  exported `EmailSendingClaimRepository` seam lets T3 make them required once
  those fakes are updated;
- `emse_attempts` goes up **at claim time**, so a row whose worker crashed
  counts its attempt;
- `findPending` still filters `emse_status = 'pending'`, so a leased row is
  invisible to the old drain until `releaseExpiredLeases()` runs.

L13 (evidence, 2026-12-09): with
`TEST_DATABASE_URL=postgres://crm:crm@localhost:5432/crm_home_test`,
`cd apps/api && bun test` → 463 pass, 2 skip (Mailpit), 0 fail; `bun run
typecheck` → exit 0. Without that variable 22 integration tests fail, including
the pre-existing ones of migrations 010b, 010c and 011, so the suite needs the
test database.

L14 (migration numbering): `011_projects.ts` reserves "012" for the first task
migration, and T2 took `012_*`; that future migration must now be numbered
`013_*`. The docstring of `011_projects.ts` still says 012 and was left
untouched.

L15 (slice boundary, harness note): `develop` carries 189,638 authored changed
lines in 248 commits since `origin/main`, far past a reviewable slice. Each
work-unit commit here is its own reviewable slice; the delivery shape
(push, PR, chaining) is the owner's decision and nothing in this feature
publishes.

L16 (plan change, 2026-12-09): the old T3 mixed the drain rewrite with the
process wiring, which is too much for one reviewable slice. It is split into
**T3** (the drain consumes the claim, sends with bounded concurrency, marks in
batches and schedules retries) and **T4** (one sender and one pool per
process, kick after commit, a single drain in flight, the transaction in
`requestOtp`, and the removal of the nitro `scheduledTasks` duplicate). The
old T4, T5 and T6 shift to T5, T6 and T7.

L18 (independent verification of T2, 2026-12-09): the verifier ran baseline and
candidate in a scratch clone — candidate `463 pass, 2 skip, 0 fail`, both
typechecks clean — and confirmed the claim's atomicity (10 concurrent claimers,
10 unique rows), the migration's additivity (`emse_status` still `text NOT NULL
DEFAULT 'pending'`, no CHECK) and the index (`EXPLAIN` uses
`idx_email_sending_claim`, no Sort). It also found the lease lifecycle
defective, and those corrections are assigned to **T3**, which owns the
repository and the port:
- **B1**: `markSentBatch` / `markFailedBatch` have no ownership guard, so a
  worker that lost its lease can close a row another worker now holds, and
  `markFailedBatch` can flip an already `sent` row to `failed`. The re-check
  `AND e.emse_status = 'pending'` in the claim is decoration: the CTE's
  `FOR UPDATE SKIP LOCKED` already holds the row lock for the whole statement.
- **B2**: `create()` can write `processing` with no lease, and
  `releaseExpiredLeases` requires `emse_lease_until IS NOT NULL`, so the row is
  stuck for ever.
- **B3**: nothing writes `emse_next_attempt_at`, so a retry policy has no API.
- **A1**: the lease is `NOW() + leaseMs` and `NOW()` is the transaction start,
  so a claim inside a long transaction can commit an already expired lease.
- **A3**: one `providerRef` per batch gives two rows the same provider
  reference.
- **A4** (advisory): `create` and `findPending` now need migration 012, so the
  migration must run before the app. **A5** (advisory): until the old drain is
  replaced, the unlocked `findPending` can hand a row to it that the claim
  worker has just claimed; T4 removes that path.
The verifier also left five regression tests (lease invariants) that run
1 pass / 4 fail against `fed3c20`; T3 adds them and records that RED.

L19 (T3 done, commit `9c43e32`): the drain claims a chunk with a lease, sends
it with bounded concurrency, closes the chunk in batches and loops until
nothing is claimable or a row/time budget is reached; a retryable error
schedules the next attempt with exponential backoff and a row fails only when
`emse_attempts` reaches the cap (default 5). The lease corrections of L18 are
in the same commit, and the five regression tests pass. Full suite `482 pass,
2 skip, 0 fail`; typecheck clean. What the next units inherit:
- `limit` is now the row budget of the **whole** drain (100 per tick, in chunks
  of 20), not the size of one fetch; `composition-root.ts` and
  `tasks/email-sending.ts` keep compiling with the same behaviour.
- The provider reference is per row, but the port `EmailSender.send` still
  returns `void`: the drain declares a local `DrainEmailSender` that may return
  `{ providerRef }`, so T5's SES adapter must return it or widen the port.
- No `013_*` migration was needed — the lease value itself is the ownership
  token — so `013` stays free for the first task migration (L14).
- The default lease (60 s) must outlast the chunk (20 rows / concurrency 5 =
  4 waves): if a send can take more than about 15 s, raise `leaseMs` or lower
  `chunkSize`. There is no lease-renewal API yet.
- The two drains still coexist; T4 removes the cron and adds the kick.

L20 (T4 done, commit `c1bd98b`): `requestOtp` inserts the login and the email
row in one transaction and triggers the drain after the commit without awaiting
it, through a new `EmailDispatchTrigger` port. The composition root builds the
pool and the sender once; `EmailDrainWorker` keeps one drain in flight with a
pending flag (fifty requests in a second produce one or two drains); the
interval is now a sweeper that releases expired leases, recovers what the fast
path missed and fires once at boot. The nitro `scheduledTasks` entry and
`apps/api/tasks/email-sending.ts` are deleted, and the nitro skill no longer
points at that task as its example. Full suite `496 pass, 2 skip, 0 fail`;
typecheck clean. What the next units inherit:
- **The sender is not closed on shutdown.** nitro exposes the runtime `close`
  hook only to a plugin, which was outside T4's surfaces, so
  `CompositionRoot.close()` is exposed and nobody calls it. T5 wires it.
- `EMAIL_DRAIN_LOOP_ENABLED=false` now disables the on-demand dispatch too, not
  only the sweeper: it keeps today's meaning ("this process sends no email"),
  although the name says "loop". Decision: keep the behaviour, do not rename.
- Under `NODE_ENV=test` the whole drain is off (sweeper and fast path), for the
  same database-contention reason as before, so the fast path is not exercised
  end to end in the suite.
- A non-numeric, zero or negative `EMAIL_DRAIN_INTERVAL_MS` now falls back to
  the default; before, zero hammered the database. Pinned by four tests.
- L19's "tasks/email-sending.ts keeps compiling" is superseded: the task had to
  go for a single drain path.

L21 (T5 done, 2026-12-09, four commits): SES sends behind the `EmailSender`
port (`7923f3d`), `recordDeliveryOutcome` writes `emse_delivery` by provider
reference (`3d0ef99`), the signed SNS endpoint receives the events
(`abcadcb`), and the composition root wires SES, mounts `POST /webhooks/ses`
and closes the sender on shutdown through a nitro plugin (`53e52d9`). Each
slice typechecks on its own, verified in temporary worktrees. Full suite
`545 pass, 2 skip, 0 fail`; typecheck clean, now including `apps/api/plugins`.
Risk items 2 and 5 apply, so an independent verification is running. What is
still open:
- **An event can be dropped.** The drain closes a chunk in batches after
  sending it, so a `Delivery` event can arrive before `emse_provider_ref`
  exists; `recordDeliveryOutcome` then matches zero rows and the event is
  marked as seen. **T5b** closes this.
- The dedupe is in memory: after a restart one duplicate is re-processed, and
  the UPDATE is idempotent, so it is harmless.
- The drain's local `DrainEmailSender` seam could not be deleted (it lives in
  T3's file); the port expresses the provider reference and the composition
  root no longer imports the seam.
- Pre-existing, not from this feature: `bun run build` produces a server that
  fails at runtime with `Cannot find module '../data/patch.json'`
  (css-tree/marked packaging), reproduced on a pristine `HEAD` tree.
- Not done, and it needs the owner: a real SES identity, the SNS topic with its
  HTTPS subscription pointing at the public endpoint, and the deployment
  environment (`SES_FROM_EMAIL`, `AWS_REGION`, `SES_CONFIGURATION_SET`,
  `SES_EVENTS_TOPIC_ARN`).

L22 (independent verification of T5, 2026-12-09): **T5 must not be closed.**
The suite is green (545 pass) and the typecheck is clean, but two blockers make
the feature unusable and remove the endpoint's only guard:
- **B1**: `createDefaultClient` builds `new Agent()` from `node:http` and passes
  it as `httpsAgent`; `https.request` rejects it with `Protocol "https:" not
  supported. Expected "http:"`, reproduced under bun and node. **No email can
  be sent through SES**, and the unit tests inject a client double, so nothing
  caught it. → **T5c**.
- **B2**: `isAmazonHttpsUrl` accepts any `*.amazonaws.com` host, so a signing
  certificate hosted on an attacker-owned S3 bucket is fetched and trusted and
  a forged envelope verifies. Compounded by `SES_EVENTS_TOPIC_ARN` being
  optional, which accepts any AWS-signed topic. → **T5b**.
Advisories: the status fallback treats only `>= 500` as retryable, so a 429 or
408 with an unrecognized name drops the OTP (T5c); the provider reference is
written only when the whole chunk closes, so the event race is the normal path
and a chunk can outlive its lease and be resent (T5d); the certificate fetch
follows redirects, has no timeout or size limit and an unbounded cache, and
`Subject` is tested for truthiness instead of presence (T5b); `emse_text` is
never written, so the text alternative decided in L8 does not exist (T6); the
console sender logs `to`, `subject` and `body`, which predates this feature;
`getProcessRoot()` opens a pool at import time and the plugin ignores the
uninstall it returns (later cleanup).

L23 (T5b done, commit `4138071`): the signing certificate host is pinned to
`sns.<region>.amazonaws.com` over HTTPS, with no credentials in the URL and no
port other than 443; an unmatched event answers 503 and is **not** marked as
seen, so SNS retries it; the endpoint is not mounted without
`SES_EVENTS_TOPIC_ARN`; the certificate fetch no longer follows redirects and
has a timeout, a size cap and a bounded cache; `Subject` is signed by presence.
Verified in isolation (temporary worktree at `HEAD` plus this unit's files):
typecheck exit 0, `73 pass, 0 fail` over the webhooks, the composition root and
the repository integration suite. Until **T5d** lands, an event can still 503
while the chunk is being sent, and it depends on SNS's retry backoff to land;
with T5d that window shrinks to seconds. A 503 also means SNS keeps retrying an
event whose row never gets a provider reference, which is the intended
trade-off and worth watching once a real topic exists.

L24 (the corrections of T5, 2026-12-09): all four landed and the full suite is
green — `567 pass, 2 skip, 0 fail`, typecheck exit 0.
- **T5d** (`a183def`): each row is closed in the continuation of its own send,
  so the gap between a send finishing and its close is one repository round
  trip instead of the whole chunk. Verified in isolation (`64 pass`).
- **T5c** (`7287fa7`): one agent per protocol, plus a transport suite that
  drives a **real** `SESv2Client` against a local TLS server — the test that was
  missing when B1 slipped through — and 408/429 as retryable.
- **Sizing** (`b4d005f`): the default chunk is ten rows and the default lease
  120 s, so the worst case of a chunk stays four times under the lease, and a
  test pins that relationship. Two drain tests that encoded the old defaults
  were moved with them.
What still stands: `emse_text` is never written, so the text alternative decided
in L8 does not exist (**T6**); the console sender logs `to`, `subject` and
`body`, which predates this feature; `getProcessRoot()` opens a pool at import
time and the plugin ignores the uninstall it returns (**T7**); the dedupe is in
memory; a real SES identity, the SNS topic with its subscription and the
deployment environment are the owner's. An independent verification of these
corrections is running before T5 is closed.

L25 (**T5 closed**, 2026-12-09): the independent verification of the corrections
(`4138071`, `a183def`, `7287fa7`, `b4d005f`) returns "T5 can be closed". It
reproduced, against the candidate and against the baseline, that the transport
reaches SES over real TLS, that the certificate pin holds against userinfo, a
lookalike host, a subdomain of a subdomain, a non-443 port, plain HTTP, a
trailing dot and punycode, that a forged envelope answers 403 and changes
nothing in the base, that an unmatched event answers 503 and is recorded once on
retry, that the endpoint is not mounted without the topic, and that the per-row
close carries the lease and its own provider reference. The retry, backoff and
attempt-cap policy is byte-identical to the baseline. Two advisories were closed
in `c66df9b`: the bypass matrix is now in the repository, and the lease invariant
derives its worst case from the adapter's own timeout defaults instead of a
hand-written number. What remains is advisory and recorded: the `SubscribeURL`
fetch has no timeout and follows redirects (low risk, inside a verified
envelope), and a 503 for a row that never gets a provider reference retries
until SNS's policy ends.

L26 (T6 done, 2026-12-09, two commits): `packages/email` exposes a registry of
pure renderers keyed by kind with one shared layout, the OTP template moved into
it with its HTML byte-identical (the snapshot did not move) and a tasks template
next to it (`ed803e3`); the renderer port became a lookup by kind that fails
loudly on an unknown kind, a policy table per kind is applied when the row is
enqueued, a generic `EnqueueEmail` is what `RequestOtp` calls inside its
transaction, and the row finally carries the plain-text alternative, which the
drain hands to the sender (`55601d5`). Full suite `591 pass, 2 skip, 0 fail`;
typecheck clean; the package builds and its 11 tests pass; the first commit was
verified in isolation (the API typechecks with the new package and the old
adapter). Three things the document got wrong or left open:
- **The per-kind attempt budget is declared but not enforced.** The row has no
  field and the table no column, and enforcing it in the worker would make the
  worker learn kinds, which S6 forbids. It needs a column plus a port field, or
  an explicit decision. **T7**.
- **A generic enqueue is not free of the login.** `emse_login_id` is `NOT NULL`
  with an FK to `login`, so `EnqueueEmail` takes a `loginId` and a kind that is
  not tied to a login (tasks) cannot be enqueued yet. No caller needs it today,
  so the schema decision waits.
- **L8's text alternative was a decision, not a fact.** `emse_text` existed and
  nothing wrote it; it is written now and the sender receives a real
  `text/plain` part.
The tasks template is registered and tested but never sent: no endpoint, no
notification feature, nothing enqueues kind `tasks`. `packages/email/dist` is
gitignored, so it must be rebuilt before `apps/api` runs, and the hand-written
`dist/index.d.ts` (`scripts/write-types.ts`) must stay in sync with the
exports.

L27 (T7 done, commit `88b0ec2`): a retention pass runs from the sweeper, the only
periodic path left. The content of a terminal row is cleared after one hour (six
times the life of a code) and the row is deleted after thirty days (so a late
delivery event still finds it); only `sent` and `failed` rows are ever touched
and the delete is a single statement, so a row the pass did not select can never
be deleted. The sweeper logs the age of the oldest claimable row plus the
pending, processing and failed counters, and `GET /health` carries the last
sweep's numbers; no recipient, subject or body appears in either. Full suite
`613 pass, 2 skip, 0 fail`, typecheck clean, and the module boots with the drain
enabled. The unit also fixed a boot defect it introduced: the module-level
process root ran before the new constants were initialised, so the app would not
have started with the drain on, which the suite cannot see because it runs with
the drain off. Two decisions it left, both recorded and neither blocking: the
purge does not run in a process with `EMAIL_DRAIN_LOOP_ENABLED=false` (the
sweeper is where it lives), and `/health` serves the last sweep's snapshot
instead of querying, because the health route answers 200 even with the database
down and the pool has no connect timeout.

**T8 takes migration `013_*`** for the per-kind attempt budget, so the first
task migration that `011_projects.ts` reserved becomes `014_*` (L14).

L28 (T8 done, commit `61c40a1`): the per-kind attempt budget travels on the row.
Migration `013_email_sending_max_attempts` adds `emse_max_attempts` (integer, not
null, default 5), the port gains the field, the enqueue writes the policy's
budget and the drain uses the budget of the row it claimed, with the global cap
as the fallback. **The budget counts attempts, the same thing the global cap
counts**: a row with a budget of two is sent twice and then fails, which is what
the pinned global semantics already did, so the default of five keeps today's
behaviour exactly. Importing the composition root no longer opens a pool (the
handler arms the root on the first request, the plugin at boot, so the sweeper
still fires once at boot), the plugin keeps its uninstall handle, and shutdown
races the close against a five-second timeout before exiting. Full suite
`628 pass, 2 skip, 0 fail`, typecheck clean, boot check green. Two notes for the
next reader: nothing but plugin files may live in `apps/api/plugins/`, because
nitro treats every `.ts` there as a plugin and a test file broke the build; and
the docstring of `011_projects.ts` no longer points at a taken migration number.

L29 (native review of the whole feature, 2026-12-09, **terminal stop**): with
`reviewDue: true` for the range `85a51fc..HEAD` (57 paths, 8946 changed lines),
`review.start` stopped in preflight with `lens_context_budget_exceeded`: the
candidate's reviewer evidence exceeds the native context budget, so **no review
authority was created** and retrying this exact candidate cannot succeed. The
provider's continuation is to review the change as smaller candidates, each
under the budget, and its own instruction is to check out the smaller commit and
refresh the transition from there. Inspecting `3d0ef99..HEAD` instead of a single
commit does not reduce the scope (the projection diffs against `HEAD`: 43 paths),
so no second lineage was started. Nothing was approved, nothing was burned, and
the working tree was not moved. The lineage `review-9b4a85467c8be8bd` (range of
T2) is still open in `reviewing` with four uncollected slots. The high-risk units
of this feature (T2, T5 and its corrections) were verified by an independent
verifier, which is the check the risk requires; the native review remains an
outside view that could not be produced here.

L30 (second candidate, 2026-12-09, same terminal stop): the accumulated
`develop` against `origin/main` (~200 paths: this feature plus the PRD-v5
foundations, the antislop audit and the generated `graphify-out`) also stopped in
preflight with `lens_context_budget_exceeded`. No authority was created either.
Both candidates are terminal for this reason code: the only continuation the
provider offers is a chained sequence of smaller candidates with the smaller
commit checked out, which moves the working tree and is therefore the owner's
decision.

L17 (native review, 2026-12-09, not completed): `gentle_review assess` on
`c7a8bcd..fed3c20` returned high risk (executable change plus the concurrency
escalation), so `reviewDue` is true. The lineage `review-9b4a85467c8be8bd` was
started (tier medium, four lenses: risk, resilience, readability,
reliability) and is in state `reviewing` with four uncollected reviewer slots.
The group forecast came back (`pi_host_relay`, 4 model runs) and was relayed,
but every acknowledged submission was refused with
`capture-group-rejected` / `collectBindings must be the complete distinct
current reviewer group in exact provider order`, and a single-slot capture was
refused with a canonical binding-hash mismatch
(`received_sha256: sha256:ad94e9c4…` against the four current hashes). The
cause is on the caller side: the submitted binding does not reproduce the
provider's canonical bytes. **Nothing was approved, nothing was burned, and
the lineage stays open**; a later session can resume it from a fresh STATUS,
which keeps reoffering the same four bindings. This does not authorize
delivery, and the independent verification of T2 (the check the risk requires)
is a separate, still-running task.
