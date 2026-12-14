import { sql, type Kysely } from "kysely";

/**
 * Migration `010b_type_modules_time`: the module of the TIMER in the closed
 * set of `types.type_modules` goes from `schedules` to `time` (S4: one
 * word, one meaning).
 *
 * The reason:
 * - `schedules` in the database meant the TIMER (the type "Evento" the
 *   user seeds carries), while `schedules` on the wire and in the frontend
 *   are the recurring billing rules. The same word, two meanings.
 * - `time` is the namespace of the timer in every layer (the wire is
 *   `/rpc/time/*` and the screen is `/time`), so the module of the
 *   database has to be called the same.
 *
 * The changes:
 *   1. The constraint `type_modules_in_closed_set` (the one that accepts
 *      `schedules`) is dropped.
 *   2. Backfill: every row that carried `schedules` carries `time` now.
 *   3. The constraint is added again, now with the closed set
 *      `{tasks, incomes, expenses, time}`.
 *
 * What happens to the rows:
 * - The one that carried `schedules` (the "Evento" type of the seed and
 *   the types the user may have created for the timer) ends with `time`:
 *   the same data, with the name of the module that belongs to it.
 * - The one that did NOT carry `schedules` (a type of tasks, of incomes
 *   or of expenses, or a type without modules, which means "applies to
 *   all") stays EXACTLY as it was: the migration does not touch it.
 * - No row is deleted and no row is created: the change is the name of the
 *   module.
 *
 * `schedules` stops being a valid module: the recurring billing rules
 * have no types yet, so there is no module that represents them (when
 * they have them, the closed set grows again).
 *
 * It is **idempotent**: `DROP CONSTRAINT IF EXISTS` plus the backfill
 * (which is an `array_replace`: the second round finds nothing to change)
 * plus `ADD CONSTRAINT`. It can run twice over the same database with no
 * effect.
 *
 * The `down` gives everything back: the constraint accepts `schedules`
 * again and the rows that carry `time` carry `schedules` again.
 */

/**
 * The closed set of modules, in each state.
 *
 * The one of "up" is the one in force: `time` is the timer. The one of
 * "down" is the one before this migration: `schedules` was the timer.
 */
const TYPE_MODULES_UP = ["tasks", "incomes", "expenses", "time"];
const TYPE_MODULES_DOWN = ["tasks", "incomes", "expenses", "schedules"];

/** The constraint that defines the closed set (the same name as in the 007). */
const CONSTRAINT_NAME = "type_modules_in_closed_set";

export async function up(db: Kysely<unknown>): Promise<void> {
  // 1. The old constraint (the one that accepts `schedules`) is in the
  //    way: `time` is not a valid module yet and the backfill could not
  //    write it.
  await sql`ALTER TABLE types DROP CONSTRAINT IF EXISTS ${sql.id(CONSTRAINT_NAME)}`.execute(
    db,
  );

  // 2. Backfill: `schedules` becomes `time`. `array_replace` changes the
  //    element and leaves the rest of the array as it was (a type with
  //    `['schedules','tasks']` ends with `['time','tasks']`).
  await sql`
    UPDATE types
      SET type_modules = array_replace(type_modules, 'schedules', 'time')
      WHERE 'schedules' = ANY(type_modules)
  `.execute(db);

  // 3. The new constraint: the closed set with `time`.
  await sql`
    ALTER TABLE types
      ADD CONSTRAINT ${sql.id(CONSTRAINT_NAME)}
      CHECK (
        type_modules = '{}'
        OR type_modules <@ ARRAY[${sql.join(TYPE_MODULES_UP.map((m) => sql.lit(m)))}]
      )
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  // The way back: first the constraint is dropped (to be able to write
  // `schedules`), then the rename happens and at the end the old
  // constraint is added again.
  await sql`ALTER TABLE types DROP CONSTRAINT IF EXISTS ${sql.id(CONSTRAINT_NAME)}`.execute(
    db,
  );

  await sql`
    UPDATE types
      SET type_modules = array_replace(type_modules, 'time', 'schedules')
      WHERE 'time' = ANY(type_modules)
  `.execute(db);

  await sql`
    ALTER TABLE types
      ADD CONSTRAINT ${sql.id(CONSTRAINT_NAME)}
      CHECK (
        type_modules = '{}'
        OR type_modules <@ ARRAY[${sql.join(TYPE_MODULES_DOWN.map((m) => sql.lit(m)))}]
      )
  `.execute(db);
}
