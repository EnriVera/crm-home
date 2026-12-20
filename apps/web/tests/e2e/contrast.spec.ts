import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

/**
 * S16: the WCAG 2.2 AA contrast of the 7 palettes and the 2 themes
 * (DESIGN.md §2.4).
 *
 * S6: `rule` (the 1 px line, the only boundary of the inputs, the cards and
 * the cells of the OTP) is asserted at 3:1 against every surface it is
 * drawn on (WCAG 1.4.11, spike `odd/tasks/prd-v5-primevue-spike.md`).
 *
 * The contrast is **measured**, not estimated: the tokens are resolved in
 * the browser (jsdom does not compute `color-mix()` nor the relative colour
 * syntax, so the value of the CSS is not the value that is seen) and every
 * pair is converted to sRGB with a 1x1 canvas before the luminances are
 * compared.
 *
 * The page that is measured carries **only** `tokens.css`: nothing of the
 * PrimeVue theme, nothing of the background of the app. What is measured is
 * the stylesheet, as it is on the disk.
 */

/** A file of the `apps/web` package, from either of the two roots. */
function appFile(...segments: string[]): string {
  const roots = [
    resolve(process.cwd(), "app"),
    resolve(process.cwd(), "apps/web/app"),
  ];
  for (const root of roots) {
    const path = resolve(root, ...segments);
    if (existsSync(path)) return path;
  }
  throw new Error(
    `No se encontró ${segments.join("/")} (probados: ${roots.join(", ")}). ` +
      "El test se corre desde apps/web.",
  );
}

/** The stylesheet, as it is on the disk (L17). */
function readTokensCss(): string {
  return readFileSync(appFile("assets/css/tokens.css"), "utf8");
}

const CSS = readTokensCss();

const PALETTES = ["neutro", "nord", "catppuccin", "gruvbox", "solarized", "tokyo", "one"];
const THEMES = ["light", "dark"];

/** A pair: [token] or [token, alpha, token, alpha, ...]. */
type Spec = (string | number)[];

const TEXT = 4.5;
const NONTEXT = 3;

interface Pair {
  label: string;
  foreground: Spec;
  background: Spec;
  threshold: number;
  /** `false` = advisory: it is reported, but it does not break the test (see below). */
  blocking: boolean;
}

/**
 * The pairs DESIGN.md §2.4 demands.
 *
 * `error-foreground` is the label of the solid error button: in the light
 * theme it is white and in the dark one it is almost black, because the red
 * of the dark theme is light and the white on it did not reach 4.5:1.
 */
const PAIRS: Pair[] = [];

/** The body and the secondary text over every surface (DESIGN.md §2.4). */
for (const foreground of ["text-primary", "text-secondary"]) {
  for (const background of [
    "background",
    "sidebar",
    "zone",
    "surface",
    "fill",
    "hover",
    "selected",
  ]) {
    PAIRS.push({
      label: `${foreground} on ${background}`,
      foreground: [foreground],
      background: [background],
      threshold: TEXT,
      blocking: true,
    });
  }
}

/** The label over the fill of the primary. */
PAIRS.push({
  label: "primary-foreground on primary",
  foreground: ["primary-foreground"],
  background: ["primary"],
  threshold: TEXT,
  blocking: true,
});

/**
 * The global accent over the page (T2, D1, S8). Before the accent became
 * global every palette cleared 4.69:1, so the floor is the 4.5:1 text
 * threshold.
 */
PAIRS.push({
  label: "primary on background",
  foreground: ["primary"],
  background: ["background"],
  threshold: TEXT,
  blocking: true,
});
PAIRS.push({
  label: "primary-foreground on primary-hover",
  foreground: ["primary-foreground"],
  background: ["primary-hover"],
  threshold: TEXT,
  blocking: true,
});

/** The green as text (the active nav item, the links, the success). */
for (const background of ["background", "surface", "selected", "zone", "sidebar", "fill"]) {
  PAIRS.push({
    label: `primary-text on ${background}`,
    foreground: ["primary-text"],
    background: [background],
    threshold: TEXT,
    blocking: true,
  });
}

/** The error as text, over the page and over its own chip. */
for (const background of ["background", "surface", "zone", "fill"]) {
  PAIRS.push({
    label: `error on ${background}`,
    foreground: ["error"],
    background: [background],
    threshold: TEXT,
    blocking: true,
  });
}
PAIRS.push({
  label: "error on error-fill chip over background",
  foreground: ["error"],
  background: ["error-fill", 1, "background"],
  threshold: TEXT,
  blocking: true,
});
PAIRS.push({
  label: "error on error-fill chip over surface",
  foreground: ["error"],
  background: ["error-fill", 1, "surface"],
  threshold: TEXT,
  blocking: true,
});

/** The label of the solid error button (client-drawer.vue). */
PAIRS.push({
  label: "error-foreground on error",
  foreground: ["error-foreground"],
  background: ["error"],
  threshold: TEXT,
  blocking: true,
});

/** The warning as text, over the page and over its own chip. */
for (const background of ["background", "zone", "surface"]) {
  PAIRS.push({
    label: `warning on ${background}`,
    foreground: ["warning"],
    background: [background],
    threshold: TEXT,
    blocking: true,
  });
}
PAIRS.push({
  label: "warning on warning chip over surface",
  foreground: ["warning"],
  background: ["warning", 0.1, "surface"],
  threshold: TEXT,
  blocking: true,
});
PAIRS.push({
  label: "warning on warning chip over zone",
  foreground: ["warning"],
  background: ["warning", 0.1, "zone"],
  threshold: TEXT,
  blocking: true,
});

/** The non-textual ones: the focus ring (DESIGN.md §2.4). */
for (const background of [
  "background",
  "surface",
  "sidebar",
  "selected",
  "zone",
  "fill",
  "hover",
]) {
  PAIRS.push({
    label: `focus on ${background}`,
    foreground: ["focus"],
    background: [background],
    threshold: NONTEXT,
    blocking: true,
  });
}

/**
 * The border of the warning chip (transfer-drawer.vue) is its only boundary,
 * so it has to reach 3:1 against the background of the chip and against the
 * surface that surrounds it.
 */
PAIRS.push({
  label: "warning border on warning chip",
  foreground: ["warning"],
  background: ["warning", 0.1, "surface"],
  threshold: NONTEXT,
  blocking: true,
});
PAIRS.push({
  label: "warning border on surface",
  foreground: ["warning"],
  background: ["surface"],
  threshold: NONTEXT,
  blocking: true,
});

/**
 * `rule` (the 1 px line) is the **only** boundary of the controls that use
 * it: the inputs, the cards and the cells of the OTP. WCAG 1.4.11 asks for
 * 3:1 for the border that replaces a perceivable outline, so it has to
 * reach that contrast against every surface it is drawn on (S6 of the spike
 * `odd/tasks/prd-v5-primevue-spike.md`).
 *
 * The owner chose to **raise its alpha** instead of dropping the line and
 * leaving it to the surface and its shadow (L2 of the spike): the line
 * weighs more and the system reads less subtle, but the boundary is seen.
 */
for (const background of [
  "background",
  "sidebar",
  "zone",
  "surface",
  "fill",
  "selected",
]) {
  PAIRS.push({
    label: `rule on ${background}`,
    foreground: ["rule"],
    background: [background],
    threshold: NONTEXT,
    blocking: true,
  });
}

/**
 * Advisory, not a break: `error-fill` is the **background** of the error
 * chip, not a boundary (the border of the chip comes from `--error`, which
 * is measured as text above). It is measured and reported, but it does not
 * break the test.
 */
for (const background of ["background", "sidebar", "surface", "selected"]) {
  PAIRS.push({
    label: `error-fill on ${background}`,
    foreground: ["error-fill"],
    background: [background],
    threshold: NONTEXT,
    blocking: false,
  });
}

/**
 * The soft pair (DESIGN.md §2.4): `primary-text` over `primary-subtle`.
 *
 * Measured over the seven palettes and the two themes: it holds over
 * `background` (4.98:1 at worst) and over `surface` (4.65:1 at worst), which
 * are the backdrops the app paints it on, so those two block. It does NOT
 * hold over `selected` (4.07–4.28:1) or `fill` (3.94–4.49:1), so those are
 * advisory: the pair is not painted there, and the measurement stays visible
 * instead of being forgotten the first time someone is tempted.
 */
for (const background of ["background", "surface"]) {
  PAIRS.push({
    label: `primary-text on primary-subtle over ${background}`,
    foreground: ["primary-text"],
    background: ["primary-subtle", 1, background],
    threshold: TEXT,
    blocking: true,
  });
}
for (const background of ["selected", "fill"]) {
  PAIRS.push({
    label: `primary-text on primary-subtle over ${background}`,
    foreground: ["primary-text"],
    background: ["primary-subtle", 1, background],
    threshold: TEXT,
    blocking: false,
  });
}

test("las 7 paletas × 2 temas cumplen el contraste WCAG 2.2 AA", async ({ page }) => {
  await page.setContent(`<style>${CSS}</style><div id="probe"></div>`);

  const { out: measured, missing } = await page.evaluate(
    ({ palettes, themes, names, pairs }) => {
      const probe = document.getElementById("probe") as HTMLElement;
      // A token that is not declared falls back to the inherited colour: the
      // body is painted with a sentinel to tell it apart from a real black.
      document.body.style.color = "rgb(1, 2, 3)";
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;

      type Rgba = [number, number, number, number];

      /** The computed colour, converted to sRGB by the browser itself. */
      const toRgba = (css: string): Rgba => {
        ctx.fillStyle = "rgb(255, 0, 255)";
        ctx.fillStyle = css;
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillRect(0, 0, 1, 1);
        const d = ctx.getImageData(0, 0, 1, 1).data;
        return [d[0], d[1], d[2], d[3]];
      };

      const lin = (v: number) => {
        const c = v / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      };
      const lum = (p: Rgba) =>
        0.2126 * lin(p[0]) + 0.7152 * lin(p[1]) + 0.0722 * lin(p[2]);
      const over = (fg: Rgba, bg: Rgba): Rgba => {
        const a = fg[3] / 255;
        return [
          fg[0] * a + bg[0] * (1 - a),
          fg[1] * a + bg[1] * (1 - a),
          fg[2] * a + bg[2] * (1 - a),
          255,
        ];
      };
      const ratio = (fg: Rgba, bg: Rgba) => {
        const a = lum(fg);
        const b = lum(bg);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      };

      const values: Record<string, Rgba> = {};
      const missing: string[] = [];
      /** `[token, alpha, token, ...]`: the tint is composed over the background. */
      const resolve = (spec: (string | number)[]): Rgba => {
        if (spec.length === 1) return values[spec[0] as string];
        const tint = values[spec[0] as string].slice() as Rgba;
        tint[3] = Math.round(tint[3] * (spec[1] as number));
        return over(tint, resolve(spec.slice(2)));
      };

      const out: {
        palette: string;
        theme: string;
        cells: { pair: string; ratio: number; threshold: number }[];
      }[] = [];

      for (const palette of palettes) {
        for (const theme of themes) {
          document.documentElement.setAttribute("data-palette", palette);
          document.documentElement.classList.toggle("dark", theme === "dark");
          for (const name of names) {
            probe.style.color = `var(--${name})`;
            const rgba = toRgba(getComputedStyle(probe).color);
            if (rgba[0] === 1 && rgba[1] === 2 && rgba[2] === 3) missing.push(name);
            values[name] = rgba;
          }
          out.push({
            palette,
            theme,
            cells: pairs.map(({ label, foreground, background, threshold }) => {
              const b = resolve(background);
              const bgFlat = b[3] === 255 ? b : over(b, [255, 255, 255, 255]);
              const f = resolve(foreground);
              const fgFlat = f[3] === 255 ? f : over(f, bgFlat);
              return {
                pair: label,
                ratio: Math.round(ratio(fgFlat, bgFlat) * 100) / 100,
                threshold,
              };
            }),
          });
        }
      }
      return { out, missing };
    },
    {
      palettes: PALETTES,
      themes: THEMES,
      names: [
        "background",
        "sidebar",
        "zone",
        "surface",
        "fill",
        "hover",
        "selected",
        "text-primary",
        "text-secondary",
        "primary",
        "primary-hover",
        "primary-foreground",
        "primary-subtle",
        "primary-text",
        "focus",
        "error",
        "error-fill",
        "error-foreground",
        "warning",
        "rule",
      ],
      pairs: PAIRS.map(({ label, foreground, background, threshold }) => ({
        label,
        foreground,
        background,
        threshold,
      })),
    },
  );

  const failures = measured.flatMap((combo) =>
    combo.cells
      .filter((cell) => cell.ratio < cell.threshold)
      .map((cell) => ({
        ...cell,
        palette: combo.palette,
        theme: combo.theme,
      })),
  );

  const blocking = failures.filter(
    (failure) => PAIRS.find((pair) => pair.label === failure.pair)?.blocking ?? true,
  );
  const advisory = failures.filter(
    (failure) => !(PAIRS.find((pair) => pair.label === failure.pair)?.blocking ?? true),
  );

  // The full report: what was measured, how much and against which threshold.
  for (const combo of measured) {
    const lines = combo.cells
      .map(
        (cell) =>
          `${cell.pair}: ${cell.ratio.toFixed(2)} (>= ${cell.threshold}) ${
            cell.ratio >= cell.threshold ? "OK" : "FAIL"
          }`,
      )
      .join("\n");
    console.log(`\n=== ${combo.palette} / ${combo.theme} ===\n${lines}`);
  }

  if (advisory.length > 0) {
    console.log(
      `\n=== avisos (fondo del chip de error, no rompe el test) ===\n${advisory
        .map(
          (failure) =>
            `${failure.palette}/${failure.theme}: ${failure.pair} = ${failure.ratio.toFixed(
              2,
            )} < ${failure.threshold}`,
        )
        .join("\n")}`,
    );
  }

  expect(
    blocking,
    blocking
      .map(
        (failure) =>
          `${failure.palette}/${failure.theme}: ${failure.pair} = ${failure.ratio.toFixed(
            2,
          )} < ${failure.threshold}`,
      )
      .join("\n"),
  ).toEqual([]);

  // A token that does not exist cannot be measured: the test says it
  // explicitly instead of measuring the inherited colour by accident.
  expect(
    [...new Set(missing)].sort(),
    "tokens.css no declara los tokens que este test mide",
  ).toEqual([]);
});

/**
 * T2 (D1, S4): the accent is global, not per-palette. The seven palettes
 * declare neutrals only; `--primary` and `--primary-foreground` are the same
 * in every palette of each theme. The light accent is the next darker brand
 * swatch (#166534), not #15803d, because #15803d only reached 3.36:1 on
 * Tokyo's `selected`; #166534 clears 4.5:1 on all seven.
 */
test("el acento es el mismo verde en las 7 paletas", async ({ page }) => {
  await page.setContent(`<style>${CSS}</style><div id="probe"></div>`);

  const measured = await page.evaluate(
    ({ palettes, themes }) => {
      const probe = document.getElementById("probe") as HTMLElement;
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
      const toHex = (css: string) => {
        ctx.fillStyle = "rgb(255, 0, 255)";
        ctx.fillStyle = css;
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillRect(0, 0, 1, 1);
        const d = ctx.getImageData(0, 0, 1, 1).data;
        return (
          "#" +
          [d[0], d[1], d[2]]
            .map((v) => v.toString(16).padStart(2, "0"))
            .join("")
        );
      };
      const out: {
        palette: string;
        theme: string;
        primary: string;
        foreground: string;
      }[] = [];
      for (const theme of themes) {
        for (const palette of palettes) {
          document.documentElement.setAttribute("data-palette", palette);
          document.documentElement.classList.toggle("dark", theme === "dark");
          probe.style.color = "var(--primary)";
          const primary = toHex(getComputedStyle(probe).color);
          probe.style.color = "var(--primary-foreground)";
          const foreground = toHex(getComputedStyle(probe).color);
          out.push({ palette, theme, primary, foreground });
        }
      }
      return out;
    },
    { palettes: PALETTES, themes: THEMES },
  );

  const expected = { light: "#166534", dark: "#22c55e" };
  for (const theme of THEMES) {
    const rows = measured.filter((row) => row.theme === theme);
    expect(
      [...new Set(rows.map((row) => row.primary))],
      `el acento debe ser el mismo en las 7 paletas (${theme})`,
    ).toEqual([expected[theme]]);
    expect(
      [...new Set(rows.map((row) => row.foreground))].length,
      `primary-foreground debe ser global (${theme})`,
    ).toBe(1);
  }
});

/**
 * The two components that paint with these tokens cannot go back to a fixed
 * colour.
 *
 * The solid error button needs a label that depends on the theme (white in
 * the light one, almost black in the dark one: the red of the error theme
 * is light) and the border of the warning chip is its only boundary, so it
 * cannot be a tint at 40 %.
 */
test("los componentes que pintan con estos tokens usan los tokens", () => {
  const clientDrawer = readFileSync(
    appFile("ui/organisms/client-drawer.vue"),
    "utf8",
  );
  expect(clientDrawer).toContain("bg-error");
  expect(clientDrawer).toContain("text-error-foreground");
  expect(clientDrawer).not.toContain("text-white");

  const transferDrawer = readFileSync(
    appFile("ui/organisms/finance-drawers/transfer-drawer.vue"),
    "utf8",
  );
  expect(transferDrawer).toContain("border-warning");
  expect(transferDrawer).not.toContain("border-warning/40");
});
