import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/vue";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope, type EffectScope } from "vue";
import { createMemoryHistory, createRouter, type Router } from "vue-router";
import { useKeymap } from "~/composables/use-keymap";
import { routes } from "~/router/routes";
import { searchSchemas } from "~/router/search-schemas";
import CommandPalette from "~/ui/molecules/command-palette.vue";

/**
 * The command palette (T8, S2, D4).
 *
 * The palette is the primary action surface of the product: it travels to
 * every screen, it creates what the app creates and it runs the actions of
 * the shell. Its entries are DERIVED from the route table and from the
 * search schemas, so a screen added to `app/router/routes.ts` shows up here
 * without a second list to keep in sync.
 *
 * The keyboard is the interface: the shortcuts live in the keymap the app
 * already has (no second document listener), the arrows move, Enter runs
 * and Escape closes.
 */

vi.stubGlobal("defineI18nConfig", (factory: () => unknown) => factory());

// Dynamic import on purpose: `i18n.config.ts` calls the auto-import of Nuxt
// `defineI18nConfig` when it is evaluated, so the stub of the global has to
// be in place BEFORE the module runs (same pattern as i18n-keys.test.ts).
const i18n = (await import("../../i18n/i18n.config")).default as {
  messages: { es: Record<string, unknown> };
};

/** The Spanish message of a dotted key, or undefined when it does not exist. */
function message(key: string): string | undefined {
  const value = key
    .split(".")
    .reduce<unknown>(
      (node, part) =>
        node && typeof node === "object"
          ? (node as Record<string, unknown>)[part]
          : undefined,
      i18n.messages.es,
    );
  return typeof value === "string" ? value : undefined;
}

/** The real messages, so the assertions speak the Spanish of the product. */
function t(key: string, named?: Record<string, unknown>): string {
  const value = message(key);
  if (value === undefined) return key;
  if (!named) return value;
  return value.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in named ? String(named[name]) : match,
  );
}

vi.stubGlobal("useI18n", () => ({ t }));

let router: Router;
const scopes: EffectScope[] = [];

function press(
  key: string,
  init: KeyboardEventInit = {},
  target: EventTarget = document.body,
): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
}

/** Renders the palette and opens it with the shortcut of the product. */
async function openPalette() {
  render(CommandPalette);
  press("k", { metaKey: true });
  return screen.findByTestId("command-palette-input");
}

/** The ids of the entries on screen, in order. */
function entryIds(): string[] {
  return screen
    .queryAllByTestId("command-palette-entry")
    .map((entry) => entry.getAttribute("data-entry-id") ?? "");
}

/** The routes of the shell: the screens the palette has to reach. */
const shellRoutes = routes.filter((route) => route.meta?.auth === true);

/** The routes whose search schema opens a create drawer. */
const drawerRoutes = Object.entries(searchSchemas)
  .filter(([, schema]) =>
    "drawer" in (schema as unknown as { shape: Record<string, unknown> }).shape,
  )
  .map(([name]) => name);

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  router = createRouter({ history: createMemoryHistory(), routes });
  vi.stubGlobal("useRouter", () => router);
});

afterEach(() => {
  for (const scope of scopes.splice(0)) scope.stop();
  cleanup();
});

describe("la paleta de comandos", () => {
  it("abre con ⌘K y con Ctrl+K", async () => {
    render(CommandPalette);

    press("k", { metaKey: true });
    expect(await screen.findByTestId("command-palette")).toBeDefined();

    press("k", { metaKey: true });
    await waitFor(() =>
      expect(screen.queryByTestId("command-palette")).toBeNull(),
    );

    press("k", { ctrlKey: true });
    expect(await screen.findByTestId("command-palette")).toBeDefined();
  });

  it("abre con / cuando ninguna otra superficie tiene esa tecla", async () => {
    render(CommandPalette);

    press("/");

    expect(await screen.findByTestId("command-palette")).toBeDefined();
  });

  it("no roba la tecla / cuando otra superficie ya la tiene", async () => {
    render(CommandPalette);

    // The scope registers AFTER the palette: the palette sees the key
    // first and has to leave it alone instead of claiming it.
    const search = vi.fn((event: KeyboardEvent) => event.preventDefault());
    const scope = effectScope();
    scopes.push(scope);
    scope.run(() => {
      useKeymap(
        [
          {
            key: "/",
            scope: "tasks",
            description: "Buscar tareas",
            handler: search,
          },
        ],
        { scope: "tasks" },
      );
    });

    press("/");

    expect(search).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("command-palette")).toBeNull();
  });

  it("cierra con Escape", async () => {
    const input = await openPalette();

    press("Escape", {}, input);

    await waitFor(() =>
      expect(screen.queryByTestId("command-palette")).toBeNull(),
    );
  });

  it("filtra por etiqueta y por pantalla", async () => {
    const input = await openPalette();
    expect(entryIds()).toContain("navigate:tasks");

    await fireEvent.update(input, "nueva tarea");
    expect(entryIds()).toEqual(["create:tasks"]);

    // "Tareas" is the SCREEN of the entries of /tasks, not only a label.
    await fireEvent.update(input, "tareas");
    const byScreen = entryIds();
    expect(byScreen).toContain("navigate:tasks");
    expect(byScreen).toContain("create:tasks");
    expect(byScreen).not.toContain("create:clients");

    await fireEvent.update(input, "no hay nada con esta búsqueda");
    expect(entryIds()).toEqual([]);
    expect(screen.getByTestId("command-palette-empty")).toBeDefined();
  });

  it("mueve la selección con las flechas y corre la entrada con Enter", async () => {
    const input = await openPalette();

    press("ArrowDown", {}, input);
    press("Enter", {}, input);

    await waitFor(() => expect(router.currentRoute.value.path).toBe("/tasks"));
    // Running an entry closes the palette: the action is done.
    expect(screen.queryByTestId("command-palette")).toBeNull();
  });

  it("viaja a cada pantalla de la tabla de rutas", async () => {
    await openPalette();

    for (const route of shellRoutes) {
      expect(entryIds(), `falta la pantalla ${String(route.name)}`).toContain(
        `navigate:${String(route.name)}`,
      );
    }
  });

  it("crea lo que la app crea", async () => {
    await openPalette();

    for (const name of drawerRoutes) {
      const creates = entryIds().filter((id) => id.startsWith(`create:${name}`));
      expect(creates.length, `falta la creación de ${name}`).toBeGreaterThan(0);
    }
  });

  it("corre las acciones del shell", async () => {
    const input = await openPalette();

    await fireEvent.update(input, "tema");
    press("Enter", {}, input);

    await waitFor(() =>
      expect(localStorage.getItem("user_theme")).toBe("dark"),
    );
  });
});
