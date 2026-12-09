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
 * Caso de uso: archivar un proyecto.
 *
 * Archivar NO borra nada: el proyecto, sus tareas y el historial de sus
 * identificadores siguen ahí. Lo que cambia es el estado, que pasa a
 * `canceled` — el único estado de PRD-v5 §8.1 que significa "este proyecto
 * ya no está en juego" sin afirmar que el objetivo se haya cumplido (eso es
 * `completed`, y lo declara el usuario con `update`).
 *
 * El estado es reversible: `update` con `proj_status` vuelve a poner el
 * proyecto en `active`.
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
