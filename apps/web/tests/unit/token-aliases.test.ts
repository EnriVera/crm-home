import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * One value has one name (T4, S1).
 *
 * `main.css` maps the tokens of `tokens.css` into the theme of Tailwind under
 * the semantic names of DESIGN.md §2. The legacy alias set named the same
 * values a second time, so two components could paint the same colour with
 * different utilities and the consistency findings of the audit could never be
 * closed. The alias declarations are gone and this test keeps them out: a
 * `@theme` entry that shadows the semantic set with an old name fails here.
 *
 * The scope is `main.css` only. The leftovers in the finance drawers are swept
 * by the owner of that surface, and the utilities themselves are banned by the
 * third guard of `eslint.config.ts`.
 */

const MAIN_CSS = resolve(process.cwd(), "app/assets/css/main.css");

/** The theme names the app used before the semantic set of DESIGN.md §2. */
const LEGACY_ALIASES = [
  "--color-bg",
  "--color-surface-2",
  "--color-border",
  "--color-text",
  "--color-text-2",
  "--color-accent",
  "--color-accent-hover",
  "--color-accent-fg",
  "--color-success",
];

/** The semantic names of DESIGN.md §2 that every component paints with. */
const SEMANTIC = [
  "--color-background",
  "--color-sidebar",
  "--color-zone",
  "--color-surface",
  "--color-fill",
  "--color-hover",
  "--color-selected",
  "--color-text-primary",
  "--color-text-secondary",
  "--color-primary",
  "--color-primary-hover",
  "--color-primary-foreground",
  "--color-primary-subtle",
  "--color-primary-text",
  "--color-focus",
  "--color-error",
  "--color-error-fill",
  "--color-error-foreground",
  "--color-warning",
  "--color-rule",
];

/** The declarations of the theme block: the name of every `--color-*` entry. */
function themeDeclarations(source: string): string[] {
  return [...source.matchAll(/^\s*(--color-[a-z0-9-]+)\s*:/gm)].map(
    (match) => match[1]!,
  );
}

describe("the token aliases of main.css (T4, S1)", () => {
  const source = readFileSync(MAIN_CSS, "utf8");
  const declared = themeDeclarations(source);

  it("declares no legacy alias", () => {
    const offenders = declared.filter((name) => LEGACY_ALIASES.includes(name));

    expect(offenders).toEqual([]);
  });

  it("keeps the semantic set and the brand ramp mapped", () => {
    for (const name of SEMANTIC) {
      expect(declared, name).toContain(name);
    }

    // The ramp stays for the preset of PrimeVue (T3, D2), not for components.
    for (const step of ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900"]) {
      expect(declared, `--color-primary-${step}`).toContain(
        `--color-primary-${step}`,
      );
    }
  });
});
