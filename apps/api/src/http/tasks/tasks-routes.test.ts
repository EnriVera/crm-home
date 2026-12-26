import { describe, expect, test } from "bun:test";
import { ORPCError } from "@orpc/server";

// UUIDs valid for the zod schema `uuidSchema` (RFC 4122 v1-8 format).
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
    // `result` can be a function: the mock answers with what the use case
    // received (so the wire reflects the input).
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

/** A row of the domain task, with the type it is asked for. */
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
  // IMPORTANT: deps.* and mocks.* must share the SAME reference to the mock
  // object, so that mutating `mocks.x.execute = newFn` really affects what
  // the procedure calls.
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
 * The oRPC context of a procedure: the identity comes from the session,
 * not from a header. `userId = null` simulates the request without
 * session.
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

describe("move: wrapping + error mapping", () => {
  let deps: TasksRouteDependencies;
  let mocks: MockUseCases;

  function build() {
    ({ deps, mocks } = buildDeps());
    return createTaskProcedures(deps);
  }

  test("happy path: passes the userId (session) and the input to the use case; returns {ok:true}", async () => {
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

  test("InvalidKanbanOrder of the use case: the domain error goes up to the server", async () => {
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

  test("without session: Unauthorized (the server maps it to 401)", async () => {
    const procedures = build();

    await expect(
      procedures.move({
        input: { task_id: T1, target_state_id: S2 },
        context: makeContext(null),
      }),
    ).rejects.toThrow("Authentication required");
  });
});

describe("get: translate snake_case to camelCase domain", () => {
  let deps: TasksRouteDependencies;
  let mocks: MockUseCases;

  function build() {
    ({ deps, mocks } = buildDeps());
    return createTaskProcedures(deps);
  }

  test("happy path: maps the TaskRow to the wire Task (snake_case)", async () => {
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

  test("TaskNotFound: the domain error goes up to the server", async () => {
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

describe("create: the type is optional (PRD-v5 §12.1-3)", () => {
  let deps: TasksRouteDependencies;
  let mocks: MockUseCases;

  function build() {
    ({ deps, mocks } = buildDeps());
    return createTaskProcedures(deps);
  }

  test("without task_type_id the task is created without a type (not a 400)", async () => {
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

  test("an explicit null task_type_id is the same as not sending it", async () => {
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

  test("with task_type_id the task is created with that type", async () => {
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

  test("missing task_tast_id: INVALID_INPUT 400", async () => {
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

describe("update: the type can be removed (PRD-v5 §12.1-3)", () => {
  let deps: TasksRouteDependencies;
  let mocks: MockUseCases;

  function build() {
    ({ deps, mocks } = buildDeps());
    return createTaskProcedures(deps);
  }

  test("a null task_type_id clears the type (it does not become undefined)", async () => {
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

  test("without task_type_id the type is not touched (undefined)", async () => {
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

  test("a task_type_id with a uuid leaves the new type", async () => {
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
