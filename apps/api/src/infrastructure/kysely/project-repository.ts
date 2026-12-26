import { sql, type RawBuilder } from "kysely";
import {
  ProjectKeyConflictError,
  type ProjectInsert,
  type ProjectPatch,
  type ProjectRepository,
} from "../../domain/ports/project-repository";
import type { Transaction } from "../../domain/ports/transaction";
import type { ProjectRow } from "../../domain/types";
import type { Database } from "./database";
import { mapProjectRow, type ProjectDbRow } from "./_mappers";

/** SQLSTATE of a unique violation in Postgres. */
const UNIQUE_VIOLATION = "23505";

/**
 * Adapter kysely de `ProjectRepository` (the table `project`, PRD-v5 §12.2).
 *
 * Every query filters by `proj_user_id` (multi-tenant isolation) and by
 * `proj_deleted_at IS NULL` (soft delete), so a project of another user or
 * a deleted one simply does not exist for the adapter.
 *
 * The money travels as a string: the column is NUMERIC(19,4) and pg returns
 * it as a string, never as a number.
 */
export class KyselyProjectRepository implements ProjectRepository {
  constructor(private readonly db: Database) {}

  async list(params: {
    userId: string;
    search: string;
    status?: ProjectRow["status"];
  }): Promise<ProjectRow[]> {
    let query = this.db
      .selectFrom("project")
      .selectAll()
      .where("proj_user_id", "=", params.userId)
      .where("proj_deleted_at", "is", null);

    if (params.status) {
      query = query.where("proj_status", "=", params.status);
    }

    const search = params.search.trim();
    if (search.length > 0) {
      // The key is searchable too: it is the prefix of the task identifiers,
      // and that is how a user looks a project up.
      query = query.where((eb) =>
        eb.or([
          eb("proj_name", "ilike", `%${search}%`),
          eb("proj_key", "ilike", `%${search}%`),
        ]),
      );
    }

    const rows = await query
      .orderBy("proj_order", "asc")
      .orderBy("proj_name", "asc")
      .execute();
    return rows.map((row) => mapProjectRow(row as ProjectDbRow));
  }

  async findById(params: {
    userId: string;
    projectId: string;
  }): Promise<ProjectRow | null> {
    const row = await this.db
      .selectFrom("project")
      .selectAll()
      .where("proj_user_id", "=", params.userId)
      .where("proj_id", "=", params.projectId)
      .where("proj_deleted_at", "is", null)
      .executeTakeFirst();
    return row ? mapProjectRow(row as ProjectDbRow) : null;
  }

  async findByKey(params: {
    userId: string;
    key: string;
  }): Promise<ProjectRow | null> {
    const row = await this.db
      .selectFrom("project")
      .selectAll()
      .where("proj_user_id", "=", params.userId)
      .where("proj_key", "=", params.key)
      .where("proj_deleted_at", "is", null)
      .executeTakeFirst();
    return row ? mapProjectRow(row as ProjectDbRow) : null;
  }

  async nextOrder(params: { userId: string }): Promise<number> {
    const result = await sql<{ next_order: string }>`
      SELECT (COALESCE(MAX(proj_order), -1) + 1)::text AS next_order
        FROM project
       WHERE proj_user_id = ${params.userId}
         AND proj_deleted_at IS NULL
    `.execute(this.db);
    return Number(result.rows[0]?.next_order ?? 0);
  }

  async insert(params: ProjectInsert): Promise<ProjectRow> {
    try {
      const row = await this.db
        .insertInto("project")
        .values({
          proj_id: sql<string>`gen_random_uuid()`,
          proj_user_id: params.userId,
          proj_name: params.name,
          proj_key: params.key,
          proj_description: params.description,
          proj_clie_id: params.clientId,
          proj_status: params.status,
          proj_start_date: sql<Date>`${params.startDate}::date`,
          proj_target_date: sql<Date>`${params.targetDate}::date`,
          proj_color: params.color,
          proj_icon: params.icon,
          proj_hourly_rate: params.hourlyRate,
          proj_order: params.order,
          proj_updated_at: new Date(),
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      return mapProjectRow(row as ProjectDbRow);
    } catch (error) {
      // The unique index `uq_project_user_key` refuses a key that is taken:
      // two concurrent creates of the same key land here.
      if (isUniqueViolation(error)) {
        throw new ProjectKeyConflictError();
      }
      throw error;
    }
  }

  async update(
    params: {
      userId: string;
      projectId: string;
    } & ProjectPatch,
  ): Promise<ProjectRow> {
    const setValues: Partial<{
      proj_name: string;
      proj_description: string | null;
      proj_clie_id: string | null;
      proj_status: string;
      proj_start_date: Date | RawBuilder<Date>;
      proj_target_date: Date | RawBuilder<Date>;
      proj_color: string | null;
      proj_icon: string | null;
      proj_hourly_rate: string | null;
      proj_updated_at: Date;
    }> = {};

    if (params.name !== undefined) setValues.proj_name = params.name;
    if (params.description !== undefined)
      setValues.proj_description = params.description;
    if (params.clientId !== undefined) setValues.proj_clie_id = params.clientId;
    if (params.status !== undefined) setValues.proj_status = params.status;
    if (params.startDate !== undefined)
      setValues.proj_start_date = sql<Date>`${params.startDate}::date`;
    if (params.targetDate !== undefined)
      setValues.proj_target_date = sql<Date>`${params.targetDate}::date`;
    if (params.color !== undefined) setValues.proj_color = params.color;
    if (params.icon !== undefined) setValues.proj_icon = params.icon;
    if (params.hourlyRate !== undefined)
      setValues.proj_hourly_rate = params.hourlyRate;
    setValues.proj_updated_at = new Date();

    const row = await this.db
      .updateTable("project")
      .set(setValues)
      .where("proj_user_id", "=", params.userId)
      .where("proj_id", "=", params.projectId)
      .where("proj_deleted_at", "is", null)
      .returningAll()
      .executeTakeFirstOrThrow();
    return mapProjectRow(row as ProjectDbRow);
  }

  async softDelete(params: {
    userId: string;
    projectId: string;
  }): Promise<ProjectRow> {
    const row = await this.db
      .updateTable("project")
      .set({ proj_deleted_at: new Date() })
      .where("proj_user_id", "=", params.userId)
      .where("proj_id", "=", params.projectId)
      .where("proj_deleted_at", "is", null)
      .returningAll()
      .executeTakeFirstOrThrow();
    return mapProjectRow(row as ProjectDbRow);
  }

  async setOrder(params: {
    userId: string;
    projectId: string;
    order: number;
    trx?: Transaction;
  }): Promise<ProjectRow> {
    const db = this.resolve(params.trx);
    const row = await db
      .updateTable("project")
      .set({ proj_order: params.order, proj_updated_at: new Date() })
      .where("proj_user_id", "=", params.userId)
      .where("proj_id", "=", params.projectId)
      .where("proj_deleted_at", "is", null)
      .returningAll()
      .executeTakeFirstOrThrow();
    return mapProjectRow(row as ProjectDbRow);
  }

  private resolve(trx?: Transaction): Database {
    return (trx as Database | undefined) ?? this.db;
  }
}

/** Whether the driver refused the write because of a unique index. */
function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === UNIQUE_VIOLATION
  );
}
