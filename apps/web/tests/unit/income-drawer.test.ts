import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/vue";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Account, Income } from "~/domain/finance/entities";

import IncomeDrawer from "~/ui/organisms/finance-drawers/income-drawer.vue";

const MESSAGES: Record<string, string> = {
  "config.drawer.cancel": "Cancelar",
  "config.drawer.save": "Guardar",
  "config.drawer.saving": "Guardando…",
  "incomes.drawer.newTitle": "Nuevo ingreso",
  "incomes.drawer.editTitle": "Editar ingreso",
  "incomes.drawer.amount": "Monto",
  "incomes.drawer.description": "Concepto",
  "incomes.drawer.descriptionPlaceholder": "Factura #1046",
  "incomes.drawer.account": "Cuenta destino",
  "incomes.drawer.noAccounts": "Necesitás una cuenta",
  "incomes.drawer.createAccount": "Crear cuenta",
  "incomes.drawer.date": "Fecha",
  "incomes.drawer.client": "Cliente",
  "incomes.drawer.noClient": "Sin cliente",
};

vi.stubGlobal("useI18n", () => ({
  t: (key: string) => MESSAGES[key] ?? key,
}));

const accounts: Account[] = [
  {
    id: "acco-1",
    name: "Efectivo",
    icon: "wallet",
    color: "#64748b",
    currencyId: "curr-1",
    initialAmount: 0,
    balance: 0,
    createdAt: new Date("2026-01-01T00:00:00Z"),
  },
];

const currencies = [
  { id: "curr-1", name: "Peso argentino", symbol: "$", decimals: 2 },
];

const clients = [
  { id: "c1", name: "Acme Studio" },
  { id: "c2", name: "Globex" },
];

function income(overrides: Partial<Income> = {}): Income {
  return {
    id: "inc-1",
    accountId: "acco-1",
    amount: 250,
    currencyId: "curr-1",
    description: "Factura #1",
    category: null,
    clientId: null,
    date: "2026-06-28",
    createdAt: new Date("2026-06-28T12:00:00Z"),
    ...overrides,
  };
}

/** The text of the option the select is showing. */
function selectedText(select: HTMLSelectElement): string {
  return select.selectedOptions[0]?.textContent?.trim() ?? "";
}

/** The option of the select whose text is `text` (the empty one is `null`). */
function optionByText(select: HTMLSelectElement, text: string): HTMLOptionElement {
  const option = Array.from(select.options).find(
    (candidate) => candidate.textContent?.trim() === text,
  );
  if (!option) throw new Error(`no option with text "${text}"`);
  return option;
}

describe("income-drawer", () => {
  afterEach(cleanup);

  it("offers an empty option and starts without a client", async () => {
    render(IncomeDrawer, {
      props: { open: true, initial: null, accounts, currencies, clients },
    });

    const select = (await screen.findByTestId(
      "income-client",
    )) as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.textContent?.trim())).toEqual([
      "Sin cliente",
      "Acme Studio",
      "Globex",
    ]);
    expect(selectedText(select)).toBe("Sin cliente");
  });

  it("submits null when no client is chosen (the field is optional)", async () => {
    const { emitted } = render(IncomeDrawer, {
      props: { open: true, initial: null, accounts, currencies, clients },
    });

    await fireEvent.update(screen.getByTestId("income-amount"), "250");
    screen.getByTestId("drawer-save").click();

    await waitFor(() => {
      const payload = emitted().submit?.[0]?.[0] as { clientId: string | null };
      expect(payload.clientId).toBeNull();
    });
  });

  it("submits the chosen client", async () => {
    const { emitted } = render(IncomeDrawer, {
      props: { open: true, initial: null, accounts, currencies, clients },
    });

    await fireEvent.update(screen.getByTestId("income-amount"), "250");
    const select = screen.getByTestId("income-client") as HTMLSelectElement;
    await fireEvent.update(select, optionByText(select, "Acme Studio").value);
    screen.getByTestId("drawer-save").click();

    await waitFor(() => {
      const payload = emitted().submit?.[0]?.[0] as { clientId: string | null };
      expect(payload.clientId).toBe("c1");
    });
  });

  it("preselects the client of the income being edited", async () => {
    const { emitted } = render(IncomeDrawer, {
      props: {
        open: true,
        initial: income({ clientId: "c2" }),
        accounts,
        currencies,
        clients,
      },
    });

    const select = (await screen.findByTestId(
      "income-client",
    )) as HTMLSelectElement;
    expect(selectedText(select)).toBe("Globex");

    screen.getByTestId("drawer-save").click();

    await waitFor(() => {
      const payload = emitted().submit?.[0]?.[0] as { clientId: string | null };
      expect(payload.clientId).toBe("c2");
    });
  });

  it("clearing the client submits null", async () => {
    const { emitted } = render(IncomeDrawer, {
      props: {
        open: true,
        initial: income({ clientId: "c1" }),
        accounts,
        currencies,
        clients,
      },
    });

    const select = (await screen.findByTestId(
      "income-client",
    )) as HTMLSelectElement;
    await fireEvent.update(select, optionByText(select, "Sin cliente").value);
    screen.getByTestId("drawer-save").click();

    await waitFor(() => {
      const payload = emitted().submit?.[0]?.[0] as { clientId: string | null };
      expect(payload.clientId).toBeNull();
    });
  });

  it("still submits the fields it always sent", async () => {
    const { emitted } = render(IncomeDrawer, {
      props: { open: true, initial: null, accounts, currencies, clients },
    });

    await fireEvent.update(screen.getByTestId("income-amount"), "1250,50");
    await fireEvent.update(screen.getByTestId("income-description"), "  Factura #9  ");
    await fireEvent.update(screen.getByTestId("income-date"), "2026-07-01");
    screen.getByTestId("drawer-save").click();

    await waitFor(() => {
      const payload = emitted().submit?.[0]?.[0] as {
        accountId: string;
        amount: string;
        currencyId: string;
        description: string | null;
        date: string;
      };
      expect(payload.accountId).toBe("acco-1");
      expect(payload.amount).toBe("1250.50");
      expect(payload.currencyId).toBe("curr-1");
      expect(payload.description).toBe("Factura #9");
      expect(payload.date).toBe("2026-07-01");
    });
  });
});
