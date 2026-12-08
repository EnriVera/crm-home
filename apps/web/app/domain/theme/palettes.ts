/**
 * The selectable colour palettes (DESIGN.md §2.3, §5).
 *
 * The id is the value of the `data-palette` attribute on `<html>`: no
 * attribute means Neutro. The theme store accepts exactly these seven ids and
 * `assets/css/tokens.css` defines a matching pair of selectors for each of
 * them (`:root[data-palette="<id>"]` and `:root[data-palette="<id>"].dark`).
 * The test `tests/unit/palettes.test.ts` keeps both sides from drifting.
 *
 * Pure TypeScript: no Vue, Nuxt, orpc or TanStack imports (PRD-v4 §11.4).
 */

/** The seven palettes of DESIGN.md §2.3, in display order. */
export const PALETTE_IDS = [
  "neutro",
  "nord",
  "catppuccin",
  "gruvbox",
  "solarized",
  "tokyo",
  "one",
] as const;

/** The id of a palette, as written in the `data-palette` attribute. */
export type PaletteId = (typeof PALETTE_IDS)[number];

/** The palette the app uses when the visitor picked none (DESIGN.md §5). */
export const DEFAULT_PALETTE: PaletteId = "neutro";

/**
 * The i18n key of the name of each palette.
 *
 * The names are product names ("Nord", "Gruvbox", "Tokyo Night"), but they
 * live with the rest of the copy: the screen reads them through the
 * translator like every other label.
 */
export const PALETTE_LABEL_KEYS: Record<PaletteId, string> = {
  neutro: "config.palettes.neutro",
  nord: "config.palettes.nord",
  catppuccin: "config.palettes.catppuccin",
  gruvbox: "config.palettes.gruvbox",
  solarized: "config.palettes.solarized",
  tokyo: "config.palettes.tokyo",
  one: "config.palettes.one",
};

/**
 * Whether a value is one of the seven palette ids.
 *
 * The store reads the palette back from `localStorage`, where anything can be
 * written by hand or left over from an older version, so the value is checked
 * before it reaches the `data-palette` attribute.
 */
export function isPaletteId(value: unknown): value is PaletteId {
  return (
    typeof value === "string" &&
    (PALETTE_IDS as readonly string[]).includes(value)
  );
}
