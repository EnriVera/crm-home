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
 * The toast of a PrimeVue Toast (DESIGN.md §2, §4).
 *
 * `aura-compat` paints its own greens (`#16a34a`, `#f0fdf4`) and reads its
 * detail line out of the surface scale, where it lands on the same
 * lightness as its own background: the detail measured 1.00:1 in both
 * themes. The whole toast is therefore put on the tokens of the product:
 *
 * - the surface (`--surface`), with no hairline (DESIGN.md §4 separates with
 *   space, background and shadow);
 * - the elevation of an overlay (`--shadow-lg`);
 * - the detail on the secondary text (`--text-secondary`), which reads on the
 *   surface;
 * - the severity on the summary: `--primary-text` is the green of a success
 *   (DESIGN.md §2.1), `--warning` the attention and `--error` the failure.
 *   The product has no informational colour, so the `info` toast takes the
 *   text of the product.
 *
 * This tier is not what the person sees today: the app mounts the Toaster of
 * vue-sonner (`app/shared/vendor/toast/index.ts`), which paints with its own
 * colours and is not on the tokens of DESIGN.md §2 yet. The tier stays
 * because the PrimeVue migration of PRD-v5 §10.5 is the one that will need
 * it.
 */
const toastSeverity = (color: string) => ({
  background: "var(--surface)",
  borderColor: "transparent",
  color,
  detailColor: "var(--text-secondary)",
  shadow: "var(--shadow-lg)",
  closeButton: {
    hoverBackground: "var(--hover)",
    focusRing: { color: "var(--focus)", shadow: "none" },
  },
});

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
      // The inputs sit on `fill` (DESIGN.md §4).
      background: "var(--fill)",
      disabledBackground: "var(--zone)",
      filledBackground: "var(--fill)",
      filledHoverBackground: "var(--hover)",
      filledFocusBackground: "var(--fill)",
      // No hairline on a control (DESIGN.md §4): the focus ring is what
      // distinguishes the input.
      borderColor: "transparent",
      hoverBorderColor: "transparent",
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
      // The density of DESIGN.md §4: a control is 32 px tall: 21 px of text
      // (14 px × 1.5) + 2 × 4.5 px of padding + 2 × 1 px of border.
      paddingY: "4.5px",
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
        // The density of DESIGN.md §4: an option row is 36 px tall: 21 px
        // of text + 2 × 7.5 px of padding.
        padding: "7.5px 0.75rem",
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
      // The shape of DESIGN.md §4: a panel is 12 px, and it carries no
      // hairline (the shadow separates it).
      borderRadius: "var(--radius-xl)",
      borderColor: "transparent",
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
        // 12 px and no hairline (DESIGN.md §4).
        borderRadius: "var(--radius-xl)",
        borderColor: "transparent",
        color: "var(--text-primary)",
      },
      popover: {
        shadow: "var(--shadow-lg)",
        background: "var(--surface)",
        borderRadius: "var(--radius-xl)",
        borderColor: "transparent",
        color: "var(--text-primary)",
      },
      modal: {
        shadow: "var(--shadow-lg)",
        background: "var(--surface)",
        borderRadius: "var(--radius-xl)",
        borderColor: "transparent",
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
      // This step stays on the hairline: moving it to the text colour also
      // fixed the secondary button, but it feeds 24 consumers of Aura and
      // two of them regressed (the active state of the secondary button and
      // the toggle switch track in dark). The component tier below fixes
      // the button alone.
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

  // The component tier: the tokens of one component that the semantic tier
  // cannot reach. A semantic token of a component is overwritten by the
  // component's own stylesheet, which is injected after it.
  //
  // What Aura reads and from where (the spike's lesson): the toast reads
  // `toast.<severity>.detail.color` and not `text.muted.color`, the table
  // reads `datatable.body.cell.border.color`, which Aura fills from
  // `content.border.color` in the light theme and from `surface.800` in the
  // dark one, and the button reads `button.text.primary.color` for the ghost
  // label.
  components: {
    button: {
      root: {
        secondary: {
          // The label of the secondary button. Aura reads it out of the
          // surface scale (`light-dark({surface.600}, {surface.300})`) and,
          // with that scale mapped onto the hairline, the label measured
          // 3.07 to 4.35:1 in the 14 palette and theme combinations. The
          // label of a button is the text of the product (DESIGN.md §2), so
          // it points at the text. The dark branch of the scale
          // (`surface.300`) cannot move: the toggle switch and the border
          // of the form fields read it too.
          color: "var(--text-primary)",
          // The canonical focus ring of DESIGN.md §2.4, read by Aura out of
          // the same step of the surface scale.
          focusRing: {
            color: "var(--focus)",
          },
        },
      },
      text: {
        primary: {
          // The label of the ghost button. Aura reads it out of `primary.color`,
          // the brand green; DESIGN.md §8 keeps the green for the single
          // primary action and not for a ghost label, which is text of the
          // product (DESIGN.md §2).
          color: "var(--text-primary)",
        },
      },
    },

    // The toast (DESIGN.md §2, §4): see `toastSeverity` above.
    //
    // The position of the toast (bottom-right, DESIGN.md §10.1) is a prop of
    // whoever mounts it, not a token of the theme: the preset does not move
    // it.
    toast: {
      // No hairline around the toast (DESIGN.md §4).
      root: {
        borderWidth: "0",
      },
      success: toastSeverity("var(--primary-text)"),
      info: toastSeverity("var(--text-primary)"),
      warn: toastSeverity("var(--warning)"),
      error: toastSeverity("var(--error)"),
      secondary: toastSeverity("var(--text-primary)"),
      contrast: toastSeverity("var(--text-primary)"),
      normal: toastSeverity("var(--text-primary)"),
    },

    // The table (DESIGN.md §4).
    datatable: {
      bodyCell: {
        // The density of DESIGN.md §4: a row of the table is 36 px tall: 21
        // px of text + 2 × 7 px of padding.
        padding: "7px 1rem",
        // The rule is allowed under the header of the table and under no
        // other row (DESIGN.md §4). Aura draws it under every cell of the
        // body (in the dark theme, `surface.800`).
        borderColor: "transparent",
      },
      headerCell: {
        // The canonical focus ring of DESIGN.md §2.4. Aura offsets it by
        // −1 px, which puts the ring inside the cell.
        focusRing: {
          offset: "2px",
        },
      },
      row: {
        // The same ring on the row (Aura offsets it by −1 px as well).
        focusRing: {
          offset: "2px",
        },
      },
    },

    // The date picker (DESIGN.md §4).
    datepicker: {
      dropdown: {
        // The icon of the calendar. Aura reads it out of `surface.600` and
        // `surface.300`, which the surface scale maps onto the hairline: the
        // icon was a 44 % line.
        color: "var(--text-secondary)",
        // The dropdown button of Aura sits on `surface.800` in the dark theme
        // (the sidebar) while the input sits on `fill`: the field read as two
        // boxes. The button takes the background of the input.
        background: "var(--fill)",
      },
      panel: {
        // No hairline around the panel (DESIGN.md §4). The radius of the panel
        // is not set here: Aura reads `content.border.radius`, which is
        // already the 12 px of DESIGN.md §4.
        borderColor: "transparent",
      },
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
