import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/vue";
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TransfersView from "~/ui/views/transfers.vue";
import TransferDrawer from "~/ui/organisms/finance-drawers/transfer-drawer.vue";

const { transfersState, actionMocks, loadMock, loadCatalogsMock, setMock } =
  await vi.hoisted(async () => {
    const { ref } = await import("vue");
    return {
      transfersState: {
        transfers: ref([]),
        accounts: ref([]),
        currencies: ref([]),
        search: ref(""),
        visibleTransfers: ref([]),
        monthTotal: ref(0),
        monthCount: ref(0),
        lastTransfer: ref(null),
        isLoading: ref(false),
        error: ref(null),
      },
      actionMocks: {
        add: vi.fn(),
        edit: vi.fn(),
        deleteTransfer: vi.fn(),
        addAccount: vi.fn(),
        accountOf: vi.fn(() => null),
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

vi.mock("~/shared/composables/use-transfers", () => ({
  useTransfers: () => ({
    ...transfersState,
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
  "transfers.title": "Transferencias",
  "transfers.subtitle": "Movimientos entre tus cuentas",
  "transfers.new": "Nueva transferencia",
  "transfers.search": "Buscar transferencias…",
  "transfers.empty": "Todavía no transferiste nada.",
  "transfers.loadError": "No pudimos cargar tus transferencias.",
  "transfers.saveError": "No pudimos guardar la transferencia.",
  "transfers.deleteError": "No pudimos eliminar la transferencia.",
  "transfers.delete": "Eliminar transferencia",
  "transfers.deleteConfirm": "¿Eliminar esta transferencia?",
  "transfers.deleteConfirmYes": "Sí, eliminar",
  "transfers.noNote": "Sin nota",
  "transfers.columns.date": "Fecha",
  "transfers.columns.route": "Origen → Destino",
  "transfers.columns.note": "Nota",
  "transfers.columns.amount": "Monto",
  "transfers.cards.monthTotal": "Transferido este mes",
  "transfers.cards.monthTotalHint": "{count} movimientos",
  "transfers.cards.accounts": "Cuentas activas",
  "transfers.cards.accountsHint": "{count} cuentas",
  "transfers.cards.lastTransfer": "Último movimiento",
  "transfers.cards.noTransfers": "Sin transferencias cargadas",
  "transfers.drawer.newTitle": "Nueva transferencia",
  "transfers.drawer.editTitle": "Editar transferencia",
  "transfers.drawer.amount": "Monto a transferir",
  "transfers.drawer.from": "Origen",
  "transfers.drawer.to": "Destino",
  "transfers.drawer.available": "Disponible: {amount}",
  "transfers.drawer.balance": "Saldo actual: {amount}",
  "transfers.drawer.sameCurrency": "Las monedas coinciden ({from} → {to}).",
  "transfers.drawer.differentCurrency": "Las monedas difieren ({from} → {to}).",
  "transfers.drawer.date": "Fecha",
  "transfers.drawer.note": "Nota (opcional)",
  "transfers.drawer.notePlaceholder": "Reintegro.",
  "transfers.drawer.preview": "Origen quedará en {from} · Destino en {to}",
  "transfers.drawer.sameAccount": "Elegí dos cuentas distintas.",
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

describe("transfers view", () => {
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
    transfersState.transfers.value = [];
    transfersState.visibleTransfers.value = [];
    transfersState.accounts.value = [];
    transfersState.currencies.value = [];
    transfersState.isLoading.value = false;
    transfersState.error.value = null;
  });

  afterEach(cleanup);

  it("carga las transferencias y las cuentas al montar", async () => {
    render(TransfersView);
    await waitFor(() => expect(loadMock).toHaveBeenCalled());
    expect(loadCatalogsMock).toHaveBeenCalled();
  });

  it("muestra el título y las tres tarjetas", () => {
    render(TransfersView);
    expect(screen.getByRole("heading", { name: "Transferencias" })).toBeTruthy();
    expect(screen.getByText("Transferido este mes")).toBeTruthy();
    expect(screen.getByText("Cuentas activas")).toBeTruthy();
    expect(screen.getByText("Último movimiento")).toBeTruthy();
  });

  it("lista las transferencias con su monto", () => {
    transfersState.visibleTransfers.value = [
      {
        id: "tran-1",
        fromAccountId: "acco-1",
        toAccountId: "acco-2",
        amount: 300000,
        currencyId: "curr-1",
        description: "Reintegro cowork",
        date: "2026-06-28",
        createdAt: new Date(),
      },
    ];
    render(TransfersView);
    expect(screen.getAllByText("Efectivo").length).toBeGreaterThan(0);
    expect(screen.getAllByText("$ 300.000").length).toBeGreaterThan(0);
  });

  it("ofrece una sola acción de alta: la del encabezado", () => {
    transfersState.visibleTransfers.value = [
      {
        id: "tran-1",
        fromAccountId: "acco-1",
        toAccountId: "acco-2",
        amount: 300000,
        currencyId: "curr-1",
        description: "Reintegro cowork",
        date: "2026-06-28",
        createdAt: new Date(),
      },
    ];
    render(TransfersView);
    expect(screen.getByTestId("transfers-new")).toBeTruthy();
    expect(screen.queryByTestId("transfers-add")).toBeNull();
  });

  it("el estado vacío no ofrece una segunda invitación", () => {
    render(TransfersView);
    expect(screen.getByTestId("transfers-empty")).toBeTruthy();
    expect(screen.getByTestId("transfers-new")).toBeTruthy();
    expect(screen.queryByTestId("transfers-add")).toBeNull();
  });

  it("las tarjetas distinguen el cero de la nada", () => {
    render(TransfersView);
    const total = screen.getByText("Transferido este mes").closest("article");
    const accounts = screen.getByText("Cuentas activas").closest("article");
    const last = screen.getByText("Último movimiento").closest("article");
    // La suma de nada es cero.
    expect(total?.textContent).toContain("$ 0");
    // Un conteo es un número.
    expect(accounts?.textContent).toContain("0");
    // Una fecha que no existe no es un cero.
    expect(last?.textContent).toContain("—");
    expect(last?.textContent).toContain("Sin transferencias cargadas");
  });

  it("abre el drawer de alta con la cuenta en la URL", async () => {
    render(TransfersView);
    screen.getByTestId("transfers-new").click();
    await waitFor(() =>
      expect(setMock).toHaveBeenCalledWith({ drawer: "new", edit: "" }),
    );
  });

  it("muestra el error de carga si la API falla", () => {
    transfersState.error.value = "transfers.loadError";
    render(TransfersView);
    expect(screen.getByTestId("transfers-error").textContent).toContain(
      "No pudimos cargar tus transferencias.",
    );
  });

  /**
   * The feedback layer of the movements (T6, F49).
   *
   * A create, an update and a delete used to happen in silence, and a
   * failed delete wrote its error on a drawer that was closed, so nobody
   * ever saw it.
   */
  describe("la capa de feedback de las transferencias", () => {
    const VALUES = {
      fromAccountId: "acco-1",
      toAccountId: "acco-2",
      amount: "300000",
      currencyId: "curr-1",
      description: "Reintegro cowork",
      date: "2026-06-28",
    };

    const TRANSFER = {
      id: "tran-1",
      fromAccountId: "acco-1",
      toAccountId: "acco-2",
      amount: 300000,
      currencyId: "curr-1",
      description: "Reintegro cowork",
      date: "2026-06-28",
      createdAt: new Date(),
    };

    it("anuncia la transferencia creada", async () => {
      routeState.params.value = { drawer: "new" };
      const wrapper = mount(TransfersView);

      wrapper.findComponent(TransferDrawer).vm.$emit("submit", VALUES);
      await flushPromises();

      expect(actionMocks.add).toHaveBeenCalledTimes(1);
      expect(toastSuccessMock).toHaveBeenCalledWith(
        "feedback.transfer.created",
      );
      wrapper.unmount();
    });

    it("anuncia la transferencia guardada", async () => {
      routeState.params.value = { edit: "tran-1" };
      transfersState.transfers.value = [TRANSFER];
      const wrapper = mount(TransfersView);

      wrapper.findComponent(TransferDrawer).vm.$emit("submit", VALUES);
      await flushPromises();

      expect(actionMocks.edit).toHaveBeenCalledTimes(1);
      expect(toastSuccessMock).toHaveBeenCalledWith(
        "feedback.transfer.updated",
      );
      wrapper.unmount();
    });

    it("anuncia la transferencia eliminada", async () => {
      transfersState.visibleTransfers.value = [TRANSFER];
      render(TransfersView);

      await fireEvent.click(screen.getAllByTestId("config-delete")[0]!);
      await fireEvent.click(screen.getByTestId("inline-confirm-yes"));

      await waitFor(() =>
        expect(actionMocks.deleteTransfer).toHaveBeenCalledWith("tran-1"),
      );
      expect(toastSuccessMock).toHaveBeenCalledWith(
        "feedback.transfer.deleted",
      );
    });

    it("anuncia el error cuando el borrado falla", async () => {
      actionMocks.deleteTransfer.mockRejectedValueOnce(new Error("boom"));
      transfersState.visibleTransfers.value = [TRANSFER];
      render(TransfersView);

      await fireEvent.click(screen.getAllByTestId("config-delete")[0]!);
      await fireEvent.click(screen.getByTestId("inline-confirm-yes"));

      await waitFor(() =>
        expect(toastErrorMock).toHaveBeenCalledWith(
          "feedback.transfer.deleteError",
        ),
      );
      expect(toastSuccessMock).not.toHaveBeenCalled();
    });

    it("anuncia el error del guardado en la región viva y no en un toast", async () => {
      actionMocks.add.mockRejectedValueOnce(new Error("boom"));
      routeState.params.value = { drawer: "new" };
      const wrapper = mount(TransfersView);

      wrapper.findComponent(TransferDrawer).vm.$emit("submit", VALUES);
      await flushPromises();

      expect(announceMock).toHaveBeenCalledWith(
        "No pudimos guardar la transferencia.",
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
  describe("la lista compartida de las transferencias", () => {
    const MOVEMENT = {
      id: "tra-1",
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
      transfersState.currencies.value = [
        { id: "curr-1", name: "Peso", symbol: "$", decimals: 2 },
      ];
      transfersState.visibleTransfers.value = [MOVEMENT];
    });

    it("dibuja una fila por movimiento con la fila compartida", async () => {
      render(TransfersView);

      screen.getByTestId("baseview-list").click();

      await waitFor(() =>
        expect(screen.getByTestId("transfer-row")).toBeDefined(),
      );
      const row = screen.getByTestId("transfer-row");
      expect(row.className).toContain("hover:bg-zone");
      expect(row.className).toContain("focus-within:bg-zone");
      expect(row.textContent).toContain("Factura #1");
    });

    it("la acción de editar de la fila sigue abriendo el drawer", async () => {
      render(TransfersView);

      screen.getByTestId("baseview-list").click();
      await waitFor(() =>
        expect(screen.getByTestId("transfer-row")).toBeDefined(),
      );

      await fireEvent.click(screen.getByLabelText("Editar transferencia"));

      await waitFor(() =>
        expect(setMock).toHaveBeenCalledWith({
          edit: "tra-1",
          drawer: "",
        }),
      );
    });
  });
});
