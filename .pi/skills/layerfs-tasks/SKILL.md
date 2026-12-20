---
name: layerfs-tasks
description: "Trigger: layerfs, ./lf, fork, land, ship, sandbox, branch, parallel agents, subagentes en paralelo, conflict, conflicto, merge conflict, no pisarse. Launch delegated tasks on isolated LayerFS branches so parallel agents never collide, land the results back into the repo folder, and hand conflicts to a resolver agent."
license: Apache-2.0
metadata:
  author: "enri"
  version: "1.1"
---

# LayerFS tasks

## Activation Contract

Activate when delegating work to more than one agent at a time, when the user asks
to develop in LayerFS, or when `./lf land` reports a `Conflict`. Every agent works
on its own LayerFS branch inside a sandbox; the repo folder is written only at
`land` time. One branch per task, disjoint write surfaces, and a single resolver
agent when two branches touch the same file.

The interface is the repo wrapper `./lf` (repo-root symlink to `tools/layerfs/lf`);
it applies `lf.env`, re-execs under `sudo -E`, and passes unknown commands straight
to the LayerFS CLI. Helpers: `fork`, `run`, `ship`, `land`, `status`, `sync`,
`smoke`, `init`. Everything else (`fs read`, `fs write`, `fs edit`, `fs apply`,
`fs rm`, `fs mkdir`, `fs diff_files`, `branch merge`, `branch diff_branches`,
`help`, …) is passthrough. Run `./lf help <family> <call>` when a flag is in doubt
— it is authoritative.

## The engine on this machine (measured 2026-12-20)

Sandboxes run on **plain `dockerd` on `/var/run/docker.sock`**: server 29.10.1,
ApiVersion 1.57, MinAPIVersion 1.40. LayerFS 1.x pins the API path to `/v1.54`
with no negotiation, which is inside that range.

**Kiri is out.** Kiri 0.3.1 and 0.3.3 both answer the exec upgrade
(`POST /v1.54/exec/{id}/start`) with `Content-Type: application/vnd.docker.raw-stream`,
while LayerFS 1.x requires `application/vnd.docker.multiplexed-stream`
(`engine/crates/layerfs-sandbox/src/backend/docker/http.rs:512-523`) and aborts with
`Protocol("Engine upgrade framing")`. The literal is compiled into `/usr/bin/kiri`,
so no setting and no version bump of Kiri fixes it. That incompatibility is why
the engine moved; do not retry Kiri for `lf run`.

**CLI-context trap.** The `docker` CLI's default context on this machine points at
Kiri (`docker context ls` → `kiri *` on `/run/kiri/docker.sock`), so a bare
`docker version` describes the wrong engine (it answers "Server: Kiri, engine
27.5.1"). Always address the real engine explicitly:

```bash
docker -H unix:///var/run/docker.sock version        # 29.10.1, API 1.57, min 1.40
docker -H unix:///var/run/docker.sock image inspect layerfs-crm-runtime:latest --format '{{.Id}}'
docker -H unix:///var/run/docker.sock volume inspect layerfs-crm-home
```

**Image digests are engine-local.** The same `layerfs-crm-runtime:latest` is
`sha256:1254f3967197…` in Docker (what `LAYERFS_IMAGE` carries) and
`sha256:db09ff1d…` in Kiri; the other engine's digest 404s. If you change engines,
re-read the digest — never copy one across.

The Store is the Docker volume `layerfs-crm-home` (Driver local, Scope local,
Options null) at `/var/lib/docker/volumes/layerfs-crm-home/_data/global/store.sqlite`
(root:root 0600, ~337 MB). Inside the sandbox the image carries its own toolchain:
node 24.21.0, bun 1.4.4, rust 1.85.1, chromium — the host's node 26.8.1 / bun 1.4.5
are not what a `./lf run` sees.

## Prerequisites: sudo (and why it stays)

**The Store cannot leave root on LayerFS 1.x.** Two independent refusals inside
the engine: `sandbox/create.rs:313-320` accepts no `setup.store` other than
`/layerfs-store/global/store.sqlite`, and `plain_volume`
(`container.rs:41-91`) rejects a bind-backed volume because it requires
Driver=local, Scope=local and *empty* `Options`, while a bind always reports them.
So the host path is forced under the Docker data root (`/var/lib/docker` is
`root:root 0710`) and **every** `./lf` call re-execs `sudo -E`. Nobody can move
the Store to a user-owned directory on 1.x; do not spend time trying.

- `timestamp_type=global` in `/etc/sudoers.d/10-timestamp-global`: one `sudo -v`
  ticket obtained anywhere (a terminal, an earlier `./lf` call) also covers an
  agent shell with no TTY until it expires. Check it first with `sudo -n -v`
  (exit 0 = ticket alive). If it is dead, stop and ask the human to run `sudo -v`
  — do **not** burn password attempts (`faillock` is `deny=10`).
- **A NOPASSWD rule for the wrapper must carry `SETENV:`**, because the wrapper
  re-execs with `sudo -E` so the `LAYERFS_*` values from `lf.env` reach the CLI:

  ```
  enri ALL=(root) NOPASSWD: SETENV: /usr/bin/node <repo>/tools/layerfs/lf.mjs *
  enri ALL=(root) NOPASSWD: SETENV: /usr/bin/node <checkout>/api/cli/src/layerfs.js *
  ```

  Without the tag sudo answers `sorry, you are not allowed to preserve the
  environment` and **every passthrough command fails** (`fs read`, `fs write`,
  `branch merge`) while the helpers (`status`, `run`, `land`) appear to work —
  they kept working only because a live credential ticket covered them, and they
  break the moment it expires. That asymmetry is the tell: if helpers work and
  `fs` does not, check the tag before suspecting the commands. sudo resolves
  `node` through its `secure_path` (`/usr/bin/node`), which is the path the rule
  must name.
- In a shell with neither a TTY nor a live ticket, authenticate with askpass:

```bash
export SUDO_ASKPASS="$HOME/.lf-askpass"   # sources $HOME/.env.password, prints $PASSWORD
```

  The wrapper adds `-A` only when `SUDO_ASKPASS` is set. Each Bash tool call is a
  fresh shell: export it in every call that runs `./lf`.
- Never read, print, copy or commit the password file (`.env.password` is
  gitignored). Do not hardcode the credential in a helper — the askpass script
  must read it from the file.
- Never call `sudo ./lf …` by hand: without `-E`, `HOME` becomes `/root` and the
  checkout paths break. The wrapper already handles it.
- If a call blocks on a password prompt, stop and report the missing
  `SUDO_ASKPASS` instead of waiting.

## The loop: one branch per task

```bash
./lf status                          # branches + sandboxes, first thing
./lf sync --dry-run && ./lf sync     # disk → Store main (only when tracked files changed)
./lf fork task-<name>                # free: no file copy; NameTaken if it exists
# … agent works on the branch …      # fs write/edit/apply/rm + run in sandbox
./lf land task-<name> "<message>"    # Store → repo folder (clobber-checked) + publish
```

1. **Sync first.** `sync` enumerates `git ls-files`, so **untracked files never reach
   the Store** — commit `odd/tasks/*.md` and any new doc before syncing, or the
   branch simply will not contain them.
2. **Fork per task.** `./lf fork task-<name> [from-ref]` (default `main`). Answer:
   `{"kind":"Forked","branch":"…","base":"<layer id>","head":null}`. Forks are free;
   never reuse a branch name.
3. **Work only on the branch.** An agent never edits the repo working tree:
   - `./lf fs write <branch> <path> --from <local-file>` (or stdin) — one Commit
   - `./lf fs edit <branch> <path> --old-from <f> --new-from <f>` — exact match replacement
   - `./lf fs apply <branch> --from <json>` — a JSON array of changes, all or none
   - `./lf fs rm|mkdir|cp|mv <branch> <path>…` — one Commit each
   - `./lf fs read <branch> <path>` — read a side; `./lf fs diff_files <lref> <lpath> <rref> <rpath>`
   - `./lf run <branch> "<cmd>" "<message>"` — sandbox exec (node_modules included) + commit
   - Paths are absolute inside the tree: `/apps/web/…`, not `apps/web/…`.
4. **`./lf run` takes a Branch, never `main`.** Measured: `./lf run main "<cmd>"`
   exits 125 with `NoSuchBranch: Branch main does not exist`. Fork first, then run
   on the branch. A trivial command takes **0.44–0.73 s** wall (`node -v && bun -v
   && pwd` returned exit 0 in 0.726 s; `/workspaces/1`). Output is
   `{"exec":{"exitCode","stdout","stderr"}}` followed by
   `{"committed":{…}}`; the wrapper exits with the command's exitCode, and
   `committed.kind` is `UpToDate` when the command wrote nothing. Anything the
   command leaves behind is committed — a plain `git status` inside a `run`
   produced a commit (it rewrites `.git/index`), so keep read-only checks read-only.
5. **Land.** `./lf land <branch> [message]` merges `main`+branch into a fresh release
   (`<branch>-release-<base36 time>`), walks the whole `main`→release delta, writes
   the text delta into the repo folder with clobber protection, publishes and advances
   `main`. Read its report: `{merged:{kind,release}}`, `{published:{…}}`, `landed`,
   `removed`, `skipped: []`, `binaries: []`.
   - `skipped`: gitignored paths, metadata-only changes, and files whose disk copy no
     longer matches `main` — **local edits are never overwritten**, by design.
   - `binaries`: changed in the Store but text-only readback failed → land those few
     files by hand and say which.
   - Then `git status && git diff` in the repo folder and commit as usual: git stays
     the source of truth and the Store is not a backup (`synchronous=OFF`).
6. **`./lf ship <branch>`** merges `main`+branch into `<branch>-release` and publishes
   it **into the Store only** — it never reads or writes the repo folder, so it skips
   the whole per-path disk pass. Use it when only the Store needs the change (a
   Store-only fix, a branch meant to be forked from, a dependency refresh).

**`land` is slow on big deltas.** Measured: `land` on a dependency refresh took
**2m48s**, because it walks every changed path of the delta and runs one
`git check-ignore` per path before skipping it as gitignored. Use `ship` when the
change must not reach the disk (dependencies, build output, anything gitignored).

Land branches **one at a time**: `land` advances `main` and writes the folder.

## Dependencies (`node_modules`) — never via `sync`, once in `main`

`sync` enumerates `git ls-files`, so `node_modules` can **never** arrive that way.
The Store's copy is whatever `init` captured; when it went stale (web-v3 era) every
web test failed 43/43 with `no tests` and
`[TSCONFIG_ERROR] Failed to load tsconfig '.nuxt/tsconfig.json'`.

- **When a fork needs new or refreshed dependencies, install them inside the
  sandbox on a dedicated fork, then get them into `main` once — not per branch:**
  ```bash
  ./lf fork task-deps-<x>
  ./lf run task-deps-<x> "bun install && bunx nuxt prepare" "deps: refresh node_modules"
  ./lf ship task-deps-<x> "deps: refresh node_modules"   # ship, not land: 2m48s + gitignored
  ```
  Then fork (or re-fork) the task branches from the new `main`.
- Verify from inside a sandbox, not on disk: `./lf run <branch> "test -f
  apps/web/.nuxt/tsconfig.json && echo ok" "<msg>"`.
- After the refresh the web unit suite runs inside a sandbox: 51 files, 449 tests,
  matching disk.

## Ownership rules

- One branch per agent. Give each writer disjoint repo-relative edit surfaces; two
  writers on the same file is a routing defect, not a race to resolve later.
- A conflict is refused whole: nothing is created, both branches are unchanged, no
  conflict markers are written anywhere, and the disk is untouched.
- Never publish a stale branch by hand; `land`/`ship` merge `main` first for you.

## Conflict resolution (resolver agent)

Measured on a real content conflict (`probe-conflict-a` landed, then
`probe-conflict-b` landed on the same lines of `/tools/layerfs/CONFLICT-PROBE.md`).

`./lf land` exits **125** and prints the refusal to **stdout** (stderr stays empty),
pretty-printed:

```json
{
  "code": "Conflict",
  "message": "Conflict: main + probe-conflict-b conflict in 1 file(s); nothing was created",
  "detail": {
    "sources": [
      { "ref": "main", "node": "327cd4b4b4484953eb1f8000c38a006f5953bbc86864781696ddc3cae558554f20" },
      { "ref": "probe-conflict-b", "node": "12a69518e6004f1b158412f4fee71b0acf23286d2cd991055674bd5265427d7eeb" }
    ],
    "mergeBase": "32445e79ed091cbd4848329d86345e966afc83f0b8cb7d04f2ca8443a3b41d6f70",
    "conflicts": [
      {
        "path": "/tools/layerfs/CONFLICT-PROBE.md",
        "kind": "content",
        "blocks": 1,
        "hunksOmitted": false,
        "hunks": [
          { "line": 4, "ours": ["owner: probe-a", "result: branch A says correct"],
            "theirs": ["owner: probe-b", "result: branch B says wrong"] }
        ]
      }
    ],
    "lww": [], "conflictsTruncated": false, "lwwTruncated": false,
    "units": [], "unitsTruncated": false
  }
}
```

`message` carries the `Conflict: ` prefix; `detail` carries `sources`,
`mergeBase`, `conflicts`, `lww`, `units` and the three `…Truncated` flags.
`mergeBase` is a layer id and works directly as a ref.

Delegate one `gentle-ai-worker` resolver per conflicted branch, handing it that JSON
verbatim plus the two sides. Read-only on the repo folder; it writes only on LayerFS
forks. Per conflicted path it picks exactly one route and reports why:

1. **Fix it** (source code) — measured working end to end:

   ```bash
   MB=<mergeBase from the refusal>
   ./lf fs read main <path>                     # ours
   ./lf fs read <branch> <path>                 # theirs
   ./lf fs diff_files "$MB" <path> main <path>  # hunks: {"op":"-|+","text":…}
   # compose the combined file into $COMBINED, then:
   ./lf fork res-main-<x>                       # off main
   ./lf fork res-b-<x> <branch>                 # off the conflicted branch's head
   ./lf fs write res-main-<x> <path> --from "$COMBINED"
   ./lf fs write res-b-<x> <path> --from "$COMBINED"
   ./lf branch merge res-main-<x> res-b-<x> res-merge-<x> -m "resolve <path>"
   # → {"kind":"Merged","fastForward":false,…,"conflicts":[],"lww":[]} exit 0
   ./lf land res-merge-<x> "resolve <path>"
   ```

   Write the **same** file on both forks: the SDK documents that a combined file
   written on only one side can still overlap the other side's diff hunk and conflict
   again on the same lines. `branch merge <a> <b> <name>` creates a new branch and
   exits 0 with `conflicts: []` when it is clean; the resolution reaches `main` only
   when you `land` (or `ship`) that merged branch. (add/add: the merge base has no
   file, read both branches directly.)
2. **Rule it with `/.lww`** — regenerable files only (lockfiles, `dist/`, `.nuxt/`,
   `.turbo/`, vitest json). **Never source code.** The rule is read from the merge's
   `a` side, which for `land` is `main`: write `/.lww` (or append the path to it) on
   `main`'s side, one pattern per line, then merge again. Measured: `branch.merge`
   exits 0 and reports each decision as
   `"lww": [{"path":"<path>","kept":"theirs","deleted":false,"rule":"<path as written>"}]`;
   `kept` is whichever side had the newer modification time, on a tie `ours`.
3. **No overwrite option** — `branch.merge` has no `force`: copy the chosen side's
   files over the other branch (`./lf fs write <a> <path>` from the other side), or
   skip the merge and publish the side you want.

Then re-run `./lf land <the-fixed-branch>`; `land` mints a unique release name per
run, so re-landing is idempotent and safe to retry.

## Orchestrating a batch: fork, launch, land, resolve

This is the part that turns the loop above into "launch the tasks, come back with
the work merged". Measured end to end on a 7-task batch (2026-12-20).

### 0. Choose the batch — the parent decides, never the human

When the human hands over several tasks (a backlog, a task table, "the rest"), the
parent partitions them into **waves** and launches each wave. Do not ask the human
which tasks go together: the partition follows from the declared edit surfaces and
from what each task's result is used by. State the partition and the reason in one
line each, then launch.

Four rules, applied in order to the set of candidate tasks:

1. **Dependency goes to a later wave.** If task B only makes sense once task A has
   created a structure (B reads the new component, filters the new rail, documents
   the new screen), B is not in A's wave — even when they share no file. File
   overlap is a conflict; a dependency is an order.
2. **Restructure before additive.** A task that reshapes a file (renames across it,
   moves a component, replaces a pattern everywhere) goes in an earlier wave than
   one that only adds to the same file. If they must share a wave, the additive one
   is told in its prompt to keep the change additive and small.
3. **Two writers per shared file, maximum.** Count how many tasks in the wave
   declare the same path. Above two, move the surplus to the next wave: a two-way
   conflict is a few hunks to compose, a four-way one is a rewrite.
4. **Test files are never shared.** Two writers may not declare the same test file
   (the runtime refuses it, and it would be a conflict in the most annoying place).
   The second task extends the file after the first lands.

Everything else runs in parallel. **Overlap is not a reason to serialize** — the
resolver below is the safety net, and a conflict at `land` is cheaper than an idle
wave. A task that touches only documentation depends on nothing and can ride in any
wave. When a task's own text already names an ordering (its spec says it comes
after another), that is rule 1 and needs no judgement.

A batch of ~7 writers is comfortable on this machine; past that, land in groups so
the repo folder is checked between them.

### 1. Prepare: look, then sync

```bash
git status --short            # FIRST. Never sync before looking.
./lf sync                     # disk -> Store main; enumerates git ls-files
./lf fork task-<n1> ; ./lf fork task-<n2> ; ...   # forks are free
```

**`sync` publishes whatever the working tree holds, committed or not.** Syncing a
tree with half a worker's edits in it puts that half-work into `main`, and every
branch forked afterwards starts from it. This happened: a dead worker had left
partial edits, the sync baked them in, and the fork had to be discarded and made
again from a clean `main`. If the tree is dirty, commit or stash first.

**Untracked files never reach the Store** (`sync` enumerates `git ls-files`), so a
new doc, skill or task file must be committed before the branch will contain it.

**And gitignored-but-published files are not in its live set either.** `land` and
`ship` publish what `git ls-files` never lists — the dependency refresh puts
`apps/web/.nuxt` and `node_modules` into `main` that way. A sync used to read that
as "the disk no longer has it" and delete it; every branch forked afterwards then
failed with `[TSCONFIG_ERROR] Failed to load tsconfig '.nuxt/tsconfig.json'` and
every suite reported "no tests", which reads exactly like a broken sandbox. `sync`
now protects build output (`.nuxt`, `.output`, `.turbo`, `.vite`, `coverage`). If
you ever see that TSCONFIG error on a fresh branch, repair it with
`./lf run <branch> "cd /workspaces/1/apps/web && bunx nuxt prepare"` — it writes
`.nuxt` into the branch and is harmless — and check that `main` still has it.

### 2. Give each concurrent writer its own git worktree

A tooling guard (in this harness, not in LayerFS) refuses two writers that declare
an overlapping **edit surface**, even when they work on different branches. Two
tasks that share one file — `i18n/i18n.config.ts` is the usual one — therefore
cannot be launched together from one root.

```bash
git worktree add --detach .worktrees/<task> HEAD     # one per concurrent writer
# .worktrees/ in .gitignore; register the path in the session if the runtime needs it
```

Launch each writer with that worktree as its root. It reads from there and writes
only through `./lf fs write <branch>`, so the worktree never gets dirty: the
isolation that matters is still the branch. Two writers that genuinely touch the
same file in the same batch are fine — the collision becomes a `Conflict` at
`land`, which is what the resolver below is for.

### 3. The worker contract (state it in every prompt)

- Branch: `task-<name>`, already forked by the parent.
- Read the repo tree (the worktree provided) as usual.
- **Write only** through `./lf fs write <branch> /<path> --from <file>` (paths are
  absolute inside the tree: `/apps/web/…`), `./lf fs edit` for exact replacement,
  `./lf fs apply --from <json>` for several files at once.
- **Verify** with `./lf run <branch> "<cmd>" "<message>"` — a branch, never `main`.
  The suite runs there in seconds; the Store tree carries `node_modules` and `.nuxt`.
- **Do not** edit the repo working tree, commit, or run `land`/`ship`. The parent
  lands.
- **Do not** run `bun install` — dependencies live in the Store, and a plain
  `bun install` rewrites `bun.lock` with patch bumps that are not part of the task.
- A `run` commits whatever it leaves behind: a plain `git status` inside a `run`
  commits (it rewrites `.git/index`). Keep verification read-only.
- **Nothing inside a `run` may block.** No servers (`moli serve`, `nuxt dev`), no
  watchers, no interactive prompts, nothing that waits on a port or a person. Wrap
  anything that can wait in `timeout 60 …`. A worker that stalls on one command is
  killed after 30 minutes, and its branch is often empty: a whole diagnosis was lost
  that way, to a live browser endpoint the sandbox does not need.
- `sudo` needs no password for the wrapper once the sudoers rule is installed; do
  not set `SUDO_ASKPASS` unless the Store is still password-protected.
- Return: files written, commands and exit codes, verbatim RED and GREEN, the
  branch name, the diff-line count, and `Risk: item N` / `Risk: none`.

### 4. Collect, then land one at a time

`land` advances `main`, so it is sequential by construction:

```bash
./lf land task-<n1> "<message>"        # read the report: landed/removed/skipped/binaries
# then the next one, on the main the previous land produced
```

After each `land`, in the repo folder: `git status && git diff`, run the checks
the change asks for, and commit **that task's files only** — other writers are
live, so stage explicit paths, never `git add -A`. Then `./lf sync` so the Store
`main` matches the commit you just made.

**Never delete generated output from a branch to dodge a conflict.** `lf run`
commits the sandbox workspace, so after any test run a branch carries
`apps/web/.nuxt` and `node_modules`. Removing them with `fs rm` before `land`
looks like the tidy way out of an add/add conflict and is a trap: the merge reads
it as a deletion and **`main` loses them**, so every branch forked afterwards
fails with `[TSCONFIG_ERROR] .nuxt/tsconfig.json` and no test can run. That
happened twice in one session. The right route is `/.lww` on `main` for the
regenerable paths, written once and published with `ship` (so nothing reaches
the repo folder):

```bash
./lf fork task-lww-rules
printf '/apps/web/.nuxt\n/apps/web/node_modules\n' > /tmp/lww.txt
./lf fs write task-lww-rules /.lww --from /tmp/lww.txt
./lf ship task-lww-rules "lww: generated output is regenerable"
```

`land` then resolves those paths by modification time instead of refusing. If
`main` already lost them, restore with a fork + `bun install && bunx nuxt prepare`
+ `ship`.

### 5. When a worker dies mid-flight

A killed or interrupted writer may have written half a change. The branch keeps
what it wrote, the repo tree keeps what it wrote to the worktree, and the report
says `failed`/`interrupted` with a turn count that can read 0 even though files
changed — **check `git status` and run the suite before believing the count**.
Half a good change is finished and committed by the parent; half a broken one is
reverted. What must never happen is a sync or a `land` that carries the uncertainty
forward.

**A stall is a death with a different label.** A worker blocked on one command is
killed by the timeout, and its report says `timed_out` with a tool name, not what it
had done. Read the branch before deciding anything: `./lf branch list_commits
<branch>` and `./lf fs read <branch> <path>` against `main`. If the branch has no
commits, the work was lost and the task has to be re-run — narrower, with the
blocking command named and removed. Do not relaunch the same prompt: it will stall
the same way.

### 6. Resolving the conflicts that a batch produces

A `batch` of branches that share a file will produce `Conflict` (exit 125) on the
second `land`. The JSON on stdout carries the hunks; the routes are in
"Conflict resolution" above. In order of preference:

1. **The parent resolves it inline** when the conflict is a handful of lines — the
   common case for `i18n.config.ts` (two sides added keys) or an additive edit in a
   view. Compose the file, `./lf fs write` it on a fork of `main`, and `land` that.
2. **Delegate one `gentle-ai-worker` resolver** when the hunks are substantial and
   the two sides need a judgement call. Hand it the refusal JSON verbatim and the
   two sides; it writes only on LayerFS forks.
3. **`/.lww`** only for regenerable files, never source code.

After the resolution `land`s, run the full suite on the repo tree and commit: that
is the moment the batch's isolation claim is checked for real. Report every
conflict that was resolved and how.

### 7. Close the batch

- The last `land` merges the last branch; `git status` clean, suite green.
- `./lf sync` once more so `main` in the Store equals the branch you are on.
- README/feature-doc debt: if the batch added a worktree convention or a guard
  workaround, that belongs in the skill, not in a commit message.

## Delegation template

In the worker prompt, state:

- Branch: `task-<name>` (already forked, or `./lf fork task-<name>` yourself)
- Allowed edit surfaces, as repo-relative globs
- Write through `./lf fs write <branch> /path --from <file>`, verify with
  `./lf run <branch> "<cmd>" "<message>"` (a branch, never `main`)
- Do **not** edit the repo working tree, do **not** commit, do **not** run `land`
- Return: files written, commands run with exit codes, the branch name

The parent forks the branches, launches the writers, and lands them sequentially.

## Guardrails

- No branch-delete API: every name is permanent. Use `task-<name>` / `res-<name>` /
  `probe-<name>` and never reuse one.
- `ship`'s release name is `<branch>-release` and is refused if it already exists
  (exit 2, before any work); `land` mints a timestamped release, so prefer it when
  re-landing is likely.
- `land` on a `node_modules`/build-output delta costs minutes and skips every
  gitignored path anyway — `ship` it instead.
- `.lww` only for regenerable files.
- `./lf status` when a branch or sandbox looks missing; `sandboxes: []` after a
  clean `./lf run` (a failed `run` closes its sandbox too).
- If a `run` fails to mount, the sandbox is still closed — never leave one behind.
