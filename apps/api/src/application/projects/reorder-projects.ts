import type { ProjectRepository } from "../../domain/ports/project-repository";
import type { TransactionManager } from "../../domain/ports/transaction-manager";
import type { ProjectRow } from "../../domain/types";
import { ProjectNotFound } from "./errors";

export interface ReorderProjectsInput {
  userId: string;
  /** The new order of every project that moves. */
  orders: Array<{ projectId: string; order: number }>;
}

export interface ReorderProjectsDependencies {
  projectRepository: ProjectRepository;
  transactionManager: TransactionManager;
}

/**
 * Caso de uso: reordenar los proyectos del usuario.
 *
 * A diferencia del reorder de las columnas del kanban, acá el reorden es
 * parcial: el usuario mueve un proyecto entre los que ve y el resto queda
 * como estaba. Por eso no se exige que el set de ids cubra todos los
 * proyectos.
 *
 * Los ids que no pertenecen al usuario (o que no existen) se rechazan antes
 * de escribir: un reorden parcial que se aplicara a medias dejaría la
 * lista en un estado que el usuario no pidió.
 *
 * La escritura corre dentro de una transacción: o se escriben todos los
 * órdenes o ninguno.
 */
export class ReorderProjects {
  constructor(private readonly deps: ReorderProjectsDependencies) {}

  async execute(input: ReorderProjectsInput): Promise<ProjectRow[]> {
    const projects = await this.deps.projectRepository.list({
      userId: input.userId,
      search: "",
    });
    const known = new Set(projects.map((project) => project.id));

    for (const { projectId } of input.orders) {
      if (!known.has(projectId)) {
        throw new ProjectNotFound();
      }
    }

    return this.deps.transactionManager.run(async (trx) => {
      const updated: ProjectRow[] = [];
      for (const { projectId, order } of input.orders) {
        updated.push(
          await this.deps.projectRepository.setOrder({
            userId: input.userId,
            projectId,
            order,
            trx,
          }),
        );
      }
      return updated;
    });
  }
}
