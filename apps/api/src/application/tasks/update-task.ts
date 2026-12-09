import type { TaskRepository } from "../../domain/ports/task-repository";
import type { TaskPatch, TaskRow } from "../../domain/types";
import { TaskNotFound } from "./errors";

export interface UpdateTaskInput {
  userId: string;
  taskId: string;
  patch: TaskPatch;
}

export interface UpdateTaskDependencies {
  taskRepository: TaskRepository;
}

/**
 * Caso de uso: actualizar campos provistos en `patch` sobre una task existente.
 * Valida ownership por userId.
 *
 * Regla de dominio: una task sin tipo no tiene categoría (la categoría
 * pertenece a un tipo). Por eso, cuando el patch quita el tipo, la
 * categoría se limpia con él — si no, la task quedaría con una categoría
 * de un tipo que ya no tiene.
 */
export class UpdateTask {
  constructor(private readonly deps: UpdateTaskDependencies) {}

  async execute(input: UpdateTaskInput): Promise<TaskRow> {
    const current = await this.deps.taskRepository.findById(input.taskId);
    if (!current || current.userId !== input.userId) {
      throw new TaskNotFound();
    }
    const patch =
      input.patch.typeId === null
        ? { ...input.patch, categoryId: null }
        : input.patch;
    await this.deps.taskRepository.update(input.taskId, patch);
    const updated = await this.deps.taskRepository.findById(input.taskId);
    return updated!;
  }
}
