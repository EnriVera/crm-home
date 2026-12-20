import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The brand ramp follows the global accent (T3, D2).
 *
 * Two invariants:
 *  - every `--color-primary-<step>` derives from `--primary` with the
 *    relative colour syntax and explicit lightness and chroma, so changing
 *    the accent moves the ramp with it and every browser resolves the same
 *    value;
 *  - no Vue component paints with a raw ramp step. The ramp is only for the
 *    PrimeVue preset.
 *
 * The scope is every `.vue` file under `app/` on purpose: the declaration in
 * `tokens.css` and the `@theme` alias block in `main.css` (T4 owns its
 * removal) are not component references, and the fixtures under `tests/` are
 * not production usages, so neither is scanned here.
 */

const ROOT = process.cwd();
const TOKENS_CSS = resolve(ROOT, "app/assets/css/tokens.css");
const APP_DIR = resolve(ROOT, "app");

const RAMP_STEPS = [
  "50",
  "100",
  "200",
  "300",
  "400",
  "500",
  "600",
  "700",
  "800",
  "900",
];

function walkVue(directory: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(directory)) {
    const full = join(directory, entry);
    if (statSync(full).isDirectory()) {
      out.push(...walkVue(full));
    } else if (entry.endsWith(".vue")) {
      out.push(full);
    }
  }
  return out;
}

describe("brand ramp (T3, D2)", () => {
  const tokensCss = readFileSync(TOKENS_CSS, "utf8");
  const ramp = [
    ...tokensCss.matchAll(/--color-primary-(\d+)\s*:\s*([^;]+);/g),
  ].map((match) => ({ step: match[1]!, value: match[2]!.trim() }));

  it("derives every ramp step from --primary with explicit lightness and chroma", () => {
    expect(ramp.map((entry) => entry.step).sort()).toEqual(RAMP_STEPS.sort());

    for (const { step, value } of ramp) {
      expect(value, `--color-primary-${step}`).toMatch(
        /^oklch\(from var\(--primary\)\s+(\d*\.?\d+)\s+(\d*\.?\d+)\s+h\)$/,
      );
    }
  });

  it("keeps raw ramp steps out of every Vue component", () => {
    const rawRamp = /(?:primary-\d{2,3}\b|--color-primary-\d+)/g;
    const offenders: string[] = [];

    for (const file of walkVue(APP_DIR)) {
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(rawRamp)) {
        const line = source.slice(0, match.index).split("\n").length;
        offenders.push(
          `${file.slice(ROOT.length + 1)}:${line}: ${match[0]}`,
        );
      }
    }

    expect(offenders).toEqual([]);
  });
});
