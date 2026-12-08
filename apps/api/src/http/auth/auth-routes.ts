import { ORPCError } from "@orpc/server";
import type {
  RequestOtpInput,
  SessionUser,
  ThemeSetting,
  UpdateProfileInput,
  UpdateThemeInput,
  VerifyOtpInput,
} from "@crm/contract/auth";
import type { GetSession } from "../../application/auth/get-session";
import type { Logout } from "../../application/auth/logout";
import type { RequestOtp } from "../../application/auth/request-otp";
import type { UpdateProfile } from "../../application/auth/update-profile";
import type { UpdateTheme } from "../../application/auth/update-theme";
import type { VerifyOtp } from "../../application/auth/verify-otp";
import type { RpcContext } from "../rpc-context";
import {
  SESSION_COOKIE_NAME,
  serializeExpiredSessionCookie,
  serializeSessionCookie,
} from "./cookie";

/**
 * Procedures oRPC del contexto auth.
 *
 * Antes eran handlers `H3Event` (`createRequestOtpHandler` y compañía) que
 * el router invocaba a mano. Ahora son procedures oRPC: el servidor
 * (`apps/api/src/http/rpc-server.ts`) las implementa contra el contract
 * (`packages/contract/src/auth/contracts.ts`) y el input llega validado por
 * el schema del contract.
 *
 * Lo que el handler H3Event hacía con el `H3Event` — leer la cookie de
 * sesión, setearla, borrarla — viaja ahora en el contexto oRPC: la cookie
 * entrante en `context.cookies` y el `Set-Cookie` saliente en
 * `context.resHeaders`.
 */
export interface AuthRouteDependencies {
  requestOtp: RequestOtp;
  verifyOtp: VerifyOtp;
  logout: Logout;
  getSession: GetSession;
  updateTheme: UpdateTheme;
  updateProfile: UpdateProfile;
}

/**
 * Lo que una procedure de auth necesita del contexto: la cookie de sesión
 * entrante y los headers de la respuesta (para el `Set-Cookie`).
 */
export type AuthProcedureContext = Pick<RpcContext, "cookies" | "resHeaders">;

/** Opciones que oRPC le pasa a la procedure. */
interface AuthHandlerOptions<TInput> {
  input: TInput;
  context: AuthProcedureContext;
}

/**
 * Error de sesión ausente o inválida.
 *
 * El code y el status están declarados en el contract
 * (`packages/contract/src/auth/contracts.ts`): oRPC valida los errores que
 * la procedure lanza contra ese mapa.
 */
function unauthorizedError(): ORPCError<string, unknown> {
  return new ORPCError("UNAUTHORIZED", {
    status: 401,
    defined: true,
    message: "Authentication required",
  });
}

/** Token de sesión de la cookie, si el request la trajo. */
function readSessionToken(context: AuthProcedureContext): string | undefined {
  return context.cookies[SESSION_COOKIE_NAME];
}

/**
 * El tema del usuario viene del dominio como `string` (el dominio no
 * depende del contract), pero la base lo restringe a los tres valores del
 * enum con un CHECK (`user_theme IN ('light','dark','system')`).
 */
function asThemeSetting(value: string): ThemeSetting {
  return value as ThemeSetting;
}

export function createAuthProcedures(deps: AuthRouteDependencies) {
  return {
    requestOtp: async ({ input }: AuthHandlerOptions<RequestOtpInput>) => {
      return await deps.requestOtp.execute(input);
    },

    verifyOtp: async ({
      input,
      context,
    }: AuthHandlerOptions<VerifyOtpInput>) => {
      const result = await deps.verifyOtp.execute(input);

      if (result.verdict === "valid" && result.sessionToken) {
        context.resHeaders.append(
          "set-cookie",
          serializeSessionCookie(result.sessionToken),
        );
      }

      // El token de sesión NO viaja en el body: va en la cookie httpOnly.
      return { verdict: result.verdict };
    },

    logout: async ({ context }: AuthHandlerOptions<unknown>) => {
      const token = readSessionToken(context);
      if (token) {
        await deps.logout.execute({ token });
      }
      context.resHeaders.append(
        "set-cookie",
        serializeExpiredSessionCookie(),
      );
      return { ok: true as const };
    },

    session: async ({ context }: AuthHandlerOptions<unknown>) => {
      const token = readSessionToken(context);
      if (!token) {
        throw unauthorizedError();
      }

      const result = await deps.getSession.execute({ token });
      if (!result) {
        throw unauthorizedError();
      }

      // La sesión se renueva cerca de expirar: se vuelve a mandar la cookie.
      if (result.renewed) {
        context.resHeaders.append(
          "set-cookie",
          serializeSessionCookie(token),
        );
      }

      const user: SessionUser = {
        id: result.user.id,
        email: result.user.email,
        name: result.user.name,
        userTheme: asThemeSetting(result.user.userTheme),
        studio: result.user.studio,
      };
      return { user };
    },

    updateTheme: async ({
      input,
      context,
    }: AuthHandlerOptions<UpdateThemeInput>) => {
      const token = readSessionToken(context);
      if (!token) {
        throw unauthorizedError();
      }

      const result = await deps.updateTheme.execute({
        token,
        setting: input.setting,
      });
      if (!result) {
        throw unauthorizedError();
      }

      const user: SessionUser = {
        id: result.user.id,
        email: result.user.email,
        name: result.user.name,
        userTheme: asThemeSetting(result.user.userTheme),
      };
      return { user };
    },

    updateProfile: async ({
      input,
      context,
    }: AuthHandlerOptions<UpdateProfileInput>) => {
      const token = readSessionToken(context);
      if (!token) {
        throw unauthorizedError();
      }

      const result = await deps.updateProfile.execute({
        token,
        name: input.name,
        studio: input.studio,
      });
      if (!result) {
        throw unauthorizedError();
      }

      return {
        id: result.id,
        email: result.email,
        name: result.name,
        studio: result.studio,
        userTheme: asThemeSetting(result.userTheme),
      };
    },
  };
}
