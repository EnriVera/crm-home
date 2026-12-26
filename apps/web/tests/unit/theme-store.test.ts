import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useThemeStore } from "~/stores/theme";
import { PALETTE_IDS } from "~/domain/theme/palettes";

/**
 * The palette is deterministic state: it is persisted under `user_palette` and
 * applied as the `data-palette` attribute on `<html>` (DESIGN.md §5). The
 * theme store is the only place that writes it, so the test drives the store
 * and reads the DOM it is supposed to change.
 */
describe("theme store: paleta", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    document.documentElement.removeAttribute("data-palette");
    document.documentElement.classList.remove("dark");
  });

  it("aplica la paleta como atributo data-palette en <html>", () => {
    const store = useThemeStore();

    store.setPalette("nord");

    expect(document.documentElement.getAttribute("data-palette")).toBe("nord");
  });

  it("guarda la paleta en localStorage bajo user_palette", () => {
    const store = useThemeStore();

    store.setPalette("gruvbox");

    expect(localStorage.getItem("user_palette")).toBe("gruvbox");
  });

  it("restaura la paleta guardada al inicializar", () => {
    localStorage.setItem("user_palette", "tokyo");

    const store = useThemeStore();
    store.init();

    expect(store.palette).toBe("tokyo");
    expect(document.documentElement.getAttribute("data-palette")).toBe("tokyo");
  });

  it("acepta las siete paletas y las aplica una por una", () => {
    const store = useThemeStore();

    for (const id of PALETTE_IDS) {
      store.setPalette(id);

      expect(store.palette).toBe(id);
      expect(document.documentElement.getAttribute("data-palette")).toBe(id);
      expect(localStorage.getItem("user_palette")).toBe(id);
    }
  });

  it("ignora una paleta guardada que no existe y se queda en Neutro", () => {
    localStorage.setItem("user_palette", "neon");

    const store = useThemeStore();
    store.init();

    expect(store.palette).toBe("neutro");
    expect(document.documentElement.getAttribute("data-palette")).toBe("neutro");
  });

  it("las páginas públicas siguen prefers-color-scheme y la paleta Neutro", () => {
    localStorage.setItem("user_theme", "dark");
    localStorage.setItem("user_palette", "solarized");

    const store = useThemeStore();
    store.init({ publicPage: true });

    expect(document.documentElement.getAttribute("data-palette")).toBe("neutro");
    // The system is in light mode in the test environment.
    expect(store.isDark).toBe(false);
    // The visitor's own preference is kept for the pages inside the app.
    expect(store.theme).toBe("dark");
    expect(store.palette).toBe("solarized");
  });

  it("mantiene la API pública del tema (light|dark|system)", () => {
    const store = useThemeStore();

    store.setTheme("dark");

    expect(localStorage.getItem("user_theme")).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });
});
