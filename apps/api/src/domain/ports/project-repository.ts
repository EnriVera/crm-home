import type { DataColor, ProjectRow, ProjectStatus } from "../types";
import type { Transaction } from "./transaction";

/**
 * The key of the project is already taken by another project of the same
 * user.
 *
 * The repository raises it when the database refuses the insert with the
 * unique index `uq_project_user_key`, so the race between two concurrent
 * creates of the same key is reported as the same conflict as the check the
 * use case does before inserting.
 */
export class ProjectKeyConflictError extends Error {
  readonly code = "PROJECT_KEY_CONFLICT";

  constructor(message = "Project key already taken") {
    super(message);
    this.name = "ProjectKeyConflictError";
  }
}

/** The fields of a new project. */
export interface ProjectInsert {
  userId: string;
  name: string;
  /** 2 to 5 uppercase letters. */
  key: string;
  description: string | null;
  clientId: string | null;
  status: ProjectStatus;
  /** `YYYY-MM-DD`. */
  startDate: string | null;
  /** `YYYY-MM-DD`. */
  targetDate: string | null;
  color: DataColor | null;
  icon: string | null;
  /** NUMERIC(19,4) as a string. */
  hourlyRate: string | null;
  /** The manual order the project is created with (the last one + 1). */
  order: number;
}

/**
 * The fields of an update. `undefined` = leave the field alone, `null` =
 * clear it. The two are different and the repository tells them apart with
 * `!== undefined`.
 */
export interface ProjectPatch {
  name?: string;
  description?: string | null;
  clientId?: string | null;
  status?: ProjectStatus;
  startDate?: string | null;
  targetDate?: string | null;
  color?: DataColor | null;
  icon?: string | null;
  hourlyRate?: string | null;
}

/**
 * Port of the `project` table (PRD-v5 §12.2).
 *
 * The repository ALWAYS filters by `userId` (multi-tenant isolation): a row
 * of another user does not exist for it. The port carries no business rule.
 */
export interface ProjectRepository {
  /**
   * The projects of the user, ordered by the manual order. The search
   * matches the name and the key; the status filters when it is given.
   */
  list(params: {
    userId: string;
    search: string;
    status?: ProjectStatus;
  }): Promise<ProjectRow[]>;

  /** The project by id. `null` when it does not exist or is deleted. */
  findById(params: {
    userId: string;
    projectId: string;
  }): Promise<ProjectRow | null>;

  /**
   * The project with that key among the ones that are not deleted. `null`
   * when the key is free.
   */
  findByKey(params: {
    userId: string;
    key: string;
  }): Promise<ProjectRow | null>;

  /** The order a new project gets: the last one of the user + 1. */
  nextOrder(params: { userId: string }): Promise<number>;

  /** Inserts a project. Raises `ProjectKeyConflictError` when the key is taken. */
  insert(params: ProjectInsert): Promise<ProjectRow>;

  /**
   * Updates a project. Only the fields that are provided are written, and
   * the row must belong to the user and not be deleted.
   */
  update(params: {
    userId: string;
    projectId: string;
  } & ProjectPatch): Promise<ProjectRow>;

  /** Soft-delete: sets `proj_deleted_at`. */
  softDelete(params: {
    userId: string;
    projectId: string;
  }): Promise<ProjectRow>;

  /**
   * Writes the manual order of a project. It takes a transaction so a
   * reorder that touches several projects either lands whole or not at all.
   */
  setOrder(params: {
    userId: string;
    projectId: string;
    order: number;
    trx?: Transaction;
  }): Promise<ProjectRow>;
}
