import { cleanup, render, screen, waitFor } from "@testing-library/vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import IncomesView from "~/ui/views/incomes.vue";

const { incomesState, actionMocks, loadMock, loadCatalogsMock, setMock } =
  await vi.hoisted(async () => {
    const { ref } = await import("vue");
    return {
      incomesState: {
        incomes: ref([]),
        accounts: ref([]),
        currencies: ref([]),
        search: ref(""),
        visibleIncomes: ref([]),
        monthTotal: ref(0),
        monthCount: ref(0),
        ticketAverage: ref(0),
        categories: ref([]),
        isLoading: ref(false),
        error: ref(null),
      },
      actionMocks: {
        add: vi.fn(),
        edit: vi.fn(),
        deleteIncome: vi.fn(),
        addAccount: vi.fn(),
        accountName: vi.fn(() => "Efectivo"),
        accountIconOf: vi.fn(() => "wallet"),
        accountColorOf: vi.fn(() => "#64748b"),
      },
      loadMock: vi.fn(),
      loadCatalogsMock: vi.fn(),
      setMock: vi.fn(),
    };
  });

vi.mock("~/shared/composables/use-incomes", () => ({
  useIncomes: () => ({
    ...incomesState,
    ...actionMocks,
    load: loadMock,
    loadCatalogs: loadCatalogsMock,
  }),
}));

const { routeState } = await vi.hoisted(async () => {
  const { ref } = await import("vue");
  return { routeState: { params: ref<Record<string, string>>({}) } };
});

vi.mock("~/shared/composables/use-route-search", () => ({
  useRouteSearch: () => ({ params: routeState.params, set: setMock }),
}));

const MESSAGES: Record<string, string> = {
  "incomes.title": "Ingresos",
  "incomes.subtitle": "Cobros y facturación del estudio",
  "incomes.new": "Nuevo ingreso",
  "incomes.search": "Buscar ingresos…",
  "incomes.empty": "Todavía no tenés ingresos.",
  "incomes.loadError": "No pudimos cargar tus ingresos.",
  "incomes.saveError": "No pudimos guardar el ingreso.",
  "incomes.deleteError": "No pudimos eliminar el ingreso.",
  "incomes.delete": "Eliminar ingreso",
  "incomes.deleteConfirm": "¿Eliminar {name}?",
  "incomes.deleteConfirmYes": "Sí, eliminar",
  "incomes.noConcept": "Sin concepto",
  "incomes.columns.date": "Fecha",
  "incomes.columns.concept": "Concepto",
  "incomes.columns.account": "Cuenta",
  "incomes.columns.amount": "Monto",
  "incomes.cards.monthTotal": "Ingresos del mes",
  "incomes.cards.monthTotalHint": "{count} movimientos",
  "incomes.cards.ticketAverage": "Ticket promedio",
  "incomes.cards.ticketAverageHint": "Promedio de tus ingresos",
  "incomes.cards.lastIncome": "Último ingreso",
  "incomes.cards.noLast": "Sin ingresos cargados",
  "incomes.drawer.newTitle": "Nuevo ingreso",
  "incomes.drawer.editTitle": "Editar ingreso",
  "incomes.drawer.amount": "Monto",
  "incomes.drawer.description": "Concepto",
  "incomes.drawer.descriptionPlaceholder": "Factura #1046",
  "incomes.drawer.account": "Cuenta destino",
  "incomes.drawer.noAccounts": "Necesitás una cuenta.",
  "incomes.drawer.createAccount": "Crear cuenta",
  "incomes.drawer.date": "Fecha",
  "accounts.drawer.newTitle": "Nueva cuenta",
  "accounts.drawer.name": "Nombre de la cuenta",
  "accounts.drawer.namePlaceholder": "Banco Nación",
  "accounts.drawer.kind": "Tipo de cuenta",
  "accounts.drawer.currency": "Moneda",
  "accounts.drawer.initialAmount": "Saldo inicial",
  "accounts.drawer.color": "Color",
  "accounts.kinds.bank": "Banco",
  "accounts.kinds.wallet": "Billetera",
  "accounts.kinds.cash": "Efectivo",
  "config.drawer.cancel": "Cancelar",
  "config.drawer.save": "Guardar",
  "config.drawer.saving": "Guardando…",
  "baseview.switcher": "Cambiar vista",
  "baseview.grid": "Grilla",
  "baseview.list": "Lista",
};

vi.stubGlobal("useI18n", () => ({
  t: (key: string, params?: Record<string, unknown>) => {
    let value = MESSAGES[key] ?? key;
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        value = value.replace(`{${k}}`, String(v));
      }
    }
    return value;
  },
}));

describe("incomes view", () => {
  beforeEach(() => {
    loadMock.mockReset();
    loadCatalogsMock.mockReset();
    setMock.mockReset();
    for (const mock of Object.values(actionMocks)) mock.mockReset();
    routeState.params.value = {};
    incomesState.incomes.value = [];
    incomesState.visibleIncomes.value = [];
    incomesState.ticketAverage.value = 0;
    incomesState.accounts.value = [];
    incomesState.currencies.value = [];
    incomesState.isLoading.value = false;
    incomesState.error.value = null;
  });

  afterEach(cleanup);

  it("carga los ingresos y las monedas al montar", async () => {
    render(IncomesView);
    await waitFor(() => expect(loadMock).toHaveBeenCalled());
    expect(loadCatalogsMock).toHaveBeenCalled();
  });

  it("muestra el título y las tres tarjetas del mes", () => {
    render(IncomesView);
    expect(screen.getByRole("heading", { name: "Ingresos" })).toBeTruthy();
    expect(screen.getByText("Ingresos del mes")).toBeTruthy();
    expect(screen.getByText("Ticket promedio")).toBeTruthy();
    expect(screen.getByText("Último ingreso")).toBeTruthy();
  });

  it("lista los ingresos con su cuenta y su monto", () => {
    incomesState.currencies.value = [
      { id: "curr-1", name: "Peso", symbol: "$", decimals: 2 },
    ];
    incomesState.visibleIncomes.value = [
      {
        id: "inc-1",
        accountId: "acco-1",
        amount: 250,
        currencyId: "curr-1",
        description: "Factura #1",
        category: null,
        date: "2026-06-28",
        createdAt: new Date(),
      },
    ];
    render(IncomesView);
    expect(screen.getByText("Factura #1")).toBeTruthy();
    expect(screen.getAllByText("Efectivo").length).toBeGreaterThan(0);
    expect(screen.getAllByText("$ 250").length).toBeGreaterThan(0);
  });

  it("ofrece una sola acción de alta: la del encabezado", () => {
    incomesState.visibleIncomes.value = [
      {
        id: "inc-1",
        accountId: "acco-1",
        amount: 250,
        currencyId: "curr-1",
        description: "Factura #1",
        category: null,
        date: "2026-06-28",
        createdAt: new Date(),
      },
    ];
    render(IncomesView);
    expect(screen.getByTestId("incomes-new")).toBeTruthy();
    expect(screen.queryByTestId("incomes-add")).toBeNull();
  });

  it("el estado vacío no ofrece una segunda invitación", () => {
    render(IncomesView);
    expect(screen.getByTestId("incomes-empty")).toBeTruthy();
    expect(screen.getByTestId("incomes-new")).toBeTruthy();
    expect(screen.queryByTestId("incomes-add")).toBeNull();
  });

  it("el ticket promedio dice que no hay nada cuando todavía no hay ingresos", () => {
    render(IncomesView);
    const card = screen.getByText("Ticket promedio").closest("article");
    expect(card?.textContent).toContain("—");
    expect(card?.textContent).not.toContain("$ 0");
    expect(card?.textContent).toContain("Sin ingresos cargados");
  });

  it("el total del mes dice $ 0 porque la suma de nada es cero", () => {
    // Una cuenta con moneda: sin ella el total no tiene símbolo.
    incomesState.currencies.value = [
      { id: "curr-1", name: "Peso", symbol: "$", decimals: 2 },
    ];
    incomesState.accounts.value = [
      {
        id: "acco-1",
        name: "Efectivo",
        icon: "wallet",
        color: "#64748b",
        currencyId: "curr-1",
        initialAmount: 0,
        balance: 0,
        createdAt: new Date(),
      },
    ];
    render(IncomesView);
    const card = screen.getByText("Ingresos del mes").closest("article");
    expect(card?.textContent).toContain("$ 0");
  });

  it("el ticket promedio muestra el promedio cuando hay ingresos", () => {
    incomesState.currencies.value = [
      { id: "curr-1", name: "Peso", symbol: "$", decimals: 2 },
    ];
    incomesState.incomes.value = [
      {
        id: "inc-1",
        accountId: "acco-1",
        amount: 250,
        currencyId: "curr-1",
        description: "Factura #1",
        category: null,
        date: "2026-06-28",
        createdAt: new Date(),
      },
      {
        id: "inc-2",
        accountId: "acco-1",
        amount: 750,
        currencyId: "curr-1",
        description: "Factura #2",
        category: null,
        date: "2026-06-29",
        createdAt: new Date(),
      },
    ];
    incomesState.ticketAverage.value = 500;
    render(IncomesView);
    const card = screen.getByText("Ticket promedio").closest("article");
    expect(card?.textContent).toContain("$ 500");
    expect(card?.textContent).not.toContain("—");
  });

  it("abre el drawer de alta con la cuenta en la URL", async () => {
    render(IncomesView);
    screen.getByTestId("incomes-new").click();
    await waitFor(() =>
      expect(setMock).toHaveBeenCalledWith({ drawer: "new", edit: "" }),
    );
  });

  it("muestra el error de carga si la API falla", () => {
    incomesState.error.value = "incomes.loadError";
    render(IncomesView);
    expect(screen.getByTestId("incomes-error").textContent).toContain(
      "No pudimos cargar tus ingresos.",
    );
  });
});
