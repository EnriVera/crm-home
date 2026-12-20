import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import type { Currency } from "~/domain/config/entities";
import type { Expense, Income } from "~/domain/finance/entities";
import type { TimerRun } from "~/domain/time/entities";

/**
 * The client 360 (T13, S7, D5, D8).
 *
 * The backend has no aggregate by client: `/rpc/time/history` returns
 * `timer_client_id` + `timer_duration_seconds` (page cap 500, no per-client
 * filter), `/rpc/tasks/list` returns `task_clie_id` and the movements carry
 * `inco_clie_id` / `expe_clie_id` since T19. So the aggregation is done here,
 * in the front, and these tests pin what it is allowed to claim:
 * the hours of the history by client, the money from the client id of every
 * movement, and an honest "nothing" for a client with no data instead of a
 * row of zeros that reads like a fact.
 */

const {
  listTimerRunsMock,
  listTasksMock,
  listIncomesInWindowMock,
  listExpensesInWindowMock,
  listClientsMock,
  listCurrenciesMock,
} = await vi.hoisted(() => ({
  listTimerRunsMock: vi.fn(),
  listTasksMock: vi.fn(),
  listIncomesInWindowMock: vi.fn(),
  listExpensesInWindowMock: vi.fn(),
  listClientsMock: vi.fn(),
  listCurrenciesMock: vi.fn(),
}));

vi.mock("~/infrastructure/time/orpc-timer", () => ({
  listTimerRuns: listTimerRunsMock,
}));

vi.mock("~/infrastructure/task/orpc-task", () => ({
  listTasks: listTasksMock,
}));

vi.mock("~/infrastructure/finance/orpc-finance", () => ({
  listIncomesInWindow: listIncomesInWindowMock,
  listExpensesInWindow: listExpensesInWindowMock,
}));

vi.mock("~/infrastructure/client/orpc-client", () => ({
  listClients: listClientsMock,
}));

vi.mock("~/infrastructure/config/orpc-config", () => ({
  listCurrencies: listCurrenciesMock,
}));

const ARS: Currency = { id: "cur-ars", name: "Peso argentino", symbol: "$", decimals: 2 };
const USD: Currency = { id: "cur-usd", name: "Dólar", symbol: "US$", decimals: 2 };

function makeRun(id: string, clientId: string | null, seconds: number): TimerRun {
  const start = new Date("2026-06-28T10:00:00.000Z");
  return {
    id,
    title: `Sesión ${id}`,
    taskId: null,
    clientId,
    typeId: null,
    categoryId: null,
    start,
    end: new Date(start.getTime() + seconds * 1000),
    durationSeconds: seconds,
    origin: "manual",
    lastHeartbeat: null,
  };
}

function makeIncome(
  id: string,
  clientId: string | null,
  currencyId: string,
  amount: number,
): Income {
  return {
    id,
    accountId: "acc-1",
    amount,
    currencyId,
    description: null,
    category: null,
    clientId,
    date: "2026-06-28",
    createdAt: new Date("2026-06-28T10:00:00.000Z"),
  };
}

function makeExpense(
  id: string,
  clientId: string | null,
  currencyId: string,
  amount: number,
): Expense {
  return {
    id,
    accountId: "acc-1",
    amount,
    currencyId,
    description: null,
    category: null,
    clientId,
    receiptUrl: null,
    date: "2026-06-28",
    createdAt: new Date("2026-06-28T10:00:00.000Z"),
  };
}

function makeTask(id: string, title: string, clientId: string | null) {
  return {
    id,
    title,
    description: null,
    stateId: "s1",
    typeId: null,
    categoryId: null,
    clientId,
    kanbanOrder: 1,
    dueDate: null,
    createdAt: new Date("2026-06-01T09:00:00.000Z"),
    updatedAt: new Date("2026-06-01T09:00:00.000Z"),
  };
}

describe("useClient360", () => {
  beforeEach(() => {
    for (const mock of [
      listTimerRunsMock,
      listTasksMock,
      listIncomesInWindowMock,
      listExpensesInWindowMock,
      listClientsMock,
      listCurrenciesMock,
    ]) {
      mock.mockReset();
    }
    listTimerRunsMock.mockResolvedValue([]);
    listTasksMock.mockResolvedValue([]);
    listIncomesInWindowMock.mockResolvedValue([]);
    listExpensesInWindowMock.mockResolvedValue([]);
    listClientsMock.mockResolvedValue([
      { id: "c1", name: "Acme Studio" },
      { id: "c2", name: "Norte Digital" },
    ]);
    listCurrenciesMock.mockResolvedValue([ARS, USD]);
  });

  it("suma las horas del historial por cliente", async () => {
    listTimerRunsMock.mockResolvedValue([
      makeRun("r1", "c1", 3600),
      makeRun("r2", "c1", 1800),
      makeRun("r3", "c2", 900),
      makeRun("r4", null, 600),
    ]);
    const { useClient360 } = await import("~/composables/use-client-360");
    const { rows, load } = useClient360();

    await load();

    // The row of the client with the most hours comes first.
    expect(rows.value[0]).toMatchObject({
      clientId: "c1",
      name: "Acme Studio",
      seconds: 5400,
      sessions: 2,
    });
    expect(rows.value[1]).toMatchObject({ clientId: "c2", seconds: 900, sessions: 1 });
    // The time that was never linked to a client is not silently dropped.
    expect(rows.value[2]).toMatchObject({ clientId: null, seconds: 600, sessions: 1 });
  });

  it("pide el historial con el tope de la página del contrato", async () => {
    const { useClient360 } = await import("~/composables/use-client-360");
    const { load } = useClient360();

    await load();

    expect(listTimerRunsMock).toHaveBeenCalledWith({ limit: 500 });
  });

  it("cuenta las tareas del cliente que vienen con task_clie_id", async () => {
    listTimerRunsMock.mockResolvedValue([makeRun("r1", "c1", 3600)]);
    listTasksMock.mockResolvedValue([
      makeTask("t1", "Logo", "c1"),
      makeTask("t2", "Web", "c1"),
      makeTask("t3", "Norte", "c2"),
      makeTask("t4", "Suelta", null),
    ]);
    const { useClient360 } = await import("~/composables/use-client-360");
    const { rows, details, load } = useClient360();

    await load();

    expect(details.value.get("c1")?.tasks.map((task) => task.title)).toEqual([
      "Logo",
      "Web",
    ]);
    expect(rows.value[0]).toMatchObject({ clientId: "c1", taskCount: 2 });
  });

  it("toma la plata del cliente de cada movimiento y no mezcla monedas", async () => {
    listTimerRunsMock.mockResolvedValue([makeRun("r1", "c1", 3600)]);
    listIncomesInWindowMock.mockResolvedValue([
      makeIncome("i1", "c1", "cur-ars", 1000),
      makeIncome("i2", "c1", "cur-usd", 200),
      makeIncome("i3", null, "cur-ars", 999),
      makeIncome("i4", "c2", "cur-ars", 50),
    ]);
    listExpensesInWindowMock.mockResolvedValue([
      makeExpense("e1", "c1", "cur-ars", 300),
    ]);
    const { useClient360 } = await import("~/composables/use-client-360");
    const { details, load } = useClient360();

    await load();

    const money = details.value.get("c1")?.money ?? [];
    expect(money).toEqual([
      { currencyId: "cur-ars", symbol: "$", income: 1000, expense: 300 },
      { currencyId: "cur-usd", symbol: "US$", income: 200, expense: 0 },
    ]);
    // The movement without a client is not attributed to anybody.
    expect(details.value.get("c2")?.money).toEqual([
      { currencyId: "cur-ars", symbol: "$", income: 50, expense: 0 },
    ]);
  });

  it("no inventa una ficha de ceros para un cliente sin datos", async () => {
    listTimerRunsMock.mockResolvedValue([makeRun("r1", "c1", 3600)]);
    listTasksMock.mockResolvedValue([makeTask("t1", "Logo", "c1")]);
    listIncomesInWindowMock.mockResolvedValue([makeIncome("i1", "c1", "cur-ars", 1000)]);
    const { useClient360 } = await import("~/composables/use-client-360");
    const { details, load } = useClient360();

    await load();

    // "Sin datos" and "todo en cero" are different answers.
    expect(details.value.get("c2")).toBeUndefined();
  });

  /**
   * Deleting a client leaves its movements and its time as history. The
   * aggregation joins on the id of the run and of the movement, never on
   * the list of clients, so the figures of a deleted client keep counting
   * and say the client is gone.
   */
  it("conserva las horas y la plata de un cliente que ya no existe", async () => {
    listTimerRunsMock.mockResolvedValue([makeRun("r1", "c-gone", 3600)]);
    listIncomesInWindowMock.mockResolvedValue([
      makeIncome("i1", "c-gone", "cur-ars", 1000),
    ]);
    listExpensesInWindowMock.mockResolvedValue([
      makeExpense("e1", "c-gone", "cur-ars", 300),
    ]);
    const { useClient360 } = await import("~/composables/use-client-360");
    const { rows, load } = useClient360();

    await load();

    expect(rows.value).toHaveLength(1);
    expect(rows.value[0]).toMatchObject({
      clientId: "c-gone",
      name: null,
      deleted: true,
      seconds: 3600,
      sessions: 1,
      money: [
        { currencyId: "cur-ars", symbol: "$", income: 1000, expense: 300 },
      ],
    });
  });

  it("no pierde la plata de los movimientos sin cliente", async () => {
    listIncomesInWindowMock.mockResolvedValue([
      makeIncome("i1", null, "cur-ars", 500),
    ]);
    const { useClient360 } = await import("~/composables/use-client-360");
    const { rows, load } = useClient360();

    await load();

    expect(rows.value).toHaveLength(1);
    expect(rows.value[0]).toMatchObject({
      clientId: null,
      name: null,
      deleted: false,
      money: [{ currencyId: "cur-ars", symbol: "$", income: 500, expense: 0 }],
    });
  });

  it("marca las horas como parciales cuando el historial llena una página", async () => {
    listTimerRunsMock.mockResolvedValue(
      Array.from({ length: 500 }, (_, index) => makeRun(`r${index}`, "c1", 60)),
    );
    const { useClient360 } = await import("~/composables/use-client-360");
    const { partial, load } = useClient360();

    await load();

    expect(partial.value).toBe(true);
  });

  it("no marca nada como parcial cuando la página no se llena", async () => {
    listTimerRunsMock.mockResolvedValue([makeRun("r1", "c1", 60)]);
    const { useClient360 } = await import("~/composables/use-client-360");
    const { partial, load } = useClient360();

    await load();

    expect(partial.value).toBe(false);
  });

  it("deja el error a la vista y no inventa datos cuando algo falla", async () => {
    listTimerRunsMock.mockRejectedValue(new Error("boom"));
    const { useClient360 } = await import("~/composables/use-client-360");
    const { error, rows, details, load } = useClient360();

    await load();

    expect(error.value).toBe("client360.loadError");
    expect(rows.value).toEqual([]);
    expect(details.value.size).toBe(0);
  });
});

/**
 * The client filter of /time (T13).
 *
 * The other writer owns the 24 hour rail of this screen, so the change here
 * is additive: one control and the state behind it.
 */
const { timerState, filtersState, announceMock } = await vi.hoisted(async () => {
  const { ref } = await import("vue");
  return {
    timerState: {
      run: ref(null),
      history: ref([]),
      elapsedSeconds: ref(0),
      isLoading: ref(false),
      error: ref(null),
    },
    filtersState: {
      taskList: ref([]),
      taskTitles: ref([]),
      typeNames: ref(new Map<string, string>()),
      categoryNames: ref(new Map<string, string>()),
      clientNames: ref(new Map<string, string>()),
      error: ref(null),
    },
    announceMock: vi.fn(),
  };
});

vi.mock("~/shared/composables/use-timer", async () => {
  const { computed } = await import("vue");
  return {
    useTimer: () => ({
      run: timerState.run,
      history: timerState.history,
      elapsedSeconds: timerState.elapsedSeconds,
      isRunning: computed(() => timerState.run.value !== null),
      isLoading: timerState.isLoading,
      error: timerState.error,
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
    ...filtersState,
    isLoading: timerState.isLoading,
    load: vi.fn(async () => {}),
  }),
}));

vi.mock("~/shared/composables/use-announcer", () => ({
  useAnnouncer: () => ({ announce: announceMock }),
  announce: (...args: unknown[]) => announceMock(...args),
}));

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
  "time.detail.title": "Detalle por día",
  "time.detail.search": "Buscar una ejecución…",
  "time.detail.allTypes": "Todos los tipos",
  "time.detail.allCategories": "Todas las categorías",
  "time.detail.allTasks": "Todas las tareas",
  "time.detail.allClients": "Todos los clientes",
  "time.detail.matching": "{count} ejecuciones coinciden con el filtro.",
  "time.detail.empty": "Ninguna ejecución coincide con los filtros.",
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
  "common.loading": "Cargando…",
  "time.detail.allClients": "Todos los clientes",
  "time.detail.matching": "{count} ejecuciones coinciden con el filtro.",
};

vi.stubGlobal("useI18n", () => ({
  t: (key: string, params?: Record<string, string>) => {
    const message = MESSAGES[key] ?? key;
    return params
      ? message.replace(/\{(\w+)\}/g, (_, name: string) => params[name] ?? "")
      : message;
  },
}));

describe("el filtro por cliente de /time", () => {
  beforeEach(() => {
    timerState.run.value = null;
    timerState.error.value = null;
    timerState.isLoading.value = false;
    timerState.elapsedSeconds.value = 0;
    // Today, because the rail draws the selected day and starts on today.
    const dayStart = new Date();
    dayStart.setHours(0, 0, 0, 0);
    const today = (id: string, clientId: string, fromH: number, seconds: number, title: string) => {
      const start = new Date(dayStart.getTime() + fromH * 3_600_000);
      return {
        ...makeRun(id, clientId, seconds),
        title,
        start,
        end: new Date(start.getTime() + seconds * 1000),
      };
    };
    timerState.history.value = [
      today("r1", "c1", 1, 3600, "Auditoría de Acme"),
      today("r2", "c1", 3, 1800, "Logo de Acme"),
      today("r3", "c2", 5, 900, "Reunión con Norte"),
    ];
    filtersState.taskList.value = [];
    filtersState.typeNames.value = new Map();
    filtersState.categoryNames.value = new Map();
    filtersState.clientNames.value = new Map([
      ["c1", "Acme Studio"],
      ["c2", "Norte Digital"],
    ]);
    filtersState.error.value = null;
    listTasksMock.mockReset();
    listTasksMock.mockResolvedValue([]);
    announceMock.mockClear();
  });

  afterEach(cleanup);

  it("deja solo las sesiones del cliente elegido", async () => {
    render(TimeView);

    const before = screen.getAllByTestId("time-rail-block");
    expect(before).toHaveLength(3);
    const beforeText = before.map((b) => b.textContent).join(" ");
    expect(beforeText).toContain("Reunión con Norte");

    await fireEvent.update(screen.getByTestId("detail-client-filter"), "c1");

    const after = screen.getAllByTestId("time-rail-block");
    expect(after).toHaveLength(2);
    const afterText = after.map((b) => b.textContent).join(" ");
    expect(afterText).toContain("Auditoría de Acme");
    expect(afterText).toContain("Logo de Acme");
    expect(afterText).not.toContain("Reunión con Norte");
  });

  it("anuncia cuántas sesiones quedan después de filtrar", async () => {
    render(TimeView);

    await fireEvent.update(screen.getByTestId("detail-client-filter"), "c1");

    await waitFor(() =>
      expect(announceMock).toHaveBeenCalledWith(
        "2 ejecuciones coinciden con el filtro.",
      ),
    );
  });
});
