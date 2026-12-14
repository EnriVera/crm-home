/**
 * Workspace consistency probe.
 *
 * The frontend consolidation deleted and renamed workspace packages, and
 * the wiring that NAMES them is exactly the part that breaks silently:
 * a `--filter=@crm/thing` that points at a package that no longer exists
 * makes a CI job (or a Makefile target) pass without testing anything.
 *
 * Every name checked here is read from the files themselves: the package
 * set comes from the root manifest's `workspaces` globs, the filters come
 * from the CI workflow and from the Makefile. There is no second,
 * hand-written list of package names to keep in sync.
 *
 * It runs as part of the `@crm/contract` test script (see
 * `packages/contract/src/workspace-consistency.test.mjs`, the one-line
 * loader) because `bun test` only discovers test files under the package
 * it runs in.
 */
import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The repo root: this file lives in `tools/`, one level below it. */
const repoRoot = resolve(fileURLToPath(new URL("../", import.meta.url)));

const CI_WORKFLOW = ".github/workflows/ci.yml";
const MAKEFILE = "Makefile";

/** Directories a workspace glob never matches. */
const IGNORED_DIRECTORY_NAMES = new Set(["node_modules"]);

function readText(relativePath: string): string {
  return readFileSync(join(repoRoot, relativePath), "utf8");
}

function readJson(relativePath: string): Record<string, unknown> {
  return JSON.parse(readText(relativePath)) as Record<string, unknown>;
}

function isDirectory(path: string): boolean {
  return existsSync(path) && statSync(path).isDirectory();
}

/** The directories a `<dir>/*` glob matches (dot dirs and node_modules never count). */
function listDirectories(absolutePath: string): string[] {
  if (!isDirectory(absolutePath)) return [];
  return readdirSync(absolutePath, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .filter(
      (entry) =>
        !entry.name.startsWith(".") &&
        !IGNORED_DIRECTORY_NAMES.has(entry.name),
    )
    .map((entry) => join(absolutePath, entry.name));
}

export interface WorkspacePackage {
  /** The `name` of the package, as its own package.json declares it. */
  name: string;
  /** The package directory, relative to the repo root. */
  dir: string;
}

export interface WorkspaceScan {
  packages: WorkspacePackage[];
  /** Everything that is wrong, as human-readable sentences. */
  problems: string[];
  /** The workspace globs of the root manifest, one entry per glob. */
  globs: string[];
}

/**
 * Resolves one glob of the root `workspaces`. Only `<dir>/*` and `<dir>`
 * are supported: an unsupported shape becomes a problem instead of being
 * silently ignored, so the probe never passes by not looking.
 */
function resolveGlob(glob: string): { dirs: string[]; problem?: string } {
  const segments = glob.split("/").filter((segment) => segment.length > 0);
  const last = segments.pop();
  if (last === undefined) {
    return { dirs: [], problem: `the workspace glob "${glob}" is empty` };
  }
  const base = join(repoRoot, ...segments);
  if (last === "*") {
    return { dirs: listDirectories(base) };
  }
  if (last.includes("*")) {
    return {
      dirs: [],
      problem: `the workspace glob "${glob}" uses a pattern this probe does not resolve`,
    };
  }
  return isDirectory(base) ? { dirs: [base] } : { dirs: [] };
}

/**
 * The workspace packages, read from the root manifest: every glob is
 * resolved, and every resolved directory must carry a package.json with a
 * name.
 */
export function scanWorkspace(): WorkspaceScan {
  const problems: string[] = [];
  const packages: WorkspacePackage[] = [];
  const manifest = readJson("package.json");
  const globs = manifest["workspaces"];
  if (!Array.isArray(globs)) {
    return {
      packages,
      problems: ["the root package.json has no workspaces array"],
      globs: [],
    };
  }

  for (const glob of globs) {
    if (typeof glob !== "string") {
      problems.push(`a workspace glob is not a string: ${String(glob)}`);
      continue;
    }
    const { dirs, problem } = resolveGlob(glob);
    if (problem !== undefined) {
      problems.push(problem);
      continue;
    }
    if (dirs.length === 0) {
      problems.push(`the workspace glob "${glob}" resolves to no directory`);
      continue;
    }
    for (const dir of dirs) {
      const manifestPath = join(dir, "package.json");
      const dirName = relative(repoRoot, dir);
      if (!existsSync(manifestPath)) {
        problems.push(`the workspace glob "${glob}" resolves to ${dirName}, which has no package.json`);
        continue;
      }
      const packageManifest = JSON.parse(
        readFileSync(manifestPath, "utf8"),
      ) as { name?: unknown };
      if (
        typeof packageManifest.name !== "string" ||
        packageManifest.name.length === 0
      ) {
        problems.push(`${dirName} has a package.json without a name`);
        continue;
      }
      packages.push({ name: packageManifest.name, dir: dirName });
    }
  }

  return { packages, problems, globs: globs.filter((g) => typeof g === "string") };
}

/**
 * The `--filter` values of a text, in both the `--filter=x` and the
 * `--filter x` shapes, without the surrounding quotes.
 */
export function collectFilters(text: string): string[] {
  const filters: string[] = [];
  const pattern = /--filter[= ]\s*("[^"]*"|'[^']*'|\S+)/g;
  for (const match of text.matchAll(pattern)) {
    filters.push(match[1]!.replace(/^["']|["']$/g, ""));
  }
  return filters;
}

/** The `working-directory:` values of a workflow file. */
export function collectWorkingDirectories(text: string): string[] {
  const directories: string[] = [];
  for (const match of text.matchAll(/working-directory:\s*(\S+)/g)) {
    directories.push(match[1]!.replace(/^["']|["']$/g, ""));
  }
  return directories;
}

/** The filters that name a package that is not in the workspace. */
export function unknownPackageFilters(
  filters: readonly string[],
  knownPackages: ReadonlySet<string>,
): string[] {
  return filters.filter(
    (filter) => filter.startsWith("@") && !knownPackages.has(filter),
  );
}

/** The filters that are a path (`./apps/*`) and resolve to nothing. */
export function unresolvedPathFilters(
  filters: readonly string[],
  root: string,
): string[] {
  return filters.filter((filter) => !filter.startsWith("@")).filter((filter) => {
    if (filter.endsWith("/*")) {
      return listDirectories(join(root, filter.slice(0, -2))).length === 0;
    }
    return !existsSync(join(root, filter.replace(/^\.\//, "")));
  });
}

describe("workspace consistency", () => {
  const workspace = scanWorkspace();
  const knownPackages = new Set(workspace.packages.map((pkg) => pkg.name));

  test("every workspace glob resolves to a package with a name", () => {
    expect(workspace.problems).toEqual([]);
    expect(workspace.globs.length).toBeGreaterThan(0);
    expect(workspace.packages.length).toBeGreaterThan(0);
  });

  test("every CI --filter names a package that exists", () => {
    const filters = collectFilters(readText(CI_WORKFLOW));
    expect(filters.length).toBeGreaterThan(0);
    expect(unknownPackageFilters(filters, knownPackages)).toEqual([]);
    expect(unresolvedPathFilters(filters, repoRoot)).toEqual([]);
  });

  test("every CI working-directory exists", () => {
    const directories = collectWorkingDirectories(readText(CI_WORKFLOW));
    expect(directories.length).toBeGreaterThan(0);
    expect(
      directories.filter((dir) => !isDirectory(join(repoRoot, dir))),
    ).toEqual([]);
  });

  test("every Makefile --filter names an existing package", () => {
    const filters = collectFilters(readText(MAKEFILE));
    expect(filters.length).toBeGreaterThan(0);
    expect(unknownPackageFilters(filters, knownPackages)).toEqual([]);
    expect(unresolvedPathFilters(filters, repoRoot)).toEqual([]);
  });

  test("the Makefile names no deleted app", () => {
    const makefile = readText(MAKEFILE);
    expect(makefile).not.toContain("web-v2");
    expect(makefile).not.toContain("web-v3");
  });

  test("the probe catches a filter that names no package", () => {
    // The proof that the checks above have teeth: point a CI filter at a
    // package that does not exist and the checker has to report it.
    const ciText = readText(CI_WORKFLOW);
    const mutated = ciText.replace(
      /--filter=\S+/,
      "--filter=@crm/does-not-exist",
    );
    expect(mutated).not.toBe(ciText);
    expect(
      unknownPackageFilters(collectFilters(mutated), knownPackages),
    ).toContain("@crm/does-not-exist");
  });

  test("the probe catches a working-directory that does not exist", () => {
    const ciText = readText(CI_WORKFLOW);
    const mutated = ciText.replace(
      /working-directory:\s*\S+/,
      "working-directory: apps/does-not-exist",
    );
    expect(mutated).not.toBe(ciText);
    expect(
      collectWorkingDirectories(mutated).filter(
        (dir) => !isDirectory(join(repoRoot, dir)),
      ),
    ).toEqual(["apps/does-not-exist"]);
  });
});

/**
 * A script the Makefile calls by path has to be executable in git, not just
 * on the machine that wrote it. `tools/free-dev-ports.sh` shipped as 100644
 * and `make dev` died with "Permission denied" on a fresh clone: the mode is
 * part of the tree, and nothing else was checking it.
 *
 * The scripts are read from the Makefile itself, so a new one is covered the
 * day it is called.
 */
describe("scripts the Makefile runs are executable in git", () => {
  const scriptCall = /^\t@?((?:tools|scripts)\/\S+\.(?:sh|mjs|cjs|js|py))/gm;

  function makefileScripts(makefileText: string): string[] {
    return [
      ...new Set(
        [...makefileText.matchAll(scriptCall)].map((match) => match[1]!),
      ),
    ];
  }

  function gitMode(path: string): string {
    return execFileSync("git", ["ls-files", "-s", "--", path], {
      cwd: repoRoot,
      encoding: "utf8",
    }).split(/\s+/)[0] ?? "";
  }

  const scripts = makefileScripts(readText(MAKEFILE));

  test("the Makefile calls at least one script by path", () => {
    expect(scripts.length).toBeGreaterThan(0);
  });

  for (const script of scripts) {
    test(`${script} is tracked with the executable bit`, () => {
      expect(gitMode(script)).toBe("100755");
    });
  }
});

/**
 * turbo 2.x runs tasks in `envMode: "strict"`: a child process only receives
 * the variables declared in `turbo.json`. Everything else is filtered out,
 * even when it is right there in the parent's environment — the API booted
 * without `DATABASE_URL` and answered every `/rpc` call with
 * `503 Database not configured`, while `/health` stayed green and nothing
 * logged a warning.
 *
 * The names are read from the source, not from a hand-written list, so a
 * variable introduced tomorrow fails here instead of in a running server.
 */
describe("turbo passes through the environment the code reads", () => {
  const SOURCE_DIRECTORIES = ["apps/api/src", "apps/api/tasks"];
  const ENV_READ = /\b(?:process\.)?env\.([A-Z][A-Z0-9_]*)\b/g;

  /** Variables the code reads but that never come from the environment. */
  const NOT_FROM_THE_ENVIRONMENT = new Set(["NODE_ENV"]);

  function sourceFiles(directory: string): string[] {
    const absolute = join(repoRoot, directory);
    if (!isDirectory(absolute)) return [];

    return readdirSync(absolute, { withFileTypes: true }).flatMap((entry) => {
      const child = join(directory, entry.name);
      if (entry.isDirectory()) return sourceFiles(child);
      return entry.name.endsWith(".ts") && !entry.name.includes(".test.")
        ? [child]
        : [];
    });
  }

  function variablesReadBy(files: string[]): string[] {
    const names = new Set<string>();
    for (const file of files) {
      for (const match of readText(file).matchAll(ENV_READ)) {
        names.add(match[1]!);
      }
    }
    return [...names].sort();
  }

  /** `SMTP_*` in turbo.json covers `SMTP_HOST`; everything else is literal. */
  function isDeclared(name: string, declared: string[]): boolean {
    return declared.some((pattern) =>
      pattern.endsWith("*")
        ? name.startsWith(pattern.slice(0, -1))
        : pattern === name,
    );
  }

  const declared = (readJson("turbo.json").globalEnv ?? []) as string[];
  const read = variablesReadBy(
    SOURCE_DIRECTORIES.flatMap((directory) => sourceFiles(directory)),
  ).filter((name) => !NOT_FROM_THE_ENVIRONMENT.has(name));

  test("the probe finds the variables the API reads", () => {
    expect(read).toContain("DATABASE_URL");
  });

  test("every variable the API reads is declared in turbo.json", () => {
    expect(read.filter((name) => !isDeclared(name, declared))).toEqual([]);
  });

  test("the probe catches a variable turbo would filter out", () => {
    // Teeth: drop the declaration and the checker has to report it.
    const withoutTheDatabase = declared.filter(
      (pattern) => pattern !== "DATABASE_URL",
    );
    expect(
      read.filter((name) => !isDeclared(name, withoutTheDatabase)),
    ).toContain("DATABASE_URL");
  });
});
