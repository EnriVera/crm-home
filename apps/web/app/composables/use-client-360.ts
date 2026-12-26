import { computed, ref } from "vue";
import type { Currency } from "~/domain/config/entities";
import { todayWireDate, type Expense, type Income } from "~/domain/finance/entities";
import { runDurationSeconds, type TimerRun } from "~/domain/time/entities";
import { listClients } from "~/infrastructure/client/orpc-client";
import { listCurrencies } from "~/infrastructure/config/orpc-config";
import {
  listExpensesInWindow,
  listIncomesInWindow,
} from "~/infrastructure/finance/orpc-finance";
import { listTasks } from "~/infrastructure/task/orpc-task";
import { listTimerRuns } from "~/infrastructure/time/orpc-timer";

/**
 * The client 360 (T13, S7, D5, D8).
 *
 * The product says "la rentabilidad por cliente es una consulta, no una
 * exportación", and until now nothing in the UI could answer it: a client
 * was a name, an email and a phone number.
 *
 * There is NO aggregate by client in the API, so the aggregation is done
 * here, in the front, over what the endpoints already return:
 *
 *   - `/rpc/time/history` carries `timer_client_id` and
 *     `timer_duration_seconds`, with NO per-client filter and a page cap of
 *     500 runs (contract: `timer_limit` max 500);
 *   - `/rpc/tasks/list` carries `task_clie_id`;
 *   - incomes and expenses carry `inco_clie_id` / `expe_clie_id` (T19).
 *
 * WHAT A FULL PAGE MEANS. The history is paginated and capped, so a page
 * that comes back full is a truncated history: the hours of that page are a
 * FLOOR and not the total of the client. The composable does not hide it:
 * `partial` goes true and every surface that shows hours says so next to
 * the number. A wrong number that looks authoritative is worse than an
 * honest "parcial".
 *
 * DELETED CLIENTS. Deleting a client leaves its movements and its time as
 * history. The aggregation joins on the id of the run and of the movement,
 * never on the list of clients, so nothing disappears from the totals when
 * a client is deleted: the row stays, marked as deleted.
 */

/** The page the history endpoint returns at most (contract: max 500). */
export const HISTORY_PAGE_CAP = 500;

/** The window of the movements: everything the user ever recorded. */
const MONEY_WINDOW_START = "1970-01-01";

/** The hours of the runs of one client. */
export interface ClientHours {
  seconds: number;
  sessions: number;
}

/** The money of one client, in one currency. Two currencies never add up. */
export interface ClientMoney {
  currencyId: string;
  symbol: string;
  income: number;
  expense: number;
}

/** What a client has: hours, tasks and money. */
export interface Client360 {
  clientId: string;
  seconds: number;
  sessions: number;
  tasks: { id: string; title: string }[];
  money: ClientMoney[];
}

/** One row of the hours-by-client table. */
export interface Client360Row {
  /** null = the time and the money that were never linked to a client. */
  clientId: string | null;
  /** null when the client id does not resolve any more (deleted). */
  name: string | null;
  /**
   * True when the id of the row no longer resolves to a client of the user.
   * Deleting a client leaves its movements and its time as history: they
   * keep counting, and the row says the client is gone instead of dropping
   * the figures.
   */
  deleted: boolean;
  seconds: number;
  sessions: number;
  taskCount: number;
  money: ClientMoney[];
}

/**
 * The hours of the history by client.
 *
 * A run that is still open has no `durationSeconds` yet: its elapsed time
 * is computed against `now`, the same way the timer screens do it.
 */
export function hoursByClient(
  runs: TimerRun[],
  now: Date = new Date(),
): Map<string | null, ClientHours> {
  const totals = new Map<string | null, ClientHours>();
  for (const run of runs) {
    const key = run.clientId ?? null;
    const current = totals.get(key) ?? { seconds: 0, sessions: 0 };
    current.seconds += runDurationSeconds(run, now);
    current.sessions += 1;
    totals.set(key, current);
  }
  return totals;
}

/** The tasks of every client, from `task_clie_id`. */
export function tasksByClient(
  tasks: { id: string; title: string; clientId: string | null }[],
): Map<string, { id: string; title: string }[]> {
  const byClient = new Map<string, { id: string; title: string }[]>();
  for (const task of tasks) {
    if (!task.clientId) continue;
    const list = byClient.get(task.clientId) ?? [];
    list.push({ id: task.id, title: task.title });
    byClient.set(task.clientId, list);
  }
  return byClient;
}

/**
 * The money of every client, from the client id of each movement.
 *
 * The aggregation joins on the id of the movement and NEVER on the client
 * list: deleting a client leaves its movements as history, so a movement
 * that points at a client that no longer resolves still counts. Nothing is
 * filtered out because the client is gone.
 *
 * A movement without a client (a structural expense has none) is not
 * attributed to anybody: it goes to the `null` bucket, which the table
 * shows as "Sin cliente", so the figure does not disappear either.
 *
 * Two currencies are never added together: each one keeps its own row, its
 * own income and its own expense.
 */
export function moneyByClient(
  incomes: Income[],
  expenses: Expense[],
  currencies: Currency[],
): Map<string | null, ClientMoney[]> {
  const symbols = new Map(currencies.map((currency) => [currency.id, currency.symbol]));
  const byClient = new Map<string | null, Map<string, ClientMoney>>();

  function add(
    clientId: string | null,
    currencyId: string,
    kind: "income" | "expense",
    amount: number,
  ) {
    const perCurrency = byClient.get(clientId) ?? new Map<string, ClientMoney>();
    const row = perCurrency.get(currencyId) ?? {
      currencyId,
      symbol: symbols.get(currencyId) ?? "?",
      income: 0,
      expense: 0,
    };
    row[kind] += amount;
    perCurrency.set(currencyId, row);
    byClient.set(clientId, perCurrency);
  }

  for (const income of incomes) {
    add(income.clientId ?? null, income.currencyId, "income", income.amount);
  }
  for (const expense of expenses) {
    add(expense.clientId ?? null, expense.currencyId, "expense", expense.amount);
  }

  return new Map(
    [...byClient.entries()].map(([clientId, perCurrency]) => [
      clientId,
      [...perCurrency.values()].sort((a, b) =>
        a.currencyId.localeCompare(b.currencyId),
      ),
    ]),
  );
}

export function useClient360() {
  const clients = ref<{ id: string; name: string }[]>([]);
  const runs = ref<TimerRun[]>([]);
  const tasks = ref<{ id: string; title: string; clientId: string | null }[]>([]);
  const incomes = ref<Income[]>([]);
  const expenses = ref<Expense[]>([]);
  const currencies = ref<Currency[]>([]);
  const isLoading = ref(false);
  const error = ref<string | null>(null);

  /**
   * Loads everything the 360 aggregates.
   *
   * The clients can be passed in: the screens that already loaded them
   * (the clients list, the dashboard) reuse that list instead of asking
   * for it a second time.
   */
  async function load(
    input: { clients?: { id: string; name: string }[] } = {},
  ): Promise<void> {
    isLoading.value = true;
    error.value = null;
    try {
      const window = { dateFrom: MONEY_WINDOW_START, dateTo: todayWireDate() };
      const [history, taskRows, incomeRows, expenseRows, currencyRows, clientRows] =
        await Promise.all([
          listTimerRuns({ limit: HISTORY_PAGE_CAP }),
          listTasks(),
          listIncomesInWindow(window),
          listExpensesInWindow(window),
          listCurrencies(),
          input.clients ? Promise.resolve(input.clients) : listClients(),
        ]);
      runs.value = history;
      tasks.value = taskRows.map((task) => ({
        id: task.id,
        title: task.title,
        clientId: task.clientId,
      }));
      incomes.value = incomeRows;
      expenses.value = expenseRows;
      currencies.value = currencyRows;
      clients.value = clientRows;
    } catch {
      // Nothing is claimed when something failed: an empty 360 that looks
      // like "this client has nothing" would be a lie.
      runs.value = [];
      tasks.value = [];
      incomes.value = [];
      expenses.value = [];
      currencies.value = [];
      clients.value = [];
      error.value = "client360.loadError";
    } finally {
      isLoading.value = false;
    }
  }

  /**
   * True when the history came back full: the hours are a floor, not a
   * total. Every surface that shows hours has to say it.
   */
  const partial = computed(() => runs.value.length >= HISTORY_PAGE_CAP);

  /**
   * One row per client that has something, plus the bucket of what was
   * never linked to a client.
   *
   * The rows come from the ids of the runs, of the tasks and of the
   * movements, never from the list of clients: a client that was deleted
   * keeps its row (marked as deleted), because its hours and its money are
   * history and still count.
   */
  const rows = computed<Client360Row[]>(() => {
    const hours = hoursByClient(runs.value);
    const tasksOf = tasksByClient(tasks.value);
    const moneyOf = moneyByClient(incomes.value, expenses.value, currencies.value);
    const names = new Map(clients.value.map((client) => [client.id, client.name]));

    const ids = new Set<string | null>();
    for (const clientId of hours.keys()) ids.add(clientId);
    for (const clientId of moneyOf.keys()) ids.add(clientId);
    for (const clientId of tasksOf.keys()) ids.add(clientId);

    const result: Client360Row[] = [];
    for (const clientId of ids) {
      const total = hours.get(clientId);
      const money = moneyOf.get(clientId) ?? [];
      const taskCount = clientId ? (tasksOf.get(clientId)?.length ?? 0) : 0;
      if (!total && money.length === 0 && taskCount === 0) continue;
      result.push({
        clientId,
        name: clientId ? (names.get(clientId) ?? null) : null,
        deleted: clientId !== null && !names.has(clientId),
        seconds: total?.seconds ?? 0,
        sessions: total?.sessions ?? 0,
        taskCount,
        money,
      });
    }
    return result.sort(
      (a, b) =>
        b.seconds - a.seconds || (a.name ?? "").localeCompare(b.name ?? ""),
    );
  });

  /**
   * What each client has, only for the clients that have something.
   *
   * A client with no runs, no tasks and no movements is NOT in the map:
   * "no data" and "everything in zero" are different answers, and only the
   * first one is true for that client.
   */
  const details = computed<Map<string, Client360>>(() => {
    const hours = hoursByClient(runs.value);
    const tasksOf = tasksByClient(tasks.value);
    const moneyOf = moneyByClient(incomes.value, expenses.value, currencies.value);

    const ids = new Set<string>();
    for (const clientId of hours.keys()) {
      if (clientId !== null) ids.add(clientId);
    }
    for (const clientId of tasksOf.keys()) ids.add(clientId);
    for (const clientId of moneyOf.keys()) {
      if (clientId !== null) ids.add(clientId);
    }

    const result = new Map<string, Client360>();
    for (const clientId of ids) {
      const total = hours.get(clientId);
      const clientTasks = tasksOf.get(clientId) ?? [];
      const money = moneyOf.get(clientId) ?? [];
      if (!total && clientTasks.length === 0 && money.length === 0) continue;
      result.set(clientId, {
        clientId,
        seconds: total?.seconds ?? 0,
        sessions: total?.sessions ?? 0,
        tasks: clientTasks,
        money,
      });
    }
    return result;
  });

  return { rows, details, partial, isLoading, error, load };
}
