---
title: Runbook — Cola de emails trabada
owner: TBD
sources:
  - apps/api/src/http/composition-root.ts
  - apps/api/src/infrastructure/email/drain-email-sending.ts
  - apps/api/src/infrastructure/email/create-email-sender.ts
  - apps/api/src/infrastructure/email/smtp-email-sender.ts
  - apps/api/src/infrastructure/email/email-kind-policy.ts
  - apps/api/src/application/email/enqueue-email.ts
  - apps/api/src/domain/ports/email-sending-repository.ts
  - apps/api/src/domain/ports/email-kind-policy.ts
  - apps/api/src/infrastructure/kysely/email-sending-repository.ts
  - apps/api/src/infrastructure/kysely/database.ts
  - apps/api/src/http/webhooks/ses-events.ts
  - apps/api/src/application/auth/request-otp.ts
  - apps/api/src/application/auth/constants.ts
  - docker-compose.yml
  - Makefile
verified: 340e51f
status: current
---

# Cola de emails trabada

**Síntomas:** el código de acceso (OTP) no llega; las filas de `email_sending`
se acumulan en `pending` o quedan en `processing`; el usuario pide el código
una y otra vez.

**Impacto:** la persona usuaria no puede iniciar sesión. La cola es del
propio proceso del API: no hay un worker externo.

## Cómo funciona la cola

```mermaid
stateDiagram-v2
    [*] --> pending: enqueue (EnqueueEmail)
    pending --> processing: claimBatch (sube emse_attempts, toma lease)
    processing --> sent: markSentBatch (guarda provider_ref)
    processing --> failed: markFailedBatch (error no retryable)
    processing --> failed: markFailedBatch (intentos agotados)
    processing --> pending: scheduleRetryBatch (error retryable, backoff)
    processing --> pending: releaseExpiredLeases (lease vencido)
    sent --> [*]: purga por retención
    failed --> [*]: purga por retención
```

- El estado de la fila es `emse_status` (`pending`, `processing`, `sent`,
  `failed`); lo que reportó el proveedor (SES) vive aparte, en
  `emse_delivery` (`apps/api/src/infrastructure/kysely/email-sending-repository.ts`).
- La cola se drena **dentro del proceso del API**: el `EmailDrainWorker`
  reclama lotes con `FOR UPDATE SKIP LOCKED`, manda con concurrencia acotada y
  cierra cada fila apenas termina su envío
  (`apps/api/src/infrastructure/email/drain-email-sending.ts`).
- El barrido periódico (`startEmailSweeper`) dispara un drenaje al boot y
  después cada `EMAIL_DRAIN_INTERVAL_MS` (default 60000). En cada pasada
  libera los leases vencidos y corre la retención.

## Check

1. **¿El barrido está corriendo?** En el log del proceso del API:

   ```bash
   # el arranque del barrido (con el intervalo y el adapter de email)
   grep -n "\[email-drain\] sweeper started" <log-del-api>

   # el resultado de cada pasada de retención
   grep -n "\[email-drain\] queue" <log-del-api>

   # el resultado de cada drenaje
   grep -n "\[email-drain\] drained" <log-del-api>
   ```

   Si **no** aparece la línea `sweeper started`, el barrido no arrancó. Las
   dos causas posibles, en el código:

   - `EMAIL_DRAIN_LOOP_ENABLED=false` (o `NODE_ENV=test`): el drenaje queda
     apagado a propósito (`apps/api/src/http/composition-root.ts`).
   - el sender de email no se pudo construir: el log dice
     `[email-drain] no se pudo construir el sender de email:` y, en ese caso,
     tampoco hay barrido (el `EmailDrainWorker` queda sin instanciar).

2. **¿Qué adapter de email está activo?** La línea del barrido lo dice
   (`sender=smtp`, `sender=ses` o `sender=console`). `sender=console` significa
   que no hay `SMTP_URL` ni `SES_FROM_EMAIL`: los correos se escriben en la
   salida del proceso y **nadie los recibe**
   (`apps/api/src/infrastructure/email/create-email-sender.ts`).

3. **Cifras de la cola.** `GET /health` incluye las últimas cifras que vio el
   barrido, en memoria (no consulta la base):

   ```bash
   curl -fsS http://localhost:3000/health
   # {"status":"ok","timestamp":"…","emailQueue":{"pending":12,"processing":0,"failed":0,"oldestClaimableAgeMs":240000}}
   ```

   `oldestClaimableAgeMs` es la edad de la fila reclamable más vieja: dice
   cuánto lleva alguien esperando su código.

4. **Estado real de las filas** (la fuente de verdad es la base):

   ```sql
   -- cuántas filas hay por estado
   SELECT emse_status, count(*)
     FROM email_sending
    GROUP BY emse_status;

   -- filas reservadas cuyo lease ya venció (o sin lease): el worker que las
   -- tenía se murió y nadie las devolvió a la cola
   SELECT emse_id, emse_kind, emse_attempts, emse_max_attempts,
          emse_lease_until, emse_next_attempt_at, emse_created_at
     FROM email_sending
    WHERE emse_status = 'processing'
      AND (emse_lease_until IS NULL OR emse_lease_until <= clock_timestamp());

   -- filas que ya agotaron el presupuesto de intentos
   SELECT emse_id, emse_kind, emse_attempts, emse_max_attempts, emse_created_at
     FROM email_sending
    WHERE emse_status = 'pending'
      AND emse_attempts >= emse_max_attempts;

   -- filas en backoff (todavía no se pueden reclamar)
   SELECT emse_id, emse_attempts, emse_max_attempts,
          emse_next_attempt_at, clock_timestamp() AS ahora
     FROM email_sending
    WHERE emse_status = 'pending'
      AND emse_next_attempt_at IS NOT NULL
      AND emse_next_attempt_at > clock_timestamp();
   ```

   Para consultar la base: `docker compose exec -T postgres psql -U crm -d crm_home`.

5. **Errores del envío**, en el log del API:

   ```bash
   grep -n "\[email-sending\] retryable send error" <log-del-api>   # se reintentó
   grep -n "\[email-sending\] send failed; attempts exhausted" <log-del-api>  # budget agotado
   grep -n "\[email-sending\] released expired leases" <log-del-api>  # se recuperaron leases
   ```

   El log nunca incluye `to`, `subject` ni `body`: sólo ids y la clasificación
   del error.

6. **¿El SMTP local recibe?** Con Mailpit (dev):

   ```bash
   curl -fsS "http://localhost:8025/api/v1/messages?limit=20"
   ```

   Si Mailpit está vacío y la fila figura como `sent`, el problema es del
   transporte, no de la cola.

## Fix

1. **El barrido está apagado** (`EMAIL_DRAIN_LOOP_ENABLED=false` o
   `NODE_ENV=test`): ponerlo en `true` (o unsetear `NODE_ENV`) y **reiniciar
   el proceso del API**. El barrido se arma en el arranque
   (`apps/api/src/http/composition-root.ts`): con `EMAIL_DRAIN_LOOP_ENABLED`
   en `false` no hay `setInterval`, ni barrido, ni envío bajo demanda al
   encolar.

2. **El sender no se pudo construir** (log
   `[email-drain] no se pudo construir el sender de email:`): corregir la
   configuración de SMTP/SES y reiniciar el API. En dev, `SMTP_URL` debe
   apuntar a Mailpit:

   ```bash
   make mail-up    # SMTP en localhost:1025, UI en http://localhost:8025
   ```

   Con `SMTP_URL=smtp://localhost:1025`, el sender es SMTP y los correos
   aparecen en la UI de Mailpit.

3. **Lease vencido** (filas en `processing` con `emse_lease_until` pasado):
   el barrido las devuelve a `pending` solo
   (`releaseExpiredLeases` corre al principio de cada drenaje). Si no se
   recuperan, el barrido no está corriendo: volver al punto 1. Para forzar la
   liberación sin esperar el barrido, reiniciar el API: al boot pide un
   drenaje de inmediato (`startEmailSweeper` llama a `trigger.request()`).

   ```bash
   # comprobar que se recuperaron
   grep -n "\[email-sending\] released expired leases" <log-del-api>
   ```

   > Inferred: reiniciar el proceso del API es seguro con la cola en este
   > estado: la fila vuelve a `pending` y el envío es **at-least-once**, así
   > que una fila que ya salió puede salir otra vez (el `drain-email-sending.ts`
   > lo dice: "una caída entre que el proveedor acepta el mensaje y la fila
   > queda cerrada devuelve la fila a la cola y la reenvía"). Para una fila de
   > OTP, el código sigue siendo válido, así que el duplicado no rompe nada.

4. **Presupuesto de intentos agotado** (`emse_attempts >= emse_max_attempts`):
   la fila va a `failed` y no sale más. El presupuesto por defecto es 5
   (`DEFAULT_EMAIL_MAX_ATTEMPTS`) y la política por kind dice 5 para `otp` y 3
   para `tasks` (`apps/api/src/infrastructure/email/email-kind-policy.ts`); el
   valor viaja en la fila (`emse_max_attempts`). La fila es terminal: no hay
   que reintentarla a mano, la persona usuaria tiene que pedir un código
   nuevo.

   Ojo con el límite del API: `requestOtp` rechaza con `RATE_LIMITED` (429)
   el cuarto envío dentro de la hora
   (`RATE_LIMIT_MAX_ATTEMPTS = 3`, `RATE_LIMIT_WINDOW_MS = 1 h`, en
   `apps/api/src/application/auth/constants.ts`).

5. **Backoff**: un error retryable reprograma la fila con backoff exponencial
   (base 30 s, tope 15 minutos). Es el comportamiento esperado: hay que
   esperar, no forzar. Para acortar la espera en dev se puede bajar
   `EMAIL_DRAIN_INTERVAL_MS` (el CI lo pone en `2000`).

6. **Retención**: la pasada de mantenimiento borra el contenido de las filas
   terminales viejas (default: 1 hora) y la fila entera (default: 30 días),
   medido desde `emse_created_at` y `COALESCE(emse_sent_at, emse_created_at)`.
   Las filas `pending` y `processing` nunca se tocan.

## Verificar que se arregló

```bash
# 1. el barrido volvió y la cola se mueve
grep -n "\[email-drain\] drained" <log-del-api> | tail -3

# 2. no quedan leases vencidos
docker compose exec -T postgres psql -U crm -d crm_home \
  -c "SELECT count(*) FROM email_sending
       WHERE emse_status = 'processing'
         AND (emse_lease_until IS NULL OR emse_lease_until <= clock_timestamp());"

# 3. el correo llegó (con Mailpit)
curl -fsS "http://localhost:8025/api/v1/messages?limit=5"

# 4. las cifras de la cola en /health
curl -fsS http://localhost:3000/health
```

## Escalate

**`TBD (owner: TBD)`.** No hay dueño declarado de la guardia ni canal de
escalamiento en el repo.

Criterio sugerido: escalar si (a) el barrido está corriendo y el adaptador es
el correcto, y las filas siguen en `pending` más de una ventana de
`EMAIL_DRAIN_INTERVAL_MS`; o (b) hay filas en `failed` de forma masiva, lo que
apunta a un problema del proveedor (SES/SMTP) y no de la cola. En producción,
el proveedor real es SES (`SES_FROM_EMAIL`), y sus eventos de entrega entran por
`POST /webhooks/ses` (`apps/api/src/http/webhooks/ses-events.ts`), que sólo se
monta si `SES_EVENTS_TOPIC_ARN` está definida.
