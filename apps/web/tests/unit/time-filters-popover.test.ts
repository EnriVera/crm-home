import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The filters of /time live behind one trigger (T14, F31, D4).
 *
 * The subject of the screen is the day: the rail of 24 hours and the
 * sessions of that day. The five controls that sat on top of it turned the
 * day into a toolbar, so the search stays on screen (it is the control
 * people reach for) and the other four go behind a "Filtrar" popover, the
 * way /tasks does it.
 *
 * These tests are about what the reader can do: the filters open from the
 * trigger, they are reachable with the keyboard, Escape closes them and
 * filtering still narrows the rail.
 */

const { state, loadFiltersMock, listTasksMock, announceMock } = await vi.hoisted(
  async () => {
    // Dynamic import on purpose: vi.hoisted runs before the static imports
    // of the module are evaluated (same pattern as tests/unit/time.test.ts).
    const { ref } = await import("vue");
    const state = {
      run: ref(null),
      history: ref([]),
      elapsedSeconds: ref(0),
      isLoading: ref(false),
      error: ref(null),
      taskList: ref([]),
      typeNames: ref(new Map()),
      categoryNames: ref(new Map()),
      clientNames: ref(new Map()),
      filtersError: ref(null),
    };
    return {
      state,
      loadFiltersMock: vi.fn(async () => {}),
      listTasksMock: vi.fn(async () => []),
      announceMock: vi.fn(),
    };
  },
);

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
      sync: vi.fn(async () => {}),
      start: vi.fn(async () => {}),
      stop: vi.fn(async () => null),
    }),
  };
});

vi.mock("~/shared/composables/use-time-filters", () => ({
  useTimeFilters: () => ({
    taskList: state.taskList,
    typeNames: state.typeNames,
    categoryNames: state.categoryNames,
    clientNames: state.clientNames,
    isLoading: state.isLoading,
    error: state.filtersError,
    load: loadFiltersMock,
  }),
}));

vi.mock("~/shared/composables/use-announcer", () => ({
  useAnnouncer: () => ({ announce: announceMock }),
  announce: (...args: unknown[]) => announceMock(...args),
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
  "time.title": "Timer",
  "time.subtitle": "Registrá tu tiempo y ligalo a una tarea",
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
  "time.detail.search": "Buscar una ejecución…",
  "time.detail.allTypes": "Todos los tipos",
  "time.detail.allCategories": "Todas las categorías",
  "time.detail.allTasks": "Todas las tareas",
  "time.detail.allClients": "Todos los clientes",
  "time.detail.filterTrigger": "Filtrar",
  "time.detail.filterLabel": "Filtrar las ejecuciones",
  "time.detail.matching": "{count} ejecuciones coinciden con el filtro.",
  "time.detail.empty": "Ninguna ejecución coincide con los filtros.",
  "time.history.restart": "Reiniciar este timer",
  "time.history.resume": "Reanudar este timer",
  "time.history.total": "Total registrado: {time}",
  "time.origin.manual": "Manual",
  "time.origin.resumed": "Reanudado",
  "time.rail.title": "Tu día",
  "time.rail.dayNavigation": "Cambiar el día",
  "time.rail.previousDay": "Día anterior",
  "time.rail.nextDay": "Día siguiente",
  "time.rail.today": "Hoy",
  "time.rail.sessions": "Sesiones del día",
  "time.rail.running": "Corriendo ahora",
  "time.rail.empty": "Todavía no registraste tiempo este día.",
  "time.rail.dayChanged": "Mostrando el {day}",
  "time.rail.selected": "Sesión seleccionada: {title}",
  "shortcuts.time.closeFilter": "Cerrar el popover de filtros",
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

/**
 * Whether the element is on screen: a hidden ancestor hides it too, and an
 * element that is not in the document at all is not on screen either.
 */
function isOnScreen(element: Element | null): boolean {
  if (!element) return false;

  let node: HTMLElement | null = element as HTMLElement;
  while (node) {
    if (node.style?.display === "none") return false;
    node = node.parentElement;
  }
  return true;
}

/** A session of today, at the hour the rail draws it. */
function sessionOfToday(
  id: string,
  title: string,
  typeId: string | null,
  clientId: string | null,
  fromHour: number,
  seconds: number,
) {
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  const start = new Date(dayStart.getTime() + fromHour * 3_600_000);

  return {
    id,
    title,
    taskId: null,
    clientId,
    typeId,
    categoryId: null,
    start,
    end: new Date(start.getTime() + seconds * 1000),
    durationSeconds: seconds,
    origin: "manual" as const,
    lastHeartbeat: null,
  };
}

describe("the filters of /time live behind one trigger (T14, F31)", () => {
  beforeEach(() => {
    state.run.value = null;
    state.history.value = [
      sessionOfToday("r1", "Auditoría web", "t1", "c1", 1, 3600),
      sessionOfToday("r2", "Logo de Acme", "t1", "c2", 3, 1800),
      sessionOfToday("r3", "Reunión con Norte", "t2", "c1", 5, 900),
    ];
    state.elapsedSeconds.value = 0;
    state.error.value = null;
    state.taskList.value = [];
    state.typeNames.value = new Map([
      ["t1", "Diseño"],
      ["t2", "Web"],
    ]);
    state.categoryNames.value = new Map([["k1", "Sitio"]]);
    state.clientNames.value = new Map([
      ["c1", "Acme Studio"],
      ["c2", "Norte Digital"],
    ]);
    state.filtersError.value = null;
    announceMock.mockClear();
  });

  afterEach(cleanup);

  it("keeps the search on screen and the four filters behind the popover", async () => {
    render(TimeView);

    const trigger = await screen.findByTestId("time-filter-trigger");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    // The four filters are not painted: the subject of the screen is the day.
    for (const id of [
      "detail-type-filter",
      "detail-category-filter",
      "detail-task-filter",
      "detail-client-filter",
    ]) {
      expect(isOnScreen(screen.queryByTestId(id)), id).toBe(false);
    }

    // The search is the control people reach for: it stays on screen and
    // it is not part of the popover.
    const search = screen.getByTestId("detail-search");
    expect(isOnScreen(search)).toBe(true);
    expect(search.closest("[data-testid='time-filter-panel']")).toBeNull();
  });

  it("opens the filters from the trigger and narrows the rail with them", async () => {
    render(TimeView);
    await waitFor(() =>
      expect(screen.getAllByTestId("time-rail-block")).toHaveLength(3),
    );

    const trigger = screen.getByTestId("time-filter-trigger");
    await fireEvent.click(trigger);

    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(isOnScreen(screen.getByTestId("detail-type-filter"))).toBe(true);

    await fireEvent.update(screen.getByTestId("detail-type-filter"), "t1");

    await waitFor(() =>
      expect(screen.getAllByTestId("time-rail-block")).toHaveLength(2),
    );
    const blocks = screen.getAllByTestId("time-rail-block");
    expect(blocks.map((block) => block.textContent).join(" ")).not.toContain(
      "Reunión con Norte",
    );
  });

  it("closes the popover with Escape and gives the focus back to the trigger", async () => {
    render(TimeView);

    const trigger = screen.getByTestId("time-filter-trigger");
    await fireEvent.click(trigger);
    expect(isOnScreen(screen.queryByTestId("detail-type-filter"))).toBe(true);

    document.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );

    await waitFor(() =>
      expect(trigger.getAttribute("aria-expanded")).toBe("false"),
    );
    expect(isOnScreen(screen.queryByTestId("detail-type-filter"))).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });

  it("closes the popover with a click outside of it", async () => {
    render(TimeView);

    const trigger = screen.getByTestId("time-filter-trigger");
    await fireEvent.click(trigger);
    expect(isOnScreen(screen.queryByTestId("detail-type-filter"))).toBe(true);

    await fireEvent.pointerDown(document.body);

    await waitFor(() =>
      expect(trigger.getAttribute("aria-expanded")).toBe("false"),
    );
  });

  it("counts the filters that are on in the badge of the trigger", async () => {
    render(TimeView);

    const trigger = screen.getByTestId("time-filter-trigger");
    await fireEvent.click(trigger);
    expect(screen.queryByTestId("time-filter-badge")).toBeNull();

    await fireEvent.update(screen.getByTestId("detail-type-filter"), "t1");
    await waitFor(() =>
      expect(screen.getByTestId("time-filter-badge").textContent).toBe("1"),
    );

    await fireEvent.update(screen.getByTestId("detail-client-filter"), "c1");
    await waitFor(() =>
      expect(screen.getByTestId("time-filter-badge").textContent).toBe("2"),
    );
  });

  it("announces how many sessions are left after a filter", async () => {
    render(TimeView);

    await fireEvent.click(screen.getByTestId("time-filter-trigger"));
    await fireEvent.update(screen.getByTestId("detail-type-filter"), "t1");

    await waitFor(() =>
      expect(announceMock).toHaveBeenCalledWith(
        "2 ejecuciones coinciden con el filtro.",
      ),
    );
  });
});
