import { cleanup, fireEvent, render, screen } from "@testing-library/vue";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppTopbar from "~/ui/organisms/app-topbar.vue";

/**
 * The page bar (DESIGN.md §4).
 *
 * Two things are checked here: the accessible name of the collapse button
 * (it has to describe the ACTION, not the region: WCAG 4.1.2) and the touch
 * target of the theme button (R-03: the drawn control stays at 32 px and its
 * hit area reaches 44 px).
 */

const MESSAGES: Record<string, string> = {
  "app.name": "CRM-HOME",
  "shell.sidebarCollapse": "Contraer el panel lateral",
  "shell.sidebarExpand": "Expandir el panel lateral",
  "shell.themeToLight": "Usar tema claro",
  "shell.themeToDark": "Usar tema oscuro",
};

vi.stubGlobal("useI18n", () => ({
  t: (key: string) => MESSAGES[key] ?? key,
}));

function renderTopbar() {
  return render(AppTopbar, { props: { section: "Dashboard" } });
}

describe("la barra superior", () => {
  afterEach(cleanup);

  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
  });

  it("el botón de colapso se llama por la acción, no por la región", async () => {
    renderTopbar();

    const toggle = screen.getByTestId("sidebar-toggle");
    expect(toggle.getAttribute("aria-label")).toBe("Contraer el panel lateral");

    await fireEvent.click(toggle);

    expect(toggle.getAttribute("aria-label")).toBe("Expandir el panel lateral");
  });

  it("el botón de tema lleva el nombre de la acción que hace", () => {
    renderTopbar();

    expect(screen.getByTestId("topbar-theme").getAttribute("aria-label")).toBe(
      "Usar tema oscuro",
    );
  });

  it("el botón de tema extiende su área de toque más allá de los 32 px dibujados", () => {
    renderTopbar();

    const theme = screen.getByTestId("topbar-theme");
    // The drawn control is 32 px (size-8) and the hit area reaches 44 px.
    expect(theme.className).toContain("size-8");
    expect(theme.className).toContain("after:absolute");
    expect(theme.className).toContain("after:inset-[-6px]");
  });
});
