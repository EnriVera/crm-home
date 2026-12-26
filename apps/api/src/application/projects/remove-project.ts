import type { ProjectRepository } from "../../domain/ports/project-repository";
import type { ProjectRow } from "../../domain/types";
import { ProjectNotFound } from "./errors";

export interface RemoveProjectInput {
  userId: string;
  projectId: string;
}

export interface RemoveProjectDependencies {
  projectRepository: ProjectRepository;
}

/**
 * The use case: delete a project (soft-delete).
 *
 * Unlike `archive`, here the project leaves the table for every read: the
 * repository sets `proj_deleted_at`. It is the same convention as the rest
 * of the entities of the repository.
 *
 * One consequence of the index `uq_project_user_key` (PRD-v5 §12.2), which
 * only covers the projects that are not deleted: when a project is deleted
 * its key is free and another project can use it.
 */
export class RemoveProject {
  constructor(private readonly deps: RemoveProjectDependencies) {}

  async execute(input: RemoveProjectInput): Promise<ProjectRow> {
    try {
      return await this.deps.projectRepository.softDelete(input);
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
