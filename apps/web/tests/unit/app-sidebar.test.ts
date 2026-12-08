/// <reference types="vitest" />
import { cleanup, fireEvent, render, screen } from "@testing-library/vue";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PhCheckSquare, PhSquaresFour } from "~/shared/vendor/icons";
import AppSidebar from "~/ui/organisms/app-sidebar.vue";

/**
 * La barra lateral (S14, DESIGN.md §4 y docs/DESIGN.md §7).
 *
 * El contrato observable es el del shell: el ancho (232 px, redimensionable
 * entre 200 y 320 px), el colapso a 56 px de iconos con la tecla `[`, el item
 * de la ruta actual marcado con `aria-current="page"` y el nombre accesible
 * de un item colapsado (el ícono de Keyline es `aria-hidden`, así que el
 * nombre lo tiene que dar el link).
 *
 * Nada de esto se mira por dentro de la store: se mira en el DOM y en el
 * `localStorage` que sobrevive a la recarga.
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

function renderSidebar() {
  return render(AppSidebar, {
    props: { groups: GROUPS },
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
    // El ícono de Keyline es `aria-hidden`: el nombre lo tiene que dar el link.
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

    // La tira horizontal no se colapsa: sus labels siguen.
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

    // Recarga: una store nueva lee lo que quedó guardado.
    cleanup();
    setActivePinia(createPinia());
    const { container } = renderSidebar();

    expect(sidebarElement(container).style.getPropertyValue("--sidebar-width")).toBe(
      "56px",
    );
    expect(screen.queryByText("Dashboard")).toBeNull();
    expect(screen.getByRole("link", { name: "Dashboard" })).toBeTruthy();

    // Al volver a expandir, el ancho elegido es el que se guardó.
    await fireEvent.keyDown(window, { key: "[" });
    expect(screen.getByRole("separator").getAttribute("aria-valuenow")).toBe("240");
  });

  it("deja la cuenta del usuario al final de la barra", () => {
    renderSidebar();

    expect(screen.getByTestId("sidebar-account")).toBeTruthy();
  });
});
