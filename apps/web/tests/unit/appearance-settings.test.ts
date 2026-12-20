import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/vue";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PALETTE_IDS } from "~/domain/theme/palettes";
import { PALETTE_PREVIEWS } from "~/domain/theme/palette-colors";
import { configSearchSchema } from "~/router/search-schemas";
import { useThemeStore } from "~/stores/theme";
import ConfigView from "~/ui/views/config.vue";

/**
 * Ajustes › Apariencia (S15, DESIGN.md §5).
 *
 * The section offers the theme (Claro/Oscuro/Sistema) and the seven
 * palettes. The observable effects are checked through the DOM and the
 * storage, never through the internals of the store: the theme reaches
 * `<html>` as the class `dark` and the palette as the attribute
 * `data-palette`, and both are persisted under `user_theme` and
 * `user_palette`.
 */

const { configState, loadMock, setMock, themeMock, logoutMock, actionMocks } =
  await vi.hoisted(async () => {
    // Dynamic import on purpose: vi.hoisted runs before the module imports
    // are evaluated (same pattern as tests/unit/config.test.ts).
    const { ref } = await import("vue");
    return {
      configState: {
        types: ref([]),
        states: ref([]),
        categories: ref([]),
        apps: ref([]),
        currencies: ref([]),
        search: ref(""),
        visibleTypes: ref([]),
        visibleCategories: ref([]),
        visibleStates: ref([]),
        visibleCurrencies: ref([]),
        orderedStates: ref([]),
        isLoading: ref(false),
        error: ref(null),
      },
      loadMock: vi.fn(),
      setMock: vi.fn(),
      themeMock: vi.fn(),
      logoutMock: vi.fn(),
      actionMocks: {
        addType: vi.fn(),
        editType: vi.fn(),
        deleteType: vi.fn(),
        addState: vi.fn(),
        editState: vi.fn(),
        deleteState: vi.fn(),
        addCategory: vi.fn(),
        editCategory: vi.fn(),
        deleteCategory: vi.fn(),
        addCurrency: vi.fn(),
        saveProfile: vi.fn(),
      },
    };
  });

vi.mock("~/shared/composables/use-config", () => ({
  useConfig: () => ({
    types: configState.types,
    states: configState.states,
    categories: configState.categories,
    apps: configState.apps,
    currencies: configState.currencies,
    search: configState.search,
    visibleTypes: configState.visibleTypes,
    visibleCategories: configState.visibleCategories,
    visibleStates: configState.visibleStates,
    visibleCurrencies: configState.visibleCurrencies,
    orderedStates: configState.orderedStates,
    isLoading: configState.isLoading,
    error: configState.error,
    load: loadMock,
    ...actionMocks,
    // The account copy of the theme: the view still asks the composable to
    // save it, and the local store applies it right away.
    setTheme: themeMock,
    logout: logoutMock,
  }),
}));

const { routeState } = await vi.hoisted(async () => {
  const { ref } = await import("vue");
  return {
    routeState: {
      /** Tests pin the active tab + drawer params here. */
      params: ref<Record<string, string>>({ tab: "perfil" }),
    },
  };
});

vi.mock("~/shared/composables/use-route-search", () => ({
  useRouteSearch: () => ({
    params: routeState.params,
    set: setMock,
  }),
}));

vi.mock("~/stores/auth", () => ({
  useAuthStore: () => ({
    session: { name: "Martin Gómez", email: "martin@estudio.ar" },
    profile: { name: "Martin Gómez", studio: null },
    setProfile: vi.fn(),
  }),
}));

const MESSAGES: Record<string, string> = {
  "config.title": "Configuración",
  "config.loadError": "No pudimos cargar tu configuración.",
  "config.themeError": "No pudimos guardar tu preferencia de tema.",
  "config.tabs.ariaLabel": "Secciones de configuración",
  "config.tabs.perfil": "Perfil",
  "config.tabs.perfilSubtitle": "Tu perfil y tu sesión",
  "config.tabs.apariencia": "Apariencia",
  "config.tabs.aparienciaSubtitle": "El tema y las paletas de la interfaz",
  "config.tabs.estados": "Estados de tarea",
  "config.tabs.estadosSubtitle": "Estados de las columnas",
  "config.tabs.tipos": "Tipos",
  "config.tabs.tiposSubtitle": "Tipos de trabajo",
  "config.tabs.categorias": "Categorías",
  "config.tabs.categoriasSubtitle": "Categorías para reportes",
  "config.tabs.apps": "Aplicaciones",
  "config.tabs.appsSubtitle": "Los módulos",
  "config.tabs.monedas": "Monedas",
  "config.tabs.monedasSubtitle": "Las monedas",
  "config.appearance.title": "Tema y paletas",
  "config.appearance.subtitle": "Elegí cómo querés ver la interfaz",
  "config.appearance.themeLabel": "Tema",
  "config.appearance.paletteLabel": "Paleta",
  "config.appearance.saved": "Guardado",
  "config.palettes.neutro": "Neutro",
  "config.palettes.nord": "Nord",
  "config.palettes.catppuccin": "Catppuccin",
  "config.palettes.gruvbox": "Gruvbox",
  "config.palettes.solarized": "Solarized",
  "config.palettes.tokyo": "Tokyo Night",
  "config.palettes.one": "One",
  "config.theme.light": "Claro",
  "config.theme.dark": "Oscuro",
  "config.theme.system": "Sistema",
  "config.profile.title": "Información personal",
  "config.profile.subtitle": "Estos datos vienen de tu cuenta",
  "config.profile.name": "Nombre completo",
  "config.profile.email": "Email",
  "config.profile.emailReadOnly": "No se puede cambiar: es tu identidad.",
  "config.profile.studio": "Estudio",
  "config.profile.studioPlaceholder": "Tu estudio o marca",
  "config.profile.studioHint": "Opcional.",
  "config.profile.save": "Guardar cambios",
  "config.profile.saving": "Guardando…",
  "config.profile.saved": "Listo, tus datos quedaron guardados.",
  "config.profile.nameRequired": "El nombre no puede estar vacío.",
  "config.profile.saveError": "No pudimos guardar tus datos. Probá de nuevo.",
  "config.session.title": "Sesión",
  "config.session.subtitle": "Sesión activa",
  "config.session.logout": "Cerrar sesión",
  "config.types.search": "Buscar tipos…",
  "config.types.add": "Agregar tipo",
  "config.types.delete": "Eliminar",
  "config.types.info": "Los tipos agrupan tus tareas.",
  "config.states.search": "Buscar estados…",
  "config.states.add": "Agregar estado",
  "config.states.delete": "Eliminar",
  "config.states.position": "Columna {n}",
  "config.states.info": "Los estados nuevos son columnas.",
  "config.categorias.search": "Buscar categorías…",
  "config.categorias.add": "Agregar categoría",
  "config.categorias.delete": "Eliminar",
  "config.categorias.info": "Las categorías filtran tareas.",
  "config.apps.info": "Las aplicaciones no se editan.",
  "config.monedas.search": "Buscar monedas…",
  "config.monedas.add": "Agregar moneda",
  "config.monedas.decimals": "decimales",
  "config.monedas.info": "Las monedas son globales.",
  "config.drawer.cancel": "Cancelar",
  "config.drawer.save": "Guardar",
  "config.drawer.saving": "Guardando…",
  "config.drawer.name": "Nombre",
  "config.drawer.nameTypePlaceholder": "Nombre del tipo",
  "config.drawer.nameStatePlaceholder": "Nombre del estado",
  "config.drawer.nameCategoryPlaceholder": "Nombre de la categoría",
  "config.drawer.nameCurrencyPlaceholder": "Nombre de la moneda",
  "config.drawer.modules": "Módulos",
  "config.drawer.modulesEmpty": "Aplica a todos.",
  "config.drawer.position": "Posición en el tablero",
  "config.drawer.positionStart": "Al principio",
  "config.drawer.positionAfter": "Después de {name}",
  "config.drawer.type": "Tipo",
  "config.drawer.noTypes": "Creá un tipo primero.",
  "config.drawer.symbol": "Símbolo",
  "config.drawer.symbolPlaceholder": "$",
  "config.drawer.decimals": "decimales",
  "config.drawer.newType": "Nuevo tipo",
  "config.drawer.editType": "Editar tipo",
  "config.drawer.newState": "Nuevo estado",
  "config.drawer.editState": "Editar estado",
  "config.drawer.newCategory": "Nueva categoría",
  "config.drawer.editCategory": "Editar categoría",
  "config.drawer.newCurrency": "Nueva moneda",
  "config.drawer.saveError": "No pudimos guardar. Reintentá.",
  "config.modules.tasks": "Tareas",
  "config.modules.incomes": "Ingresos",
  "config.modules.expenses": "Gastos",
  "config.modules.schedules": "Schedule",
  "common.loading": "Cargando…",
};

const i18nStub = () => ({
  t: (key: string, params?: Record<string, unknown>) => {
    let value = MESSAGES[key] ?? key;
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        value = value.replace(`{${k}}`, String(v));
      }
    }
    return value;
  },
});

vi.stubGlobal("useI18n", i18nStub);

/**
 * A `matchMedia` that answers with the value the test wants and lets the
 * test change it, so the "Sistema" theme can be observed live.
 */
function stubPrefersColorScheme(initial: boolean) {
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  let matches = initial;
  const query = {
    media: "(prefers-color-scheme: dark)",
    get matches() {
      return matches;
    },
    onchange: null,
    addEventListener: (
      _type: string,
      listener: (event: MediaQueryListEvent) => void,
    ) => {
      listeners.add(listener);
    },
    removeEventListener: (
      _type: string,
      listener: (event: MediaQueryListEvent) => void,
    ) => {
      listeners.delete(listener);
    },
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  };
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => query as unknown as MediaQueryList),
  );
  return {
    /** The system changes its theme: the query fires its listeners. */
    change(next: boolean) {
      matches = next;
      const event = { matches: next, media: query.media } as MediaQueryListEvent;
      for (const listener of listeners) listener(event);
    },
  };
}

describe("ajustes › apariencia", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    // The translator is a global stub: it is put back on every test
    // because `vi.unstubAllGlobals()` in the teardown takes it away.
    vi.stubGlobal("useI18n", i18nStub);
    setActivePinia(createPinia());
    localStorage.clear();
    document.documentElement.removeAttribute("data-palette");
    document.documentElement.classList.remove("dark");

    loadMock.mockReset();
    setMock.mockReset();
    themeMock.mockReset();
    logoutMock.mockReset();
    for (const mock of Object.values(actionMocks)) mock.mockReset();
    // The section lives in its own tab: the tests of this block open it.
    routeState.params.value = { tab: "apariencia" };
    for (const ref of Object.values(configState)) {
      ref.value = Array.isArray(ref.value) ? [] : ref.value;
    }
    configState.search.value = "";
    configState.isLoading.value = false;
    configState.error.value = null;

    const store = useThemeStore();
    // The view asks the composable to save the theme in the account; the
    // local copy is applied by the store, exactly like the real composable
    // does before it talks to the API.
    themeMock.mockImplementation((value: string) => {
      store.setTheme(value as "light" | "dark" | "system");
    });
  });

  it("ofrece el tema (Claro/Oscuro/Sistema) y las siete paletas", () => {
    render(ConfigView);

    for (const option of ["light", "dark", "system"]) {
      expect(screen.getByTestId(`config-theme-${option}`)).toBeDefined();
    }
    for (const id of PALETTE_IDS) {
      expect(screen.getByTestId(`config-palette-${id}`)).toBeDefined();
    }
  });

  it("cada paleta se muestra con sus propios colores, no con un nombre", () => {
    render(ConfigView);

    for (const id of PALETTE_IDS) {
      const preview = screen.getByTestId(`config-palette-preview-${id}`);
      const style = preview.getAttribute("style") ?? "";
      const colors = PALETTE_PREVIEWS[id].light;
      expect(style).toContain(colors.background);
      expect(style).toContain(colors.surface);
      expect(style).toContain(colors.primary);
      expect(style).toContain(colors.textPrimary);
    }
  });

  it("elegir una paleta la persiste y la aplica en <html>", async () => {
    render(ConfigView);

    await fireEvent.click(screen.getByTestId("config-palette-gruvbox"));

    expect(localStorage.getItem("user_palette")).toBe("gruvbox");
    expect(document.documentElement.getAttribute("data-palette")).toBe("gruvbox");
  });

  it("elegir un tema lo persiste y lo aplica en <html>", async () => {
    render(ConfigView);

    await fireEvent.click(screen.getByTestId("config-theme-dark"));

    expect(localStorage.getItem("user_theme")).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    // The account copy of the preference keeps being saved.
    expect(themeMock).toHaveBeenCalledWith("dark");
  });

  it("avisa inline que la preferencia quedó guardada", async () => {
    render(ConfigView);

    expect(screen.queryByTestId("appearance-saved")).toBeNull();

    await fireEvent.click(screen.getByTestId("config-palette-nord"));

    await waitFor(() => expect(screen.getByTestId("appearance-saved")).toBeDefined());
    expect(screen.getByTestId("appearance-saved").textContent).toContain(
      "Guardado",
    );
  });

  it("el tema Sistema sigue a la preferencia del sistema", () => {
    const system = stubPrefersColorScheme(true);
    const store = useThemeStore();

    store.setTheme("system");
    store.init();

    expect(document.documentElement.classList.contains("dark")).toBe(true);

    system.change(false);

    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("el contrato ?tab= sigue igual: las seis pestañas de siempre", async () => {
    for (const id of ["perfil", "estados", "tipos", "categorias", "apps", "monedas"]) {
      routeState.params.value = { tab: id };

      render(ConfigView);

      expect(screen.getByTestId(`config-tab-${id}`)).toBeDefined();
      cleanup();
    }
  });

  it("el esquema de la URL acepta las siete pestañas y nada más", () => {
    // The deep link goes through the schema: an id that is not in the
    // enum would drop the whole query and land on the default tab.
    for (const id of [
      "perfil",
      "apariencia",
      "estados",
      "tipos",
      "categorias",
      "apps",
      "monedas",
    ]) {
      expect(configSearchSchema.parse({ tab: id }).tab).toBe(id);
    }
    expect(configSearchSchema.safeParse({ tab: "inventada" }).success).toBe(false);
  });

  it("la pestaña de siempre sigue llevando a su panel", () => {
    routeState.params.value = { tab: "tipos" };

    render(ConfigView);

    expect(screen.getByTestId("config-tipos")).toBeDefined();
    expect(screen.queryByTestId("config-appearance")).toBeNull();
  });

  it("la sección de apariencia vive en su propia pestaña", () => {
    routeState.params.value = { tab: "apariencia" };

    render(ConfigView);

    // The tab and its panel are wired the same way as the other ones.
    const tab = screen.getByTestId("config-tab-apariencia");
    expect(tab.getAttribute("aria-controls")).toBe("config-panel-apariencia");
    const panel = screen.getByTestId("config-apariencia");
    expect(panel.getAttribute("aria-labelledby")).toBe("config-tab-apariencia");

    expect(screen.getByTestId("config-appearance")).toBeDefined();
  });

  it("la pestaña de perfil ya no muestra la sección de apariencia", () => {
    routeState.params.value = { tab: "perfil" };

    render(ConfigView);

    expect(screen.getByTestId("config-perfil")).toBeDefined();
    expect(screen.queryByTestId("config-appearance")).toBeNull();
  });

  it("el grupo del tema se maneja con las flechas y tiene un solo tabulador", async () => {
    render(ConfigView);

    // One tab stop per group: the checked radio is the one that takes the
    // focus, the others are out of the tab order (the ARIA radio group
    // pattern, R-32).
    expect(screen.getByTestId("config-theme-system").getAttribute("tabindex")).toBe(
      "0",
    );
    expect(screen.getByTestId("config-theme-light").getAttribute("tabindex")).toBe(
      "-1",
    );
    expect(screen.getByTestId("config-theme-dark").getAttribute("tabindex")).toBe(
      "-1",
    );
  });

  it("la flecha derecha mueve la selección del tema y el foco con ella", async () => {
    render(ConfigView);

    await fireEvent.keyDown(screen.getByTestId("config-theme-system"), {
      key: "ArrowRight",
    });

    // "system" is the last one: the arrow wraps to the first.
    await waitFor(() =>
      expect(screen.getByTestId("config-theme-light").getAttribute("aria-checked")).toBe(
        "true",
      ),
    );
    expect(screen.getByTestId("config-theme-light").getAttribute("tabindex")).toBe("0");
    expect(document.activeElement).toBe(screen.getByTestId("config-theme-light"));
  });

  it("la flecha izquierda mueve la selección del tema para atrás", async () => {
    render(ConfigView);

    await fireEvent.keyDown(screen.getByTestId("config-theme-system"), {
      key: "ArrowLeft",
    });

    await waitFor(() =>
      expect(screen.getByTestId("config-theme-dark").getAttribute("aria-checked")).toBe(
        "true",
      ),
    );
  });

  it("Inicio y Fin llevan al primer y al último radio del grupo", async () => {
    render(ConfigView);

    await fireEvent.keyDown(screen.getByTestId("config-theme-system"), {
      key: "End",
    });
    await waitFor(() =>
      expect(screen.getByTestId("config-theme-system").getAttribute("aria-checked")).toBe(
        "true",
      ),
    );

    await fireEvent.keyDown(screen.getByTestId("config-theme-system"), {
      key: "Home",
    });
    await waitFor(() =>
      expect(screen.getByTestId("config-theme-light").getAttribute("aria-checked")).toBe(
        "true",
      ),
    );
  });

  it("el grupo de paletas se maneja con las flechas y tiene un solo tabulador", async () => {
    render(ConfigView);

    expect(screen.getByTestId("config-palette-neutro").getAttribute("tabindex")).toBe(
      "0",
    );
    expect(screen.getByTestId("config-palette-nord").getAttribute("tabindex")).toBe(
      "-1",
    );

    await fireEvent.keyDown(screen.getByTestId("config-palette-neutro"), {
      key: "ArrowRight",
    });

    await waitFor(() =>
      expect(screen.getByTestId("config-palette-nord").getAttribute("aria-checked")).toBe(
        "true",
      ),
    );
    expect(document.activeElement).toBe(screen.getByTestId("config-palette-nord"));
  });
});

describe("las vistas previas de las paletas siguen a tokens.css", () => {
  const tokensCss = readFileSync(
    resolve(process.cwd(), "app/assets/css/tokens.css"),
    "utf8",
  );

  /**
   * The tokens that a palette declares in the stylesheet.
   *
   * The blocks are found by their selector: `:root[data-palette="<id>"]`
   * for the light one and `:root[data-palette="<id>"].dark` for the dark
   * one.
   */
  function tokensOf(id: string, mode: "light" | "dark"): Record<string, string> {
    // The comments are stripped first: a comment that mentions `.dark` or a
    // palette id would otherwise be read as part of a selector.
    const blocks = [
      ...tokensCss.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g),
    ];
    for (const [, selector, body] of blocks) {
      if (!selector.includes(`[data-palette="${id}"]`)) continue;
      const isDark = selector.includes(".dark");
      if (mode === "dark" ? !isDark : isDark) continue;
      const tokens: Record<string, string> = {};
      for (const match of body.matchAll(/--([a-z-]+):\s*([^;]+);/g)) {
        tokens[match[1]!] = match[2]!.trim();
      }
      return tokens;
    }
    throw new Error(`tokens.css no declara la paleta "${id}" en ${mode}`);
  }

  /**
   * The accent a palette paints with.
   *
   * A palette declares neutrals only (T2/D1): the green is global, so it is
   * read from the two theme-wide blocks that carry no `data-palette`
   * selector instead of from the palette's own block.
   */
  function globalAccent(mode: "light" | "dark"): string {
    const blocks = [
      ...tokensCss.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g),
    ];
    for (const [, selector, body] of blocks) {
      if (selector.includes("[data-palette=")) continue;
      const isDark = selector.includes(".dark");
      if (mode === "dark" ? !isDark : isDark) continue;
      const match = body.match(/--primary:\s*([^;]+);/);
      if (match) return match[1]!.trim();
    }
    throw new Error(`tokens.css no declara el acento global en ${mode}`);
  }

  for (const id of PALETTE_IDS) {
    it(`la vista previa de "${id}" es la que declara el estilo`, () => {
      for (const mode of ["light", "dark"] as const) {
        const tokens = tokensOf(id, mode);
        const preview = PALETTE_PREVIEWS[id][mode];
        expect(preview.background).toBe(tokens["background"]);
        expect(preview.surface).toBe(tokens["surface"]);
        expect(preview.selected).toBe(tokens["selected"]);
        expect(preview.textPrimary).toBe(tokens["text-primary"]);
        expect(preview.textSecondary).toBe(tokens["text-secondary"]);
        // The palette no longer owns the accent: it must not declare one.
        expect(tokens["primary"]).toBeUndefined();
        expect(preview.primary).toBe(globalAccent(mode));
      }
    });
  }
});
