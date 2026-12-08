import { z } from "zod";
import {
  listMovementsInputSchema,
  createTransferInputSchema,
  updateTransferInputSchema,
  removeTransferInputSchema,
  getTransferInputSchema,
} from "@crm/contract/finance";
import { ListTransfers } from "../../application/transfers/list-transfers";
import { CreateTransfer } from "../../application/transfers/create-transfer";
import { UpdateTransfer } from "../../application/transfers/update-transfer";
import { RemoveTransfer } from "../../application/transfers/remove-transfer";
import { TransferNotFound } from "../../application/transfers/errors";
import type { ProcedureOptions } from "../orpc-bridge";
import { requireUserId } from "../request-user";

/**
 * Procedures oRPC del contexto `transfers`. Mismo patrón que
 * `incomes-routes.ts`.
 */

export interface TransfersRouteDependencies {
  listTransfers: ListTransfers;
  createTransfer: CreateTransfer;
  updateTransfer: UpdateTransfer;
  removeTransfer: RemoveTransfer;
}

type ListMovementsInput = z.infer<typeof listMovementsInputSchema>;
type CreateTransferInput = z.infer<typeof createTransferInputSchema>;
type UpdateTransferInput = z.infer<typeof updateTransferInputSchema>;
type RemoveTransferInput = z.infer<typeof removeTransferInputSchema>;
type GetTransferInput = z.infer<typeof getTransferInputSchema>;

function mapTransferRowToContract(row: {
  id: string;
  fromAccountId: string;
  toAccountId: string;
  amount: string;
  currencyId: string;
  description: string | null;
  date: string;
  createdAt: Date;
}) {
  return {
    tran_id: row.id,
    tran_from_account_id: row.fromAccountId,
    tran_to_account_id: row.toAccountId,
    tran_amount: row.amount,
    tran_currency_id: row.currencyId,
    tran_description: row.description,
    tran_date: row.date,
    tran_created_at: row.createdAt,
  };
}

export function createTransferProcedures(deps: TransfersRouteDependencies) {
  return {
    list: async ({ input, context }: ProcedureOptions<ListMovementsInput>) => {
      const userId = await requireUserId(context);
      const rows = await deps.listTransfers.execute({
        userId,
        search: input.search,
        dateFrom: input.date_from,
        dateTo: input.date_to,
        limit: input.limit,
      });
      return rows.map(mapTransferRowToContract);
    },

    get: async ({ input, context }: ProcedureOptions<GetTransferInput>) => {
      const userId = await requireUserId(context);
      const result = await deps.listTransfers.execute({
        userId,
        search: "",
        dateFrom: null,
        dateTo: null,
        limit: 100,
      });
      const found = result.find((row) => row.id === input.tran_id);
      if (!found) {
        throw new TransferNotFound();
      }
      return mapTransferRowToContract(found);
    },

    create: async ({
      input,
      context,
    }: ProcedureOptions<CreateTransferInput>) => {
      const userId = await requireUserId(context);
      const row = await deps.createTransfer.execute({
        userId,
        fromAccountId: input.tran_from_account_id,
        toAccountId: input.tran_to_account_id,
        amount: input.tran_amount,
        currencyId: input.tran_currency_id,
        description: input.tran_description ?? null,
        date: input.tran_date,
      });
      return mapTransferRowToContract(row);
    },

    update: async ({
      input,
      context,
    }: ProcedureOptions<UpdateTransferInput>) => {
      const userId = await requireUserId(context);
      const row = await deps.updateTransfer.execute({
        userId,
        transferId: input.tran_id,
        fromAccountId: input.tran_from_account_id,
        toAccountId: input.tran_to_account_id,
        amount: input.tran_amount,
        currencyId: input.tran_currency_id,
        description: input.tran_description,
        date: input.tran_date,
      });
      return mapTransferRowToContract(row);
    },

    remove: async ({
      input,
      context,
    }: ProcedureOptions<RemoveTransferInput>) => {
      const userId = await requireUserId(context);
      await deps.removeTransfer.execute({
        userId,
        transferId: input.tran_id,
      });
      return { ok: true as const };
    },
  };
}
