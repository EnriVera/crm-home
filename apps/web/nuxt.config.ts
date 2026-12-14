import tailwindcss from "@tailwindcss/vite";
import { DEFAULT_PALETTE, PALETTE_IDS } from "./app/domain/theme/palettes";
import { routes } from "./app/router/routes";

/**
 * The public screens (login, OTP, legal) follow `prefers-color-scheme` and the
 * Neutro palette (DESIGN.md §5); the rest of the app follows the stored
 * choices.
 */
const publicPaths = routes
  .filter(
    (route) =>
      route.meta?.layout === "auth" || route.meta?.layout === "legal",
  )
  .map((route) => route.path);

/**
 * Anti-FOUC script (DESIGN.md §5): the theme class and the palette attribute
 * are applied before the first paint, so the app never shows a flash of the
 * wrong theme. The script reads the same keys the theme store writes
 * (`user_theme`, `user_palette`).
 */
const antiFoucScript = `(function () {
  try {
    var root = document.documentElement;
    var path = window.location.pathname;
    var publicPage = ${JSON.stringify(publicPaths)}.some(function (prefix) {
      return path === prefix || path.indexOf(prefix + "/") === 0;
    });
    var prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    if (publicPage) {
      root.classList.toggle("dark", prefersDark);
      root.setAttribute("data-palette", ${JSON.stringify(DEFAULT_PALETTE)});
      return;
    }
    var theme = localStorage.getItem("user_theme");
    if (theme !== "light" && theme !== "dark" && theme !== "system") {
      theme = "system";
    }
    root.classList.toggle(
      "dark",
      theme === "dark" || (theme === "system" && prefersDark),
    );
    var palette = localStorage.getItem("user_palette");
    root.setAttribute(
      "data-palette",
      palette && ${JSON.stringify(PALETTE_IDS)}.indexOf(palette) !== -1
        ? palette
        : ${JSON.stringify(DEFAULT_PALETTE)},
    );
  } catch (error) {
    // A blocked localStorage must not stop the page from painting.
  }
})();`;

export default defineNuxtConfig({
  // PRD-v4 §11.2 (D-v4-1): the product lives behind a login, so the app is a SPA.
  ssr: false,
  // PRD-v4 §12: every route lives in app/router/routes.ts, never in a pages/
  // folder. The pages MODULE stays enabled because it is what consumes
  // app/router.options.ts and registers RouterView + the router middleware;
  // with `pages: false` Nuxt 4.6 short-circuits `isPagesEnabled()` and ignores
  // router.options entirely (dist/index.mjs:2120), leaving the app unrouted.
  // No app/pages/ dir exists, so file-based scanning yields zero routes and the
  // table comes solely from router.options.ts -> routes.ts (§12.6 still holds).
  pages: true,

  compatibilityDate: "2025-07-15",

  modules: ["@pinia/nuxt", "@nuxtjs/i18n", "@primevue/nuxt-module"],

  // PRD-v5 §10 (S6): PrimeVue enters through its Nuxt module with the
  // auto-import off. No component is registered globally: the app imports
  // every one of them from app/shared/vendor/primevue/, the only place the
  // eslint guard lets `primevue/*` in (D-v5-2).
  primevue: {
    autoImport: false,
    // The theme is a module of the app (the preset over `aura-compat` that
    // reads the variables of tokens.css), not a value of the configuration:
    // it is imported by the plugin of the module and never travels through
    // the public runtime config.
    importTheme: {
      as: "AppTheme",
      from: "~/shared/vendor/primevue/preset",
    },
    // The two radii Aura has no token for (DESIGN.md §4), as PrimeVue's own
    // global pass-through. It is imported by the module's plugin like the
    // theme, so a function in it stays a function instead of being
    // serialised into the public runtime config.
    importPT: {
      as: "AppPassThrough",
      from: "~/shared/vendor/primevue/pass-through",
    },
  },

  // S5: the PrimeUI license key comes from the environment
  // (NUXT_PUBLIC_PRIMEUI_LICENSE) and is never committed. The key has to be
  // declared for Nuxt to expose it to the module.
  runtimeConfig: {
    public: {
      PRIMEUI_LICENSE: "",
    },
  },

  css: ["~/assets/css/tokens.css", "~/assets/css/main.css"],

  vite: {
    plugins: [tailwindcss()],
    // The vendor wrappers are imported by lazy routes (the dashboard pulls
    // @orpc/client, the login layout pulls vue-sonner). Without pre-bundling,
    // Vite discovers them at runtime, re-optimizes and reloads the app
    // mid-mount: the boot then fails with "withDirectives can only be used
    // inside render functions" and "Cannot read properties of null".
    optimizeDeps: {
      include: ["@orpc/client", "@orpc/client/fetch", "vue-sonner"],
    },
  },

  imports: {
    // Auto-imports stay inside the app; the modules below add their own presets.
    dirs: ["composables", "utils", "shared/composables"],
    // Third-party libraries never enter through auto-imports: each one has a
    // wrapper in app/shared/vendor. The machine-enforced guard is the eslint
    // rule in eslint.config.ts (PRD-v4 §11.4/§18); Nuxt's imports config has
    // no per-package exclusion switch.
  },

  devtools: {
    enabled: true,
  },

  // Telemetría de Nuxt apagada a nivel proyecto. Sin esto, el módulo
  // @nuxt/telemetry pide consent interactivo por stdin la primera vez
  // (consola.prompt) y el arranque queda colgado en ese paso: el navegador
  // muestra "setting up @nuxt/telemetry · step 2/7" sin avanzar. Con una
  // terminal sin TTY el prompt nunca se responde y el dev server no levanta.
  telemetry: false,

  typescript: {
    strict: true,
  },

  app: {
    head: {
      title: "CRM-HOME",
      htmlAttrs: { lang: "es" },
      script: [{ innerHTML: antiFoucScript, tagPosition: "head" }],
    },
  },

  i18n: {
    // Spanish-only v1: messages inline in i18n/i18n.config.ts. File-based
    // lazy locales cross a Vite JSON virtual module that chokes on the space
    // in the repo path, so the scaffold inlines them.
    locales: [{ code: "es" }],
    defaultLocale: "es",
    strategy: "no_prefix",
    // The translation-directive optimizer breaks locale bundles in this
    // stack (module's own v9 warning); off until v10 removes the feature.
    bundle: { optimizeTranslationDirective: false },
  },
});
