import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DATA_COLOR_TOKENS, dataColorVar } from "~/domain/config/entities";
import * as finance from "~/domain/finance/entities";

/**
 * The data palette has one source (T14: F40, F41, F42).
 *
 * `tokens.css` declares the eight data colours and the config domain names
 * them; the finance domain may only name the token that carries a colour,
 * never restate its value. When the two sides restated the palette, a chart
 * legend and its series could disagree and nothing failed, which is what
 * these assertions pin: the TypeScript palette is made of `var(--color-data-*)`
 * references that the stylesheet actually declares, and the fallback is one
 * of those tokens instead of a hardcoded hex.
 *
 * Alpha is asserted too: a tint is a `color-mix()` expression, so it keeps
 * compositing whatever the colour is (a token reference or a stored legacy
 * literal). Appending an alpha suffix to a hex only works while the colour is
 * a six digit hex, which the token layer is not.
 *
 * vitest runs from the package root (turbo runs the tasks per package), so
 * the stylesheet is resolved from `process.cwd()`.
 */

const TOKENS_CSS = [
  resolve(process.cwd(), "app/assets/css/tokens.css"),
  resolve(process.cwd(), "apps/web/app/assets/css/tokens.css"),
].find((candidate) => existsSync(candidate))!;

/** The stylesheet without its comments: the assertions are about declarations. */
const DECLARATIONS = readFileSync(TOKENS_CSS, "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

/**
 * The names of the data tokens the stylesheet declares.
 *
 * `--color-data-blue-fg` is not one of them: the regex needs the colon right
 * after the name, and the foreground tokens carry a `-fg` suffix.
 */
const DECLARED = [...DECLARATIONS.matchAll(/--color-data-([a-z]+):/g)]
  .map((match) => match[1]!)
  .sort();

/** A reference to a declared data token. */
const TOKEN_VAR = /^var\(--color-data-[a-z]+\)$/;

/** The token name of a `var(--color-data-<name>)` reference. */
function tokenName(reference: string): string {
  return reference.slice("var(--color-data-".length, -1);
}

describe("the data palette has one source (F40)", () => {
  it("the stylesheet declares exactly the eight tokens of the config domain", () => {
    expect(DECLARED).toEqual(
      [...DATA_COLOR_TOKENS].map((token) => token.replace("data-", "")).sort(),
    );
  });

  it("the finance palette names tokens instead of restating hex values", () => {
    const palette = finance.DATA_COLORS;

    expect(palette).toHaveLength(8);
    for (const color of palette) {
      expect(color, `"${color}" is not a data token reference`).toMatch(
        TOKEN_VAR,
      );
    }
    expect(palette.map(tokenName).sort()).toEqual(DECLARED);
  });

  it("a category colour is one of the declared tokens", () => {
    const color = finance.categoryColor("Software");

    expect(color).toMatch(TOKEN_VAR);
    expect(DECLARED).toContain(tokenName(color));
  });

  it("a stored legacy hex paints the canonical token", () => {
    for (const stored of finance.ACCOUNT_COLORS) {
      expect(
        finance.accountColorVar(stored),
        `the stored value "${stored}" does not paint a declared token`,
      ).toMatch(TOKEN_VAR);
    }
  });

  it("the fallback of an entity without colour is a token (F41)", () => {
    expect(finance.ACCOUNT_FALLBACK_COLOR).toBe(dataColorVar(null));
    expect(finance.ACCOUNT_FALLBACK_COLOR).toMatch(TOKEN_VAR);
    expect(finance.accountColorVar(null)).toBe(dataColorVar(null));
  });

  it("a stored literal that is not part of the palette passes through", () => {
    expect(finance.accountColorVar("#123456")).toBe("#123456");
    expect(finance.accountColorVar("rebeccapurple")).toBe("rebeccapurple");
  });
});

describe("alpha composites instead of concatenating (F42)", () => {
  it("tints a token with color-mix", () => {
    expect(finance.dataColorTint("var(--color-data-blue)")).toBe(
      "color-mix(in oklch, var(--color-data-blue) 10%, transparent)",
    );
  });

  it("tints a stored legacy literal with color-mix", () => {
    expect(finance.dataColorTint("#3b82f6")).toBe(
      "color-mix(in oklch, #3b82f6 10%, transparent)",
    );
  });

  it("never appends an alpha suffix to a hex", () => {
    const tint = finance.dataColorTint(finance.categoryColor("Software"));

    expect(tint.startsWith("color-mix(")).toBe(true);
    expect(tint).not.toMatch(/#[0-9a-f]{6}[0-9a-f]{2}\b/i);
  });
});
