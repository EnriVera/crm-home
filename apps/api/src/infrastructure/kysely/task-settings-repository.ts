import type {
  TaskSettingsRepository,
  TaskSettingsRow,
} from "../../domain/ports/task-settings-repository";
import type { Transaction } from "../../domain/ports/transaction";
import { sql } from "kysely";
import type { Database } from "./database";

/**
 * Adapter of the `task_settings` table (migration `014`).
 *
 * The table holds ONE ROW PER USER: `tase_user_id` is the primary key, so
 * "one row per user" is a fact the database enforces and not a convention
 * the code remembers.
 *
 * The row may NOT exist: the backfill `014b` seeded the users that already
 * existed, and a user created afterwards has no row until they create
 * their first task. That is why `ensureForUser` exists: it creates the row
 * with the defaults of the migration (`CRM` and 1) and returns what is
 * there.
 */
export class KyselyTaskSettingsRepository implements TaskSettingsRepository {
  constructor(private readonly db: Database) {}

  /**
   * The row of the user, creating it when it does not exist.
   *
   * The `INSERT ... ON CONFLICT DO NOTHING` is idempotent: a row that
   * already exists keeps the key the user chose (and its counter), which is
   * what the product wants. The row that is created has the defaults of the
   * migration: key `CRM` and counter 1.
   */
  async ensureForUser(params: {
    userId: string;
    trx?: Transaction;
  }): Promise<TaskSettingsRow> {
    const db = this.resolve(params.trx);
    await sql`
      INSERT INTO task_settings (tase_user_id)
      VALUES (${params.userId})
      ON CONFLICT (tase_user_id) DO NOTHING
    `.execute(db);

    const row = await this.readRow(db, params.userId);
    if (!row) {
      // It cannot happen: the row is there or we have just created it. If
      // it did, failing here is better than returning an invented row.
      throw new Error(
        `task_settings: the row of the user ${params.userId} does not exist after creating it`,
      );
    }
    return row;
  }

  /** The row of the user, or `null` when there is none (never created a task). */
  async findForUser(params: {
    userId: string;
    trx?: Transaction;
  }): Promise<TaskSettingsRow | null> {
    const db = this.resolve(params.trx);
    return this.readRow(db, params.userId);
  }

  private async readRow(
    db: Database,
    userId: string,
  ): Promise<TaskSettingsRow | null> {
    const result = await sql<{
      tase_user_id: string;
      tase_task_key: string;
      tase_next_task_number: number;
      tase_estimate_scale: string | null;
      tase_auto_archive_days: number;
    }>`
      SELECT tase_user_id,
             tase_task_key,
             tase_next_task_number,
             tase_estimate_scale,
             tase_auto_archive_days
        FROM task_settings
       WHERE tase_user_id = ${userId}
    `.execute(db);

    const row = result.rows[0];
    if (!row) return null;
    return {
      userId: row.tase_user_id,
      taskKey: row.tase_task_key,
      nextTaskNumber: row.tase_next_task_number,
      estimateScale: row.tase_estimate_scale,
      autoArchiveDays: row.tase_auto_archive_days,
    };
  }

  private resolve(trx?: Transaction): Database {
    return (trx as Database | undefined) ?? this.db;
  }
}
