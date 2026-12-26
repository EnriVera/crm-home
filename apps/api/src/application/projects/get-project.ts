import type { ProjectRepository } from "../../domain/ports/project-repository";
import type { ProjectRow } from "../../domain/types";

export interface GetProjectInput {
  userId: string;
  projectId: string;
}

export interface GetProjectDependencies {
  projectRepository: ProjectRepository;
}

/**
 * The use case: read a project by id.
 *
 * It returns `null` if the project does not exist, was deleted or belongs
 * to another user (the repository always filters by user).
 */
export class GetProject {
  constructor(private readonly deps: GetProjectDependencies) {}

  async execute(input: GetProjectInput): Promise<ProjectRow | null> {
    return this.deps.projectRepository.findById({
      userId: input.userId,
      projectId: input.projectId,
    });
  }
}
