import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql, type Kysely, type Transaction } from "kysely";
import { cleanupAuthTables, cleanupTasksTables } from "./test-cleanup";
import { describeIntegration, openTestDatabase } from "./test-db.helper";
import type { Database } from "./database";
import { down, up } from "./migrations/014b_task_identifier_backfill";
import {
  down as downLinearFields,
  up as upLinearFields,
} from "./migrations/014_task_linear_fields";

/**
 * Migration `014b_task_identifier_backfill`: the number and the identifier
 * of the tasks that already exist (PRD-v5 §12.2, S8).
 *
 * What is asserted here is what the DATABASE ends up holding, against a
 * real database, and not what the migration file says:
 *
 * - every task that predates the migration ends with a number and an
 *   identifier, in creation order;
 * - the identifier is built with the key of the scope of the task: the
 *   project of the task, or the account of the task when it belongs to no
 *   project;
 * - both counters end strictly above the highest number they handed out,
 *   so the next task created cannot collide with a backfilled one;
 * - the identifier is UPPERCASE, because the unique index is case
 *   sensitive;
 * - no task of a user is left with a NULL identifier: the unique index
 *   accepts NULLs, so a half-done backfill does not announce itself and
 *   the only way to know is to count them;
 * - `up` twice changes nothing, and `down` says out loud what it undoes
 *   and what it does not.
 */

/** The internal signal to abort a transaction: Kysely rolls back when the callback throws. */
class RollbackTransaction extends Error {}

interface TaskRow {
  task_id: string;
  task_number: number | null;
  task_identifier: string | null;
  task_created_at: Date;
}

describeIntegration("migration 014b: task identifier backfill (integration)", () => {
  let db: Database;
  let unknownDb: Kysely<unknown>;

  beforeAll(async () => {
    db = await openTestDatabase();
    unknownDb = db as unknown as Kysely<unknown>;
    // The migration is idempotent, so applying it here does not depend on
    // the ledger.
    await up(unknownDb);
  });

  afterAll(async () => {
    if (!db) return;
    // The settings row points at the user: it has to go before the users.
    await sql`DELETE FROM task_settings`.execute(unknownDb);
    // The projects point at the user too.
    await sql`DELETE FROM project`.execute(unknownDb);
    await cleanupTasksTables(db);
    await cleanupAuthTables(db);
    await db.destroy();
  });

  /**
   * Runs the callback in a transaction that is ABORTED (rollback).
   *
   * The schema of the test database is shared by the whole suite: a `down`
   * that escapes the transaction would leave the other suites without the
   * columns of the migrations.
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

  async function seedUser(
    exe: Kysely<unknown> | Transaction<unknown>,
    tag: string,
  ): Promise<string> {
    const userId = crypto.randomUUID();
    await sql`INSERT INTO "user" (user_id, user_email, user_name)
              VALUES (${userId}, ${`m014b-${tag}-${crypto.randomUUID()}@example.com`}, 'M014B')`.execute(
      exe,
    );
    return userId;
  }

  async function seedState(
    exe: Kysely<unknown> | Transaction<unknown>,
    userId: string,
  ): Promise<string> {
    const stateId = crypto.randomUUID();
    await sql`INSERT INTO task_state (tast_id, tast_user_id, tast_name, tast_order)
              VALUES (${stateId}, ${userId}, 'Pendiente', 1)`.execute(exe);
    return stateId;
  }

  async function seedProject(
    exe: Kysely<unknown> | Transaction<unknown>,
    userId: string,
    key: string,
  ): Promise<string> {
    const projectId = crypto.randomUUID();
    await sql`INSERT INTO project (proj_id, proj_user_id, proj_name, proj_key)
              VALUES (${projectId}, ${userId}, 'Proyecto', ${key})`.execute(exe);
    return projectId;
  }

  /**
   * A task of the user. `createdAt` is the moment of its creation: the
   * backfill numbers the tasks in creation order, and the test has to be
   * able to put that order at will. A task with a `projectId` can only be
   * seeded AFTER the migration 014, because `task_proj_id` is one of the
   * columns it adds.
   */
  async function seedTask(
    exe: Kysely<unknown> | Transaction<unknown>,
    options: {
      userId: string;
      stateId: string;
      title: string;
      createdAt: string;
      kanbanOrder?: number;
      projectId?: string;
    },
  ): Promise<string> {
    const taskId = crypto.randomUUID();
    if (options.projectId) {
      await sql`INSERT INTO task (task_id, task_user_id, task_title, task_tast_id,
                                  task_created_at, task_kanban_order, task_proj_id)
                VALUES (${taskId}, ${options.userId}, ${options.title}, ${options.stateId},
                        ${options.createdAt}, ${options.kanbanOrder ?? 0}, ${options.projectId})`.execute(
        exe,
      );
      return taskId;
    }
    await sql`INSERT INTO task (task_id, task_user_id, task_title, task_tast_id,
                                task_created_at, task_kanban_order)
              VALUES (${taskId}, ${options.userId}, ${options.title}, ${options.stateId},
                      ${options.createdAt}, ${options.kanbanOrder ?? 0})`.execute(exe);
    return taskId;
  }

  async function tasksOf(
    exe: Kysely<unknown> | Transaction<unknown>,
    userId: string,
  ): Promise<TaskRow[]> {
    const result = await sql<TaskRow>`
      SELECT task_id, task_number, task_identifier, task_created_at
        FROM task WHERE task_user_id = ${userId}
       ORDER BY task_created_at, task_id
    `.execute(exe);
    return result.rows;
  }

  async function counterOf(
    exe: Kysely<unknown> | Transaction<unknown>,
    userId: string,
  ): Promise<number | undefined> {
    const result = await sql<{ tase_next_task_number: number }>`
      SELECT tase_next_task_number FROM task_settings WHERE tase_user_id = ${userId}
    `.execute(exe);
    return result.rows[0]?.tase_next_task_number;
  }

  test("the tasks that predate the migration get a number and an identifier, in creation order", async () => {
    await inRolledBackTransaction(async (trx) => {
      // The rows have to exist BEFORE the migration to be backfilled.
      await downLinearFields(trx);

      const userId = await seedUser(trx, "orden");
      const stateId = await seedState(trx, userId);

      // Seeded out of order on purpose: the number follows the moment of
      // the creation, not the order of the inserts.
      const third = await seedTask(trx, {
        userId,
        stateId,
        title: "Tercera",
        createdAt: "2026-01-01 12:00:00+00",
      });
      const first = await seedTask(trx, {
        userId,
        stateId,
        title: "Primera",
        createdAt: "2026-01-01 10:00:00+00",
      });
      const second = await seedTask(trx, {
        userId,
        stateId,
        title: "Segunda",
        createdAt: "2026-01-01 11:00:00+00",
      });

      await upLinearFields(trx);
      await up(trx);

      const rows = await tasksOf(trx, userId);
      expect(rows.map((row) => row.task_identifier)).toEqual([
        "CRM-1",
        "CRM-2",
        "CRM-3",
      ]);
      expect(rows.map((row) => row.task_number)).toEqual([1, 2, 3]);
      // The creation order, not the order of the inserts.
      expect(rows.map((row) => row.task_id)).toEqual([first, second, third]);

      // The counter of the account ends ABOVE the highest number it handed
      // out: the next task of the account gets the number 4.
      expect(await counterOf(trx, userId)).toBe(4);
    });
  });

  test("two tasks created in the same instant are numbered in the order of the board", async () => {
    await inRolledBackTransaction(async (trx) => {
      await downLinearFields(trx);

      const userId = await seedUser(trx, "empate");
      const stateId = await seedState(trx, userId);

      // The same instant of creation (the same transaction gives every row
      // the same NOW()): the position in the board breaks the tie.
      const second = await seedTask(trx, {
        userId,
        stateId,
        title: "Segunda",
        createdAt: "2026-01-01 10:00:00+00",
        kanbanOrder: 2,
      });
      const first = await seedTask(trx, {
        userId,
        stateId,
        title: "Primera",
        createdAt: "2026-01-01 10:00:00+00",
        kanbanOrder: 1,
      });

      await upLinearFields(trx);
      await up(trx);

      const rows = await tasksOf(trx, userId);
      const byIdentifier = new Map(
        rows.map((row) => [row.task_identifier, row.task_id]),
      );
      // The position in the board breaks the tie: the task that is first
      // in the board is the first one numbered.
      expect(byIdentifier.get("CRM-1")).toBe(first);
      expect(byIdentifier.get("CRM-2")).toBe(second);
    });
  });

  test("the tasks of a project take the key of the project and the counter of the project", async () => {
    await inRolledBackTransaction(async (trx) => {
      await downLinearFields(trx);

      const userId = await seedUser(trx, "proyecto");
      const stateId = await seedState(trx, userId);

      await upLinearFields(trx);

      // The key in lowercase on purpose: the identifier is UPPERCASE
      // because the unique index is case sensitive.
      const projectId = await seedProject(trx, userId, "web");
      await seedTask(trx, {
        userId,
        stateId,
        title: "Del proyecto",
        createdAt: "2026-01-01 10:00:00+00",
        projectId,
      });
      await seedTask(trx, {
        userId,
        stateId,
        title: "Del proyecto también",
        createdAt: "2026-01-01 11:00:00+00",
        projectId,
      });

      await up(trx);

      const rows = await tasksOf(trx, userId);
      expect(rows.map((row) => row.task_identifier)).toEqual([
        "WEB-1",
        "WEB-2",
      ]);

      // The counter of the PROJECT ends above the highest number it handed
      // out.
      const project = await sql<{ proj_next_number: number }>`
        SELECT proj_next_number FROM project WHERE proj_id = ${projectId}
      `.execute(trx);
      expect(project.rows[0]?.proj_next_number).toBe(3);

      // The counter of the account is not touched by the tasks of a
      // project: those are numbered by the project.
      expect(await counterOf(trx, userId)).toBe(1);
    });
  });

  test("two projects of one user that share a key do not repeat a name", async () => {
    await inRolledBackTransaction(async (trx) => {
      await downLinearFields(trx);

      const userId = await seedUser(trx, "claves");
      const stateId = await seedState(trx, userId);

      await upLinearFields(trx);

      // The index of the keys of the projects is case SENSITIVE: `web` and
      // `WEB` can live together. The identifiers of both are `WEB-<n>`, so
      // the numbers of the two projects cannot repeat.
      const first = await seedProject(trx, userId, "web");
      const second = await seedProject(trx, userId, "WEB");

      await seedTask(trx, {
        userId,
        stateId,
        title: "Del primero",
        createdAt: "2026-01-01 10:00:00+00",
        projectId: first,
      });
      await seedTask(trx, {
        userId,
        stateId,
        title: "Del segundo",
        createdAt: "2026-01-01 11:00:00+00",
        projectId: second,
      });

      await up(trx);

      const rows = await tasksOf(trx, userId);
      expect(rows.map((row) => row.task_identifier).sort()).toEqual([
        "WEB-1",
        "WEB-2",
      ]);

      // The counter of every project of the key space ends above the
      // highest number of the space: the next task of either project
      // cannot take a name that is taken.
      const counters = await sql<{ proj_next_number: number }>`
        SELECT proj_next_number FROM project WHERE proj_user_id = ${userId}
         ORDER BY proj_id
      `.execute(trx);
      expect(counters.rows.map((row) => row.proj_next_number)).toEqual([3, 3]);
    });
  });

  test("no task of a user is left without an identifier and every identifier is uppercase", async () => {
    await inRolledBackTransaction(async (trx) => {
      await downLinearFields(trx);

      const userId = await seedUser(trx, "nulos");
      const stateId = await seedState(trx, userId);

      await upLinearFields(trx);

      const projectId = await seedProject(trx, userId, "abc");
      await seedTask(trx, {
        userId,
        stateId,
        title: "Sin proyecto",
        createdAt: "2026-01-01 10:00:00+00",
      });
      await seedTask(trx, {
        userId,
        stateId,
        title: "Con proyecto",
        createdAt: "2026-01-01 11:00:00+00",
        projectId,
      });

      await up(trx);

      // A row with a NULL identifier is ACCEPTED by the unique index, so a
      // half-done backfill does not announce itself: the only way to know
      // is to count them.
      const nulls = await sql<{ count: string }>`
        SELECT count(*)::text AS count FROM task
         WHERE task_user_id = ${userId} AND task_identifier IS NULL
      `.execute(trx);
      expect(Number(nulls.rows[0]?.count)).toBe(0);

      const rows = await tasksOf(trx, userId);
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        // `CRM-1` and `crm-1` are two identifiers for the same user: the
        // unique index is case sensitive, so the backfill writes uppercase.
        expect(row.task_identifier).toMatch(/^[A-Z0-9]+-[0-9]+$/);
      }
    });
  });

  test("a task created after the backfill does not collide with a backfilled one", async () => {
    await inRolledBackTransaction(async (trx) => {
      await downLinearFields(trx);

      const userId = await seedUser(trx, "despues");
      const stateId = await seedState(trx, userId);

      await upLinearFields(trx);

      const projectId = await seedProject(trx, userId, "web");
      await seedTask(trx, {
        userId,
        stateId,
        title: "Antes",
        createdAt: "2026-01-01 10:00:00+00",
      });
      await seedTask(trx, {
        userId,
        stateId,
        title: "Antes en el proyecto",
        createdAt: "2026-01-01 11:00:00+00",
        projectId,
      });

      await up(trx);

      // The way the product creates a task: take the counter of the scope,
      // build the identifier with it and insert.
      const accountCounter = await counterOf(trx, userId);
      expect(accountCounter).toBe(2);
      await sql`INSERT INTO task (task_id, task_user_id, task_title, task_tast_id,
                                  task_identifier, task_number)
                VALUES (${crypto.randomUUID()}, ${userId}, 'Después', ${stateId},
                        ${`CRM-${accountCounter}`}, ${accountCounter})`.execute(trx);

      const project = await sql<{ proj_next_number: number }>`
        SELECT proj_next_number FROM project WHERE proj_id = ${projectId}
      `.execute(trx);
      const projectCounter = project.rows[0]?.proj_next_number;
      expect(projectCounter).toBe(2);
      await sql`INSERT INTO task (task_id, task_user_id, task_title, task_tast_id,
                                  task_identifier, task_number, task_proj_id)
                VALUES (${crypto.randomUUID()}, ${userId}, 'Después en el proyecto', ${stateId},
                        ${`WEB-${projectCounter}`}, ${projectCounter}, ${projectId})`.execute(trx);

      // The database accepted the two tasks: no identifier collides with a
      // backfilled one.
      const identifiers = await sql<{ task_identifier: string }>`
        SELECT task_identifier FROM task WHERE task_user_id = ${userId}
       ORDER BY task_identifier
      `.execute(trx);
      expect(identifiers.rows.map((row) => row.task_identifier)).toEqual([
        "CRM-1",
        "CRM-2",
        "WEB-1",
        "WEB-2",
      ]);
    });
  });

  test("a task that already has a number keeps it and the counter stays above it", async () => {
    await inRolledBackTransaction(async (trx) => {
      await downLinearFields(trx);

      const userId = await seedUser(trx, "numerados");
      const stateId = await seedState(trx, userId);

      await upLinearFields(trx);

      // A task the product already numbered (the number without the
      // identifier).
      const numbered = crypto.randomUUID();
      await sql`INSERT INTO task (task_id, task_user_id, task_title, task_tast_id, task_number)
                VALUES (${numbered}, ${userId}, 'Ya numerada', ${stateId}, 7)`.execute(trx);
      // A task with the identifier but without the number: the name and
      // the number of a task have to agree, so it takes the number of its
      // identifier.
      const named = crypto.randomUUID();
      await sql`INSERT INTO task (task_id, task_user_id, task_title, task_tast_id, task_identifier)
                VALUES (${named}, ${userId}, 'Ya nombrada', ${stateId}, 'CRM-3')`.execute(trx);

      await up(trx);

      const rows = await tasksOf(trx, userId);
      const byId = new Map(rows.map((row) => [row.task_id, row]));
      expect(byId.get(numbered)?.task_number).toBe(7);
      expect(byId.get(numbered)?.task_identifier).toBe("CRM-7");
      expect(byId.get(named)?.task_number).toBe(3);
      expect(byId.get(named)?.task_identifier).toBe("CRM-3");

      // The counter ends above the highest number that was handed out.
      expect(await counterOf(trx, userId)).toBe(8);
    });
  });

  test("`up` is idempotent: the second run changes nothing", async () => {
    await inRolledBackTransaction(async (trx) => {
      await downLinearFields(trx);

      const userId = await seedUser(trx, "idempotente");
      const stateId = await seedState(trx, userId);

      await upLinearFields(trx);

      const projectId = await seedProject(trx, userId, "web");
      await seedTask(trx, {
        userId,
        stateId,
        title: "Una",
        createdAt: "2026-01-01 10:00:00+00",
      });
      await seedTask(trx, {
        userId,
        stateId,
        title: "Dos",
        createdAt: "2026-01-01 11:00:00+00",
        projectId,
      });

      await up(trx);

      // The backfill did something before the comparison: without this the
      // test would compare a snapshot with itself and pass even if the
      // migration did nothing.
      const rows = await tasksOf(trx, userId);
      expect(rows.map((row) => row.task_identifier).sort()).toEqual([
        "CRM-1",
        "WEB-1",
      ]);
      expect(await counterOf(trx, userId)).toBe(2);
      const project = await sql<{ proj_next_number: number }>`
        SELECT proj_next_number FROM project WHERE proj_id = ${projectId}
      `.execute(trx);
      expect(project.rows[0]?.proj_next_number).toBe(2);

      const before = await snapshot(trx, userId, projectId);

      await up(trx);
      await up(trx);

      expect(await snapshot(trx, userId, projectId)).toEqual(before);
    });
  });

  test("`down` clears the numbers and the identifiers, and does not rewind the counters", async () => {
    await inRolledBackTransaction(async (trx) => {
      await downLinearFields(trx);

      const userId = await seedUser(trx, "down");
      const stateId = await seedState(trx, userId);

      await upLinearFields(trx);

      await seedTask(trx, {
        userId,
        stateId,
        title: "Una",
        createdAt: "2026-01-01 10:00:00+00",
      });
      await seedTask(trx, {
        userId,
        stateId,
        title: "Dos",
        createdAt: "2026-01-01 11:00:00+00",
      });

      await up(trx);
      expect(await counterOf(trx, userId)).toBe(3);

      await down(trx);

      // What it undoes: the numbers and the identifiers of the tasks.
      const rows = await tasksOf(trx, userId);
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(row.task_number).toBeNull();
        expect(row.task_identifier).toBeNull();
      }

      // What it does NOT undo, and says so: the counter. The value it had
      // before the backfill was never recorded, so rewinding it would
      // either hand out a number that was already given or lose a counter
      // the user set by hand. It stays above the numbers that were handed
      // out, which is the safe direction.
      expect(await counterOf(trx, userId)).toBe(3);

      // And the backfill can run again over the same rows: no task is left
      // without an identifier and no identifier collides with another.
      await up(trx);
      const after = await tasksOf(trx, userId);
      expect(after.map((row) => row.task_identifier)).toEqual([
        "CRM-3",
        "CRM-4",
      ]);
      expect(await counterOf(trx, userId)).toBe(5);
    });
  });

  /**
   * The state of the identifiers, the numbers and the counters: what the
   * idempotency of the migration is about.
   */
  async function snapshot(
    trx: Transaction<unknown>,
    userId: string,
    projectId: string,
  ): Promise<unknown> {
    const tasks = await sql<{
      task_id: string;
      task_number: number | null;
      task_identifier: string | null;
    }>`
      SELECT task_id, task_number, task_identifier FROM task
       WHERE task_user_id = ${userId} ORDER BY task_id
    `.execute(trx);
    const settings = await sql<{
      tase_task_key: string;
      tase_next_task_number: number;
    }>`
      SELECT tase_task_key, tase_next_task_number FROM task_settings
       WHERE tase_user_id = ${userId}
    `.execute(trx);
    const project = await sql<{ proj_next_number: number }>`
      SELECT proj_next_number FROM project WHERE proj_id = ${projectId}
    `.execute(trx);
    return {
      tasks: tasks.rows,
      settings: settings.rows,
      project: project.rows,
    };
  }
});
