import { describe, expect, test } from "bun:test";
import { ORPCError } from "@orpc/server";

// UUIDs válidos para el schema zod `uuidSchema` (formato RFC 4122 v1-8).
const T1 = "01943f20-7c73-7d20-9471-0e4b5f0d3a01";
const T2 = "01943f20-7c73-7d20-9471-0e4b5f0d3a02";
const S1 = "01943f20-7c73-7d20-9471-0e4b5f0d3a11";
const S2 = "01943f20-7c73-7d20-9471-0e4b5f0d3a12";
const TYPE_1 = "01943f20-7c73-7d20-9471-0e4b5f0d3a21";
import {
  InvalidKanbanOrder,
  TaskNotFound,
  TaskStateNotFound,
} from "../../application/tasks/errors";
import type { CreateTask } from "../../application/tasks/create-task";
import type { GetTask } from "../../application/tasks/get-task";
import type { ListTasks } from "../../application/tasks/list-tasks";
import type { MoveTask } from "../../application/tasks/move-task";
import type { RpcContext } from "../rpc-context";
import { createTaskProcedures, type TasksRouteDependencies } from "./tasks-routes";

// ─── Mocks ──────────────────────────────────────────────────────────────────

interface MockUseCases {
  listTasks: { execute: ReturnType<typeof mockFn> };
  getTask: { execute: ReturnType<typeof mockFn> };
  createTask: { execute: ReturnType<typeof mockFn> };
  updateTask: { execute: ReturnType<typeof mockFn> };
  moveTask: { execute: ReturnType<typeof mockFn> };
}

function mockFn(result?: unknown) {
  const calls: unknown[][] = [];
  const fn = (...args: unknown[]) => {
    calls.push(args);
    // `result` puede ser una función: el mock responde con lo que el
    // caso de uso recibió (así el wire refleja el input).
    if (typeof result === "function") {
      return Promise.resolve(
        (result as (...a: unknown[]) => unknown)(...args),
      );
    }
    return Promise.resolve(result);
  };
  (fn as unknown as { calls: unknown[][] }).calls = calls;
  return fn;
}

/** Una fila de task de dominio, con el tipo que se le pida. */
function makeTaskRow(typeId: string | null) {
  return {
    id: T1,
    userId: "u1",
    title: "Mi task",
    description: null,
    clientId: null,
    typeId,
    categoryId: null,
    stateId: S1,
    kanbanOrder: 1024,
    dueDate: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    deletedAt: null,
  };
}

function buildDeps(): { deps: TasksRouteDependencies; mocks: MockUseCases } {
  // IMPORTANTE: deps.* y mocks.* deben compartir la MISMA referencia al objeto
  // mock, para que mutar `mocks.x.execute = newFn` realmente afecte a lo que
  // la procedure invoca.
  const listTasksMock = { execute: mockFn() };
  const getTaskMock = { execute: mockFn() };
  const createTaskMock = {
    execute: mockFn((input: { typeId: string | null }) =>
      makeTaskRow(input.typeId),
    ),
  };
  const moveTaskMock = { execute: mockFn() };
  const updateTaskMock = {
    execute: mockFn((input: { patch: { typeId?: string | null } }) =>
      makeTaskRow(input.patch.typeId ?? null),
    ),
  };
  const deleteTaskMock = { execute: mockFn() };
  const listTaskStatesMock = { execute: mockFn() };
  const createTaskStateMock = { execute: mockFn() };
  const updateTaskStateMock = { execute: mockFn() };
  const deleteTaskStateMock = { execute: mockFn() };
  const reorderTaskStatesMock = { execute: mockFn() };
  const listClientsMock = { execute: mockFn() };
  const listTypesMock = { execute: mockFn() };
  const listCategoriesMock = { execute: mockFn() };

  const deps: TasksRouteDependencies = {
    listTasks: listTasksMock as unknown as ListTasks,
    getTask: getTaskMock as unknown as GetTask,
    createTask: createTaskMock as unknown as CreateTask,
    updateTask:
      updateTaskMock as unknown as TasksRouteDependencies["updateTask"],
    moveTask: moveTaskMock as unknown as MoveTask,
    deleteTask:
      deleteTaskMock as unknown as TasksRouteDependencies["deleteTask"],
    listTaskStates:
      listTaskStatesMock as unknown as TasksRouteDependencies["listTaskStates"],
    createTaskState:
      createTaskStateMock as unknown as TasksRouteDependencies["createTaskState"],
    updateTaskState:
      updateTaskStateMock as unknown as TasksRouteDependencies["updateTaskState"],
    deleteTaskState:
      deleteTaskStateMock as unknown as TasksRouteDependencies["deleteTaskState"],
    reorderTaskStates:
      reorderTaskStatesMock as unknown as TasksRouteDependencies["reorderTaskStates"],
    listClientsForSelector:
      listClientsMock as unknown as TasksRouteDependencies["listClientsForSelector"],
    listTypesForForm:
      listTypesMock as unknown as TasksRouteDependencies["listTypesForForm"],
    listCategoriesByType:
      listCategoriesMock as unknown as TasksRouteDependencies["listCategoriesByType"],
  };

  const mocks: MockUseCases = {
    listTasks: listTasksMock,
    getTask: getTaskMock,
    createTask: createTaskMock,
    updateTask: updateTaskMock,
    moveTask: moveTaskMock,
  };

  return { deps, mocks };
}

/**
 * El contexto oRPC de una procedure: la identidad sale de la sesión, no de
 * un header. `userId = null` simula el request sin sesión.
 */
function makeContext(userId: string | null = "u1"): RpcContext {
  return {
    reqHeaders: {},
    cookies: {},
    resHeaders: new Headers(),
    resolveUserId: async () => userId,
  };
}

// ─── Tests ──────────────────────────────────────────────────────────────────

describe("move — wrapping + error mapping", () => {
  let deps: TasksRouteDependencies;
  let mocks: MockUseCases;

  function build() {
    ({ deps, mocks } = buildDeps());
    return createTaskProcedures(deps);
  }

  test("happy path: pasa userId (sesión) + input al caso de uso; devuelve {ok:true}", async () => {
    const procedures = build();

    const output = await procedures.move({
      input: {
        task_id: T1,
        target_state_id: S2,
        prev_task_id: T2,
        next_task_id: S2,
      },
      context: makeContext(),
    });

    expect(output).toEqual({ ok: true });
    expect(
      (mocks.moveTask.execute as unknown as { calls: unknown[][] }).calls
        .length,
    ).toBe(1);
    const [input] = (
      mocks.moveTask.execute as unknown as { calls: unknown[][] }
    ).calls[0]!;
    expect(input).toEqual({
      userId: "u1",
      taskId: T1,
      targetStateId: S2,
      prevTaskId: T2,
      nextTaskId: S2,
    });
  });

  test("InvalidKanbanOrder del use case → el error de dominio sube al servidor", async () => {
    const procedures = build();
    (mocks.moveTask.execute as unknown as () => Promise<void>) = () => {
      throw new InvalidKanbanOrder();
    };

    await expect(
      procedures.move({
        input: { task_id: T1, target_state_id: S2 },
        context: makeContext(),
      }),
    ).rejects.toThrow(InvalidKanbanOrder);
  });

  test("sin sesión → Unauthorized (el servidor lo mapea a 401)", async () => {
    const procedures = build();

    await expect(
      procedures.move({
        input: { task_id: T1, target_state_id: S2 },
        context: makeContext(null),
      }),
    ).rejects.toThrow("Authentication required");
  });
});

describe("get — translate snake_case → camelCase domain", () => {
  let deps: TasksRouteDependencies;
  let mocks: MockUseCases;

  function build() {
    ({ deps, mocks } = buildDeps());
    return createTaskProcedures(deps);
  }

  test("happy path: mapea TaskRow a wire Task (snake_case)", async () => {
    const procedures = build();
    (mocks.getTask.execute as unknown as () => Promise<unknown>) = () =>
      Promise.resolve({
        id: T1,
        userId: "u1",
        title: "Mi task",
        description: null,
        clientId: null,
        typeId: TYPE_1,
        categoryId: null,
        stateId: S1,
        kanbanOrder: 1024,
        dueDate: null,
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        updatedAt: new Date("2026-01-01T00:00:00.000Z"),
        deletedAt: null,
      });

    const output = await procedures.get({
      input: { task_id: T1 },
      context: makeContext(),
    });

    expect(output.task_id).toBe(T1);
    expect(output.task_title).toBe("Mi task");
    expect(output.task_tast_id).toBe(S1);
    expect(output.task_kanban_order).toBe(1024);
  });

  test("TaskNotFound → el error de dominio sube al servidor", async () => {
    const procedures = build();
    (mocks.getTask.execute as unknown as () => Promise<unknown>) = () => {
      throw new TaskNotFound();
    };

    await expect(
      procedures.get({
        input: { task_id: "01943f20-7c73-7d20-9471-0e4b5f0d3aff" },
        context: makeContext(),
      }),
    ).rejects.toThrow(TaskNotFound);
  });
});

describe("create — el tipo es opcional (PRD-v5 §12.1-3)", () => {
  let deps: TasksRouteDependencies;
  let mocks: MockUseCases;

  function build() {
    ({ deps, mocks } = buildDeps());
    return createTaskProcedures(deps);
  }

  test("sin task_type_id la task se crea sin tipo (no 400)", async () => {
    const procedures = build();

    const output = await procedures.create({
      input: {
        task_title: "X",
        task_tast_id: S1,
      },
      context: makeContext(),
    });

    expect(output.task_type_id).toBeNull();
    const [input] = (
      mocks.createTask.execute as unknown as { calls: unknown[][] }
    ).calls[0]!;
    expect(input).toMatchObject({ typeId: null });
  });

  test("task_type_id null explícito es lo mismo que no mandarlo", async () => {
    const procedures = build();

    await procedures.create({
      input: {
        task_title: "X",
        task_tast_id: S1,
        task_type_id: null,
      },
      context: makeContext(),
    });

    const [input] = (
      mocks.createTask.execute as unknown as { calls: unknown[][] }
    ).calls[0]!;
    expect(input).toMatchObject({ typeId: null });
  });

  test("con task_type_id la task se crea con ese tipo", async () => {
    const procedures = build();

    await procedures.create({
      input: {
        task_title: "X",
        task_tast_id: S1,
        task_type_id: TYPE_1,
      },
      context: makeContext(),
    });

    const [input] = (
      mocks.createTask.execute as unknown as { calls: unknown[][] }
    ).calls[0]!;
    expect(input).toMatchObject({ typeId: TYPE_1 });
  });

  test("falta task_tast_id → INVALID_INPUT 400", async () => {
    const procedures = build();

    try {
      await procedures.create({
        input: {
          task_title: "X",
          task_type_id: TYPE_1,
          // task_tast_id faltante
        },
        context: makeContext(),
      });
      throw new Error("should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(ORPCError);
      expect((error as ORPCError<string, unknown>).code).toBe("INVALID_INPUT");
      expect((error as ORPCError<string, unknown>).status).toBe(400);
    }
  });
});

describe("update — el tipo se puede quitar (PRD-v5 §12.1-3)", () => {
  let deps: TasksRouteDependencies;
  let mocks: MockUseCases;

  function build() {
    ({ deps, mocks } = buildDeps());
    return createTaskProcedures(deps);
  }

  test("task_type_id null limpia el tipo (no lo convierte en undefined)", async () => {
    const procedures = build();

    await procedures.update({
      input: {
        task_id: T1,
        task_type_id: null,
      },
      context: makeContext(),
    });

    const [input] = (
      mocks.updateTask.execute as unknown as { calls: unknown[][] }
    ).calls[0]!;
    expect(input).toMatchObject({
      patch: expect.objectContaining({ typeId: null }) as unknown as object,
    });
  });

  test("sin task_type_id el tipo no se toca (undefined)", async () => {
    const procedures = build();

    await procedures.update({
      input: {
        task_id: T1,
        task_title: "Otro título",
      },
      context: makeContext(),
    });

    const [input] = (
      mocks.updateTask.execute as unknown as { calls: unknown[][] }
    ).calls[0]!;
    const patch = (input as { patch: Record<string, unknown> }).patch;
    expect(patch.typeId).toBeUndefined();
    expect(patch.title).toBe("Otro título");
  });

  test("task_type_id con uuid deja el tipo nuevo", async () => {
    const procedures = build();

    await procedures.update({
      input: {
        task_id: T1,
        task_type_id: TYPE_1,
      },
      context: makeContext(),
    });

    const [input] = (
      mocks.updateTask.execute as unknown as { calls: unknown[][] }
    ).calls[0]!;
    expect(input).toMatchObject({
      patch: expect.objectContaining({ typeId: TYPE_1 }) as unknown as object,
    });
  });
});
