/**
 * Project adapter: the only place that talks to the API about projects
 * (PRD-v5 §12.3).
 *
 * The API speaks snake_case on the wire (`proj_*`, the prefix of the
 * table `project`) and the domain speaks camelCase, so the mapping lives
 * here and nowhere else (PRD-v4 §11.4).
 *
 * Two rules the wire imposes (L22):
 * - the key is immutable after the creation, so `update` has no field for
 *   it: the contract's update schema is strict and sending `proj_key`
 *   would answer 400;
 * - the hourly rate is a decimal string (NUMERIC(19,4)): it travels as a
 *   string and it is never converted to a number, because a float holds
 *   neither 4 decimals nor 15 integer digits exactly.
 */
import type { DataColorToken } from "~/domain/config/entities";
import type { Project, ProjectStatus } from "~/domain/project/entities";
import { callProjects, type ProjectWire } from "~/shared/vendor/orpc";

function toProject(wire: ProjectWire): Project {
  return {
    id: wire.proj_id,
    name: wire.proj_name,
    key: wire.proj_key,
    description: wire.proj_description,
    clientId: wire.proj_clie_id,
    status: wire.proj_status,
    // The start and target dates are Postgres DATE columns: they travel
    // as `YYYY-MM-DD` strings, not as timestamps.
    startDate: wire.proj_start_date,
    targetDate: wire.proj_target_date,
    color: wire.proj_color,
    icon: wire.proj_icon,
    hourlyRate: wire.proj_hourly_rate,
    order: wire.proj_order,
    nextNumber: wire.proj_next_number,
    createdAt: new Date(wire.proj_created_at),
    updatedAt: new Date(wire.proj_updated_at),
  };
}

export interface ProjectListInput {
  search?: string;
  /** Absent = every status (`listProjectsInputSchema`). */
  status?: ProjectStatus;
}

/** The projects of the user, filtered server-side by status and search. */
export async function listProjects(
  input: ProjectListInput = {},
): Promise<Project[]> {
  const wire = await callProjects("list", {
    proj_search: input.search ?? "",
    ...(input.status ? { proj_status: input.status } : {}),
  });
  return wire.map(toProject);
}

/** One project by id (404 when it does not exist). */
export async function getProject(projectId: string): Promise<Project> {
  const wire = await callProjects("get", { proj_id: projectId });
  return toProject(wire);
}

export interface CreateProjectInput {
  name: string;
  /**
   * The key of the project: 2 to 5 letters. It is normalised to
   * uppercase by the contract, so the client sends it as it is typed.
   */
  key: string;
  description?: string | null;
  clientId?: string | null;
  /** `YYYY-MM-DD`. */
  startDate?: string | null;
  /** `YYYY-MM-DD`. */
  targetDate?: string | null;
  color?: DataColorToken | null;
  icon?: string | null;
  /** The decimal string of the rate; null = no rate of its own. */
  hourlyRate?: string | null;
}

export async function createProject(
  input: CreateProjectInput,
): Promise<Project> {
  const wire = await callProjects("create", {
    proj_name: input.name,
    proj_key: input.key,
    ...(input.description !== undefined
      ? { proj_description: input.description }
      : {}),
    ...(input.clientId !== undefined
      ? { proj_clie_id: input.clientId }
      : {}),
    ...(input.startDate !== undefined
      ? { proj_start_date: input.startDate }
      : {}),
    ...(input.targetDate !== undefined
      ? { proj_target_date: input.targetDate }
      : {}),
    ...(input.color !== undefined ? { proj_color: input.color } : {}),
    ...(input.icon !== undefined ? { proj_icon: input.icon } : {}),
    ...(input.hourlyRate !== undefined
      ? { proj_hourly_rate: input.hourlyRate }
      : {}),
  });
  return toProject(wire);
}

/**
 * The fields an edit can change. `null` clears a field and an absent
 * field leaves it alone: the two are different and the repository tells
 * them apart with `!== undefined`.
 *
 * There is NO `key` here: the key is immutable after the creation (L22).
 */
export interface UpdateProjectInput {
  id: string;
  name?: string;
  description?: string | null;
  clientId?: string | null;
  status?: ProjectStatus;
  /** `YYYY-MM-DD`. */
  startDate?: string | null;
  /** `YYYY-MM-DD`. */
  targetDate?: string | null;
  color?: DataColorToken | null;
  icon?: string | null;
  /** The decimal string of the rate; null = no rate of its own. */
  hourlyRate?: string | null;
}

export async function updateProject(
  input: UpdateProjectInput,
): Promise<Project> {
  const wire = await callProjects("update", {
    proj_id: input.id,
    ...(input.name !== undefined ? { proj_name: input.name } : {}),
    ...(input.description !== undefined
      ? { proj_description: input.description }
      : {}),
    ...(input.clientId !== undefined
      ? { proj_clie_id: input.clientId }
      : {}),
    ...(input.status !== undefined ? { proj_status: input.status } : {}),
    ...(input.startDate !== undefined
      ? { proj_start_date: input.startDate }
      : {}),
    ...(input.targetDate !== undefined
      ? { proj_target_date: input.targetDate }
      : {}),
    ...(input.color !== undefined ? { proj_color: input.color } : {}),
    ...(input.icon !== undefined ? { proj_icon: input.icon } : {}),
    ...(input.hourlyRate !== undefined
      ? { proj_hourly_rate: input.hourlyRate }
      : {}),
  });
  return toProject(wire);
}

/**
 * Archives the project: its status becomes `canceled` and nothing is
 * deleted (its tasks keep their identifiers).
 */
export async function archiveProject(projectId: string): Promise<Project> {
  const wire = await callProjects("archive", { proj_id: projectId });
  return toProject(wire);
}

/** Removes the project (soft delete). */
export async function removeProject(projectId: string): Promise<void> {
  await callProjects("remove", { proj_id: projectId });
}

export interface ProjectOrderItem {
  id: string;
  order: number;
}

/**
 * Writes the manual order of the projects that move.
 *
 * The reorder is partial: the API answers the projects it wrote, not the
 * whole list.
 */
export async function reorderProjects(
  items: ProjectOrderItem[],
): Promise<Project[]> {
  const wire = await callProjects(
    "reorder",
    items.map((item) => ({ proj_id: item.id, proj_order: item.order })),
  );
  return wire.map(toProject);
}
