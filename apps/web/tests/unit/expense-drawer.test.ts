import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/vue";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Account, Expense } from "~/domain/finance/entities";

import ExpenseDrawer from "~/ui/organisms/finance-drawers/expense-drawer.vue";

const MESSAGES: Record<string, string> = {
  "config.drawer.cancel": "Cancelar",
  "config.drawer.save": "Guardar",
  "config.drawer.saving": "Guardando…",
  "expenses.drawer.newTitle": "Nuevo gasto",
  "expenses.drawer.editTitle": "Editar gasto",
  "expenses.drawer.amount": "Monto",
  "expenses.drawer.description": "Concepto",
  "expenses.drawer.descriptionPlaceholder": "Suscripciones",
  "expenses.drawer.category": "Categoría",
  "expenses.drawer.categoryPlaceholder": "Herramientas",
  "expenses.drawer.account": "Cuenta origen",
  "expenses.drawer.noAccounts": "Necesitás una cuenta",
  "expenses.drawer.createAccount": "Crear cuenta",
  "expenses.drawer.date": "Fecha",
  "expenses.drawer.receipt": "Comprobante",
  "expenses.drawer.receiptPlaceholder": "https://…",
  "expenses.drawer.client": "Cliente",
  "expenses.drawer.noClient": "Sin cliente",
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

function expense(overrides: Partial<Expense> = {}): Expense {
  return {
    id: "exp-1",
    accountId: "acco-1",
    amount: 80,
    currencyId: "curr-1",
    description: "Hosting",
    category: "Infra",
    clientId: null,
    receiptUrl: null,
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

describe("expense-drawer", () => {
  afterEach(cleanup);

  it("offers an empty option and starts without a client", async () => {
    render(ExpenseDrawer, {
      props: {
        open: true,
        initial: null,
        accounts,
        currencies,
        categories: ["Infra"],
        clients,
      },
    });

    const select = (await screen.findByTestId(
      "expense-client",
    )) as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.textContent?.trim())).toEqual([
      "Sin cliente",
      "Acme Studio",
      "Globex",
    ]);
    expect(selectedText(select)).toBe("Sin cliente");
  });

  it("submits null when no client is chosen (a structural expense has none)", async () => {
    const { emitted } = render(ExpenseDrawer, {
      props: {
        open: true,
        initial: null,
        accounts,
        currencies,
        categories: ["Infra"],
        clients,
      },
    });

    await fireEvent.update(screen.getByTestId("expense-amount"), "80");
    screen.getByTestId("drawer-save").click();

    await waitFor(() => {
      const payload = emitted().submit?.[0]?.[0] as { clientId: string | null };
      expect(payload.clientId).toBeNull();
    });
  });

  it("submits the chosen client", async () => {
    const { emitted } = render(ExpenseDrawer, {
      props: {
        open: true,
        initial: null,
        accounts,
        currencies,
        categories: ["Infra"],
        clients,
      },
    });

    await fireEvent.update(screen.getByTestId("expense-amount"), "80");
    const select = screen.getByTestId("expense-client") as HTMLSelectElement;
    await fireEvent.update(select, optionByText(select, "Globex").value);
    screen.getByTestId("drawer-save").click();

    await waitFor(() => {
      const payload = emitted().submit?.[0]?.[0] as { clientId: string | null };
      expect(payload.clientId).toBe("c2");
    });
  });

  it("preselects the client of the expense being edited", async () => {
    const { emitted } = render(ExpenseDrawer, {
      props: {
        open: true,
        initial: expense({ clientId: "c1" }),
        accounts,
        currencies,
        categories: ["Infra"],
        clients,
      },
    });

    const select = (await screen.findByTestId(
      "expense-client",
    )) as HTMLSelectElement;
    expect(selectedText(select)).toBe("Acme Studio");

    screen.getByTestId("drawer-save").click();

    await waitFor(() => {
      const payload = emitted().submit?.[0]?.[0] as { clientId: string | null };
      expect(payload.clientId).toBe("c1");
    });
  });

  it("clearing the client submits null", async () => {
    const { emitted } = render(ExpenseDrawer, {
      props: {
        open: true,
        initial: expense({ clientId: "c2" }),
        accounts,
        currencies,
        categories: ["Infra"],
        clients,
      },
    });

    const select = (await screen.findByTestId(
      "expense-client",
    )) as HTMLSelectElement;
    await fireEvent.update(select, optionByText(select, "Sin cliente").value);
    screen.getByTestId("drawer-save").click();

    await waitFor(() => {
      const payload = emitted().submit?.[0]?.[0] as { clientId: string | null };
      expect(payload.clientId).toBeNull();
    });
  });

  it("still submits the fields it always sent", async () => {
    const { emitted } = render(ExpenseDrawer, {
      props: {
        open: true,
        initial: null,
        accounts,
        currencies,
        categories: ["Infra"],
        clients,
      },
    });

    await fireEvent.update(screen.getByTestId("expense-amount"), "80,25");
    await fireEvent.update(screen.getByTestId("expense-description"), "Hosting");
    await fireEvent.update(screen.getByTestId("expense-category"), "Infra");
    await fireEvent.update(screen.getByTestId("expense-date"), "2026-07-02");
    screen.getByTestId("drawer-save").click();

    await waitFor(() => {
      const payload = emitted().submit?.[0]?.[0] as {
        accountId: string;
        amount: string;
        currencyId: string;
        description: string | null;
        category: string | null;
        receiptUrl: string | null;
        date: string;
      };
      expect(payload.accountId).toBe("acco-1");
      expect(payload.amount).toBe("80.25");
      expect(payload.currencyId).toBe("curr-1");
      expect(payload.description).toBe("Hosting");
      expect(payload.category).toBe("Infra");
      expect(payload.receiptUrl).toBeNull();
      expect(payload.date).toBe("2026-07-02");
    });
  });
});
