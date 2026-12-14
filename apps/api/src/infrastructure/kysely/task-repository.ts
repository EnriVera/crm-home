import type { TaskRepository } from "../../domain/ports/task-repository";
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
   * Las tasks del usuario, opcionalmente filtradas por un término de
   * búsqueda.
   *
   * El filtro de búsqueda lo aplica la BASE, no el caso de uso: la columna
   * `task_search` de la migración `014` es un TSVECTOR generado con
   * `to_tsvector('simple', title || ' ' || description)` y tiene su índice
   * GIN `idx_task_search`.
   *
   * La consulta usa la MISMA configuración de texto que la columna ('simple'):
   * si el `to_tsvector` de la columna y el `to_tsquery` de la consulta
   * usaran configuraciones distintas, el índice GIN no serviría y las
   * coincidencias serían incorrectas.
   *
   * `websearch_to_tsquery` (y no `to_tsquery`) porque nunca falla con la
   * entrada de un usuario: acepta comillas y guiones sin lanzar errores de
   * sintaxis.
   *
   * Un término ausente (o vacío) NO filtra: devuelve todas las tasks del
   * usuario.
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
    // Usa el índice idx_task_kanban compuesto (task_user_id, task_tast_id,
    // task_kanban_order) para orden estable.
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
    // `task_type_id` se escribe siempre: `null` cuando la task no tiene
    // tipo (PRD-v5 §12.1-3). Omitir la columna dejaría el DEFAULT de la
    // base, no "sin tipo".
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
        // Campos lineales (migración 014). Los que la fila de dominio no
        // trae se escriben en NULL: la task nace sin ellos, que es lo que
        // hacen las tareas que ya existen en la base.
        task_proj_id: task.projectId ?? null,
        task_number: task.number ?? null,
        task_identifier: task.identifier ?? null,
        // La prioridad es NOT NULL con DEFAULT 0: si la fila no la trae,
        // la omite y la base pone la suya.
        task_priority: task.priority,
        task_estimate: task.estimate ?? null,
        task_parent_id: task.parentId ?? null,
        // La fecha de inicio es una columna DATE: el literal "YYYY-MM-DD"
        // casteado a date (un Date en UTC se correría un día en las zonas
        // horarias negativas).
        task_start_date: task.startDate
          ? sql<Date>`${task.startDate}::date`
          : null,
        task_started_at: task.startedAt ?? null,
        task_completed_at: task.completedAt ?? null,
        task_canceled_at: task.canceledAt ?? null,
        task_archived_at: task.archivedAt ?? null,
        task_billable: task.billable ?? null,
        task_hourly_rate: task.hourlyRate ?? null,
        // `task_search` NO se escribe: es una columna GENERATED y Postgres
        // rechaza cualquier escritura a ella.
      })
      .execute();
  }

  async update(id: string, patch: TaskPatch, trx?: Transaction): Promise<void> {
    const db = this.resolve(trx);
    const set: Partial<{
      task_title: string;
      task_description: string | null;
      task_clie_id: string | null;
      task_type_id: string | null;
      task_cate_id: string | null;
      task_tast_id: string;
      task_due_date: Date | null;
      task_proj_id: string | null;
      task_number: number | null;
      task_identifier: string | null;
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
    // `typeId` acepta `null` explícito (quitar el tipo) y `string` (poner
    // uno nuevo). `undefined` = no tocar el campo.
    if (patch.typeId !== undefined) set.task_type_id = patch.typeId;
    if (patch.categoryId !== undefined) set.task_cate_id = patch.categoryId;
    if (patch.stateId !== undefined) set.task_tast_id = patch.stateId;
    // `dueDate` acepta `null` explícito (quitar el vencimiento) y `Date`
    // (ponerlo). `undefined` = no tocar el campo.
    if (patch.dueDate !== undefined) set.task_due_date = patch.dueDate;
    // Campos lineales (migración 014): `undefined` = no tocar el campo,
    // `null` = vaciarlo.
    if (patch.projectId !== undefined) set.task_proj_id = patch.projectId;
    if (patch.number !== undefined) set.task_number = patch.number;
    if (patch.identifier !== undefined) set.task_identifier = patch.identifier;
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
    // UPDATE atómico: cambia estado y conserva orden (que se persiste
    // en la llamada separada a persistOrders).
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
