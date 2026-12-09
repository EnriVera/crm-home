import { defineNitroPlugin } from "nitro/runtime";
import { installShutdownHandlers } from "../src/http/composition-root";

/**
 * El plugin que cierra los recursos del proceso cuando el runtime apaga: el
 * sender de email suelta sus conexiones y el barrido deja de pedir filas.
 */
export default defineNitroPlugin((nitroApp) => {
  installShutdownHandlers(nitroApp);
});
