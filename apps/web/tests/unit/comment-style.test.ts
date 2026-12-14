import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The comments of the files this pass touches (R-02, R-31).
 *
 * Two rules, both mechanical:
 *  - no em dash in a comment (R-02): the text the agent writes does not
 *    carry one;
 *  - the comments are in English (the tree was unified in that language
 *    and the session mixed the two languages back in).
 *
 * The list is the surface of the pass: the files of the audit (the ones
 * named by the findings) plus the ones the pass rewrote. A comment that
 * quotes a Spanish label of the product ("esta semana") is not a Spanish
 * comment, so the quoted text is left out of the check.
 */

/**
 * The root of the repository.
 *
 * The suite runs from `apps/web` (turbo runs the tasks per package) and the
 * files of the pass reach the api and the contract, so the root is the
 * first candidate that holds the web app.
 */
const ROOT = [
  process.cwd(),
  resolve(process.cwd(), ".."),
  resolve(process.cwd(), "../.."),
].find((candidate) => existsSync(resolve(candidate, "apps/web/app"))) ?? ".";

const FILES = [
  // The web app, the shell and the login.
  "apps/web/app/layouts/auth.vue",
  "apps/web/app/layouts/default.vue",
  "apps/web/app/router/routes.ts",
  "apps/web/app/assets/css/tokens.css",
  "apps/web/app/domain/project/entities.ts",
  "apps/web/app/domain/time/entities.ts",
  "apps/web/app/shared/composables/use-projects.ts",
  "apps/web/app/shared/vendor/icons/keyline-icons.ts",
  "apps/web/app/shared/vendor/icons/vendor-keyline-icons.mjs",
  "apps/web/app/shared/vendor/primevue/preset.ts",
  "apps/web/app/ui/molecules/palette-swatch.vue",
  "apps/web/app/ui/molecules/sidebar-nav-item.vue",
  "apps/web/app/ui/organisms/app-sidebar.vue",
  "apps/web/app/ui/organisms/app-topbar.vue",
  "apps/web/app/ui/organisms/appearance-settings.vue",
  "apps/web/app/ui/organisms/task-drawer.vue",
  "apps/web/app/ui/views/login-verification.vue",
  "apps/web/app/ui/views/login.vue",
  "apps/web/app/ui/views/time.vue",
  "apps/web/i18n/i18n.config.ts",
  // The API, the contract and the tests.
  "apps/api/src/application/projects/archive-project.ts",
  "apps/api/src/application/projects/create-project.ts",
  "apps/api/src/application/projects/get-project.ts",
  "apps/api/src/application/projects/list-projects.ts",
  "apps/api/src/application/projects/remove-project.ts",
  "apps/api/src/application/projects/reorder-projects.ts",
  "apps/api/src/application/projects/update-project.ts",
  "apps/api/src/application/tasks/create-task.ts",
  "apps/api/src/application/tasks/create-task.test.ts",
  "apps/api/src/application/tasks/update-task.ts",
  "apps/api/src/domain/ports/task-settings-repository.ts",
  "apps/api/src/http/auth/auth-routes.ts",
  "apps/api/src/http/project/project-routes.ts",
  "apps/api/src/http/router.ts",
  "apps/api/src/http/rpc-context.ts",
  "apps/api/src/http/rpc-server.ts",
  "apps/api/src/http/rpc-server.integration.test.ts",
  "apps/api/src/http/rpc-server.namespaces.integration.test.ts",
  "apps/api/src/http/schedules/schedules-routes.ts",
  "apps/api/src/http/tasks/tasks-routes.ts",
  "apps/api/src/http/tasks/tasks-routes.test.ts",
  "apps/api/src/http/time/timer-routes.ts",
  "apps/api/src/infrastructure/kysely/database.ts",
  "apps/api/src/infrastructure/kysely/migration-010b-type-modules-time.integration.test.ts",
  "apps/api/src/infrastructure/kysely/migration-010c-task-type-nullable.integration.test.ts",
  "apps/api/src/infrastructure/kysely/migration-011-projects.integration.test.ts",
  "apps/api/src/infrastructure/kysely/task-identifier.ts",
  "apps/api/src/infrastructure/kysely/task-identifier.integration.test.ts",
  "apps/api/src/infrastructure/kysely/task-repository.ts",
  "apps/api/src/infrastructure/kysely/task-repository.integration.test.ts",
  "apps/api/src/infrastructure/kysely/task-settings-repository.ts",
  "apps/api/src/infrastructure/kysely/migrations/007_types_multi_module.ts",
  "apps/api/src/infrastructure/kysely/migrations/008_timer_runs.ts",
  "apps/api/src/infrastructure/kysely/migrations/010b_type_modules_time.ts",
  "apps/api/src/infrastructure/kysely/migrations/010c_task_type_nullable.ts",
  "apps/api/src/infrastructure/kysely/migrations/011_projects.ts",
  "packages/contract/src/config/types-contracts.ts",
  "packages/contract/src/index.ts",
  "packages/contract/src/project/contracts.ts",
  "packages/contract/src/task/contracts.ts",
  "packages/contract/src/time/timer-contracts.ts",
  "apps/web/tests/e2e/contrast.spec.ts",
  "apps/web/tests/e2e/touch-targets.spec.ts",
  "apps/web/tests/unit/app-sidebar.test.ts",
  "apps/web/tests/unit/app-topbar.test.ts",
  "apps/web/tests/unit/appearance-settings.test.ts",
  "apps/web/tests/unit/comment-style.test.ts",
  "apps/web/tests/unit/i18n-keys.test.ts",
  "apps/web/tests/unit/primevue-theme.test.ts",
  "apps/web/tests/unit/task-drawer.test.ts",
  "apps/web/tests/unit/touch-targets.test.ts",
  "apps/web/tests/unit/type-modules-consistency.test.ts",
];

/** The comments of a file, without the strings and the markup. */
function commentsOf(source: string): string[] {
  const out: string[] = [];
  let inBlock = false;

  for (const line of source.split("\n")) {
    const trimmed = line.trim();

    if (inBlock) {
      if (trimmed.includes("*/")) inBlock = false;
      out.push(trimmed);
      continue;
    }

    if (trimmed.startsWith("/*")) {
      if (!trimmed.includes("*/")) inBlock = true;
      out.push(trimmed);
      continue;
    }

    if (trimmed.startsWith("//") || trimmed.startsWith("*")) {
      out.push(trimmed);
      continue;
    }

    // A comment at the end of a line of code. A URL is not a comment, so
    // the `//` of a protocol is left alone.
    const marker = line.indexOf("//");
    if (marker > 0 && line[marker - 1] !== ":") {
      out.push(line.slice(marker));
    }
  }

  return out;
}

/**
 * The function words that only Spanish has. The words that English shares
 * with it (`no`, `so`, `as`, `an`) are left out on purpose: they would
 * fire on every sentence.
 */
const SPANISH_WORDS =
  /\b(el|la|los|las|del|una|unos|unas|para|que|se|como|mas|este|esta|estos|estas|su|sus|cada|ya|por|con|sin|es|son|lo|al|ni|aqui)\b/;

/** The quoted text of a comment: a label of the product is not a language. */
function withoutQuoted(comment: string): string {
  return comment.replace(/`[^`]*`|"[^"]*"|'[^']*'/g, "");
}

describe("los comentarios de los archivos de esta pasada", () => {
  for (const file of FILES) {
    it(`${file} no lleva raya y está en inglés`, () => {
      const source = readFileSync(resolve(ROOT, file), "utf8");
      const comments = commentsOf(source);

      expect(comments.length).toBeGreaterThan(0);

      const withEmDash = comments.filter((comment) => comment.includes("—"));
      expect(withEmDash, "el em dash no se escribe en un comentario").toEqual([]);

      const inSpanish = comments.filter((comment) =>
        SPANISH_WORDS.test(withoutQuoted(comment)),
      );
      expect(inSpanish, "los comentarios están en inglés").toEqual([]);
    });
  }
});
