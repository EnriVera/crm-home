import type {
  AssignedTaskIdentifier,
  TaskIdentifierAssigner,
  TaskSettingsRepository,
} from "../../domain/ports/task-settings-repository";
import { TaskProjectNotFoundError } from "../../domain/ports/task-settings-repository";
import type { Transaction } from "../../domain/ports/transaction";
import { sql } from "kysely";
import type { Database } from "./database";

/**
 * The key of a task identifier, UPPERCASE.
 *
 * `S12`: el índice único `uq_task_user_identifier` es CASE SENSITIVE, así
 * que `CRM-1` y `crm-1` serían dos identificadores distintos del mismo
 * usuario y la promesa de `S4` ("dos tasks de un usuario nunca comparten
 * identificador") dejaría de proteger nada. Lo que se guarda es la key en
 * mayúsculas, siempre.
 *
 * La comparación de keys también es case INSENSITIVE (`upper()` de los dos
 * lados): dos proyectos del mismo usuario pueden tener `web` y `WEB` —el
 * índice de keys también es case sensitive— y son el MISMO espacio de
 * números.
 */
export function normalizeTaskKey(value: string): string {
  return value.trim().toUpperCase();
}

/** El identificador de una task: `<KEY>-<n>`, con la key en MAYÚSCULAS. */
export function buildTaskIdentifier(key: string, number: number): string {
  return `${normalizeTaskKey(key)}-${number}`;
}

export interface TaskIdentifierAssignerDependencies {
  db: Database;
  /** La fila de `task_settings` del usuario (la crea si no existe). */
  taskSettingsRepository: TaskSettingsRepository;
}

/**
 * Adapter que reparte los números y los identificadores de las tasks.
 *
 * EL NÚMERO SE REPARTE DENTRO DEL ESPACIO DE KEYS, NO DENTRO DE UNA
 * COLUMNA DE CONTADOR:
 *
 * El identificador es único por USUARIO (`uq_task_user_identifier` es
 * `(task_user_id, task_identifier)`), así que los nombres que un usuario
 * puede usar son los de su espacio de keys: el par (usuario, KEY). Y ese
 * espacio puede estar servido por DOS contadores distintos:
 *
 * - `task_settings.tase_next_task_number` (la cuenta), y
 * - `project.proj_next_number` (cada proyecto),
 *
 * porque un proyecto puede llevar la misma key que la cuenta (decisión del
 * owner, L11: "Sí: se permite y el contador se comparte"). Con dos
 * contadores sirviendo un espacio, si cada uno avanzara por su cuenta dos
 * tasks del mismo usuario recibirían el mismo nombre, y el índice único
 * rechazaría la segunda, en frente del usuario.
 *
 * POR QUÉ ES ATÓMICO:
 *
 * 1. La fila de `task_settings` del usuario se BLOQUEA (`FOR UPDATE`).
 *    Todas las asignaciones de ese usuario pasan por ese lock, así que dos
 *    tasks nunca leen el mismo contador a la vez. El orden de los locks es
 *    siempre el mismo (settings, después proyectos), así que no hay
 *    deadlock.
 * 2. El número siguiente es el MAYOR de TODOS los contadores del espacio
 *    (los de los proyectos con esa key y el de la cuenta cuando su key es
 *    la del espacio) y del número más alto ya usado en el espacio. No se
 *    avanza un contador: se avanza el ESPACIO.
 * 3. Después se avanza TODOS los contadores del espacio al mismo valor.
 *    Así los dos contadores que sirven el espacio quedan sincronizados y
 *    la próxima asignación ve el mismo número desde cualquiera de los dos.
 *
 * Y el paso entero corre DENTRO de la transacción que inserta la task: el
 * número se reparte y la task que lo lleva existe, o no se reparte nada.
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
      // Fuera de una transacción el lock se suelta al terminar la
      // sentencia: dos asignaciones simultáneas leerían el mismo
      // contador. La transacción es la que hace la asignación atómica
      // con el insert de la task (S6).
      throw new Error(
        "TaskIdentifierAssigner.assign necesita la transacción del insert de la task",
      );
    }
    const db = this.resolve(trx);

    // 1. La fila de settings del usuario. Un usuario creado después de la
    //    migración no tiene fila: se crea con los defaults (`CRM` y 1).
    await this.deps.taskSettingsRepository.ensureForUser({ userId, trx });

    // 2. EL LOCK. Todas las asignaciones de este usuario se serializan
    //    acá: es lo que hace que dos tasks nunca repartan el mismo
    //    número, aunque el espacio lo sirvan dos contadores.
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
        `task_settings: la fila del usuario ${userId} no existe después de crearla`,
      );
    }
    const accountKey = normalizeTaskKey(settingsRow.tase_task_key);

    // 3. La key del espacio: la del proyecto de la task, o la de la
    //    cuenta. El proyecto tiene que ser del usuario y no estar
    //    borrado: una task de un proyecto ajeno tomaría la key (y el
    //    contador) de un proyecto que no es suyo.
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
          `El proyecto ${projectId} no existe`,
        );
      }
      key = normalizeTaskKey(projectRow.proj_key);
    }

    // 4. Los contadores del espacio: los de los proyectos del usuario
    //    cuya key es la del espacio (borrados included: sus tasks existen
    //    y sus nombres cuentan) y el de la cuenta cuando su key es la del
    //    espacio. Se bloquean todos, en orden de id, para que el bloqueo
    //    sea siempre el mismo.
    const counters = await sql<{
      proj_id: string;
      proj_next_number: number;
    }>`
      SELECT proj_id, proj_next_number
        FROM project
       WHERE proj_user_id = ${userId}
         AND upper(proj_key) = ${key}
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

    // 5. El número más alto ya usado en el espacio. Los contadores son la
    //    fuente, pero este número es la red de seguridad: si un contador
    //    quedó atrás (un proyecto creado con la key de un espacio que ya
    //    tenía tasks), el número nunca se repite igual.
    const used = await sql<{ max_number: number | null }>`
      SELECT max(task_number) AS max_number
        FROM task
       WHERE task_user_id = ${userId}
         AND task_number IS NOT NULL
         AND starts_with(task_identifier, ${`${key}-`})
    `.execute(db);
    const maxUsed = used.rows[0]?.max_number ?? 0;

    // 6. El número siguiente del espacio: el mayor de todos sus
    //    contadores y del número más alto ya usado, más uno.
    const next = Math.max(1, ...spaceCounters, maxUsed + 1);

    // 7. Se avanza EL ESPACIO: todos sus contadores quedan en el mismo
    //    valor. Si sólo se avanzara el contador del scope de la task, el
    //    otro contador del espacio quedaría atrás y la próxima task de ese
    //    scope repetiría el nombre (L11: el contador se comparte).
    await sql`
      UPDATE task_settings
         SET tase_next_task_number = ${next + 1}
       WHERE tase_user_id = ${userId}
         AND upper(tase_task_key) = ${key}
    `.execute(db);

    await sql`
      UPDATE project
         SET proj_next_number = ${next + 1}
       WHERE proj_user_id = ${userId}
         AND upper(proj_key) = ${key}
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
