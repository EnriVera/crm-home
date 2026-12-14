import { sql, type Kysely } from "kysely";

/**
 * Migration `014_task_linear_fields`: the linear fields of a task
 * (PRD-v5 §12.2 and §12.3).
 *
 * Scope:
 *
 * 1. `task_state.tast_category`: what a column MEANS to the product. The
 *    name the user gave the column belongs to the user; the category
 *    belongs to the product. Two users can both have a state called "Listo"
 *    and the product still knows that it is `completed`.
 * 2. `task`: the fields the list, the filters and the saved views stand on
 *    (project, number, identifier, priority, estimate, parent, dates,
 *    billing and the full-text search).
 * 3. `task_settings`: one row per user, named by its domain (like
 *    `time_settings` of migration 019), holding the key and the counter of
 *    the identifiers of the tasks that belong to no project.
 *
 * The category of the rows that already exist:
 *
 * The repository seeds exactly three states per user
 * (`user-seed-service.ts`): "Pendiente" (order 1), "En progreso" (order 2)
 * and "Completado" (order 3). The ORDER is the only signal that survives a
 * rename, so the backfill reads the order and not the name:
 *
 *   order 1 -> `unstarted` (the column where a task is born: "Pendiente")
 *   order 2 -> `started`    (the column of the work in flight: "En progreso")
 *   order 3 -> `completed`  (the column of the finished work: "Completado")
 *   a custom state outside the seeded order 1-3 -> `backlog`, because the
 *   migration cannot know what it means and `backlog` is the only category
 *   that claims neither progress nor completion.
 *
 * No row is left NULL: the column ends NOT NULL with the default
 * `unstarted`, which is also the category of a state that the user creates
 * from now on, until the product knows better.
 *
 * The conventions of this repository win over the ones of the PRD: every
 * column carries the prefix of its table, the timestamps included, and the
 * money is NUMERIC(19,4) (`task_hourly_rate`), not the NUMERIC(12,2) of the
 * PRD. The estimate keeps NUMERIC(6,2) because it counts hours and not
 * money.
 *
 * Idempotent in both directions: `ADD COLUMN IF NOT EXISTS`,
 * `CREATE INDEX IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS` and
 * `DROP ... IF EXISTS`. `up` can run twice over the same database with no
 * effect, and `down` twice with no error.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  // The category of a state. The column is added nullable and without a
  // default so the rows that already exist can be categorized by their
  // order before the column is closed.
  await sql`
    ALTER TABLE task_state
      ADD COLUMN IF NOT EXISTS tast_category TEXT
  `.execute(db);

  await sql`
    UPDATE task_state
       SET tast_category = CASE
             WHEN tast_order = 1 THEN 'unstarted'
             WHEN tast_order = 2 THEN 'started'
             WHEN tast_order = 3 THEN 'completed'
             ELSE 'backlog'
           END
     WHERE tast_category IS NULL
  `.execute(db);

  await sql`
    ALTER TABLE task_state
      ALTER COLUMN tast_category SET DEFAULT 'unstarted'
  `.execute(db);

  await sql`
    ALTER TABLE task_state
      ALTER COLUMN tast_category SET NOT NULL
  `.execute(db);

  // The constraint is dropped before it is created so that `up` can run
  // twice: the set of five values is closed and it is the database that
  // keeps it closed.
  await sql`
    ALTER TABLE task_state
      DROP CONSTRAINT IF EXISTS tast_category_check
  `.execute(db);

  await sql`
    ALTER TABLE task_state
      ADD CONSTRAINT tast_category_check
      CHECK (tast_category IN ('backlog', 'unstarted', 'started', 'completed', 'canceled'))
  `.execute(db);

  // The linear fields of the task. Every one of them is nullable or
  // defaulted, so the rows that already exist survive the migration.
  await sql`
    ALTER TABLE task
      ADD COLUMN IF NOT EXISTS task_proj_id UUID REFERENCES project(proj_id),
      ADD COLUMN IF NOT EXISTS task_number INT,
      ADD COLUMN IF NOT EXISTS task_identifier TEXT,
      ADD COLUMN IF NOT EXISTS task_priority SMALLINT NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS task_estimate NUMERIC(6, 2),
      ADD COLUMN IF NOT EXISTS task_parent_id UUID REFERENCES task(task_id),
      ADD COLUMN IF NOT EXISTS task_start_date DATE,
      ADD COLUMN IF NOT EXISTS task_started_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS task_completed_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS task_canceled_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS task_archived_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS task_billable BOOLEAN,
      ADD COLUMN IF NOT EXISTS task_hourly_rate NUMERIC(19, 4),
      ADD COLUMN IF NOT EXISTS task_search TSVECTOR
        GENERATED ALWAYS AS (
          to_tsvector(
            'simple',
            coalesce(task_title, '') || ' ' || coalesce(task_description, '')
          )
        ) STORED
  `.execute(db);

  // Two tasks of one user can never share an identifier. The constraint is
  // a unique index because the rows that predate the migration have no
  // identifier yet (the backfill is a later migration) and NULLs do not
  // collide.
  await sql`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_task_user_identifier
      ON task (task_user_id, task_identifier)
  `.execute(db);

  await sql`
    CREATE INDEX IF NOT EXISTS idx_task_search
      ON task USING GIN (task_search)
  `.execute(db);

  // One row per user: the primary key is what makes it a fact of the
  // database and not a convention the code remembers.
  await sql`
    CREATE TABLE IF NOT EXISTS task_settings (
      tase_user_id UUID PRIMARY KEY REFERENCES "user"(user_id),
      tase_task_key TEXT NOT NULL DEFAULT 'CRM',
      tase_next_task_number INT NOT NULL DEFAULT 1,
      tase_estimate_scale TEXT,
      tase_auto_archive_days INT NOT NULL DEFAULT 30
    )
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP INDEX IF EXISTS idx_task_search`.execute(db);
  await sql`DROP INDEX IF EXISTS uq_task_user_identifier`.execute(db);

  await sql`
    ALTER TABLE task
      DROP COLUMN IF EXISTS task_search,
      DROP COLUMN IF EXISTS task_hourly_rate,
      DROP COLUMN IF EXISTS task_billable,
      DROP COLUMN IF EXISTS task_archived_at,
      DROP COLUMN IF EXISTS task_canceled_at,
      DROP COLUMN IF EXISTS task_completed_at,
      DROP COLUMN IF EXISTS task_started_at,
      DROP COLUMN IF EXISTS task_start_date,
      DROP COLUMN IF EXISTS task_parent_id,
      DROP COLUMN IF EXISTS task_estimate,
      DROP COLUMN IF EXISTS task_priority,
      DROP COLUMN IF EXISTS task_identifier,
      DROP COLUMN IF EXISTS task_number,
      DROP COLUMN IF EXISTS task_proj_id
  `.execute(db);

  await sql`
    ALTER TABLE task_state
      DROP CONSTRAINT IF EXISTS tast_category_check
  `.execute(db);

  await sql`
    ALTER TABLE task_state
      DROP COLUMN IF EXISTS tast_category
  `.execute(db);

  await sql`DROP TABLE IF EXISTS task_settings`.execute(db);
}
