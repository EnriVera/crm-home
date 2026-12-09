import { sql, type Kysely } from "kysely";

/**
 * Migration `013_email_sending_max_attempts`: el presupuesto de intentos
 * POR FILA (S6 de `odd/tasks/email-queue-ses.md`).
 *
 * La tabla de políticas declara cuántos intentos tiene cada kind, pero el
 * worker no puede aprender kinds: el presupuesto viaja con la fila. Esta
 * columna es ese número.
 *
 * Es ADITIVA e IDEMPOTENTE (`ADD COLUMN IF NOT EXISTS`): las filas que ya
 * existen reciben el default, que es el tope global de hoy (cinco intentos),
 * así que ninguna fila cambia de comportamiento con esta migración.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  // Cuántos intentos tiene la fila antes de darla por fallida. El default es
  // el tope global de siempre: una fila vieja se comporta como siempre.
  await sql`
    ALTER TABLE email_sending
      ADD COLUMN IF NOT EXISTS emse_max_attempts INTEGER NOT NULL DEFAULT 5
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE email_sending DROP COLUMN IF EXISTS emse_max_attempts
  `.execute(db);
}
