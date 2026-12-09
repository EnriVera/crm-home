import type { Clock } from "../../domain/ports/clock";
import type { IdGenerator } from "../../domain/ports/id-generator";
import type { TaskRepository } from "../../domain/ports/task-repository";
import type { TaskStateRepository } from "../../domain/ports/task-state-repository";
import type { TaskRow } from "../../domain/types";
import { KANBAN_DEFAULT_STEP } from "./constants";
import { TaskStateNotFound } from "./errors";

export interface CreateTaskInput {
  userId: string;
  title: string;
  description?: string | null;
  clientId?: string | null;
  /**
   * The type of the task. `null` = the task is created without a type
   * (PRD-v5 §12.1-3: the type is optional, quick capture wins).
   */
  typeId: string | null;
  categoryId?: string | null;
  stateId: string;
  /** Vencimiento (TIMESTAMPTZ). `null`/undefined = la task no vence. */
  dueDate?: Date | null;
}

export interface CreateTaskDependencies {
  taskRepository: TaskRepository;
  taskStateRepository: TaskStateRepository;
  idGenerator: IdGenerator;
  clock: Clock;
}

/**
 * Caso de uso: crear una task al FINAL de la columna destino.
 *
 * Pasos:
 * 1. Validar que `stateId` existe.
 * 2. Calcular `kanbanOrder` = appendOrder(columna) (max + KANBAN_DEFAULT_STEP).
 * 3. Construir `TaskRow` con id (idGenerator) y timestamps (clock).
 * 4. Insertar.
 *
 * Si la columna está vacía, el orden inicial = `KANBAN_DEFAULT_STEP` (1024).
 */
export class CreateTask {
  constructor(private readonly deps: CreateTaskDependencies) {}

  async execute(input: CreateTaskInput): Promise<TaskRow> {
    const state = await this.deps.taskStateRepository.findById(input.stateId);
    if (!state || state.userId !== input.userId) {
      throw new TaskStateNotFound();
    }

    const column = await this.deps.taskRepository.listByColumn(
      input.userId,
      input.stateId,
    );
    const maxOrder = column.reduce(
      (acc, row) => Math.max(acc, row.kanbanOrder),
      0,
    );
    const order =
      column.length === 0
        ? KANBAN_DEFAULT_STEP
        : maxOrder + KANBAN_DEFAULT_STEP;

    const now = this.deps.clock.now();
    // A task without a type has no category: the category belongs to a
    // type (`categories.cate_type_id`), so a category without its type is
    // not representable. The category is dropped instead of rejected —
    // quick capture must not fail over a field the user did not choose.
    const typeId = input.typeId ?? null;
    const categoryId = typeId === null ? null : input.categoryId ?? null;
    const row: TaskRow = {
      id: this.deps.idGenerator.generate(),
      userId: input.userId,
      title: input.title,
      description: input.description ?? null,
      clientId: input.clientId ?? null,
      typeId,
      categoryId,
      stateId: input.stateId,
      kanbanOrder: order,
      dueDate: input.dueDate ?? null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };

    await this.deps.taskRepository.insert(row);
    return row;
  }
}
