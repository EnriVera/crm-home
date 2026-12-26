import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql, type Kysely, type Transaction } from "kysely";
import { cleanupAuthTables, cleanupTasksTables } from "./test-cleanup";
import { describeIntegration, openTestDatabase } from "./test-db.helper";
import type { Database } from "./database";
import { down, up } from "./migrations/014_task_linear_fields";

/**
 * Migration `014_task_linear_fields`: the linear fields of a task
 * (PRD-v5 §12.2 and §12.3).
 *
 * What is asserted here is the schema the conventions of THIS repository
 * demand, because the PRD wrote it with the conventions of another one:
 *
 * - every column carries the prefix of its table, the timestamps included
 *   (`task_started_at`, not `started_at`);
 * - the money is NUMERIC(19,4) and not the NUMERIC(12,2) of the PRD
 *   (`task_hourly_rate`), while the estimate keeps NUMERIC(6,2) because it
 *   counts hours and not money;
 * - the identifier is unique per user, so two tasks of one user can never
 *   share it.
 */

/** The internal signal to abort a transaction: Kysely rolls back when the callback throws. */
class RollbackTransaction extends Error {}

const CATEGORIES = [
  "backlog",
  "unstarted",
  "started",
  "completed",
  "canceled",
] as const;

interface ColumnInfo {
  column_name: string;
  data_type: string;
  is_nullable: string;
  column_default: string | null;
  numeric_precision: number | null;
  numeric_scale: number | null;
  is_generated: string;
  generation_expression: string | null;
}

interface ForeignKey {
  column_name: string;
  foreign_table_name: string;
  foreign_column_name: string;
}

describeIntegration("migration 014: task linear fields (integration)", () => {
  let db: Database;
  let unknownDb: Kysely<unknown>;

  beforeAll(async () => {
    db = await openTestDatabase();
    unknownDb = db as unknown as Kysely<unknown>;
    // The migration is idempotent, so applying it here does not depend on
    // the ledger: another suite can recreate the table `task` (the 002 does)
    // and the columns of this migration go with it.
    await up(unknownDb);
  });

  afterAll(async () => {
    if (!db) return;
    // The settings row points at the user: it has to go before the users.
    await sql`DELETE FROM task_settings`.execute(unknownDb);
    await cleanupTasksTables(db);
    await cleanupAuthTables(db);
    await db.destroy();
  });

  async function columnsOf(table: string): Promise<Map<string, ColumnInfo>> {
    const result = await sql<ColumnInfo>`
      SELECT column_name, data_type, is_nullable, column_default,
             numeric_precision, numeric_scale, is_generated, generation_expression
        FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = ${table}
    `.execute(unknownDb);
    return new Map(result.rows.map((row) => [row.column_name, row]));
  }

  async function foreignKeysOf(table: string): Promise<ForeignKey[]> {
    const result = await sql<ForeignKey>`
      SELECT kcu.column_name,
             ccu.table_name AS foreign_table_name,
             ccu.column_name AS foreign_column_name
        FROM information_schema.table_constraints AS tc
        JOIN information_schema.key_column_usage AS kcu
          ON kcu.constraint_name = tc.constraint_name
         AND kcu.constraint_schema = tc.constraint_schema
        JOIN information_schema.constraint_column_usage AS ccu
          ON ccu.constraint_name = tc.constraint_name
         AND ccu.constraint_schema = tc.constraint_schema
       WHERE tc.constraint_type = 'FOREIGN KEY'
         AND tc.table_schema = 'public'
         AND tc.table_name = ${table}
    `.execute(unknownDb);
    return result.rows;
  }

  async function indexDefinitions(): Promise<Map<string, string>> {
    const result = await sql<{ indexname: string; indexdef: string }>`
      SELECT indexname, indexdef FROM pg_indexes
       WHERE schemaname = 'public'
    `.execute(unknownDb);
    return new Map(result.rows.map((row) => [row.indexname, row.indexdef]));
  }

  async function seedUser(tag: string): Promise<string> {
    const userId = crypto.randomUUID();
    await sql`INSERT INTO "user" (user_id, user_email, user_name)
              VALUES (${userId}, ${`m014-${tag}-${crypto.randomUUID()}@example.com`}, 'M014')`.execute(
      unknownDb,
    );
    return userId;
  }

  async function seedState(
    userId: string,
    name: string,
    order: number,
  ): Promise<string> {
    const stateId = crypto.randomUUID();
    await sql`INSERT INTO task_state (tast_id, tast_user_id, tast_name, tast_order)
              VALUES (${stateId}, ${userId}, ${name}, ${order})`.execute(unknownDb);
    return stateId;
  }

  async function seedTask(
    userId: string,
    stateId: string,
    title: string,
    description: string | null,
    identifier: string | null = null,
  ): Promise<string> {
    const taskId = crypto.randomUUID();
    await sql`INSERT INTO task (task_id, task_user_id, task_title, task_description, task_tast_id, task_identifier)
              VALUES (${taskId}, ${userId}, ${title}, ${description}, ${stateId}, ${identifier})`.execute(
      unknownDb,
    );
    return taskId;
  }

  /**
   * Runs the callback in a transaction that is ABORTED (rollback).
   *
   * The schema of the test database is shared by the whole suite: a `down`
   * that escapes the transaction would leave the other suites without the
   * columns of this migration.
   */
  async function inRolledBackTransaction(
    fn: (trx: Transaction<unknown>) => Promise<void>,
  ): Promise<void> {
    try {
      await db.transaction().execute(async (trx) => {
        await fn(trx as unknown as Transaction<unknown>);
        throw new RollbackTransaction();
      });
    } catch (error) {
      if (error instanceof RollbackTransaction) return;
      throw error;
    }
  }

  test("`task` gains every column of the linear fields with the expected type and nullability", async () => {
    const columns = await columnsOf("task");

    expect(columns.get("task_proj_id")?.data_type).toBe("uuid");
    expect(columns.get("task_proj_id")?.is_nullable).toBe("YES");

    expect(columns.get("task_number")?.data_type).toBe("integer");
    expect(columns.get("task_number")?.is_nullable).toBe("YES");

    expect(columns.get("task_identifier")?.data_type).toBe("text");
    expect(columns.get("task_identifier")?.is_nullable).toBe("YES");

    expect(columns.get("task_priority")?.data_type).toBe("smallint");
    expect(columns.get("task_priority")?.is_nullable).toBe("NO");
    expect(columns.get("task_priority")?.column_default).toBe("0");

    // Hours, not money: NUMERIC(6,2).
    expect(columns.get("task_estimate")?.data_type).toBe("numeric");
    expect(columns.get("task_estimate")?.numeric_precision).toBe(6);
    expect(columns.get("task_estimate")?.numeric_scale).toBe(2);
    expect(columns.get("task_estimate")?.is_nullable).toBe("YES");

    expect(columns.get("task_parent_id")?.data_type).toBe("uuid");
    expect(columns.get("task_parent_id")?.is_nullable).toBe("YES");

    expect(columns.get("task_start_date")?.data_type).toBe("date");
    expect(columns.get("task_start_date")?.is_nullable).toBe("YES");

    for (const column of [
      "task_started_at",
      "task_completed_at",
      "task_canceled_at",
      "task_archived_at",
    ]) {
      expect(columns.get(column)?.data_type).toBe("timestamp with time zone");
      expect(columns.get(column)?.is_nullable).toBe("YES");
    }

    expect(columns.get("task_billable")?.data_type).toBe("boolean");
    expect(columns.get("task_billable")?.is_nullable).toBe("YES");

    // Money: NUMERIC(19,4) like every other amount of the repository.
    expect(columns.get("task_hourly_rate")?.data_type).toBe("numeric");
    expect(columns.get("task_hourly_rate")?.numeric_precision).toBe(19);
    expect(columns.get("task_hourly_rate")?.numeric_scale).toBe(4);
    expect(columns.get("task_hourly_rate")?.is_nullable).toBe("YES");
  });

  test("`task_search` is a generated column over the title and the description", async () => {
    const columns = await columnsOf("task");

    expect(columns.get("task_search")?.data_type).toBe("tsvector");
    expect(columns.get("task_search")?.is_generated).toBe("ALWAYS");

    const expression = columns.get("task_search")?.generation_expression ?? "";
    expect(expression).toContain("to_tsvector");
    expect(expression).toContain("task_title");
    expect(expression).toContain("task_description");
  });

  test("`task_proj_id` and `task_parent_id` are foreign keys", async () => {
    const foreignKeys = await foreignKeysOf("task");

    expect(foreignKeys).toContainEqual({
      column_name: "task_proj_id",
      foreign_table_name: "project",
      foreign_column_name: "proj_id",
    });
    expect(foreignKeys).toContainEqual({
      column_name: "task_parent_id",
      foreign_table_name: "task",
      foreign_column_name: "task_id",
    });
  });

  test("`task_state` gains `tast_category`, NOT NULL, with the five values", async () => {
    const columns = await columnsOf("task_state");

    expect(columns.get("tast_category")?.data_type).toBe("text");
    expect(columns.get("tast_category")?.is_nullable).toBe("NO");
    // Postgres renders the default with its cast: `'unstarted'::text`.
    expect(columns.get("tast_category")?.column_default).toContain("'unstarted'");
  });

  test("the five categories are accepted and a sixth one is rejected", async () => {
    const userId = await seedUser("categories");
    const stateId = crypto.randomUUID();

    for (const category of CATEGORIES) {
      await sql`INSERT INTO task_state (tast_id, tast_user_id, tast_name, tast_order, tast_category)
                VALUES (${crypto.randomUUID()}, ${userId}, ${`Estado ${category}`}, ${900 + CATEGORIES.indexOf(category)}, ${category})`.execute(
        unknownDb,
      );
    }

    const before = await sql<{ count: string }>`
      SELECT count(*)::text AS count FROM task_state WHERE tast_user_id = ${userId}
    `.execute(unknownDb);
    expect(Number(before.rows[0]?.count)).toBe(CATEGORIES.length);

    await expect(
      sql`INSERT INTO task_state (tast_id, tast_user_id, tast_name, tast_order, tast_category)
            VALUES (${stateId}, ${userId}, 'Estado inválido', 950, 'done')`.execute(
        unknownDb,
      ),
    ).rejects.toThrow(/tast_category/);

    const after = await sql<{ count: string }>`
      SELECT count(*)::text AS count FROM task_state WHERE tast_user_id = ${userId}
    `.execute(unknownDb);
    expect(Number(after.rows[0]?.count)).toBe(CATEGORIES.length);
  });

  test("no existing row is left NULL: the states of the user are categorized by their order", async () => {
    await inRolledBackTransaction(async (trx) => {
      // The rows have to exist BEFORE the migration to be backfilled.
      await down(trx);

      const userId = crypto.randomUUID();
      await sql`INSERT INTO "user" (user_id, user_email, user_name)
                VALUES (${userId}, ${`m014-backfill-${crypto.randomUUID()}@example.com`}, 'M014')`.execute(
        trx,
      );
      await sql`INSERT INTO task_state (tast_id, tast_user_id, tast_name, tast_order)
                VALUES (${crypto.randomUUID()}, ${userId}, 'Pendiente', 1),
                       (${crypto.randomUUID()}, ${userId}, 'En progreso', 2),
                       (${crypto.randomUUID()}, ${userId}, 'Completado', 3),
                       (${crypto.randomUUID()}, ${userId}, 'Otro', 4)`.execute(trx);

      await up(trx);

      const rows = await sql<{ tast_name: string; tast_category: string | null }>`
        SELECT tast_name, tast_category FROM task_state
         WHERE tast_user_id = ${userId} ORDER BY tast_order
      `.execute(trx);

      expect(rows.rows.map((row) => row.tast_category)).toEqual([
        "unstarted",
        "started",
        "completed",
        "backlog",
      ]);

      const nulls = await sql<{ count: string }>`
        SELECT count(*)::text AS count FROM task_state WHERE tast_category IS NULL
      `.execute(trx);
      expect(Number(nulls.rows[0]?.count)).toBe(0);
    });
  });

  test("the table `task_settings` holds one row per user", async () => {
    const columns = await columnsOf("task_settings");

    expect(columns.get("tase_user_id")?.data_type).toBe("uuid");
    expect(columns.get("tase_user_id")?.is_nullable).toBe("NO");
    expect(columns.get("tase_task_key")?.data_type).toBe("text");
    expect(columns.get("tase_task_key")?.column_default).toContain("'CRM'");
    expect(columns.get("tase_next_task_number")?.data_type).toBe("integer");
    expect(columns.get("tase_next_task_number")?.column_default).toContain("1");
    expect(columns.get("tase_estimate_scale")?.data_type).toBe("text");
    expect(columns.get("tase_estimate_scale")?.column_default).toBeNull();
    expect(columns.get("tase_auto_archive_days")?.data_type).toBe("integer");
    expect(columns.get("tase_auto_archive_days")?.column_default).toContain("30");

    const foreignKeys = await foreignKeysOf("task_settings");
    expect(foreignKeys).toContainEqual({
      column_name: "tase_user_id",
      foreign_table_name: "user",
      foreign_column_name: "user_id",
    });

    const userId = await seedUser("settings");
    await sql`INSERT INTO task_settings (tase_user_id)
              VALUES (${userId})`.execute(unknownDb);

    const stored = await sql<{
      tase_task_key: string;
      tase_next_task_number: number;
      tase_estimate_scale: string | null;
      tase_auto_archive_days: number;
    }>`
      SELECT tase_task_key, tase_next_task_number, tase_estimate_scale, tase_auto_archive_days
        FROM task_settings WHERE tase_user_id = ${userId}
    `.execute(unknownDb);

    expect(stored.rows[0]?.tase_task_key).toBe("CRM");
    expect(stored.rows[0]?.tase_next_task_number).toBe(1);
    expect(stored.rows[0]?.tase_estimate_scale).toBeNull();
    expect(stored.rows[0]?.tase_auto_archive_days).toBe(30);

    // The primary key is what makes "one row per user" a fact of the database.
    await expect(
      sql`INSERT INTO task_settings (tase_user_id) VALUES (${userId})`.execute(
        unknownDb,
      ),
    ).rejects.toThrow(/task_settings/);
  });

  test("two tasks of one user cannot share an identifier", async () => {
    const userId = await seedUser("identifier");
    const stateId = await seedState(userId, "Pendiente", 1);

    await seedTask(userId, stateId, "Primera", null, "CRM-1");

    await expect(
      seedTask(userId, stateId, "Duplicada", null, "CRM-1"),
    ).rejects.toThrow(/task/);

    // The same identifier of ANOTHER user is a different task.
    const otherUserId = await seedUser("identifier-other");
    const otherStateId = await seedState(otherUserId, "Pendiente", 1);
    await seedTask(otherUserId, otherStateId, "De otro usuario", null, "CRM-1");
  });

  test("`task_search` is populated from the title and the description", async () => {
    const userId = await seedUser("search");
    const stateId = await seedState(userId, "Pendiente", 1);
    const taskId = await seedTask(
      userId,
      stateId,
      "Design the invoice",
      "billing flow of the month",
    );

    const stored = await sql<{ task_search: string }>`
      SELECT task_search::text AS task_search FROM task WHERE task_id = ${taskId}
    `.execute(unknownDb);

    const search = stored.rows[0]?.task_search ?? "";
    expect(search).toContain("design");
    expect(search).toContain("invoice");
    expect(search).toContain("billing");
    expect(search).toContain("flow");
  });

  test("`task_search` is populated when the task has no description", async () => {
    const userId = await seedUser("search-empty");
    const stateId = await seedState(userId, "Pendiente", 1);
    const taskId = await seedTask(userId, stateId, "Only a title", null);

    const stored = await sql<{ task_search: string }>`
      SELECT task_search::text AS task_search FROM task WHERE task_id = ${taskId}
    `.execute(unknownDb);

    expect(stored.rows[0]?.task_search ?? "").toContain("only");
  });

  test("the GIN index on `task_search` exists and `idx_task_kanban` is kept", async () => {
    const indexes = await indexDefinitions();

    expect(indexes.get("idx_task_search") ?? "").toContain("USING gin");
    expect(indexes.get("idx_task_search") ?? "").toContain("task_search");
    expect(indexes.get("idx_task_kanban") ?? "").toContain("task_user_id");
    expect(indexes.get("idx_task_kanban") ?? "").toContain("task_tast_id");
    expect(indexes.get("idx_task_kanban") ?? "").toContain("task_kanban_order");
  });

  test("`up` is idempotent", async () => {
    const userId = await seedUser("idempotent");
    const stateId = await seedState(userId, "Pendiente", 1);
    const taskId = await seedTask(userId, stateId, "Sobrevive", "al segundo up", "CRM-7");

    await up(unknownDb);
    await up(unknownDb);

    const columns = await columnsOf("task");
    expect(columns.has("task_search")).toBe(true);
    expect(columns.get("task_priority")?.column_default).toBe("0");

    const stored = await sql<{ count: string; task_priority: number }>`
      SELECT count(*)::text AS count, max(task_priority)::int AS task_priority
        FROM task WHERE task_id = ${taskId}
    `.execute(unknownDb);
    expect(Number(stored.rows[0]?.count)).toBe(1);
    expect(stored.rows[0]?.task_priority).toBe(0);
  });

  test("`up` then `down` then `up` leaves a working schema with the rows present", async () => {
    await inRolledBackTransaction(async (trx) => {
      const userId = crypto.randomUUID();
      await sql`INSERT INTO "user" (user_id, user_email, user_name)
                VALUES (${userId}, ${`m014-roundtrip-${crypto.randomUUID()}@example.com`}, 'M014')`.execute(
        trx,
      );
      const stateId = crypto.randomUUID();
      await sql`INSERT INTO task_state (tast_id, tast_user_id, tast_name, tast_order)
                VALUES (${stateId}, ${userId}, 'Pendiente', 1)`.execute(trx);
      const taskId = crypto.randomUUID();
      await sql`INSERT INTO task (task_id, task_user_id, task_title, task_description, task_tast_id)
                VALUES (${taskId}, ${userId}, 'Tarea que sobrevive', 'texto', ${stateId})`.execute(
        trx,
      );

      await down(trx);

      const afterDown = await sql<{ column_name: string }>`
        SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'task' AND column_name = 'task_search'
      `.execute(trx);
      expect(afterDown.rows).toHaveLength(0);

      // The `down` is idempotent too: a second one changes nothing.
      await down(trx);

      const tablesAfterDown = await sql<{ table_name: string }>`
        SELECT table_name FROM information_schema.tables
         WHERE table_schema = 'public' AND table_name = 'task_settings'
      `.execute(trx);
      expect(tablesAfterDown.rows).toHaveLength(0);

      await up(trx);

      const columns = await sql<{ column_name: string }>`
        SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'task'
           AND column_name IN ('task_search', 'task_identifier', 'task_priority')
      `.execute(trx);
      expect(columns.rows).toHaveLength(3);

      const tables = await sql<{ table_name: string }>`
        SELECT table_name FROM information_schema.tables
         WHERE table_schema = 'public' AND table_name = 'task_settings'
      `.execute(trx);
      expect(tables.rows).toHaveLength(1);

      // The rows are still there, with the data they had.
      const tasks = await sql<{ task_title: string; task_description: string | null }>`
        SELECT task_title, task_description FROM task WHERE task_id = ${taskId}
      `.execute(trx);
      expect(tasks.rows[0]?.task_title).toBe("Tarea que sobrevive");
      expect(tasks.rows[0]?.task_description).toBe("texto");

      // And the schema works again: the new fields are accepted.
      const newTaskId = crypto.randomUUID();
      await sql`INSERT INTO task (task_id, task_user_id, task_title, task_tast_id, task_identifier, task_priority)
                VALUES (${newTaskId}, ${userId}, 'Después del ciclo', ${stateId}, 'CRM-2', 3)`.execute(
        trx,
      );
      const newTask = await sql<{ task_identifier: string; task_priority: number }>`
        SELECT task_identifier, task_priority FROM task WHERE task_id = ${newTaskId}
      `.execute(trx);
      expect(newTask.rows[0]?.task_identifier).toBe("CRM-2");
      expect(newTask.rows[0]?.task_priority).toBe(3);
    });
  });

  test("the identifier of one user is unique and three tasks without identifier are accepted", async () => {
    const userId = await seedUser("identifier-unique");
    const stateId = await seedState(userId, "Pendiente", 1);

    await seedTask(userId, stateId, "Primera", null, "CRM-1");

    // The database is the one that says no: the unique index rejects the
    // second task of the same user with the same identifier.
    await expect(
      seedTask(userId, stateId, "Duplicada", null, "CRM-1"),
    ).rejects.toThrow(/uq_task_user_identifier/);

    // The rejected insert leaves nothing behind.
    const stored = await sql<{ count: string }>`
      SELECT count(*)::text AS count FROM task
       WHERE task_user_id = ${userId} AND task_identifier = 'CRM-1'
    `.execute(unknownDb);
    expect(Number(stored.rows[0]?.count)).toBe(1);

    // The same identifier of ANOTHER user is a different task.
    const otherUserId = await seedUser("identifier-unique-other");
    const otherStateId = await seedState(otherUserId, "Pendiente", 1);
    await seedTask(otherUserId, otherStateId, "De otro usuario", null, "CRM-1");

    // NULL is not an identifier: three tasks of one user without identifier
    // are accepted, because NULLs never collide in a unique index. This is
    // the semantic the backfill of the identifiers depends on.
    await seedTask(userId, stateId, "Sin identificador 1", null);
    await seedTask(userId, stateId, "Sin identificador 2", null);
    await seedTask(userId, stateId, "Sin identificador 3", null);

    const withoutIdentifier = await sql<{ count: string }>`
      SELECT count(*)::text AS count FROM task
       WHERE task_user_id = ${userId} AND task_identifier IS NULL
    `.execute(unknownDb);
    expect(Number(withoutIdentifier.rows[0]?.count)).toBe(3);
  });

  test("a state outside the seeded order 1-3 becomes `backlog` and the order 2 becomes `started`", async () => {
    await inRolledBackTransaction(async (trx) => {
      // The rows have to exist BEFORE the migration to be backfilled.
      await down(trx);

      const userId = crypto.randomUUID();
      await sql`INSERT INTO "user" (user_id, user_email, user_name)
                VALUES (${userId}, ${`m014-orden-${crypto.randomUUID()}@example.com`}, 'M014')`.execute(
        trx,
      );
      await sql`INSERT INTO task_state (tast_id, tast_user_id, tast_name, tast_order)
                VALUES (${crypto.randomUUID()}, ${userId}, 'En progreso', 2),
                       (${crypto.randomUUID()}, ${userId}, 'Archivado', 7)`.execute(trx);

      await up(trx);

      const rows = await sql<{ tast_name: string; tast_category: string }>`
        SELECT tast_name, tast_category FROM task_state
         WHERE tast_user_id = ${userId} ORDER BY tast_order
      `.execute(trx);

      expect(rows.rows).toEqual([
        { tast_name: "En progreso", tast_category: "started" },
        { tast_name: "Archivado", tast_category: "backlog" },
      ]);
    });
  });

  test("`task_search` is recomputed when the title or the description changes", async () => {
    const userId = await seedUser("search-update");
    const stateId = await seedState(userId, "Pendiente", 1);
    const taskId = await seedTask(
      userId,
      stateId,
      "Design the invoice",
      "billing flow",
    );

    await sql`UPDATE task SET task_title = 'Ship the report'
              WHERE task_id = ${taskId}`.execute(unknownDb);

    const afterTitle = await sql<{ task_search: string }>`
      SELECT task_search::text AS task_search FROM task WHERE task_id = ${taskId}
    `.execute(unknownDb);
    const titleSearch = afterTitle.rows[0]?.task_search ?? "";
    expect(titleSearch).toContain("ship");
    expect(titleSearch).toContain("report");
    expect(titleSearch).not.toContain("invoice");

    await sql`UPDATE task SET task_description = 'monthly revenue'
              WHERE task_id = ${taskId}`.execute(unknownDb);

    const afterDescription = await sql<{ task_search: string }>`
      SELECT task_search::text AS task_search FROM task WHERE task_id = ${taskId}
    `.execute(unknownDb);
    const descriptionSearch = afterDescription.rows[0]?.task_search ?? "";
    expect(descriptionSearch).toContain("monthly");
    expect(descriptionSearch).toContain("revenue");
    expect(descriptionSearch).not.toContain("billing");
    expect(descriptionSearch).not.toContain("flow");
  });

  test("`down` then `up` brings the schema back and loses the counter and the category set by hand", async () => {
    await inRolledBackTransaction(async (trx) => {
      const userId = crypto.randomUUID();
      await sql`INSERT INTO "user" (user_id, user_email, user_name)
                VALUES (${userId}, ${`m014-ciclo-${crypto.randomUUID()}@example.com`}, 'M014')`.execute(
        trx,
      );

      // A state whose category the product set BY HAND, outside the one the
      // order would give.
      const stateId = crypto.randomUUID();
      await sql`INSERT INTO task_state (tast_id, tast_user_id, tast_name, tast_order, tast_category)
                VALUES (${stateId}, ${userId}, 'Cancelado a mano', 5, 'canceled')`.execute(trx);

      // The counter of the identifiers of the user.
      await sql`INSERT INTO task_settings (tase_user_id, tase_next_task_number)
                VALUES (${userId}, 42)`.execute(trx);

      await down(trx);
      await up(trx);

      // The schema comes back whole: every column of the linear fields.
      const columns = await sql<{ column_name: string }>`
        SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'task'
           AND column_name IN ('task_proj_id', 'task_number', 'task_identifier',
                               'task_priority', 'task_estimate', 'task_parent_id',
                               'task_start_date', 'task_started_at', 'task_completed_at',
                               'task_canceled_at', 'task_archived_at', 'task_billable',
                               'task_hourly_rate', 'task_search')
      `.execute(trx);
      expect(columns.rows).toHaveLength(14);

      const stateColumns = await sql<{ column_name: string }>`
        SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'task_state'
           AND column_name = 'tast_category'
      `.execute(trx);
      expect(stateColumns.rows).toHaveLength(1);

      const indexes = await sql<{ indexname: string }>`
        SELECT indexname FROM pg_indexes
         WHERE schemaname = 'public'
           AND indexname IN ('idx_task_search', 'uq_task_user_identifier')
      `.execute(trx);
      expect(indexes.rows.map((row) => row.indexname).sort()).toEqual([
        "idx_task_search",
        "uq_task_user_identifier",
      ]);

      const tables = await sql<{ table_name: string }>`
        SELECT table_name FROM information_schema.tables
         WHERE table_schema = 'public' AND table_name = 'task_settings'
      `.execute(trx);
      expect(tables.rows).toHaveLength(1);

      // The cost of the rollback: the counter of the user is GONE, because
      // the `down` drops the table and the `up` recreates it empty.
      const settings = await sql<{ count: string }>`
        SELECT count(*)::text AS count FROM task_settings WHERE tase_user_id = ${userId}
      `.execute(trx);
      expect(Number(settings.rows[0]?.count)).toBe(0);

      // And the category set by hand is GONE too: the `up` derives the
      // category from the order again, and the order 5 is `backlog`.
      const state = await sql<{ tast_category: string }>`
        SELECT tast_category FROM task_state WHERE tast_id = ${stateId}
      `.execute(trx);
      expect(state.rows[0]?.tast_category).toBe("backlog");
      expect(state.rows[0]?.tast_category).not.toBe("canceled");
    });
  });
});
