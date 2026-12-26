/**
 * Config bounded context — request/response zod schemas.
 *
 * `@crm/contract` is the single source of truth for these schemas,
 * shared between apps/api and the frontend.
 *
 * `listApps` es read-only (módulos seedeados, PRD-v2 §8.7). `currencies`
 * era read-only hasta el pedido de creación desde `/config` (monedas
 * globales: lo que un usuario crea lo ven todos).
 */
import { oc } from "@orpc/contract";
import { z } from "zod";

/**
 * Wire real de una moneda (DB `currency`: curr_id, curr_name, curr_symbol,
 * curr_decimals). La entidad `Currency` de `./index.js` (title/code/decimal)
 * es aspiracional y drifted; este schema es lo que la API devuelve. Los
 * campos son camelCase sin prefijo porque así habla el endpoint desde
 * antes de documentarse el prefijo `curr_*`: renombrarlos rompería la
 * API y el adapter de web, así que la convención queda fija acá.
 */
/**
 * Wire real de un módulo de la app (`apps`).
 *
 * La tabla tiene dos columnas (`apps_id`, `apps_name`) y el repository
 * devuelve esas dos: el contrato tiene que decir eso, no el `App` de
 * `./index.js` (que describe una entidad con `description`, `url` y
 * `active` que la base no tiene). Con el `App` completo, la validación de
 * output del servidor oRPC rechazaba la respuesta.
 */
export const appWireSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
});
export type AppWire = z.infer<typeof appWireSchema>;

export const currencyWireSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(255),
  symbol: z.string().min(1).max(4),
  decimals: z.number().int().min(0).max(6),
});
export type CurrencyWire = z.infer<typeof currencyWireSchema>;

export const createCurrencyInputSchema = z.object({
  name: z.string().min(1).max(255),
  symbol: z.string().min(1).max(4),
  decimals: z.number().int().min(0).max(6),
});
export type CreateCurrencyInput = z.infer<typeof createCurrencyInputSchema>;

export const listAppsOutputSchema = z.array(appWireSchema);
export type ListAppsOutput = z.infer<typeof listAppsOutputSchema>;

export const listCurrenciesOutputSchema = z.array(currencyWireSchema);
export type ListCurrenciesOutput = z.infer<typeof listCurrenciesOutputSchema>;

/**
 * Errores del contexto config.
 *
 * El mapa vive en el contract porque oRPC valida contra él los errores que
 * la procedure lanza: un `code` no declarado (o un status que no coincide)
 * degrada el error a `defined: false` (L9). Los status son los de
 * `mapDomainErrorToStatus` (`apps/api/src/http/error-mapping.ts`).
 */
export const configErrors = {
  UNAUTHORIZED: { status: 401 },
  INVALID_CURRENCY_INPUT: { status: 400 },
};

export const configContract = oc.errors(configErrors).router({
  listApps: oc.output(listAppsOutputSchema),
  listCurrencies: oc.output(listCurrenciesOutputSchema),
  createCurrency: oc
    .input(createCurrencyInputSchema)
    .output(currencyWireSchema),
});

export type ConfigContract = typeof configContract;
