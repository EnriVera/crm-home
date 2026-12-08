import { z } from "zod";
import type { ListApps } from "../../application/config/list-apps";
import type { ListCurrencies } from "../../application/config/list-currencies";
import type { CreateCurrency } from "../../application/config/create-currency";
import { createCurrencyInputSchema } from "@crm/contract/config";
import type { ProcedureOptions } from "../orpc-bridge";
import { requireUserId } from "../request-user";

/**
 * Procedures oRPC del contexto `config` (las tablas globales: módulos y
 * monedas).
 *
 * `listApps` y `listCurrencies` NO exigen sesión: son las dos únicas
 * procedures que el handler histórico no protege con `readUserId`, y el
 * wire se conserva tal cual (S3). `createCurrency` sí la exige: la moneda
 * es global y la crea un usuario autenticado.
 */

export interface ConfigRouteDependencies {
  listApps: ListApps;
  listCurrencies: ListCurrencies;
  createCurrency: CreateCurrency;
}

type CreateCurrencyInput = z.infer<typeof createCurrencyInputSchema>;

export function createConfigProcedures(deps: ConfigRouteDependencies) {
  return {
    listApps: async () => {
      return await deps.listApps.execute();
    },

    listCurrencies: async () => {
      return await deps.listCurrencies.execute();
    },

    /**
     * Crea una moneda en la tabla global. Exige sesión (la moneda es
     * global: cualquier usuario autenticado puede crearla y la ven todos).
     */
    createCurrency: async ({
      input,
      context,
    }: ProcedureOptions<CreateCurrencyInput>) => {
      await requireUserId(context);
      const currency = await deps.createCurrency.execute({
        name: input.name,
        symbol: input.symbol,
        decimals: input.decimals,
      });
      return currency;
    },
  };
}
