import type { H3Event } from "h3";
import { getQuery } from "h3";
import { ORPCError } from "@orpc/server";
import { z } from "zod";
import {
  // Wire types (snake_case): imported from `./contracts` to avoid
  // colliding with the entity `Task` / `TaskState` of the same name
  // re-exported from the barrel `@crm/contract/task` (camelCase).
  type TaskWire,
  type TaskStateWire,
  type ClientListItem,
  type TypeForForm,
  type CategoryForForm,
  listTasksInputSchema,
  getTaskInputSchema,
  createTaskInputSchema,
  updateTaskInputSchema,
  moveTaskInputSchema,
  deleteTaskInputSchema,
  createTaskStateInputSchema,
  updateTaskStateInputSchema,
  deleteTaskStateInputSchema,
  reorderTaskStatesInputSchema,
  listClientsSearchInputSchema,
  listTypesForFormInputSchema,
  listCategoriesByTypeInputSchema,
} from "@crm/contract/task";
import type { CreateTask } from "../../application/tasks/create-task";
import type { CreateTaskState } from "../../application/tasks/create-task-state";
import type { DeleteTask } from "../../application/tasks/delete-task";
import type { DeleteTaskState } from "../../application/tasks/delete-task-state";
import type { GetTask } from "../../application/tasks/get-task";
import type { ListCategoriesByType } from "../../application/tasks/list-categories-by-type";
import type { ListClientsForSelector } from "../../application/tasks/list-clients-for-selector";
import type { ListTaskStates } from "../../application/tasks/list-task-states";
import type { ListTasks } from "../../application/tasks/list-tasks";
import type { ListTypesForForm } from "../../application/tasks/list-types-for-form";
import type { MoveTask } from "../../application/tasks/move-task";
import type { ReorderTaskStates } from "../../application/tasks/reorder-task-states";
import type { UpdateTask } from "../../application/tasks/update-task";
import type { UpdateTaskState } from "../../application/tasks/update-task-state";
import type {
  CategoryRow,
  ClientRow,
  TaskRow,
  TaskStateRow,
  TypeCategoriesClientRow,
} from "../../domain/types";
import { mapDomainErrorToStatus } from "../error-mapping";
import type { ProcedureOptions } from "../rpc-context";
import { readUserId, requireUserId } from "../request-user";

/**
 * The oRPC procedures of the `tasks` context.
 *
 * They used to be `H3Event` handlers (`createListTasksHandler` and
 * company) that the router called by hand from its dispatch table. They
 * are oRPC procedures now: the server (`apps/api/src/http/rpc-server.ts`)
 * implements them against the contract
 * (`packages/contract/src/task/contracts.ts`) and the input arrives
 * validated by the schema of the contract.
 *
 * What the handler did with the `H3Event` (read the `userId` of the
 * `X-User-Id` header) is resolved from the session now: `requireUserId`
 * asks the oRPC context for the id and throws `Unauthorized` when there is
 * no session.
 *
 * The two handlers at the end (`types-for-form` and `categories-by-type`)
 * are the exception: their wire is NOT oRPC (they return a plain JSON
 * array and read the input from the query string) and the frontend
 * consumes them with a raw `fetch`, so they stay `H3Event` handlers served
 * by hand by the router.
 */

export interface TasksRouteDependencies {
  listTasks: ListTasks;
  getTask: GetTask;
  createTask: CreateTask;
  updateTask: UpdateTask;
  moveTask: MoveTask;
  deleteTask: DeleteTask;
  listTaskStates: ListTaskStates;
  createTaskState: CreateTaskState;
  updateTaskState: UpdateTaskState;
  deleteTaskState: DeleteTaskState;
  reorderTaskStates: ReorderTaskStates;
  listClientsForSelector: ListClientsForSelector;
  listTypesForForm: ListTypesForForm;
  listCategoriesByType: ListCategoriesByType;
}

/* Inputs: the ones of the contract (the API does not re-declare what the contract defines). */
type ListTasksInput = z.infer<typeof listTasksInputSchema>;
type GetTaskInput = z.infer<typeof getTaskInputSchema>;
type CreateTaskInput = z.infer<typeof createTaskInputSchema>;
type UpdateTaskInput = z.infer<typeof updateTaskInputSchema>;
type MoveTaskInput = z.infer<typeof moveTaskInputSchema>;
type DeleteTaskInput = z.infer<typeof deleteTaskInputSchema>;
type CreateTaskStateInput = z.infer<typeof createTaskStateInputSchema>;
type UpdateTaskStateInput = z.infer<typeof updateTaskStateInputSchema>;
type DeleteTaskStateInput = z.infer<typeof deleteTaskStateInputSchema>;
type ReorderTaskStatesInput = z.infer<typeof reorderTaskStatesInputSchema>;
type ListClientsSearchInput = z.infer<typeof listClientsSearchInputSchema>;

// ─── Domain → wire mappers (camelCase → snake_case) ─────────────────────────

function asTask(row: TaskRow): TaskWire {
  return {
    task_id: row.id,
    task_title: row.title,
    task_description: row.description,
    task_tast_id: row.stateId,
    task_type_id: row.typeId,
    task_cate_id: row.categoryId,
    task_clie_id: row.clientId,
    task_kanban_order: row.kanbanOrder,
    task_due_date: row.dueDate,
    task_created_at: row.createdAt,
    task_updated_at: row.updatedAt,
  };
}

function asTaskState(row: TaskStateRow): TaskStateWire {
  return {
    tast_id: row.id,
    tast_name: row.name,
    tast_order: row.order,
    tast_color: row.color,
  };
}

function asClientListItem(row: ClientRow): ClientListItem {
  return {
    clie_id: row.id,
    clie_name: row.name,
  };
}

function asTypeForForm(row: TypeCategoriesClientRow): TypeForForm {
  // The row type from the application layer does not yet carry
  // `typeName` / `typeModules` (those columns land in a follow-up change
  // that touches the SELECT for `listTypesForForm`). Until then, we
  // satisfy the wire schema with the safe defaults: typeName reuses
  // typeId, typeModules is empty. The result is type-safe at the wire
  // boundary even if it is lossy at the domain boundary.
  return {
    type_id: row.typeId,
    // SAFETY: TypeCategoriesClientRow does not declare typeName at
    // the type level; the runtime row may carry it once the
    // application-layer SELECT is widened. The cast is a no-op at
    // runtime when the field is missing.
    type_name: (row as unknown as { typeName?: string }).typeName ?? row.typeId,
    // SAFETY: same as above for typeModules; the array defaults to
    // empty when the row doesn't carry it. The wire contract requires
    // a non-nullable string[].
    type_modules:
      (row as unknown as { typeModules?: string[] }).typeModules ?? [],
  };
}

function asCategoryForForm(row: CategoryRow): CategoryForForm {
  return {
    cate_id: row.id,
    cate_name: row.name,
    // The wire schema requires `cate_type_id`; the row carries it as
    // `typeId` (the category's parent type in the cascade).
    cate_type_id: row.typeId,
  };
}

/**
 * The error of an input that the API rejects before touching the database.
 *
 * `INVALID_INPUT` is declared in the map of errors of the contract
 * (`packages/contract/src/task/contracts.ts`): without that declaration
 * oRPC degrades the error to `defined: false` and the client loses the
 * signal that the error is part of the contract of the procedure.
 */
function invalidInput(message: string): ORPCError<string, unknown> {
  return new ORPCError("INVALID_INPUT", {
    status: 400,
    defined: true,
    message,
  });
}

// ──────────────────────────────────────────────────────────────────────────
// Procedures
// ──────────────────────────────────────────────────────────────────────────

export function createTaskProcedures(deps: TasksRouteDependencies) {
  return {
    list: async ({ input, context }: ProcedureOptions<ListTasksInput>) => {
      const userId = await requireUserId(context);
      const rows = await deps.listTasks.execute({
        userId,
        search: input.search,
      });
      return rows.map(asTask);
    },

    get: async ({ input, context }: ProcedureOptions<GetTaskInput>) => {
      const userId = await requireUserId(context);
      return asTask(
        await deps.getTask.execute({
          userId,
          taskId: input.task_id,
        }),
      );
    },

    create: async ({ input, context }: ProcedureOptions<CreateTaskInput>) => {
      const userId = await requireUserId(context);
      // The type is OPTIONAL (PRD-v5 §12.1-3): a task can be created
      // without one (quick capture). The state is still required: a task
      // is born in a column.
      if (!input.task_tast_id) {
        throw invalidInput("task_tast_id is required");
      }
      return asTask(
        await deps.createTask.execute({
          userId,
          title: input.task_title,
          description: input.task_description ?? null,
          typeId: input.task_type_id ?? null,
          categoryId: input.task_cate_id ?? null,
          clientId: input.task_clie_id ?? null,
          stateId: input.task_tast_id,
          dueDate: input.task_due_date ?? null,
        }),
      );
    },

    update: async ({ input, context }: ProcedureOptions<UpdateTaskInput>) => {
      const userId = await requireUserId(context);
      return asTask(
        await deps.updateTask.execute({
          userId,
          taskId: input.task_id,
          patch: {
            title: input.task_title,
            description: input.task_description,
            // `null` clears the type and `undefined` leaves it alone: the
            // two are different on the wire and both matter (PRD-v5
            // §12.1-3). `?? undefined` would swallow the `null` and the
            // type could never be removed.
            typeId:
              input.task_type_id === undefined ? undefined : input.task_type_id,
            // NOTE: the category and the client still read `?? undefined`,
            // so a `null` for them means "leave it alone" (unchanged
            // behaviour). The type is the one field this change makes
            // clearable.
            categoryId: input.task_cate_id ?? undefined,
            clientId: input.task_clie_id ?? undefined,
            dueDate: input.task_due_date,
          },
        }),
      );
    },

    move: async ({ input, context }: ProcedureOptions<MoveTaskInput>) => {
      const userId = await requireUserId(context);
      await deps.moveTask.execute({
        userId,
        taskId: input.task_id,
        targetStateId: input.target_state_id,
        prevTaskId: input.prev_task_id,
        nextTaskId: input.next_task_id,
      });
      return { ok: true as const };
    },

    remove: async ({ input, context }: ProcedureOptions<DeleteTaskInput>) => {
      const userId = await requireUserId(context);
      await deps.deleteTask.execute({
        userId,
        taskId: input.task_id,
      });
      return { ok: true as const };
    },

    states: {
      list: async ({ context }: ProcedureOptions<unknown>) => {
        const userId = await requireUserId(context);
        const rows = await deps.listTaskStates.execute({ userId });
        return rows.map(asTaskState);
      },

      create: async ({
        input,
        context,
      }: ProcedureOptions<CreateTaskStateInput>) => {
        const userId = await requireUserId(context);
        const row = await deps.createTaskState.execute({
          userId,
          name: input.tast_name,
          color: input.tast_color ?? null,
        });
        return asTaskState(row);
      },

      update: async ({
        input,
        context,
      }: ProcedureOptions<UpdateTaskStateInput>) => {
        const userId = await requireUserId(context);
        return asTaskState(
          await deps.updateTaskState.execute({
            userId,
            stateId: input.tast_id,
            patch: {
              name: input.tast_name,
              order: input.tast_order,
              color: input.tast_color,
            },
          }),
        );
      },

      remove: async ({
        input,
        context,
      }: ProcedureOptions<DeleteTaskStateInput>) => {
        const userId = await requireUserId(context);
        await deps.deleteTaskState.execute({
          userId,
          stateId: input.tast_id,
        });
        return { ok: true as const };
      },

      reorder: async ({
        input,
        context,
      }: ProcedureOptions<ReorderTaskStatesInput>) => {
        const userId = await requireUserId(context);
        await deps.reorderTaskStates.execute({
          userId,
          stateOrders: input.map((s) => ({
            id: s.tast_id,
            order: s.tast_order,
          })),
        });
        return { ok: true as const };
      },
    },

    clients: {
      search: async ({
        input,
        context,
      }: ProcedureOptions<ListClientsSearchInput>) => {
        const userId = await requireUserId(context);
        const rows = await deps.listClientsForSelector.execute({
          userId,
          query: input.query,
          limit: input.limit,
        });
        return rows.map(asClientListItem);
      },
    },
  };
}

// The legacy endpoints, outside the contract: they stay H3Event handlers.

/**
 * `tasks/types-for-form`: the list of types for the form of the task.
 *
 * It is NOT in the contract and is NOT served by oRPC: its wire is a plain
 * JSON array (not the `{json: ...}` envelope) and its input travels in the
 * QUERY STRING, not in the body. The frontend consumes it with a raw
 * `fetch` (`apps/web/app/shared/vendor/orpc/client.ts`).
 */
export function createListTypesForFormHandler(deps: TasksRouteDependencies) {
  return async (event: H3Event): Promise<Response> =>
    runOrMapError(async () => {
      const userId = readUserId(event);
      const query = getQuery(event);
      const body = listTypesForFormInputSchema.parse(query);
      const rows = await deps.listTypesForForm.execute({
        userId,
        clieId: body.clie_id,
      });
      return rows.map(asTypeForForm);
    });
}

/**
 * `tasks/categories-by-type`: the categories of a type (the cascade of the
 * drawer). Same reason as `types-for-form` to stay outside oRPC.
 */
export function createListCategoriesByTypeHandler(
  deps: TasksRouteDependencies,
) {
  return async (event: H3Event): Promise<Response> =>
    runOrMapError(async () => {
      const userId = readUserId(event);
      const query = getQuery(event);
      const body = listCategoriesByTypeInputSchema.parse(query);
      const rows = await deps.listCategoriesByType.execute({
        userId,
        typeId: body.type_id,
      });
      return rows.map(asCategoryForForm);
    });
}

/**
 * Runs the handler and translates an exception into the response of the API.
 *
 * The two legacy endpoints are the only ones left with this contract of
 * response (status + plain body): the oRPC procedures throw the error and
 * the server translates it (`rpc-server.ts`).
 */
async function runOrMapError<T>(fn: () => Promise<T>): Promise<Response> {
  try {
    const result = await fn();
    // If the handler already built a Response (a validation 400, for
    // example), pass it as it is; otherwise wrap the result in a JSON 200.
    if (result instanceof Response) return result;
    return Response.json(result);
  } catch (err) {
    const { status, body } = mapDomainErrorToStatus(err);
    return Response.json(body, { status });
  }
}
