import { defineNitroPlugin } from "nitro/runtime";
import {
  ensureProcessRoot,
  installShutdownHandlers,
} from "../src/http/composition-root";

/**
 * El plugin que cierra los recursos del proceso cuando el runtime apaga: el
 * sender de email suelta sus conexiones y el barrido deja de pedir filas.
 *
 * También arma el root del proceso: el drenaje y el barrido arrancan con el
 * runtime, no con la primera petición. Armarlo al IMPORTAR el módulo
 * abriría un pool de Postgres en cualquier proceso que importe el módulo.
 */
export default defineNitroPlugin((nitroApp) => {
  ensureProcessRoot();

  // El handle que deshace el apagado no se tira: cuando el runtime cierra,
  // el plugin suelta los listeners de las señales.
  const uninstall = installShutdownHandlers(nitroApp);
  nitroApp.hooks.hook("close", () => {
    uninstall();
  });
});
