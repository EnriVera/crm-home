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
 * The use case: create a project.
 *
 * The validation of the contract is repeated here (defence in depth: a
 * direct caller, a seeder or a job, can skip it), the key is normalised
 * (trim and uppercase) and checked against PRD-v5 §8.1, and the uniqueness
 * is checked before the insert so the conflict can be answered with a 409
 * instead of letting the database refuse the INSERT.
 *
 * The key cannot change afterwards (it is the prefix of the task identifier
 * of the project, D-v5-6), and the rate that is stored is the one of the
 * project: the effective rate is resolved by cascade and is copied to the
 * time entry when it closes (D-v5-8).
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
