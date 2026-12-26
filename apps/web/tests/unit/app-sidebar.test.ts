/// <reference types="vitest" />
import { cleanup, fireEvent, render, screen } from "@testing-library/vue";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PhCheckSquare, PhSquaresFour } from "~/shared/vendor/icons";
import AppSidebar from "~/ui/organisms/app-sidebar.vue";

/**
 * The sidebar (S14, DESIGN.md §4 and docs/DESIGN.md §7).
 *
 * The observable contract is the one of the shell: the width (232 px,
 * resizable between 200 and 320 px), the collapse to 56 px of icons with
 * the `[` key, the item of the current route marked with
 * `aria-current="page"` and the accessible name of a collapsed item (the
 * Keyline icon is `aria-hidden`, so the link has to carry the name).
 *
 * None of this is looked at inside the store: it is looked at in the DOM
 * and in the `localStorage` that survives a reload.
 */

const routeState = { path: "/dashboard" };

// Nuxt owns the router and the translator: outside the app there is none of
// the two, so the test replaces them with the same globals the auto-imports
// resolve to.
vi.stubGlobal("useRoute", () => routeState);
vi.stubGlobal("useI18n", () => ({
  t: (key: string) => (key === "app.name" ? "CRM-HOME" : key),
}));

const GROUPS = [
  {
    label: "General",
    items: [
      { label: "Dashboard", to: "/dashboard", icon: PhSquaresFour },
      { label: "Tareas", to: "/tasks", icon: PhCheckSquare },
    ],
  },
];

function renderSidebar(groups = GROUPS) {
  return render(AppSidebar, {
    props: { groups },
    global: {
      stubs: {
        // NuxtLink is a Nuxt component: outside the app there is no router,
        // so the test stubs it with a plain anchor that keeps its slot.
        NuxtLink: {
          props: ["to"],
          template: '<a :href="to"><slot /></a>',
        },
      },
    },
  });
}

function sidebarElement(container: Element): HTMLElement {
  const aside = container.querySelector('[data-testid="app-sidebar"]');
  if (!aside) throw new Error("The sidebar did not render");
  return aside as HTMLElement;
}

/**
 * The viewport the shell reads: below `md` the sidebar is a horizontal strip
 * and the collapse (a desktop affordance) does not take the labels away.
 */
function stubViewport(desktop: boolean) {
  const query = {
    media: "(min-width: 768px)",
    get matches() {
      return desktop;
    },
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  };
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => query as unknown as MediaQueryList),
  );
}

describe("la barra lateral", () => {
  // vitest runs without globals, so the library cannot register its own
  // cleanup and every render has to be unmounted by hand.
  afterEach(cleanup);

  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    routeState.path = "/dashboard";
    stubViewport(true);
  });

  it("marca el item de la ruta actual con aria-current='page'", () => {
    renderSidebar();

    const active = screen.getByRole("link", { name: "Dashboard" });
    expect(active.getAttribute("aria-current")).toBe("page");

    const other = screen.getByRole("link", { name: "Tareas" });
    expect(other.getAttribute("aria-current")).toBeNull();
  });

  it("muestra los títulos de grupo en 12 px y en text-secondary", () => {
    renderSidebar();

    const title = screen.getByText("General");
    expect(title.className).toContain("text-xs");
    expect(title.className).toContain("text-text-secondary");
  });

  it("la tecla [ colapsa la barra a 56 px de iconos", async () => {
    const { container } = renderSidebar();

    expect(sidebarElement(container).style.getPropertyValue("--sidebar-width")).toBe(
      "232px",
    );

    await fireEvent.keyDown(window, { key: "[" });

    expect(sidebarElement(container).style.getPropertyValue("--sidebar-width")).toBe(
      "56px",
    );
    // The Keyline icon is `aria-hidden`: the link has to carry the name.
    expect(screen.queryByText("Dashboard")).toBeNull();
    expect(
      screen.getByRole("link", { name: "Dashboard" }).getAttribute("aria-label"),
    ).toBe("Dashboard");
  });

  it("la tecla [ no colapsa la barra mientras se escribe", async () => {
    renderSidebar();
    const input = document.createElement("input");
    document.body.appendChild(input);

    await fireEvent.keyDown(input, { key: "[" });

    expect(screen.getByText("Dashboard")).toBeTruthy();
    input.remove();
  });

  it("debajo de md la barra es una tira y conserva los labels", async () => {
    stubViewport(false);
    renderSidebar();

    await fireEvent.keyDown(window, { key: "[" });

    // The horizontal strip does not collapse: its labels stay.
    expect(screen.getByText("Dashboard")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Dashboard" })).toBeTruthy();
  });

  it("redimensiona la barra entre 200 y 320 px", async () => {
    renderSidebar();
    const separator = screen.getByRole("separator");

    await fireEvent.keyDown(separator, { key: "ArrowRight" });
    expect(separator.getAttribute("aria-valuenow")).toBe("240");

    await fireEvent.keyDown(separator, { key: "Home" });
    expect(separator.getAttribute("aria-valuenow")).toBe("200");

    for (let step = 0; step < 20; step += 1) {
      await fireEvent.keyDown(separator, { key: "ArrowRight" });
    }
    expect(separator.getAttribute("aria-valuenow")).toBe("320");
  });

  it("el ancho y el estado colapsado sobreviven a la recarga", async () => {
    renderSidebar();
    const separator = screen.getByRole("separator");

    await fireEvent.keyDown(separator, { key: "ArrowRight" });
    await fireEvent.keyDown(window, { key: "[" });

    expect(localStorage.getItem("sidebar_width")).toBe("240");
    expect(localStorage.getItem("sidebar_collapsed")).toBe("true");

    // Reload: a new store reads what was saved.
    cleanup();
    setActivePinia(createPinia());
    const { container } = renderSidebar();

    expect(sidebarElement(container).style.getPropertyValue("--sidebar-width")).toBe(
      "56px",
    );
    expect(screen.queryByText("Dashboard")).toBeNull();
    expect(screen.getByRole("link", { name: "Dashboard" })).toBeTruthy();

    // Back to the expanded state: the width that was chosen is the one that was saved.
    await fireEvent.keyDown(window, { key: "[" });
    expect(screen.getByRole("separator").getAttribute("aria-valuenow")).toBe("240");
  });

  it("deja la cuenta del usuario al final de la barra", () => {
    renderSidebar();

    expect(screen.getByTestId("sidebar-account")).toBeTruthy();
  });

  it("el nombre accesible de la navegación viene del traductor", () => {
    renderSidebar();

    // The stub returns the key of every message it does not know, so the
    // name of the nav can only come from the translator.
    expect(screen.getByTestId("sidebar-nav").getAttribute("aria-label")).toBe(
      "shell.navLabel",
    );
  });

  it("el tirador que redimensiona tiene un indicador visible en reposo", () => {
    renderSidebar();

    // The indicator is the only thing that makes the handle findable
    // (WCAG 1.4.11): it is painted with a token of the product, not with the
    // hairline, which measures below 3:1 against the sidebar.
    const grip = screen.getByTestId("sidebar-resize-grip");
    expect(grip.getAttribute("aria-hidden")).toBe("true");
    expect(grip.className).toContain("bg-text-secondary");
  });
});

/**
 * The sections of the navigation (F13, F22, T11).
 *
 * The navigation carried nine entries and eight of them are a screen of
 * the product. The ninth one, "/tasks-config", is a route that only
 * redirects to the "Estados" tab of /config: the same place twice, so it
 * is not a section of its own.
 */
const NINE_GROUPS = [
  {
    label: "General",
    items: [
      { label: "Panel", to: "/dashboard", icon: PhSquaresFour },
      { label: "Tareas", to: "/tasks", icon: PhCheckSquare },
      { label: "Timer", to: "/time", icon: PhCheckSquare },
      { label: "Clientes", to: "/clients", icon: PhCheckSquare },
    ],
  },
  {
    label: "Finanzas",
    items: [
      { label: "Ingresos", to: "/incomes", icon: PhCheckSquare },
      { label: "Gastos", to: "/expenses", icon: PhCheckSquare },
      { label: "Transferencias", to: "/transfers", icon: PhCheckSquare },
    ],
  },
  {
    label: "Sistema",
    items: [
      { label: "Configuración de tareas", to: "/tasks-config", icon: PhCheckSquare },
      { label: "Configuración", to: "/config", icon: PhCheckSquare },
    ],
  },
];

describe("las secciones de la navegación", () => {
  it("muestra ocho entradas: la que solo redirige no es una sección", () => {
    renderSidebar(NINE_GROUPS);

    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(8);
    expect(links.map((link) => link.getAttribute("href"))).not.toContain(
      "/tasks-config",
    );
  });
});
