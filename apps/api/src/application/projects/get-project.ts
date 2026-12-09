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
 * Caso de uso: leer un proyecto por id.
 *
 * Devuelve `null` si el proyecto no existe, fue borrado o es de otro
 * usuario (el repositorio filtra siempre por usuario).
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
