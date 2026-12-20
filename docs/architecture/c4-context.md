---
title: Contexto del sistema (C4 nivel 1)
owner: TBD
sources:
  - README.md
  - apps/api/src/http/composition-root.ts
  - apps/api/src/application/auth/request-otp.ts
  - apps/api/src/application/auth/verify-otp.ts
  - apps/api/src/http/webhooks/ses-events.ts
  - apps/api/src/infrastructure/email/create-email-sender.ts
  - apps/api/src/infrastructure/kysely/database.ts
  - apps/api/src/infrastructure/otel/create-telemetry.ts
  - apps/api/src/http/auth/cookie.ts
  - apps/web/app/shared/vendor/orpc/client.ts
  - apps/web/tests/e2e/cleanup.ts
  - packages/contract/src/index.ts
  - docker-compose.yml
verified: 340e51f
status: current
---

# Contexto del sistema

CRM-HOME es una aplicación web multi-usuario para freelancers que reúne tareas,
time-tracking y finanzas sobre un único modelo de datos (`README.md`). El
único tipo de actor es el propio freelancer: entra con su email, recibe un
código OTP por correo y a partir de ahí trabaja con una sesión propia
(`apps/api/src/application/auth/request-otp.ts`,
`apps/api/src/application/auth/verify-otp.ts`). En el código de esta versión
no hay ningún otro actor: no existe un rol administrador ni un back-office.

> Inferred: el producto es de un solo tenant por usuario (cada fila de datos
> lleva su `*_user_id`, por ejemplo `apps/api/src/infrastructure/kysely/database.ts:TaskTable`),
> y por eso el contexto no modela ni una organización ni un administrador
> distinto.

```mermaid
flowchart LR
    user(["Freelancer<br/>usuario autenticado por OTP"])
    subgraph crm["CRM-HOME"]
        web["Web app<br/>SPA Nuxt 4"]
        api["API<br/>Nitro 3 preset bun + oRPC"]
    end
    pg[("PostgreSQL 17<br/>base de datos")]
    smtp["Proveedor de correo<br/>Mailpit en dev / AWS SES en prod"]
    events["AWS SNS<br/>eventos de entrega de SES"]
    otlp["Colector OTLP<br/>opcional"]
    user -->|"login con código OTP"| web
    web -->|"oRPC + cookie de sesión"| api
    api -->|"SQL (Kysely)"| pg
    api -->|"envío de correos transaccionales"| smtp
    events -->|"POST /webhooks/ses"| api
    api -.->|"trazas (si hay endpoint)"| otlp
```

## Actores y sistemas externos

| Actor o sistema | Rol | Integración | Owner |
|---|---|---|---|
| Freelancer | Usuario único de la aplicación: gestiona sus tareas, sus proyectos, sus horas y sus finanzas | Web (navegador), sesión por cookie `crm_session` (`apps/api/src/http/auth/cookie.ts:SESSION_COOKIE_NAME`) | TBD |
| PostgreSQL 17 | Persistencia única: usuarios, sesiones, tareas, finanzas, cola de emails | SQL con Kysely + `pg` (`apps/api/src/infrastructure/kysely/database.ts:createDatabase`); en local, servicio `postgres:17-alpine` (`docker-compose.yml`) | TBD |
| Mailpit | Servidor SMTP de desarrollo: captura los correos (incluido el OTP) sin salir a internet | SMTP en `localhost:1025`, UI en `http://localhost:8025` (`docker-compose.yml:mailpit`) | TBD |
| AWS SES | Proveedor de correo en producción: el selector de adapter elige SES cuando `SES_FROM_EMAIL` está definida (`apps/api/src/infrastructure/email/create-email-sender.ts:createEmailSender`) | API v2 de SES (`@aws-sdk/client-sesv2`), región por `AWS_REGION` (por defecto `us-east-1`) | TBD |
| AWS SNS (eventos de SES) | Entrega a la API el resultado de cada envío (entregado, demorado, rebotado, queja) | `POST /webhooks/ses`; solo se monta si `SES_EVENTS_TOPIC_ARN` está definida y se valida la firma del sobre (`apps/api/src/http/webhooks/ses-events.ts:createSesEventsHandler`) | TBD |
| Colector OTLP | Receptor opcional de trazas de la API | `OTEL_EXPORTER_OTLP_ENDPOINT`; sin esa variable la telemetría es un adapter no-op (`apps/api/src/infrastructure/otel/create-telemetry.ts:createTelemetry`) | TBD |

## Fronteras de confianza

- El navegador es el único cliente de la API: no hay SDK ni app móvil en el
  repositorio. El único cliente oRPC del repo está en el wrapper de terceros
  `apps/web/app/shared/vendor/orpc/client.ts`.
- La API es el único dueño de la base en runtime: el frontend no habla con
  PostgreSQL. El único uso de `pg` en `apps/web` es el script de limpieza del
  smoke e2e (`apps/web/tests/e2e/cleanup.ts`), que borra los usuarios `e2e-*`.
- El proveedor de correo es externo y asíncrono: la API escribe en su propia
  tabla `email_sending` y el resultado vuelve por webhook (`apps/api/src/infrastructure/kysely/email-sending-repository.ts:KyselyEmailSendingRepository`).

## Open questions

- ¿Quién es el owner del producto y de la operación (equipo, persona, contacto
  de guardia)?
- ¿Cuál es la política de datos personales del sistema (retención, supresión y
  portabilidad de los datos, y qué se le comunica a los proveedores de correo)?
- ¿Se va a integrar algún proveedor de identidad o de cobro en el futuro? No
  hay ningún código que lo sugiera hoy: la única vía de acceso es el OTP.
- ¿El despliegue productivo va a ser single-tenant por freelance (una
  instalación por usuario) o multi-tenant compartido? El código es
  multi-tenant por `user_id`, pero eso no dice nada del modelo comercial.
