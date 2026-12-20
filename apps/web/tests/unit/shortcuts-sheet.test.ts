import { effectScope, nextTick, type EffectScope } from "vue";
import { cleanup, render, screen, waitFor } from "@testing-library/vue";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useKeymap, useKeymapRegistry } from "~/composables/use-keymap";
import ShortcutsSheet from "~/ui/molecules/shortcuts-sheet.vue";

/**
 * The sheet of `?` (F3, T7, S2).
 *
 * The sheet is the documentation of the keyboard layer, and it reads the
 * registry the shortcuts register into: a second list would drift the
 * first time somebody adds a shortcut, and the sheet would teach a key
 * that does nothing.
 */

const MESSAGES: Record<string, string> = {
  "shortcuts.title": "Atajos de teclado",
  "shortcuts.open": "Abrir o cerrar la hoja de atajos",
  "shortcuts.close": "Cerrar la hoja de atajos",
  "shortcuts.empty": "Todavía no hay atajos registrados.",
};

vi.stubGlobal("useI18n", () => ({
  t: (key: string) => MESSAGES[key] ?? key,
}));

const scopes: EffectScope[] = [];

function mount(bindings: Parameters<typeof useKeymap>[0]): EffectScope {
  const scope = effectScope();
  scopes.push(scope);
  scope.run(() => {
    useKeymap(bindings);
  });
  return scope;
}

function press(key: string, init: KeyboardEventInit = {}, target: EventTarget = document) {
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }),
  );
}

afterEach(() => {
  cleanup();
  for (const scope of scopes.splice(0)) scope.stop();
  document.body.innerHTML = "";
});

describe("la hoja de atajos", () => {
  it("no está en pantalla hasta que se aprieta ?", () => {
    render(ShortcutsSheet);

    expect(screen.queryByTestId("shortcuts-sheet")).toBeNull();
  });

  it("lista lo que el registro tiene, agrupado por scope", async () => {
    mount([
      { key: "n", scope: "tasks", description: "Crear una tarea", handler: vi.fn() },
      { key: "Escape", scope: "drawer", description: "Cerrar el panel", handler: vi.fn() },
    ]);
    render(ShortcutsSheet);

    press("?", { shiftKey: true });
    await nextTick();

    const sheet = await screen.findByTestId("shortcuts-sheet");
    expect(sheet).toBeDefined();
    expect(screen.getByTestId("shortcut-group-tasks")).toBeDefined();
    expect(screen.getByTestId("shortcut-group-drawer")).toBeDefined();

    const rows = screen.getAllByTestId("shortcut-row");
    // The sheet lists what the registry holds, and nothing else.
    expect(rows).toHaveLength(useKeymapRegistry().bindings.value.length);
    expect(rows.map((row) => row.textContent)).toEqual(
      expect.arrayContaining([
        expect.stringContaining("Crear una tarea"),
        expect.stringContaining("Cerrar el panel"),
      ]),
    );
  });

  it("muestra la tecla de cada atajo", async () => {
    mount([
      { key: "ArrowUp", scope: "kanban", description: "Subir la tarjeta", handler: vi.fn() },
    ]);
    render(ShortcutsSheet);

    press("?", { shiftKey: true });
    await nextTick();

    const row = (await screen.findByText("Subir la tarjeta")).closest(
      "[data-testid='shortcut-row']",
    );
    expect(row?.textContent).toContain("↑");
  });

  it("no se abre mientras se escribe en un campo de texto", async () => {
    render(ShortcutsSheet);
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();

    press("?", { shiftKey: true }, input);
    await nextTick();

    expect(screen.queryByTestId("shortcuts-sheet")).toBeNull();
  });

  it("se cierra con Escape", async () => {
    render(ShortcutsSheet);

    press("?", { shiftKey: true });
    await nextTick();
    expect(screen.getByTestId("shortcuts-sheet")).toBeDefined();

    press("Escape");
    await waitFor(() =>
      expect(screen.queryByTestId("shortcuts-sheet")).toBeNull(),
    );
  });

  it("se cierra con el botón de cerrar", async () => {
    render(ShortcutsSheet);

    press("?", { shiftKey: true });
    await nextTick();

    screen.getByTestId("shortcuts-close").click();

    await waitFor(() =>
      expect(screen.queryByTestId("shortcuts-sheet")).toBeNull(),
    );
  });
});
