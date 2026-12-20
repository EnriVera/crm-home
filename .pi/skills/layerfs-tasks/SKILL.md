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
