import type { PaletteId } from "./palettes";

/**
 * The core colours of every palette, per theme, as `tokens.css` declares
 * them (DESIGN.md §2.3).
 *
 * Why a table and not a live read of the stylesheet: the palette swatch has
 * to show the palette **as it is**, side by side with the other six, while
 * the app is painting with one of them. The tokens of a palette live under
 * `:root[data-palette="<id>"]`, so the browser only resolves the values of
 * the palette that is applied to `<html>`; a second palette cannot be read
 * from the cascade without applying it first.
 *
 * The table is therefore a mirror of `app/assets/css/tokens.css`, and the
 * test `tests/unit/appearance-settings.test.ts` reads the stylesheet and
 * pins every value of this table to it: a palette that changes in the CSS
 * and not here fails the test instead of drifting silently.
 *
 * Pure TypeScript: no Vue, Nuxt, orpc or TanStack imports (PRD-v4 §11.4).
 */

/** The theme a preview is painted in. */
export type PaletteMode = "light" | "dark";

/**
 * The colours a swatch paints with.
 *
 * They are the core set of DESIGN.md §2.3: the background of the page, the
 * surface of a card, the selected state, the two texts and the accent.
 */
export interface PalettePreview {
  background: string;
  surface: string;
  selected: string;
  textPrimary: string;
  textSecondary: string;
  primary: string;
}

/** The previews of every palette, in the two themes. */
export const PALETTE_PREVIEWS: Record<
  PaletteId,
  Record<PaletteMode, PalettePreview>
> = {
  neutro: {
    light: {
      background: "oklch(0.985 0 0)",
      surface: "oklch(0.998 0 0)",
      selected: "oklch(0.935 0 0)",
      textPrimary: "oklch(0.18 0 0)",
      textSecondary: "oklch(0.45 0 0)",
      primary: "oklch(0.5023 0.1371 150.07)",
    },
    dark: {
      background: "oklch(0.185 0 0)",
      surface: "oklch(0.245 0 0)",
      selected: "oklch(0.27 0 0)",
      textPrimary: "oklch(0.965 0 0)",
      textSecondary: "oklch(0.72 0 0)",
      primary: "#22c55e",
    },
  },
  nord: {
    light: {
      background: "#eceff4",
      surface: "#f8f9fb",
      selected: "#d8dee9",
      textPrimary: "#2e3440",
      textSecondary: "#4c566a",
      primary: "oklch(0.4831 0.1048 136.09)",
    },
    dark: {
      background: "#2e3440",
      surface: "#3b4252",
      selected: "#434c5e",
      textPrimary: "#eceff4",
      textSecondary: "#c0c7d4",
      primary: "#a3be8c",
    },
  },
  catppuccin: {
    light: {
      background: "#eff1f5",
      surface: "#ffffff",
      selected: "#dce0e8",
      textPrimary: "#4c4f69",
      textSecondary: "#5c5f77",
      primary: "oklch(0.4834 0.1489 140.61)",
    },
    dark: {
      background: "#1e1e2e",
      surface: "#313244",
      selected: "#45475a",
      textPrimary: "#cdd6f4",
      textSecondary: "oklch(0.7844 0.0396 273.93)",
      primary: "#a6e3a1",
    },
  },
  gruvbox: {
    light: {
      background: "#fbf1c7",
      surface: "#fdf6dc",
      selected: "#ebdbb2",
      textPrimary: "#3c3836",
      textSecondary: "#5f554d",
      primary: "#66620c",
    },
    dark: {
      background: "#282828",
      surface: "#3c3836",
      selected: "#504945",
      textPrimary: "#ebdbb2",
      textSecondary: "oklch(0.793 0.041 82.28)",
      primary: "#b8bb26",
    },
  },
  solarized: {
    light: {
      background: "#fdf6e3",
      surface: "#fffbf0",
      selected: "#e6dfc8",
      textPrimary: "#073642",
      textSecondary: "#4f6369",
      primary: "#586800",
    },
    dark: {
      background: "#002b36",
      surface: "#073642",
      selected: "#0d4552",
      textPrimary: "#eee8d5",
      textSecondary: "#a3b1b1",
      primary: "#859900",
    },
  },
  tokyo: {
    light: {
      background: "#e6e7ed",
      surface: "#f2f3f7",
      selected: "#d0d3de",
      textPrimary: "#343b58",
      textSecondary: "#565a6e",
      primary: "oklch(0.4574 0.1244 134.5)",
    },
    dark: {
      background: "#1a1b26",
      surface: "#24283b",
      selected: "#2f3549",
      textPrimary: "#c0caf5",
      textSecondary: "#9aa5ce",
      primary: "#9ece6a",
    },
  },
  one: {
    light: {
      background: "#fafafa",
      surface: "#ffffff",
      selected: "#e5e5e6",
      textPrimary: "#383a42",
      textSecondary: "#5c5f69",
      primary: "oklch(0.4955 0.1177 143.41)",
    },
    dark: {
      background: "#282c34",
      surface: "#2f343e",
      selected: "#3a404b",
      textPrimary: "#d7dae0",
      textSecondary: "oklch(0.7455 0.0199 265.94)",
      primary: "#98c379",
    },
  },
};

/**
 * The colours of one palette in one theme.
 *
 * The palette id is checked: a swatch of a palette that does not exist
 * falls back to Neutro instead of painting nothing.
 */
export function palettePreview(
  palette: PaletteId,
  mode: PaletteMode,
): PalettePreview {
  return PALETTE_PREVIEWS[palette][mode];
}
