import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * No component paints with a raw brand ramp step (T16, D6).
 *
 * The `--color-primary-50..900` ramp existed only for the preset of PrimeVue
 * (T3, D2) and left with it, so no token declares those steps any more. The
 * guard stays: a `.vue` file that names a raw step (`primary-500`,
 * `--color-primary-500`) asks for a colour nothing declares, and a utility
 * that paints nothing is the defect this test catches before it reaches a
 * screen.
 *
 * The scope is every `.vue` file under `app/` on purpose: the fixtures under
 * `tests/` are not production usages, so they are not scanned here.
 */

const ROOT = process.cwd();
const APP_DIR = resolve(ROOT, "app");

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

describe("no raw brand ramp step in a component (T16, D6)", () => {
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
