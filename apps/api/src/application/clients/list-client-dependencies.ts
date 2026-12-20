import type { TaskRepository } from "../../domain/ports/task-repository";

export interface ListClientDependenciesInput {
  userId: string;
  clientId: string;
}

export interface ListClientDependenciesDependencies {
  taskRepository: TaskRepository;
}

export interface ClientDependency {
  taskId: string;
  taskTitle: string;
}

/**
 * Caso de uso: qué tiene enganchado un cliente (PRD-v2 §8.5).
 *
 * El criterio de aceptación pide que borrar un cliente con tareas o
 * movimientos activos pida una confirmación explícita que LISTE las
 * dependencias. En la DB el link a `client` no es solo `task_clie_id`:
 * desde la migración `015_movement_client` los movimientos de dinero
 * también llevan cliente (`inco_clie_id`, `expe_clie_id`, nullable y sin
 * FK) y `transfer` no tiene columna de cliente. Este caso de uso lista
 * las tareas del usuario que apuntan a ese cliente, que es lo que
 * devuelve `/rpc/clients/dependencies`.
 */
export class ListClientDependencies {
  constructor(private readonly deps: ListClientDependenciesDependencies) {}

  async execute(input: ListClientDependenciesInput): Promise<{
    dependencies: ClientDependency[];
    total: number;
  }> {
    const tasks = await this.deps.taskRepository.listByUser(input.userId);
    const attached = tasks.filter((task) => task.clientId === input.clientId);
    return {
      dependencies: attached.map((task) => ({
        taskId: task.id,
        taskTitle: task.title,
      })),
      total: attached.length,
    };
  }
}
