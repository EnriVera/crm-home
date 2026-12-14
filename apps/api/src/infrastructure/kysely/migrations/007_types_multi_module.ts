import { sql, type Kysely } from "kysely";

/**
 * Migration `007_types_multi_module`: type_module TEXT becomes
 * type_modules TEXT[].
 *
 * The reason: a `type` can belong to N modules at once (for example
 * "Diseño" usable in the form of tasks and in the one of incomes). When the
 * list is empty the type applies to EVERY module (the all-modules
 * semantics).
 *
 * The changes:
 *   1. ADD COLUMN type_modules TEXT[] NOT NULL DEFAULT '{}'
 *   2. Backfill: for every existing row, type_modules = CASE WHEN
 *      LOWER(type_module) IN (closed set) THEN [LOWER(type_module)]
 *      ELSE '{}' END. Legacy data with a module outside the set (the
 *      "Clients" of the seed before D-SA9) falls to the empty array
 *      (all-modules) instead of breaking the CHECK.
 *   3. CHECK constraint: every element of the array belongs to the closed
 *      set, or the array is '{}' (all-modules).
 *   4. DROP COLUMN type_module
 *
 * A note on the backfill:
 *   - The down (the revert) recreates `type_module` with the first element
 *     of the array. When the array is empty it stays NULL (the old model
 *     has no "all modules").
 *   - LOWER() normalises the case (the closed set is lowercase).
 *
 * A later note (S4): the closed set of this migration used `schedules` for
 * the TIMER. The migration `010b_type_modules_time` renames that module to
 * `time` and updates the rows: the set in force is
 * `{tasks, incomes, expenses, time}`. This migration is not touched (it
 * already ran on every database) and the 010b is the one that leaves the
 * schema in its current state.
 */
const TYPE_MODULES_CLOSED_SET = ["tasks", "incomes", "expenses", "schedules"];

export async function up(db: Kysely<unknown>): Promise<void> {
 // 1. New column with an empty default (new types are "all modules" by default).
 await sql`
    ALTER TABLE types
      ADD COLUMN type_modules TEXT[] NOT NULL DEFAULT '{}'::TEXT[]
  `.execute(db);

 // 2. Backfill from type_module (it exists since migration 001).
 //    - If the lowercase value is in the closed set, store it as [module].
 //    - If it is not (legacy data with modules like "Tasks" or "Clients"
 //      of the seed before D-SA9), map it to '{}' (all-modules). That
 //      lets the CHECK constraint accept the row without losing it.
 //    - LOWER() normalises the case (the closed set is lowercase).
 await sql`
    UPDATE types
      SET type_modules = CASE
        WHEN LOWER(type_module) IN ('tasks', 'incomes', 'expenses', 'schedules')
          THEN ARRAY[LOWER(type_module)]
        ELSE '{}'
      END
      WHERE type_module IS NOT NULL
  `.execute(db);

 // 3. CHECK constraint: every element of the array is in the closed set,
 //    or the array is empty. The empty array '{}' stays outside the CHECK
 //    (all-modules is a valid semantics, it is not a specific module).
 await sql`
    ALTER TABLE types
      ADD CONSTRAINT type_modules_in_closed_set
      CHECK (
        type_modules = '{}'
        OR type_modules <@ ARRAY[${sql.join(TYPE_MODULES_CLOSED_SET.map((m) => sql.lit(m)))}]
      )
  `.execute(db);

 // 4. Drop the old column.
 await sql`ALTER TABLE types DROP COLUMN type_module`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
 // Revert: recreate type_module with the first element of the array.
 // When the array is empty it stays NULL (the old model has no "all
 // modules").
 await sql`
    ALTER TABLE types
      ADD COLUMN type_module TEXT
  `.execute(db);

 await sql`
    UPDATE types
      SET type_module = (type_modules[1])
      WHERE array_length(type_modules, 1) >= 1
  `.execute(db);

 await sql`ALTER TABLE types DROP CONSTRAINT IF EXISTS type_modules_in_closed_set`.execute(
  db,
 );
 await sql`ALTER TABLE types DROP COLUMN type_modules`.execute(db);
}
