import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PALETTE_IDS } from "~/domain/theme/palettes";

/**
 * The store and `tokens.css` must agree on the palette ids: the store writes
 * `data-palette="<id>"` and the stylesheet answers with a selector per id.
 * A palette that exists on only one side is a palette that silently does
 * nothing, so both directions are pinned here.
 *
 * vitest runs from the package root (turbo runs tasks per package), which the
 * path below is relative to.
 */
const tokensCss = readFileSync(
  resolve(process.cwd(), "app/assets/css/tokens.css"),
  "utf8",
);

describe("paletas ↔ tokens.css", () => {
  it("cada paleta que acepta el store tiene sus dos selectores", () => {
    for (const id of PALETTE_IDS) {
      expect(tokensCss, `falta el selector claro de "${id}"`).toContain(
        `:root[data-palette="${id}"]`,
      );
      expect(tokensCss, `falta el selector oscuro de "${id}"`).toContain(
        `:root[data-palette="${id}"].dark`,
      );
    }
  });

  it("tokens.css no define paletas que el store no conoce", () => {
    const declared = [
      ...new Set(
        [...tokensCss.matchAll(/data-palette="([a-z]+)"/g)].map(
          (match) => match[1],
        ),
      ),
    ].sort();

    expect(declared).toEqual([...PALETTE_IDS].sort());
  });
});
