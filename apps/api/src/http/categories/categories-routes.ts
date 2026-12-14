import { z } from "zod";
import {
  listCategoriesInputSchema,
  createCategoryInputSchema,
  updateCategoryInputSchema,
  removeCategoryInputSchema,
} from "@crm/contract/config";
import type { ListCategories } from "../../application/categories/list-categories";
import type { CreateCategory } from "../../application/categories/create-category";
import type { UpdateCategory } from "../../application/categories/update-category";
import type { RemoveCategory } from "../../application/categories/remove-category";
import type { ProcedureOptions } from "../rpc-context";
import { requireUserId } from "../request-user";

/**
 * Procedures oRPC del contexto `categories` (tab `categorías` en /config).
 *
 * Una categoría siempre pertenece a un type (`cate_type_id NOT NULL`).
 */

export interface CategoriesRouteDependencies {
  listCategories: ListCategories;
  createCategory: CreateCategory;
  updateCategory: UpdateCategory;
  removeCategory: RemoveCategory;
}

type ListCategoriesInput = z.infer<typeof listCategoriesInputSchema>;
type CreateCategoryInput = z.infer<typeof createCategoryInputSchema>;
type UpdateCategoryInput = z.infer<typeof updateCategoryInputSchema>;
type RemoveCategoryInput = z.infer<typeof removeCategoryInputSchema>;

function mapCategoryRowToContract(row: {
  id: string;
  name: string;
  typeId: string;
  color: string | null;
  createdAt: Date;
}) {
  return {
    cate_id: row.id,
    cate_name: row.name,
    cate_type_id: row.typeId,
    cate_color: row.color,
    cate_created_at: row.createdAt,
  };
}

export function createCategoryProcedures(deps: CategoriesRouteDependencies) {
  return {
    list: async ({
      input,
      context,
    }: ProcedureOptions<ListCategoriesInput>) => {
      const userId = await requireUserId(context);
      const rows = await deps.listCategories.execute({
        userId,
        search: input.search,
        typeId: input.typeId,
        limit: input.limit,
      });
      return rows.map(mapCategoryRowToContract);
    },

    create: async ({
      input,
      context,
    }: ProcedureOptions<CreateCategoryInput>) => {
      const userId = await requireUserId(context);
      const row = await deps.createCategory.execute({
        userId,
        name: input.cate_name,
        typeId: input.cate_type_id,
        color: input.cate_color ?? null,
      });
      return mapCategoryRowToContract(row);
    },

    update: async ({
      input,
      context,
    }: ProcedureOptions<UpdateCategoryInput>) => {
      const userId = await requireUserId(context);
      const row = await deps.updateCategory.execute({
        userId,
        categoryId: input.cate_id,
        name: input.cate_name,
        typeId: input.cate_type_id,
        color: input.cate_color,
      });
      return mapCategoryRowToContract(row);
    },

    remove: async ({
      input,
      context,
    }: ProcedureOptions<RemoveCategoryInput>) => {
      const userId = await requireUserId(context);
      await deps.removeCategory.execute({
        userId,
        categoryId: input.cate_id,
      });
      return { ok: true as const };
    },
  };
}
