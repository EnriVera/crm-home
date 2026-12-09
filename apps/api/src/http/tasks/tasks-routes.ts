import type { H3Event } from "h3";
import { getQuery } from "h3";
import { ORPCError } from "@orpc/server";
import { z } from "zod";
import {
  // Wire types (snake_case) — imported from `./contracts` to avoid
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
 * Procedures oRPC del contexto tasks.
 *
 * Antes eran handlers `H3Event` (`createListTasksHandler` y compañía) que
 * el router invocaba a mano desde su tabla de dispatch. Ahora son
 * procedures oRPC: el servidor (`apps/api/src/http/rpc-server.ts`) las
 * implementa contra el contract (`packages/contract/src/task/contracts.ts`)
 * y el input llega validado por el schema del contract.
 *
 * Lo que el handler hacía con el `H3Event` — leer el `userId` del header
 * `X-User-Id` — se resuelve ahora desde la sesión: `requireUserId` pide el
 * id al contexto oRPC y tira `Unauthorized` si no hay sesión.
 *
 * Los dos handlers que quedan al final (`types-for-form` y
 * `categories-by-type`) son la excepción: su wire NO es oRPC (devuelven un
 * array JSON pelado y leen el input del query string) y el frontend los
 * consume con un `fetch` crudo, así que siguen siendo handlers `H3Event`
 * servidos a mano por el router.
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

/* Inputs: los del contract (la API no re-declara lo que el contract define). */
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
 * Error de input que la API rechaza antes de tocar la base.
 *
 * `INVALID_INPUT` está declarado en el mapa de errores del contract
 * (`packages/contract/src/task/contracts.ts`): sin esa declaración, oRPC
 * degrada el error a `defined: false` y el cliente pierde la señal de que
 * el error es parte del contrato de la procedure.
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

// ──────────────────────────────────────────────────────────────────────────
// Endpoints legacy (fuera del contract): siguen siendo handlers H3Event
// ──────────────────────────────────────────────────────────────────────────

/**
 * `tasks/types-for-form`: el listado de tipos para el formulario de task.
 *
 * NO está en el contract y NO se sirve por oRPC: su wire es un array JSON
 * pelado (no el envelope `{json: …}`) y su input viaja en el QUERY STRING,
 * no en el body. El frontend lo consume con un `fetch` crudo
 * (`apps/web/app/shared/vendor/orpc/client.ts`).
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
 * `tasks/categories-by-type`: las categorías de un tipo (la cascada del
 * drawer). Mismo motivo que `types-for-form` para seguir fuera de oRPC.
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
 * Corre el handler y traduce una excepción a la respuesta de la API.
 *
 * Los dos endpoints legacy son los únicos que quedan con este contrato de
 * respuesta (status + body plano): las procedures oRPC tiran el error y lo
 * traduce el servidor (`rpc-server.ts`).
 */
async function runOrMapError<T>(fn: () => Promise<T>): Promise<Response> {
  try {
    const result = await fn();
    // Si el handler ya construyó un Response (p. ej. validation 400), pasarlo
    // tal cual — sino, envolver el resultado en un JSON 200.
    if (result instanceof Response) return result;
    return Response.json(result);
  } catch (err) {
    const { status, body } = mapDomainErrorToStatus(err);
    return Response.json(body, { status });
  }
}
