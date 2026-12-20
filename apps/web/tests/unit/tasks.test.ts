import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/vue";
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Task } from "~/domain/task/entities";

const {
  state,
  startMock,
  loadMock,
  setMock,
  addMock,
  editMock,
  deleteTaskMock,
  moveMock,
  toastSuccessMock,
  toastErrorMock,
  announceMock,
} = await vi.hoisted(async () => {
  // Dynamic import on purpose: vi.hoisted runs before the static imports of
  // the module are evaluated (same pattern as tests/unit/time.test.ts).
  const { ref } = await import("vue");
  const state = {
    tasks: ref([] as Task[]),
    columns: ref([] as { id: string; name: string; tasks: Task[]; order?: number }[]),
    clients: ref([] as { id: string; name: string }[]),
    types: ref([] as { id: string; name: string }[]),
    isLoading: ref(false),
    error: ref<string | null>(null),
    params: ref({} as Record<string, string>),
    clientNameById: ref(new Map([["client-1", "Acme"]])),
    categoryNameById: ref(new Map([["cat-1", "Web"]])),
    categoryColorById: ref(new Map([["cat-1", "data-blue"]])),
  };
  return {
    state,
    startMock: vi.fn(async () => {}),
    loadMock: vi.fn(async () => {}),
    setMock: vi.fn(async () => {}),
    addMock: vi.fn(async () => {}),
    editMock: vi.fn(async () => {}),
    deleteTaskMock: vi.fn(async () => {}),
    moveMock: vi.fn(async () => {}),
    toastSuccessMock: vi.fn(() => "id-success"),
    toastErrorMock: vi.fn(() => "id-error"),
    announceMock: vi.fn(),
  };
});

vi.mock("~/shared/composables/use-tasks", () => ({
  useTasks: () => ({
    tasks: state.tasks,
    columns: state.columns,
    clients: state.clients,
    types: state.types,
    isLoading: state.isLoading,
    error: state.error,
    clientNameById: state.clientNameById,
    categoryNameById: state.categoryNameById,
    categoryColorById: state.categoryColorById,
    load: loadMock,
    add: addMock,
    edit: editMock,
    deleteTask: deleteTaskMock,
    move: moveMock,
  }),
}));

vi.mock("~/shared/composables/use-route-search", () => ({
  useRouteSearch: () => ({ params: state.params, set: setMock }),
}));

vi.mock("~/shared/composables/use-timer", () => ({
  useTimer: () => ({ start: startMock }),
}));

// The feedback layer (T6, F49): the view announces through the toast
// library, which is what the mounted Toaster of app.vue renders.
vi.mock("vue-sonner", () => ({
  toast: { success: toastSuccessMock, error: toastErrorMock },
}));

// The other channel: an inline error that has no toast (the drawer stays
// open with the message next to the form) goes to the live region.
vi.mock("~/shared/composables/use-announcer", () => ({
  useAnnouncer: () => ({ announce: announceMock }),
}));

import type * as TaskAdapter from "~/infrastructure/task/orpc-task";

vi.mock("~/infrastructure/task/orpc-task", async (importOriginal) => {
  const original = await importOriginal<typeof TaskAdapter>();
  return { ...original, listCategoriesForType: vi.fn(async () => []) };
});

import TasksView from "~/ui/views/tasks.vue";
import KanbanBoard from "~/ui/organisms/kanban-board.vue";

vi.stubGlobal("useI18n", () => ({
  t: (key: string, named?: Record<string, unknown>) =>
    named ? `${key} ${JSON.stringify(named)}` : key,
}));

const TASK: Task = {
  id: "task-1",
  title: "Auditoría web",
  description: null,
  stateId: "state-1",
  clientId: "client-1",
  typeId: "type-1",
  categoryId: "cat-1",
  dueDate: null,
  kanbanOrder: 1,
} as Task;

beforeEach(() => {
  state.tasks.value = [TASK];
  state.columns.value = [{ id: "state-1", name: "Pendiente", tasks: [TASK] }];
  state.clients.value = [{ id: "client-1", name: "Acme" }];
  state.types.value = [{ id: "type-1", name: "Diseño" }];
  // The list view keeps the drawer under test free of the kanban's
  // drag-and-drop machinery, which this test does not exercise.
  state.params.value = { edit: "task-1", view: "lista" };
  startMock.mockClear();
  setMock.mockClear();
  addMock.mockClear();
  editMock.mockClear();
  deleteTaskMock.mockClear();
  moveMock.mockClear();
  toastSuccessMock.mockClear();
  toastErrorMock.mockClear();
  announceMock.mockClear();
});

afterEach(() => cleanup());

/**
 * The shortcuts of the screen (T7, F3).
 *
 * They are declared first on purpose: the keyboard layer is a registry
 * that lives for the whole file, so a view mounted by an earlier block
 * would still hold its own `n` and `/`.
 */
describe("los atajos de /tasks", () => {
  let wrapper: ReturnType<typeof mount> | null = null;

  function renderView() {
    state.params.value = { view: "kanban" };
    state.columns.value = [
      { id: "state-1", name: "Pendiente", tasks: [TASK], order: 1 },
    ];
    // Attached to the document: the keyboard layer listens on `document`.
    wrapper = mount(TasksView, { attachTo: document.body });
    return wrapper;
  }

  function press(key: string, target: EventTarget = document.body) {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );
  }

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
  });

  it("crea una tarea con n", async () => {
    renderView();

    press("n");
    await flushPromises();

    expect(setMock).toHaveBeenCalledWith({ drawer: "new", edit: "" });
  });

  it("no crea una tarea con n mientras se escribe en el buscador", async () => {
    renderView();

    press("n", wrapper!.find('[data-testid="tasks-search"]').element);
    await flushPromises();

    expect(setMock).not.toHaveBeenCalledWith({ drawer: "new", edit: "" });
  });

  it("lleva el foco al buscador con /", async () => {
    renderView();

    press("/");
    await flushPromises();

    expect(document.activeElement).toBe(
      wrapper!.find('[data-testid="tasks-search"]').element,
    );
  });
});

describe("tasks view", () => {
  it("starts a timer linked to the task when the drawer asks for it", async () => {
    render(TasksView);

    const action = await screen.findByTestId("task-start-timer");
    await fireEvent.click(action);

    await waitFor(() => expect(startMock).toHaveBeenCalledTimes(1));
    expect(startMock.mock.calls[0]?.[0]).toEqual({
      title: "Auditoría web",
      taskId: "task-1",
      clientId: "client-1",
      typeId: "type-1",
      categoryId: "cat-1",
    });
  });

  it("closes the drawer after starting the timer", async () => {
    render(TasksView);

    await fireEvent.click(await screen.findByTestId("task-start-timer"));

    await waitFor(() => expect(startMock).toHaveBeenCalled());
    expect(setMock).toHaveBeenCalledWith({ drawer: "", edit: "" });
  });
});

/**
 * The feedback layer of /tasks (T6, F49, F51 and F56).
 *
 * Before this pass a create, an update and a delete happened in silence
 * and a failed move rolled the card back without a word.
 */
describe("la capa de feedback de tareas", () => {
  it("anuncia la tarea creada", async () => {
    state.params.value = { drawer: "new", view: "lista" };
    render(TasksView);

    await fireEvent.update(
      await screen.findByLabelText("tasks.drawer.title"),
      "Nueva web",
    );
    await fireEvent.click(screen.getByTestId("drawer-save"));

    await waitFor(() => expect(addMock).toHaveBeenCalledTimes(1));
    expect(toastSuccessMock).toHaveBeenCalledWith("feedback.task.created");
  });

  it("anuncia la tarea guardada", async () => {
    render(TasksView);

    await fireEvent.click(await screen.findByTestId("drawer-save"));

    await waitFor(() => expect(editMock).toHaveBeenCalledTimes(1));
    expect(toastSuccessMock).toHaveBeenCalledWith("feedback.task.updated");
  });

  /**
   * A save that fails already says so inside the drawer (PRD-v4 §11.5:
   * inline, not blocking), so it keeps the drawer open and adds no toast.
   * The inline message has no channel of its own, so it goes to the live
   * region: one channel per message.
   */
  it("deja el error del guardado en el drawer y lo anuncia en la región viva", async () => {
    editMock.mockRejectedValueOnce(new Error("boom"));
    render(TasksView);

    await fireEvent.click(await screen.findByTestId("drawer-save"));

    expect(await screen.findByTestId("drawer-error")).toBeDefined();
    expect(announceMock).toHaveBeenCalledWith("config.drawer.saveError", {
      politeness: "assertive",
    });
    expect(toastSuccessMock).not.toHaveBeenCalled();
    expect(toastErrorMock).not.toHaveBeenCalled();
    // The drawer stays open: a silent close would look like a save.
    expect(setMock).not.toHaveBeenCalledWith({ drawer: "", edit: "" });
  });

  it("anuncia en la región viva el error al empezar el timer", async () => {
    startMock.mockRejectedValueOnce(new Error("boom"));
    render(TasksView);

    await fireEvent.click(await screen.findByTestId("task-start-timer"));

    expect(await screen.findByTestId("drawer-error")).toBeDefined();
    expect(announceMock).toHaveBeenCalledWith("time.startError", {
      politeness: "assertive",
    });
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  it("pide confirmación antes de eliminar y no borra si se cancela", async () => {
    render(TasksView);

    await fireEvent.click(await screen.findByTestId("task-delete"));

    expect(screen.getByTestId("inline-confirm")).toBeDefined();
    expect(deleteTaskMock).not.toHaveBeenCalled();

    await fireEvent.click(screen.getByTestId("inline-confirm-no"));

    expect(deleteTaskMock).not.toHaveBeenCalled();
    expect(toastSuccessMock).not.toHaveBeenCalled();
  });

  it("elimina y anuncia cuando la confirmación se acepta", async () => {
    render(TasksView);

    await fireEvent.click(await screen.findByTestId("task-delete"));
    await fireEvent.click(screen.getByTestId("inline-confirm-yes"));

    await waitFor(() => expect(deleteTaskMock).toHaveBeenCalledWith("task-1"));
    expect(toastSuccessMock).toHaveBeenCalledWith("feedback.task.deleted");
    expect(setMock).toHaveBeenCalledWith({ drawer: "", edit: "" });
  });

  it("anuncia el error cuando el borrado falla y deja el drawer abierto", async () => {
    deleteTaskMock.mockRejectedValueOnce(new Error("boom"));
    render(TasksView);

    await fireEvent.click(await screen.findByTestId("task-delete"));
    await fireEvent.click(screen.getByTestId("inline-confirm-yes"));

    await waitFor(() =>
      expect(toastErrorMock).toHaveBeenCalledWith("feedback.task.deleteError"),
    );
    expect(setMock).not.toHaveBeenCalledWith({ drawer: "", edit: "" });
  });

  /**
   * F56: the failed move rolled the board back and said nothing, so the
   * user watched the card jump back with no explanation and could try
   * again forever.
   */
  it("anuncia el error cuando el movimiento falla", async () => {
    state.params.value = { view: "kanban" };
    moveMock.mockRejectedValueOnce(new Error("boom"));
    const wrapper = mount(TasksView);

    wrapper.findComponent(KanbanBoard).vm.$emit("move", {
      id: "task-1",
      targetStateId: "state-1",
      index: 0,
      columnTasks: [],
    });
    await flushPromises();

    expect(moveMock).toHaveBeenCalledTimes(1);
    expect(toastErrorMock).toHaveBeenCalledWith("feedback.task.moveError");
    // The keyboard layer is a registry that lives for the whole file: a
    // view that stays mounted keeps its shortcuts registered and claims
    // the keys of the view that comes after it.
    wrapper.unmount();
  });

  it("no anuncia nada cuando el movimiento funciona", async () => {
    state.params.value = { view: "kanban" };
    const wrapper = mount(TasksView);

    wrapper.findComponent(KanbanBoard).vm.$emit("move", {
      id: "task-1",
      targetStateId: "state-1",
      index: 0,
      columnTasks: [],
    });
    await flushPromises();

    expect(moveMock).toHaveBeenCalledTimes(1);
    expect(toastErrorMock).not.toHaveBeenCalled();
    expect(toastSuccessMock).not.toHaveBeenCalled();
    wrapper.unmount();
  });
});

/**
 * The keyboard of the board (F4, T7).
 *
 * A keyboard move drives the SAME mutation the drag drives, so the
 * optimistic rebuild, its rollback and the error toast of F56 belong to
 * the keyboard too: a second mutation path would have its own rollback
 * and its own silence.
 */
describe("el teclado del tablero", () => {
  let wrapper: ReturnType<typeof mount> | null = null;

  function boardWithTwoColumns() {
    state.params.value = { view: "kanban" };
    // The board sorts its columns by `order`: a fixture without it makes
    // the comparator return NaN and the board reads in an undefined order.
    state.columns.value = [
      { id: "state-1", name: "Pendiente", tasks: [TASK], order: 1 },
      { id: "state-2", name: "En progreso", tasks: [], order: 2 },
    ];
    // Attached to the document: the keyboard layer listens on `document`,
    // so a detached tree never receives the keystroke.
    wrapper = mount(TasksView, { attachTo: document.body });
    return wrapper;
  }

  function pressArrowRight() {
    wrapper
      ?.find('[data-task-id="task-1"]')
      .element.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowRight",
          bubbles: true,
          cancelable: true,
        }),
      );
  }

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
  });

  it("mueve la tarjeta con la flecha usando la mutación del drag", async () => {
    boardWithTwoColumns();

    const card = wrapper!.find('[data-task-id="task-1"]');
    expect(card.exists()).toBe(true);
    pressArrowRight();
    await flushPromises();

    expect(moveMock).toHaveBeenCalledTimes(1);
    expect(moveMock.mock.calls[0]?.[0]).toMatchObject({
      id: "task-1",
      targetStateId: "state-2",
    });
  });

  it("anuncia el error cuando el movimiento con teclado falla", async () => {
    moveMock.mockRejectedValueOnce(new Error("boom"));
    boardWithTwoColumns();

    pressArrowRight();
    await flushPromises();

    expect(moveMock).toHaveBeenCalledTimes(1);
    expect(toastErrorMock).toHaveBeenCalledWith("feedback.task.moveError");
  });
});

/**
 * The due-date filter after D4 (T8): the five pills left the toolbar and
 * live inside the "Filtrar" popover, which carries the badge of the active
 * filters. The filter itself did not change: it still lives in the URL, so
 * a filtered view can still be shared and survives a reload.
 */
describe("el popover Filtrar de /tasks", () => {
  const OVERDUE: Task = {
    ...TASK,
    id: "task-2",
    title: "Entrega vencida",
    dueDate: new Date(Date.now() - 24 * 60 * 60 * 1000),
  } as Task;

  beforeEach(() => {
    state.tasks.value = [TASK, OVERDUE];
    state.params.value = { view: "lista" };
  });

  it("no muestra las pills hasta que se abre el popover", () => {
    render(TasksView);

    expect(screen.queryByTestId("tasks-due-filter")).toBeNull();
    expect(screen.getByTestId("tasks-filter-trigger")).toBeDefined();
  });

  it("guarda el filtro elegido en la URL y cierra el popover", async () => {
    render(TasksView);

    await fireEvent.click(screen.getByTestId("tasks-filter-trigger"));
    await fireEvent.click(screen.getByTestId("tasks-due-filter-vencidas"));

    expect(setMock).toHaveBeenCalledWith({ due: "vencidas" });
    expect(screen.queryByTestId("tasks-due-filter")).toBeNull();
  });

  it("cuenta los filtros activos en el badge del disparador", () => {
    state.params.value = { view: "lista", due: "vencidas" };

    render(TasksView);

    expect(screen.getByTestId("tasks-filter-badge").textContent).toBe("1");
  });

  it("no muestra badge cuando no hay filtro activo", () => {
    render(TasksView);

    expect(screen.queryByTestId("tasks-filter-badge")).toBeNull();
  });

  it("sigue filtrando las tareas por el vencimiento elegido", () => {
    state.params.value = { view: "lista", due: "vencidas" };

    render(TasksView);

    expect(screen.getByText("Entrega vencida")).toBeDefined();
    expect(screen.queryByText("Auditoría web")).toBeNull();
  });

  it("cierra el popover con Escape", async () => {
    render(TasksView);

    await fireEvent.click(screen.getByTestId("tasks-filter-trigger"));
    expect(screen.getByTestId("tasks-due-filter")).toBeDefined();

    document.body.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );

    await waitFor(() =>
      expect(screen.queryByTestId("tasks-due-filter")).toBeNull(),
    );
  });
});

/**
 * The toolbar of /tasks (F11, T11, D4).
 *
 * The screen carried two rows of chrome: the row of the search field and
 * the row of the five due pills. D4 moved the pills into the "Filtrar"
 * popover and F11 asks for the rest of it: ONE row of controls, drawn
 * with the vocabulary of the app (32 px, the flat radius, the ring of the
 * repo).
 */
describe("la barra de herramientas de /tasks", () => {
  beforeEach(() => {
    state.params.value = { view: "lista" };
  });

  it("es una sola fila: la busqueda, el filtro y las vistas", () => {
    render(TasksView);

    const toolbar = screen.getByTestId("tasks-toolbar");
    expect(toolbar.contains(screen.getByTestId("tasks-search"))).toBe(true);
    expect(toolbar.contains(screen.getByTestId("tasks-filter-trigger"))).toBe(
      true,
    );
    expect(toolbar.contains(screen.getByTestId("view-switcher"))).toBe(true);
    // A row that wraps is two rows on a small screen.
    expect(toolbar.className).not.toContain("flex-wrap");
  });

  it("no deja los filtros en una fila propia: viven en el popover", () => {
    render(TasksView);

    expect(screen.queryByTestId("tasks-due-filter")).toBeNull();
    expect(
      screen
        .getByTestId("tasks-toolbar")
        .querySelectorAll("[data-testid^='tasks-due-filter-']"),
    ).toHaveLength(0);
  });

  it("dibuja los controles con la densidad del vocabulario", () => {
    render(TasksView);

    const search = screen.getByTestId("tasks-search");
    expect(search.className).toContain("h-8");
    expect(search.className).not.toContain("rounded-full");
    expect(screen.getByTestId("tasks-filter-trigger").className).toContain(
      "h-8",
    );
  });

  /**
   * The switcher of the views is the shared one now, so the behaviour it
   * had is checked here: the view of the list changes when the user picks
   * another one.
   */
  it("el switcher de las vistas cambia la vista", async () => {
    render(TasksView);

    await fireEvent.click(screen.getByTestId("tasks-view-kanban"));

    expect(setMock).toHaveBeenCalledWith({ view: "kanban" });
  });

  /**
   * The ring of the repo (F43): `outline-none` is not part of it. In
   * Tailwind v4 it writes `--tw-outline-style: none`, and
   * `focus-visible:outline-2` only reads that property, so the pair
   * paints nothing.
   */
  it("el buscador pinta el anillo de foco del repo", () => {
    render(TasksView);

    const search = screen.getByTestId("tasks-search");
    for (const token of [
      "focus-visible:outline-2",
      "focus-visible:outline-offset-2",
      "focus-visible:outline-focus",
    ]) {
      expect(search.className, token).toContain(token);
    }
    expect(search.className).not.toContain("outline-none");
  });
});

/**
 * The empty state of /tasks (F59, T15, S2).
 *
 * A screen with no tasks said so and stopped there: it named the action in
 * words and offered no way to take it. The empty state now names the next
 * action and carries it, and a list emptied by the search or the filter
 * says what to clear instead of asking for a task that already exists.
 */
describe("el empty state de /tasks", () => {
  it("nombra la próxima acción cuando no hay ninguna tarea", () => {
    state.tasks.value = [];
    state.columns.value = [];
    state.params.value = { view: "lista" };

    render(TasksView);

    expect(screen.getByTestId("tasks-empty").textContent).toContain(
      "tasks.emptyTitle",
    );
    expect(screen.getByTestId("tasks-empty-create").textContent).toContain(
      "tasks.emptyAction",
    );
  });

  it("crea la primera tarea desde el empty state", async () => {
    state.tasks.value = [];
    state.columns.value = [];
    state.params.value = { view: "lista" };
    render(TasksView);

    await fireEvent.click(screen.getByTestId("tasks-empty-create"));

    expect(setMock).toHaveBeenCalledWith({ drawer: "new", edit: "" });
  });

  it("nombra limpiar el filtro cuando el filtro esconde todas las tareas", () => {
    state.tasks.value = [TASK];
    state.params.value = { view: "lista", due: "vencidas" };

    render(TasksView);

    expect(screen.getByTestId("tasks-empty").textContent).toContain(
      "tasks.emptyFiltered",
    );
    expect(screen.getByTestId("tasks-empty-clear")).toBeDefined();
  });

  it("limpia la búsqueda y el filtro desde el empty state", async () => {
    state.tasks.value = [TASK];
    state.params.value = { view: "lista", due: "vencidas" };
    render(TasksView);

    await fireEvent.click(screen.getByTestId("tasks-empty-clear"));

    expect(setMock).toHaveBeenCalledWith({ due: "todas" });
  });
});
