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
 * The oRPC procedures of the `auth` context.
 *
 * They used to be `H3Event` handlers (`createRequestOtpHandler` and
 * company) that the router called by hand. They are oRPC procedures now:
 * the server (`apps/api/src/http/rpc-server.ts`) implements them against
 * the contract (`packages/contract/src/auth/contracts.ts`) and the input
 * arrives validated by the schema of the contract.
 *
 * What the H3Event handler did with the `H3Event` (read the session cookie,
 * set it, delete it) travels in the oRPC context now: the incoming cookie
 * in `context.cookies` and the outgoing `Set-Cookie` in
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
 * What an auth procedure needs from the context: the incoming session
 * cookie and the headers of the response (for the `Set-Cookie`).
 */
export type AuthProcedureContext = Pick<RpcContext, "cookies" | "resHeaders">;

/** The options that oRPC passes to the procedure. */
interface AuthHandlerOptions<TInput> {
  input: TInput;
  context: AuthProcedureContext;
}

/**
 * The error of a missing or invalid session.
 *
 * The code and the status are declared in the contract
 * (`packages/contract/src/auth/contracts.ts`): oRPC validates the errors
 * that the procedure throws against that map.
 */
function unauthorizedError(): ORPCError<string, unknown> {
  return new ORPCError("UNAUTHORIZED", {
    status: 401,
    defined: true,
    message: "Authentication required",
  });
}

/** The session token of the cookie, if the request brought it. */
function readSessionToken(context: AuthProcedureContext): string | undefined {
  return context.cookies[SESSION_COOKIE_NAME];
}

/**
 * The theme of the user comes from the domain as a `string` (the domain
 * does not depend on the contract), but the database restricts it to the
 * three values of the enum with a CHECK
 * (`user_theme IN ('light','dark','system')`).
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

      // The session token does NOT travel in the body: it goes in the httpOnly cookie.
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

      // The session is renewed close to expiring: the cookie is sent again.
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
