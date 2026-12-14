import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen } from "@testing-library/vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import LoginView from "~/ui/views/login.vue";
import LoginVerificationView from "~/ui/views/login-verification.vue";
import SidebarNavItem from "~/ui/molecules/sidebar-nav-item.vue";
import { PhCheckSquare } from "~/shared/vendor/icons";

/**
 * The touch targets of the login and of the shell (R-03, DESIGN.md §4).
 *
 * The drawn control keeps the density of §4 (32 px) and its hit area
 * reaches the 44 px that the same section asks for on the small screens.
 * The unit test checks the mechanism (the element carries the extension);
 * the measured hit area is checked in the browser, in
 * `tests/e2e/touch-targets.spec.ts`.
 */

const MESSAGES: Record<string, string> = {
  "auth.title": "Iniciar sesión",
  "auth.subtitle": "Entrá a tu estudio con tu email.",
  "auth.emailLabel": "Email",
  "auth.emailPlaceholder": "nombre en estudio.com",
  "auth.hint": "Sin contraseña: te enviamos un código por email",
  "auth.sendCode": "Enviar código",
  "auth.sending": "Enviando…",
  "auth.verify": "Verificar",
  "auth.verifyTitle": "Verificación en dos pasos",
  "auth.otpSubtitle": "Ingresá el código de 6 dígitos que enviamos a {email}.",
  "auth.resend": "Reenviar código ({seconds})",
  "auth.resendReady": "Reenviar código",
  "auth.backToLogin": "Volver al inicio de session",
};

vi.stubGlobal("useI18n", () => ({
  t: (key: string) => MESSAGES[key] ?? key,
}));
vi.stubGlobal("useRoute", () => ({ query: { email: "ana@estudio.com" } }));
vi.stubGlobal("navigateTo", vi.fn());

const { authState } = await vi.hoisted(async () => {
  const { ref } = await import("vue");
  return {
    authState: {
      isLoading: ref(false),
      errorMessage: ref<string | null>(null),
    },
  };
});

vi.mock("~/shared/composables/use-auth", () => ({
  useAuth: () => ({
    isLoading: authState.isLoading,
    errorMessage: authState.errorMessage,
    clearError: vi.fn(),
    requestOtp: vi.fn(),
    verifyOtp: vi.fn(),
  }),
}));

describe("los objetivos táctiles", () => {
  afterEach(cleanup);

  beforeEach(() => {
    localStorage.clear();
  });

  it("el CTA del login y su input extienden el área de toque a 44 px", () => {
    render(LoginView);

    const input = screen.getByLabelText("Email");
    expect(input.className).toContain("h-8");
    // Chromium draws no pseudo element on an input, so the band of the
    // touch target is on the wrapper of the input.
    const wrapper = input.parentElement as HTMLElement;
    expect(wrapper.className).toContain("before:absolute");
    expect(wrapper.className).toContain("before:top-[-6px]");
    expect(wrapper.className).toContain("after:absolute");
    expect(wrapper.className).toContain("after:bottom-[-6px]");

    const cta = screen.getByRole("button", { name: "Enviar código" });
    expect(cta.className).toContain("h-8");
    expect(cta.className).toContain("after:absolute");
    expect(cta.className).toContain("after:inset-y-[-6px]");
  });

  it("el botón de verificar el código extiende el área de toque a 44 px", () => {
    render(LoginVerificationView);

    const verify = screen.getByRole("button", { name: "Verificar" });
    expect(verify.className).toContain("h-8");
    expect(verify.className).toContain("after:absolute");
    expect(verify.className).toContain("after:inset-y-[-6px]");
  });

  it("las celdas del código son de 44 px en la pantalla chica", () => {
    // The drawn cell is 32 px on the desktop (the density of DESIGN.md §4)
    // and 44 px on the small screens, where it is the touch target: six
    // cells of 32 px with an 8 px gap cannot carry a 44 px wide target
    // without overlapping each other.
    const source = readFileSync(
      resolve(process.cwd(), "app/ui/views/login-verification.vue"),
      "utf8",
    );
    expect(source).toContain("max-width: 767px");
    expect(source).toContain("width: 44px");
    expect(source).toContain("height: 44px");
  });

  it("los items de navegación extienden el área de toque en la pantalla chica", () => {
    render(SidebarNavItem, {
      props: { to: "/tasks", label: "Tareas", icon: PhCheckSquare },
      global: {
        stubs: {
          // NuxtLink is a Nuxt component: outside the app there is no
          // router, so the test stubs it with a plain anchor.
          NuxtLink: { props: ["to"], template: '<a :href="to"><slot /></a>' },
        },
      },
    });

    const item = screen.getByRole("link", { name: "Tareas" });
    expect(item.className).toContain("h-8");
    expect(item.className).toContain("max-md:after:absolute");
    expect(item.className).toContain("max-md:after:inset-y-[-6px]");
  });
});
