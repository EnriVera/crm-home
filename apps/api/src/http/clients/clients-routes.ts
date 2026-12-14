import { z } from "zod";
import {
  listClientsInputSchema,
  getClientInputSchema,
  createClientInputSchema,
  updateClientInputSchema,
  removeClientInputSchema,
} from "@crm/contract/client";
import { ListClients } from "../../application/clients/list-clients";
import { GetClient } from "../../application/clients/get-client";
import { CreateClient } from "../../application/clients/create-client";
import { UpdateClient } from "../../application/clients/update-client";
import { DeleteClient } from "../../application/clients/delete-client";
import { ListClientDependencies } from "../../application/clients/list-client-dependencies";
import { ClientNotFound } from "../../application/clients/errors";
import type { ClientRow } from "../../domain/types";
import type { ProcedureOptions } from "../rpc-context";
import { requireUserId } from "../request-user";

/**
 * Procedures oRPC del contexto `clients`.
 *
 * Antes eran handlers `H3Event` servidos por la tabla de dispatch del
 * router; ahora son procedures oRPC que el servidor implementa contra el
 * contract (`packages/contract/src/client/contracts.ts`). El input llega
 * validado por el schema del contract y el `userId` sale de la sesión
 * (vía el contexto), no de un header.
 */

export interface ClientsRouteDependencies {
  listClients: ListClients;
  getClient: GetClient;
  createClient: CreateClient;
  updateClient: UpdateClient;
  deleteClient: DeleteClient;
  listClientDependencies: ListClientDependencies;
}

// Los schemas de entrada vienen del contrato (`@crm/contract/client`): la
// API no re-declara lo que el contrato ya define.
type ListClientsInput = z.infer<typeof listClientsInputSchema>;
type GetClientInput = z.infer<typeof getClientInputSchema>;
type CreateClientInput = z.infer<typeof createClientInputSchema>;
type UpdateClientInput = z.infer<typeof updateClientInputSchema>;
type RemoveClientInput = z.infer<typeof removeClientInputSchema>;

function mapClientRowToContract(row: ClientRow) {
  return {
    client_id: row.id,
    client_name: row.name,
    client_email: row.email,
    client_phone: row.phone,
    client_created_at: row.createdAt,
    client_updated_at: row.updatedAt,
  };
}

export function createClientProcedures(deps: ClientsRouteDependencies) {
  return {
    list: async ({ input, context }: ProcedureOptions<ListClientsInput>) => {
      const userId = await requireUserId(context);
      const rows = await deps.listClients.execute({
        userId,
        search: input.search,
        limit: input.limit,
      });
      return rows.map(mapClientRowToContract);
    },

    get: async ({ input, context }: ProcedureOptions<GetClientInput>) => {
      const userId = await requireUserId(context);
      // `get` lee por id, no por listado: el lookup de búsqueda tiene un
      // tope de página, así que filtrar la lista en memoria devolvía 404
      // para cualquier client fuera de esa ventana.
      const found = await deps.getClient.execute({
        userId,
        clientId: input.client_id,
      });
      if (!found) {
        throw new ClientNotFound();
      }
      return mapClientRowToContract(found);
    },

    create: async ({ input, context }: ProcedureOptions<CreateClientInput>) => {
      const userId = await requireUserId(context);
      const row = await deps.createClient.execute({
        userId,
        name: input.client_name,
        email: input.client_email ?? null,
        phone: input.client_phone ?? null,
      });
      return mapClientRowToContract(row);
    },

    update: async ({ input, context }: ProcedureOptions<UpdateClientInput>) => {
      const userId = await requireUserId(context);
      const row = await deps.updateClient.execute({
        userId,
        clientId: input.client_id,
        name: input.client_name,
        email: input.client_email,
        phone: input.client_phone,
      });
      return mapClientRowToContract(row);
    },

    remove: async ({ input, context }: ProcedureOptions<RemoveClientInput>) => {
      const userId = await requireUserId(context);
      await deps.deleteClient.execute({
        userId,
        clientId: input.client_id,
      });
      return { ok: true as const };
    },

    /**
     * Qué tiene enganchado un cliente (PRD-v2 §8.5): la UI lo consulta antes
     * de borrar para pedir una confirmación explícita que liste las
     * dependencias.
     */
    dependencies: async ({
      input,
      context,
    }: ProcedureOptions<GetClientInput>) => {
      const userId = await requireUserId(context);
      const result = await deps.listClientDependencies.execute({
        userId,
        clientId: input.client_id,
      });
      return {
        dependencies: result.dependencies.map((dependency) => ({
          task_id: dependency.taskId,
          task_title: dependency.taskTitle,
        })),
        total: result.total,
      };
    },
  };
}
