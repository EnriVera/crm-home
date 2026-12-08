import { sql, type Kysely } from "kysely";

/**
 * Migración `010b_type_modules_time` — el módulo del TIMER en el set
 * cerrado de `types.type_modules` pasa de `schedules` a `time` (S4: una
 * palabra, un significado).
 *
 * Por qué:
 * - `schedules` en la base significaba el TIMER (el tipo "Evento" que
 *   siembra el usuario lo lleva), mientras `schedules` en el wire y en el
 *   frontend son las reglas recurrentes de cobro. La misma palabra, dos
 *   significados.
 * - `time` es el namespace del timer en todas las capas (el wire es
 *   `/rpc/time/*` y la pantalla es `/time`), así que el módulo de la base
 *   tiene que llamarse igual.
 *
 * Cambios:
 *   1. Se suelta la constraint `type_modules_in_closed_set` (la que
 *      acepta `schedules`).
 *   2. Backfill: toda fila que llevaba `schedules` pasa a llevar `time`.
 *   3. Se vuelve a poner la constraint, ahora con el set cerrado
 *      `{tasks, incomes, expenses, time}`.
 *
 * Qué pasa con las filas:
 * - La que llevaba `schedules` (el tipo "Evento" del seed y los tipos que
 *   el usuario haya creado para el timer) queda con `time`: el mismo
 *   dato, con el nombre del módulo que corresponde.
 * - La que NO llevaba `schedules` (un tipo de tareas, de ingresos o de
 *   gastos; o un tipo sin módulos, que significa "aplica a todos") queda
 *   EXACTAMENTE como estaba: la migración no la toca.
 * - No se borra ni se crea ninguna fila: el cambio es de nombre de módulo.
 *
 * `schedules` deja de ser un módulo válido: las reglas recurrentes de
 * cobro todavía no tienen tipos, así que no hay un módulo que las
 * represente (cuando lo tengan, el set cerrado vuelve a crecer).
 *
 * Es **idempotente**: `DROP CONSTRAINT IF EXISTS` + el backfill (que es un
 * `array_replace`: la segunda vuelta no encuentra nada que cambiar) +
 * `ADD CONSTRAINT`. Se puede correr dos veces sobre la misma base sin
 * efecto.
 *
 * El `down` devuelve todo: la constraint vuelve a aceptar `schedules` y
 * las filas que llevan `time` vuelven a llevar `schedules`.
 */

/**
 * El set cerrado de módulos, en cada estado.
 *
 * El de "up" es el vigente: `time` es el timer. El de "down" es el
 * anterior a esta migración: `schedules` era el timer.
 */
const TYPE_MODULES_UP = ["tasks", "incomes", "expenses", "time"];
const TYPE_MODULES_DOWN = ["tasks", "incomes", "expenses", "schedules"];

/** La constraint que define el set cerrado (mismo nombre que en la 007). */
const CONSTRAINT_NAME = "type_modules_in_closed_set";

export async function up(db: Kysely<unknown>): Promise<void> {
  // 1. La constraint vieja (la que acepta `schedules`) estorba: `time`
  //    todavía no es un módulo válido y el backfill no podría escribirlo.
  await sql`ALTER TABLE types DROP CONSTRAINT IF EXISTS ${sql.id(CONSTRAINT_NAME)}`.execute(
    db,
  );

  // 2. Backfill: `schedules` → `time`. `array_replace` cambia el
  //    elemento y deja el resto del array como estaba (un type con
  //    `['schedules','tasks']` queda `['time','tasks']`).
  await sql`
    UPDATE types
      SET type_modules = array_replace(type_modules, 'schedules', 'time')
      WHERE 'schedules' = ANY(type_modules)
  `.execute(db);

  // 3. La constraint nueva: el set cerrado con `time`.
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
  // El camino inverso: primero se suelta la constraint (para poder
  // escribir `schedules`), después se renombra y al final se vuelve a
  // poner la constraint vieja.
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
