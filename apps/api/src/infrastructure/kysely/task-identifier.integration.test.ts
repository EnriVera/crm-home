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
 * EL REPARTO DEL NÚMERO Y DEL IDENTIFICADOR, CONTRA UNA BASE REAL (S6, S6b,
 * S7, S12).
 *
 * `S7` no se prueba leyendo el código: se prueba creando tasks DE VERDAD
 * EN PARALELO contra una base real y comprobando que ningún identificador
 * se repite. Un bucle secuencial no probaría nada (nunca habría dos
 * tareas compitiendo por el mismo número), así que las tasks se crean con
 * `Promise.all`: cada una abre su propia transacción y su propia conexión,
 * y todas compiten por el mismo contador.
 *
 * El caso difícil es `S6b`: un proyecto con la MISMA key que la cuenta
 * (decisión del owner, L11). Los dos contadores (`proj_next_number` y
 * `tase_next_task_number`) sirven el mismo espacio de números, así que
 * las tasks del proyecto y las tasks sueltas del usuario comparten la
 * numeración. Si cada contador advanced por su cuenta, dos tasks del
 * mismo usuario recibirían el mismo nombre y el índice único
 * `uq_task_user_identifier` rechazaría la segunda, en frente del usuario.
 *
 * Y el test se deja PROBAR que las transacciones se solaparon de verdad
 * (`maxInFlight > 1`): un test de concurrencia que en realidad corre
 * secuencialmente no prueba nada, y greens así son peores que un rojo.
 */
describeIntegration("KyselyTaskIdentifierAssigner (integration)", () => {
  /** Cuántas tasks se crean AL MISMO TIEMPO en cada ronda. */
  const CONCURRENT = 8;
  /** Cuántas rondas: una carrera necesita repetitions para verse. */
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

  // ─── S7: la concurrencia real ───────────────────────────────────────────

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

    // La prueba no es vacía: las transacciones se solaparon DE VERDAD.
    expect(probe.maxInFlight).toBeGreaterThan(1);

    // Y la base lo confirma: ningún identificador repetido.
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
    // El owner decidió que un proyecto puede llevar la key de la cuenta
    // (L11): los dos contadores sirven el MISMO espacio.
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
            // La mitad suelta, la mitad en el proyecto: las dos compiten
            // por el mismo espacio de números.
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

    // Los DOS contadores del espacio quedaron en el mismo lugar: es lo que
    // hace que el próximo número no repita un nombre.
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

  // ─── S6: el número y el insert son la misma unidad de trabajo ──────────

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

    // El contador quedó como estaba: la transacción entera se revirtió.
    // La fila de settings puede no existir siquiera (su creación era parte
    // de la misma transacción): lo que importa es que el contador NO
    // avanzó.
    const counter = await sql<{ tase_next_task_number: number }>`
      SELECT tase_next_task_number
        FROM task_settings
       WHERE tase_user_id = ${userId}
    `.execute(db);
    expect(counter.rows[0]?.tase_next_task_number ?? 1).toBe(1);

    // Y el número que el insert fallido había tomado sigue libre.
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

  // ─── S12: mayúsculas ────────────────────────────────────────────────────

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
 * Cuenta cuántas transacciones están vivas a la vez.
 *
 * Sirve para PROBAR que el test de concurrencia es real: si las
 * transacciones no se solapan, el test pasa por casualidad y no prueba
 * nada. Un test que no puede fallar es peor que un test que falla.
 */
class ConcurrencyProbe implements TransactionManager {
  inFlight = 0;
  maxInFlight = 0;

  constructor(private readonly inner: TransactionManager) {}

  /** Empieza a contar de cero: una ronda no hereda la de la anterior. */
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
 * Un repositorio de tasks cuyo insert SIEMPRE falla.
 *
 * Sirve para probar qué pasa con el número cuando el insert se cae: si el
 * reparto del número no compartiera la transacción del insert, el número
 * quedaría quemado (la próxima task recibiría el mismo nombre).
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
