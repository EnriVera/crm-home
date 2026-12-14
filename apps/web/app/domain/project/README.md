# project

Bounded context for the projects: the entity, its lifecycle and the
filter of the list. Pure TypeScript, no Vue, Nuxt, orpc or TanStack
imports (PRD-v4 §11.4).

The wire is snake_case (`proj_*`) and the domain is camelCase: the
mapping lives in `app/infrastructure/project/orpc-project.ts`.

There is no screen yet: PRD-v5 §10.5 does not list one and the nav has
no entry for it, so the slice ends at the composable
(`app/shared/composables/use-projects.ts`).
