#!/usr/bin/env bun
/**
 * selector-catalog: scan apps/web/app/** for `data-testid` and write
 * references/selectors.md grouped by screen, so an author writing a tape reads
 * one generated file instead of grepping the views.
 *
 * Usage:
 *   bun .pi/skills/moli-e2e/scripts/selector-catalog.ts
 *   bun .pi/skills/moli-e2e/scripts/selector-catalog.ts --root <repo> --out <file>
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";

const USAGE = `usage: selector-catalog.ts [--root <repo>] [--out <file>]
Generates .pi/skills/moli-e2e/references/selectors.md from data-testid in apps/web/app.`;

interface Occurrence {
  testid: string;
  file: string;
  line: number;
}

function parseArgs(argv: string[]): { root: string; out: string } {
  let root = resolve(import.meta.dir, "../../../..");
  let out: string | undefined;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "--help" || arg === "-h") {
      console.log(USAGE);
      process.exit(0);
    }
    if (arg === "--root") {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) {
        console.error("selector-catalog: --root needs a directory");
        process.exit(2);
      }
      root = resolve(value);
      i += 1;
      continue;
    }
    if (arg === "--out") {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) {
        console.error("selector-catalog: --out needs a file");
        process.exit(2);
      }
      out = resolve(value);
      i += 1;
      continue;
    }
    console.error(`selector-catalog: unknown argument ${arg}`);
    process.exit(2);
  }
  return {
    root,
    out: out ?? join(root, ".pi/skills/moli-e2e/references/selectors.md"),
  };
}

function walkSource(dir: string): string[] {
  const out: string[] = [];
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkSource(path));
    } else if (entry.isFile() && /\.(?:vue|ts)$/.test(entry.name)) {
      out.push(resolve(path));
    }
  }
  return out;
}

function resolveImport(
  specifier: string,
  fromFile: string,
  appDir: string,
  files: Set<string>,
): string | undefined {
  let base: string;
  if (specifier.startsWith("~/")) base = join(appDir, specifier.slice(2));
  else if (specifier.startsWith(".")) base = resolve(dirname(fromFile), specifier);
  else return undefined;
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.vue`,
    join(base, "index.ts"),
    join(base, "index.vue"),
  ];
  return candidates.find((candidate) => files.has(resolve(candidate)));
}

function buildImportGraph(
  files: string[],
  appDir: string,
): Map<string, string[]> {
  const fileSet = new Set(files);
  const graph = new Map<string, string[]>();
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    const specs: string[] = [];
    const re =
      /(?:import|export)\s+(?:[^"'`]*?\s+from\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(source))) {
      const spec = match[1] ?? match[2];
      if (spec) specs.push(spec);
    }
    const targets = new Set<string>();
    for (const spec of specs) {
      const target = resolveImport(spec, file, appDir, fileSet);
      if (target) targets.add(target);
    }
    graph.set(file, [...targets].sort());
  }
  return graph;
}

function routeScreens(appDir: string): { path: string; file: string }[] {
  const routesFile = join(appDir, "router/routes.ts");
  if (!existsSync(routesFile)) return [];
  const source = readFileSync(routesFile, "utf8");
  const screens: { path: string; file: string }[] = [];
  let currentPath: string | undefined;
  const re =
    /path:\s*"([^"]+)"|component:\s*\(\)\s*=>\s*import\("~\/ui\/views\/([^"]+)"\)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source))) {
    if (match[1] !== undefined) {
      currentPath = match[1];
    } else if (match[2] !== undefined && currentPath !== undefined) {
      screens.push({
        path: currentPath,
        file: resolve(appDir, "ui/views", match[2]),
      });
    }
  }
  return screens;
}

function normalizeExpression(raw: string): string {
  let value = raw.trim();
  if (value.startsWith("`") && value.endsWith("`")) value = value.slice(1, -1);
  else if (
    (value.startsWith("'") && value.endsWith("'")) ||
    (value.startsWith('"') && value.endsWith('"'))
  ) {
    value = value.slice(1, -1);
  }
  return value.replace(/\$\{([^}]+)\}/g, (_, expr: string) => `\${${expr.trim()}}`);
}

function extractTestIds(line: string): string[] {
  const found: string[] = [];
  let match: RegExpExecArray | null;
  const objectRe = /"data-testid"\s*:\s*"([^"]+)"/g;
  while ((match = objectRe.exec(line))) found.push(match[1]!);
  const attrRe = /\bdata-testid\s*=\s*"([^"]+)"/g;
  while ((match = attrRe.exec(line))) {
    found.push(normalizeExpression(match[1]!));
  }
  const singleRe = /\bdata-testid\s*=\s*'([^']+)'/g;
  while ((match = singleRe.exec(line))) {
    found.push(normalizeExpression(match[1]!));
  }
  return found;
}

function isCommentLine(line: string): boolean {
  const trimmed = line.trim();
  return (
    trimmed.startsWith("//") ||
    trimmed.startsWith("*") ||
    trimmed.startsWith("/*") ||
    trimmed.startsWith("<!--")
  );
}

function reachable(root: string, graph: Map<string, string[]>): Set<string> {
  const seen = new Set<string>();
  const stack = [root];
  while (stack.length > 0) {
    const file = stack.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const dep of graph.get(file) ?? []) stack.push(dep);
  }
  return seen;
}

function main(): void {
  const { root, out } = parseArgs(process.argv.slice(2));
  const appDir = resolve(root, "apps/web/app");
  if (!existsSync(appDir)) {
    console.error(`selector-catalog: no such directory ${appDir}`);
    process.exit(2);
  }
  const files = walkSource(appDir);
  const graph = buildImportGraph(files, appDir);

  const occurrencesByFile = new Map<string, Occurrence[]>();
  let total = 0;
  for (const file of files) {
    const lines = readFileSync(file, "utf8").split(/\r?\n/);
    const occurrences: Occurrence[] = [];
    lines.forEach((line, index) => {
      if (isCommentLine(line)) return;
      for (const testid of extractTestIds(line)) {
        occurrences.push({ testid, file, line: index + 1 });
        total += 1;
      }
    });
    if (occurrences.length > 0) occurrencesByFile.set(file, occurrences);
  }

  const sections: { label: string; root: string; files: Set<string> }[] = [];
  for (const screen of routeScreens(appDir)) {
    if (!existsSync(screen.file)) continue;
    sections.push({
      label: screen.path,
      root: screen.file,
      files: reachable(screen.file, graph),
    });
  }
  const layouts = [
    { label: "Shell — default layout (authenticated screens)", file: resolve(appDir, "layouts/default.vue") },
    { label: "Shell — auth layout (public screens)", file: resolve(appDir, "layouts/auth.vue") },
    { label: "Shell — legal layout", file: resolve(appDir, "layouts/legal.vue") },
  ];
  for (const layout of layouts) {
    if (!existsSync(layout.file)) continue;
    sections.push({
      label: layout.label,
      root: layout.file,
      files: reachable(layout.file, graph),
    });
  }

  const covered = new Set<string>();
  for (const section of sections) {
    for (const file of section.files) covered.add(file);
  }
  const remaining = files.filter(
    (file) => occurrencesByFile.has(file) && !covered.has(file),
  );
  if (remaining.length > 0) {
    sections.push({
      label: "Unreferenced components",
      root: "",
      files: new Set(remaining),
    });
  }

  const lines: string[] = [];
  lines.push("# Selector catalog");
  lines.push("");
  lines.push(
    `Generated by \`.pi/skills/moli-e2e/scripts/selector-catalog.ts\` from \`apps/web/app/**\` (${total} occurrences across ${occurrencesByFile.size} files). Do not edit by hand; rerun the script after adding or renaming a \`data-testid\`.`,
  );
  lines.push("");
  lines.push(
    "Use `[data-testid=<testid>]` in a tape. A `${...}` segment is dynamic and varies per item; match it with a known id or a suitable selector. The **Shell** sections are rendered by the layouts, so their selectors are present on every screen that uses that layout.",
  );
  lines.push("");

  let sectionsWritten = 0;
  for (const section of sections) {
    const rows: Occurrence[] = [];
    for (const file of section.files) {
      rows.push(...(occurrencesByFile.get(file) ?? []));
    }
    if (rows.length === 0) continue;
    rows.sort(
      (a, b) =>
        a.file.localeCompare(b.file) ||
        a.line - b.line ||
        a.testid.localeCompare(b.testid),
    );
    sectionsWritten += 1;
    lines.push(`## ${section.label}`);
    lines.push("");
    const rootName = section.root ? basename(section.root) : "";
    lines.push("| Testid | Component | File:line |");
    lines.push("| --- | --- | --- |");
    for (const row of rows) {
      const component =
        section.root && row.file === section.root
          ? `${basename(row.file)} (screen)`
          : basename(row.file);
      const relFile = relative(root, row.file).split("\\").join("/");
      lines.push(
        `| \`${row.testid}\` | ${component || rootName} | \`${relFile}:${row.line}\` |`,
      );
    }
    lines.push("");
  }

  if (sectionsWritten === 0) {
    console.error("selector-catalog: no data-testid found");
    process.exit(1);
  }

  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${lines.join("\n").trimEnd()}\n`);
  console.log(`selector-catalog: wrote ${out} (${total} occurrences, ${sectionsWritten} sections)`);
}

main();
