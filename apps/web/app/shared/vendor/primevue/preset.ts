/**
 * The PrimeVue theme of the app (PRD-v5 §10, S6-S7).
 *
 * The preset is `aura-compat` (PRD-v5 §10: the normal v5 theme is 16 px and
 * does not give the density this product needs) with the colour of the product
 * taken from `app/assets/css/tokens.css` (DESIGN.md §2).
 *
 * Every colour is a `var(--…)` reference, never a value of its own: the theme
 * (`.dark` on `<html>`) and the palette (`data-palette` on `<html>`) are
 * applied by tokens.css, so switching one of them needs no new preset
 * (DESIGN.md §5). The tokens are the only source of colour, as DESIGN.md §8
 * demands.
 *
 * `light-dark()` is not used on purpose: it follows `color-scheme` and would
 * pick a different token per theme, while the tokens of tokens.css already
 * switch with the theme.
 */
import AuraCompat from "@primeuix/themes/aura-compat";
import { definePreset } from "@primeuix/themes";
import type { Theme } from "@primeuix/themes/types";

/**
 * The options of the theme (S7):
 *  - `darkModeSelector: ".dark"`: the dark variables follow the class of
 *    DESIGN.md §5, not `prefers-color-scheme`, so a manual theme choice wins.
 *  - `cssLayer`: the styles of PrimeVue live in their own layer, ordered
 *    between the base of the app and its utilities.
 */
export const themeOptions = {
  darkModeSelector: ".dark",
  cssLayer: {
    name: "primevue",
    order: "theme, base, primevue, utilities",
  },
};

/**
 * The preset over `aura-compat` (S7).
 *
 * - 14 px base (the scale of DESIGN.md §3 has 14 px as its base).
 * - The shape of DESIGN.md §4 (6/8/10/12 px).
 * - The focus ring of DESIGN.md §2.4: 2 px, solid, `var(--focus)`, 2 px off.
 * - The surfaces, the text and the brand colour come from tokens.css.
 */
export const preset = definePreset(AuraCompat, {
  primitive: {
    borderRadius: {
      none: "0",
      xs: "2px",
      sm: "var(--radius-sm)",
      md: "var(--radius-md)",
      lg: "var(--radius-lg)",
      xl: "var(--radius-xl)",
    },
  },
  semantic: {
    // The motion of DESIGN.md §7: 120-200 ms for hover and state changes.
    transitionDuration: "var(--duration-hover)",

    // The canonical focus ring of DESIGN.md §2.4.
    focusRing: {
      width: "2px",
      style: "solid",
      color: "var(--focus)",
      offset: "2px",
      shadow: "none",
    },

    // The brand green (DESIGN.md §1: the only accent of the product).
    primary: {
      50: "var(--color-primary-50)",
      100: "var(--color-primary-100)",
      200: "var(--color-primary-200)",
      300: "var(--color-primary-300)",
      400: "var(--color-primary-400)",
      500: "var(--color-primary-500)",
      600: "var(--color-primary-600)",
      700: "var(--color-primary-700)",
      800: "var(--color-primary-800)",
      900: "var(--color-primary-900)",
      950: "var(--color-primary-900)",
      color: "var(--primary)",
      contrastColor: "var(--primary-foreground)",
      hoverColor: "var(--primary-hover)",
      activeColor: "var(--primary-hover)",
    },

    // The form fields (DESIGN.md §2: surface, rule, text, focus).
    formField: {
      background: "var(--surface)",
      disabledBackground: "var(--zone)",
      filledBackground: "var(--fill)",
      filledHoverBackground: "var(--hover)",
      filledFocusBackground: "var(--fill)",
      borderColor: "var(--rule)",
      hoverBorderColor: "var(--rule)",
      focusBorderColor: "var(--focus)",
      invalidBorderColor: "var(--error)",
      color: "var(--text-primary)",
      disabledColor: "var(--text-secondary)",
      placeholderColor: "var(--text-secondary)",
      invalidPlaceholderColor: "var(--error)",
      floatLabelColor: "var(--text-secondary)",
      floatLabelFocusColor: "var(--focus)",
      floatLabelActiveColor: "var(--primary-text)",
      floatLabelInvalidColor: "var(--error)",
      iconColor: "var(--text-secondary)",
      // The inputs carry no shadow (DESIGN.md §2.2: the elevation belongs to
      // the cards, the panels and the overlays).
      shadow: "none",
      focusRing: {
        width: "2px",
        style: "solid",
        color: "var(--focus)",
        offset: "2px",
        shadow: "none",
      },
    },

    // The lists (options of a select, of a listbox, of a table).
    list: {
      option: {
        focusBackground: "var(--hover)",
        selectedBackground: "var(--selected)",
        selectedFocusBackground: "var(--selected)",
        color: "var(--text-primary)",
        focusColor: "var(--text-primary)",
        selectedColor: "var(--text-primary)",
        selectedFocusColor: "var(--text-primary)",
        icon: {
          color: "var(--text-secondary)",
          focusColor: "var(--text-primary)",
        },
      },
    },

    // The panels (cards, popovers, tables).
    content: {
      background: "var(--surface)",
      hoverBackground: "var(--hover)",
      borderColor: "var(--rule)",
      color: "var(--text-primary)",
      hoverColor: "var(--text-primary)",
    },

    // The navigation (menu, context menu, command palette).
    navigation: {
      item: {
        focusBackground: "var(--hover)",
        activeBackground: "var(--selected)",
        color: "var(--text-secondary)",
        focusColor: "var(--text-primary)",
        // The active item is the selected background with the primary text
        // (DESIGN.md §1, use 2).
        activeColor: "var(--primary-text)",
        icon: {
          color: "var(--text-secondary)",
          focusColor: "var(--text-primary)",
          activeColor: "var(--primary-text)",
        },
      },
    },

    // The overlays (dialog, drawer, popover, menu).
    overlay: {
      select: {
        shadow: "var(--shadow-lg)",
        background: "var(--surface)",
        borderColor: "var(--rule)",
        color: "var(--text-primary)",
      },
      popover: {
        shadow: "var(--shadow-lg)",
        background: "var(--surface)",
        borderColor: "var(--rule)",
        color: "var(--text-primary)",
      },
      modal: {
        shadow: "var(--shadow-lg)",
        background: "var(--surface)",
        borderColor: "var(--rule)",
        color: "var(--text-primary)",
      },
      navigation: {
        shadow: "var(--shadow-lg)",
      },
    },

    // The surfaces, from the card to the page (DESIGN.md §2).
    surface: {
      0: "var(--surface)",
      50: "var(--zone)",
      100: "var(--fill)",
      200: "var(--rule)",
      300: "var(--rule)",
      400: "var(--text-secondary)",
      500: "var(--text-secondary)",
      600: "var(--rule)",
      700: "var(--sidebar)",
      800: "var(--sidebar)",
      900: "var(--background)",
      950: "var(--background)",
    },

    // The highlight (the selected state of an option).
    highlight: {
      background: "var(--selected)",
      focusBackground: "var(--hover)",
      color: "var(--text-primary)",
      focusColor: "var(--text-primary)",
    },

    // The text (DESIGN.md §3: Inter, 14 px base, line height 1.5).
    text: {
      color: "var(--text-primary)",
      hoverColor: "var(--text-primary)",
      mutedColor: "var(--text-secondary)",
      hoverMutedColor: "var(--text-secondary)",
    },

    typography: {
      fontFamily: "var(--font-family)",
      fontSize: "14px",
      lineHeight: "1.5",
      fontWeight: "400",
    },
  },
});

/**
 * The theme the Nuxt module hands to PrimeVue (S7): the preset and its
 * options.
 */
export const theme: Theme = {
  preset,
  options: themeOptions,
};

export default theme;
