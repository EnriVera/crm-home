import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { state, startMock, stopMock, syncMock, loadFiltersMock, listTasksMock } =
  await vi.hoisted(async () => {
    // Dynamic import on purpose: vi.hoisted runs before the static imports
    // of the module are evaluated (same pattern as tests/unit/dashboard.test.ts).
    const { ref } = await import("vue");
    const state = {
      run: ref(null),
      history: ref([]),
      elapsedSeconds: ref(0),
      isLoading: ref(false),
      error: ref(null),
      taskList: ref([]),
      taskTitles: ref([]),
      typeNames: ref(new Map()),
      categoryNames: ref(new Map()),
      clientNames: ref(new Map()),
      filtersError: ref(null),
      tasks: ref([]),
    };
    return {
      state,
      startMock: vi.fn(async () => {}),
      stopMock: vi.fn(async () => null),
      syncMock: vi.fn(async () => {}),
      loadFiltersMock: vi.fn(async () => {}),
      // The tasks the adapter returns are the ones the test set up.
      listTasksMock: vi.fn(async () => state.tasks.value),
    };
  });

vi.mock("~/shared/composables/use-timer", async () => {
  const { computed } = await import("vue");
  return {
    useTimer: () => ({
      run: state.run,
      history: state.history,
      elapsedSeconds: state.elapsedSeconds,
      isRunning: computed(() => state.run.value !== null),
      isLoading: state.isLoading,
      error: state.error,
      todaySeconds: 0,
      weekSeconds: 0,
      longest: null,
      sync: syncMock,
      start: startMock,
      stop: stopMock,
    }),
  };
});

vi.mock("~/shared/composables/use-time-filters", () => ({
  useTimeFilters: () => ({
    taskList: state.taskList,
    taskTitles: state.taskTitles,
    typeNames: state.typeNames,
    categoryNames: state.categoryNames,
    clientNames: state.clientNames,
    isLoading: state.isLoading,
    error: state.filtersError,
    load: loadFiltersMock,
  }),
}));

import type * as TaskAdapter from "~/infrastructure/task/orpc-task";

vi.mock("~/infrastructure/task/orpc-task", async (importOriginal) => {
  const original = await importOriginal<typeof TaskAdapter>();
  return {
    ...original,
    listTasks: listTasksMock,
  };
});

import TimeView from "~/ui/views/time.vue";

const MESSAGES: Record<string, string> = {
  "time.title": "Temporizador",
  "time.subtitle": "Registrá tu tiempo y ligalo a una tarea",
  "time.start": "Empezar a contar",
  "time.startPlaceholder": "¿Qué estás haciendo?",
  "time.stop": "Parar el timer",
  "time.freeTimer": "Timer libre",
  "time.loadError": "No pudimos cargar tus timers.",
  "time.startError": "No pudimos arrancar el timer.",
  "time.stopError": "No pudimos parar el timer.",
  "time.stats.today": "Hoy",
  "time.stats.runningNow": "Timer corriendo ahora",
  "time.stats.todayHint": "Registrado hoy",
  "time.stats.week": "Esta semana",
  "time.stats.weekHint": "Registrado esta semana",
  "time.stats.longest": "Tarea con más horas",
  "time.stats.noRuns": "Sin registros",
  "time.chart.title": "Tiempo por tipo",
  "time.chart.empty": "Todavía no hay tiempo registrado.",
  "time.detail.title": "Detalle por día",
  "time.detail.search": "Buscar",
  "time.detail.allTypes": "Todos los tipos",
  "time.detail.allCategories": "Todas las categorías",
  "time.detail.allTasks": "Todas las tareas",
  "time.detail.empty": "Sin registros",
  "time.history.today": "Historial de hoy",
  "time.history.week": "Historial de la semana",
  "time.history.range": "Rango del historial",
  "time.history.empty": "Todavía no hay timers en este rango.",
  "time.history.restart": "Reiniciar este timer",
  "time.history.resume": "Reanudar este timer",
  "time.history.total": "Total registrado: {time}",
  "time.range.hoy": "Hoy",
  "time.range.semana": "Esta semana",
  "time.origin.manual": "Manual",
  "time.origin.resumed": "Reanudado",
  "time.rail.title": "Tu día",
  "time.rail.dayNavigation": "Cambiar el día",
  "time.rail.previousDay": "Día anterior",
  "time.rail.nextDay": "Día siguiente",
  "time.rail.today": "Hoy",
  "time.rail.sessions": "Sesiones del día",
  "time.rail.running": "Corriendo ahora",
  "time.rail.empty":
    "Todavía no registraste tiempo este día. Escribí qué estás haciendo y arrancá el timer.",
  "time.rail.dayChanged": "Mostrando el {day}",
  "time.rail.selected": "Sesión seleccionada: {title}",
  "common.loading": "Cargando…",
};

vi.stubGlobal("useI18n", () => ({
  t: (key: string, params?: Record<string, string>) => {
    const message = MESSAGES[key] ?? key;
    return params
      ? message.replace(/\{(\w+)\}/g, (_, name: string) => params[name] ?? "")
      : message;
  },
}));

const TASK = {
  id: "task-1",
  title: "Auditoría web",
  description: null,
  stateId: "s1",
  typeId: "t1",
  categoryId: "k1",
  clientId: "c1",
  kanbanOrder: 1,
  dueDate: null,
  createdAt: new Date("2026-06-01T09:00:00"),
  updatedAt: new Date("2026-06-01T09:00:00"),
};

describe("time view", () => {
  beforeEach(() => {
    state.run.value = null;
    state.history.value = [];
    state.elapsedSeconds.value = 0;
    state.error.value = null;
    state.taskList.value = [];
    state.typeNames.value = new Map();
    state.categoryNames.value = new Map();
    state.clientNames.value = new Map();
    state.filtersError.value = null;
    state.tasks.value = [TASK];
    startMock.mockClear();
    stopMock.mockClear();
    syncMock.mockClear();
    loadFiltersMock.mockClear();
    listTasksMock.mockClear();
  });

  afterEach(cleanup);

  it("starts the timer linked to the task picked from the autocomplete", async () => {
    render(TimeView);

    await waitFor(() => {
      const options = Array.from(
        document.querySelectorAll("datalist option"),
      ).map((option) => option.getAttribute("value"));
      expect(options).toContain("Auditoría web");
    });

    const input = screen.getByTestId(
      "timer-title-input",
    ) as HTMLInputElement;
    await fireEvent.update(input, "Auditoría web");
    await fireEvent.click(screen.getByTestId("timer-start"));

    await waitFor(() =>
      expect(startMock).toHaveBeenCalledWith({
        title: "Auditoría web",
        taskId: "task-1",
        clientId: "c1",
        typeId: "t1",
        categoryId: "k1",
      }),
    );
    // No error surfaced: the start went through.
    expect(screen.queryByTestId("time-error")).toBeNull();
    // The payload is not rebuilt as a bare title besides the linked one.
    expect(startMock).toHaveBeenCalledTimes(1);
  });

  it("starts a free timer with four nulls when the text matches no task", async () => {
    render(TimeView);
    await waitFor(() => expect(listTasksMock).toHaveBeenCalled());

    const input = screen.getByTestId(
      "timer-title-input",
    ) as HTMLInputElement;
    await fireEvent.update(input, "Café con el cliente");
    await fireEvent.click(screen.getByTestId("timer-start"));

    await waitFor(() =>
      expect(startMock).toHaveBeenCalledWith({
        title: "Café con el cliente",
        taskId: null,
        clientId: null,
        typeId: null,
        categoryId: null,
      }),
    );
  });

  it("still renders the running title, chips, clock and stop, and stops", async () => {
    state.run.value = {
      id: "r1",
      title: "Auditoría web",
      taskId: "task-1",
      clientId: "c1",
      typeId: "t1",
      categoryId: "k1",
      start: new Date("2026-06-28T09:00:00"),
      end: null,
      durationSeconds: null,
      origin: "manual",
      lastHeartbeat: null,
    };
    state.elapsedSeconds.value = 3725;
    state.typeNames.value = new Map([["t1", "Diseño"]]);
    state.categoryNames.value = new Map([["k1", "Web"]]);
    state.clientNames.value = new Map([["c1", "Acme Studio"]]);

    render(TimeView);

    const bar = screen.getByTestId("timer-bar");
    expect(bar.textContent).toContain("Auditoría web");
    expect(bar.textContent).toContain("Acme Studio");
    expect(screen.getByTestId("timer-type-chip").textContent).toContain(
      "Diseño",
    );
    expect(screen.getByTestId("timer-category-chip").textContent).toContain(
      "Web",
    );
    expect(screen.getByTestId("timer-clock").textContent?.trim()).toBe(
      "01:02:05",
    );

    await fireEvent.click(screen.getByTestId("timer-stop"));
    await waitFor(() => expect(stopMock).toHaveBeenCalledTimes(1));
  });
  it("draws the day rail with the sessions of today", async () => {
    // The sessions must fall inside today whatever the hour the suite runs at,
    // and `now - 5h` crosses midnight before 05:00. Anchor the clock to at
    // least 06:00 of the local day so every offset below stays in the day the
    // rail draws. (The sandbox runs UTC and the host does not: a test that
    // only passes in one of the two is a broken test.)
    const dayStart = new Date();
    dayStart.setHours(0, 0, 0, 0);
    const now = Math.max(Date.now(), dayStart.getTime() + 6 * 3_600_000);
    state.history.value = [
      {
        id: "r9",
        title: "Auditoría web",
        taskId: "task-1",
        clientId: "c1",
        typeId: "t1",
        categoryId: "k1",
        start: new Date(now - 2 * 3_600_000),
        end: new Date(now - 3_600_000),
        durationSeconds: 3600,
        origin: "manual",
        lastHeartbeat: null,
      },
    ];
    state.typeNames.value = new Map([["t1", "Diseño"]]);

    render(TimeView);

    const blocks = await screen.findAllByTestId("time-rail-block");
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.getAttribute("data-running")).toBe("false");
    // The two lists of the screen are one: the rail and the sessions of the day.
    expect(screen.getAllByTestId("time-row")).toHaveLength(1);
    expect(screen.getAllByTestId("time-row")[0]?.textContent).toContain(
      "Auditoría web",
    );
  });

  it("keeps the search on screen and it still narrows the rail", async () => {
    // The sessions must fall inside today whatever the hour the suite runs at,
    // and `now - 5h` crosses midnight before 05:00. Anchor the clock to at
    // least 06:00 of the local day so every offset below stays in the day the
    // rail draws. (The sandbox runs UTC and the host does not: a test that
    // only passes in one of the two is a broken test.)
    const dayStart = new Date();
    dayStart.setHours(0, 0, 0, 0);
    const now = Math.max(Date.now(), dayStart.getTime() + 6 * 3_600_000);
    state.history.value = [
      {
        id: "r9",
        title: "Auditoría web",
        taskId: "task-1",
        clientId: "c1",
        typeId: "t1",
        categoryId: "k1",
        start: new Date(now - 2 * 3_600_000),
        end: new Date(now - 3_600_000),
        durationSeconds: 3600,
        origin: "manual",
        lastHeartbeat: null,
      },
      {
        id: "r10",
        title: "Logo de Acme",
        taskId: "task-2",
        clientId: "c2",
        typeId: "t2",
        categoryId: "k2",
        start: new Date(now - 5 * 3_600_000),
        end: new Date(now - 4 * 3_600_000),
        durationSeconds: 3600,
        origin: "manual",
        lastHeartbeat: null,
      },
    ];

    render(TimeView);

    // The search is the one control people reach for: it stays on screen
    // and it cuts the rail of the day.
    const search = screen.getByTestId("detail-search");
    expect(search).toBeDefined();
    expect(screen.getAllByTestId("time-rail-block")).toHaveLength(2);

    await fireEvent.update(search, "Auditoría");

    await waitFor(() =>
      expect(screen.getAllByTestId("time-rail-block")).toHaveLength(1),
    );
    expect(screen.getAllByTestId("time-rail-block")[0]?.textContent).toContain(
      "Auditoría web",
    );
  });

  it("names the next action when the day has no sessions", async () => {
    render(TimeView);

    const empty = await screen.findByTestId("time-rail-empty");
    expect(empty.textContent).toContain("arrancá el timer");
    expect(screen.queryAllByTestId("time-rail-block")).toHaveLength(0);
    expect(screen.queryAllByTestId("time-row")).toHaveLength(0);
  });
});
