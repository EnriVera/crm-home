import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import theme, { preset, themeOptions } from "~/shared/vendor/primevue/preset";
import * as primevue from "~/shared/vendor/primevue";

/**
 * vitest runs from the package root (turbo runs tasks per package), which the
 * path below is relative to.
 */
const tokensCss = readFileSync(
  resolve(process.cwd(), "app/assets/css/tokens.css"),
  "utf8",
);

/** Every CSS variable declared by tokens.css (DESIGN.md §2). */
const declaredVariables = new Set(
  [...tokensCss.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((match) => match[1]),
);

/** Every CSS variable the preset points at. */
const referencedVariables = [
  ...new Set(
    [...JSON.stringify(preset).matchAll(/var\((--[a-z0-9-]+)\)/g)].map(
      (match) => match[1],
    ),
  ),
];

/**
 * The tokens that carry the colour of the product. They must point at the
 * semantic variables of tokens.css, never at a colour of their own: that is
 * what makes the theme and the palette switch without regenerating the preset
 * (S7, DESIGN.md §5).
 */
const brandTokens: Record<string, string> = {
  "semantic.primary.color": preset.semantic.primary.color,
  "semantic.primary.contrastColor": preset.semantic.primary.contrastColor,
  "semantic.primary.hoverColor": preset.semantic.primary.hoverColor,
  "semantic.primary.activeColor": preset.semantic.primary.activeColor,
  "semantic.text.color": preset.semantic.text.color,
  "semantic.text.hoverColor": preset.semantic.text.hoverColor,
  "semantic.text.mutedColor": preset.semantic.text.mutedColor,
  "semantic.text.hoverMutedColor": preset.semantic.text.hoverMutedColor,
  "semantic.formField.background": preset.semantic.formField.background,
  "semantic.formField.filledBackground": preset.semantic.formField.filledBackground,
  "semantic.formField.borderColor": preset.semantic.formField.borderColor,
  "semantic.formField.focusBorderColor": preset.semantic.formField.focusBorderColor,
  "semantic.formField.color": preset.semantic.formField.color,
  "semantic.formField.placeholderColor":
    preset.semantic.formField.placeholderColor,
  "semantic.formField.invalidBorderColor":
    preset.semantic.formField.invalidBorderColor,
  "semantic.focusRing.color": preset.semantic.focusRing.color,
  "semantic.content.background": preset.semantic.content.background,
  "semantic.content.borderColor": preset.semantic.content.borderColor,
  "semantic.content.color": preset.semantic.content.color,
  "semantic.highlight.background": preset.semantic.highlight.background,
  "semantic.list.option.selectedBackground":
    preset.semantic.list.option.selectedBackground,
  "semantic.navigation.item.activeBackground":
    preset.semantic.navigation.item.activeBackground,
  "semantic.navigation.item.activeColor":
    preset.semantic.navigation.item.activeColor,
  "semantic.overlay.select.background": preset.semantic.overlay.select.background,
  "semantic.overlay.popover.background":
    preset.semantic.overlay.popover.background,
  "semantic.overlay.modal.background": preset.semantic.overlay.modal.background,
  "semantic.surface.0": preset.semantic.surface[0],
  "semantic.surface.900": preset.semantic.surface[900],
};

describe("PrimeVue theme preset (S6, S7)", () => {
  it("declara el selector del tema oscuro y la capa CSS de S7", () => {
    expect(themeOptions.darkModeSelector).toBe(".dark");
    expect(themeOptions.cssLayer).toEqual({
      name: "primevue",
      order: "theme, base, primevue, utilities",
    });
  });

  it("expone el tema completo (preset + options) como export por defecto", () => {
    expect(theme.preset).toBe(preset);
    expect(theme.options).toEqual(themeOptions);
  });

  it("usa 14 px como base tipográfica", () => {
    expect(preset.semantic.typography.fontSize).toBe("14px");
  });

  it("apunta solo a variables declaradas en tokens.css", () => {
    expect(referencedVariables.length).toBeGreaterThan(0);
    expect(
      referencedVariables.filter((name) => !declaredVariables.has(name)),
    ).toEqual([]);
  });

  it("deja el color de los tokens del producto en tokens.css", () => {
    // `transparent` es la única alternativa admitida, y no es una escapatoria:
    // significa que ese borde no existe (DESIGN.md §4 separa con espacio,
    // fondo y sombra, no con una línea de 1 px). Un borde que no se dibuja no
    // tiene color que seguir al tema ni a la paleta. Cualquier otro valor
    // literal sigue prohibido, y el test de abajo lo confirma.
    for (const [path, value] of Object.entries(brandTokens)) {
      expect(value, path).toMatch(/^(?:var\(--[a-z0-9-]+\)|transparent)$/);
    }
  });

  it("solo admite transparent en los bordes, no en una superficie ni en un texto", () => {
    for (const [path, value] of Object.entries(brandTokens)) {
      if (value === "transparent") {
        expect(path, path).toMatch(/[Bb]orderColor$/);
      }
    }
  });

  it("no resuelve el tema con light-dark() ni con colores propios", () => {
    for (const [path, value] of Object.entries(brandTokens)) {
      expect(value, path).not.toContain("light-dark(");
      expect(value, path).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    }
  });
});

describe("PrimeVue barrel (S6)", () => {
  it("re-exporta los componentes que usa la app", () => {
    const expected = [
      "Button",
      "InputText",
      "Textarea",
      "InputNumber",
      "Checkbox",
      "RadioButton",
      "Select",
      "MultiSelect",
      "DatePicker",
      "InputOtp",
      "ToggleSwitch",
      "Label",
      "DataTable",
      "Column",
      "Paginator",
      "Dialog",
      "Drawer",
      "Popover",
      "Menu",
      "ContextMenu",
      "CommandMenu",
      "Toast",
      "Tooltip",
      "ConfirmDialog",
      "ConfirmPopup",
      "Tabs",
      "TabList",
      "Tab",
      "TabPanels",
      "TabPanel",
      "Accordion",
      "AccordionPanel",
      "AccordionHeader",
      "AccordionContent",
      "Card",
      "Tag",
      "Badge",
      "Avatar",
      "Chip",
      "Divider",
      "Skeleton",
      "ProgressBar",
      "ProgressSpinner",
      "Message",
      "Breadcrumb",
      "Timeline",
      "Tree",
    ];

    for (const name of expected) {
      expect(primevue, name).toHaveProperty(name);
      expect((primevue as Record<string, unknown>)[name], name).toBeDefined();
    }
  });

  it("no exporta nada que no sea de PrimeVue", () => {
    const exported = Object.keys(primevue);
    expect(exported.length).toBeGreaterThan(0);
    for (const name of exported) {
      expect(name).toMatch(/^[A-Z]/);
    }
  });
});
