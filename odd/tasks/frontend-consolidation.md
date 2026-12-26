# frontend-consolidation

Consolidate the three frontends into one: delete `apps/web` (octane, frozen) and
`apps/web-v2` (Vue SPA), rename `apps/web-v3` (Nuxt, the live app) to `apps/web`,
then point graphify, the Makefile and the rest of the live tooling at it only.

## Specs

- **S1** — Delete the frontend `apps/web` (the octane/tsrx app) and `apps/web-v2`
  (the Vue SPA) from the repository, including their workspace registration.
- **S2** — Rename `apps/web-v3` to `apps/web`, and its package name
  `@crm/web-v3` to `@crm/web`. The rename happens after S1 so the package name
  does not collide.
- **S3** — The renamed app keeps dev port **5175** (user decision). Ports 5173
  and 5174 belonged to the deleted apps and are removed wherever they are
  configured as live frontend origins.
- **S4** — Delete `packages/types` (`@crm/types`): `apps/web` (octane) was its
  only consumer (user decision).
- **S5** — Delete `packages/contract/src/schedule/web-v2-shapes.ts` and remove
  its re-export from `packages/contract/src/schedule/index.ts` (user decision).
  Nothing outside the deleted `apps/web-v2` consumed those camelCase shapes.
- **S6** — Update graphify so it indexes only the new `apps/web`. Graphify has
  no include/exclude config file; the corpus is "everything root `.gitignore`
  does not exclude", so correctness here means the generated artefacts under
  `graphify-out/` are regenerated with `graphify update .` and contain no
  `apps/web-v2` / `apps/web-v3` paths or `@crm/web-v2` / `@crm/web-v3` labels.
  The stray tracked `apps/graphify-out/` cache copy is removed.
- **S7** — Update the Makefile: the dev target runs the API (`:3000`) plus the
  single `@crm/web` (`:5175`); no target or filter names a deleted app.
- **S8** — Update the live tooling and docs that name the deleted apps:
  root `package.json`, `.github/workflows/ci.yml`, `tools/free-dev-ports.sh`,
  `README.md`, `AGENTS.md`, and the code comments in `apps/api` and
  `packages/contract`. Historical records (`odd/`, `openspec/`, `docs/PRD-*`,
  `openwiki/`) are left untouched (user decision).
- **S9** — After the change, `bun install`, `bun run build`, `bun run typecheck`,
  `bun run lint` and `bun run test` pass over the surviving packages, and the
  API CORS regression test reflects the single surviving origin.

## Tasks

| ID | Specs | Route | Commit |
| --- | --- | --- | --- |
| T1 | S1, S4 | inline — delete `apps/web`, `apps/web-v2`, `packages/types`; clean root `package.json` workspaces/scripts | `a3fd249` |
| T2 | S2, S3 | inline — `git mv apps/web-v3 apps/web`, rename the package, fix self-references | `a3fd249` |
| T3 | S5 | inline — drop `web-v2-shapes.ts` and its barrel export | `a3fd249` |
| T4 | S3, S8 | inline — `apps/api`: CORS allowlist, comments, `router.test.ts` | `92feef8` |
| T5 | S7 | inline — Makefile + `tools/free-dev-ports.sh` | `6df1dd8` |
| T6 | S8, S9 | inline — `.github/workflows/ci.yml` | `6df1dd8` |
| T7 | S8 | inline — `README.md`, `AGENTS.md` | `6b67f12` |
| T8 | S6 | inline — regenerate graphify, drop `apps/graphify-out/` | `f12c9aa` |
| T9 | S9 | inline — `bun install` + build/typecheck/lint/test over the survivors | — |
| T10 | S1..S9 | independent verifier (`gentle-ai-verify`) | — |
| T11 | S8, S9 | worker — `tsrx-tsc` blocker, dangling comments, live skills/briefs | `6df1dd8`, `6b67f12` |
| T12 | S3 | **blocked on the user** — `.env.example` | — |
| T13 | S9 | inline — re-verify and commit the work units | this document |
| T14 | S8, S9 | inline — workspace-consistency probe owned by the root, wired into CI | `6df1dd8` |

## Verified outcome

All with `--force`; a plain turbo run replays a stale cache and was what hid the
`@crm/email` blocker in the first place.

| Check | Result |
| --- | --- |
| `bun run build --force` | 3/3 |
| `bun run typecheck --force` | 5/5 (`@crm/email` 127 -> 0) |
| `bun run lint --force` | 3/3 |
| `bun run test --force` (contract, email, web) | 25 + 4 + 193 pass, 0 fail |
| `bun run test:workspace` | 7/7 |
| `apps/api` unit tests | 298 pass, 0 fail |
| `bun install --frozen-lockfile --dry-run` | exit 0 |

Not run here: the API integration suite (needs Postgres) and Playwright. CI
owns both.

Slice boundary: the branch is far past the ~400-line review slice, but almost
all of it is deletion and regenerated graph output. The reviewable authored
work is `6df1dd8` (toolchain) and `92feef8` (CORS); `a3fd249` is delete plus
rename, `f12c9aa` is generated.

Risk: item 5 (delivery or environment) — workspace layout, CI filters, Makefile
targets and a dependency pin. Escalated to native assess, which returned a high
tier with review due.

## Open debt

**`.env.example` keeps the retired frontends' ports.** It still carries
`WEB_PORT=5173`, the `web-v2 coexistence` section and `WEB_V2_PORT=5174`, so S3
is satisfied in the API, the CI and the Makefile but not in the env template.
The user edited the file, then decided (this session) to leave it uncommitted.

Why no agent can close it: the runtime safety policy blocks every command that
names a `.env*` path — `read`, `grep` and even `git add`. It is a harness guard,
not a `gitignore` rule (`.env.example` is tracked, and `.gitignore` only lists
`.env`, `.env.local`, `.env.test`) and not something the `gentle-ai` CLI
exposes. Closing it needs a human terminal outside the agent, or renaming the
file to `env.example` so it stops matching the pattern (which would also mean
updating the `cp .env.example .env` line in `README.md`).

**The native review never ran.** Receipt-driven development was on and the
candidate assessed as high risk (agent escalation, item 5, applied; `reviewDue`
true), but START is blocked by the filesystem:
`candidate-owner-parent-chmod-ineffective` — this clone lives on a `fuseblk`
(NTFS) mount that does not honour POSIX permission changes, so the immutable
candidate views cannot be materialised. No lineage was created
(`lineage_created: false`); the cause is the filesystem, not the candidate, so
retrying the same call reproduces it. What the change did get instead: a RED
then GREEN cycle on the CORS rule, an independent verifier (which is what caught
the `@crm/email` blocker), and the full suite green against a real Postgres
(364 pass / 0 fail). Resolving it needs the Git common directory on a filesystem
with POSIX metadata.

**Unrelated findings, left alone:** `apps/web/package.json` declares
`@zag-js/*` and `@tanstack/vue-query` that no module imports;
`apps/api/package.json` declares `@orpc/server` and `@octanejs/xstate` that
`src/` never uses; `PRODUCT.md` Brand Commitments names Poppins while the app
ships `@fontsource/roboto`.

## Log

**L1** (original request, verbatim):

> Bien, usando odd eliminemos el frontend web y web-v2 y el web-v3 renombralo a web. Una vez hecho eso, modifica el graphify, makefile, para que solo tome el nuevo web

**L2** — User decisions (structured questionnaire, this session):
1. Dev port of the new `apps/web`: **stays 5175**.
2. `packages/types` (`@crm/types`): **delete it too**.
3. `packages/contract/src/schedule/web-v2-shapes.ts`: **delete and clean the barrel**.
4. Documentation: **live docs only** — `odd/`, `openspec/`, `docs/PRD-*` and
   `openwiki/` stay as historical record.

**L3** — Exploration evidence (read-only explorer, this session):
- Root `package.json` `resolutions` (the 9 `@vue/*` pins at `3.5.44`) are **not**
  web-v2-only: `apps/web-v3` also pins `vue@3.5.44` and Nuxt pulls loose
  `^3.5.13` ranges. The pins stay.
- `package.json` workspaces line `"apps/web-v2"` is redundant with `"apps/*"`.
- `web-v2-shapes.ts` has exactly one importer: the barrel
  `packages/contract/src/schedule/index.ts`. The only consumer of its camelCase
  shapes was `apps/web-v2/src/domain/schedule/ports.ts`.
- `packages/types` is imported only from `apps/web` (octane), 12 files.
- `apps/web-v3` has only 6 self-references to its own name, and no absolute path
  assumptions — every config path is relative, so the directory rename is safe.
- `apps/api/src/http/composition-root.ts:159` hardcodes the three-port CORS
  allowlist; `apps/api/src/http/router.test.ts` asserts it.
- `apps/api/src/http/orpc-bridge.ts:209` points at a file inside the deleted
  octane app.
**L4** — Independent verification (`gentle-ai-verify`, this session): 6/9 PASS
(S1, S2, S4, S5, S6, S7). Three real defects the inline work missed:
1. **S9 blocker.** `bun run typecheck` reported 5/5 green, but every task was a
   turbo **cache hit**. With `--force`, `@crm/email` exits **127**:
   `tsrx-tsc: command not found`. Its `typecheck` script needs
   `@tsrx/typescript-plugin`, which was declared only by the deleted octane app
   and reached `packages/email` through bun hoisting. CI (clean
   `--frozen-lockfile` install) would have gone red. Lesson: always verify this
   class of change with `--force`.
2. **S8.** Live docs still naming the deleted apps: `.agents/skills/{orpc,zag}`,
   `.pi/skills/*`, `.impeccable/surface-briefs/*`, `PRODUCT.md`, `DESIGN.md`,
   `packages/contract/src/*/contracts.ts` headers (`@crm/types`),
   `apps/api/src/http/auth/auth-routes.ts:26`. Worse than stale prose: several
   point at `apps/web/src/**`, a path that now resolves to a *different* app.
3. **S3.** `.env.example:9,14,15` still carry `WEB_PORT=5173`, the
   `web-v2 coexistence` section and `WEB_V2_PORT=5174`.

**L5** — `.env.example` is **blocked**: the runtime safety guard refuses `read`
and `grep` on `.env*` regardless of the user's conversational authorization, so
the agent cannot edit it. Handed to the user with the exact lines (T12). Until
the user applies it, S3 is satisfied in code and CI but not in the env template.

**L6** — Exploration evidence (read-only explorer, this session):
- Graphify: no config file, no installed git hook. State sidecar is
  `graphify-out/.graphify_build_state.json` (`excludes: []`, `gitignore: true`),
  and its `scan_root` records a stale absolute path
  (`/run/media/enri/DISCO DURO/crm-home/crm`) vs the current repo root.
