import { sql, type Kysely } from "kysely";

/**
 * Migration `010c_task_type_nullable`: `task.task_type_id` stops being
 * NOT NULL (PRD-v5 §12.1-3: "the contract accepts it as null, the spec
 * said NOT NULL. v5 decision: nullable").
 *
 * The type is a classification, not a requirement, and the contract
 * already accepts a missing type (`createTaskInputSchema`), so the
 * database was the layer that disagreed.
 *
 * The column keeps its name (`task_type_id`, without the table prefix):
 * PRD-v4 §13 documents column names that do not exist and PRD-v5 §12.1-1
 * says the real schema wins, so this migration only drops the NOT NULL.
 * Rows are not touched: every existing task keeps its type.
 *
 * It is idempotent: `ALTER COLUMN ... DROP NOT NULL` on a column that
 * already accepts NULL changes nothing.
 *
 * The `down` restores the NOT NULL. It is destructive, like the `down` of
 * `002_tasks`: the old schema has no way to represent a task without a
 * type, so those rows are deleted before the constraint comes back.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE task ALTER COLUMN task_type_id DROP NOT NULL`.execute(
    db,
  );
}

export async function down(db: Kysely<unknown>): Promise<void> {
  // DESTRUCTIVE: the old schema cannot hold a task without a type.
  await sql`DELETE FROM task WHERE task_type_id IS NULL`.execute(db);
  await sql`ALTER TABLE task ALTER COLUMN task_type_id SET NOT NULL`.execute(
    db,
  );
}
