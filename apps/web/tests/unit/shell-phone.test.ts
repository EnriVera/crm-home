/// <reference types="vitest" />
import { cleanup, render, screen } from "@testing-library/vue";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DefaultLayout from "~/layouts/default.vue";
import AppTopbar from "~/ui/organisms/app-topbar.vue";

/**
 * The shell of the app on a phone (S10, S11 of the design audit 003).
 *
 * The bar of the page says the name of the app and the name of nothing
 * else: the name of the page is said by the page, right below it. A
 * breadcrumb that ends in the title of the page says the same word twice
 * in the same screen, and the brand that says "CRM-HOME" above the fold
 * twice says the app is two apps.
 *
 * The order of the markup is also checked here: the bar, then the
 * navigation, then the page. That is the order the eye reads on a phone
 * and the order the focus follows.
 */

const routeState = { path: "/tasks" };

vi.stubGlobal("useRoute", () => routeState);
vi.stubGlobal("useI18n", () => ({
  t: (key: string) => (key === "app.name" ? "CRM-HOME" : key),
}));

function renderTopbar() {
  return render(AppTopbar);
}

function renderLayout() {
  return render(DefaultLayout, {
    global: {
      stubs: {
        RouterView: { template: '<div data-testid="page" />' },
        NuxtLink: {
          props: ["to"],
          template: '<a :href="to"><slot /></a>',
        },
      },
    },
  });
}

describe("la barra de la página", () => {
  afterEach(cleanup);

  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    routeState.path = "/tasks";
  });

  it("lleva la marca del app en una pantalla chica", () => {
    renderTopbar();

    const brand = screen.getByTestId("topbar-brand");
    expect(brand.className).toContain("md:hidden");
    expect(screen.getByText("CRM-HOME")).toBeTruthy();
  });

  it("no repite el nombre de la página", () => {
    renderTopbar();

    // The bar says the app and nothing else: the name of the page is
    // below it, said once (S11).
    const header = screen.getByTestId("app-topbar");
    expect(header.textContent).toContain("CRM-HOME");
    expect(header.textContent).not.toContain("/");
    expect(screen.queryByText("Tareas")).toBeNull();
  });

  it("el orden de lectura es la barra, la navegación y la página", () => {
    const { container } = renderLayout();

    const root = container.firstElementChild;
    if (!root) throw new Error("The shell did not render");

    const order = Array.from(root.children).map((element) =>
      element.tagName.toLowerCase(),
    );
    expect(order).toEqual(["header", "aside", "main"]);
  });
});
