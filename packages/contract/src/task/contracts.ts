/**
 * Task bounded context: request/response zod schemas.
 *
 * `@crm/contract` is the single source of truth for these schemas: the
 * API and the frontend import them from here. The wire format uses the
 * domain's `task_*` prefix; the entity in `./index.js` (`Task`,
 * `TaskState`) is the internal shape.
 */
import { oc } from "@orpc/contract";
import { z } from "zod";
import { uuidSchema } from "../shared/identifiers/index.js";

/* ============================================================== */
/*  Atomic (shared) schemas                                        */
/* ============================================================== */

export const taskTitleSchema = z
   .string()
   .min(1, { message: "taskTitle is required" })
   .max(200, { message: "taskTitle exceeds 200 chars" });

export const taskDescriptionSchema = z
   .union([z.string().max(50_000), z.null()])
   .default(null);

export const taskStateTitleSchema = z
   .string()
   .min(1, { message: "taskStateTitle is required" })
   .max(50, { message: "taskStateTitle exceeds 50 chars" });

export const tastOrderSchema = z.number().int().min(0);

/**
 * The deadline of a task: an instant or `null` (no date).
 *
 * The order of the branches matters and is NOT negotiable:
 * `z.coerce.date()` swallows the `null` (it makes `new Date(null)`, which
 * is the epoch) and the `z.null()` branch never gets evaluated. With
 * `z.union([z.coerce.date(), z.null()])`, sending `null` to remove the
 * deadline returned `1970-01-01T00:00:00.000Z`: the task kept a date and,
 * in the frontend, it was overdue. `z.coerce.date().nullable()` tells the
 * two cases apart: `null` stays `null`, and an ISO date is converted the
 * same way.
 */
export const taskDueDateSchema = z.coerce.date().nullable();

/**
 * The data colour: a token of the design system (PRD-v4 §11.3), NOT a hex.
 * The frontend resolves it to `var(--color-data-*)`.
 */
export const dataColorSchema = z.enum([
   "data-blue",
   "data-green",
   "data-pink",
   "data-cyan",
   "data-amber",
   "data-purple",
   "data-red",
   "data-gray",
]);
export type DataColor = z.infer<typeof dataColorSchema>;

/* ============================================================== */
/*  Entity (read-side) schemas: wire format (snake_case)            */
/* ============================================================== */

export const taskSchema = z.object({
   task_id: uuidSchema,
   task_title: z.string(),
   task_description: z.union([z.string(), z.null()]),
   task_tast_id: uuidSchema,
   task_type_id: uuidSchema.nullable(),
   task_cate_id: uuidSchema.nullable(),
   task_clie_id: uuidSchema.nullable(),
   task_kanban_order: z.number(),
   task_due_date: taskDueDateSchema,
   task_created_at: z.coerce.date(),
   task_updated_at: z.coerce.date(),
});
/** Wire shape (snake_case). Distinct from the entity `Task`
 *  re-exported from the barrel (camelCase). */
export type TaskWire = z.infer<typeof taskSchema>;

export const taskStateSchema = z.object({
   tast_id: uuidSchema,
   tast_name: z.string(),
   tast_order: tastOrderSchema,
   tast_color: z.union([z.string(), z.null()]),
});
/** Wire shape (snake_case). */
export type TaskStateWire = z.infer<typeof taskStateSchema>;

/* ============================================================== */
/*  Form list item (client search-as-you-type)                    */
/* ============================================================== */

export const clientListItemSchema = z.object({
   clie_id: uuidSchema,
   clie_name: z.string(),
});
/** Named without `Wire` suffix because the original API code uses
 *  `ClientListItem` directly. */
export type ClientListItem = z.infer<typeof clientListItemSchema>;

/* ============================================================== */
/*  Form list items (type / category cascade)                     */
/* ============================================================== */

export const typeForFormSchema = z.object({
   type_id: uuidSchema,
   type_name: z.string(),
   type_modules: z.array(z.string()),
});
export type TypeForForm = z.infer<typeof typeForFormSchema>;

export const categoryForFormSchema = z.object({
   cate_id: uuidSchema,
   cate_name: z.string(),
   cate_type_id: uuidSchema,
});
export type CategoryForForm = z.infer<typeof categoryForFormSchema>;

/* ============================================================== */
/*  Inputs (write-side)                                            */
/* ============================================================== */

export const listClientsSearchInputSchema = z.object({
   query: z.string().min(1),
   limit: z.number().int().min(1).max(50).default(20),
});
export const listClientsSearchOutputSchema = z.array(clientListItemSchema);

export const listTasksInputSchema = z.object({
   search: z.string().optional(),
});
export const listTasksOutputSchema = z.array(taskSchema);

export const getTaskInputSchema = z.object({ task_id: uuidSchema });
export const getTaskOutputSchema = taskSchema;

export const createTaskInputSchema = z.object({
   task_title: taskTitleSchema,
   task_description: taskDescriptionSchema.optional(),
   task_tast_id: uuidSchema.optional(),
   task_type_id: uuidSchema.nullable().optional(),
   task_cate_id: uuidSchema.nullable().optional(),
   task_clie_id: uuidSchema.nullable().optional(),
   task_due_date: taskDueDateSchema.optional(),
});
export const createTaskOutputSchema = taskSchema;

export const updateTaskInputSchema = z
   .object({
     task_id: uuidSchema,
     task_title: taskTitleSchema.optional(),
     task_description: z.union([z.string().max(50_000), z.null()]).optional(),
     task_type_id: uuidSchema.nullable().optional(),
     task_cate_id: uuidSchema.nullable().optional(),
     task_clie_id: uuidSchema.nullable().optional(),
     task_due_date: taskDueDateSchema.optional(),
   })
   .strict();
export const updateTaskOutputSchema = taskSchema;

export const moveTaskInputSchema = z.object({
   task_id: uuidSchema,
   target_state_id: uuidSchema,
   prev_task_id: uuidSchema.optional(),
   next_task_id: uuidSchema.optional(),
});
/**
 * `move` returns the acknowledgement, NOT the moved task.
 *
 * The historical handler (`createMoveTaskHandler`) answered `{ok: true}`
 * and the contract declared `taskSchema`: since the contract was never
 * served, nobody noticed the contradiction. The wire rules: the API
 * returns `{ok: true}` and it keeps returning it (S3: the transport
 * changes, the wire contract does not).
 */
export const moveTaskOutputSchema = z.object({ ok: z.literal(true) });

export const deleteTaskInputSchema = z.object({ task_id: uuidSchema });
export const deleteTaskOutputSchema = z.object({ ok: z.literal(true) });

/* ============================================================== */
/*  Task states                                                    */
/* ============================================================== */

export const listTaskStatesOutputSchema = z.array(taskStateSchema);

export const createTaskStateInputSchema = z.object({
   tast_name: taskStateTitleSchema,
   /**
    * The order is NOT decided by the client: `CreateTaskState` computes it
    * (`max + 1`, the new column goes to the end of the kanban). The
    * historical handler ignored it in silence while the contract asked for
    * it; the contract now says what the API does.
    */
   tast_order: tastOrderSchema.optional(),
   tast_color: dataColorSchema.nullable().optional(),
});
export const createTaskStateOutputSchema = taskStateSchema;

export const updateTaskStateInputSchema = z
   .object({
     tast_id: uuidSchema,
     tast_name: taskStateTitleSchema.optional(),
     tast_order: tastOrderSchema.optional(),
     tast_color: dataColorSchema.nullable().optional(),
   })
   .strict();
export const updateTaskStateOutputSchema = taskStateSchema;

export const deleteTaskStateInputSchema = z.object({ tast_id: uuidSchema });
export const deleteTaskStateOutputSchema = z.object({ ok: z.literal(true) });

export const reorderTaskStatesItemSchema = z.object({
   tast_id: uuidSchema,
   tast_order: tastOrderSchema,
});
export const reorderTaskStatesInputSchema = z
   .array(reorderTaskStatesItemSchema)
   .min(1);
export const reorderTaskStatesOutputSchema = z.object({ ok: z.literal(true) });

/* ============================================================== */
/*  Form listers (type / category cascade)                        */
/* ============================================================== */

export const listTypesForFormInputSchema = z.object({
   module: z.string().min(1).optional(),
   clie_id: uuidSchema.optional(),
});
export const listTypesForFormOutputSchema = z.array(typeForFormSchema);

export const listCategoriesByTypeInputSchema = z.object({
   type_id: uuidSchema,
});
export const listCategoriesByTypeOutputSchema = z.array(categoryForFormSchema);

/* ============================================================== */
/*  Contract router                                                */
/* ============================================================== */

/**
 * The errors of the tasks context.
 *
 * The map lives in the contract because oRPC uses it to validate the
 * errors the procedure throws: an error with `defined: true` whose `code`
 * is not declared here (or whose status does not match) comes back to the
 * client as `defined: false` (L9).
 *
 * The statuses are the ones `mapDomainErrorToStatus` maps
 * (`apps/api/src/http/error-mapping.ts`).
 */
export const tasksErrors = {
   UNAUTHORIZED: { status: 401 },
   INVALID_INPUT: { status: 400 },
   TASK_NOT_FOUND: { status: 404 },
   TASK_STATE_NOT_FOUND: { status: 404 },
   INVALID_KANBAN_ORDER: { status: 409 },
   INVALID_STATE_TRANSITION: { status: 409 },
};

export const tasksContract = oc.prefix("/tasks").errors(tasksErrors).router({
   list: oc.input(listTasksInputSchema).output(listTasksOutputSchema),
   get: oc.input(getTaskInputSchema).output(getTaskOutputSchema),
   create: oc.input(createTaskInputSchema).output(createTaskOutputSchema),
   update: oc.input(updateTaskInputSchema).output(updateTaskOutputSchema),
   move: oc.input(moveTaskInputSchema).output(moveTaskOutputSchema),
   remove: oc.input(deleteTaskInputSchema).output(deleteTaskOutputSchema),
   states: oc.prefix("/states").router({
     list: oc.output(listTaskStatesOutputSchema),
     create: oc
       .input(createTaskStateInputSchema)
       .output(createTaskStateOutputSchema),
     update: oc
       .input(updateTaskStateInputSchema)
       .output(updateTaskStateOutputSchema),
     remove: oc
       .input(deleteTaskStateInputSchema)
       .output(deleteTaskStateOutputSchema),
     reorder: oc
       .input(reorderTaskStatesInputSchema)
       .output(reorderTaskStatesOutputSchema),
   }),
   clients: oc.router({
     search: oc
       .input(listClientsSearchInputSchema)
       .output(listClientsSearchOutputSchema),
   }),
});

export type TasksContract = typeof tasksContract;
