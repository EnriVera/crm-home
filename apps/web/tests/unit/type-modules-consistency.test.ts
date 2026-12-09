import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { TYPE_MODULE_NAMES as contractModules } from "@crm/contract/config";
import { TYPE_MODULES } from "~/domain/config/entities";

/**
 * El set cerrado de módulos de un `type` vive en cuatro lugares vivos: el
 * contrato (lo que el cliente puede pedir), el puerto del dominio de la API
 * (lo que el servidor acepta), la tabla (la CHECK de Postgres) y el frontend
 * (lo que el drawer ofrece). Cuando uno se queda atrás, el síntoma es
 * confuso: el frontend ofrece un módulo que la API rechaza con un 400.
 *
 * Las tres primeras copias se comparan por valor. La cuarta —la CHECK de la
 * base— no se puede leer desde un test unitario, así que se comprueba que la
 * migración que la gobierna menciona exactamente el mismo set.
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
    // El puerto es una constante de TypeScript; se lee del fuente para no
    // importar el paquete de la API desde el frontend.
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
    // El set de la constraint vive en la migración 010b; si el contrato o el
    // puerto cambian, la constraint tiene que cambiar con ellos.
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
    // `schedules` fue el módulo del timer y hoy es el namespace de las reglas
    // recurrentes de cobro. Que quede en el set de módulos sería el bug
    // exacto que S4 vino a cerrar.
    for (const [nombre, fuente] of [
      ["contrato", JSON.stringify(contractModules)],
      ["frontend", JSON.stringify(TYPE_MODULES)],
      ["puerto de la API", apiPortSource],
    ] as const) {
      expect(fuente, nombre).not.toContain('"schedules"');
    }
  });
});
