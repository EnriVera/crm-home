import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The density of the screens of this pass (T11, F54, S1).
 *
 * The vocabulary of the app draws its controls at 32 px, with the flat
 * radius of the vocabulary (`rounded-md`), and its rows come from the
 * shared list. A screen that draws a pill of 40 px and a row of its own is
 * a screen that breathes more than the tool it is: this is the guard that
 * says so, so the density of a screen is not a matter of taste.
 *
 * The guard reads the source: the control of a screen is written in its
 * template, and a class that says "40 px" or "pill" is written there too.
 */
const VIEWS = ["app/ui/views/tasks.vue", "app/ui/views/dashboard.vue"];

/**
 * A control of the template, with its attributes. A quoted attribute is
 * matched as a whole, because its value can hold a `>` (a ternary of the
 * pressed state of a chip).
 */
const CONTROL =
  /<(button|input|select|textarea|NuxtLink)\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;

describe("la densidad de las pantallas de esta pasada", () => {
  for (const file of VIEWS) {
    const source = readFileSync(resolve(process.cwd(), file), "utf8");

    it(`${file} dibuja sus controles a 32 px y sin pastilla`, () => {
      for (const [, tag, attributes] of source.matchAll(CONTROL)) {
        expect(attributes, `${file}: <${tag}>`).not.toContain("rounded-full");
        expect(attributes, `${file}: <${tag}>`).not.toContain("h-10");
        expect(attributes, `${file}: <${tag}>`).not.toContain("py-2.5");
      }
    });

    /**
     * The rows of the app are the shared `<RecordRow>`: a screen that
     * writes its own `<li>` writes its own spacing, its own hover and its
     * own focus, which is what the vocabulary was made to stop.
     */
    it(`${file} no dibuja sus propias filas`, () => {
      expect(source).not.toMatch(/<li\b/);
    });
  }
});
