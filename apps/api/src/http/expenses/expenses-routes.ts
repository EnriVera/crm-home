import { z } from "zod";
import {
  listMovementsInputSchema,
  createExpenseInputSchema,
  updateExpenseInputSchema,
  removeExpenseInputSchema,
  getExpenseInputSchema,
} from "@crm/contract/finance";
import { ListExpenses } from "../../application/expenses/list-expenses";
import { CreateExpense } from "../../application/expenses/create-expense";
import { UpdateExpense } from "../../application/expenses/update-expense";
import { RemoveExpense } from "../../application/expenses/remove-expense";
import { ExpenseNotFound } from "../../application/expenses/errors";
import type { ProcedureOptions } from "../rpc-context";
import { requireUserId } from "../request-user";

/**
 * Procedures oRPC del contexto `expenses`. Mismo patrón que
 * `incomes-routes.ts`.
 */

export interface ExpensesRouteDependencies {
  listExpenses: ListExpenses;
  createExpense: CreateExpense;
  updateExpense: UpdateExpense;
  removeExpense: RemoveExpense;
}

type ListMovementsInput = z.infer<typeof listMovementsInputSchema>;
type CreateExpenseInput = z.infer<typeof createExpenseInputSchema>;
type UpdateExpenseInput = z.infer<typeof updateExpenseInputSchema>;
type RemoveExpenseInput = z.infer<typeof removeExpenseInputSchema>;
type GetExpenseInput = z.infer<typeof getExpenseInputSchema>;

function mapExpenseRowToContract(row: {
  id: string;
  accountId: string;
  amount: string;
  currencyId: string;
  description: string | null;
  category: string | null;
  clientId: string | null;
  date: string;
  receiptUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    expe_id: row.id,
    expe_account_id: row.accountId,
    expe_amount: row.amount,
    expe_currency_id: row.currencyId,
    expe_description: row.description,
    expe_category: row.category,
    expe_clie_id: row.clientId,
    expe_date: row.date,
    expe_receipt_url: row.receiptUrl,
    expe_created_at: row.createdAt,
    expe_updated_at: row.updatedAt,
  };
}

export function createExpenseProcedures(deps: ExpensesRouteDependencies) {
  return {
    list: async ({ input, context }: ProcedureOptions<ListMovementsInput>) => {
      const userId = await requireUserId(context);
      const rows = await deps.listExpenses.execute({
        userId,
        search: input.search,
        dateFrom: input.date_from,
        dateTo: input.date_to,
        limit: input.limit,
      });
      return rows.map(mapExpenseRowToContract);
    },

    get: async ({ input, context }: ProcedureOptions<GetExpenseInput>) => {
      const userId = await requireUserId(context);
      const result = await deps.listExpenses.execute({
        userId,
        search: "",
        dateFrom: null,
        dateTo: null,
        limit: 100,
      });
      const found = result.find((row) => row.id === input.expe_id);
      if (!found) {
        throw new ExpenseNotFound();
      }
      return mapExpenseRowToContract(found);
    },

    create: async ({
      input,
      context,
    }: ProcedureOptions<CreateExpenseInput>) => {
      const userId = await requireUserId(context);
      const row = await deps.createExpense.execute({
        userId,
        accountId: input.expe_account_id,
        amount: input.expe_amount,
        currencyId: input.expe_currency_id,
        description: input.expe_description ?? null,
        category: input.expe_category ?? null,
        clientId: input.expe_clie_id ?? null,
        date: input.expe_date,
        receiptUrl: input.expe_receipt_url ?? null,
      });
      return mapExpenseRowToContract(row);
    },

    update: async ({
      input,
      context,
    }: ProcedureOptions<UpdateExpenseInput>) => {
      const userId = await requireUserId(context);
      const row = await deps.updateExpense.execute({
        userId,
        expenseId: input.expe_id,
        accountId: input.expe_account_id,
        amount: input.expe_amount,
        currencyId: input.expe_currency_id,
        description: input.expe_description,
        category: input.expe_category,
        clientId: input.expe_clie_id,
        date: input.expe_date,
        receiptUrl: input.expe_receipt_url,
      });
      return mapExpenseRowToContract(row);
    },

    remove: async ({
      input,
      context,
    }: ProcedureOptions<RemoveExpenseInput>) => {
      const userId = await requireUserId(context);
      await deps.removeExpense.execute({
        userId,
        expenseId: input.expe_id,
      });
      return { ok: true as const };
    },
  };
}
