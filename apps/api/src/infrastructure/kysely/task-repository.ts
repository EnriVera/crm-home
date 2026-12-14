import type { TaskRepository } from "../../domain/ports/task-repository";
import { TaskIdentifierImmutableError } from "../../domain/ports/task-settings-repository";
import type { Transaction } from "../../domain/ports/transaction";
import type {
  MoveTaskParams,
  TaskPatch,
  TaskRow,
} from "../../domain/types";
import { sql, type RawBuilder } from "kysely";
import type { Database } from "./database";
import { mapTaskRow, type TaskDbRow } from "./_mappers";

export class KyselyTaskRepository implements TaskRepository {
  constructor(private readonly db: Database) {}

  async findById(id: string, trx?: Transaction): Promise<TaskRow | undefined> {
    const db = this.resolve(trx);
    const row = await db
      .selectFrom("task")
      .selectAll()
      .where("task_id", "=", id)
      .executeTakeFirst();
    return row ? mapTaskRow(row as TaskDbRow) : undefined;
  }

  /**
   * The tasks of the user, optionally filtered by a search term.
   *
   * The database applies the filter, not the use case: the column
   * `task_search` of the migration `014` is a TSVECTOR generated with
   * `to_tsvector('simple', title || ' ' || description)` and it has its
   * GIN index `idx_task_search`.
   *
   * The query uses the SAME text configuration as the column (`simple`): if
   * the `to_tsvector` of the column and the `to_tsquery` of the query used
   * different configurations, the GIN index would not serve and the matches
   * would be wrong.
   *
   * `websearch_to_tsquery` (and not `to_tsquery`) because it never fails
   * with the input of a user: it accepts quotes and dashes without raising
   * a syntax error.
   *
   * A missing term (or an empty one) does NOT filter: it returns every
   * task of the user.
   */
  async listByUser(
    userId: string,
    trx?: Transaction,
    search?: string,
  ): Promise<TaskRow[]> {
    const db = this.resolve(trx);
    const term = search?.trim();
    let query = db
      .selectFrom("task")
      .selectAll()
      .where("task_user_id", "=", userId)
      .where("task_deleted_at", "is", null);

    if (term) {
      query = query.where(
        sql<boolean>`task_search @@ websearch_to_tsquery('simple', ${term})`,
      );
    }

    const rows = await query.orderBy("task_kanban_order", "asc").execute();
    return rows.map((row) => mapTaskRow(row as TaskDbRow));
  }

  async listByColumn(
    userId: string,
    stateId: string,
    trx?: Transaction,
  ): Promise<TaskRow[]> {
    const db = this.resolve(trx);
    // Uses the composite index idx_task_kanban (task_user_id, task_tast_id,
    // task_kanban_order) for a stable order.
    const rows = await db
      .selectFrom("task")
      .selectAll()
      .where("task_user_id", "=", userId)
      .where("task_tast_id", "=", stateId)
      .where("task_deleted_at", "is", null)
      .orderBy("task_kanban_order", "asc")
      .execute();
    return rows.map((row) => mapTaskRow(row as TaskDbRow));
  }

  async insert(task: TaskRow, trx?: Transaction): Promise<void> {
    const db = this.resolve(trx);
    // `task_type_id` is always written: `null` when the task has no type
    // (PRD-v5 §12.1-3). Leaving the column out would leave the DEFAULT of
    // the database, not "no type".
    await db
      .insertInto("task")
      .values({
        task_id: task.id,
        task_user_id: task.userId,
        task_title: task.title,
        task_description: task.description,
        task_clie_id: task.clientId,
        task_type_id: task.typeId,
        task_cate_id: task.categoryId,
        task_tast_id: task.stateId,
        task_kanban_order: task.kanbanOrder,
        task_due_date: task.dueDate,
        task_created_at: task.createdAt,
        task_updated_at: task.updatedAt,
        // The linear fields (migration 014). The ones the domain row does
        // not bring are written as NULL: the task is born without them,
        // which is what the tasks that already exist in the database do.
        task_proj_id: task.projectId ?? null,
        task_number: task.number ?? null,
        task_identifier: task.identifier ?? null,
        // The priority is NOT NULL with DEFAULT 0: when the row does not
        // bring it, it is left out and the database puts its own.
        task_priority: task.priority,
        task_estimate: task.estimate ?? null,
        task_parent_id: task.parentId ?? null,
        // The start date is a DATE column: the literal "YYYY-MM-DD" cast
        // to date (a Date in UTC would move a day in the negative time
        // zones).
        task_start_date: task.startDate
          ? sql<Date>`${task.startDate}::date`
          : null,
        task_started_at: task.startedAt ?? null,
        task_completed_at: task.completedAt ?? null,
        task_canceled_at: task.canceledAt ?? null,
        task_archived_at: task.archivedAt ?? null,
        task_billable: task.billable ?? null,
        task_hourly_rate: task.hourlyRate ?? null,
        // `task_search` is NOT written: it is a GENERATED column and
        // Postgres rejects any write to it.
      })
      .execute();
  }

  async update(id: string, patch: TaskPatch, trx?: Transaction): Promise<void> {
    const db = this.resolve(trx);
    // The identifier and the number are ASSIGNED: the task receives them
    // when it is created and they are never edited. A patch that carries
    // them is refused, and the refusal is loud: a lowercase identifier
    // would be a second identifier of the same user (the unique index is
    // case sensitive) and a number next to another identifier would break
    // the pair that the used-number net reads.
    if (patch.identifier !== undefined || patch.number !== undefined) {
      throw new TaskIdentifierImmutableError();
    }
    const set: Partial<{
      task_title: string;
      task_description: string | null;
      task_clie_id: string | null;
      task_type_id: string | null;
      task_cate_id: string | null;
      task_tast_id: string;
      task_due_date: Date | null;
      task_proj_id: string | null;
      task_priority: number;
      task_estimate: string | null;
      task_parent_id: string | null;
      task_start_date: Date | RawBuilder<Date> | null;
      task_started_at: Date | null;
      task_completed_at: Date | null;
      task_canceled_at: Date | null;
      task_archived_at: Date | null;
      task_billable: boolean | null;
      task_hourly_rate: string | null;
    }> = {};
    if (patch.title !== undefined) set.task_title = patch.title;
    if (patch.description !== undefined)
      set.task_description = patch.description;
    if (patch.clientId !== undefined) set.task_clie_id = patch.clientId;
    // `typeId` accepts an explicit `null` (remove the type) and a `string`
    // (set a new one). `undefined` = do not touch the field.
    if (patch.typeId !== undefined) set.task_type_id = patch.typeId;
    if (patch.categoryId !== undefined) set.task_cate_id = patch.categoryId;
    if (patch.stateId !== undefined) set.task_tast_id = patch.stateId;
    // `dueDate` accepts an explicit `null` (remove the due date) and a
    // `Date` (set it). `undefined` = do not touch the field.
    if (patch.dueDate !== undefined) set.task_due_date = patch.dueDate;
    // The linear fields (migration 014): `undefined` = do not touch the
    // field, `null` = empty it.
    if (patch.projectId !== undefined) set.task_proj_id = patch.projectId;
    if (patch.priority !== undefined) set.task_priority = patch.priority;
    if (patch.estimate !== undefined) set.task_estimate = patch.estimate;
    if (patch.parentId !== undefined) set.task_parent_id = patch.parentId;
    if (patch.startDate !== undefined) {
      set.task_start_date = patch.startDate
        ? sql<Date>`${patch.startDate}::date`
        : null;
    }
    if (patch.startedAt !== undefined) set.task_started_at = patch.startedAt;
    if (patch.completedAt !== undefined)
      set.task_completed_at = patch.completedAt;
    if (patch.canceledAt !== undefined) set.task_canceled_at = patch.canceledAt;
    if (patch.archivedAt !== undefined) set.task_archived_at = patch.archivedAt;
    if (patch.billable !== undefined) set.task_billable = patch.billable;
    if (patch.hourlyRate !== undefined) set.task_hourly_rate = patch.hourlyRate;
    if (Object.keys(set).length === 0) return;
    await db.updateTable("task").set(set).where("task_id", "=", id).execute();
  }

  async softDelete(id: string, trx?: Transaction): Promise<void> {
    const db = this.resolve(trx);
    await db
      .updateTable("task")
      .set({ task_deleted_at: new Date() })
      .where("task_id", "=", id)
      .execute();
  }

  async moveTask(params: MoveTaskParams, trx?: Transaction): Promise<void> {
    const db = this.resolve(trx);
    // Atomic UPDATE: it changes the state and keeps the order (which is
    // persisted in the separate call to persistOrders).
    await db
      .updateTable("task")
      .set({ task_tast_id: params.targetStateId })
      .where("task_id", "=", params.taskId)
      .execute();
  }

  async rebalanceColumn(rows: TaskRow[], trx?: Transaction): Promise<void> {
    const db = this.resolve(trx);
    for (const row of rows) {
      await db
        .updateTable("task")
        .set({ task_kanban_order: row.kanbanOrder })
        .where("task_id", "=", row.id)
        .execute();
    }
  }

  async persistOrders(
    rows: Array<{ id: string; order: number }>,
    trx?: Transaction,
  ): Promise<void> {
    const db = this.resolve(trx);
    for (const { id, order } of rows) {
      await db
        .updateTable("task")
        .set({ task_kanban_order: order })
        .where("task_id", "=", id)
        .execute();
    }
  }

  private resolve(trx?: Transaction): Database {
    return (trx as Database | undefined) ?? this.db;
  }
}
