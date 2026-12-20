import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql } from "kysely";
import type { Database } from "../infrastructure/kysely/database";
import {
  cleanupAuthTables,
  cleanupTasksTables,
} from "../infrastructure/kysely/test-cleanup";
import { resolveTestDatabaseUrl } from "../infrastructure/kysely/test-db";
import {
  describeIntegration,
  openTestDatabase,
} from "../infrastructure/kysely/test-db.helper";
import { createAppFetch } from "./composition-root";

/**
 * The client of an income and of an expense (S9, D10), end to end.
 *
 * The link is optional on purpose: a structural expense has no client and
 * every movement that existed before migration 015 stays without one. So
 * the cases that matter are: the value round-trips (returned payload AND
 * stored row), omitting it means "no client" and is never an error, an
 * update can set AND clear it, and a movement can still be created and
 * listed without any client at all.
 *
 * The column has no foreign key (D10), so the API validates the client
 * itself: an id of another user and an id that does not exist get the same
 * 400. `timr_clie_id` on the timer path still accepts any id.
 */

// Resolves and validates the URL when the file is imported: if it is
// missing or points at the development database, the file fails at once.
const databaseUrl = resolveTestDatabaseUrl();

/** The ARS currency that migration 001 seeds. */
const ARS_CURRENCY_ID = "01943f20-7c73-7d20-9471-0e4b5f0d3a1d";

const fixedOtpGenerator = {
  generate(): string {
    return "041283";
  },
};

interface OrpcEnvelope<T> {
  json: T;
}

interface IncomeWire {
  inco_id: string;
  inco_account_id: string;
  inco_amount: string;
  inco_currency_id: string;
  inco_description: string | null;
  inco_category: string | null;
  inco_date: string;
  inco_clie_id: string | null;
}

interface ExpenseWire {
  expe_id: string;
  expe_account_id: string;
  expe_amount: string;
  expe_currency_id: string;
  expe_description: string | null;
  expe_category: string | null;
  expe_date: string;
  expe_receipt_url: string | null;
  expe_clie_id: string | null;
}

describeIntegration("the client of a movement (integration)", () => {
  let fetchApp: (request: Request) => Promise<Response>;
  let db: Database;
  let cookieA = "";
  let cookieB = "";

  /** The account of user A every movement is booked on. */
  let accountId = "";
  /** A second account of user A, so the balance test counts only its own rows. */
  let balanceAccountId = "";
  /** A client of user A. */
  let clientId = "";
  /** A client of user B (another tenant). */
  let foreignClientId = "";

  function post(path: string, body: unknown, cookie = cookieA) {
    return fetchApp(
      new Request(`http://test${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(cookie ? { cookie } : {}),
        },
        body: JSON.stringify({ json: body }),
      }),
    );
  }

  async function signIn(email: string): Promise<string> {
    await post("/rpc/auth/requestOtp", { email }, "");
    const verifyRes = await post(
      "/rpc/auth/verifyOtp",
      { email, code: "041283" },
      "",
    );
    expect(verifyRes.status).toBe(200);
    const setCookie = verifyRes.headers.get("Set-Cookie") ?? "";
    const match = /crm_session=([^;]+)/.exec(setCookie);
    expect(match).toBeDefined();
    return `crm_session=${match![1]}`;
  }

  async function createAccount(name: string, initialAmount: string) {
    const res = await post("/rpc/accounts/create", {
      acco_name: name,
      acco_currency_id: ARS_CURRENCY_ID,
      acco_initial_amount: initialAmount,
    });
    expect(res.status).toBe(200);
    const created = (await res.json()) as OrpcEnvelope<{ acco_id: string }>;
    return created.json.acco_id;
  }

  async function createClient(cookie: string, name: string): Promise<string> {
    const res = await post("/rpc/clients/create", { client_name: name }, cookie);
    expect(res.status).toBe(200);
    const created = (await res.json()) as OrpcEnvelope<{ client_id: string }>;
    return created.json.client_id;
  }

  /** The `inco_clie_id` really stored for a movement. */
  async function storedIncomeClient(incomeId: string) {
    const result = await sql<{ inco_clie_id: string | null }>`
      SELECT inco_clie_id FROM income WHERE inco_id = ${incomeId}
    `.execute(db);
    return result.rows[0]?.inco_clie_id ?? null;
  }

  async function storedExpenseClient(expenseId: string) {
    const result = await sql<{ expe_clie_id: string | null }>`
      SELECT expe_clie_id FROM expense WHERE expe_id = ${expenseId}
    `.execute(db);
    return result.rows[0]?.expe_clie_id ?? null;
  }

  async function countRows(table: "income" | "expense"): Promise<number> {
    const result = await sql<{ count: string }>`
      SELECT count(*)::text AS count FROM ${sql.table(table)}
    `.execute(db);
    return Number(result.rows[0]?.count ?? "0");
  }

  function incomeBody(extra: Record<string, unknown> = {}) {
    return {
      inco_account_id: accountId,
      inco_amount: "250.0000",
      inco_currency_id: ARS_CURRENCY_ID,
      inco_description: "Factura #1",
      inco_category: null,
      inco_date: "2026-03-10",
      ...extra,
    };
  }

  function expenseBody(extra: Record<string, unknown> = {}) {
    return {
      expe_account_id: accountId,
      expe_amount: "100.0000",
      expe_currency_id: ARS_CURRENCY_ID,
      expe_description: "Hosting",
      expe_category: null,
      expe_date: "2026-03-11",
      expe_receipt_url: null,
      ...extra,
    };
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = databaseUrl;
    fetchApp = createAppFetch(
      { DATABASE_URL: databaseUrl, SESSION_COOKIE_SECURE: "false" },
      { otpGenerator: fixedOtpGenerator },
    );
    db = await openTestDatabase();

    cookieA = await signIn(`movement-client-a-${Date.now()}@example.com`);
    cookieB = await signIn(`movement-client-b-${Date.now()}@example.com`);

    accountId = await createAccount("Efectivo", "0");
    balanceAccountId = await createAccount("Balance", "0");
    clientId = await createClient(cookieA, "Acme Studio");
    foreignClientId = await createClient(cookieB, "Cliente ajeno");
  });

  afterAll(async () => {
    if (db) {
      await cleanupTasksTables(db);
      await cleanupAuthTables(db);
      await db.destroy();
    }
  });

  /* ------------------------------------------------------------------ */
  /*  Income                                                             */
  /* ------------------------------------------------------------------ */

  test("creating an income with a client stores and returns it", async () => {
    const res = await post(
      "/rpc/incomes/create",
      incomeBody({ inco_clie_id: clientId }),
    );
    expect(res.status).toBe(200);
    const created = (await res.json()) as OrpcEnvelope<IncomeWire>;

    expect(created.json.inco_clie_id).toBe(clientId);
    expect(await storedIncomeClient(created.json.inco_id)).toBe(clientId);
  });

  test("creating an income without a client stores NULL and returns null", async () => {
    const res = await post("/rpc/incomes/create", incomeBody());
    expect(res.status).toBe(200);
    const created = (await res.json()) as OrpcEnvelope<IncomeWire>;

    // The field is present on the wire and it is null, not missing.
    expect("inco_clie_id" in created.json).toBe(true);
    expect(created.json.inco_clie_id).toBeNull();
    expect(await storedIncomeClient(created.json.inco_id)).toBeNull();
  });

  test("updating an income can set and clear the client", async () => {
    const createdRes = await post("/rpc/incomes/create", incomeBody());
    const created = (await createdRes.json()) as OrpcEnvelope<IncomeWire>;

    const setRes = await post("/rpc/incomes/update", {
      inco_id: created.json.inco_id,
      inco_clie_id: clientId,
    });
    expect(setRes.status).toBe(200);
    const set = (await setRes.json()) as OrpcEnvelope<IncomeWire>;
    expect(set.json.inco_clie_id).toBe(clientId);
    expect(await storedIncomeClient(created.json.inco_id)).toBe(clientId);

    const clearRes = await post("/rpc/incomes/update", {
      inco_id: created.json.inco_id,
      inco_clie_id: null,
    });
    expect(clearRes.status).toBe(200);
    const cleared = (await clearRes.json()) as OrpcEnvelope<IncomeWire>;
    expect(cleared.json.inco_clie_id).toBeNull();
    expect(await storedIncomeClient(created.json.inco_id)).toBeNull();
  });

  test("updating an income without the field leaves its client alone", async () => {
    const createdRes = await post(
      "/rpc/incomes/create",
      incomeBody({ inco_clie_id: clientId }),
    );
    const created = (await createdRes.json()) as OrpcEnvelope<IncomeWire>;

    const updateRes = await post("/rpc/incomes/update", {
      inco_id: created.json.inco_id,
      inco_amount: "300.0000",
    });
    expect(updateRes.status).toBe(200);
    const updated = (await updateRes.json()) as OrpcEnvelope<IncomeWire>;
    expect(updated.json.inco_clie_id).toBe(clientId);
    expect(await storedIncomeClient(created.json.inco_id)).toBe(clientId);
  });

  test("a movement cannot be attributed to a client that is not the user's", async () => {
    const incomeRes = await post(
      "/rpc/incomes/create",
      incomeBody({ inco_clie_id: clientId }),
    );
    const income = ((await incomeRes.json()) as OrpcEnvelope<IncomeWire>).json;
    const expenseRes = await post("/rpc/expenses/create", expenseBody());
    const expense = ((await expenseRes.json()) as OrpcEnvelope<ExpenseWire>).json;
    const incomeCount = await countRows("income");
    const expenseCount = await countRows("expense");

    // A well-formed id that exists in no tenant at all.
    const ghostClientId = "01943f20-7c73-7d20-9471-0e4b5f0d3a1e";
    const messages = new Set<string>();
    for (const bad of [foreignClientId, ghostClientId]) {
      const attempts: [string, Record<string, unknown>][] = [
        ["/rpc/incomes/create", incomeBody({ inco_clie_id: bad })],
        ["/rpc/expenses/create", expenseBody({ expe_clie_id: bad })],
        ["/rpc/incomes/update", { inco_id: income.inco_id, inco_clie_id: bad }],
        ["/rpc/expenses/update", { expe_id: expense.expe_id, expe_clie_id: bad }],
      ];
      for (const [path, body] of attempts) {
        const res = await post(path, body);
        expect(res.status).toBe(400);
        messages.add(((await res.json()) as { message: string }).message);
      }
    }
    // Same answer for a foreign client and a missing one: the API does not
    // leak which client ids exist in other tenants.
    expect(messages.size).toBe(1);

    // Nothing was stored, and the two movements kept their client.
    expect(await countRows("income")).toBe(incomeCount);
    expect(await countRows("expense")).toBe(expenseCount);
    expect(await storedIncomeClient(income.inco_id)).toBe(clientId);
    expect(await storedExpenseClient(expense.expe_id)).toBeNull();
  });

  test("a malformed client id is rejected and leaves the table untouched", async () => {
    const before = await countRows("income");
    const res = await post(
      "/rpc/incomes/create",
      incomeBody({ inco_clie_id: "acme" }),
    );
    expect(res.status).toBe(400);
    expect(await countRows("income")).toBe(before);
  });

  /* ------------------------------------------------------------------ */
  /*  Expense                                                            */
  /* ------------------------------------------------------------------ */

  test("creating an expense with a client stores and returns it", async () => {
    const res = await post(
      "/rpc/expenses/create",
      expenseBody({ expe_clie_id: clientId }),
    );
    expect(res.status).toBe(200);
    const created = (await res.json()) as OrpcEnvelope<ExpenseWire>;

    expect(created.json.expe_clie_id).toBe(clientId);
    expect(await storedExpenseClient(created.json.expe_id)).toBe(clientId);
  });

  test("creating an expense without a client stores NULL and returns null", async () => {
    const res = await post("/rpc/expenses/create", expenseBody());
    expect(res.status).toBe(200);
    const created = (await res.json()) as OrpcEnvelope<ExpenseWire>;

    expect("expe_clie_id" in created.json).toBe(true);
    expect(created.json.expe_clie_id).toBeNull();
    expect(await storedExpenseClient(created.json.expe_id)).toBeNull();
  });

  test("updating an expense can set and clear the client", async () => {
    const createdRes = await post("/rpc/expenses/create", expenseBody());
    const created = (await createdRes.json()) as OrpcEnvelope<ExpenseWire>;

    const setRes = await post("/rpc/expenses/update", {
      expe_id: created.json.expe_id,
      expe_clie_id: clientId,
    });
    expect(setRes.status).toBe(200);
    const set = (await setRes.json()) as OrpcEnvelope<ExpenseWire>;
    expect(set.json.expe_clie_id).toBe(clientId);
    expect(await storedExpenseClient(created.json.expe_id)).toBe(clientId);

    const clearRes = await post("/rpc/expenses/update", {
      expe_id: created.json.expe_id,
      expe_clie_id: null,
    });
    expect(clearRes.status).toBe(200);
    const cleared = (await clearRes.json()) as OrpcEnvelope<ExpenseWire>;
    expect(cleared.json.expe_clie_id).toBeNull();
    expect(await storedExpenseClient(created.json.expe_id)).toBeNull();
  });

  test("a rejected expense input leaves the table untouched", async () => {
    const before = await countRows("expense");
    const res = await post(
      "/rpc/expenses/create",
      expenseBody({ expe_clie_id: "acme" }),
    );
    expect(res.status).toBe(400);
    expect(await countRows("expense")).toBe(before);
  });

  /* ------------------------------------------------------------------ */
  /*  Behaviour that existed before the column                           */
  /* ------------------------------------------------------------------ */

  test("an income and an expense without any client are created and listed as before", async () => {
    const incomeRes = await post(
      "/rpc/incomes/create",
      incomeBody({
        inco_description: "Sin cliente",
        inco_amount: "125.5000",
        inco_date: "2026-04-01",
      }),
    );
    expect(incomeRes.status).toBe(200);
    const income = (await incomeRes.json()) as OrpcEnvelope<IncomeWire>;

    const expenseRes = await post(
      "/rpc/expenses/create",
      expenseBody({
        expe_description: "Alquiler",
        expe_amount: "80.0000",
        expe_date: "2026-04-02",
      }),
    );
    expect(expenseRes.status).toBe(200);
    const expense = (await expenseRes.json()) as OrpcEnvelope<ExpenseWire>;

    const listIncomes = await post("/rpc/incomes/list", {
      search: "Sin cliente",
      date_from: "2026-04-01",
      date_to: "2026-04-30",
      limit: 50,
    });
    expect(listIncomes.status).toBe(200);
    const incomes = (await listIncomes.json()) as OrpcEnvelope<IncomeWire[]>;
    expect(incomes.json).toHaveLength(1);
    expect(incomes.json[0]?.inco_id).toBe(income.json.inco_id);
    expect(incomes.json[0]?.inco_amount).toBe("125.5000");
    expect(incomes.json[0]?.inco_description).toBe("Sin cliente");
    expect(incomes.json[0]?.inco_date).toBe("2026-04-01");
    expect(incomes.json[0]?.inco_account_id).toBe(accountId);
    expect(incomes.json[0]?.inco_clie_id).toBeNull();

    const listExpenses = await post("/rpc/expenses/list", {
      search: "Alquiler",
      date_from: "2026-04-01",
      date_to: "2026-04-30",
      limit: 50,
    });
    expect(listExpenses.status).toBe(200);
    const expenses = (await listExpenses.json()) as OrpcEnvelope<ExpenseWire[]>;
    expect(expenses.json).toHaveLength(1);
    expect(expenses.json[0]?.expe_id).toBe(expense.json.expe_id);
    expect(expenses.json[0]?.expe_amount).toBe("80.0000");
    expect(expenses.json[0]?.expe_receipt_url).toBeNull();
    expect(expenses.json[0]?.expe_clie_id).toBeNull();
  });

  test("the account balance still sums the movements, with or without a client", async () => {
    const income = await post(
      "/rpc/incomes/create",
      incomeBody({
        inco_account_id: balanceAccountId,
        inco_amount: "250.0000",
        inco_clie_id: clientId,
      }),
    );
    expect(income.status).toBe(200);

    const expense = await post(
      "/rpc/expenses/create",
      expenseBody({
        expe_account_id: balanceAccountId,
        expe_amount: "100.0000",
        expe_clie_id: clientId,
      }),
    );
    expect(expense.status).toBe(200);

    const listRes = await post("/rpc/accounts/list", undefined);
    expect(listRes.status).toBe(200);
    const accounts = (await listRes.json()) as OrpcEnvelope<
      { acco_id: string; acco_balance: string }[]
    >;
    const account = accounts.json.find(
      (row) => row.acco_id === balanceAccountId,
    );
    expect(account?.acco_balance).toBe("150.0000");
  });
});
