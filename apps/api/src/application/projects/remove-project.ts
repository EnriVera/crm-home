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
 * Caso de uso: borrar un proyecto (soft-delete).
 *
 * A diferencia de `archive`, acá el proyecto sale de la tabla para toda
 * lectura: el repositorio setea `proj_deleted_at`. Es la misma convención
 * que el resto de las entidades del repositorio.
 *
 * Una consecuencia del índice `uq_project_user_key` (PRD-v5 §12.2), que
 * sólo cubre los proyectos no borrados: al borrar un proyecto su clave
 * queda libre y otro proyecto puede usarla.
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
