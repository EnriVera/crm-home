import type { TaskRepository } from "../../domain/ports/task-repository";
import type { TaskRow } from "../../domain/types";

export interface ListTasksInput {
 userId: string;
 search?: string;
}

export interface ListTasksDependencies {
 taskRepository: TaskRepository;
}

/**
 * Caso de uso: listar las tasks del usuario, opcionalmente filtradas por un
 * término de búsqueda.
 *
 * El filtro NO lo aplica este caso de uso: lo aplica el repositorio, en la
 * base. La migración `014` dejó la columna `task_search` (un TSVECTOR
 * generado con `to_tsvector('simple', título || ' ' || descripción)`) con su
 * índice GIN `idx_task_search`, así que la base filtra y no hace falta traer
 * todas las tasks del usuario al proceso para descartarlas ahí.
 *
 * Devuelve `TaskRow[]` (shape de dominio). Soft-deleted se excluyen en el adapter.
 */
export class ListTasks {
 constructor(private readonly deps: ListTasksDependencies) {}

 async execute(input: ListTasksInput): Promise<TaskRow[]> {
  return this.deps.taskRepository.listByUser(
   input.userId,
   undefined,
   input.search,
  );
 }
}
