import { beforeEach, describe, expect, test } from "bun:test";
import { InMemoryTaskRepository, makeTask } from "./test-helpers";
import { ListTasks } from "./list-tasks";
import type { TaskRepository } from "../../domain/ports/task-repository";
import type { Transaction } from "../../domain/ports/transaction";
import type { TaskRow } from "../../domain/types";

/**
 * Repo que registra lo que el caso de uso le pide y devuelve filas fijas.
 *
 * El filtro de búsqueda lo aplica el REPOSITORIO (la base), no el caso de
 * uso: este fake devuelve siempre las mismas filas y deja ver que el
 * término viaja hasta el repositorio.
 */
class RecordingTaskRepository implements TaskRepository {
  readonly calls: Array<{ userId: string; search: string | undefined }> = [];

  constructor(private readonly rows: TaskRow[]) {}

  async listByUser(
    userId: string,
    _trx?: Transaction,
    search?: string,
  ): Promise<TaskRow[]> {
    this.calls.push({ userId, search });
    return this.rows.filter((r) => r.userId === userId && !r.deletedAt);
  }

  // Los demás métodos no se usan en este test.
  async findById(): Promise<TaskRow | undefined> {
    throw new Error("findById no se usa en este test");
  }
  async listByColumn(): Promise<TaskRow[]> {
    throw new Error("listByColumn no se usa en este test");
  }
  async insert(): Promise<void> {
    throw new Error("insert no se usa en este test");
  }
  async update(): Promise<void> {
    throw new Error("update no se usa en este test");
  }
  async softDelete(): Promise<void> {
    throw new Error("softDelete no se usa en este test");
  }
  async moveTask(): Promise<void> {
    throw new Error("moveTask no se usa en este test");
  }
  async rebalanceColumn(): Promise<void> {
    throw new Error("rebalanceColumn no se usa en este test");
  }
  async persistOrders(): Promise<void> {
    throw new Error("persistOrders no se usa en este test");
  }
}

describe("ListTasks", () => {
  let repo: InMemoryTaskRepository;
  let sut: ListTasks;

  beforeEach(() => {
    repo = new InMemoryTaskRepository();
    sut = new ListTasks({ taskRepository: repo });
  });

  test("devuelve todas las tasks del usuario cuando no hay search", async () => {
    await repo.insert(makeTask({ id: "t1", title: "Alpha" }));
    await repo.insert(makeTask({ id: "t2", title: "Beta" }));

    const result = await sut.execute({ userId: "u1" });
    expect(result.map((r) => r.id).sort()).toEqual(["t1", "t2"]);
  });

  test("excluye tasks de otros usuarios", async () => {
    await repo.insert(makeTask({ id: "t1", userId: "u1", title: "Mine" }));
    await repo.insert(makeTask({ id: "t2", userId: "u2", title: "Theirs" }));

    const result = await sut.execute({ userId: "u1" });
    expect(result.map((r) => r.id)).toEqual(["t1"]);
  });

  test("el término de búsqueda se lo pasa al repositorio (lo filtra la base)", async () => {
    const recorder = new RecordingTaskRepository([
      makeTask({ id: "t1", title: "Buy groceries" }),
      makeTask({ id: "t2", title: "Pay rent" }),
    ]);
    const sutWithRecorder = new ListTasks({ taskRepository: recorder });

    const result = await sutWithRecorder.execute({
      userId: "u1",
      search: "GROCERIES",
    });

    // El término viaja al repositorio, que es quien lo filtra en la base.
    expect(recorder.calls).toEqual([{ userId: "u1", search: "GROCERIES" }]);
    // Y el caso de uso NO filtra en memoria: devuelve lo que el
    // repositorio devolvió.
    expect(result.map((r) => r.id).sort()).toEqual(["t1", "t2"]);
  });

  test("sin término, el repositorio recibe undefined", async () => {
    const recorder = new RecordingTaskRepository([
      makeTask({ id: "t1", title: "Buy groceries" }),
    ]);
    const sutWithRecorder = new ListTasks({ taskRepository: recorder });

    await sutWithRecorder.execute({ userId: "u1" });

    expect(recorder.calls).toEqual([{ userId: "u1", search: undefined }]);
  });
});
