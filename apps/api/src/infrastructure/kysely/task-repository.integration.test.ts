import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql } from "kysely";
import { cleanupAuthTables, cleanupTasksTables } from "./test-cleanup";
import { describeIntegration, openTestDatabase } from "./test-db.helper";
import { resolveTestDatabaseUrl } from "./test-db";
import type { Database } from "./database";
import { KyselyTaskRepository } from "./task-repository";
import { KyselyTaskStateRepository } from "./task-state-repository";

const databaseUrl = resolveTestDatabaseUrl();

describeIntegration("KyselyTaskRepository (integration)", () => {
  let db: Database;
  let repository: KyselyTaskRepository;
  let stateRepository: KyselyTaskStateRepository;

  beforeAll(async () => {
    db = await openTestDatabase();
    repository = new KyselyTaskRepository(db);
    stateRepository = new KyselyTaskStateRepository(db);
  });

  afterAll(async () => {
    if (!db) return;
    await cleanupTasksTables(db);
    // The projects seeded here point at the users of this file: they have
    // to go before the users, or the FK of `project` blocks the cleanup.
    await sql`DELETE FROM project
               WHERE proj_user_id IN (
                 SELECT user_id FROM "user" WHERE user_email LIKE 'wu5-task-%@example.com'
               )`.execute(db);
    // Same with the settings of the tasks: the row of a user points at it.
    await sql`DELETE FROM task_settings
               WHERE tase_user_id IN (
                 SELECT user_id FROM "user" WHERE user_email LIKE 'wu5-task-%@example.com'
               )`.execute(db);
    await cleanupAuthTables(db);
    await db.destroy();
  });

  async function seedUser(): Promise<string> {
    const userId = crypto.randomUUID();
    await sql`INSERT INTO "user" (user_id, user_email, user_name)
              VALUES (${userId}, ${`wu5-task-${Date.now()}-${Math.random()}@example.com`}, 'WU5')`.execute(
      db,
    );
    return userId;
  }

  async function seedTaskState(userId: string): Promise<string> {
    const stateId = crypto.randomUUID();
    await sql`INSERT INTO task_state (tast_id, tast_user_id, tast_name, tast_order)
              VALUES (${stateId}, ${userId}, 'Pendiente', 0)`.execute(db);
    return stateId;
  }

  async function seedProject(userId: string): Promise<string> {
    const projectId = crypto.randomUUID();
    await sql`INSERT INTO project (proj_id, proj_user_id, proj_name, proj_key)
              VALUES (${projectId}, ${userId}, 'Cliente grande', 'ACME')`.execute(
      db,
    );
    return projectId;
  }

  async function seedTypeAndCategory(
    userId: string,
  ): Promise<{ typeId: string; cateId: string }> {
    const typeId = crypto.randomUUID();
    const cateId = crypto.randomUUID();
    await sql`INSERT INTO types (type_id, type_user_id, type_name, type_modules)
              VALUES (${typeId}, ${userId}, 'Task', '{tasks}')`.execute(db);
    await sql`INSERT INTO categories (cate_id, cate_user_id, cate_name, cate_type_id)
              VALUES (${cateId}, ${userId}, 'General', ${typeId})`.execute(db);
    return { typeId, cateId };
  }

  test("CRUD básico: insert + findById + listByUser", async () => {
    const userId = await seedUser();
    const stateId = await seedTaskState(userId);
    const { typeId } = await seedTypeAndCategory(userId);

    const taskId = crypto.randomUUID();
    await repository.insert({
      id: taskId,
      userId,
      title: "Tarea A",
      description: null,
      clientId: null,
      typeId,
      categoryId: null,
      stateId,
      kanbanOrder: 1024,
      dueDate: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    });

    const found = await repository.findById(taskId);
    expect(found?.title).toBe("Tarea A");

    const all = await repository.listByUser(userId);
    expect(all.map((t) => t.id)).toContain(taskId);
  });

  test("listByColumn filtra por userId + stateId y ordena por kanbanOrder", async () => {
    const userId = await seedUser();
    const stateId = await seedTaskState(userId);
    const { typeId } = await seedTypeAndCategory(userId);

    const ids = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    for (let i = 0; i < ids.length; i += 1) {
      await repository.insert({
        id: ids[i]!,
        userId,
        title: `Task ${i}`,
        description: null,
        clientId: null,
        typeId,
        categoryId: null,
        stateId,
        kanbanOrder: (i + 1) * 1024,
        dueDate: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        deletedAt: null,
      });
    }

    const column = await repository.listByColumn(userId, stateId);
    expect(column.map((t) => t.id)).toEqual(ids);
  });

  test("soft-delete excluye de listByUser pero conserva findById", async () => {
    const userId = await seedUser();
    const stateId = await seedTaskState(userId);
    const { typeId } = await seedTypeAndCategory(userId);

    const taskId = crypto.randomUUID();
    await repository.insert({
      id: taskId,
      userId,
      title: "Borrable",
      description: null,
      clientId: null,
      typeId,
      categoryId: null,
      stateId,
      kanbanOrder: 1024,
      dueDate: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    });

    await repository.softDelete(taskId);

    const all = await repository.listByUser(userId);
    expect(all.find((t) => t.id === taskId)).toBeUndefined();

    const direct = await repository.findById(taskId);
    expect(direct?.deletedAt).toBeInstanceOf(Date);
  });

  test("una task sin tipo se inserta con la columna en NULL (no se omite)", async () => {
    const userId = await seedUser();
    const stateId = await seedTaskState(userId);

    const taskId = crypto.randomUUID();
    await repository.insert({
      id: taskId,
      userId,
      title: "Sin tipo",
      description: null,
      clientId: null,
      typeId: null,
      categoryId: null,
      stateId,
      kanbanOrder: 1024,
      dueDate: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    });

    const stored = await sql<{ task_type_id: string | null }>`
      SELECT task_type_id FROM task WHERE task_id = ${taskId}
    `.execute(db);
    expect(stored.rows[0]?.task_type_id).toBeNull();

    const found = await repository.findById(taskId);
    expect(found?.typeId).toBeNull();
  });

  test("update con typeId null quita el tipo (y con undefined lo deja)", async () => {
    const userId = await seedUser();
    const stateId = await seedTaskState(userId);
    const { typeId } = await seedTypeAndCategory(userId);

    const taskId = crypto.randomUUID();
    await repository.insert({
      id: taskId,
      userId,
      title: "Con tipo",
      description: null,
      clientId: null,
      typeId,
      categoryId: null,
      stateId,
      kanbanOrder: 1024,
      dueDate: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    });

    // `undefined` = no tocar el campo.
    await repository.update(taskId, { title: "Otro título" });
    expect((await repository.findById(taskId))?.typeId).toBe(typeId);

    // `null` = quitar el tipo.
    await repository.update(taskId, { typeId: null });
    const found = await repository.findById(taskId);
    expect(found?.typeId).toBeNull();
    expect(found?.title).toBe("Otro título");
  });

  // ─── Campos lineales (migración 014) ─────────────────────────────────────

  test("los campos lineales de la task se escriben y se leen de vuelta", async () => {
    const userId = await seedUser();
    const stateId = await seedTaskState(userId);
    const projectId = await seedProject(userId);

    // El padre es otra task del mismo usuario (FK `task_parent_id`).
    const parentId = crypto.randomUUID();
    await repository.insert({
      id: parentId,
      userId,
      title: "Tarea padre",
      description: null,
      clientId: null,
      typeId: null,
      categoryId: null,
      stateId,
      kanbanOrder: 512,
      dueDate: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    });

    const startedAt = new Date("2026-01-02T10:00:00.000Z");
    const completedAt = new Date("2026-01-09T18:30:00.000Z");
    const taskId = crypto.randomUUID();
    await repository.insert({
      id: taskId,
      userId,
      title: "Tarea con campos lineales",
      description: "El texto de la tarea",
      clientId: null,
      typeId: null,
      categoryId: null,
      stateId,
      kanbanOrder: 1024,
      dueDate: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
      projectId,
      number: 7,
      identifier: "ACME-7",
      priority: 3,
      // NUMERIC(6,2) y NUMERIC(19,4) llegan de pg como strings.
      estimate: "6.50",
      parentId,
      startDate: "2026-01-05",
      startedAt,
      completedAt,
      canceledAt: null,
      archivedAt: null,
      billable: true,
      hourlyRate: "125.5000",
    });

    const found = await repository.findById(taskId);
    expect(found?.projectId).toBe(projectId);
    expect(found?.number).toBe(7);
    expect(found?.identifier).toBe("ACME-7");
    expect(found?.priority).toBe(3);
    expect(found?.estimate).toBe("6.50");
    expect(found?.parentId).toBe(parentId);
    expect(found?.startDate).toBe("2026-01-05");
    expect(found?.startedAt).toEqual(startedAt);
    expect(found?.completedAt).toEqual(completedAt);
    expect(found?.billable).toBe(true);
    expect(found?.hourlyRate).toBe("125.5000");
  });

  test("los campos lineales que no se escriben quedan en NULL y la prioridad en 0", async () => {
    const userId = await seedUser();
    const stateId = await seedTaskState(userId);

    const taskId = crypto.randomUUID();
    await repository.insert({
      id: taskId,
      userId,
      title: "Tarea sin campos lineales",
      description: null,
      clientId: null,
      typeId: null,
      categoryId: null,
      stateId,
      kanbanOrder: 1024,
      dueDate: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    });

    const found = await repository.findById(taskId);
    expect(found?.projectId).toBeNull();
    expect(found?.number).toBeNull();
    expect(found?.identifier).toBeNull();
    expect(found?.priority).toBe(0);
    expect(found?.estimate).toBeNull();
    expect(found?.parentId).toBeNull();
    expect(found?.startDate).toBeNull();
    expect(found?.startedAt).toBeNull();
    expect(found?.completedAt).toBeNull();
    expect(found?.canceledAt).toBeNull();
    expect(found?.archivedAt).toBeNull();
    expect(found?.billable).toBeNull();
    expect(found?.hourlyRate).toBeNull();
  });

  test("update escribe los campos lineales y `undefined` no los toca", async () => {
    const userId = await seedUser();
    const stateId = await seedTaskState(userId);

    const taskId = crypto.randomUUID();
    await repository.insert({
      id: taskId,
      userId,
      title: "Tarea a actualizar",
      description: null,
      clientId: null,
      typeId: null,
      categoryId: null,
      stateId,
      kanbanOrder: 1024,
      dueDate: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    });

    await repository.update(taskId, {
      priority: 5,
      estimate: "2.25",
      billable: true,
      startDate: "2026-03-01",
    });

    const updated = await repository.findById(taskId);
    expect(updated?.priority).toBe(5);
    expect(updated?.estimate).toBe("2.25");
    expect(updated?.billable).toBe(true);
    expect(updated?.startDate).toBe("2026-03-01");

    // `undefined` = no tocar el campo: los valores siguen ahí.
    await repository.update(taskId, { title: "Otro título" });
    const untouched = await repository.findById(taskId);
    expect(untouched?.title).toBe("Otro título");
    expect(untouched?.priority).toBe(5);
    expect(untouched?.estimate).toBe("2.25");
    expect(untouched?.startDate).toBe("2026-03-01");
  });

  test("el vector de búsqueda lo calcula la base: el adapter no lo escribe", async () => {
    const userId = await seedUser();
    const stateId = await seedTaskState(userId);

    const taskId = crypto.randomUUID();
    await repository.insert({
      id: taskId,
      userId,
      title: "Design the invoice",
      description: "billing flow of the month",
      clientId: null,
      typeId: null,
      categoryId: null,
      stateId,
      kanbanOrder: 1024,
      dueDate: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    });

    // `task_search` es una columna GENERATED: Postgres la calcula y
    // rechaza cualquier escritura. Si el adapter la escribiera, el insert
    // fallaría; que el vector tenga las palabras del título y de la
    // descripción prueba que lo calculó la base.
    const stored = await sql<{ task_search: string }>`
      SELECT task_search::text AS task_search FROM task WHERE task_id = ${taskId}
    `.execute(db);

    const search = stored.rows[0]?.task_search ?? "";
    expect(search).toContain("design");
    expect(search).toContain("invoice");
    expect(search).toContain("billing");
  });

  test("el vector de búsqueda no se puede escribir (garantía de tipo)", () => {
    // `task_search` es GENERATED: Postgres rechaza la escritura. El tipo
    // lo dice también (`GeneratedAlways` = `ColumnType<string, never,
    // never>`), así que un caller no puede intentarlo.
    //
    // Una garantía de tipos no se puede observar en runtime: se fija con
    // `@ts-expect-error`. Si el tipo dejara de proteger la columna, la
    // directiva quedaría sin uso y `tsc` (el lint de la API) fallaría.
    const forbidden = async () => {
      await db
        .insertInto("task")
        .values({
          task_id: crypto.randomUUID(),
          task_user_id: crypto.randomUUID(),
          task_title: "No se puede escribir",
          task_tast_id: crypto.randomUUID(),
          task_kanban_order: 1024,
          // @ts-expect-error `task_search` es GENERATED: el tipo no la deja escribir.
          task_search: "escrito a mano",
        })
        .execute();

      await db
        .updateTable("task")
        .set({
          // @ts-expect-error `task_search` es GENERATED: el tipo no la deja escribir.
          task_search: "escrito a mano",
        })
        .execute();
    };

    expect(typeof forbidden).toBe("function");
  });

  // El adapter de los estados no tiene archivo de test propio entre las
  // superficies de este cambio: la prueba de la categoría vive acá.
  test("la categoría del estado se escribe y se lee de vuelta", async () => {
    const userId = await seedUser();

    const stateId = crypto.randomUUID();
    await stateRepository.insert({
      id: stateId,
      userId,
      name: "Cancelado",
      order: 7,
      color: null,
      category: "canceled",
      createdAt: new Date(),
      deletedAt: null,
    });

    const found = await stateRepository.findById(stateId);
    expect(found?.category).toBe("canceled");

    // Sin categoría, la base pone la suya (`unstarted`).
    const otherId = crypto.randomUUID();
    await stateRepository.insert({
      id: otherId,
      userId,
      name: "Sin categoría",
      order: 8,
      color: null,
      createdAt: new Date(),
      deletedAt: null,
    });
    const other = await stateRepository.findById(otherId);
    expect(other?.category).toBe("unstarted");

    await stateRepository.update(otherId, { category: "started" });
    const updated = await stateRepository.findById(otherId);
    expect(updated?.category).toBe("started");
  });
});
