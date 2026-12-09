import {
  ProjectKeyConflictError,
  type ProjectRepository,
} from "../../domain/ports/project-repository";
import type { DataColor, ProjectRow, ProjectStatus } from "../../domain/types";
import { normalizeAmount } from "../shared/money";
import { InvalidProjectInput, ProjectKeyTaken } from "./errors";
import { isValidProjectKey, normalizeProjectKey } from "./project-key";

export interface CreateProjectInput {
  userId: string;
  name: string;
  /** 2 to 5 letters. It is normalised (trim + uppercase) before it is stored. */
  key: string;
  description: string | null;
  clientId: string | null;
  /** `YYYY-MM-DD`. */
  startDate: string | null;
  /** `YYYY-MM-DD`. */
  targetDate: string | null;
  color: DataColor | null;
  icon: string | null;
  /** NUMERIC(19,4) as a string. `null` = the project has no rate of its own. */
  hourlyRate: string | null;
}

export interface CreateProjectDependencies {
  projectRepository: ProjectRepository;
}

/** A rate is a decimal string with up to 4 fraction digits. */
const RATE_PATTERN = /^\d+(\.\d{1,4})?$/;

/**
 * Caso de uso: crear un proyecto.
 *
 * Pasos:
 * 1. Validar el input (el contrato ya lo hace, pero un caller directo —un
 *    seeder, un job— puede saltárselo).
 * 2. Normalizar la clave (trim + mayúsculas) y comprobar el formato de
 *    PRD-v5 §8.1: 2 a 5 letras mayúsculas.
 * 3. Comprobar que la clave esté libre entre los proyectos del usuario. La
 *    unicidad la impone el índice `uq_project_user_key`; esta comprobación
 *    existe para poder responder 409 con un mensaje claro en lugar de
 *    dejar que la base rechace el INSERT.
 * 4. Insertar al final de la lista del usuario (`order` = último + 1).
 *
 * La clave no se puede cambiar después (es el prefijo del identificador de
 * las tareas del proyecto, D-v5-6), y la tarifa que se guarda es la del
 * proyecto: la tarifa efectiva se resuelve por cascada y se copia a la
 * entrada de tiempo cuando se cierra (D-v5-8).
 */
export class CreateProject {
  constructor(private readonly deps: CreateProjectDependencies) {}

  async execute(input: CreateProjectInput): Promise<ProjectRow> {
    const name = input.name.trim();
    if (name.length === 0 || name.length > 100) {
      throw new InvalidProjectInput("project name must be 1-100 chars");
    }

    const key = normalizeProjectKey(input.key);
    if (!isValidProjectKey(key)) {
      throw new InvalidProjectInput(
        "project key must be 2-5 uppercase letters",
      );
    }

    if (input.description !== null && input.description.length > 500) {
      throw new InvalidProjectInput("project description exceeds 500 chars");
    }
    if (input.icon !== null && input.icon.length > 50) {
      throw new InvalidProjectInput("project icon exceeds 50 chars");
    }

    let hourlyRate: string | null = null;
    if (input.hourlyRate !== null) {
      const rate = input.hourlyRate.trim();
      if (!RATE_PATTERN.test(rate)) {
        throw new InvalidProjectInput(
          "project hourly rate must be a decimal string with up to 4 fraction digits",
        );
      }
      hourlyRate = normalizeAmount(rate);
    }

    const taken = await this.deps.projectRepository.findByKey({
      userId: input.userId,
      key,
    });
    if (taken) {
      throw new ProjectKeyTaken(`project key "${key}" is already taken`);
    }

    const order = await this.deps.projectRepository.nextOrder({
      userId: input.userId,
    });

    try {
      return await this.deps.projectRepository.insert({
        userId: input.userId,
        name,
        key,
        description: input.description,
        clientId: input.clientId,
        status: "planned",
        startDate: input.startDate,
        targetDate: input.targetDate,
        color: input.color,
        icon: input.icon,
        hourlyRate,
        order,
      });
    } catch (error) {
      // Two concurrent creates of the same key: the unique index refuses
      // the second one. It is the same conflict as the check above.
      if (error instanceof ProjectKeyConflictError) {
        throw new ProjectKeyTaken(`project key "${key}" is already taken`);
      }
      throw error;
    }
  }
}
