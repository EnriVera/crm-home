import { sql, type Kysely } from "kysely";

/**
 * Migration `008_timer_runs`: the module /time (the TIMER of PRD-v4 §8.5).
 *
 * The module `schedules` that already exists (migration 006) is ANOTHER
 * thing: the recurring billing rules (name + amount + account +
 * frequency). The timer of the PRD had no table at all, so it goes in its
 * own.
 *
 * (The module of the timer is called `/time` since S4: this header used to
 * say `/schedules`, which was the name of the module `schedules` of
 * migration 006.)
 *
 * The schema:
 * - The prefix `timr_` (4 letters), like the rest of the tables.
 * - One record per run of the timer: `start`, `end` (NULL = running),
 *   `duration_seconds` (computed when it closes) and `last_heartbeat`.
 * - `origin`: 'manual' or 'resumed' (PRD-v2 §11: a resumed run).
 * - The links (task / client / type / category) are optional: a free timer
 *   is stored without any of them (the criterion of PRD-v2 §8.4).
 * - Those links are NOT foreign keys: migration 002 drops and recreates
 *   `task`, `client`, `types` and `categories`, and a foreign key to them
 *   would break that test (and leave the timer_run table hanging). The
 *   deletion of the rows is logical all over the domain, so the
 *   referential integrity is the application's job. The foreign key to
 *   `user` does stay.
 *
 * The "one open timer" is a partial index: at most one row with
 * `timr_end IS NULL` per user.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE IF NOT EXISTS timer_run (
      timr_id UUID PRIMARY KEY,
      timr_user_id UUID NOT NULL REFERENCES "user"(user_id),
      timr_title TEXT NOT NULL,
      timr_task_id UUID,
      timr_clie_id UUID,
      timr_type_id UUID,
      timr_cate_id UUID,
      timr_start TIMESTAMPTZ NOT NULL,
      timr_end TIMESTAMPTZ,
      timr_duration_seconds INTEGER,
      timr_origin TEXT NOT NULL DEFAULT 'manual'
        CHECK (timr_origin IN ('manual', 'resumed')),
      timr_last_heartbeat TIMESTAMPTZ,
      timr_created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      timr_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      timr_deleted_at TIMESTAMPTZ
    )
  `.execute(db);

  await sql`
    CREATE INDEX IF NOT EXISTS idx_timer_run_user_open
      ON timer_run (timr_user_id)
      WHERE timr_end IS NULL AND timr_deleted_at IS NULL
  `.execute(db);

  await sql`
    CREATE INDEX IF NOT EXISTS idx_timer_run_user_start
      ON timer_run (timr_user_id, timr_start DESC)
      WHERE timr_deleted_at IS NULL
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP INDEX IF EXISTS idx_timer_run_user_start`.execute(db);
  await sql`DROP INDEX IF EXISTS idx_timer_run_user_open`.execute(db);
  await sql`DROP TABLE IF EXISTS timer_run`.execute(db);
}
