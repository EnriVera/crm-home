import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql } from "kysely";
import { CreateTask } from "../../application/tasks/create-task";
import type { TaskRepository } from "../../domain/ports/task-repository";
import { TaskProjectNotFoundError } from "../../domain/ports/task-settings-repository";
import type { Transaction } from "../../domain/ports/transaction";
import type { TransactionManager } from "../../domain/ports/transaction-manager";
import type { TaskRow } from "../../domain/types";
import { createIdGenerator } from "../crypto/id-generator";
import { createSystemClock } from "../time/system-clock";
import type { Database } from "./database";
import { describeIntegration, openTestDatabase } from "./test-db.helper";
import { KyselyTaskIdentifierAssigner } from "./task-identifier";
import { KyselyTaskRepository } from "./task-repository";
import { KyselyTaskSettingsRepository } from "./task-settings-repository";
import { KyselyTaskStateRepository } from "./task-state-repository";
import { KyselyTransactionManager } from "./transaction-manager";

/**
 * THE NUMBER AND THE IDENTIFIER, AGAINST A REAL DATABASE (S6, S6b, S7,
 * S12).
 *
 * `S7` is not proven by reading the code: it is proven by creating tasks
 * REALLY IN PARALLEL against a real database and checking that no
 * identifier repeats. A sequential loop would prove nothing (there would
 * never be two tasks competing for the same number), so the tasks are
 * created with `Promise.all`: each one opens its own transaction and its
 * own connection, and they all compete for the same counter.
 *
 * The hard case is `S6b`: a project with the SAME key as the account
 * (owner decision, L11). The two counters (`proj_next_number` and
 * `tase_next_task_number`) serve the same number space, so the tasks of
 * the project and the loose tasks of the user share the numbering. If
 * each counter advanced on its own, two tasks of the same user would get
 * the same name and the unique index `uq_task_user_identifier` would
 * reject the second one, in front of the user.
 *
 * And the test lets itself PROVE that the transactions really overlapped
 * (`maxInFlight > 1`): a concurrency test that actually runs sequentially
 * proves nothing, and greens like that are worse than a red.
 */
describeIntegration("KyselyTaskIdentifierAssigner (integration)", () => {
  /** How many tasks are created AT THE SAME TIME in each round. */
  const CONCURRENT = 8;
  /** How many rounds: a race needs repetitions to show up. */
  const ROUNDS = 20;

  let db: Database;
  let taskRepository: KyselyTaskRepository;
  let taskStateRepository: KyselyTaskStateRepository;
  let taskSettingsRepository: KyselyTaskSettingsRepository;
  let assigner: KyselyTaskIdentifierAssigner;
  let transactionManager: KyselyTransactionManager;
  let probe: ConcurrencyProbe;

  beforeAll(async () => {
    db = await openTestDatabase();
    taskRepository = new KyselyTaskRepository(db);
    taskStateRepository = new KyselyTaskStateRepository(db);
    taskSettingsRepository = new KyselyTaskSettingsRepository(db);
    assigner = new KyselyTaskIdentifierAssigner({
      db,
      taskSettingsRepository,
    });
    transactionManager = new KyselyTransactionManager(db);
    probe = new ConcurrencyProbe(transactionManager);
  });

  afterAll(async () => {
    if (!db) return;
    await sql`
      DELETE FROM task
       WHERE task_user_id IN (
         SELECT user_id FROM "user" WHERE user_email LIKE 't4-identifier-%@example.com'
       )
    `.execute(db);
    await sql`
      DELETE FROM task_state
       WHERE tast_user_id IN (
         SELECT user_id FROM "user" WHERE user_email LIKE 't4-identifier-%@example.com'
       )
    `.execute(db);
    await sql`
      DELETE FROM project
       WHERE proj_user_id IN (
         SELECT user_id FROM "user" WHERE user_email LIKE 't4-identifier-%@example.com'
       )
    `.execute(db);
    await sql`
      DELETE FROM task_settings
       WHERE tase_user_id IN (
         SELECT user_id FROM "user" WHERE user_email LIKE 't4-identifier-%@example.com'
       )
    `.execute(db);
    await sql`
      DELETE FROM "user"
       WHERE user_email LIKE 't4-identifier-%@example.com'
    `.execute(db);
    await db.destroy();
  });

  // ─── Helpers ────────────────────────────────────────────────────────────

  async function seedUser(): Promise<string> {
    const userId = crypto.randomUUID();
    await sql`
      INSERT INTO "user" (user_id, user_email, user_name)
      VALUES (${userId}, ${`t4-identifier-${Date.now()}-${Math.random()}@example.com`}, 'T4')
    `.execute(db);
    return userId;
  }

  async function seedTaskState(userId: string): Promise<string> {
    const stateId = crypto.randomUUID();
    await sql`
      INSERT INTO task_state (tast_id, tast_user_id, tast_name, tast_order)
      VALUES (${stateId}, ${userId}, 'Pendiente', 1)
    `.execute(db);
    return stateId;
  }

  async function seedProject(userId: string, key: string): Promise<string> {
    const projectId = crypto.randomUUID();
    await sql`
      INSERT INTO project (proj_id, proj_user_id, proj_name, proj_key)
      VALUES (${projectId}, ${userId}, 'Cliente', ${key})
    `.execute(db);
    return projectId;
  }

  function createTask(taskRepository: TaskRepository) {
    return new CreateTask({
      taskRepository,
      taskStateRepository,
      idGenerator: createIdGenerator(),
      clock: createSystemClock(),
      transactionManager: probe,
      taskIdentifierAssigner: assigner,
    });
  }

  // ─── S7: the real concurrency ───────────────────────────────────────────

  test("S7: tasks creadas AL MISMO TIEMPO reciben identificadores distintos", async () => {
    const userId = await seedUser();
    const stateId = await seedTaskState(userId);
    const sut = createTask(taskRepository);

    probe.reset();
    for (let round = 0; round < ROUNDS; round += 1) {
      const results = await Promise.all(
        Array.from({ length: CONCURRENT }, (_, index) =>
          sut.execute({
            userId,
            title: `T${round}-${index}`,
            typeId: null,
            stateId,
          }),
        ),
      );

      const identifiers = results.map((row) => row.identifier);
      expect(new Set(identifiers).size).toBe(CONCURRENT);
      const numbers = results.map((row) => row.number);
      expect(new Set(numbers).size).toBe(CONCURRENT);
    }

    // The test is not empty: the transactions REALLY overlapped.
    expect(probe.maxInFlight).toBeGreaterThan(1);

    // And the database confirms it: no identifier repeated.
    const counted = await sql<{ total: string; distinct: string }>`
      SELECT count(*)::text AS total,
             count(DISTINCT task_identifier)::text AS distinct
        FROM task
       WHERE task_user_id = ${userId}
         AND task_deleted_at IS NULL
    `.execute(db);
    expect(counted.rows[0]?.total).toBe(String(ROUNDS * CONCURRENT));
    expect(counted.rows[0]?.distinct).toBe(String(ROUNDS * CONCURRENT));
  });

  test("S6b: un espacio servido por DOS contadores reparte números distintos", async () => {
    const userId = await seedUser();
    const stateId = await seedTaskState(userId);
    // The owner decided that a project can carry the key of the account
    // (L11): the two counters serve the SAME space.
    const projectId = await seedProject(userId, "CRM");
    const sut = createTask(taskRepository);
    probe.reset();

    for (let round = 0; round < ROUNDS; round += 1) {
      const results = await Promise.all(
        Array.from({ length: CONCURRENT }, (_, index) =>
          sut.execute({
            userId,
            title: `T${round}-${index}`,
            typeId: null,
            stateId,
            // Half loose, half in the project: they compete for the same
            // number space.
            projectId: index % 2 === 0 ? projectId : null,
          }),
        ),
      );

      const identifiers = results.map((row) => row.identifier);
      expect(new Set(identifiers).size).toBe(CONCURRENT);
      expect(
        identifiers.every((identifier) => identifier?.startsWith("CRM-") ?? false),
      ).toBe(true);
    }

    expect(probe.maxInFlight).toBeGreaterThan(1);

    // The TWO counters of the space ended up in the same place: that is
    // what keeps the next number from repeating a name.
    const settings = await sql<{ tase_next_task_number: number }>`
      SELECT tase_next_task_number
        FROM task_settings
       WHERE tase_user_id = ${userId}
    `.execute(db);
    const project = await sql<{ proj_next_number: number }>`
      SELECT proj_next_number
        FROM project
       WHERE proj_id = ${projectId}
    `.execute(db);
    expect(settings.rows[0]?.tase_next_task_number).toBe(
      project.rows[0]?.proj_next_number,
    );

    const counted = await sql<{ total: string; distinct: string }>`
      SELECT count(*)::text AS total,
             count(DISTINCT task_identifier)::text AS distinct
        FROM task
       WHERE task_user_id = ${userId}
         AND task_deleted_at IS NULL
    `.execute(db);
    expect(counted.rows[0]?.total).toBe(String(ROUNDS * CONCURRENT));
    expect(counted.rows[0]?.distinct).toBe(String(ROUNDS * CONCURRENT));
  });

  // ─── S6: the number and the insert are the same unit of work ──────────

  test("un insert que falla NO quema el número", async () => {
    const userId = await seedUser();
    const stateId = await seedTaskState(userId);

    const failing = createTask(new FailingInsertTaskRepository());
    await expect(
      failing.execute({
        userId,
        title: "Se cae",
        typeId: null,
        stateId,
      }),
    ).rejects.toThrow("boom");

    // The counter is where it was: the whole transaction was rolled back.
    // The row of the settings may not even exist (its creation was part of
    // the same transaction): what matters is that the counter did NOT
    // advance.
    const counter = await sql<{ tase_next_task_number: number }>`
      SELECT tase_next_task_number
        FROM task_settings
       WHERE tase_user_id = ${userId}
    `.execute(db);
    expect(counter.rows[0]?.tase_next_task_number ?? 1).toBe(1);

    // And the number the failed insert had taken is still free.
    const sut = createTask(taskRepository);
    const result = await sut.execute({
      userId,
      title: "La que sí entra",
      typeId: null,
      stateId,
    });
    expect(result.identifier).toBe("CRM-1");
    expect(result.number).toBe(1);
  });

  test("un usuario sin task_settings recibe su fila (nacido después de la migración)", async () => {
    const userId = await seedUser();
    const stateId = await seedTaskState(userId);

    const before = await sql<{ total: string }>`
      SELECT count(*)::text AS total
        FROM task_settings
       WHERE tase_user_id = ${userId}
    `.execute(db);
    expect(before.rows[0]?.total).toBe("0");

    const sut = createTask(taskRepository);
    const result = await sut.execute({
      userId,
      title: "Primera task",
      typeId: null,
      stateId,
    });
    expect(result.identifier).toBe("CRM-1");

    const after = await sql<{
      tase_task_key: string;
      tase_next_task_number: number;
    }>`
      SELECT tase_task_key, tase_next_task_number
        FROM task_settings
       WHERE tase_user_id = ${userId}
    `.execute(db);
    expect(after.rows[0]?.tase_task_key).toBe("CRM");
    expect(after.rows[0]?.tase_next_task_number).toBe(2);
  });

  // ─── S12: uppercase ────────────────────────────────────────────────────

  test("S12: el identificador se guarda en MAYÚSCULAS aunque la key esté en minúscula", async () => {
    const userId = await seedUser();
    const stateId = await seedTaskState(userId);
    await sql`
      INSERT INTO task_settings (tase_user_id, tase_task_key)
      VALUES (${userId}, 'crm')
    `.execute(db);
    const projectId = await seedProject(userId, "web");

    const sut = createTask(taskRepository);
    const loose = await sut.execute({
      userId,
      title: "Suelta",
      typeId: null,
      stateId,
    });
    const inProject = await sut.execute({
      userId,
      title: "En proyecto",
      typeId: null,
      stateId,
      projectId,
    });

    expect(loose.identifier).toBe("CRM-1");
    expect(inProject.identifier).toBe("WEB-1");

    const stored = await sql<{ task_identifier: string }>`
      SELECT task_identifier
        FROM task
       WHERE task_user_id = ${userId}
    `.execute(db);
    expect(stored.rows.map((row) => row.task_identifier).sort()).toEqual([
      "CRM-1",
      "WEB-1",
    ]);
  });

  test("una key con espacios avanza el contador del espacio", async () => {
    const userId = await seedUser();
    const stateId = await seedTaskState(userId);
    // The key as the user left it, with spaces: ' CRM '. The code
    // normalizes it to 'CRM', so the database has to compare it the same
    // way. If it does not, the counter of the space stops advancing and
    // the uniqueness of the identifiers is left to the safety net alone.
    await sql`
      INSERT INTO task_settings (tase_user_id, tase_task_key)
      VALUES (${userId}, ' CRM ')
    `.execute(db);

    const sut = createTask(taskRepository);
    const first = await sut.execute({
      userId,
      title: "Primera",
      typeId: null,
      stateId,
    });
    expect(first.identifier).toBe("CRM-1");
    expect(first.number).toBe(1);

    const counter = await sql<{ tase_next_task_number: number }>`
      SELECT tase_next_task_number
        FROM task_settings
       WHERE tase_user_id = ${userId}
    `.execute(db);
    expect(counter.rows[0]?.tase_next_task_number).toBe(2);

    // And it keeps advancing: the counter did not stay on the number it
    // already used.
    const second = await sut.execute({
      userId,
      title: "Segunda",
      typeId: null,
      stateId,
    });
    expect(second.identifier).toBe("CRM-2");
    expect(second.number).toBe(2);

    const counterAfter = await sql<{ tase_next_task_number: number }>`
      SELECT tase_next_task_number
        FROM task_settings
       WHERE tase_user_id = ${userId}
    `.execute(db);
    expect(counterAfter.rows[0]?.tase_next_task_number).toBe(3);
  });

  test("una key de proyecto con espacios avanza el contador del proyecto", async () => {
    const userId = await seedUser();
    const stateId = await seedTaskState(userId);
    const projectId = await seedProject(userId, " web ");

    const sut = createTask(taskRepository);
    const result = await sut.execute({
      userId,
      title: "En proyecto",
      typeId: null,
      stateId,
      projectId,
    });

    expect(result.identifier).toBe("WEB-1");
    expect(result.number).toBe(1);

    const project = await sql<{ proj_next_number: number }>`
      SELECT proj_next_number
        FROM project
       WHERE proj_id = ${projectId}
    `.execute(db);
    expect(project.rows[0]?.proj_next_number).toBe(2);
  });

  test("el proyecto de otro usuario no se usa", async () => {
    const userId = await seedUser();
    const otherUserId = await seedUser();
    const stateId = await seedTaskState(userId);
    const foreignProjectId = await seedProject(otherUserId, "ACME");

    const sut = createTask(taskRepository);
    await expect(
      sut.execute({
        userId,
        title: "Intrusa",
        typeId: null,
        stateId,
        projectId: foreignProjectId,
      }),
    ).rejects.toBeInstanceOf(TaskProjectNotFoundError);
  });
});

/**
 * Counts how many transactions are alive at the same time.
 *
 * It serves to PROVE that the concurrency test is real: if the
 * transactions do not overlap, the test passes by chance and proves
 * nothing. A test that cannot fail is worse than a test that fails.
 */
class ConcurrencyProbe implements TransactionManager {
  inFlight = 0;
  maxInFlight = 0;

  constructor(private readonly inner: TransactionManager) {}

  /** Starts counting from zero: a round does not inherit the one before it. */
  reset(): void {
    this.maxInFlight = 0;
  }

  async run<T>(work: (trx: Transaction) => Promise<T>): Promise<T> {
    this.inFlight += 1;
    if (this.inFlight > this.maxInFlight) this.maxInFlight = this.inFlight;
    try {
      return await this.inner.run(work);
    } finally {
      this.inFlight -= 1;
    }
  }
}

/**
 * A repository of tasks whose insert ALWAYS fails.
 *
 * It serves to prove what happens with the number when the insert falls:
 * if the assignment of the number did not share the transaction of the
 * insert, the number would be burned (the next task would get the same
 * name).
 */
class FailingInsertTaskRepository implements TaskRepository {
  async findById(_id: string): Promise<TaskRow | undefined> {
    return undefined;
  }
  async listByUser(): Promise<TaskRow[]> {
    return [];
  }
  async listByColumn(): Promise<TaskRow[]> {
    return [];
  }
  async insert(): Promise<void> {
    throw new Error("boom: el insert falló");
  }
  async update(): Promise<void> {}
  async softDelete(): Promise<void> {}
  async moveTask(): Promise<void> {}
  async rebalanceColumn(): Promise<void> {}
  async persistOrders(): Promise<void> {}
}
