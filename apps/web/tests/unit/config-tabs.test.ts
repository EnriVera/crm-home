import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ConfigView from "~/ui/views/config.vue";

/**
 * The keyboard contract of the tablist of /config (T5, S8).
 *
 * The markup is a real tab pattern: `role="tablist"` with `role="tab"`
 * buttons that own `role="tabpanel"` panels through `aria-controls` and
 * `aria-labelledby`. What it lacked was the keyboard half of the pattern, so
 * the roles promised a tablist that only a mouse could operate. The contract
 * here is the one of the ARIA APG: one tab stop (roving `tabindex`), the
 * arrow keys move, Home/End jump, and the selection follows the focus.
 */

const TAB_IDS = [
  "perfil",
  "apariencia",
  "estados",
  "tipos",
  "categorias",
  "apps",
  "monedas",
] as const;

const { configState, loadMock, setMock } = await vi.hoisted(async () => {
  // Dynamic import on purpose: vi.hoisted runs before the module imports are
  // evaluated (same pattern as tests/unit/config.test.ts).
  const { ref } = await import("vue");
  return {
    configState: {
      types: ref([]),
      states: ref([]),
      categories: ref([]),
      apps: ref([]),
      currencies: ref([]),
      typeSearch: ref(""),
      stateSearch: ref(""),
      categorySearch: ref(""),
      currencySearch: ref(""),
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
  };
});

vi.mock("~/shared/composables/use-config", () => ({
  useConfig: () => ({
    ...configState,
    load: loadMock,
    addType: vi.fn(),
    editType: vi.fn(),
    deleteType: vi.fn(),
    addState: vi.fn(),
    editState: vi.fn(),
    deleteState: vi.fn(),
    moveState: vi.fn(),
    addCategory: vi.fn(),
    editCategory: vi.fn(),
    deleteCategory: vi.fn(),
    addCurrency: vi.fn(),
    saveProfile: vi.fn(),
    setTheme: vi.fn(),
    logout: vi.fn(),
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
  useRouteSearch: () => ({ params: routeState.params, set: setMock }),
}));

vi.mock("~/stores/auth", () => ({
  useAuthStore: () => ({
    session: { name: "Martin Gómez", email: "martin@estudio.ar" },
    profile: { name: "Martin Gómez", studio: null },
    setProfile: vi.fn(),
  }),
}));

vi.mock("~/stores/theme", () => ({
  useThemeStore: () => ({ theme: "system", isDark: false, setPalette: vi.fn() }),
}));

vi.stubGlobal("useI18n", () => ({
  t: (key: string) => key,
}));

function tab(id: string): HTMLElement {
  return screen.getByTestId(`config-tab-${id}`);
}

describe("the tablist of /config (T5, S8)", () => {
  afterEach(cleanup);

  beforeEach(() => {
    loadMock.mockReset();
    setMock.mockReset();
    routeState.params.value = { tab: "perfil" };
  });

  it("keeps a single tab stop with a roving tabindex", () => {
    render(ConfigView);

    expect(tab("perfil").getAttribute("tabindex")).toBe("0");
    for (const id of TAB_IDS.filter((entry) => entry !== "perfil")) {
      expect(tab(id).getAttribute("tabindex"), id).toBe("-1");
    }
  });

  it("moves to the next tab with ArrowRight and selects it", async () => {
    render(ConfigView);

    await fireEvent.keyDown(tab("perfil"), { key: "ArrowRight" });

    expect(document.activeElement).toBe(tab("apariencia"));
    await waitFor(() => expect(setMock).toHaveBeenCalledWith({ tab: "apariencia" }));
  });

  it("moves to the previous tab with ArrowLeft and selects it", async () => {
    render(ConfigView);

    await fireEvent.keyDown(tab("estados"), { key: "ArrowLeft" });

    expect(document.activeElement).toBe(tab("apariencia"));
    await waitFor(() => expect(setMock).toHaveBeenCalledWith({ tab: "apariencia" }));
  });

  it("wraps around at both ends", async () => {
    render(ConfigView);

    await fireEvent.keyDown(tab("perfil"), { key: "ArrowLeft" });
    expect(document.activeElement).toBe(tab("monedas"));

    await fireEvent.keyDown(tab("monedas"), { key: "ArrowRight" });
    expect(document.activeElement).toBe(tab("perfil"));
  });

  it("jumps to the first tab with Home and to the last one with End", async () => {
    render(ConfigView);

    await fireEvent.keyDown(tab("categorias"), { key: "Home" });
    expect(document.activeElement).toBe(tab("perfil"));

    await fireEvent.keyDown(tab("perfil"), { key: "End" });
    expect(document.activeElement).toBe(tab("monedas"));
  });

  it("lets the selection follow the focus", async () => {
    render(ConfigView);

    await fireEvent.keyDown(tab("perfil"), { key: "ArrowRight" });
    // The route applies the tab the keydown asked for.
    routeState.params.value = { tab: "apariencia" };

    await waitFor(() =>
      expect(tab("apariencia").getAttribute("aria-selected")).toBe("true"),
    );
    expect(tab("perfil").getAttribute("aria-selected")).toBe("false");
    expect(tab("apariencia").getAttribute("tabindex")).toBe("0");
    expect(tab("perfil").getAttribute("tabindex")).toBe("-1");
  });

  it("leaves the other keys alone", async () => {
    render(ConfigView);

    await fireEvent.keyDown(tab("perfil"), { key: "a" });

    expect(setMock).not.toHaveBeenCalled();
    expect(tab("perfil").getAttribute("aria-selected")).toBe("true");
  });
});
