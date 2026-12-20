#!/usr/bin/env node
// sync.mjs — resynchronise the Store's `main` with the live git working tree.
//
// Why this exists: the Store was initialised from an external-disk checkout of
// the web-v3 era, so `main` still carries dead trees (/apps/web-v2, /apps/web-v3)
// and does not have the current app. `land` cannot fix that: land writes
// Store → disk, and here the disk is the source of truth. So the flow is the
// mirror image: fork → write every tracked text file → delete what the live
// tree no longer has → publish so `main` advances.
//
// Usage: ./lf sync [--dry-run]
//   --dry-run   print the plan and exit. Nothing is written to the Store and
//               `main` is not published (the removed list is printed in full).
//
// Honest failure: the first fs.write that fails aborts the run, reporting the
// path and the error, and the branch is NEVER published — `main` stays exactly
// where it was. Resumable: every run forks a fresh `sync-<timestamp>` branch
// (there is no branch-delete API), so a failed half-written branch stays
// inspectable by name and the next run starts from a clean fork of main.
import { execFileSync, spawnSync } from "node:child_process";
import {
  accessSync,
  constants,
  lstatSync,
  readFileSync,
  statSync,
} from "node:fs";
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";

const CHECKOUT =
  process.env.LAYERFS_CHECKOUT ?? `${process.env.HOME}/tools/layerfs`;
const PROJECT = process.env.LAYERFS_PROJECT ?? "crm-home";
const STORE = process.env.LAYERFS_STORE_PATH ?? "";
const SOURCE = process.env.LAYERFS_SOURCE ?? "";
const DRY = process.argv.slice(2).includes("--dry-run");

// fs.* paths are absolute inside the branch tree ("/apps/web/..."). Relative
// paths throw InvalidInput, so every path we build here carries the leading "/".
const fsPath = (rel) => `/${rel.replace(/^\/+/, "")}`;

// Text vs binary: fs.write is text-only. A NUL byte in the first 8 KB is the
// reliable signal (extensions lie: .webp, .ttf, no-extension blobs), and any
// bytes that do not round-trip through UTF-8 would be silently corrupted by a
// text write, so those count as binary too.
const SAMPLE = 8192;
function classify(abs) {
  const st = lstatSync(abs, { throwIfNoEntry: false });
  // Tracked symlinks (e.g. .pi/skills/*, lf) are not files and have no text
  // body to write; LayerFS has no symlink op, so skip and report them.
  if (!st || !st.isFile()) return { kind: "nonfile" };
  const buf = readFileSync(abs);
  if (buf.subarray(0, SAMPLE).includes(0)) return { kind: "binary" };
  const text = buf.toString("utf8");
  if (!Buffer.from(text, "utf8").equals(buf)) return { kind: "binary" };
  return { kind: "text", text };
}

// --- root re-exec (same rule as lf.mjs and smoke.mjs) ------------------------
// A root-owned Store sits under a 0700 root dir: a plain user cannot even stat
// through it (EACCES), so "inaccessible" also means "needs root".
let needsRoot = true;
try {
  accessSync(STORE, constants.R_OK);
  needsRoot = statSync(STORE).uid !== process.geteuid();
} catch {
  /* inaccessible or missing → try root */
}
if (process.geteuid() !== 0 && process.env.LF_NO_SUDO !== "1" && needsRoot) {
  const script = fileURLToPath(import.meta.url);
  // SUDO_ASKPASS: agent shells without a TTY authenticate via `sudo -A`.
  const sudoArgs = process.env.SUDO_ASKPASS ? ["-E", "-A"] : ["-E"];
  const res = spawnSync(
    "sudo",
    [...sudoArgs, process.execPath, script, ...process.argv.slice(2)],
    { stdio: "inherit", env: process.env },
  );
  process.exit(res.status ?? 1);
}

function fail(msg, extra = {}) {
  console.log(JSON.stringify({ ok: false, error: msg, ...extra }, null, 2));
  process.exit(125);
}
if (!STORE) fail("LAYERFS_STORE_PATH is not set (see lf.env.example)");
if (!SOURCE) fail("LAYERFS_SOURCE is not set (see lf.env.example)");
if (!statSync(SOURCE, { throwIfNoEntry: false })?.isDirectory()) {
  fail(`LAYERFS_SOURCE is not a directory: ${SOURCE}`);
}

// --- deletion scope ----------------------------------------------------------
// `main` must stop carrying the dead trees, but the Store is also what every
// sandbox mounts: deleting an install or a cache would make every future
// sandbox useless. So deletion is scoped deliberately:
//   * WHOLE_REMOVE  — dead trees no longer in the repo at all.
//   * OWNED_DIRS    — directories whose contents are fully determined by the
//                     git index: any file there that `git ls-files` does not
//                     list is gone from the live tree and goes from the branch.
//   * PROTECTED     — never deleted, even inside an OWNED_DIR: the git index
//                     does not list node_modules/.git/graphify-out/cache (nor
//                     the untracked runtime .env), and those are
//                     untracked-but-needed (dependencies, history, build
//                     cache, runtime config). This is why
//                     /apps/api/node_modules and /apps/web/node_modules
//                     survive the /apps/* sweep.
const WHOLE_REMOVE = ["/apps/web-v2", "/apps/web-v3"];
const OWNED_DIRS = [
  "/apps/api",
  "/apps/web",
  "/packages",
  "/odd",
  "/docs",
  "/scripts",
];
const PROTECTED = [
  /(^|\/)node_modules(\/|$)/,
  /^\/\.git(\/|$)/,
  /(^|\/)\.env(\.[^/]*)?$/,
  /^\/graphify-out\/cache(\/|$)/,
  // Build output that is gitignored on disk but lives in the Store: the
  // dependency refresh puts it in `main` with `land`/`ship`, which publishes
  // what `git ls-files` never lists. Without these, a sync reads the tree as
  // "missing" and deletes it, and every branch forked afterwards fails with
  // `[TSCONFIG_ERROR] Failed to load tsconfig '.nuxt/tsconfig.json'`.
  /(^|\/)\.nuxt(\/|$)/,
  /(^|\/)\.output(\/|$)/,
  /(^|\/)\.turbo(\/|$)/,
  /(^|\/)\.vite(\/|$)/,
  /^\/coverage(\/|$)/,
];
const isProtected = (p) => PROTECTED.some((re) => re.test(p));

const { LayerFS } = await import(
  pathToFileURL(path.join(CHECKOUT, "api/agent/src/index.js")).href
);
const lf = await LayerFS.open(PROJECT);

// Page through fs.list for one directory (pageSize max 1000).
async function listDir(branch, dir) {
  const items = [];
  let pagePos = 0;
  for (;;) {
    const page = await lf.fs.list(branch, dir, 1000, pagePos);
    items.push(...(page.items ?? []));
    if (!page.hasMore) break;
    pagePos = page.nextPagePos;
  }
  return items;
}

// Recursive listing of a branch subtree → array of file paths. node_modules is
// never descended into: it is protected from deletion and enumerating it would
// be tens of thousands of paths that cannot be removed anyway.
async function walkFiles(branch, dir, acc = []) {
  let items;
  try {
    items = await listDir(branch, dir);
  } catch (e) {
    if (e?.code === "NoSuchPath") return acc;
    throw e;
  }
  for (const item of items) {
    if (isProtected(item.path)) continue;
    if (item.type === "dir" || item.type === "directory") {
      await walkFiles(branch, item.path, acc);
    } else {
      acc.push(item.path);
    }
  }
  return acc;
}

async function run() {
  // 1. Fork a uniquely named branch from main (Date.now() in base 36 is a
  //    timestamp that never repeats; forking an existing name throws NameTaken).
  //
  //    A dry run forks nothing and reads `main` instead. The Store has no
  //    branch-delete API, so forking first would leave one empty `sync-*`
  //    branch behind per `--dry-run`, which is exactly what a dry run must
  //    not do.
  const branch = DRY ? "main" : `sync-${Date.now().toString(36)}`;
  const forkedFrom = (await lf.fs.list("main", "/", 1, 0)).snapshot ?? "main";
  if (!DRY) await lf.branch.fork(branch, "main");

  // 2. The authoritative live set: git ls-files is gitignore-aware by
  //    construction, so no node_modules, no .git, no build output.
  const gitFiles = execFileSync("git", ["-C", SOURCE, "ls-files", "-z"], {
    maxBuffer: 1 << 26,
  })
    .toString("utf8")
    .split("\0")
    .filter(Boolean);
  const liveSet = new Set(gitFiles.map(fsPath));

  // 3. Classify every tracked entry first, so the report is complete even when
  //    a later write aborts: fs.write is text-only, so binaries and tracked
  //    symlinks are skipped and reported.
  const textFiles = [];
  const binaries = [];
  const nonfiles = [];
  for (const rel of gitFiles) {
    const abs = path.join(SOURCE, rel);
    const fp = fsPath(rel);
    const c = classify(abs);
    if (c.kind === "binary") binaries.push(fp);
    else if (c.kind === "nonfile") nonfiles.push(fp);
    else textFiles.push({ fp, text: c.text });
  }

  let failed = null;
  const written = [];
  if (DRY) {
    written.push(...textFiles.map((f) => f.fp));
  } else {
    // fs.write does not create missing parents (NoSuchPath/PathNotFound);
    // fs.mkdir is recursive and a no-op on existing dirs.
    const dirs = [...new Set(textFiles.map((f) => path.posix.dirname(f.fp)))].sort();
    for (const dir of dirs) {
      if (dir === "/" || dir === ".") continue;
      try {
        await lf.fs.mkdir(branch, dir, `sync: mkdir ${dir}`);
      } catch (e) {
        failed = {
          path: dir,
          op: "mkdir",
          code: e?.code ?? "Failed",
          message: e?.message ?? String(e),
        };
        break;
      }
    }
    for (const { fp, text } of textFiles) {
      if (failed) break;
      try {
        await lf.fs.write(branch, fp, text, `sync: live tree (${fp})`);
        written.push(fp);
      } catch (e) {
        // Stop at the first failure and do NOT publish: a half-synced branch
        // must never advance main.
        failed = {
          path: fp,
          op: "write",
          code: e?.code ?? "Failed",
          message: e?.message ?? String(e),
        };
      }
    }
  }
  if (failed) {
    console.log(
      JSON.stringify(
        {
          ok: false,
          branch,
          forkedFrom,
          published: null,
          mainUnchanged: true,
          failed,
          filesWritten: written.length,
          filesPending: textFiles.length - written.length,
          binarySkipped: binaries,
          skippedNonFile: nonfiles,
          note: "main was NOT published; re-run `lf sync` for a fresh branch",
        },
        null,
        2,
      ),
    );
    process.exitCode = 125;
    return;
  }

  // 4. Delete what the live tree no longer has (see scope comment above).
  //    Files are listed first for the report; dead trees go in one recursive
  //    rm of the directory so `main` stops listing them at /apps at all.
  const staleFiles = [];
  const staleTrees = [];
  for (const dir of WHOLE_REMOVE) {
    const files = await walkFiles(branch, dir);
    const exists = await lf.fs
      .stat(branch, dir)
      .then(() => true)
      .catch(() => false);
    if (!exists) continue;
    staleFiles.push(...files);
    staleTrees.push(dir);
  }
  const ownedStale = [];
  for (const dir of OWNED_DIRS) {
    for (const p of await walkFiles(branch, dir)) {
      if (!liveSet.has(p)) ownedStale.push(p);
    }
  }
  const removed = [];
  if (DRY) {
    removed.push(...staleFiles, ...staleTrees.map((d) => `${d}/`), ...ownedStale);
  } else {
    for (const dir of staleTrees) {
      await lf.fs.rm(branch, dir, `sync: drop dead tree ${dir}`);
      removed.push(`${dir}/`);
    }
    removed.push(...staleFiles);
    for (const p of ownedStale) {
      await lf.fs.rm(branch, p, `sync: drop ${p}`);
      removed.push(p);
    }
    // Prune directories left empty inside the owned scope (deepest first): a
    // directory is only removed after a re-list proves it has no entries, so a
    // protected child (node_modules, runtime config) can never be swept away.
    const candidates = new Set();
    for (const p of ownedStale) {
      let d = path.posix.dirname(p);
      while (
        d !== "/" &&
        OWNED_DIRS.some((o) => d === o || d.startsWith(`${o}/`))
      ) {
        candidates.add(d);
        d = path.posix.dirname(d);
      }
    }
    for (const d of [...candidates].sort((a, b) => b.length - a.length)) {
      const items = await listDir(branch, d).catch(() => null);
      if (items && items.length === 0) {
        await lf.fs.rm(branch, d, `sync: drop empty dir ${d}`);
        removed.push(`${d}/`);
      }
    }
  }

  const summary = {
    ok: true,
    dryRun: DRY,
    // A dry run forks nothing, so it has no branch of its own to report.
    branch: DRY ? null : branch,
    scannedRef: branch,
    forkedFrom,
    filesWritten: written.length,
    binarySkipped: binaries,
    skippedNonFile: nonfiles,
    removed: DRY
      ? { count: removed.length, all: removed }
      : { count: removed.length, first20: removed.slice(0, 20) },
    newMainHead: forkedFrom,
    published: null,
  };
  if (DRY) {
    console.log(JSON.stringify(summary, null, 2));
    return;
  }


  // 5. Publish the branch so `main` advances — same call ship uses. NOT land:
  //    land writes Store → disk, and here the disk already is the source.
  //
  //    A sync that changed nothing writes every file back unchanged, so the
  //    branch ends with no commit and `branch.publish` answers NoCommit. That
  //    is not a failure: it is the normal case when the Store already matches
  //    the disk (right after a `land`, for instance). Counting written paths
  //    cannot detect it — they are all "written" — so catch the answer itself.
  let published = null;
  try {
    published = await lf.branch.publish(branch);
  } catch (e) {
    if (e?.code !== "NoCommit") throw e;
    summary.published = null;
    summary.upToDate = true;
    summary.newMainHead = (await lf.fs.list("main", "/", 1, 0)).snapshot ?? null;
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
    return;
  }
  summary.published = {
    kind: published?.kind ?? null,
    overwroteCount: published?.overwroteCount ?? 0,
    overwrote: published?.overwrote?.slice?.(0, 20) ?? [],
  };
  // 6. New main head, read back from the Store.
  summary.newMainHead = (await lf.fs.list("main", "/", 1, 0)).snapshot ?? null;

  if ((published?.overwroteCount ?? 0) > 0) {
    console.error(
      `lf: WARNING publish overwrote ${published.overwroteCount} Layer(s) already on main`,
    );
  }
  if (binaries.length > 0) {
    console.error(
      `lf: NOTE ${binaries.length} binary file(s) cannot be synced (fs.write is text-only); ` +
        "the branch kept main's previous bytes for them",
    );
  }
  console.log(JSON.stringify(summary, null, 2));
}

let exitCode = 0;
try {
  await run();
} catch (e) {
  console.log(
    JSON.stringify(
      { ok: false, code: e?.code ?? "Failed", message: e?.message ?? String(e) },
      null,
      2,
    ),
  );
  exitCode = 125;
} finally {
  await lf.close().catch(() => {});
}
process.exitCode = exitCode;
