import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * PrimeVue is removed (T16, D6).
 *
 * The library was installed, themed and tested, and no component of the
 * product used it. The four packages, the vendor wrapper, the preset, the
 * module registration and the CSS imports are gone, and this suite is the
 * regression: nothing comes back through the door it left by.
 *
 * vitest runs from the package root (turbo runs the tasks per package), which
 * the paths below are relative to.
 */

const ROOT = process.cwd();
const APP_DIR = resolve(ROOT, "app");

/** The packages the removal takes out of `package.json`. */
const REMOVED_PACKAGES = [
  "primevue",
  "@primevue/nuxt-module",
  "@primeuix/themes",
  "tailwindcss-primeui",
];

/** An import of a removed package, whatever the form of the statement. */
const IMPORT_PATTERN =
  /(?:from|import)\s*\(?\s*["'](?:primevue|@primeuix)[^"']*["']|require\(\s*["'](?:primevue|@primeuix)[^"']*["']\s*\)/;

/** Every source file of `app/`, whatever its depth. */
function walk(directory: string): string[] {
  const out: string[] = [];

  for (const entry of readdirSync(directory)) {
    const full = join(directory, entry);
    if (statSync(full).isDirectory()) {
      out.push(...walk(full));
    } else if (/\.(ts|vue|mjs|js)$/.test(entry)) {
      out.push(full);
    }
  }

  return out;
}

describe("PrimeVue is removed (T16, D6)", () => {
  it("no file under app/ imports primevue or @primeuix", () => {
    const offenders = walk(APP_DIR)
      .filter((file) => IMPORT_PATTERN.test(readFileSync(file, "utf8")))
      .map((file) => file.slice(ROOT.length + 1));

    expect(offenders).toEqual([]);
  });

  it("package.json lists none of the four packages", () => {
    const manifest = JSON.parse(
      readFileSync(resolve(ROOT, "package.json"), "utf8"),
    ) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const declared = {
      ...manifest.dependencies,
      ...manifest.devDependencies,
    };

    expect(REMOVED_PACKAGES.filter((name) => name in declared)).toEqual([]);
  });

  it("main.css does not mention primevue", () => {
    const source = readFileSync(
      resolve(APP_DIR, "assets/css/main.css"),
      "utf8",
    );

    expect(source).not.toMatch(/primevue/i);
    expect(source).not.toMatch(/tailwindcss-primeui/);
  });

  it("the vendor wrapper is gone", () => {
    expect(existsSync(resolve(APP_DIR, "shared/vendor/primevue"))).toBe(false);
  });

  it("nuxt.config.ts registers no primevue module", () => {
    const source = readFileSync(resolve(ROOT, "nuxt.config.ts"), "utf8");

    expect(source).not.toMatch(/@primevue\/nuxt-module/);
    expect(source).not.toMatch(/PRIMEUI_LICENSE/);
  });
});
