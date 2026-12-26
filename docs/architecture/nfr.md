---
title: Requisitos no funcionales
owner: TBD
sources:
  - apps/api/src/application/auth/constants.ts
  - apps/api/src/application/auth/request-otp.ts
  - apps/api/src/application/auth/verify-otp.ts
  - apps/api/src/application/auth/get-session.ts
  - apps/api/src/http/auth/cookie.ts
  - apps/api/src/http/composition-root.ts
  - apps/api/src/domain/ports/email-sending-repository.ts
  - apps/api/src/infrastructure/email/drain-email-sending.ts
  - apps/api/src/infrastructure/email/email-kind-policy.ts
  - apps/api/src/infrastructure/kysely/email-sending-repository.ts
  - apps/api/src/infrastructure/kysely/database.ts
  - apps/api/src/infrastructure/kysely/migrations/009_timer_run_unique_open_index.ts
  - apps/api/src/infrastructure/kysely/migrations/013_email_sending_max_attempts.ts
verified: 340e51f
status: current
---

# Requisitos no funcionales

Cada objetivo necesita una fuente (una decisión, un contrato, una persona).
Cuando ningún archivo los dice, el valor queda como `TBD (owner: …)` y la
pregunta correspondiente está en **Open questions**. En este repositorio
**no hay SLO, ni objetivo de latencia, ni política de backups ni de
retención de datos de negocio**: lo único que está escrito en el código son
las ventanas de vida de la autenticación, la retención y los reintentos de la
cola de emails, y una garantía de integridad en la base.

## Panorama

| Área | Objetivo | Medido por | Fuente | Valor actual |
|---|---|---|---|---|
| Disponibilidad (SLO) | TBD (owner: TBD) | TBD (owner: TBD) | — | TBD (owner: TBD) |
| Latencia p95 de los endpoints | TBD (owner: TBD) | TBD (owner: TBD) | — | TBD (owner: TBD) |
| Throughput / límites de escala | TBD (owner: TBD) | TBD (owner: TBD) | — | TBD (owner: TBD) |
| Retención de datos de negocio (tareas, finanzas, timer) | TBD (owner: TBD) | TBD (owner: TBD) | — | TBD (owner: TBD) |
| Retención de datos personales | TBD (owner: TBD) | TBD (owner: TBD) | — | TBD (owner: TBD) |
| Backups (RPO / RTO) | TBD (owner: TBD) | TBD (owner: TBD) | — | TBD (owner: TBD) |
| Coste de infraestructura | TBD (owner: TBD) | TBD (owner: TBD) | — | TBD (owner: TBD) |
| Capacidad de la cola de emails | Ver la tabla de abajo | Cifras de la cola en `GET /health` (`oldestClaimableAgeMs`, `pending`, `processing`, `failed`) | `apps/api/src/http/composition-root.ts:runEmailQueueRetention` | Definida en código |
| Vida y límites de la sesión | Ver la tabla de abajo | — | `apps/api/src/application/auth/constants.ts` | Definido en código |
| Integridad del timer | Ver la tabla de abajo | — | `apps/api/src/infrastructure/kysely/migrations/009_timer_run_unique_open_index.ts` | Definido en código |

## Autenticación y sesión

| Parámetro | Valor | Fuente |
|---|---|---|
| Vida del código OTP | 10 minutos (`10 * 60 * 1000` ms) | `apps/api/src/application/auth/constants.ts:OTP_TTL_MS` |
| Solicitudes de código por email | 3 por hora (`RATE_LIMIT_WINDOW_MS` = 1 h); al superar el tope se lanza `RateLimitedError` | `apps/api/src/application/auth/constants.ts:RATE_LIMIT_MAX_ATTEMPTS`, `RATE_LIMIT_WINDOW_MS`; aplicado en `apps/api/src/application/auth/request-otp.ts:RequestOtp.execute` |
| Intentos de verificación por código | 5: con `login.attempts >= 5` el veredicto es `invalid` | `apps/api/src/application/auth/verify-otp.ts:VerifyOtp.execute` |
| Vida de la sesión | 30 días (`30 * 24 * 60 * 60 * 1000` ms) | `apps/api/src/application/auth/constants.ts:SESSION_TTL_MS` |
| Umbral de renovación | 15 días: cuando el tiempo que le queda a la sesión es menor que el umbral, `GetSession` renueva `expiresAt` (otro `SESSION_TTL_MS` desde ahora) y devuelve `renewed: true` | `apps/api/src/application/auth/constants.ts:SESSION_RENEWAL_THRESHOLD_MS`; aplicado en `apps/api/src/application/auth/get-session.ts:GetSession.execute` |
| Vida de la cookie | `Max-Age=2592000` (30 días) | `apps/api/src/http/auth/cookie.ts:SESSION_COOKIE_MAX_AGE_SECONDS` |
| Atributos de la cookie | `Path=/`, `HttpOnly`, `SameSite=Lax`, `Secure` salvo que `SESSION_COOKIE_SECURE=false` | `apps/api/src/http/auth/cookie.ts:sessionCookieAttributes`, `isSecureCookie` |
| Nombre de la cookie | `crm_session` | `apps/api/src/http/auth/cookie.ts:SESSION_COOKIE_NAME` |

## Cola de emails: retención y reintentos

La cola es la tabla `email_sending` y la opera un worker dentro del proceso de
la API (`EmailDrainWorker` en
`apps/api/src/http/composition-root.ts:createCompositionRoot`). Todo lo que
sigue está escrito en el código:

| Parámetro | Valor | Fuente |
|---|---|---|
| Retención del **contenido** de una fila terminal | 1 hora por defecto (`60 * 60 * 1000` ms), configurable con `EMAIL_QUEUE_CONTENT_RETENTION_MS` | `apps/api/src/http/composition-root.ts:DEFAULT_CONTENT_RETENTION_MS` y el campo homónimo de `AppEnv` |
| Retención de la **fila** terminal | 30 días por defecto (`30 * 24 * 60 * 60 * 1000` ms), configurable con `EMAIL_QUEUE_ROW_RETENTION_MS` | `apps/api/src/http/composition-root.ts:DEFAULT_ROW_RETENTION_MS` y el campo homónimo de `AppEnv` |
| Relación entre las dos ventanas | La ventana de la fila nunca puede ser menor que la del contenido (`rowTtlMs = Math.max(rowTtlMs, contentTtlMs)`) | `apps/api/src/http/composition-root.ts:createCompositionRoot` |
| Alcance de la purga | Sólo filas terminales (`sent`, `failed`): una fila `pending` o `processing` no se toca | `apps/api/src/infrastructure/kysely/email-sending-repository.ts:KyselyEmailSendingRepository.purgeExpired` |
| Presupuesto de intentos por fila | 5 por defecto global (`DEFAULT_EMAIL_MAX_ATTEMPTS`); por kind: `otp` 5, `tasks` 3 | `apps/api/src/domain/ports/email-sending-repository.ts:DEFAULT_EMAIL_MAX_ATTEMPTS`; `apps/api/src/infrastructure/email/email-kind-policy.ts:EMAIL_KIND_POLICIES`; columna `emse_max_attempts` en `apps/api/src/infrastructure/kysely/migrations/013_email_sending_max_attempts.ts` |
| Programación del siguiente intento | Backoff exponencial sobre el número de intento: base 30 s (`DEFAULT_BACKOFF_BASE_MS`), tope 15 minutos (`DEFAULT_BACKOFF_MAX_MS`); se escribe en `emse_next_attempt_at` | `apps/api/src/infrastructure/email/drain-email-sending.ts:drainEmailSending` (constantes locales `DEFAULT_BACKOFF_BASE_MS` y `DEFAULT_BACKOFF_MAX_MS`, con la función `backoffMs`) |
| Reserva de la fila (lease) | 120 s (`DEFAULT_LEASE_MS`); el lease se mide con `clock_timestamp()` y se guarda en `emse_lease_until` | `apps/api/src/infrastructure/email/drain-email-sending.ts:DEFAULT_LEASE_MS`; `apps/api/src/infrastructure/kysely/email-sending-repository.ts:KyselyEmailSendingRepository.claimBatch` |
| Recuperación de leases vencidos | En cada corrida, las filas `processing` sin lease o con lease vencido vuelven a `pending` | `apps/api/src/infrastructure/kysely/email-sending-repository.ts:KyselyEmailSendingRepository.releaseExpiredLeases` |
| Exclusión mutua entre workers | `SELECT ... FOR UPDATE SKIP LOCKED`: dos workers nunca reclaman la misma fila | `apps/api/src/infrastructure/kysely/email-sending-repository.ts:KyselyEmailSendingRepository.claimBatch` |
| Presupuesto de una corrida | 100 filas, lotes de 10, 5 envíos concurrentes, 30 s de duración máxima | `apps/api/src/infrastructure/email/drain-email-sending.ts:drainEmailSending` (constantes locales `DEFAULT_LIMIT` y `DEFAULT_MAX_DURATION_MS`; exportadas `DEFAULT_CHUNK_SIZE` y `DEFAULT_CONCURRENCY`) |
| Intervalo del barrido | 60 s por defecto, configurable con `EMAIL_DRAIN_INTERVAL_MS` | `apps/api/src/http/composition-root.ts:parseDrainIntervalMs` |
| Contador de intentos | `emse_attempts` sube en el reclamo (no en el error): un worker que muere igual cuenta su intento | `apps/api/src/infrastructure/kysely/email-sending-repository.ts:KyselyEmailSendingRepository.claimBatch` y `scheduleRetryBatch` |
| Semántica de entrega | at-least-once: una caída entre que el proveedor acepta el mensaje y el cierre de la fila reenvía el correo | `apps/api/src/infrastructure/email/drain-email-sending.ts:drainEmailSending` |
| Telemetría de la cola | `GET /health` expone `oldestClaimableAgeMs`, `pending`, `processing` y `failed` (cifras del último barrido, en memoria) | `apps/api/src/http/composition-root.ts:healthPayload`, `runEmailQueueRetention` |

## Integridad de datos

| Regla | Cómo se garantiza | Fuente |
|---|---|---|
| Como máximo **una corrida de timer abierta por usuario** | Índice parcial **único** `idx_timer_run_user_open` sobre `timer_run (timr_user_id)` con la condición `timr_end IS NULL AND timr_deleted_at IS NULL`; la migración cierra primero las duplicadas preexistentes (deja abierta la más reciente) | `apps/api/src/infrastructure/kysely/migrations/009_timer_run_unique_open_index.ts:up` |

## Open questions

- **SLO y disponibilidad**: ¿qué disponibilidad se le promete al usuario
  (y al owner del servicio)? No hay ningún objetivo escrito ni instrumentación
  de producción que lo mida.
- **Latencia**: ¿qué p95 se acepta para `GET /health`, para las procedures oRPC
  de escritura y para el envío de un correo? Hoy no hay ningún objetivo ni
  medición en el repositorio.
- **Escala**: ¿cuántos usuarios concurrentes, cuántas filas por tabla y qué
  tasa de correos se esperan? El diseño (pool de Postgres por proceso, worker
  de emails dentro de la API) sugiere un único proceso, pero el número no
  está escrito en ningún lado.
- **Backups**: ¿con qué frecuencia se hace backup de la base, con qué RPO y
  con qué RTO se restaura? No hay script, cron ni configuración de backup en
  el repositorio.
- **Retención de datos de negocio**: ¿cuánto se guardan las tareas, los
  ingresos, los gastos, las transferencias, los horarios y las corridas del
  timer? No hay borrado por antigüedad en el código (sólo la purga de la cola
  de emails).
- **Retención de datos personales**: ¿cuánto se conservan el email, el
  nombre, el estudio y los `login` (que guardan el código OTP en claro)?
  `apps/api/src/infrastructure/kysely/database.ts:LoginTable` no tiene columna
  de expiración del código más allá de `logi_expires_at`.
- **Recuperación ante desastres**: ¿qué pasa con la base si el proceso de
  email cae a mitad de un envío? El diseño es at-least-once y el barrido
  libera los leases vencidos, pero no está escrito en ningún documento.
- **Coste**: ¿qué presupuesto mensual se acepta para la base y para el
  proveedor de correo?
- **Observabilidad**: ¿dónde se miran las trazas? El colector OTLP es
  opcional y configurable (`OTEL_EXPORTER_OTLP_ENDPOINT`), pero no hay un
  destino declarado ni retención de trazas definida.
