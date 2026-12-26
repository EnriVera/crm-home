import { cleanup, render, screen, waitFor } from "@testing-library/vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import DashboardView from "~/ui/views/dashboard.vue";

const { dashboardState, loadMock, timerState, stopMock, currenciesMock, accountsMock } =
  await vi.hoisted(
    async () => {
      // Dynamic import on purpose: vi.hoisted runs before the module imports are
      // evaluated, so a static `import { ref } from "vue"` would not be available
      // yet. Same pattern as tests/unit/login.test.ts.
      const { ref } = await import("vue");
      return {
        dashboardState: {
          states: ref([]),
          tallies: ref([]),
          recentTasks: ref([]),
          totalTasks: ref(0),
          clients: ref([]),
          types: ref([]),
          categories: ref([]),
          currentTimer: ref(null),
          isEmpty: ref(true),
          isLoading: ref(false),
          error: ref(null),
          incomeTotals: ref([]),
          expenseTotals: ref([]),
          financeSeries: ref([]),
          weekSeconds: ref(0),
          activity: ref([]),
        },
        loadMock: vi.fn(),
        timerState: {
          elapsedSeconds: ref(0),
          history: ref([]),
          syncMock: vi.fn(),
        },
        stopMock: vi.fn(),
        currenciesMock: vi.fn(),
        accountsMock: vi.fn(),
      };
    },
  );

vi.mock("~/shared/composables/use-dashboard", () => ({
  useDashboard: () => ({
    ...dashboardState,
    load: loadMock,
    formatMoney: (amount: number, symbol: string) => `${symbol} ${amount}`,
  }),
}));

vi.mock("~/shared/composables/use-timer", () => ({
  useTimer: () => ({
    run: dashboardState.currentTimer,
    history: timerState.history,
    elapsedSeconds: timerState.elapsedSeconds,
    weekSeconds: dashboardState.weekSeconds,
    sync: timerState.syncMock,
    stop: stopMock,
  }),
}));

const { client360State, load360Mock } = await vi.hoisted(async () => {
  const { ref } = await import("vue");
  return {
    client360State: {
      rows: ref([]),
      details: ref(new Map()),
      partial: ref(false),
      isLoading: ref(false),
      error: ref(null),
    },
    load360Mock: vi.fn(async () => {}),
  };
});

vi.mock("~/composables/use-client-360", () => ({
  useClient360: () => ({ ...client360State, load: load360Mock }),
}));

/**
 * The money of the user. The money cards need it to name the zero of a
 * month without movements (S1): a card with a label and no figure reads
 * as broken, not as empty.
 */
vi.mock("~/infrastructure/config/orpc-config", () => ({
  listCurrencies: currenciesMock,
}));

vi.mock("~/infrastructure/finance/orpc-finance", () => ({
  listAccounts: accountsMock,
}));

const MESSAGES: Record<string, string> = {
  "dashboard.title": "Dashboard",
  "dashboard.subtitle": "Resumen de tu actividad al {date}",
  "dashboard.newTask": "+ Nueva tarea",
  "dashboard.timerTitle": "Timer activo",
  "dashboard.timerIdle": "No hay ningún timer corriendo.",
  "dashboard.timerCta": "Iniciá tu primer timer",
  "dashboard.stats.income": "Ingresos del mes",
  "dashboard.stats.incomeHint": "Movimientos de este mes",
  "dashboard.stats.expense": "Gastos del mes",
  "dashboard.stats.expenseHint": "Movimientos de este mes",
  "dashboard.stats.activeTasks": "Tareas",
  "dashboard.stats.tasksHint": "Tareas en total",
  "dashboard.stats.clients": "Clientes",
  "dashboard.stats.hoursHint": "{time} registradas esta semana",
  "dashboard.upcomingTitle": "Próximas tareas",
  "dashboard.activityTitle": "Actividad reciente",
  "dashboard.activityEmpty": "Todavía no hay actividad.",
  "dashboard.activityTimer": "Registraste un timer de {title}",
  "dashboard.statesTitle": "Tareas por estado",
  "dashboard.totalTasks": "{count} tareas en total",
  "dashboard.recentTitle": "Últimas tareas",
  "dashboard.recentEmpty": "Todavía no hay tareas.",
  "dashboard.updatedAt": "Actualizada {date}",
  "dashboard.emptyTitle": "Empezá por acá",
  "dashboard.emptyCreateTask": "Creá tu primera tarea",
  "dashboard.emptyStartTimer": "Iniciá tu primer timer",
  "dashboard.loadError": "No pudimos cargar tus tareas.",
  "dashboard.viewAll": "Ver todas",
  "dashboard.hoursByClient.title": "Horas por cliente",
  "dashboard.hoursByClient.caption": "Horas registradas por cliente",
  "dashboard.hoursByClient.client": "Cliente",
  "dashboard.hoursByClient.hours": "Horas",
  "dashboard.hoursByClient.sessions": "Sesiones",
  "dashboard.hoursByClient.tasks": "Tareas",
  "dashboard.hoursByClient.money": "Movimientos",
  "dashboard.hoursByClient.noMoney": "Sin movimientos",
  "clients.summary.income": "Ingresos {amount}",
  "clients.summary.expense": "Gastos {amount}",
  "dashboard.hoursByClient.partial":
    "Parcial: el historial supera una página, así que estas horas son un piso y no el total.",
  "dashboard.hoursByClient.empty":
    "Todavía no hay tiempo registrado por cliente.",
  "client360.noClient": "Sin cliente",
  "client360.unknownClient": "Cliente eliminado",
  "schedules.stop": "Parar el timer",
  "schedules.start": "Empezar a contar",
  "schedules.startPlaceholder": "¿Qué estás haciendo?",
  "common.loading": "Cargando…",
};

vi.stubGlobal("useI18n", () => ({
  locale: ref("es"),
  t: (key: string, params?: Record<string, unknown>) => {
    const message = MESSAGES[key] ?? key;
    if (!params) return message;
    return Object.entries(params).reduce(
      (acc, [name, value]) => acc.replace(`{${name}}`, String(value)),
      message,
    );
  },
}));

/**
 * NuxtLink is a Nuxt component: outside the app there is no router, so the
 * test stubs it with a plain anchor that keeps its slot and its `to`.
 */
function renderDashboard() {
  return render(DashboardView, {
    global: {
      stubs: {
        NuxtLink: {
          props: ["to"],
          template: '<a :href="to"><slot /></a>',
        },
      },
    },
  });
}

describe("dashboard view", () => {
  afterEach(cleanup);

  beforeEach(() => {
    loadMock.mockReset();
    stopMock.mockReset();
    currenciesMock.mockReset();
    currenciesMock.mockResolvedValue([
      { id: "curr-ars", name: "Peso argentino", symbol: "$", decimals: 2 },
    ]);
    accountsMock.mockReset();
    accountsMock.mockResolvedValue([
      {
        id: "acc-1",
        name: "Efectivo",
        icon: "wallet",
        color: "#64748b",
        currencyId: "curr-ars",
        initialAmount: 0,
        balance: 0,
        createdAt: new Date(),
      },
    ]);
    dashboardState.states.value = [];
    dashboardState.tallies.value = [];
    dashboardState.recentTasks.value = [];
    dashboardState.totalTasks.value = 0;
    dashboardState.clients.value = [];
    dashboardState.types.value = [];
    dashboardState.categories.value = [];
    dashboardState.currentTimer.value = null;
    dashboardState.isEmpty.value = true;
    dashboardState.isLoading.value = false;
    dashboardState.error.value = null;
    dashboardState.incomeTotals.value = [];
    dashboardState.expenseTotals.value = [];
    dashboardState.financeSeries.value = [];
    dashboardState.weekSeconds.value = 0;
    dashboardState.activity.value = [];
    timerState.elapsedSeconds.value = 0;
    timerState.history.value = [];
    timerState.syncMock.mockReset();
    client360State.rows.value = [];
    client360State.details.value = new Map();
    client360State.partial.value = false;
    client360State.isLoading.value = false;
    client360State.error.value = null;
    load360Mock.mockClear();
  });

  it("loads the tasks when it mounts", async () => {
    renderDashboard();

    await waitFor(() => expect(loadMock).toHaveBeenCalledTimes(1));
  });

  it("shows one card per task column with its count", async () => {
    dashboardState.tallies.value = [
      { state: { id: "s1", name: "Pendiente", order: 1 }, count: 2 },
      { state: { id: "s2", name: "En progreso", order: 2 }, count: 0 },
    ];
    dashboardState.totalTasks.value = 2;
    dashboardState.isEmpty.value = false;

    renderDashboard();

    const tallies = await screen.findByTestId("dashboard-tallies");
    expect(tallies.textContent).toContain("Pendiente");
    expect(tallies.textContent).toContain("En progreso");
    expect(tallies.textContent).toContain("2");
  });

  it("shows the money and count cards with real numbers", async () => {
    dashboardState.incomeTotals.value = [
      { currencyId: "curr-1", symbol: "$", amount: 1840000 },
    ];
    dashboardState.expenseTotals.value = [
      { currencyId: "curr-1", symbol: "$", amount: 486000 },
    ];
    dashboardState.totalTasks.value = 12;
    dashboardState.clients.value = [
      { id: "c1", name: "Acme Studio" },
      { id: "c2", name: "Norte Digital" },
    ];
    dashboardState.isEmpty.value = false;

    renderDashboard();

    const stats = await screen.findByTestId("dashboard-stats");
    expect(stats.textContent).toContain("$ 1840000");
    expect(stats.textContent).toContain("$ 486000");
    expect(stats.textContent).toContain("12");
    expect(stats.textContent).toContain("2");
  });

  it("shows one figure per currency, each with its own symbol", async () => {
    dashboardState.incomeTotals.value = [
      { currencyId: "curr-ars", symbol: "$", amount: 950 },
      { currencyId: "curr-eur", symbol: "€", amount: 2500 },
    ];
    dashboardState.expenseTotals.value = [];
    dashboardState.totalTasks.value = 3;
    dashboardState.isEmpty.value = false;

    renderDashboard();

    const totals = await screen.findAllByTestId("dashboard-income-total");
    expect(totals).toHaveLength(2);
    expect(totals[0]?.textContent).toContain("$ 950");
    expect(totals[1]?.textContent).toContain("€ 2500");
    // The two currencies are never added together.
    expect(screen.getByTestId("dashboard-stats").textContent).not.toContain(
      "3450",
    );
  });

  it("shows the zero of a month without movements", async () => {
    dashboardState.totalTasks.value = 3;
    dashboardState.clients.value = [{ id: "c1", name: "Acme Studio" }];
    dashboardState.isEmpty.value = false;

    renderDashboard();

    // The month had no money: the card says the zero of the month instead
    // of showing nothing (a card with a label and no figure reads broken).
    await waitFor(() =>
      expect(screen.getAllByTestId("dashboard-income-total")).toHaveLength(1),
    );
    expect(screen.getAllByTestId("dashboard-income-total")[0]?.textContent).toContain(
      "$ 0",
    );
    expect(
      screen.getAllByTestId("dashboard-expense-total")[0]?.textContent,
    ).toContain("$ 0");
  });

  it("does not count a coin that the user has no account in", async () => {
    // The list of coins of the app is global; the money of the user is in
    // his accounts, so a coin nobody uses is not his money.
    currenciesMock.mockResolvedValue([
      { id: "curr-ars", name: "Peso argentino", symbol: "$", decimals: 2 },
      { id: "curr-eur", name: "Euro", symbol: "€", decimals: 2 },
    ]);
    dashboardState.totalTasks.value = 3;
    dashboardState.isEmpty.value = false;

    renderDashboard();

    await waitFor(() =>
      expect(screen.getAllByTestId("dashboard-income-total")).toHaveLength(1),
    );
    expect(
      screen.getAllByTestId("dashboard-income-total")[0]?.textContent,
    ).toContain("$ 0");
  });

  it("does NOT render the timer card when there is no running timer", async () => {
    renderDashboard();

    await waitFor(() => expect(loadMock).toHaveBeenCalled());
    expect(screen.queryByTestId("dashboard-timer")).toBeNull();
  });

  it("renders the running timer with its live elapsed time", async () => {
    dashboardState.currentTimer.value = {
      id: "timer-1",
      title: "Diseño de logo",
      taskId: null,
      clientId: null,
      typeId: "t1",
      categoryId: null,
      start: new Date(),
      end: null,
      durationSeconds: null,
      origin: "manual",
      lastHeartbeat: null,
    };
    dashboardState.types.value = [{ id: "t1", name: "Diseño" }];
    timerState.elapsedSeconds.value = 3600;
    dashboardState.isEmpty.value = false;

    renderDashboard();

    const timer = await screen.findByTestId("dashboard-timer");
    expect(timer.textContent).toContain("Diseño de logo");
    expect(timer.textContent).toContain("Diseño");
    expect(timer.textContent).toContain("01:00:00");
  });

  it("lists the activity of the timer runs", async () => {
    timerState.history.value = [
      {
        id: "run-1",
        title: "Auditoría web",
        taskId: null,
        clientId: null,
        typeId: null,
        categoryId: null,
        start: new Date("2026-06-28T10:00:00"),
        end: new Date("2026-06-28T11:00:00"),
        durationSeconds: 3600,
        origin: "manual",
        lastHeartbeat: null,
      },
    ];
    dashboardState.isEmpty.value = false;

    renderDashboard();

    const activity = await screen.findByTestId("dashboard-activity");
    expect(activity.textContent).toContain("Auditoría web");
  });

  it("offers ONE call to action when the user has no tasks", async () => {
    renderDashboard();

    const empty = await screen.findByTestId("dashboard-empty");
    expect(empty.textContent).toContain("Creá tu primera tarea");
    // The second invitation of the old hero is gone: the timer has its own
    // screen in the navigation.
    expect(empty.textContent).not.toContain("Iniciá tu primer timer");
    // The header does not repeat the same action with a second solid button.
    expect(screen.queryByTestId("dashboard-new-task")).toBeNull();
  });

  it("draws the plus of the new task as an icon, not as text", async () => {
    dashboardState.totalTasks.value = 3;
    dashboardState.isEmpty.value = false;

    renderDashboard();

    const button = await screen.findByTestId("dashboard-new-task");
    expect(button.textContent).toContain("Nueva tarea");
    expect(button.textContent).not.toContain("+");
    expect(button.querySelector("svg")).not.toBeNull();
  });

  it("shows ONE invitation and no empty boxes to a user with nothing", async () => {
    renderDashboard();

    await screen.findByTestId("dashboard-empty");
    expect(screen.queryByTestId("dashboard-stats")).toBeNull();
    expect(screen.queryByTestId("dashboard-chart")).toBeNull();
    expect(screen.queryByTestId("dashboard-recent")).toBeNull();
    expect(screen.queryByTestId("dashboard-activity")).toBeNull();
    expect(screen.queryByTestId("dashboard-tallies")).toBeNull();
  });

  it("shows the numbers of a user with data, zeros included", async () => {
    dashboardState.totalTasks.value = 3;
    dashboardState.clients.value = [{ id: "c1", name: "Acme Studio" }];
    dashboardState.recentTasks.value = [
      {
        id: "task-1",
        title: "Diseño de logo",
        stateId: "s1",
        updatedAt: new Date(),
        clientId: null,
        typeId: null,
        categoryId: null,
      },
    ];
    dashboardState.tallies.value = [
      { state: { id: "s1", name: "Pendiente", order: 1 }, count: 3 },
    ];
    dashboardState.isEmpty.value = false;

    renderDashboard();

    const stats = await screen.findByTestId("dashboard-stats");
    expect(stats.textContent).toContain("3");
    expect(screen.getByTestId("dashboard-clients-total").textContent).toContain(
      "1",
    );
    // The zero of the counts is information: the user has tasks.
    expect(screen.getByTestId("dashboard-tasks-total").textContent).toContain("3");
  });

  it("does not show the sections that have nothing to show", async () => {
    dashboardState.totalTasks.value = 3;
    dashboardState.isEmpty.value = false;

    renderDashboard();

    await screen.findByTestId("dashboard-stats");
    // No movements to graph and no timer runs: those sections are not there.
    expect(screen.queryByTestId("dashboard-chart")).toBeNull();
    expect(screen.queryByTestId("dashboard-activity")).toBeNull();
    expect(screen.queryByTestId("dashboard-recent")).toBeNull();
  });

  it("shows the loading state instead of an empty screen", async () => {
    dashboardState.isLoading.value = true;

    renderDashboard();

    expect(screen.getByTestId("dashboard-loading")).not.toBeNull();
    // The invitation does not flash while the data comes.
    expect(screen.queryByTestId("dashboard-empty")).toBeNull();
  });

  it("shows the load failure inline instead of an empty screen", async () => {
    dashboardState.error.value = "dashboard.loadError";

    renderDashboard();

    await waitFor(() =>
      expect(screen.getByTestId("dashboard-error").textContent).toContain(
        "No pudimos cargar tus tareas.",
      ),
    );
  });

  /**
   * The hours by client table (T13, F60).
   *
   * "La rentabilidad por cliente es una consulta, no una exportación": this
   * is that query. The table never claims a total it cannot compute: when
   * the history fills a page, it says the hours are partial.
   */
  describe("la tabla de horas por cliente", () => {
    it("lista las horas, las sesiones y las tareas de cada cliente", async () => {
      dashboardState.totalTasks.value = 4;
      dashboardState.isEmpty.value = false;
      client360State.rows.value = [
        {
          clientId: "c1",
          name: "Acme Studio",
          deleted: false,
          seconds: 5400,
          sessions: 2,
          taskCount: 3,
          money: [],
        },
        {
          clientId: null,
          name: null,
          deleted: false,
          seconds: 600,
          sessions: 1,
          taskCount: 0,
          money: [],
        },
      ];

      renderDashboard();

      const table = await screen.findByTestId("dashboard-hours-by-client");
      const rows = screen.getAllByTestId("dashboard-hours-row");
      expect(rows).toHaveLength(2);
      expect(rows[0]?.textContent).toContain("Acme Studio");
      expect(rows[0]?.textContent).toContain("1h 30m");
      expect(rows[0]?.textContent).toContain("2");
      expect(rows[0]?.textContent).toContain("3");
      // The time with no client is not dropped: it is the one nobody billed.
      expect(rows[1]?.textContent).toContain("Sin cliente");
      expect(rows[1]?.textContent).toContain("10m 00s");
      expect(table.textContent).toContain("Horas por cliente");
    });

    it("avisa que las horas son parciales cuando el historial llena una página", async () => {
      dashboardState.totalTasks.value = 4;
      dashboardState.isEmpty.value = false;
      client360State.partial.value = true;
      client360State.rows.value = [
        {
          clientId: "c1",
          name: "Acme Studio",
          deleted: false,
          seconds: 5400,
          sessions: 2,
          taskCount: 3,
          money: [],
        },
      ];

      renderDashboard();

      const note = await screen.findByTestId("dashboard-hours-partial");
      expect(note.textContent).toContain("Parcial");
    });

    /**
     * Deleting a client leaves its movements as history: the row stays, it
     * says the client is gone, and the money keeps counting.
     */
    it("conserva la plata de un cliente eliminado y lo dice", async () => {
      dashboardState.totalTasks.value = 2;
      dashboardState.isEmpty.value = false;
      client360State.rows.value = [
        {
          clientId: "c-gone",
          name: null,
          deleted: true,
          seconds: 0,
          sessions: 0,
          taskCount: 0,
          money: [
            { currencyId: "cur-ars", symbol: "$", income: 1000, expense: 300 },
          ],
        },
      ];

      renderDashboard();

      const row = await screen.findByTestId("dashboard-hours-row");
      expect(row.textContent).toContain("Cliente eliminado");
      // The money is rendered with the formatMoney the dashboard already
      // uses for its figures (stubbed here as `${symbol} ${amount}`).
      expect(row.textContent).toContain("Ingresos $ 1000");
      expect(row.textContent).toContain("Gastos $ 300");
    });

    it("no dibuja la tabla cuando no hay horas por cliente", async () => {
      dashboardState.totalTasks.value = 3;
      dashboardState.isEmpty.value = false;
      client360State.rows.value = [];

      renderDashboard();

      await screen.findByTestId("dashboard-stats");
      expect(screen.queryByTestId("dashboard-hours-by-client")).toBeNull();
    });
  });
});

/**
 * The figures of the panel (F12, T11).
 *
 * The screen was boxes inside boxes: a grid of cards, every card with a
 * grid of boxes of its own, and the figures of the screen lived in the
 * middle of it. The figures belong to the header, as rows, and the rest
 * of the screen stops drawing a box per figure.
 */
describe("las cifras del panel", () => {
  /** The boxes of a subtree: a frame with a surface and a radius. */
  function cardsIn(element: Element): Element[] {
    return [element, ...element.querySelectorAll("*")].filter((node) => {
      const className = String(node.className);
      return (
        className.includes("rounded-[var(--radius)]") &&
        className.includes("bg-surface")
      );
    });
  }

  it("viven en el header y no en cajas", async () => {
    dashboardState.incomeTotals.value = [
      { currencyId: "curr-1", symbol: "$", amount: 1840000 },
    ];
    dashboardState.expenseTotals.value = [
      { currencyId: "curr-1", symbol: "$", amount: 486000 },
    ];
    dashboardState.totalTasks.value = 12;
    dashboardState.clients.value = [{ id: "c1", name: "Acme Studio" }];
    dashboardState.isEmpty.value = false;

    renderDashboard();

    const stats = await screen.findByTestId("dashboard-stats");
    const header = screen.getByTestId("dashboard-header");
    expect(header.contains(stats)).toBe(true);
    expect(cardsIn(stats)).toHaveLength(0);
  });

  it("las tareas por estado son filas de una lista y no una caja por estado", async () => {
    dashboardState.tallies.value = [
      { state: { id: "s1", name: "Pendiente", order: 1 }, count: 2 },
      { state: { id: "s2", name: "En progreso", order: 2 }, count: 1 },
      { state: { id: "s3", name: "Hecho", order: 3 }, count: 4 },
    ];
    dashboardState.totalTasks.value = 7;
    dashboardState.isEmpty.value = false;

    renderDashboard();

    const tallies = await screen.findByTestId("dashboard-tallies");
    expect(tallies.textContent).toContain("Pendiente");
    expect(tallies.textContent).toContain("4");
    // One frame for the list, not one card per state.
    expect(cardsIn(tallies).length).toBeLessThanOrEqual(1);
  });
});
