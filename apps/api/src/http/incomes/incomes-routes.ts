import { z } from "zod";
import {
  listMovementsInputSchema,
  createIncomeInputSchema,
  updateIncomeInputSchema,
  removeIncomeInputSchema,
  getIncomeInputSchema,
} from "@crm/contract/finance";
import { ListIncomes } from "../../application/incomes/list-incomes";
import { CreateIncome } from "../../application/incomes/create-income";
import { UpdateIncome } from "../../application/incomes/update-income";
import { RemoveIncome } from "../../application/incomes/remove-income";
import { IncomeNotFound } from "../../application/incomes/errors";
import type { ProcedureOptions } from "../rpc-context";
import { requireUserId } from "../request-user";

/**
 * Procedures oRPC del contexto `incomes`.
 *
 * Antes eran handlers `H3Event` servidos por la tabla de dispatch del
 * router; ahora son procedures oRPC que el servidor implementa contra el
 * contract (`packages/contract/src/finance/contracts.ts`).
 */

export interface IncomesRouteDependencies {
  listIncomes: ListIncomes;
  createIncome: CreateIncome;
  updateIncome: UpdateIncome;
  removeIncome: RemoveIncome;
}

type ListMovementsInput = z.infer<typeof listMovementsInputSchema>;
type CreateIncomeInput = z.infer<typeof createIncomeInputSchema>;
type UpdateIncomeInput = z.infer<typeof updateIncomeInputSchema>;
type RemoveIncomeInput = z.infer<typeof removeIncomeInputSchema>;
type GetIncomeInput = z.infer<typeof getIncomeInputSchema>;

function mapIncomeRowToContract(row: {
  id: string;
  accountId: string;
  amount: string;
  currencyId: string;
  description: string | null;
  category: string | null;
  clientId: string | null;
  date: string;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    inco_id: row.id,
    inco_account_id: row.accountId,
    inco_amount: row.amount,
    inco_currency_id: row.currencyId,
    inco_description: row.description,
    inco_category: row.category,
    inco_clie_id: row.clientId,
    inco_date: row.date,
    inco_created_at: row.createdAt,
    inco_updated_at: row.updatedAt,
  };
}

export function createIncomeProcedures(deps: IncomesRouteDependencies) {
  return {
    list: async ({ input, context }: ProcedureOptions<ListMovementsInput>) => {
      const userId = await requireUserId(context);
      const rows = await deps.listIncomes.execute({
        userId,
        search: input.search,
        dateFrom: input.date_from,
        dateTo: input.date_to,
        limit: input.limit,
      });
      return rows.map(mapIncomeRowToContract);
    },

    get: async ({ input, context }: ProcedureOptions<GetIncomeInput>) => {
      const userId = await requireUserId(context);
      const result = await deps.listIncomes.execute({
        userId,
        search: "",
        dateFrom: null,
        dateTo: null,
        limit: 100,
      });
      const found = result.find((row) => row.id === input.inco_id);
      if (!found) {
        throw new IncomeNotFound();
      }
      return mapIncomeRowToContract(found);
    },

    create: async ({
      input,
      context,
    }: ProcedureOptions<CreateIncomeInput>) => {
      const userId = await requireUserId(context);
      const row = await deps.createIncome.execute({
        userId,
        accountId: input.inco_account_id,
        amount: input.inco_amount,
        currencyId: input.inco_currency_id,
        description: input.inco_description ?? null,
        category: input.inco_category ?? null,
        clientId: input.inco_clie_id ?? null,
        date: input.inco_date,
      });
      return mapIncomeRowToContract(row);
    },

    update: async ({
      input,
      context,
    }: ProcedureOptions<UpdateIncomeInput>) => {
      const userId = await requireUserId(context);
      const row = await deps.updateIncome.execute({
        userId,
        incomeId: input.inco_id,
        accountId: input.inco_account_id,
        amount: input.inco_amount,
        currencyId: input.inco_currency_id,
        description: input.inco_description,
        category: input.inco_category,
        clientId: input.inco_clie_id,
        date: input.inco_date,
      });
      return mapIncomeRowToContract(row);
    },

    remove: async ({
      input,
      context,
    }: ProcedureOptions<RemoveIncomeInput>) => {
      const userId = await requireUserId(context);
      await deps.removeIncome.execute({
        userId,
        incomeId: input.inco_id,
      });
      return { ok: true as const };
    },
  };
}
