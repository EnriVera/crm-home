/// <reference types="vitest" />
import { cleanup, fireEvent, render, screen } from "@testing-library/vue";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PhCheckSquare, PhSquaresFour } from "~/shared/vendor/icons";
import AppSidebar from "~/ui/organisms/app-sidebar.vue";
import { useAuthStore } from "~/stores/auth";

/**
 * The column of sections on a phone (S8, S9, S10 of the design audit 003).
 *
 * A phone has 390 px and the app has nine sections, so the strip of
 * sections scrolls sideways. What is checked here is what the user can
 * tell: the strip says that it goes on (the fade of the edge that has
 * more), it does not leave a section cut in the middle of its name (it
 * snaps to whole sections) and it opens on the section the user is in.
 *
 * The identity is checked too: one line, one identity. The API names an
 * account after the email when the person has no name of their own, and
 * printing that string as the name AND as the email says the same thing
 * twice.
 */

const routeState = { path: "/tasks" };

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
  {
    label: "Finanzas",
    items: [
      { label: "Ingresos", to: "/incomes", icon: PhCheckSquare },
      { label: "Gastos", to: "/expenses", icon: PhCheckSquare },
    ],
  },
];

function renderSidebar() {
  return render(AppSidebar, {
    props: { groups: GROUPS },
    global: {
      stubs: {
        NuxtLink: {
          props: ["to"],
          template: '<a :href="to"><slot /></a>',
        },
      },
    },
  });
}

/**
 * The viewport the shell reads: below `md` the column is a horizontal
 * strip of sections.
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

/** A session whose name is the one the API invents from the email. */
function signIn(name: string, email: string) {
  useAuthStore().setSession({
    id: "user-1",
    email,
    name,
    userTheme: "light",
  });
}

describe("la tira de secciones en una pantalla chica", () => {
  afterEach(cleanup);

  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    routeState.path = "/tasks";
    stubViewport(false);
  });

  it("se desplaza y avisa que sigue", async () => {
    renderSidebar();

    const nav = screen.getByTestId("sidebar-nav");
    expect(nav.className).toContain("overflow-x-auto");
    expect(nav.className).toContain("max-md:snap-x");
    expect(nav.className).toContain("max-md:snap-mandatory");

    // The strip shows less than it holds: the edge that has more fades.
    Object.defineProperty(nav, "scrollWidth", {
      value: 900,
      configurable: true,
    });
    Object.defineProperty(nav, "clientWidth", {
      value: 390,
      configurable: true,
    });
    await fireEvent.scroll(nav);

    expect(nav.style.maskImage).toContain("transparent 100%");
  });

  it("no deja la sección a media palabra", () => {
    renderSidebar();

    const nav = screen.getByTestId("sidebar-nav");
    const items = nav.querySelectorAll("li");
    expect(items.length).toBe(4);
    for (const item of items) {
      expect(item.className).toContain("max-md:snap-start");
    }
  });

  it("abre en la sección de la ruta", () => {
    const scrollIntoView = vi.fn();
    const original = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView =
      scrollIntoView as unknown as HTMLElement["scrollIntoView"];

    try {
      renderSidebar();

      expect(scrollIntoView).toHaveBeenCalled();
      const element = scrollIntoView.mock.instances[0] as Element;
      expect(element.getAttribute("data-testid")).toBe("sidebar-nav-/tasks");
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
    }
  });

  it("dice la identidad una sola vez", () => {
    signIn(
      "design-1797218951336-171304",
      "design-1797218951336-171304@example.com",
    );
    renderSidebar();

    const account = screen.getByTestId("sidebar-account");
    // The name the API invented is not a name: the email is the identity.
    expect(screen.getByText("design-1797218951336-171304@example.com")).toBeTruthy();
    expect(screen.queryByText("design-1797218951336-171304")).toBeNull();
    // The block says it once: not as the name and again as the email.
    expect(account.textContent?.trim()).toBe(
      "design-1797218951336-171304@example.com",
    );
  });

  it("dice el nombre cuando la persona tiene uno", () => {
    signIn("Ana Gómez", "ana@example.com");
    renderSidebar();

    expect(screen.getByText("Ana Gómez")).toBeTruthy();
    expect(screen.queryByText("ana@example.com")).toBeNull();
  });

  it("no repite la marca del app en la columna", () => {
    renderSidebar();

    // On a phone the column is a strip: the brand is in the bar of the
    // page, so it is said once (S10).
    const brand = screen.getByTestId("sidebar-brand");
    expect(brand.className).toContain("hidden");
    expect(brand.className).toContain("md:flex");
  });
});
