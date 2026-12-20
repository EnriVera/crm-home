import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/vue";
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ExpensesView from "~/ui/views/expenses.vue";
import ExpenseDrawer from "~/ui/organisms/finance-drawers/expense-drawer.vue";

const { expensesState, actionMocks, loadMock, loadCatalogsMock, setMock } =
  await vi.hoisted(async () => {
    const { ref } = await import("vue");
    return {
      expensesState: {
        expenses: ref([]),
        accounts: ref([]),
        currencies: ref([]),
        search: ref(""),
        visibleExpenses: ref([]),
        monthTotal: ref(0),
        monthCount: ref(0),
        topCategory: ref(null),
        categories: ref([]),
        isLoading: ref(false),
        error: ref(null),
      },
      actionMocks: {
        add: vi.fn(),
        edit: vi.fn(),
        deleteExpense: vi.fn(),
        addAccount: vi.fn(),
        accountName: vi.fn(() => "Efectivo"),
        accountIconOf: vi.fn(() => "wallet"),
        accountColorOf: vi.fn(() => "#64748b"),
        symbolOf: vi.fn(() => "$"),
      },
      loadMock: vi.fn(),
      loadCatalogsMock: vi.fn(),
      setMock: vi.fn(),
    };
  });

vi.mock("~/shared/composables/use-expenses", () => ({
  useExpenses: () => ({
    ...expensesState,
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

const { toastSuccessMock, toastErrorMock, announceMock } = await vi.hoisted(
  () => ({
    toastSuccessMock: vi.fn(() => "id-success"),
    toastErrorMock: vi.fn(() => "id-error"),
    announceMock: vi.fn(),
  }),
);

// The feedback layer (T6, F49): the toast the eye sees and the live region
// the reader hears are two channels, one per message.
vi.mock("vue-sonner", () => ({
  toast: { success: toastSuccessMock, error: toastErrorMock },
}));

vi.mock("~/shared/composables/use-announcer", () => ({
  useAnnouncer: () => ({ announce: announceMock }),
}));

const MESSAGES: Record<string, string> = {
  "expenses.title": "Gastos",
  "expenses.subtitle": "Costos operativos del estudio",
  "expenses.new": "Nuevo gasto",
  "expenses.search": "Buscar gastos…",
  "expenses.empty": "Todavía no tenés gastos.",
  "expenses.loadError": "No pudimos cargar tus gastos.",
  "expenses.saveError": "No pudimos guardar el gasto.",
  "expenses.deleteError": "No pudimos eliminar el gasto.",
  "expenses.delete": "Eliminar gasto",
  "expenses.deleteConfirm": "¿Eliminar {name}?",
  "expenses.deleteConfirmYes": "Sí, eliminar",
  "expenses.noConcept": "Sin concepto",
  "expenses.noCategory": "Sin categoría",
  "expenses.columns.date": "Fecha",
  "expenses.columns.concept": "Concepto",
  "expenses.columns.category": "Categoría",
  "expenses.columns.account": "Cuenta",
  "expenses.columns.amount": "Monto",
  "expenses.cards.monthTotal": "Gastos del mes",
  "expenses.cards.monthTotalHint": "{count} movimientos",
  "expenses.cards.movements": "Movimientos del mes",
  "expenses.cards.movementsHint": "Gastos cargados este mes",
  "expenses.cards.topCategory": "Mayor categoría",
  "expenses.cards.topCategoryHint": "{share} del total",
  "expenses.cards.noCategories": "Sin categorías cargadas",
  "expenses.drawer.newTitle": "Nuevo gasto",
  "expenses.drawer.editTitle": "Editar gasto",
  "expenses.drawer.amount": "Monto",
  "expenses.drawer.description": "Concepto",
  "expenses.drawer.descriptionPlaceholder": "Cowork · julio",
  "expenses.drawer.category": "Categoría",
  "expenses.drawer.categoryPlaceholder": "Software",
  "expenses.drawer.account": "Cuenta origen",
  "expenses.drawer.noAccounts": "Necesitás una cuenta.",
  "expenses.drawer.createAccount": "Crear cuenta",
  "expenses.drawer.date": "Fecha",
  "expenses.drawer.receipt": "Comprobante (URL)",
  "expenses.drawer.receiptPlaceholder": "https://…",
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

describe("expenses view", () => {
  beforeEach(() => {
    localStorage.clear();
    loadMock.mockReset();
    loadCatalogsMock.mockReset();
    setMock.mockReset();
    for (const mock of Object.values(actionMocks)) mock.mockReset();
    toastSuccessMock.mockClear();
    toastErrorMock.mockClear();
    announceMock.mockClear();
    routeState.params.value = {};
    expensesState.expenses.value = [];
    expensesState.visibleExpenses.value = [];
    expensesState.accounts.value = [];
    expensesState.currencies.value = [];
    expensesState.isLoading.value = false;
    expensesState.error.value = null;
  });

  afterEach(cleanup);

  it("carga los gastos y las cuentas al montar", async () => {
    render(ExpensesView);
    await waitFor(() => expect(loadMock).toHaveBeenCalled());
    expect(loadCatalogsMock).toHaveBeenCalled();
  });

  it("muestra el título y las tres tarjetas", () => {
    render(ExpensesView);
    expect(screen.getByRole("heading", { name: "Gastos" })).toBeTruthy();
    expect(screen.getByText("Gastos del mes")).toBeTruthy();
    expect(screen.getByText("Mayor categoría")).toBeTruthy();
  });

  it("lista los gastos con su categoría, su cuenta y su monto", () => {
    expensesState.visibleExpenses.value = [
      {
        id: "exp-1",
        accountId: "acco-1",
        amount: 180000,
        currencyId: "curr-1",
        description: "Cowork · julio",
        category: "Servicios",
        receiptUrl: null,
        date: "2026-06-28",
        createdAt: new Date(),
      },
    ];
    render(ExpensesView);
    expect(screen.getByText("Cowork · julio")).toBeTruthy();
    expect(screen.getAllByText("Servicios").length).toBeGreaterThan(0);
    expect(screen.getAllByText("$ 180.000").length).toBeGreaterThan(0);
  });

  it("ofrece una sola acción de alta: la del encabezado", () => {
    expensesState.visibleExpenses.value = [
      {
        id: "exp-1",
        accountId: "acco-1",
        amount: 180000,
        currencyId: "curr-1",
        description: "Cowork · julio",
        category: "Servicios",
        receiptUrl: null,
        date: "2026-06-28",
        createdAt: new Date(),
      },
    ];
    render(ExpensesView);
    expect(screen.getByTestId("expenses-new")).toBeTruthy();
    expect(screen.queryByTestId("expenses-add")).toBeNull();
  });

  it("el estado vacío no ofrece una segunda invitación", () => {
    render(ExpensesView);
    expect(screen.getByTestId("expenses-empty")).toBeTruthy();
    expect(screen.getByTestId("expenses-new")).toBeTruthy();
    expect(screen.queryByTestId("expenses-add")).toBeNull();
  });

  it("las tarjetas del mes distinguen el cero de la nada", () => {
    render(ExpensesView);
    const total = screen.getByText("Gastos del mes").closest("article");
    const category = screen.getByText("Mayor categoría").closest("article");
    const movements = screen.getByText("Movimientos del mes").closest("article");
    // La suma de nada es cero.
    expect(total?.textContent).toContain("$ 0");
    // Una categoría que no existe no es un cero.
    expect(category?.textContent).toContain("—");
    expect(category?.textContent).toContain("Sin categorías cargadas");
    // Un conteo es un número, y el texto de la tarjeta no repite el de la otra.
    expect(movements?.textContent).toContain("Gastos cargados este mes");
    expect(movements?.textContent).not.toContain("0 movimientos");
  });

  it("abre el drawer de alta con la cuenta en la URL", async () => {
    render(ExpensesView);
    screen.getByTestId("expenses-new").click();
    await waitFor(() =>
      expect(setMock).toHaveBeenCalledWith({ drawer: "new", edit: "" }),
    );
  });

  it("muestra el error de carga si la API falla", () => {
    expensesState.error.value = "expenses.loadError";
    render(ExpensesView);
    expect(screen.getByTestId("expenses-error").textContent).toContain(
      "No pudimos cargar tus gastos.",
    );
  });

  /**
   * The feedback layer of the movements (T6, F49).
   *
   * A create, an update and a delete used to happen in silence, and a
   * failed delete wrote its error on a drawer that was closed, so nobody
   * ever saw it.
   */
  describe("la capa de feedback de los gastos", () => {
    const VALUES = {
      accountId: "acco-1",
      amount: "180000",
      currencyId: "curr-1",
      description: "Cowork · julio",
      category: "Servicios",
      clientId: null,
      receiptUrl: null,
      date: "2026-06-28",
    };

    const EXPENSE = {
      id: "exp-1",
      accountId: "acco-1",
      amount: 180000,
      currencyId: "curr-1",
      description: "Cowork · julio",
      category: "Servicios",
      receiptUrl: null,
      date: "2026-06-28",
      createdAt: new Date(),
    };

    it("anuncia el gasto creado", async () => {
      routeState.params.value = { drawer: "new" };
      const wrapper = mount(ExpensesView);

      wrapper.findComponent(ExpenseDrawer).vm.$emit("submit", VALUES);
      await flushPromises();

      expect(actionMocks.add).toHaveBeenCalledTimes(1);
      expect(toastSuccessMock).toHaveBeenCalledWith("feedback.expense.created");
      wrapper.unmount();
    });

    it("anuncia el gasto guardado", async () => {
      routeState.params.value = { edit: "exp-1" };
      expensesState.expenses.value = [EXPENSE];
      const wrapper = mount(ExpensesView);

      wrapper.findComponent(ExpenseDrawer).vm.$emit("submit", VALUES);
      await flushPromises();

      expect(actionMocks.edit).toHaveBeenCalledTimes(1);
      expect(toastSuccessMock).toHaveBeenCalledWith("feedback.expense.updated");
      wrapper.unmount();
    });

    it("anuncia el gasto eliminado", async () => {
      expensesState.visibleExpenses.value = [EXPENSE];
      render(ExpensesView);

      await fireEvent.click(screen.getAllByTestId("config-delete")[0]!);
      await fireEvent.click(screen.getByTestId("inline-confirm-yes"));

      await waitFor(() =>
        expect(actionMocks.deleteExpense).toHaveBeenCalledWith("exp-1"),
      );
      expect(toastSuccessMock).toHaveBeenCalledWith("feedback.expense.deleted");
    });

    it("anuncia el error cuando el borrado falla", async () => {
      actionMocks.deleteExpense.mockRejectedValueOnce(new Error("boom"));
      expensesState.visibleExpenses.value = [EXPENSE];
      render(ExpensesView);

      await fireEvent.click(screen.getAllByTestId("config-delete")[0]!);
      await fireEvent.click(screen.getByTestId("inline-confirm-yes"));

      await waitFor(() =>
        expect(toastErrorMock).toHaveBeenCalledWith(
          "feedback.expense.deleteError",
        ),
      );
      expect(toastSuccessMock).not.toHaveBeenCalled();
    });

    it("anuncia el error del guardado en la región viva y no en un toast", async () => {
      actionMocks.add.mockRejectedValueOnce(new Error("boom"));
      routeState.params.value = { drawer: "new" };
      const wrapper = mount(ExpensesView);

      wrapper.findComponent(ExpenseDrawer).vm.$emit("submit", VALUES);
      await flushPromises();

      expect(announceMock).toHaveBeenCalledWith(
        "No pudimos guardar el gasto.",
        { politeness: "assertive" },
      );
      expect(toastErrorMock).not.toHaveBeenCalled();
      expect(toastSuccessMock).not.toHaveBeenCalled();
      wrapper.unmount();
    });
  });

  /**
   * The list of the movements is drawn with the shared vocabulary (T9,
   * S1): one row, one hover, one spacing, one focus. The columns and the
   * actions of the list stay the ones of the screen.
   */
  describe("la lista compartida de los gastos", () => {
    const MOVEMENT = {
      id: "exp-1",
      accountId: "acco-1",
      amount: 250,
      currencyId: "curr-1",
      description: "Factura #1",
      category: null,
      clientId: null,
      date: "2026-06-28",
      createdAt: new Date(),
    };

    beforeEach(() => {
      expensesState.currencies.value = [
        { id: "curr-1", name: "Peso", symbol: "$", decimals: 2 },
      ];
      expensesState.visibleExpenses.value = [MOVEMENT];
    });

    it("dibuja una fila por movimiento con la fila compartida", async () => {
      render(ExpensesView);

      screen.getByTestId("baseview-list").click();

      await waitFor(() =>
        expect(screen.getByTestId("expense-row")).toBeDefined(),
      );
      const row = screen.getByTestId("expense-row");
      expect(row.className).toContain("hover:bg-zone");
      expect(row.className).toContain("focus-within:bg-zone");
      expect(row.textContent).toContain("Factura #1");
    });

    it("la acción de editar de la fila sigue abriendo el drawer", async () => {
      render(ExpensesView);

      screen.getByTestId("baseview-list").click();
      await waitFor(() =>
        expect(screen.getByTestId("expense-row")).toBeDefined(),
      );

      await fireEvent.click(screen.getByLabelText("Editar gasto"));

      await waitFor(() =>
        expect(setMock).toHaveBeenCalledWith({
          edit: "exp-1",
          drawer: "",
        }),
      );
    });
  });
});
