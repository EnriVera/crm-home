import type { Transaction } from "./transaction";

/**
 * The settings of the tasks of one user (table `task_settings`, migration
 * `014`).
 *
 * The table holds ONE ROW PER USER: the primary key is the user id, so
 * "one row per user" is a fact the database enforces and not a convention
 * the code remembers. A user created AFTER the migration has no row yet
 * (the backfill `014b` only seeded the users that already existed), so
 * every read of these settings has to cope with the row not being there.
 */
export interface TaskSettingsRow {
  /** The user. It is the primary key of the table. */
  userId: string;
  /**
   * The key of the identifiers of the tasks that belong to no project.
   * It is stored as the user typed it; the identifier is always built
   * with the UPPERCASE key (`S12`).
   */
  taskKey: string;
  /**
   * The next number to hand out in the key space of the account. It is
   * "next", not "last": it starts at 1 and the first task of the account
   * is `CRM-1`.
   */
  nextTaskNumber: number;
  /** The scale of the estimates (e.g. `hours`). `null` = not defined. */
  estimateScale: string | null;
  /** How many days a task stays active before it is archived. */
  autoArchiveDays: number;
}

/**
 * Port of the `task_settings` table.
 *
 * The port carries no business rule: the rules of the identifiers live in
 * `TaskIdentifierAssigner` (below), which is the one that has to know
 * about the key spaces.
 */
export interface TaskSettingsRepository {
  /**
   * The settings of the user, CREATING the row when it does not exist.
   *
   * The row is created with the defaults of the migration (`CRM` and 1),
   * which are the ones the product wants. The write is idempotent
   * (`ON CONFLICT DO NOTHING`): a row that already exists keeps the key
   * the user chose.
   */
  ensureForUser(params: {
    userId: string;
    trx?: Transaction;
  }): Promise<TaskSettingsRow>;

  /**
   * The settings of the user. `null` when the row does not exist (a user
   * that never created a task).
   */
  findForUser(params: {
    userId: string;
    trx?: Transaction;
  }): Promise<TaskSettingsRow | null>;
}

/**
 * The identifier assigned to a task.
 *
 * The identifier is the key of its key space and its number inside that
 * space: `CRM-7`. The key is ALWAYS uppercase (`S12`): the unique index
 * `uq_task_user_identifier` is case sensitive, so `CRM-7` and `crm-7`
 * would be two different identifiers for the same user and the promise of
 * `S4` ("two tasks of one user can never share an identifier") would stop
 * protecting anything.
 */
export interface AssignedTaskIdentifier {
  /** The key of the key space, UPPERCASE. */
  key: string;
  /** The number inside the key space. */
  number: number;
  /** `<KEY>-<number>`, UPPERCASE. */
  identifier: string;
}

/**
 * The project of the task does not exist, or it belongs to another user.
 *
 * A task of a project that is not the user's would take the key (and the
 * counter) of a project that is not theirs, so the assignment refuses.
 */
export class TaskProjectNotFoundError extends Error {
  readonly code = "TASK_PROJECT_NOT_FOUND";

  constructor(message = "Project not found") {
    super(message);
    this.name = "TaskProjectNotFoundError";
  }
}

/**
 * Port that assigns the number and the identifier of a task.
 *
 * WHY IT IS A PORT AND NOT A DETAIL OF THE USE CASE:
 *
 * The assignment has to be ATOMIC inside the key space — the pair (user,
 * UPPERCASE key) — and not inside one counter column. A project may carry
 * the same key as the account (owner decision, L11), so two independent
 * counters (`project.proj_next_number` and
 * `task_settings.tase_next_task_number`) can serve the SAME key space. If
 * each of them advanced on its own, two tasks of one user would get the
 * same name and the unique index would reject the second one, in front of
 * the user.
 *
 * The implementation that knows how to do that is an infrastructure
 * adapter (`KyselyTaskIdentifierAssigner`): it locks the counters of the
 * key space, computes the next number over ALL of them and advances all
 * of them together.
 *
 * The assignment has to run inside the SAME transaction that inserts the
 * task: the number is handed out and the task that carries it has to
 * exist, or the number is burned for nothing.
 */
export interface TaskIdentifierAssigner {
  /**
   * Assigns the next number and identifier of the key space of the task.
   *
   * The key space is the account of the user when the task belongs to no
   * project, and the project of the task when it belongs to one.
   *
   * `trx` is the transaction of the insert of the task: the assignment
   * MUST run inside it, or the number is handed out and the task that was
   * going to carry it never exists.
   */
  assign(params: {
    userId: string;
    /** The project of the task. `null`/undefined = the task has no project. */
    projectId?: string | null;
    trx?: Transaction;
  }): Promise<AssignedTaskIdentifier>;
}
