/**
 * Client bounded context — request/response zod schemas.
 *
 * `@crm/contract` is the single source of truth for these schemas,
 * shared between apps/api and the frontend.
 *
 * The wire format follows the snake_case convention the domain uses
 * (`client_*`). The entity schemas in `./index.js` (`Client`,
 * `ClientInput`, `ClientPatch`) use camelCase and are the internal
 * shape the use cases / repos deal with. The API route maps between
 * the two.
 */
import { oc } from "@orpc/contract";
import { z } from "zod";
import { uuidSchema } from "../shared/identifiers/index.js";

/* ---------- Atomic schemas (shared between list/create/update) ---------- */

export const clientNameSchema = z
  .string()
  .min(1, { message: "clientName is required" })
  .max(100, { message: "clientName exceeds 100 chars" });

export const clientEmailSchema = z
  .union([z.string().email(), z.null()])
  .default(null);

export const clientPhoneSchema = z
  .union([z.string().max(40), z.null()])
  .default(null);

export const clientSearchSchema = z.string().max(100).default("");

export const clientLimitSchema = z.number().int().min(1).max(100).default(50);

/* ---------- Entity (read-side) ---------- */

export const clientSchema = z.object({
  client_id: uuidSchema,
  client_name: z.string(),
  client_email: z.union([z.string(), z.null()]),
  client_phone: z.union([z.string(), z.null()]),
  client_created_at: z.coerce.date(),
  client_updated_at: z.coerce.date(),
});

/* ---------- Input schemas (write-side) ---------- */

/**
 * Los schemas de entrada viven en el contract: la API no re-declara lo que
 * el contract ya define (los usa para validar el input de la procedure).
 */
export const listClientsInputSchema = z.object({
  search: clientSearchSchema,
  limit: clientLimitSchema,
});

export const getClientInputSchema = z.object({ client_id: uuidSchema });

export const createClientInputSchema = z.object({
  client_name: clientNameSchema,
  client_email: clientEmailSchema,
  client_phone: clientPhoneSchema,
});

export const updateClientInputSchema = z.object({
  client_id: uuidSchema,
  client_name: clientNameSchema.optional(),
  client_email: clientEmailSchema.optional(),
  client_phone: clientPhoneSchema.optional(),
});

export const removeClientInputSchema = z.object({
  client_id: uuidSchema,
});

/* ---------- Dependencies (delete confirmation, PRD-v2 §8.5) ---------- */

/**
 * What a client is attached to.
 *
 * The PRD requires that deleting a client with tasks or movements asks
 * for an explicit confirmation that LISTS the dependencies. The DB links
 * clients to tasks (`task_clie_id`), to projects (`proj_clie_id`) and to
 * timer runs (`timr_clie_id`); since migration `015_movement_client`,
 * income and expense carry an optional client (`inco_clie_id`,
 * `expe_clie_id`, nullable and without a FK) and `transfer` carries none.
 * The list below reports the tasks of the client.
 */
export const clientDependencySchema = z.object({
  task_id: uuidSchema,
  task_title: z.string(),
});

export const clientDependenciesOutputSchema = z.object({
  dependencies: z.array(clientDependencySchema),
  total: z.number().int(),
});

const okOutputSchema = z.object({ ok: z.literal(true) });

/* ---------- Contract router ---------- */

/**
 * Errores del contexto clients.
 *
 * El mapa vive en el contract porque oRPC valida contra él los errores que
 * la procedure lanza: un `code` no declarado (o un status que no coincide)
 * degrada el error a `defined: false` (L9). Los status son los de
 * `mapDomainErrorToStatus` (`apps/api/src/http/error-mapping.ts`).
 */
export const clientsErrors = {
  UNAUTHORIZED: { status: 401 },
  CLIENT_NOT_FOUND: { status: 404 },
  INVALID_CLIENT_INPUT: { status: 400 },
};

export const clientsContract = oc
  .errors(clientsErrors)
  .router({
   list: oc
    .input(listClientsInputSchema)
    .output(z.array(clientSchema)),
   get: oc.input(getClientInputSchema).output(clientSchema),
   create: oc.input(createClientInputSchema).output(clientSchema),
   update: oc.input(updateClientInputSchema).output(clientSchema),
   remove: oc.input(removeClientInputSchema).output(okOutputSchema),
   dependencies: oc
    .input(z.object({ client_id: uuidSchema }))
    .output(clientDependenciesOutputSchema),
  });

export type Client = z.infer<typeof clientSchema>;
export type CreateClientInput = z.infer<typeof createClientInputSchema>;
export type UpdateClientInput = z.infer<typeof updateClientInputSchema>;
export type RemoveClientInput = z.infer<typeof removeClientInputSchema>;
export type ClientsContract = typeof clientsContract;
