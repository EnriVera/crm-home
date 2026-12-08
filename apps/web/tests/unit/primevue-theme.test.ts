import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { mount } from "@vue/test-utils";
import PrimeVue from "primevue/config";
import passThrough from "~/shared/vendor/primevue/pass-through";
import { h } from "vue";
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

/**
 * The colour tokens of the component tier (T3b). They obey the same rules as
 * the semantic ones: a `var(--…)` of tokens.css or `transparent` on a border.
 */
const toastSeverities = [
  "success",
  "info",
  "warn",
  "error",
  "secondary",
  "contrast",
  "normal",
] as const;

const componentTierTokens: Record<string, string> = {
  "components.button.text.primary.color":
    preset.components?.button?.text?.primary?.color ?? "",
  "components.datepicker.dropdown.background":
    preset.components?.datepicker?.dropdown?.background ?? "",
  "components.datepicker.dropdown.color":
    preset.components?.datepicker?.dropdown?.color ?? "",
  "components.datepicker.panel.borderColor":
    preset.components?.datepicker?.panel?.borderColor ?? "",
  "components.datatable.bodyCell.borderColor":
    preset.components?.datatable?.bodyCell?.borderColor ?? "",
  ...Object.fromEntries(
    toastSeverities.flatMap((severity) => {
      const section = preset.components?.toast?.[severity];
      return [
        [`components.toast.${severity}.background`, section?.background ?? ""],
        [`components.toast.${severity}.borderColor`, section?.borderColor ?? ""],
        [`components.toast.${severity}.color`, section?.color ?? ""],
        [`components.toast.${severity}.detailColor`, section?.detailColor ?? ""],
        [`components.toast.${severity}.shadow`, section?.shadow ?? ""],
      ];
    }),
  ),
};

/** Every colour token of the preset, semantic and component tier. */
const colourTokens: Record<string, string> = {
  ...brandTokens,
  ...componentTierTokens,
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
    for (const [path, value] of Object.entries(colourTokens)) {
      expect(value, path).toMatch(/^(?:var\(--[a-z0-9-]+\)|transparent)$/);
    }
  });

  it("solo admite transparent en los bordes, no en una superficie ni en un texto", () => {
    for (const [path, value] of Object.entries(colourTokens)) {
      if (value === "transparent") {
        expect(path, path).toMatch(/[Bb]orderColor$/);
      }
    }
  });

  it("no resuelve el tema con light-dark() ni con colores propios", () => {
    for (const [path, value] of Object.entries(colourTokens)) {
      expect(value, path).not.toContain("light-dark(");
      expect(value, path).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    }
  });
});

describe("PrimeVue component tier (T3b)", () => {
  it("pone el toast entero sobre los tokens del producto", () => {
    for (const severity of toastSeverities) {
      const section = preset.components?.toast?.[severity];
      expect(section?.background, severity).toBe("var(--surface)");
      expect(section?.borderColor, severity).toBe("transparent");
      expect(section?.detailColor, severity).toBe("var(--text-secondary)");
      expect(section?.shadow, severity).toBe("var(--shadow-lg)");
    }
    // La severidad es el color del resumen (DESIGN.md §2.1).
    expect(preset.components?.toast?.success?.color).toBe("var(--primary-text)");
    expect(preset.components?.toast?.warn?.color).toBe("var(--warning)");
    expect(preset.components?.toast?.error?.color).toBe("var(--error)");
    // Sin hairline alrededor del toast (DESIGN.md §4).
    expect(preset.components?.toast?.root?.borderWidth).toBe("0");
  });

  it("da a la tabla la densidad de 36 px y el anillo canónico", () => {
    expect(preset.components?.datatable?.bodyCell?.padding).toBe("7px 1rem");
    expect(preset.components?.datatable?.bodyCell?.borderColor).toBe(
      "transparent",
    );
    expect(preset.components?.datatable?.headerCell?.focusRing?.offset).toBe(
      "2px",
    );
    expect(preset.components?.datatable?.row?.focusRing?.offset).toBe("2px");
  });

  it("hace del date picker un solo campo", () => {
    expect(preset.components?.datepicker?.dropdown?.color).toBe(
      "var(--text-secondary)",
    );
    expect(preset.components?.datepicker?.panel?.borderColor).toBe(
      "transparent",
    );
  });

  it("deja el label del botón fantasma en el texto del producto", () => {
    expect(preset.components?.button?.text?.primary?.color).toBe(
      "var(--text-primary)",
    );
  });
});

describe("PrimeVue pass-through (T3b)", () => {
  it("lleva el radio de 12 px a la tabla y al drawer, que Aura no tokeniza", () => {
    expect(passThrough.datatable.root).toMatchObject({
      style: { borderRadius: "var(--radius-xl)" },
    });

    const radius = (position: string) =>
      passThrough.drawer.root({ instance: { position } }).style.borderRadius;

    // El drawer se pega a un borde de la pantalla: solo se redondean las
    // esquinas del lado abierto (DESIGN.md §4).
    expect(radius("left")).toBe("0 var(--radius-xl) var(--radius-xl) 0");
    expect(radius("right")).toBe("var(--radius-xl) 0 0 var(--radius-xl)");
    expect(radius("full")).toBe("0");
  });

  it("el pass-through llega al componente por el mecanismo de PrimeVue", () => {
    // Lo que importa no es el objeto, es que PrimeVue lo aplique: la tabla
    // se monta con el pass-through global del plugin — el mismo que el
    // módulo instala con `importPT` — y tiene que salir con el radio puesto,
    // sin que el barril envuelva nada. El plugin hace falta para montarla en
    // un test; la app nunca lo importa.
    const wrapper = mount(primevue.DataTable, {
      props: { value: [{ nombre: "Alfa" }] },
      slots: {
        default: () => h(primevue.Column, { field: "nombre", header: "Nombre" }),
      },
      global: { plugins: [[PrimeVue, { theme, pt: passThrough }]] },
    });

    expect(wrapper.find("table").exists()).toBe(true);
    expect(wrapper.find("td").text()).toBe("Alfa");
    expect(wrapper.attributes("style")).toContain(
      "border-radius: var(--radius-xl)",
    );
  });

  it("la configuración carga el pass-through como módulo, no como valor", () => {
    // `importPT` lo importa el plugin del módulo; si viajara por
    // `runtimeConfig.public` la función del drawer se perdería al
    // serializarse (la misma razón por la que el tema usa `importTheme`).
    const nuxtConfig = readFileSync(
      resolve(process.cwd(), "nuxt.config.ts"),
      "utf8",
    );

    expect(nuxtConfig).toContain("importPT");
    expect(nuxtConfig).toContain("~/shared/vendor/primevue/pass-through");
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
