import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { TYPE_MODULE_NAMES as contractModules } from "@crm/contract/config";
import { TYPE_MODULES } from "~/domain/config/entities";

/**
 * The closed set of modules of a `type` lives in four live places: the
 * contract (what the client can ask for), the port of the domain of the API
 * (what the server accepts), the table (the CHECK of Postgres) and the
 * frontend (what the drawer offers). When one of them falls behind, the
 * symptom is confusing: the frontend offers a module that the API refuses
 * with a 400.
 *
 * The first three copies are compared by value. The fourth one, the CHECK
 * of the database, cannot be read from a unit test, so the test checks that
 * the migration that governs it mentions exactly the same set.
 */
const apiPortSource = readFileSync(
  resolve(
    process.cwd(),
    "../api/src/domain/ports/type-repository.ts",
  ),
  "utf8",
);

const migrationSource = readFileSync(
  resolve(
    process.cwd(),
    "../api/src/infrastructure/kysely/migrations/010b_type_modules_time.ts",
  ),
  "utf8",
);

describe("el set cerrado de módulos dice lo mismo en todas las capas", () => {
  it("el frontend y el contrato coinciden", () => {
    expect([...TYPE_MODULES].sort()).toEqual([...contractModules].sort());
  });

  it("el puerto del dominio de la API declara el mismo set", () => {
    // The port is a TypeScript constant; it is read from the source so the
    // frontend does not import the package of the API.
    const declarados = apiPortSource.match(
      /TYPE_MODULE_NAMES\s*=\s*\[([^\]]*)\]/,
    )?.[1]
      ?.split(",")
      .map((value) => value.trim().replace(/["']/g, ""))
      .filter(Boolean);

    expect(declarados).toBeDefined();
    expect([...(declarados ?? [])].sort()).toEqual([...contractModules].sort());
  });

  it("la migración que gobierna la CHECK usa el mismo set", () => {
    // The set of the constraint lives in the migration 010b; if the contract
    // or the port change, the constraint has to change with them.
    const setDeLaConstraint = migrationSource.match(
      /const TYPE_MODULES_UP = \[([^\]]*)\]/,
    )?.[1]
      ?.split(",")
      .map((value) => value.trim().replace(/["']/g, ""))
      .filter(Boolean);

    expect(setDeLaConstraint).toBeDefined();
    expect([...(setDeLaConstraint ?? [])].sort()).toEqual(
      [...contractModules].sort(),
    );
  });

  it("ninguna copia guarda la palabra vieja del módulo del timer", () => {
    // `schedules` was the module of the timer and today it is the namespace
    // of the recurring billing rules. That it would stay in the set of
    // modules is the exact bug S4 came to close.
    for (const [nombre, fuente] of [
      ["contrato", JSON.stringify(contractModules)],
      ["frontend", JSON.stringify(TYPE_MODULES)],
      ["puerto de la API", apiPortSource],
    ] as const) {
      expect(fuente, nombre).not.toContain('"schedules"');
    }
  });
});
