import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Task } from "~/domain/task/entities";

const { categoriesMock } = await vi.hoisted(async () => {
  return {
    categoriesMock: vi.fn(async () => [
      { id: "k1", name: "Web", typeId: "t1" },
      { id: "k2", name: "Brand", typeId: "t1" },
    ]),
  };
});

import type * as TaskAdapter from "~/infrastructure/task/orpc-task";

vi.mock("~/infrastructure/task/orpc-task", async (importOriginal) => {
  const original = await importOriginal<typeof TaskAdapter>();
  return {
    ...original,
    listCategoriesForType: categoriesMock,
  };
});

import TaskDrawer from "~/ui/organisms/task-drawer.vue";

const MESSAGES: Record<string, string> = {
  "config.drawer.cancel": "Cancelar",
  "config.drawer.save": "Guardar",
  "config.drawer.saving": "Guardando…",
  "tasks.drawer.newTitle": "Nueva tarea",
  "tasks.drawer.editTitle": "Editar tarea",
  "tasks.drawer.title": "Título",
  "tasks.drawer.titlePlaceholder": "Qué hay que hacer",
  "tasks.drawer.description": "Descripción",
  "tasks.drawer.bold": "Negrita",
  "tasks.drawer.italic": "Cursiva",
  "tasks.drawer.list": "Lista",
  "tasks.drawer.link": "Enlace",
  "tasks.drawer.linkPrompt": "URL del enlace",
  "tasks.drawer.client": "Cliente",
  "tasks.drawer.noClient": "Sin cliente",
  "tasks.drawer.type": "Tipo",
  "tasks.drawer.noType": "Elegí un tipo",
  "tasks.drawer.category": "Categoría",
  "tasks.drawer.noCategory": "Sin categoría",
  "tasks.drawer.categoryNeedsType": "Elegí un tipo primero",
  "tasks.drawer.delete": "Eliminar tarea",
  "tasks.drawer.deleteConfirm": "¿Eliminar esta tarea?",
  "config.card.confirm": "Sí, eliminar",
  "time.start": "Empezar a contar",
};

vi.stubGlobal("useI18n", () => ({
  t: (key: string) => MESSAGES[key] ?? key,
}));

const clients = [{ id: "c1", name: "Acme Studio" }];
const types = [
  { id: "t1", name: "Diseño" },
  { id: "t2", name: "Marketing" },
];

describe("task-drawer", () => {
  beforeEach(() => {
    categoriesMock.mockClear();
  });

  afterEach(cleanup);

  it("preselects a type (it is required) and enables the category", async () => {
    render(TaskDrawer, {
      props: { open: true, initial: null, clients, types },
    });

    const typeSelect = (await screen.findByTestId(
      "task-type",
    )) as HTMLSelectElement;
    expect(typeSelect.value).toBe("t1");

    await waitFor(() => expect(categoriesMock).toHaveBeenCalledWith("t1"));
    const category = screen.getByTestId("task-category") as HTMLSelectElement;
    expect(category.disabled).toBe(false);
  });

  it("disables the category again when the type is cleared", async () => {
    render(TaskDrawer, {
      props: { open: true, initial: null, clients, types },
    });

    const typeSelect = (await screen.findByTestId(
      "task-type",
    )) as HTMLSelectElement;
    // Vue removes the `value` attribute of a `:value="null"` option, so the
    // DOM value of the empty option is its TEXT: select it by text.
    const empty = Array.from(typeSelect.options).find(
      (option) => option.textContent?.trim() === "Elegí un tipo",
    )!;
    await fireEvent.update(typeSelect, empty.value);

    const category = screen.getByTestId("task-category") as HTMLSelectElement;
    expect(category.disabled).toBe(true);
    expect(category.title).toBe("Elegí un tipo primero");
  });

  it("explains the disabled category with text the user can read", async () => {
    render(TaskDrawer, {
      props: { open: true, initial: null, clients, types },
    });

    const typeSelect = (await screen.findByTestId(
      "task-type",
    )) as HTMLSelectElement;
    const empty = Array.from(typeSelect.options).find(
      (option) => option.textContent?.trim() === "Elegí un tipo",
    )!;
    await fireEvent.update(typeSelect, empty.value);

    // A `title` attribute is not announced and does not exist on touch
    // (R-27): the state needs a text of its own next to the control.
    const hint = screen.getByTestId("task-category-hint");
    expect(hint.textContent).toContain("Elegí un tipo primero");
    expect(
      screen.getByTestId("task-category").getAttribute("aria-describedby"),
    ).toBe(hint.getAttribute("id"));
  });

  it("enables the save button without a type (the type is optional)", async () => {
    render(TaskDrawer, {
      props: { open: true, initial: null, clients, types },
    });

    const title = (await screen.findByLabelText("Título")) as HTMLInputElement;
    await fireEvent.update(title, "Sin tipo");
    const typeSelect = screen.getByTestId("task-type") as HTMLSelectElement;
    const empty = Array.from(typeSelect.options).find(
      (option) => option.textContent?.trim() === "Elegí un tipo",
    )!;
    await fireEvent.update(typeSelect, empty.value);

    const save = screen.getByTestId("drawer-save") as HTMLButtonElement;
    expect(save.disabled).toBe(false);
  });

  it("saves without a type (submit with typeId null and no category)", async () => {
    const { emitted } = render(TaskDrawer, {
      props: { open: true, initial: null, clients, types },
    });

    await fireEvent.update(screen.getByLabelText("Título"), "Sin tipo");
    const typeSelect = screen.getByTestId("task-type") as HTMLSelectElement;
    const empty = Array.from(typeSelect.options).find(
      (option) => option.textContent?.trim() === "Elegí un tipo",
    )!;
    await fireEvent.update(typeSelect, empty.value);

    screen.getByTestId("drawer-save").click();

    await waitFor(() => {
      const payload = emitted().submit?.[0]?.[0] as {
        title: string;
        typeId: string | null;
        categoryId: string | null;
      };
      expect(payload.title).toBe("Sin tipo");
      expect(payload.typeId).toBeNull();
      // Without a type there is no category: the category belongs to a type.
      expect(payload.categoryId).toBeNull();
    });
  });

  it("loads the categories of the chosen type and enables the select", async () => {
    render(TaskDrawer, {
      props: { open: true, initial: null, clients, types },
    });

    const typeSelect = (await screen.findByTestId(
      "task-type",
    )) as HTMLSelectElement;
    await fireEvent.update(typeSelect, "t1");

    await waitFor(() => expect(categoriesMock).toHaveBeenCalledWith("t1"));
    const category = screen.getByTestId("task-category") as HTMLSelectElement;
    expect(category.disabled).toBe(false);
    expect(category.textContent).toContain("Web");
  });

  it("submits the form values", async () => {
    const { emitted } = render(TaskDrawer, {
      props: { open: true, initial: null, clients, types },
    });

    await fireEvent.update(screen.getByLabelText("Título"), "Nueva web");
    const typeSelect = screen.getByTestId("task-type") as HTMLSelectElement;
    await fireEvent.update(typeSelect, "t1");
    await waitFor(() => expect(categoriesMock).toHaveBeenCalled());

    screen.getByTestId("drawer-save").click();

    await waitFor(() => {
      const payload = emitted().submit?.[0]?.[0] as {
        title: string;
        typeId: string | null;
      };
      expect(payload.title).toBe("Nueva web");
      expect(payload.typeId).toBe("t1");
    });
  });

  it("does not submit an empty title", async () => {
    const { emitted } = render(TaskDrawer, {
      props: { open: true, initial: null, clients, types },
    });

    screen.getByTestId("drawer-save").click();

    await waitFor(() => expect(emitted().submit).toBeUndefined());
  });

  it("emits remove with the task id in edit mode", async () => {
    const task: Task = {
      id: "task-1",
      title: "Tarea",
      description: null,
      stateId: "s1",
      typeId: "t1",
      categoryId: null,
      clientId: null,
      kanbanOrder: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const { emitted } = render(TaskDrawer, {
      props: { open: true, initial: task, clients, types },
    });

    // The confirmation is the first click now (F51): the mutation fires
    // from the explicit yes of the inline confirmation.
    await fireEvent.click(screen.getByTestId("task-delete"));
    await fireEvent.click(screen.getByTestId("inline-confirm-yes"));

    await waitFor(() => expect(emitted().remove).toEqual([["task-1"]]));
  });

  /**
   * F51: the delete fired from a single click, with no way back (the API
   * soft-deletes the row and no endpoint restores it). The confirmation
   * comes first and the mutation only fires from the explicit yes.
   */
  it("asks before deleting: the first click opens the confirmation", async () => {
    const task: Task = {
      id: "task-1",
      title: "Tarea",
      description: null,
      stateId: "s1",
      typeId: "t1",
      categoryId: null,
      clientId: null,
      kanbanOrder: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const { emitted } = render(TaskDrawer, {
      props: { open: true, initial: task, clients, types },
    });

    await fireEvent.click(screen.getByTestId("task-delete"));

    // The question is on screen and nothing was deleted yet.
    expect(screen.getByTestId("inline-confirm").textContent).toContain(
      "¿Eliminar esta tarea?",
    );
    expect(emitted().remove).toBeUndefined();
    // The action that opened it is gone: one destructive action at a time.
    expect(screen.queryByTestId("task-delete")).toBeNull();
  });

  it("does not emit remove when the confirmation is cancelled", async () => {
    const task: Task = {
      id: "task-1",
      title: "Tarea",
      description: null,
      stateId: "s1",
      typeId: "t1",
      categoryId: null,
      clientId: null,
      kanbanOrder: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const { emitted } = render(TaskDrawer, {
      props: { open: true, initial: task, clients, types },
    });

    await fireEvent.click(screen.getByTestId("task-delete"));
    await fireEvent.click(screen.getByTestId("inline-confirm-no"));

    expect(emitted().remove).toBeUndefined();
    // And the delete action is back, so the user can change their mind again.
    expect(screen.getByTestId("task-delete")).toBeDefined();
  });

  it("closes the confirmation when the drawer opens for another task", async () => {
    const task: Task = {
      id: "task-1",
      title: "Tarea",
      description: null,
      stateId: "s1",
      typeId: "t1",
      categoryId: null,
      clientId: null,
      kanbanOrder: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const { rerender } = render(TaskDrawer, {
      props: { open: true, initial: task, clients, types },
    });

    await fireEvent.click(screen.getByTestId("task-delete"));
    expect(screen.getByTestId("inline-confirm")).toBeDefined();

    // The drawer closes and opens again on another task: a stale
    // confirmation would delete the wrong row.
    await rerender({ open: false, initial: task, clients, types });
    await rerender({
      open: true,
      initial: { ...task, id: "task-2" },
      clients,
      types,
    });

    expect(screen.queryByTestId("inline-confirm")).toBeNull();
    expect(screen.getByTestId("task-delete")).toBeDefined();
  });

  it("starts a timer linked to the task and closes the drawer", async () => {
    const task: Task = {
      id: "task-1",
      title: "Auditoría web",
      description: null,
      stateId: "s1",
      typeId: "t1",
      categoryId: "k1",
      clientId: "c1",
      kanbanOrder: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const { emitted } = render(TaskDrawer, {
      props: { open: true, initial: task, clients, types },
    });

    await waitFor(() => expect(categoriesMock).toHaveBeenCalledWith("t1"));
    await fireEvent.click(screen.getByTestId("task-start-timer"));

    expect(emitted().startTimer).toEqual([
      [
        {
          title: "Auditoría web",
          taskId: "task-1",
          clientId: "c1",
          typeId: "t1",
          categoryId: "k1",
        },
      ],
    ]);
    // The action closes the drawer: the run is already going.
    expect(emitted().close).toHaveLength(1);
    // The drawer does not start the timer itself, nor save.
    expect(emitted().submit).toBeUndefined();
    expect(emitted().remove).toBeUndefined();
  });

  it("does not offer the start-timer action when creating a task", async () => {
    render(TaskDrawer, {
      props: { open: true, initial: null, clients, types },
    });

    await screen.findByTestId("task-type");
    expect(screen.queryByTestId("task-start-timer")).toBeNull();
  });

  /**
   * The focus indicator of every field of the drawer (F43, reported by
   * T5).
   *
   * `outline-none` writes `--tw-outline-style: none` and
   * `focus-visible:outline-2` only reads it, so the pair painted nothing:
   * the ring of these inputs was invisible. The pattern of the repo is
   * the one of `login-verification.vue`, without the utility that turns
   * the outline off.
   */
  it("shows the focus outline of every field", async () => {
    render(TaskDrawer, {
      props: { open: true, initial: null, clients, types },
    });

    const fields = [
      await screen.findByLabelText("Título"),
      screen.getByTestId("task-client"),
      screen.getByTestId("task-type"),
      screen.getByTestId("task-category"),
      screen.getByTestId("task-due-date"),
    ];
    for (const field of fields) {
      for (const token of [
        "focus-visible:outline-2",
        "focus-visible:outline-offset-2",
        "focus-visible:outline-focus",
      ]) {
        expect(field.className, `${field.id}: ${token}`).toContain(token);
      }
      expect(field.className, field.id).not.toContain("outline-none");
    }
  });

  it("prefills the fields with the edited task", async () => {
    const task: Task = {
      id: "task-1",
      title: "Tarea existente",
      description: "<p>hola</p>",
      stateId: "s1",
      typeId: "t1",
      categoryId: "k1",
      clientId: "c1",
      kanbanOrder: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    render(TaskDrawer, {
      props: { open: true, initial: task, clients, types },
    });

    const title = (await screen.findByLabelText("Título")) as HTMLInputElement;
    expect(title.value).toBe("Tarea existente");
    const client = screen.getByTestId("task-client") as HTMLSelectElement;
    expect(client.value).toBe("c1");
    await waitFor(() => expect(categoriesMock).toHaveBeenCalledWith("t1"));
  });

  /**
   * F9 (T10, S1): the drawer of the task is the drawer of the app: it
   * wraps `EditDrawer`, so it inherits the panel that goes edge to edge
   * and the veil that comes from a token.
   */
  it("uses the flush panel and the token of the scrim", async () => {
    render(TaskDrawer, {
      props: { open: true, initial: null, clients, types },
    });

    const panel = await screen.findByTestId("drawer-panel");
    expect(panel.className).not.toContain("rounded-");
    expect(panel.className).not.toContain("shadow-");
    expect(panel.className).toContain("inset-y-0");

    const overlay = await screen.findByTestId("drawer-overlay");
    expect(overlay.className).toContain("bg-[var(--scrim)]");
    expect(overlay.className).not.toContain("bg-black");
  });
});
