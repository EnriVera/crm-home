/**
 * Type (config/types) bounded context — request/response zod schemas.
 *
 * `@crm/contract` is the single source of truth for these schemas. The
 * Type entity lives in `./index.js` (the `Type` zod schema). The wire
 * format uses `type_*` prefix; the entity uses camelCase.
 */
import { oc } from "@orpc/contract";
import { z } from "zod";
import { uuidSchema } from "../shared/identifiers/index.js";

/**
 * Los módulos que puede llevar un type.
 *
 * `time` es el módulo del TIMER (S4: una palabra, un significado). Antes
 * se llamaba `schedules` —que es el namespace de las reglas recurrentes de
 * cobro, que todavía no tienen tipos— y la migración 010b renombró las
 * filas que lo llevaban.
 */
export const TYPE_MODULE_NAMES = [
 "tasks",
 "incomes",
 "expenses",
 "time",
] as const;
export type TypeModuleName = (typeof TYPE_MODULE_NAMES)[number];
export type TypeModules = readonly TypeModuleName[];

export const typeModuleNameSchema = z.enum(TYPE_MODULE_NAMES);
export const typeModulesSchema = z.array(typeModuleNameSchema);

/**
 * Color de dato — token del design system (PRD-v4 §11.3), NO un hex.
 * El frontend lo resuelve a `var(--color-data-*)`.
 */
export const typeDataColorSchema = z.enum([
 "data-blue",
 "data-green",
 "data-pink",
 "data-cyan",
 "data-amber",
 "data-purple",
 "data-red",
 "data-gray",
]);
export type TypeDataColor = z.infer<typeof typeDataColorSchema>;

export const typeSchema = z.object({
 type_id: uuidSchema,
 type_name: z.string().min(1).max(100),
 type_modules: typeModulesSchema,
 type_color: z.union([z.string(), z.null()]),
 type_created_at: z.coerce.date(),
});

export const typeNameSchema = z
 .string()
 .min(1, { message: "typeName is required" })
 .max(100, { message: "typeName exceeds 100 chars" });

export const typeSearchSchema = z.string().max(100).default("");
export const typeLimitSchema = z.number().int().min(1).max(100).default(50);

export const listTypesInputSchema = z.object({
 search: typeSearchSchema,
 modules: typeModulesSchema.default([]),
 limit: typeLimitSchema,
});

export const createTypeInputSchema = z.object({
 type_name: typeNameSchema,
 type_modules: typeModulesSchema.default([]),
 type_color: typeDataColorSchema.nullable().optional(),
});

export const updateTypeInputSchema = z.object({
 type_id: uuidSchema,
 type_name: typeNameSchema.optional(),
 type_modules: typeModulesSchema.optional(),
 type_color: typeDataColorSchema.nullable().optional(),
});

export const removeTypeInputSchema = z.object({ type_id: uuidSchema });

export const typesErrors = {
 UNAUTHORIZED: { status: 401 },
 TYPE_NOT_FOUND: { status: 404 },
 INVALID_TYPE_INPUT: { status: 400 },
};

export const typesContract = oc
 .errors(typesErrors)
 .router({
  list: oc.input(listTypesInputSchema).output(z.array(typeSchema)),
  create: oc.input(createTypeInputSchema).output(typeSchema),
  update: oc.input(updateTypeInputSchema).output(typeSchema),
  /**
   * `remove` devuelve el type BORRADO (no un `{ok: true}`): es el wire que
   * tenía el handler histórico y el que espera el frontend
   * (`removeType` mapea la respuesta a un `TaskType`).
   */
  remove: oc.input(removeTypeInputSchema).output(typeSchema),
 });

export type TypeWire = z.infer<typeof typeSchema>;
export type TypesContract = typeof typesContract;
