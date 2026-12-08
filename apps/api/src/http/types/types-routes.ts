import { z } from "zod";
import {
  listTypesInputSchema,
  createTypeInputSchema,
  updateTypeInputSchema,
  removeTypeInputSchema,
} from "@crm/contract/config";
import type { ListTypes } from "../../application/types/list-types";
import type { CreateType } from "../../application/types/create-type";
import type { UpdateType } from "../../application/types/update-type";
import type { RemoveType } from "../../application/types/remove-type";
import type { TypeRow } from "../../domain/ports/type-repository";
import type { ProcedureOptions } from "../rpc-context";
import { requireUserId } from "../request-user";

/**
 * Procedures oRPC del contexto `types` (tab `tipos` en /config).
 *
 * Multi-módulo (migration 007):
 *  - `type_modules` es un array en create / update. Vacío `[]` permitido
 *    (= "applies to all modules" — el filter de list con `module=null`
 *    matchea los types con `modules = []`).
 *  - List input sigue aceptando un único `module` (filter), no un array
 *    (el UI filtra por un módulo a la vez, no multi-filter).
 */

export interface TypesRouteDependencies {
  listTypes: ListTypes;
  createType: CreateType;
  updateType: UpdateType;
  removeType: RemoveType;
}

type ListTypesInput = z.infer<typeof listTypesInputSchema>;
type CreateTypeInput = z.infer<typeof createTypeInputSchema>;
type UpdateTypeInput = z.infer<typeof updateTypeInputSchema>;
type RemoveTypeInput = z.infer<typeof removeTypeInputSchema>;

function mapTypeRowToContract(row: TypeRow) {
  return {
    type_id: row.id,
    type_name: row.name,
    type_modules: [...row.modules],
    type_color: row.color,
    type_created_at: row.createdAt,
  };
}

export function createTypeProcedures(deps: TypesRouteDependencies) {
  return {
    list: async ({ input, context }: ProcedureOptions<ListTypesInput>) => {
      const userId = await requireUserId(context);
      const rows = await deps.listTypes.execute({
        userId,
        search: input.search,
        modules: input.modules,
        limit: input.limit,
      });
      return rows.map(mapTypeRowToContract);
    },

    create: async ({ input, context }: ProcedureOptions<CreateTypeInput>) => {
      const userId = await requireUserId(context);
      const row = await deps.createType.execute({
        userId,
        name: input.type_name,
        modules: input.type_modules,
        color: input.type_color ?? null,
      });
      return mapTypeRowToContract(row);
    },

    update: async ({ input, context }: ProcedureOptions<UpdateTypeInput>) => {
      const userId = await requireUserId(context);
      const row = await deps.updateType.execute({
        userId,
        typeId: input.type_id,
        name: input.type_name,
        modules: input.type_modules,
        color: input.type_color,
      });
      return mapTypeRowToContract(row);
    },

    remove: async ({ input, context }: ProcedureOptions<RemoveTypeInput>) => {
      const userId = await requireUserId(context);
      // `remove` devuelve el type BORRADO, no un `{ok: true}`: es lo que
      // el frontend espera (`removeType` mapea la respuesta) y lo que
      // devolvía el handler histórico.
      const row = await deps.removeType.execute({
        userId,
        typeId: input.type_id,
      });
      return mapTypeRowToContract(row);
    },
  };
}
