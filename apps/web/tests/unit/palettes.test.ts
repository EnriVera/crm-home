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

/**
 * The same file without its comments: the assertions below are about what the
 * stylesheet *declares*, and a comment that mentions an old syntax (the
 * anchors, for instance) is not a declaration.
 */
const declarations = tokensCss.replace(/\/\*[\s\S]*?\*\//g, "");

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
 * The derived tokens must not depend on a mix anchor.
 *
 * In `color-mix(in oklch, …)` the hue of the second colour is interpolated: a
 * hue of `0` with chroma `0` is a real 0° and it rotated every derived token
 * toward yellow — the dark `--primary-hover` resolved to hue 116.67° instead
 * of 149.57°, measured in Chromium (611c827). A hue of `none` is powerless
 * but not portable: the `zone` of the Tokyo palette painted reddish in
 * Playwright's Chromium while the browser of the Gentle Shell app kept the
 * hue (L24).
 *
 * The derived tokens use the relative colour syntax instead: the origin
 * colour carries its own hue and chroma and only the lightness moves, so
 * there is nothing to interpolate and every browser agrees. This test pins
 * that syntax, because jsdom does not compute it.
 */
describe("los tokens derivados no dependen de un ancla de color-mix", () => {
  it("no quedan las anclas de mezcla", () => {
    expect(declarations).not.toContain("--mix-black");
    expect(declarations).not.toContain("--mix-white");
  });

  it("el único color-mix() que queda mezcla con transparent", () => {
    const mixes = [...declarations.matchAll(/color-mix\([^;]*\)/g)].map(
      (match) => match[0],
    );

    expect(mixes.length).toBeGreaterThan(0);
    for (const mix of mixes) {
      expect(mix, `color-mix(${mix}) mezcla con un color que no es transparent`).toContain(
        "transparent",
      );
    }
  });

  it("zone, fill, hover y primary-hover se derivan con la sintaxis relativa", () => {
    for (const name of ["zone", "fill", "hover", "primary-hover"]) {
      const declared = [
        ...declarations.matchAll(new RegExp(`--${name}:\\s*([^;]+);`, "g")),
      ].map((match) => match[1]!.trim());

      expect(declared.length, `${name} no está declarado`).toBeGreaterThan(0);
      for (const value of declared) {
        expect(
          value,
          `--${name} = "${value}": un token derivado no se interpola`,
        ).toMatch(/^oklch\(from var\(--[a-z-]+\) /);
      }
    }
  });
});
