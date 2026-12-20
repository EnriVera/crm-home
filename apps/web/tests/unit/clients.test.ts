import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/vue";
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ClientsView from "~/ui/views/clients.vue";
import ClientDrawer from "~/ui/organisms/client-drawer.vue";

const { clientsState, loadMock, setMock, actionMocks, dependenciesMock } =
  await vi.hoisted(async () => {
    const { ref } = await import("vue");
    return {
      clientsState: {
        clients: ref([]),
        search: ref(""),
        visibleClients: ref([]),
        isLoading: ref(false),
        error: ref(null),
      },
      loadMock: vi.fn(),
      setMock: vi.fn(),
      dependenciesMock: vi.fn(async () => ({ dependencies: [], total: 0 })),
      actionMocks: {
        add: vi.fn(),
        edit: vi.fn(),
        deleteClient: vi.fn(),
      },
    };
  });

vi.mock("~/shared/composables/use-clients", () => ({
  useClients: () => ({
    clients: clientsState.clients,
    search: clientsState.search,
    visibleClients: clientsState.visibleClients,
    isLoading: clientsState.isLoading,
    error: clientsState.error,
    load: loadMock,
    ...actionMocks,
    dependencies: dependenciesMock,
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
  "clients.title": "Clientes",
  "clients.subtitle": "{count} clientes",
  "clients.new": "Nuevo cliente",
  "clients.add": "Agregar cliente",
  "clients.search": "Buscar clientes…",
  "clients.empty": "Todavía no tenés clientes.",
  "clients.loadError": "No pudimos cargar tus clientes.",
  "clients.deleteError": "No pudimos eliminar el cliente.",
  "clients.drawer.newTitle": "Nuevo cliente",
  "clients.drawer.editTitle": "Editar cliente",
  "clients.drawer.name": "Nombre o empresa",
  "clients.drawer.namePlaceholder": "Acme Studio",
  "clients.drawer.email": "Email",
  "clients.drawer.emailPlaceholder": "hola@acme.com",
  "clients.drawer.phone": "Teléfono",
  "clients.drawer.phonePlaceholder": "+54 9 11 0000-1111",
  "clients.drawer.delete": "Eliminar cliente",
  "clients.drawer.deleteConfirm": "Sin tareas.",
  "clients.drawer.deleteWithDependencies": "{count} tareas.",
  "clients.drawer.deleteConfirmButton": "Eliminar igual",
  "clients.summary.hours": "{time} registradas",
  "clients.summary.tasks": "Tareas: {count}",
  "clients.summary.income": "Ingresos {amount}",
  "clients.summary.expense": "Gastos {amount}",
  "clients.summary.empty": "Sin tiempo ni movimientos registrados",
  "clients.summary.partial": "Horas parciales: el historial supera una página.",
  "clients.drawer.summaryTitle": "Qué tiene este cliente",
  "clients.drawer.summaryHours": "Horas",
  "clients.drawer.summarySessions": "Sesiones",
  "clients.drawer.summaryTasks": "Tareas",
  "clients.drawer.summaryEmpty":
    "Este cliente todavía no tiene tiempo, tareas ni movimientos.",
  "clients.drawer.summaryPartial":
    "Las horas son parciales: el historial supera una página.",
  "client360.loadError": "No pudimos cargar los datos del cliente.",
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

describe("clients view", () => {
  beforeEach(() => {
    localStorage.clear();
    loadMock.mockReset();
    setMock.mockReset();
    for (const mock of Object.values(actionMocks)) mock.mockReset();
    toastSuccessMock.mockClear();
    toastErrorMock.mockClear();
    announceMock.mockClear();
    dependenciesMock.mockClear();
    load360Mock.mockClear();
    routeState.params.value = {};
    clientsState.clients.value = [];
    clientsState.visibleClients.value = [];
    clientsState.isLoading.value = false;
    clientsState.error.value = null;
    client360State.rows.value = [];
    client360State.details.value = new Map();
    client360State.partial.value = false;
    client360State.isLoading.value = false;
    client360State.error.value = null;
  });

  afterEach(cleanup);

  it("loads the clients on mount", async () => {
    render(ClientsView);

    await waitFor(() => expect(loadMock).toHaveBeenCalledTimes(1));
  });

  it("shows the count of clients in the header", async () => {
    clientsState.clients.value = [
      {
        id: "c1",
        name: "Acme Studio",
        email: "hola@acme.test",
        phone: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];
    clientsState.visibleClients.value = clientsState.clients.value;

    render(ClientsView);

    expect(screen.getByText("1 clientes")).toBeDefined();
  });

  it("renders a card per client with the initials avatar", async () => {
    clientsState.visibleClients.value = [
      {
        id: "c1",
        name: "Acme Studio",
        email: "hola@acme.test",
        phone: "+54 9 11 0000-1111",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    render(ClientsView);

    const card = screen.getByTestId("client-card");
    expect(card.textContent).toContain("Acme Studio");
    expect(screen.getByTestId("client-avatar").textContent).toBe("AS");
    expect(screen.getByTestId("client-email").textContent).toContain(
      "hola@acme.test",
    );
    expect(screen.getByTestId("client-phone").textContent).toContain(
      "+54 9 11 0000-1111",
    );
  });

  it("puts the drawer in the URL when the add card is clicked", async () => {
    render(ClientsView);

    screen.getByTestId("clients-add").click();

    await waitFor(() =>
      expect(setMock).toHaveBeenCalledWith({ drawer: "new", edit: "", delete: "" }),
    );
  });

  it("puts the client id in the URL when a card is edited", async () => {
    clientsState.clients.value = [
      {
        id: "c1",
        name: "Acme Studio",
        email: null,
        phone: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];
    clientsState.visibleClients.value = clientsState.clients.value;

    render(ClientsView);
    screen.getByTestId("client-card-edit").click();

    await waitFor(() =>
      expect(setMock).toHaveBeenCalledWith({
        edit: "c1",
        drawer: "",
        delete: "",
      }),
    );
  });

  it("opens the drawer with the client when the URL has the edit param", async () => {
    routeState.params.value = { edit: "c1" };
    clientsState.clients.value = [
      {
        id: "c1",
        name: "Acme Studio",
        email: "hola@acme.test",
        phone: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    render(ClientsView);

    const panel = await screen.findByTestId("drawer-panel");
    expect(panel.textContent).toContain("Editar cliente");
    expect((screen.getByLabelText("Nombre o empresa") as HTMLInputElement).value).toBe(
      "Acme Studio",
    );
  });

  it("shows the empty state when there are no clients", async () => {
    render(ClientsView);

    expect(screen.getByTestId("clients-empty")).toBeDefined();
  });

  /**
   * The feedback layer of the clients (T6, F49).
   *
   * The delete of a client already asks first and keeps its error inside
   * the open drawer, so it only lacked a channel for the reader.
   */
  describe("la capa de feedback de los clientes", () => {
    const VALUES = { name: "Acme Studio", email: null, phone: null };

    const CLIENT = {
      id: "c1",
      name: "Acme Studio",
      email: null,
      phone: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    it("anuncia el cliente creado", async () => {
      routeState.params.value = { drawer: "new" };
      const wrapper = mount(ClientsView);

      wrapper.findComponent(ClientDrawer).vm.$emit("submit", VALUES);
      await flushPromises();

      expect(actionMocks.add).toHaveBeenCalledTimes(1);
      expect(toastSuccessMock).toHaveBeenCalledWith("feedback.client.created");
      wrapper.unmount();
    });

    it("anuncia el cliente guardado", async () => {
      routeState.params.value = { edit: "c1" };
      clientsState.clients.value = [CLIENT];
      const wrapper = mount(ClientsView);

      wrapper.findComponent(ClientDrawer).vm.$emit("submit", VALUES);
      await flushPromises();

      expect(actionMocks.edit).toHaveBeenCalledTimes(1);
      expect(toastSuccessMock).toHaveBeenCalledWith("feedback.client.updated");
      wrapper.unmount();
    });

    it("anuncia el cliente eliminado", async () => {
      routeState.params.value = { edit: "c1", delete: "1" };
      clientsState.clients.value = [CLIENT];
      render(ClientsView);

      const confirm = await screen.findByTestId("client-delete-confirm-button");
      await waitFor(() =>
        expect((confirm as HTMLButtonElement).disabled).toBe(false),
      );
      await fireEvent.click(confirm);

      await waitFor(() =>
        expect(actionMocks.deleteClient).toHaveBeenCalledWith("c1"),
      );
      expect(toastSuccessMock).toHaveBeenCalledWith("feedback.client.deleted");
    });

    it("anuncia el error del borrado en la región viva y no en un toast", async () => {
      actionMocks.deleteClient.mockRejectedValueOnce(new Error("boom"));
      routeState.params.value = { edit: "c1", delete: "1" };
      clientsState.clients.value = [CLIENT];
      render(ClientsView);

      const confirm = await screen.findByTestId("client-delete-confirm-button");
      await waitFor(() =>
        expect((confirm as HTMLButtonElement).disabled).toBe(false),
      );
      await fireEvent.click(confirm);

      await waitFor(() =>
        expect(announceMock).toHaveBeenCalledWith(
          "No pudimos eliminar el cliente.",
          { politeness: "assertive" },
        ),
      );
      expect(toastErrorMock).not.toHaveBeenCalled();
    });

    it("anuncia el error del guardado en la región viva y no en un toast", async () => {
      actionMocks.add.mockRejectedValueOnce(new Error("boom"));
      routeState.params.value = { drawer: "new" };
      const wrapper = mount(ClientsView);

      wrapper.findComponent(ClientDrawer).vm.$emit("submit", VALUES);
      await flushPromises();

      expect(announceMock).toHaveBeenCalledWith("clients.drawer.saveError", {
        politeness: "assertive",
      });
      expect(toastErrorMock).not.toHaveBeenCalled();
      expect(toastSuccessMock).not.toHaveBeenCalled();
      wrapper.unmount();
    });
  });

  /**
   * The client 360 (T13, F34 partial, F60, F28).
   *
   * A client is not a name, an email and a phone number: the card and the
   * drawer say what the client has (hours, tasks, money), and a client with
   * nothing says so instead of showing zeros that read like a fact.
   */
  describe("el cliente 360", () => {
    const CLIENT = {
      id: "c1",
      name: "Acme Studio",
      email: null,
      phone: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const SUMMARY = {
      clientId: "c1",
      seconds: 5400,
      sessions: 2,
      tasks: [{ id: "t1", title: "Logo" }],
      money: [
        { currencyId: "cur-ars", symbol: "$", income: 1000, expense: 300 },
      ],
    };

    it("carga el 360 con los clientes que ya están en pantalla", async () => {
      clientsState.clients.value = [CLIENT];
      render(ClientsView);

      await waitFor(() =>
        expect(load360Mock).toHaveBeenCalledWith({ clients: [CLIENT] }),
      );
    });

    it("muestra las horas, las tareas y la plata del cliente en la card", async () => {
      clientsState.visibleClients.value = [CLIENT];
      client360State.details.value = new Map([["c1", SUMMARY]]);

      render(ClientsView);

      const line = await screen.findByTestId("client-360");
      expect(line.textContent).toContain("1h 30m registradas");
      expect(line.textContent).toContain("Tareas: 1");
      expect(line.textContent).toContain("Ingresos $ 1.000");
      expect(line.textContent).toContain("Gastos $ 300");
    });

    it("dice que no hay datos en vez de mostrar ceros", async () => {
      clientsState.visibleClients.value = [CLIENT];
      client360State.details.value = new Map();

      render(ClientsView);

      expect(await screen.findByTestId("client-360-empty")).toBeDefined();
      expect(screen.queryByTestId("client-360")).toBeNull();
    });

    it("avisa que las horas son parciales cuando el historial llena una página", async () => {
      clientsState.visibleClients.value = [CLIENT];
      client360State.details.value = new Map([["c1", SUMMARY]]);
      client360State.partial.value = true;

      render(ClientsView);

      expect(
        (await screen.findByTestId("client-360-partial")).textContent,
      ).toContain("Horas parciales");
    });

    it("lleva el resumen del cliente al drawer", async () => {
      routeState.params.value = { edit: "c1" };
      clientsState.clients.value = [CLIENT];
      client360State.details.value = new Map([["c1", SUMMARY]]);

      render(ClientsView);

      const block = await screen.findByTestId("client-360-drawer");
      expect(block.textContent).toContain("1h 30m");
      expect(block.textContent).toContain("Logo");
      expect(block.textContent).toContain("Ingresos $ 1.000");
      expect(block.textContent).toContain("Gastos $ 300");
    });

    it("el drawer de un cliente sin datos dice que no tiene nada", async () => {
      routeState.params.value = { edit: "c1" };
      clientsState.clients.value = [CLIENT];
      client360State.details.value = new Map();

      render(ClientsView);

      const block = await screen.findByTestId("client-360-drawer-empty");
      expect(block.textContent).toContain("todavía no tiene tiempo");
      expect(screen.queryByTestId("client-360-drawer")).toBeNull();
    });
  });
  /**
   * The list of the clients is drawn with the shared vocabulary (T9, S1):
   * one row, one hover, one spacing, one focus. The columns and the
   * actions of the list stay the ones of the screen.
   */
  describe("la lista compartida de los clientes", () => {
    const CLIENT = {
      id: "c1",
      name: "Acme Studio",
      email: "hola@acme.test",
      phone: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    beforeEach(() => {
      clientsState.visibleClients.value = [CLIENT];
    });

    it("dibuja una fila por cliente con la fila compartida", async () => {
      render(ClientsView);

      screen.getByTestId("baseview-list").click();

      await waitFor(() =>
        expect(screen.getByTestId("client-row")).toBeDefined(),
      );
      const row = screen.getByTestId("client-row");
      expect(row.className).toContain("hover:bg-zone");
      expect(row.className).toContain("focus-within:bg-zone");
      expect(row.textContent).toContain("Acme Studio");
    });

    it("la acción de editar de la fila sigue abriendo el drawer", async () => {
      render(ClientsView);

      screen.getByTestId("baseview-list").click();
      await waitFor(() =>
        expect(screen.getByTestId("client-row")).toBeDefined(),
      );

      await fireEvent.click(screen.getByLabelText("Editar cliente"));

      await waitFor(() =>
        expect(setMock).toHaveBeenCalledWith({
          edit: "c1",
          drawer: "",
          delete: "",
        }),
      );
    });
  });
});
