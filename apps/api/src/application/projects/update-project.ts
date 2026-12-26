import type { ProjectRepository } from "../../domain/ports/project-repository";
import type { DataColor, ProjectRow, ProjectStatus } from "../../domain/types";
import { normalizeAmount } from "../shared/money";
import { InvalidProjectInput, ProjectNotFound } from "./errors";

export interface UpdateProjectInput {
  userId: string;
  projectId: string;
  name?: string;
  description?: string | null;
  clientId?: string | null;
  status?: ProjectStatus;
  /** `YYYY-MM-DD`. */
  startDate?: string | null;
  /** `YYYY-MM-DD`. */
  targetDate?: string | null;
  color?: DataColor | null;
  icon?: string | null;
  hourlyRate?: string | null;
}

export interface UpdateProjectDependencies {
  projectRepository: ProjectRepository;
}

/** A rate is a decimal string with up to 4 fraction digits. */
const RATE_PATTERN = /^\d+(\.\d{1,4})?$/;

/**
 * The use case: update a project partially.
 *
 * Only the fields that are provided are written: `undefined` leaves the
 * field as it is and `null` empties it. The two states are different and
 * the repository tells them apart with `!== undefined`.
 *
 * The key cannot change (it is the prefix of the task identifier of the
 * project, D-v5-6), and that is why it is not part of the input.
 *
 * If the project does not exist, was deleted or belongs to another user,
 * the repository updates no row: that becomes a `ProjectNotFound`.
 */
export class UpdateProject {
  constructor(private readonly deps: UpdateProjectDependencies) {}

  async execute(input: UpdateProjectInput): Promise<ProjectRow> {
    const patch: UpdateProjectInput = { ...input };

    if (input.name !== undefined) {
      const name = input.name.trim();
      if (name.length === 0 || name.length > 100) {
        throw new InvalidProjectInput("project name must be 1-100 chars");
      }
      patch.name = name;
    }

    if (
      input.description !== undefined &&
      input.description !== null &&
      input.description.length > 500
    ) {
      throw new InvalidProjectInput("project description exceeds 500 chars");
    }

    if (
      input.icon !== undefined &&
      input.icon !== null &&
      input.icon.length > 50
    ) {
      throw new InvalidProjectInput("project icon exceeds 50 chars");
    }

    if (input.hourlyRate !== undefined && input.hourlyRate !== null) {
      const rate = input.hourlyRate.trim();
      if (!RATE_PATTERN.test(rate)) {
        throw new InvalidProjectInput(
          "project hourly rate must be a decimal string with up to 4 fraction digits",
        );
      }
      patch.hourlyRate = normalizeAmount(rate);
    }

    try {
      return await this.deps.projectRepository.update(patch);
    } catch (error) {
      // executeTakeFirstOrThrow → no row updated.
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
