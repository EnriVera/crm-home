import { sql, type Kysely } from "kysely";

/**
 * Migration `012_email_sending_queue`: the columns that turn `email_sending`
 * into a queue a worker can RESERVE (S3 of `odd/tasks/email-queue-ses.md`,
 * decision L10).
 *
 * The decision L10 fixes: the lifecycle keeps the `emse_status` vocabulary
 * that already exists (`pending` → `processing` → `sent` / `failed`). The
 * status is NOT renamed and NOT constrained — `pending`, `sent` and `failed`
 * keep working exactly as before, and `processing` is the new state of a row
 * that a worker holds with a lease. What the provider reported is a
 * DIFFERENT thing, so it lives in its own column: `emse_delivery`.
 *
 * Every new column has a default (or is nullable), so the rows that already
 * exist and the readers that already exist keep working: this migration is
 * ADDITIVE and the current drain does not change.
 *
 * The columns:
 * - `emse_kind TEXT NOT NULL DEFAULT 'otp'`: WHICH kind of email the row is
 *   (`otp`, `tasks`, …). The queue does not know what a kind means; the
 *   policy table does (S6).
 * - `emse_priority INTEGER NOT NULL DEFAULT 100`: the order of the claim.
 *   The LOWER the number, the sooner the row is claimed.
 * - `emse_text TEXT NULL`: the plain-text alternative of `emse_body` (the
 *   renderer renders it; the row stores it, so the worker never renders).
 * - `emse_provider_ref TEXT NULL`: the id the provider gave the message
 *   (the SES `MessageId`), so a delivery event can be traced back to the row.
 * - `emse_attempts INTEGER NOT NULL DEFAULT 0`: how many times the row was
 *   claimed. It goes up when the row is claimed, so a row that a crashed
 *   worker held counts its attempt too.
 * - `emse_next_attempt_at TIMESTAMPTZ NULL`: when the row may be claimed
 *   again. NULL = whenever (the default).
 * - `emse_lease_until TIMESTAMPTZ NULL`: until when the row is reserved by
 *   the worker that claimed it. When it expires, the row goes back to
 *   `pending` and another worker can take it.
 * - `emse_delivery TEXT NULL`: what the PROVIDER reported (delivered,
 *   delayed, bounced, complaint). It is NOT our queue state.
 *
 * The index `idx_email_sending_claim` is PARTIAL (`WHERE emse_status =
 * 'pending'`), the same criterion the other partial indexes of this
 * repository use: it only carries the rows that can be claimed, and it
 * carries them in the order the claim asks for (`emse_priority`,
 * `emse_created_at`).
 *
 * It is IDEMPOTENT (`ADD COLUMN IF NOT EXISTS` + `CREATE INDEX IF NOT
 * EXISTS`): it can run twice over the same database with no effect. The
 * `down` drops what this migration added and it is destructive, like the
 * `down` of every other migration here.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  // Which kind of email the row is. The default keeps the rows that already
  // exist meaningful: they are all OTPs.
  await sql`
    ALTER TABLE email_sending
      ADD COLUMN IF NOT EXISTS emse_kind TEXT NOT NULL DEFAULT 'otp'
  `.execute(db);

  // The order of the claim: the lower the number, the sooner.
  await sql`
    ALTER TABLE email_sending
      ADD COLUMN IF NOT EXISTS emse_priority INTEGER NOT NULL DEFAULT 100
  `.execute(db);

  // The plain-text alternative of the body (the renderer renders it).
  await sql`
    ALTER TABLE email_sending
      ADD COLUMN IF NOT EXISTS emse_text TEXT
  `.execute(db);

  // The id the provider gave the message (the SES `MessageId`).
  await sql`
    ALTER TABLE email_sending
      ADD COLUMN IF NOT EXISTS emse_provider_ref TEXT
  `.execute(db);

  // How many times the row was claimed.
  await sql`
    ALTER TABLE email_sending
      ADD COLUMN IF NOT EXISTS emse_attempts INTEGER NOT NULL DEFAULT 0
  `.execute(db);

  // When the row may be claimed again (NULL = whenever).
  await sql`
    ALTER TABLE email_sending
      ADD COLUMN IF NOT EXISTS emse_next_attempt_at TIMESTAMPTZ
  `.execute(db);

  // Until when the row is reserved by the worker that claimed it.
  await sql`
    ALTER TABLE email_sending
      ADD COLUMN IF NOT EXISTS emse_lease_until TIMESTAMPTZ
  `.execute(db);

  // What the PROVIDER reported (delivered, delayed, bounced, complaint).
  await sql`
    ALTER TABLE email_sending
      ADD COLUMN IF NOT EXISTS emse_delivery TEXT
  `.execute(db);

  // The index that supports the claim: only the rows that can be claimed,
  // in the order the claim asks for.
  await sql`
    CREATE INDEX IF NOT EXISTS idx_email_sending_claim
      ON email_sending (emse_priority, emse_created_at)
      WHERE emse_status = 'pending'
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP INDEX IF EXISTS idx_email_sending_claim`.execute(db);
  await sql`ALTER TABLE email_sending DROP COLUMN IF EXISTS emse_delivery`.execute(
    db,
  );
  await sql`ALTER TABLE email_sending DROP COLUMN IF EXISTS emse_lease_until`.execute(
    db,
  );
  await sql`ALTER TABLE email_sending DROP COLUMN IF EXISTS emse_next_attempt_at`.execute(
    db,
  );
  await sql`ALTER TABLE email_sending DROP COLUMN IF EXISTS emse_attempts`.execute(
    db,
  );
  await sql`ALTER TABLE email_sending DROP COLUMN IF EXISTS emse_provider_ref`.execute(
    db,
  );
  await sql`ALTER TABLE email_sending DROP COLUMN IF EXISTS emse_text`.execute(
    db,
  );
  await sql`ALTER TABLE email_sending DROP COLUMN IF EXISTS emse_priority`.execute(
    db,
  );
  await sql`ALTER TABLE email_sending DROP COLUMN IF EXISTS emse_kind`.execute(db);
}
