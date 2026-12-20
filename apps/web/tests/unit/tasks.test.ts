import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Task } from "~/domain/task/entities";

const { state, startMock, loadMock, setMock } = await vi.hoisted(async () => {
  // Dynamic import on purpose: vi.hoisted runs before the static imports of
  // the module are evaluated (same pattern as tests/unit/time.test.ts).
  const { ref } = await import("vue");
  const state = {
    tasks: ref([] as Task[]),
    columns: ref([] as { id: string; name: string; tasks: Task[] }[]),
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
    add: vi.fn(async () => {}),
    edit: vi.fn(async () => {}),
    deleteTask: vi.fn(async () => {}),
    move: vi.fn(async () => {}),
  }),
}));

vi.mock("~/shared/composables/use-route-search", () => ({
  useRouteSearch: () => ({ params: state.params, set: setMock }),
}));

vi.mock("~/shared/composables/use-timer", () => ({
  useTimer: () => ({ start: startMock }),
}));

import type * as TaskAdapter from "~/infrastructure/task/orpc-task";

vi.mock("~/infrastructure/task/orpc-task", async (importOriginal) => {
  const original = await importOriginal<typeof TaskAdapter>();
  return { ...original, listCategoriesForType: vi.fn(async () => []) };
});

import TasksView from "~/ui/views/tasks.vue";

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
});

afterEach(() => cleanup());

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
