import { beforeEach, describe, expect, test } from "bun:test";
import {
  FakeIdGenerator,
  FixedClock,
  InMemoryTaskIdentifierAssigner,
  InMemoryTaskRepository,
  InMemoryTaskStateRepository,
  InMemoryTransactionManager,
  makeTaskState,
} from "./test-helpers";
import { KANBAN_DEFAULT_STEP } from "./constants";
import { CreateTask } from "./create-task";
import { TaskStateNotFound } from "./errors";

const NOW = new Date("2026-01-01T00:00:00.000Z");

describe("CreateTask", () => {
  let taskRepo: InMemoryTaskRepository;
  let stateRepo: InMemoryTaskStateRepository;
  let idGen: FakeIdGenerator;
  let transactionManager: InMemoryTransactionManager;
  let assigner: InMemoryTaskIdentifierAssigner;
  let sut: CreateTask;

  beforeEach(() => {
    taskRepo = new InMemoryTaskRepository();
    stateRepo = new InMemoryTaskStateRepository();
    idGen = new FakeIdGenerator();
    transactionManager = new InMemoryTransactionManager();
    assigner = new InMemoryTaskIdentifierAssigner();
    sut = new CreateTask({
      taskRepository: taskRepo,
      taskStateRepository: stateRepo,
      idGenerator: idGen,
      clock: new FixedClock(NOW),
      transactionManager,
      taskIdentifierAssigner: assigner,
    });
  });

  test("crea la task al final de la columna Pendiente con order = KANBAN_DEFAULT_STEP cuando está vacía", async () => {
    await stateRepo.insert(makeTaskState({ id: "state-1" }));

    const result = await sut.execute({
      userId: "u1",
      title: "Mi primer task",
      typeId: "type-1",
      stateId: "state-1",
    });

    expect(result.id).toBe("id-0001");
    expect(result.kanbanOrder).toBe(KANBAN_DEFAULT_STEP);
    expect(result.createdAt).toEqual(NOW);
    expect(result.title).toBe("Mi primer task");

    const stored = await taskRepo.findById("id-0001");
    expect(stored?.stateId).toBe("state-1");
  });

  test("ordena al final con max + KANBAN_DEFAULT_STEP cuando la columna no está vacía", async () => {
    await stateRepo.insert(makeTaskState({ id: "state-1" }));
    await taskRepo.insert({
      id: "id-existing",
      userId: "u1",
      title: "Existing",
      description: null,
      clientId: null,
      typeId: "type-1",
      categoryId: null,
      stateId: "state-1",
      kanbanOrder: 1024,
      dueDate: null,
      createdAt: new Date(0),
      updatedAt: new Date(0),
      deletedAt: null,
    });
    idGen = new FakeIdGenerator(); // reset counter
    sut = new CreateTask({
      taskRepository: taskRepo,
      taskStateRepository: stateRepo,
      idGenerator: idGen,
      clock: new FixedClock(NOW),
      transactionManager,
      taskIdentifierAssigner: assigner,
    });

    const result = await sut.execute({
      userId: "u1",
      title: "Nuevo",
      typeId: "type-1",
      stateId: "state-1",
    });

    expect(result.kanbanOrder).toBe(1024 + KANBAN_DEFAULT_STEP);
  });

  test("lanza TaskStateNotFound si la stateId no existe", async () => {
    await expect(
      sut.execute({
        userId: "u1",
        title: "X",
        typeId: "type-1",
        stateId: "ghost",
      }),
    ).rejects.toBeInstanceOf(TaskStateNotFound);
  });

  test("lanza TaskStateNotFound si la state pertenece a otro usuario", async () => {
    await stateRepo.insert(makeTaskState({ id: "state-1", userId: "u2" }));
    await expect(
      sut.execute({
        userId: "u1",
        title: "X",
        typeId: "type-1",
        stateId: "state-1",
      }),
    ).rejects.toBeInstanceOf(TaskStateNotFound);
  });

  test("crea la task SIN tipo (PRD-v5 §12.1-3: el tipo es opcional)", async () => {
    await stateRepo.insert(makeTaskState({ id: "state-1" }));

    const result = await sut.execute({
      userId: "u1",
      title: "Quick capture",
      typeId: null,
      stateId: "state-1",
    });

    expect(result.typeId).toBeNull();
    const stored = await taskRepo.findById(result.id);
    expect(stored?.typeId).toBeNull();
  });

  test("sin tipo, la categoría se ignora (la categoría pertenece a un tipo)", async () => {
    await stateRepo.insert(makeTaskState({ id: "state-1" }));

    const result = await sut.execute({
      userId: "u1",
      title: "Quick capture",
      typeId: null,
      categoryId: "cate-1",
      stateId: "state-1",
    });

    expect(result.categoryId).toBeNull();
  });

  // ─── El número y el identificador (S6, S6b, S12) ────────────────────────

  test("la task recibe el número y el identificador de la cuenta", async () => {
    await stateRepo.insert(makeTaskState({ id: "state-1" }));

    const result = await sut.execute({
      userId: "u1",
      title: "Con nombre",
      typeId: "type-1",
      stateId: "state-1",
    });

    expect(result.number).toBe(1);
    expect(result.identifier).toBe("CRM-1");
    expect(result.projectId).toBeNull();

    const stored = await taskRepo.findById(result.id);
    expect(stored?.identifier).toBe("CRM-1");
    expect(stored?.number).toBe(1);
  });

  test("una task dentro de un proyecto toma la key del proyecto", async () => {
    await stateRepo.insert(makeTaskState({ id: "state-1" }));
    assigner.projectKeys.set("proj-1", "ACME");

    const result = await sut.execute({
      userId: "u1",
      title: "Del proyecto",
      typeId: "type-1",
      stateId: "state-1",
      projectId: "proj-1",
    });

    expect(result.identifier).toBe("ACME-1");
    expect(result.number).toBe(1);
    expect(result.projectId).toBe("proj-1");
  });

  test("el identificador se guarda en MAYÚSCULAS (S12)", async () => {
    await stateRepo.insert(makeTaskState({ id: "state-1" }));
    assigner.accountKeys.set("u1", "crm");
    assigner.projectKeys.set("proj-1", "web");

    const loose = await sut.execute({
      userId: "u1",
      title: "Suelta",
      typeId: "type-1",
      stateId: "state-1",
    });
    const inProject = await sut.execute({
      userId: "u1",
      title: "En proyecto",
      typeId: "type-1",
      stateId: "state-1",
      projectId: "proj-1",
    });

    expect(loose.identifier).toBe("CRM-1");
    expect(inProject.identifier).toBe("WEB-1");
  });

  test("la cuenta y un proyecto con la MISMA key comparten el espacio de números (S6b)", async () => {
    await stateRepo.insert(makeTaskState({ id: "state-1" }));
    // El owner decidió que un proyecto puede llevar la key de la cuenta
    // (L11): los dos contadores sirven el mismo espacio.
    assigner.accountKeys.set("u1", "CRM");
    assigner.projectKeys.set("proj-1", "CRM");

    const loose = await sut.execute({
      userId: "u1",
      title: "Suelta",
      typeId: "type-1",
      stateId: "state-1",
    });
    const inProject = await sut.execute({
      userId: "u1",
      title: "En proyecto",
      typeId: "type-1",
      stateId: "state-1",
      projectId: "proj-1",
    });

    expect(loose.identifier).toBe("CRM-1");
    expect(inProject.identifier).toBe("CRM-2");
    expect(inProject.number).toBe(2);
  });

  test("el reparto del identificador y el insert comparten la MISMA transacción (S6)", async () => {
    await stateRepo.insert(makeTaskState({ id: "state-1" }));

    await sut.execute({
      userId: "u1",
      title: "Con nombre",
      typeId: "type-1",
      stateId: "state-1",
    });

    expect(transactionManager.transactions).toHaveLength(1);
    const trx = transactionManager.transactions[0];
    expect(assigner.transactions).toHaveLength(1);
    expect(assigner.transactions[0]).toBe(trx);
    expect(taskRepo.insertTransactions).toHaveLength(1);
    expect(taskRepo.insertTransactions[0]).toBe(trx);
  });
});
