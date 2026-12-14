import type { ProjectRepository } from "../../domain/ports/project-repository";
import type { ProjectRow } from "../../domain/types";
import { ProjectNotFound } from "./errors";

export interface ArchiveProjectInput {
  userId: string;
  projectId: string;
}

export interface ArchiveProjectDependencies {
  projectRepository: ProjectRepository;
}

/**
 * The use case: archive a project.
 *
 * Archiving deletes nothing: the project, its tasks and the history of its
 * identifiers are still there. What changes is the status, which becomes
 * `canceled`, the only status of PRD-v5 §8.1 that means "this project is
 * not in play any more" without claiming that the goal was met (that is
 * `completed`, and the user declares it with `update`).
 *
 * The status is reversible: `update` with `proj_status` puts the project
 * back in `active`.
 */
export class ArchiveProject {
  constructor(private readonly deps: ArchiveProjectDependencies) {}

  async execute(input: ArchiveProjectInput): Promise<ProjectRow> {
    try {
      return await this.deps.projectRepository.update({
        userId: input.userId,
        projectId: input.projectId,
        status: "canceled",
      });
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message.includes("no result") ||
          error.message.includes("not found"))
      ) {
        throw new ProjectNotFound();
      }
      throw error;
    }
  }
}
