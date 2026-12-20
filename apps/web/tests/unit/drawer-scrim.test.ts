import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The scrim of the drawer (F47, T10, S1).
 *
 * The veil that dims the page behind the panel was the last colour of the
 * app that was not a token: `bg-black/40` in `edit-drawer.vue`, the live
 * exception of DESIGN.md §8 and §12. It is a token of `tokens.css` now, and
 * the veil is painted with it.
 *
 * The token is **measured**, not eyeballed. The page behind the panel has
 * to stop competing with it, and the way to say that in a number is the
 * contrast of the page's own body text (`--text-primary` over
 * `--background`) once the veil is on top: it has to fall below the 4.5:1
 * text floor of WCAG AA in the seven palettes and the two themes. A page
 * that can still be read is a page that is still competing.
 *
 * `tests/e2e/contrast.spec.ts` does NOT measure this token: its list of
 * names is fixed and `--scrim` is not in it, so the floor below is the one
 * that holds the token.
 */

const TOKENS_CSS = resolve(process.cwd(), "app/assets/css/tokens.css");
const EDIT_DRAWER = resolve(process.cwd(), "app/ui/organisms/edit-drawer.vue");

const CSS = readFileSync(TOKENS_CSS, "utf8");
const EDIT_DRAWER_SOURCE = readFileSync(EDIT_DRAWER, "utf8");

const PALETTES = [
  "neutro",
  "nord",
  "catppuccin",
  "gruvbox",
  "solarized",
  "tokyo",
  "one",
];
const THEMES = ["light", "dark"];

/** The text floor of WCAG AA. */
const TEXT_FLOOR = 4.5;

type Rgb = [number, number, number];

/** The stylesheet without its comments: the blocks are what is measured. */
const CLEAN = CSS.replace(/\/\*[\s\S]*?\*\//g, "");

/** The blocks of the stylesheet: their selector and their body. */
function blocks(): { selector: string; body: string }[] {
  return [...CLEAN.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
    selector: match[1]!.trim(),
    body: match[2]!,
  }));
}

/** The body of the block of a palette in a theme. */
function blockFor(palette: string, theme: string): string {
  const found = blocks().filter(({ selector }) => {
    const ofPalette = selector.includes(`data-palette="${palette}"`);
    const isDark = selector.includes(".dark");
    return theme === "dark" ? ofPalette && isDark : ofPalette && !isDark;
  });

  if (found.length !== 1) {
    throw new Error(
      `la paleta ${palette} en ${theme} tiene ${found.length} bloques`,
    );
  }
  return found[0]!.body;
}

/** The value of a token inside a block. */
function token(body: string, name: string): string {
  const match = body.match(new RegExp(`--${name}:\\s*([^;]+);`));
  if (!match) throw new Error(`el bloque no declara --${name}`);
  return match[1]!.trim();
}

/** The sRGB transfer function. */
function gamma(y: number): number {
  return y <= 0.0031308 ? 12.92 * y : 1.055 * y ** (1 / 2.4) - 0.055;
}

/**
 * The sRGB of a neutral of the app.
 *
 * Six palettes declare theirs in hex; Neutro declares them in
 * `oklch(L 0 0)`, a grey: for a grey the Oklab lightness is the cube root
 * of the relative luminance, so the conversion is exact and needs no
 * colour library.
 */
function srgb(value: string): Rgb {
  const hex = value.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = Number.parseInt(hex[1]!, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  const oklch = value.match(/^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/);
  if (oklch) {
    if (Number(oklch[2]) !== 0) {
      throw new Error(`el test solo convierte grises: ${value}`);
    }
    const channel = gamma(Number(oklch[1]) ** 3) * 255;
    return [channel, channel, channel];
  }

  throw new Error(`el test no sabe leer el color ${value}`);
}

/** The relative luminance of an sRGB colour (WCAG 2.x). */
function luminance([r, g, b]: Rgb): number {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** The contrast ratio of two sRGB colours. */
function contrast(a: Rgb, b: Rgb): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** The veil of the scrim: a black at an alpha. */
function scrim(): { color: Rgb; alpha: number } {
  const declarations = [
    ...CLEAN.matchAll(/(?:^|[^-])--scrim:\s*([^;]+);/g),
  ].map((match) => match[1]!.trim());

  if (declarations.length !== 1) {
    throw new Error(
      `el scrim tiene que ser un token global (una declaración): hay ${declarations.length}`,
    );
  }

  const veil = declarations[0]!.match(
    /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*\/\s*([\d.]+)%\s*\)$/,
  );
  if (!veil) {
    throw new Error(`el scrim tiene que ser un velo negro con alfa: ${declarations[0]}`);
  }

  const alpha = Number(veil[4]) / 100;
  if (alpha <= 0 || alpha >= 1) {
    throw new Error(`el velo tiene que dejar ver la página: ${declarations[0]}`);
  }

  return {
    color: [Number(veil[1]), Number(veil[2]), Number(veil[3])],
    alpha,
  };
}

/** The colour of the page under the veil. */
function veiled(color: Rgb, veil: { color: Rgb; alpha: number }): Rgb {
  return color.map(
    (channel, index) =>
      channel * (1 - veil.alpha) + veil.color[index]! * veil.alpha,
  ) as Rgb;
}

describe("el scrim del drawer (F47)", () => {
  it("tokens.css declara el scrim como un token global", () => {
    const veil = scrim();

    expect(veil.color).toEqual([0, 0, 0]);
    expect(veil.alpha).toBeGreaterThan(0);
    expect(veil.alpha).toBeLessThan(1);
  });

  it("el velo se pinta con el token y no con un color fijo", () => {
    // The veil paints the semantic utility of the token of `tokens.css`
    // (`--color-scrim: var(--scrim)` in `main.css`): no colour is written
    // in the markup, and no arbitrary value stands in for the utility.
    expect(EDIT_DRAWER_SOURCE).toContain("bg-scrim");
    expect(EDIT_DRAWER_SOURCE).not.toContain("bg-black");
    expect(EDIT_DRAWER_SOURCE).not.toContain("bg-[var(--scrim)]");
    expect(
      readFileSync(resolve(process.cwd(), "app/assets/css/main.css"), "utf8"),
    ).toContain("--color-scrim: var(--scrim)");
  });

  /**
   * The floor, over the seven palettes and the two themes: the body text
   * of the page, under the veil, is not a readable text any more. The
   * page behind the panel stops competing with the panel.
   */
  it("la página detrás del panel deja de competir en las 7 paletas × 2 temas", () => {
    const veil = scrim();
    const measured: string[] = [];

    for (const palette of PALETTES) {
      for (const theme of THEMES) {
        const body = blockFor(palette, theme);
        const background = srgb(token(body, "background"));
        const text = srgb(token(body, "text-primary"));

        const ratio = contrast(
          veiled(text, veil),
          veiled(background, veil),
        );
        measured.push(`${palette}/${theme}: ${ratio.toFixed(2)}:1`);

        expect(
          ratio,
          `${palette}/${theme}: la página detrás del panel todavía se lee (${ratio.toFixed(2)}:1)`,
        ).toBeLessThan(TEXT_FLOOR);
      }
    }

    // The measurement is left in the log of the test: the floor is a
    // number, not an opinion.
    console.log(`scrim medido: ${measured.join(", ")}`);
  });
});
