import { z } from "zod";
import { createAccountInputSchema } from "@crm/contract/finance";
import type { ListAccounts } from "../../application/accounts/list-accounts";
import type { CreateAccount } from "../../application/accounts/create-account";
import type { ProcedureOptions } from "../rpc-context";
import { requireUserId } from "../request-user";

/**
 * Procedures oRPC del contexto `accounts` (las cuentas de dinero del
 * usuario).
 *
 * El list devuelve cada cuenta con su balance calculado (PRD-v2 §8.6);
 * el wire del balance es string decimal-safe como los montos.
 */

export interface AccountsRouteDependencies {
  listAccounts: ListAccounts;
  createAccount: CreateAccount;
}

type CreateAccountInput = z.infer<typeof createAccountInputSchema>;

function mapAccountRowToContract(row: {
  id: string;
  name: string;
  icon: string | null;
  color: string | null;
  currencyId: string;
  initialAmount: string;
  balance: string;
  createdAt: Date;
}) {
  return {
    acco_id: row.id,
    acco_name: row.name,
    acco_icon: row.icon,
    acco_color: row.color,
    acco_currency_id: row.currencyId,
    acco_initial_amount: row.initialAmount,
    acco_balance: row.balance,
    acco_created_at: row.createdAt,
  };
}

export function createAccountProcedures(deps: AccountsRouteDependencies) {
  return {
    list: async ({ context }: ProcedureOptions<unknown>) => {
      const userId = await requireUserId(context);
      const rows = await deps.listAccounts.execute({ userId });
      return rows.map(mapAccountRowToContract);
    },

    create: async ({
      input,
      context,
    }: ProcedureOptions<CreateAccountInput>) => {
      const userId = await requireUserId(context);
      const row = await deps.createAccount.execute({
        userId,
        name: input.acco_name,
        icon: input.acco_icon,
        color: input.acco_color,
        currencyId: input.acco_currency_id,
        initialAmount: input.acco_initial_amount,
      });
      return mapAccountRowToContract(row);
    },
  };
}
