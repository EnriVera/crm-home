import type { ProjectRepository } from "../../domain/ports/project-repository";
import type { ProjectRow, ProjectStatus } from "../../domain/types";

export interface ListProjectsInput {
  userId: string;
  search: string;
  /** Absent = every status. */
  status?: ProjectStatus;
}

export interface ListProjectsDependencies {
  projectRepository: ProjectRepository;
}

/**
 * Caso de uso: listar los proyectos del usuario.
 *
 * The list is ordered by the manual order (`proj_order`), which is what the
 * `reorder` procedure writes. The search matches the name and the key, so
 * the user can find a project by the prefix its identifiers carry.
 */
export class ListProjects {
  constructor(private readonly deps: ListProjectsDependencies) {}

  async execute(input: ListProjectsInput): Promise<ProjectRow[]> {
    return this.deps.projectRepository.list({
      userId: input.userId,
      search: input.search.trim(),
      ...(input.status ? { status: input.status } : {}),
    });
  }
}
