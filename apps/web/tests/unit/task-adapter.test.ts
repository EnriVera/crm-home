import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The task adapter is the only place of the web app that talks to the API
 * about tasks. These tests check the WIRE it produces for the type: PRD-v5
 * §12.1-3 made `task_type_id` nullable, so
 *
 *   - creating a task without a type sends `task_type_id: null`,
 *   - updating a task with `typeId: null` sends the `null` (that is what
 *     removes the type on the server),
 *   - updating a task WITHOUT the field does not send it at all (that is
 *     what leaves the current type alone).
 */
const { orpcMock } = await vi.hoisted(async () => {
  return {
    orpcMock: {
      callTasks: vi.fn(),
      callCategoriesByType: vi.fn(),
      callConfig: vi.fn(),
    },
  };
});

vi.mock("~/shared/vendor/orpc", () => orpcMock);

import { createTask, updateTask } from "~/infrastructure/task/orpc-task";

const WIRE_TASK = {
  task_id: "01943f20-7c73-7d20-9471-0e4b5f0d3a01",
  task_title: "Quick capture",
  task_description: null,
  task_tast_id: "01943f20-7c73-7d20-9471-0e4b5f0d3a11",
  task_type_id: null,
  task_cate_id: null,
  task_clie_id: null,
  task_kanban_order: 1024,
  task_due_date: null,
  task_created_at: "2026-01-01T00:00:00.000Z",
  task_updated_at: "2026-01-01T00:00:00.000Z",
};

describe("task adapter — the type on the wire", () => {
  beforeEach(() => {
    for (const mock of Object.values(orpcMock)) mock.mockReset();
    orpcMock.callTasks.mockResolvedValue(WIRE_TASK);
  });

  it("creates a task without a type (task_type_id: null)", async () => {
    await createTask({
      title: "Quick capture",
      description: null,
      stateId: "01943f20-7c73-7d20-9471-0e4b5f0d3a11",
      typeId: null,
      categoryId: null,
      clientId: null,
    });

    const [procedure, input] = orpcMock.callTasks.mock.calls[0]!;
    expect(procedure).toBe("create");
    expect(input).toMatchObject({ task_type_id: null });
  });

  it("creates a task WITH a type (task_type_id: the uuid)", async () => {
    await createTask({
      title: "Con tipo",
      description: null,
      stateId: "01943f20-7c73-7d20-9471-0e4b5f0d3a11",
      typeId: "01943f20-7c73-7d20-9471-0e4b5f0d3a21",
      categoryId: null,
      clientId: null,
    });

    const input = orpcMock.callTasks.mock.calls[0]![1] as Record<string, unknown>;
    expect(input.task_type_id).toBe("01943f20-7c73-7d20-9471-0e4b5f0d3a21");
  });

  it("updates a task with typeId: null to REMOVE the type", async () => {
    await updateTask({
      id: "01943f20-7c73-7d20-9471-0e4b5f0d3a01",
      typeId: null,
    });

    const [procedure, input] = orpcMock.callTasks.mock.calls[0]!;
    expect(procedure).toBe("update");
    expect(input).toMatchObject({ task_type_id: null });
  });

  it("updates a task without the type field to LEAVE the type alone", async () => {
    await updateTask({
      id: "01943f20-7c73-7d20-9471-0e4b5f0d3a01",
      title: "Otro título",
    });

    const input = orpcMock.callTasks.mock.calls[0]![1] as Record<string, unknown>;
    expect("task_type_id" in input).toBe(false);
  });
});
