import type {
  AssignedTaskIdentifier,
  TaskIdentifierAssigner,
  TaskSettingsRepository,
} from "../../domain/ports/task-settings-repository";
import { TaskProjectNotFoundError } from "../../domain/ports/task-settings-repository";
import type { Transaction } from "../../domain/ports/transaction";
import { sql, type RawBuilder } from "kysely";
import type { Database } from "./database";

/**
 * The key of a task identifier, UPPERCASE and without the whitespace that
 * surrounds it.
 *
 * `S12`: the unique index `uq_task_user_identifier` is CASE SENSITIVE, so
 * `CRM-1` and `crm-1` would be two different identifiers of the same user
 * and the promise of `S4` ("two tasks of one user can never share an
 * identifier") would stop protecting anything. What is stored is the key in
 * uppercase, always.
 *
 * The comparison of the keys is case INSENSITIVE too (`upper()` on both
 * sides): two projects of the same user can hold `web` and `WEB` (the index
 * of the keys is case sensitive as well) and they are the SAME number
 * space.
 *
 * The whitespace is part of the rule because the key is compared in the
 * database as well, and the database has to compare it the same way: a key
 * stored as `' CRM '` is the key `'CRM'` for the code, so the SQL that
 * looks for it trims it too. A comparison that does not trim misses, the
 * counter of the space stops advancing, and the uniqueness of the
 * identifiers is left to the used-number net alone.
 */
export function normalizeTaskKey(value: string): string {
  return value.trim().toUpperCase();
}

/**
 * The SQL counterpart of `normalizeTaskKey`: the whitespace trimmed and the
 * text uppercased.
 *
 * The same rule written twice, and the two halves have to stay the same.
 * The column is a literal of this file, never something that comes from the
 * outside.
 */
function normalizedKeySql(
  column: "tase_task_key" | "proj_key",
): RawBuilder<string> {
  return sql<string>`upper(regexp_replace(${sql.raw(column)}, '^\\s+|\\s+$', '', 'g'))`;
}

/** The identifier of a task: `<KEY>-<n>`, with the key in UPPERCASE. */
export function buildTaskIdentifier(key: string, number: number): string {
  return `${normalizeTaskKey(key)}-${number}`;
}

export interface TaskIdentifierAssignerDependencies {
  db: Database;
  /** The row of `task_settings` of the user (it creates it when missing). */
  taskSettingsRepository: TaskSettingsRepository;
}

/**
 * Adapter that hands out the numbers and the identifiers of the tasks.
 *
 * THE NUMBER IS HANDED OUT INSIDE THE KEY SPACE, NOT INSIDE ONE COUNTER
 * COLUMN:
 *
 * The identifier is unique per USER (`uq_task_user_identifier` is
 * `(task_user_id, task_identifier)`), so the names one user can use are the
 * ones of their key space: the pair (user, KEY). And that space can be
 * served by TWO different counters:
 *
 * - `task_settings.tase_next_task_number` (the account), and
 * - `project.proj_next_number` (each project),
 *
 * because a project can carry the same key as the account (owner decision,
 * L11: "Yes: it is allowed and the counter is shared"). With two counters
 * serving one space, if each of them advanced on its own two tasks of the
 * same user would get the same name, and the unique index would reject the
 * second one, in front of the user.
 *
 * WHY IT IS ATOMIC:
 *
 * 1. The row of `task_settings` of the user is LOCKED (`FOR UPDATE`).
 *    Every assignment of that user goes through that lock, so two tasks
 *    never read the same counter at the same time. The order of the locks
 *    is always the same (settings, then projects), so there is no
 *    deadlock.
 * 2. The next number is the GREATEST of ALL the counters of the space (the
 *    ones of the projects with that key and the one of the account when
 *    its key is the one of the space) and of the highest number already
 *    used in the space. No counter is advanced: the SPACE is advanced.
 * 3. Then EVERY counter of the space is advanced to the same value. The two
 *    counters that serve the space end up in sync and the next assignment
 *    sees the same number from either of them.
 *
 * And the whole step runs INSIDE the transaction that inserts the task: the
 * number is handed out and the task that carries it exists, or nothing is
 * handed out at all.
 */
export class KyselyTaskIdentifierAssigner implements TaskIdentifierAssigner {
  constructor(private readonly deps: TaskIdentifierAssignerDependencies) {}

  async assign(params: {
    userId: string;
    projectId?: string | null;
    trx?: Transaction;
  }): Promise<AssignedTaskIdentifier> {
    const { userId, projectId } = params;
    const trx = params.trx;
    if (!trx) {
      // Outside a transaction the lock is released when the statement
      // ends: two simultaneous assignments would read the same counter.
      // The transaction is what makes the assignment atomic with the
      // insert of the task (S6).
      throw new Error(
        "TaskIdentifierAssigner.assign needs the transaction of the insert of the task",
      );
    }
    const db = this.resolve(trx);

    // 1. The row of the settings of the user. A user created after the
    //    migration has no row: it is created with the defaults (`CRM` and
    //    1).
    await this.deps.taskSettingsRepository.ensureForUser({ userId, trx });

    // 2. THE LOCK. Every assignment of this user is serialized here: it is
    //    what makes two tasks never hand out the same number, even when
    //    the space is served by two counters.
    const settings = await sql<{
      tase_task_key: string;
      tase_next_task_number: number;
    }>`
      SELECT tase_task_key, tase_next_task_number
        FROM task_settings
       WHERE tase_user_id = ${userId}
         FOR UPDATE
    `.execute(db);
    const settingsRow = settings.rows[0];
    if (!settingsRow) {
      throw new Error(
        `task_settings: the row of the user ${userId} does not exist after creating it`,
      );
    }
    const accountKey = normalizeTaskKey(settingsRow.tase_task_key);

    // 3. The key of the space: the one of the project of the task, or the
    //    one of the account. The project has to belong to the user and not
    //    be deleted: a task of a project of somebody else would take the
    //    key (and the counter) of a project that is not theirs.
    let key = accountKey;
    if (projectId) {
      const project = await sql<{ proj_key: string }>`
        SELECT proj_key
          FROM project
         WHERE proj_id = ${projectId}
           AND proj_user_id = ${userId}
           AND proj_deleted_at IS NULL
           FOR UPDATE
      `.execute(db);
      const projectRow = project.rows[0];
      if (!projectRow) {
        throw new TaskProjectNotFoundError(
          `The project ${projectId} does not exist`,
        );
      }
      key = normalizeTaskKey(projectRow.proj_key);
    }

    // 4. The counters of the space: the ones of the projects of the user
    //    whose key is the one of the space (deleted ones included: their
    //    tasks exist and their names count) and the one of the account
    //    when its key is the one of the space. All of them are locked, in
    //    order of id, so the order of the locks is always the same.
    const counters = await sql<{
      proj_id: string;
      proj_next_number: number;
    }>`
      SELECT proj_id, proj_next_number
        FROM project
       WHERE proj_user_id = ${userId}
         AND ${normalizedKeySql("proj_key")} = ${key}
       ORDER BY proj_id
         FOR UPDATE
    `.execute(db);

    const spaceCounters: number[] = [];
    if (accountKey === key) {
      spaceCounters.push(settingsRow.tase_next_task_number);
    }
    for (const counter of counters.rows) {
      spaceCounters.push(counter.proj_next_number);
    }

    // 5. The highest number already used in the space. The counters are the
    //    source, but this number is the safety net: if a counter lagged
    //    behind (a project created with the key of a space that already had
    //    tasks), the number is never repeated.
    const used = await sql<{ max_number: number | null }>`
      SELECT max(task_number) AS max_number
        FROM task
       WHERE task_user_id = ${userId}
         AND task_number IS NOT NULL
         AND starts_with(upper(task_identifier), ${`${key}-`})
    `.execute(db);
    const maxUsed = used.rows[0]?.max_number ?? 0;

    // 6. The next number of the space: the greatest of all its counters
    //    and of the highest number already used, plus one.
    const next = Math.max(1, ...spaceCounters, maxUsed + 1);

    // 7. THE SPACE is advanced: all of its counters end up in the same
    //    value. If only the counter of the scope of the task were
    //    advanced, the other counter of the space would lag behind and the
    //    next task of that scope would repeat the name (L11: the counter
    //    is shared).
    await sql`
      UPDATE task_settings
         SET tase_next_task_number = ${next + 1}
       WHERE tase_user_id = ${userId}
         AND ${normalizedKeySql("tase_task_key")} = ${key}
    `.execute(db);

    await sql`
      UPDATE project
         SET proj_next_number = ${next + 1}
       WHERE proj_user_id = ${userId}
         AND ${normalizedKeySql("proj_key")} = ${key}
    `.execute(db);

    return {
      key,
      number: next,
      identifier: buildTaskIdentifier(key, next),
    };
  }

  private resolve(trx?: Transaction): Database {
    return (trx as Database | undefined) ?? this.deps.db;
  }
}
