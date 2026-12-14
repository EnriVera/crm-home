import { sql, type Kysely } from "kysely";

/**
 * Migration `014b_task_identifier_backfill`: the number and the identifier
 * of the tasks that already exist (PRD-v5 §12.2, S8).
 *
 * Why a NEW file and not a part of `014`: the repository already uses the
 * `NNNb` suffix for exactly this situation — `010b` and `010c` were added
 * when `011` already existed — so the backfill lands AFTER `014` without
 * renumbering anything. The runner orders by file name (`migrate.ts`) and
 * `014b_task_identifier_backfill.ts` sorts after
 * `014_task_linear_fields.ts`, which is the order this migration needs: it
 * works with the columns and the table that `014` creates.
 *
 * WHAT IT DOES:
 *
 * 1. Every user that has tasks gets a row in `task_settings`
 *    (`ON CONFLICT DO NOTHING`: the defaults of the columns are the ones
 *    the product wants, `CRM` and 1, and a row that already exists keeps
 *    the key the user chose).
 * 2. Every task without a number gets one, and every task without an
 *    identifier gets one built from the key of its scope and that number.
 * 3. Both counters end strictly ABOVE the highest number they handed out:
 *    `tase_next_task_number` for the tasks that belong to no project and
 *    `proj_next_number` for the tasks that belong to one, so the next task
 *    created cannot collide with a backfilled one.
 *
 * THE NUMBER OF A TASK, AND WHERE IT COMES FROM:
 *
 * A task that belongs to a project takes the key and the counter of that
 * project (`proj_key`, `proj_next_number`, already in `011_projects`); a
 * task that belongs to no project takes the key and the counter of the
 * account (`tase_task_key`, `tase_next_task_number`). The counter that
 * advances is the one of the scope, and the numbers are counted inside
 * the key space of the task (see below), and a task whose project row no
 * longer exists (a broken reference) falls back to the account scope,
 * because the account scope always exists.
 *
 * THE ORDER OF THE BACKFILL, AND WHY:
 *
 * Creation order: `task_created_at`, and only when two tasks share the
 * instant of their creation (the same transaction gives every row the same
 * `NOW()`) the order of the board (`task_kanban_order`) and finally the
 * id break the tie. Creation order is the order the user perceives: the
 * first task of the account is the one that existed first, and the number
 * it gets says so. A tie that the database resolves by id alone would be
 * arbitrary — the same migration run twice over the same rows could hand
 * two different tasks the same number — so the tie is broken by something
 * the user controls (the position in the board) before the id, which only
 * exists to make the result deterministic.
 *
 * THE KEY SPACE, AND WHY THE NUMBER NEVER REPEATS A NAME:
 *
 * The unique index is `UNIQUE (task_user_id, task_identifier)`: the names
 * of the tasks of ONE user cannot repeat, and the name is the key and the
 * number together. So the numbers that are safe to hand out are the ones
 * that no name of that user used yet, and the space of those numbers is
 * the pair (user, KEY) — not the project:
 *
 * - two projects of one user can share a key: the index of the keys
 *   (`uq_project_user_key`) is case SENSITIVE, so `web` and `WEB` can
 *   live together, and a soft-deleted project frees its key for a new
 *   one. The identifiers of both are `WEB-<n>`, so the numbers of the two
 *   projects have to be different;
 * - a project can be keyed `CRM`, which is the key of the account: the
 *   identifiers of the tasks of the project and the ones of the account
 *   are `CRM-<n>` too.
 *
 * The numbers are therefore counted inside the KEY SPACE of the task (the
 * user and the key), which is the scope itself when the keys of a user do
 * not collide — the normal case — and the union of the scopes that share
 * a key when they do. The first number of a key space is one above the
 * highest number that space already used, so a name of the user is never
 * repeated, and the counters of every scope of the space end above that
 * same number. The counters of the projects without tasks are advanced
 * too, for the same reason: the first task of a project whose key is
 * already in use must not take a name that is taken.
 *
 * THE TWO TRAPS THIS MIGRATION WALKS ON:
 *
 * - The unique index `uq_task_user_identifier` is CASE SENSITIVE: `CRM-1`
 *   and `crm-1` are two different identifiers for the same user, and the
 *   promise of `S4` ("two tasks of one user can never share an
 *   identifier") would stop protecting anything. Every identifier written
 *   here is UPPERCASE, the key of the project included (`upper`): the API
 *   normalises the key when the user types it, but the database is the one
 *   that has to hold the promise.
 * - A row with a NULL identifier is ACCEPTED by that index (NULLs never
 *   collide), so a half-done backfill does not announce itself: the
 *   database looks healthy and the tasks have no name. This migration
 *   leaves no task of a user without an identifier, and the test proves it
 *   by counting the NULLs, not by reading this file.
 *
 * It is idempotent: the numbers are assigned only to the tasks that have
 * none, the identifiers only to the tasks that have none, and the counters
 * only ever grow (`greatest`), so `up` can run twice over the same
 * database with no effect.
 *
 * THE `down` AND WHAT IT UNDOES:
 *
 * It clears the numbers and the identifiers of every task: they did not
 * exist before this migration. It cannot tell a backfilled identifier from
 * one the product assigned by hand, so it clears both — the same cost the
 * `down` of `014` has with the columns it drops.
 *
 * It does NOT rewind the counters, and it says so here instead of
 * pretending: the value the counters had before the backfill was never
 * recorded, so rewinding them would either hand out a number that was
 * already given (a collision) or lose a counter the user set by hand. The
 * counters stay above the numbers that were handed out, which is the safe
 * direction: the next task created gets a number nobody has.
 *
 * Rolling the migration back COMPLETELY runs the `down` of `014` after
 * this one, and that one drops `task_settings` and the columns of the
 * linear fields altogether: the counters are gone anyway.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  // 1. The row of settings of every user that has tasks. The defaults of
  //    the columns are the ones the product wants (`CRM`, 1), so the row
  //    is created with nothing but the user id.
  await sql`
    INSERT INTO task_settings (tase_user_id)
    SELECT DISTINCT task_user_id FROM task
    ON CONFLICT (tase_user_id) DO NOTHING
  `.execute(db);

  // 2. A task that already has an identifier but no number takes the
  //    number of its identifier (`CRM-7` -> 7): the name and the number
  //    of a task have to agree, and the identifier is the one the product
  //    already gave.
  await sql`
    UPDATE task
       SET task_number = substring(task_identifier FROM '-([0-9]+)$')::int
     WHERE task_identifier IS NOT NULL
       AND task_number IS NULL
       AND task_identifier ~ '-[0-9]+$'
  `.execute(db);

  // 3. The number of every task that has none. The number is counted
  //    inside the KEY SPACE of the task (the user and the key), so a name
  //    of that user is never repeated — see the header for why the space
  //    is the key and not the project.
  //
  //    The first number of a key space is one above the highest number
  //    that space already used: the counters of the scopes of the space
  //    (so a counter never goes down) and the numbers the rows already
  //    carry. The tasks that have no number are numbered in creation
  //    order over that base, and the base is the same for the whole
  //    space, which is what keeps two scopes that share a key apart.
  await sql`
    WITH scoped AS (
      SELECT t.task_id,
             t.task_user_id,
             t.task_number,
             t.task_created_at,
             t.task_kanban_order,
             CASE WHEN p.proj_id IS NOT NULL THEN upper(coalesce(p.proj_key, 'CRM'))
                  ELSE upper(coalesce(ts.tase_task_key, 'CRM')) END AS scope_key,
             CASE WHEN p.proj_id IS NOT NULL THEN coalesce(p.proj_next_number, 1)
                  ELSE coalesce(ts.tase_next_task_number, 1) END AS scope_counter
        FROM task t
        LEFT JOIN project p ON p.proj_id = t.task_proj_id
        LEFT JOIN task_settings ts ON ts.tase_user_id = t.task_user_id
    ),
    key_spaces AS (
      SELECT task_user_id,
             scope_key,
             max(scope_counter) AS space_counter,
             max(task_number) AS space_max_number
        FROM scoped
       GROUP BY task_user_id, scope_key
    ),
    numbered AS (
      SELECT s.task_id,
             greatest(k.space_counter - 1, coalesce(k.space_max_number, 0))
               + row_number() OVER (
                   PARTITION BY s.task_user_id, s.scope_key
                   ORDER BY s.task_created_at, s.task_kanban_order, s.task_id
                 ) AS task_number
        FROM scoped s
        JOIN key_spaces k
          ON k.task_user_id = s.task_user_id
         AND k.scope_key = s.scope_key
       WHERE s.task_number IS NULL
    )
    UPDATE task t
       SET task_number = n.task_number
      FROM numbered n
     WHERE t.task_id = n.task_id
  `.execute(db);

  // 4. The identifier of every task that has none: the key of its scope
  //    and its number. The key is UPPERCASE: the unique index is case
  //    sensitive and `CRM-1` and `crm-1` would be two identifiers.
  await sql`
    WITH keyed AS (
      SELECT t.task_id,
             t.task_number,
             CASE WHEN p.proj_id IS NOT NULL THEN upper(coalesce(p.proj_key, 'CRM'))
                  ELSE upper(coalesce(ts.tase_task_key, 'CRM')) END AS identifier_key
        FROM task t
        LEFT JOIN project p ON p.proj_id = t.task_proj_id
        LEFT JOIN task_settings ts ON ts.tase_user_id = t.task_user_id
       WHERE t.task_identifier IS NULL
         AND t.task_number IS NOT NULL
    )
    UPDATE task t
       SET task_identifier = k.identifier_key || '-' || k.task_number::text
      FROM keyed k
     WHERE t.task_id = k.task_id
  `.execute(db);

  // 5. The counter of the account: strictly above the highest number the
  //    tasks of the account that carry its key handed out, the tasks of
  //    the projects keyed like the account included.
  await sql`
    WITH scoped AS (
      SELECT t.task_user_id,
             t.task_number,
             CASE WHEN p.proj_id IS NOT NULL THEN upper(coalesce(p.proj_key, 'CRM'))
                  ELSE upper(coalesce(ts.tase_task_key, 'CRM')) END AS scope_key
        FROM task t
        LEFT JOIN project p ON p.proj_id = t.task_proj_id
        LEFT JOIN task_settings ts ON ts.tase_user_id = t.task_user_id
    ),
    key_spaces AS (
      SELECT task_user_id, scope_key, max(task_number) AS max_number
        FROM scoped
       GROUP BY task_user_id, scope_key
    )
    UPDATE task_settings ts
       SET tase_next_task_number = greatest(ts.tase_next_task_number, coalesce(k.max_number, 0) + 1)
      FROM key_spaces k
     WHERE k.task_user_id = ts.tase_user_id
       AND k.scope_key = upper(ts.tase_task_key)
  `.execute(db);

  // 6. The counter of every project: strictly above the highest number
  //    the tasks that carry its key handed out, the tasks of the account
  //    keyed like the project and the tasks of the other projects of the
  //    same key included. A project without tasks is advanced too: its
  //    first task must not take a name that is taken.
  await sql`
    WITH scoped AS (
      SELECT t.task_user_id,
             t.task_number,
             CASE WHEN p.proj_id IS NOT NULL THEN upper(coalesce(p.proj_key, 'CRM'))
                  ELSE upper(coalesce(ts.tase_task_key, 'CRM')) END AS scope_key
        FROM task t
        LEFT JOIN project p ON p.proj_id = t.task_proj_id
        LEFT JOIN task_settings ts ON ts.tase_user_id = t.task_user_id
    ),
    key_spaces AS (
      SELECT task_user_id, scope_key, max(task_number) AS max_number
        FROM scoped
       GROUP BY task_user_id, scope_key
    )
    UPDATE project pr
       SET proj_next_number = greatest(pr.proj_next_number, coalesce(k.max_number, 0) + 1)
      FROM key_spaces k
     WHERE k.task_user_id = pr.proj_user_id
       AND k.scope_key = upper(pr.proj_key)
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  // The numbers and the identifiers of every task are gone: they did not
  // exist before this migration. The backfill cannot tell a backfilled
  // identifier from one the product assigned by hand, so it clears both.
  await sql`
    UPDATE task
       SET task_number = NULL,
           task_identifier = NULL
     WHERE task_number IS NOT NULL
        OR task_identifier IS NOT NULL
  `.execute(db);

  // The counters are NOT rewound, and the reason is in the header: the
  // value they had before the backfill was never recorded. They stay
  // above the numbers that were handed out, so the next task created
  // cannot collide with one that was already given.
}
