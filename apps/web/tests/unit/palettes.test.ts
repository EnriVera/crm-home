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

/**
 * The mix anchors decide the hue of every derived token.
 *
 * In `color-mix(in oklch, …)` a hue is only powerless when it is written
 * `none`; a hue of `0` with chroma `0` is a real 0° that gets interpolated.
 * With `oklch(1 0 0)` as the dark anchor, `--primary-hover` of the default
 * palette resolved to hue 116.67° instead of 149.57° — a yellow-green focus
 * ring, measured in Chromium. The anchors therefore carry `none`, and the
 * derived tokens keep the hue of the colour they derive from.
 */
describe("anclas de color-mix", () => {
  const anchors = [
    ["--mix-black", /--mix-black:\s*([^;]+);/],
    ["--mix-white", /--mix-white:\s*([^;]+);/],
  ] as const;

  for (const [name, pattern] of anchors) {
    it(`${name} declara el matiz como none, no como 0`, () => {
      const value = tokensCss.match(pattern)?.[1]?.trim();

      expect(value, `${name} no está declarada en tokens.css`).toBeDefined();
      expect(
        value,
        `${name} = "${value}": un matiz 0 rota el matiz de todo token derivado`,
      ).toMatch(/^oklch\(\s*[01]\s+0\s+none\s*\)$/);
    });
  }
});
