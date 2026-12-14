/**
 * Type (config/types) bounded context: request/response zod schemas.
 *
 * `@crm/contract` is the single source of truth for these schemas. The
 * Type entity lives in `./index.js` (the `Type` zod schema). The wire
 * format uses `type_*` prefix; the entity uses camelCase.
 */
import { oc } from "@orpc/contract";
import { z } from "zod";
import { uuidSchema } from "../shared/identifiers/index.js";

/**
 * The modules a type can carry.
 *
 * `time` is the module of the TIMER (S4: one word, one meaning). Before it
 * was called `schedules`, which is the namespace of the recurring billing
 * rules (they have no types yet), and the migration 010b renamed the rows
 * that carried it.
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
 * The data colour: a token of the design system (PRD-v4 §11.3), NOT a hex.
 * The frontend resolves it to `var(--color-data-*)`.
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
   * `remove` returns the DELETED type (not a `{ok: true}`): it is the wire
   * the historical handler had and the one the frontend expects
   * (`removeType` maps the response to a `TaskType`).
   */
  remove: oc.input(removeTypeInputSchema).output(typeSchema),
 });

export type TypeWire = z.infer<typeof typeSchema>;
export type TypesContract = typeof typesContract;
