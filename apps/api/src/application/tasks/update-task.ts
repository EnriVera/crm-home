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
 * The use case: update the fields given in `patch` over an existing task.
 * It validates the ownership by userId.
 *
 * The rule of the domain: a task without type has no category (the
 * category belongs to a type). That is why, when the patch removes the
 * type, the category is cleared with it, otherwise the task would end with
 * a category of a type it does not have any more.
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
