import type {
  TaskSettingsRepository,
  TaskSettingsRow,
} from "../../domain/ports/task-settings-repository";
import type { Transaction } from "../../domain/ports/transaction";
import { sql } from "kysely";
import type { Database } from "./database";

/**
 * Adapter of the `task_settings` table (migración `014`).
 *
 * The table holds ONE ROW PER USER: `tase_user_id` is the primary key, so
 * "one row per user" is a fact the database enforces y no una convención
 * que el código recuerda.
 *
 * La fila puede NO existir: el backfill `014b` sembró los usuarios que ya
 * existían, y un usuario creado después no tiene fila hasta que crea su
 * primera tarea. Por eso `ensureForUser` existe: crea la fila con los
 * defaults de la migración (`CRM` y 1) y devuelve lo que hay.
 */
export class KyselyTaskSettingsRepository implements TaskSettingsRepository {
  constructor(private readonly db: Database) {}

  /**
   * La fila del usuario, creándola si no existe.
   *
   * El `INSERT ... ON CONFLICT DO NOTHING` es idempotente: una fila que ya
   * existe conserva la key que el usuario eligió (y su contador), que es
   * lo que el producto quiere. La fila que se crea tiene los defaults de
   * la migración: key `CRM` y contador 1.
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
      // No puede pasar: la fila está ahí o la acabamos de crear. Si
      // pasara, es mejor fallar acá que devolver una fila inventada.
      throw new Error(
        `task_settings: la fila del usuario ${params.userId} no existe después de crearla`,
      );
    }
    return row;
  }

  /** La fila del usuario, o `null` si no tiene (nunca creó una tarea). */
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
