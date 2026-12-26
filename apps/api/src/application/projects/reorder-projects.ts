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
 * The use case: reorder the projects of the user.
 *
 * Unlike the reorder of the kanban columns, the reorder here is partial:
 * the user moves a project among the ones they see and the rest stays as it
 * was. That is why the set of ids does not have to cover every project.
 *
 * The ids that do not belong to the user (or that do not exist) are
 * rejected before writing: a partial reorder that was applied halfway
 * would leave the list in a state the user did not ask for.
 *
 * The write runs inside a transaction: either every order is written or
 * none.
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
