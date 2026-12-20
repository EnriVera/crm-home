---
title: 0006 — Drenaje de la cola de emails dentro del proceso del API
owner: TBD
sources:
  - apps/api/nitro.config.ts
  - apps/api/src/http/composition-root.ts
  - apps/api/src/infrastructure/email/drain-email-sending.ts
  - apps/api/src/application/email/enqueue-email.ts
  - apps/api/src/application/auth/request-otp.ts
  - apps/api/src/domain/ports/email-sending-repository.ts
  - apps/api/src/infrastructure/email/email-kind-policy.ts
  - apps/api/plugins/close-composition-root.ts
  - odd/tasks/email-queue-ses.md
  - openspec/specs/api-auth/spec.md
verified: 340e51f
status: current
---

# 0006. Drenaje de la cola de emails dentro del proceso del API, sin `tasks` ni `scheduledTasks` de nitro

- **Status:** accepted
- **Date:** 2026-12-09 (commit `c1bd98b`, "feat(api): dispatch the email queue on demand", T4 de `odd/tasks/email-queue-ses.md`)
- **Deciders:** owner del proyecto, mediante las decisiones L8 y L20 de `odd/tasks/email-queue-ses.md` (L8: "One drain path: the in-process loop wins and the nitro `scheduledTasks` entry goes"). No hay registro de quién aprueba: TBD (owner: …).
- **Affects:** email (el envío) y auth (que depende del envío del OTP).

## Contexto

- La cola de emails ya existía como **outbox**: `requestOtp` inserta en
  `email_sending` y un drenador manda las filas pendientes
  (`odd/tasks/email-queue-ses.md`, L7). La feature de la cola no introduce la
  cola: cambia el **despacho**, el reclamo, la eficiencia y las plantillas.
- El motivo del cambio está en las palabras del owner (spec S1): "El correo
  del OTP sale por el drain, que corre cada minuto por defecto. No me gusta,
  como hoy se esta haciendo, que tiene un interval para ejecutar las task", y
  "quiero que se piense más las mejoras que va a tener el código para que el
  envío de correos sea rápido y eficiente".
- El diseño anterior tenía **dos drenadores en paralelo**: el `setInterval` de
  60 s en el proceso y la `scheduledTasks: "*/1 * * * *"` de nitro, con el
  archivo `apps/api/tasks/email-sending.ts` (L7 los señala como uno de los tres
  defectos que importan). El requisito vigente de `openspec/specs/api-auth/spec.md`
  todavía describe ese diseño viejo: "La task de nitro DEBE drenar
  periódicamente los registros pendientes de `email_sending`".
- El diseño anterior tenía además un **reclamo no atómico**: `findPending` era
  un `SELECT` sin lock y `markSent` un `UPDATE` sin condición, y el
  `setInterval` disparaba `void tick()` sin esperar, así que dos ticks se
  solapaban y mandaban el mismo mensaje dos veces (spec S3).
- Y el **churn de recursos**: el adapter SMTP construía un transporter nuevo
  dentro de `send()` y el bucle de drenaje construía un `Pool` y un sender en
  cada tick (spec S2).

## Decisión

El **drenaje de la cola de emails vive dentro del proceso del API**, y el
runtime **no** tiene `tasks` ni `scheduledTasks` de nitro: hay **un solo
camino de drenaje**.

En concreto:

1. `apps/api/nitro.config.ts` lo declara en su comentario: "El drenaje de la
   cola de emails vive en el proceso (composition root): un solo camino de
   drenaje. Por eso no hay `tasks` ni `scheduledTasks`." El archivo de la task
   de nitro fue borrado (commit `c1bd98b`); el directorio `apps/api/tasks/`
   está vacío en `340e51f`.
2. El proceso arma **dos piezas** en `createCompositionRoot`
   (`apps/api/src/http/composition-root.ts`):
   - un **`EmailDrainWorker`** (implementa el puerto `EmailDispatchTrigger`), que
     corre el drenaje y **no solapa corridas**: si llega un trigger durante un
     drenaje, marca `pending` y el drenaje en curso vuelve a mirar al terminar;
   - un **`startEmailSweeper`**, un barrido periódico que libera los leases
     vencidos, recupera lo que el camino rápido no vio y dispara el drenaje una
     vez al boot.
3. El **camino rápido** es el que usa `requestOtp`: después del commit,
   `emailDispatchTrigger?.request()` pide el envío sin esperarlo
   (`apps/api/src/application/auth/request-otp.ts:RequestOtp.execute`). El
   email del OTP no espera a un tick.
4. El **mecanismo** es `drainEmailSending`
   (`apps/api/src/infrastructure/email/drain-email-sending.ts`): reclama
   lotes con **lease** (`claimBatch`), manda con **concurrencia acotada**
   (`DEFAULT_CONCURRENCY = 5`), cierra **fila por fila** al terminar su envío
   (para escribir la referencia del proveedor sin esperar a las filas lentas),
   reintenta con **backoff exponencial** (`30 s` base, tope de `15 min`) hasta
   agotar el presupuesto de intentos de la fila (`emse_attempts` /
   `emse_max_attempts`; el tope global es `DEFAULT_EMAIL_MAX_ATTEMPTS = 5` y
   el del kind `otp` es `5`, en `email-kind-policy.ts`), y respeta un
   presupuesto de corrida (`DEFAULT_LIMIT = 100` filas, `DEFAULT_MAX_DURATION_MS
   = 30 s`, `DEFAULT_LEASE_MS = 120 s`).
5. La entrega es **at-least-once**: una caída entre que el proveedor acepta el
   mensaje y que la fila queda cerrada devuelve la fila a la cola.
6. La **retención de la cola** corre en el mismo barrido
   (`runEmailQueueRetention`): se borra el contenido viejo de las filas
   terminales y después las filas viejas. Los logs llevan **solo ids y
   contadores**: nunca `to`, `subject` ni `body` (PRD §9).
7. **Variables de entorno** (`apps/api/src/http/composition-root.ts:AppEnv`):

   | Variable | Default | Qué controla |
   |---|---|---|
   | `EMAIL_DRAIN_LOOP_ENABLED` | habilitado | apaga **todo** el drenaje (barrido y envío bajo demanda) cuando vale `"false"` |
   | `EMAIL_DRAIN_INTERVAL_MS` | `60000` | cada cuánto corre el barrido |
   | `EMAIL_QUEUE_CONTENT_RETENTION_MS` | `3600000` (1 h) | ventana de retención del **contenido** de las filas terminales (el código OTP en claro no sobrevive más que esto) |
   | `EMAIL_QUEUE_ROW_RETENTION_MS` | `2592000000` (30 d) | ventana de retención de la **fila**; nunca menor que la del contenido |

   > Nota: las dos últimas empiezan por `EMAIL_QUEUE_`, no por `EMAIL_DRAIN_`;
   > gobiernan la **retención**, que corre en el barrido, no el intervalo del
   > drenaje.
8. El drenaje **no corre en los tests**: `NODE_ENV=test` lo desactiva entero
   (barrido y camino rápido), porque comparte base con las suites de
   integración. Un SMTP mal configurado tampoco tumba el arranque: el error
   queda a la vista y la cola sigue esperando.

## Alternativas consideradas

| Opción | Por qué no |
|---|---|
| `scheduledTasks` de nitro (`"*/1 * * * *"`) con `apps/api/tasks/email-sending.ts` | Fue el diseño anterior (lo describe todavía `openspec/specs/api-auth/spec.md`) y convivía con el `setInterval` del proceso: **dos drenadores en paralelo** que se solapaban y podían mandar el mismo mensaje dos veces (L7). Decidido en L8: "One drain path: the in-process loop wins and the nitro `scheduledTasks` entry goes". El archivo fue borrado en `c1bd98b`. |
| Un worker externo (cola dedicada, cron del contenedor, servicio aparte) | No hay registro de una discusión: la decisión L8 fue entre los dos caminos que ya existían. > Inferred: un proceso por tipo de despliegue (el API) mantiene el reclamo atómico en la misma base y evita otro despliegue que operar. |
| Dejar el envío **bajo demanda** (disparar el drenaje solo cuando alguien pide un email) | Se mantiene como camino rápido, pero no alcanza: si el proceso muere después del commit y antes del envío, la fila queda esperando. Por eso el barrido periódico sigue existiendo (`startEmailSweeper`) y dispara una vez al boot. |
| Un `setInterval` simple, sin lease ni backoff | Es lo que había (`void tick()` sin esperar) y producía envíos duplicados y solapados (spec S3). El lease y el backoff son la corrección. |
| Reclamo sin lease (`SELECT` + `UPDATE` incondicional) | Ver S3: dos workers —en un proceso o en varios— podían mandar la misma fila. El lease (`emse_lease_until`) hace que solo el dueño de la fila la cierre. |

## Consecuencias

- **Good:**
  - **El OTP sale sin esperar al intervalo**: `requestOtp` dispara el drenaje
    después del commit; el intervalo deja de estar en el camino feliz (S1).
  - **Un solo camino de drenaje**: no hay cron de nitro que duplica el
    trabajo ni dos procesos peleando por la misma fila.
  - **Un solo sender y un solo pool por proceso**, construidos una vez (S2): no
    hay handshake TCP+TLS+AUTH por email ni sockets filtrados.
  - **El reclamo es atómico y escalable a más de un usuario o más de una
    instancia** (S3): `claimBatch` reserva con lease y `releaseExpiredLeases`
    recupera lo que un worker caído dejó tomado.
  - La cola es **genérica**: la plantilla y la política viven por `kind`
    (`otp`, `tasks`) en una tabla de políticas; agregar un kind no toca la
    cola, el worker ni el transporte (S5, S6).
- **Bad:**
  - **El drenaje existe donde corre el API**: si el proceso no está arriba, la
    cola no avanza. Con varias instancias, cada una drena (correcto por el
    lease, pero multiplica la configuración y los logs).
  - La entrega es **at-least-once**: una caída entre que el proveedor acepta el
    mensaje y que la fila queda cerrada reenvía el mensaje. El daño posible
    (un código viejo después de uno nuevo) está acotado por el TTL y por el
    límite de tasa (L8).
  - **El nombre `EMAIL_DRAIN_LOOP_ENABLED` engaña**: apaga también el envío
    bajo demanda, no solo el "loop". La decisión registrada fue conservar el
    comportamiento y no renombrar (L20).
  - En `NODE_ENV=test` **no se ejercita el camino rápido**: el envío bajo
    demanda queda sin cobertura en las suites que comparten base (L20).
  - `openspec/specs/api-auth/spec.md` sigue exigiendo la task de nitro: el
    requisito vigente **contradice el código** y hay que corregirlo.
- **Follow-ups:**
  - Corregir el requisito "Puerto EmailSender con adapters consola/SMTP y task
    de drenaje" de `openspec/specs/api-auth/spec.md` para que describa el
    drenaje en proceso.
  - Cerrar el requisito de la promesa `close()` que quedó pendiente entre
    unidades (L20) y que hoy resuelve el plugin de nitro
    (`apps/api/plugins/close-composition-root.ts`).

## Features afectadas

email (directa: la cola, el worker, el barrido y la retención). auth (indirecta:
el OTP depende del envío; `requestOtp` dispara el drenaje después del commit).

## Open questions

- ¿Se va a aplicar el mismo patrón (drenaje en proceso) a otras colas o
  trabajos periódicos del API? Hoy no hay ninguna otra cola (`owner: TBD`).
- ¿Qué pasa con las instancias sin `SES_FROM_EMAIL` ni SMTP configurado: el
  sender de fallback escribe en consola y la fila queda `sent`? El código del
  adapter no está anotado como decisión (`owner: TBD`).
- ¿Se actualiza `openspec/specs/api-auth/spec.md` (requisito de la task de
  nitro)? Es un archivo fuera de las superficies de esta tarea
  (`owner: TBD`).

---

*Reconstruido desde el código en `340e51f`; confirmar o corregir.*
