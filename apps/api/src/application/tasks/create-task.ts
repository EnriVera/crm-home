import type { Clock } from "../../domain/ports/clock";
import type { IdGenerator } from "../../domain/ports/id-generator";
import type { TaskIdentifierAssigner } from "../../domain/ports/task-settings-repository";
import type { TaskRepository } from "../../domain/ports/task-repository";
import type { TaskStateRepository } from "../../domain/ports/task-state-repository";
import type { TransactionManager } from "../../domain/ports/transaction-manager";
import type { TaskRow } from "../../domain/types";
import { KANBAN_DEFAULT_STEP } from "./constants";
import { TaskStateNotFound } from "./errors";

export interface CreateTaskInput {
  userId: string;
  title: string;
  description?: string | null;
  clientId?: string | null;
  /**
   * The type of the task. `null` = the task is created without a type
   * (PRD-v5 §12.1-3: the type is optional, quick capture wins).
   */
  typeId: string | null;
  categoryId?: string | null;
  stateId: string;
  /** The deadline (TIMESTAMPTZ). `null`/undefined = the task has no deadline. */
  dueDate?: Date | null;
  /**
   * The project the task belongs to. `null`/undefined = the task has no
   * project: it takes the key and the counter of the account.
   *
   * A task inside a project takes the key and the counter of the project
   * (`proj_key`, `proj_next_number`).
   */
  projectId?: string | null;
}

export interface CreateTaskDependencies {
  taskRepository: TaskRepository;
  taskStateRepository: TaskStateRepository;
  idGenerator: IdGenerator;
  clock: Clock;
  /**
   * The transaction the number assignment shares with the insert.
   *
   * `S6`: the number is assigned inside the transaction that inserts the
   * task. Both are one unit of work: either both happen, or neither does.
   */
  transactionManager: TransactionManager;
  /**
   * Hands out the number and the identifier of the task.
   *
   * `S6b`: the assignment is atomic within the KEY SPACE (the pair of user
   * and uppercase key) and not within one counter column, because a project
   * may carry the same key as the account and then two counters serve the
   * same space.
   */
  taskIdentifierAssigner: TaskIdentifierAssigner;
}

/**
 * The use case: create a task at the END of the destination column.
 *
 * The order is `appendOrder(column)` (max + KANBAN_DEFAULT_STEP) and, when
 * the column is empty, the first order is `KANBAN_DEFAULT_STEP` (1024).
 *
 * EVERYTHING RUNS IN ONE TRANSACTION (S6): the number and the identifier
 * are assigned in the same transaction that inserts the task. If the insert
 * fails, the number goes back with it: a failed insert does not burn a
 * number, and the same number is never handed out twice.
 */
export class CreateTask {
  constructor(private readonly deps: CreateTaskDependencies) {}

  async execute(input: CreateTaskInput): Promise<TaskRow> {
    return this.deps.transactionManager.run(async (trx) => {
      const state = await this.deps.taskStateRepository.findById(
        input.stateId,
        trx,
      );
      if (!state || state.userId !== input.userId) {
        throw new TaskStateNotFound();
      }

      const column = await this.deps.taskRepository.listByColumn(
        input.userId,
        input.stateId,
        trx,
      );
      const maxOrder = column.reduce(
        (acc, row) => Math.max(acc, row.kanbanOrder),
        0,
      );
      const order =
        column.length === 0
          ? KANBAN_DEFAULT_STEP
          : maxOrder + KANBAN_DEFAULT_STEP;

      // The number and the identifier of the task, inside the transaction
      // of the insert. A task inside a project takes the key and the
      // counter of the project; a task without a project takes the key and
      // the counter of the account.
      const assigned = await this.deps.taskIdentifierAssigner.assign({
        userId: input.userId,
        projectId: input.projectId ?? null,
        trx,
      });

      const now = this.deps.clock.now();
      // A task without a type has no category: the category belongs to a
      // type (`categories.cate_type_id`), so a category without its type is
      // not representable. The category is dropped instead of rejected:
      // quick capture must not fail over a field the user did not choose.
      const typeId = input.typeId ?? null;
      const categoryId = typeId === null ? null : input.categoryId ?? null;
      const row: TaskRow = {
        id: this.deps.idGenerator.generate(),
        userId: input.userId,
        title: input.title,
        description: input.description ?? null,
        clientId: input.clientId ?? null,
        typeId,
        categoryId,
        stateId: input.stateId,
        kanbanOrder: order,
        dueDate: input.dueDate ?? null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        projectId: input.projectId ?? null,
        number: assigned.number,
        identifier: assigned.identifier,
      };

      await this.deps.taskRepository.insert(row, trx);
      return row;
    });
  }
}
