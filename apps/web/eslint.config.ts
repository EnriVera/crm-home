import tsParser from "@typescript-eslint/parser";
import vue from "eslint-plugin-vue";
import vueParser from "vue-eslint-parser";

/**
 * Dependency-direction guards (PRD-v4 §11.4, §18).
 *
 * Guard 1 (vendor): third-party UI libraries enter the app only through the
 * wrappers in app/shared/vendor.
 * Guard 2 (domain): the bounded contexts stay pure TypeScript, with no framework
 * and no data layer. It is declared last so it wins over guard 1.
 */
const thirdPartyUiPackages = [
  "@phosphor-icons/vue",
  "@iconify/vue",
  "vue-draggable-plus",
  "primevue",
];

// PRD-v5 D-v5-2: every PrimeVue component enters the app through
// app/shared/vendor/primevue/, never from primevue/* directly.
// S17: `@primevue/nuxt-module` is the one exception: the build configuration
// needs the module itself, so it stays importable while the remaining
// `@primevue/*` entry points stay blocked.
const thirdPartyUiGroups = [
  "@tiptap/*",
  "primevue/*",
  "@primevue/*",
  "@primeuix/*",
  "!@primevue/nuxt-module",
];

// Guard 2 (the bounded contexts) is stricter: not even the module enters
// app/domain/, which stays free of any framework.
const domainThirdPartyUiGroups = [
  "@tiptap/*",
  "primevue/*",
  "@primevue/*",
  "@primeuix/*",
];

const frameworkPackages = [
  "vue",
  "vue-router",
  "#app",
  "#imports",
  "nuxt",
  "pinia",
  "@pinia/nuxt",
  "xstate",
  "@orpc/client",
  "@orpc/tanstack-query",
  "@tanstack/vue-query",
];

function vendorMessage(name: string) {
  return `Importing '${name}' is only allowed inside app/shared/vendor/<tool>/. Add a wrapper there and import from it (PRD-v5 §10.2, D-v5-2).`;
}

function domainMessage(name: string) {
  return `app/domain/ must not import '${name}': the bounded contexts stay pure TypeScript (PRD-v4 §11.4).`;
}

export default [
  {
    ignores: [
      "node_modules/**",
      ".nuxt/**",
      ".output/**",
      "dist/**",
      "coverage/**",
    ],
  },
  {
    files: ["**/*.{ts,vue}"],
    languageOptions: {
      parser: vueParser,
      parserOptions: {
        parser: tsParser,
        ecmaVersion: "latest",
        sourceType: "module",
        extraFileExtensions: [".vue"],
      },
    },
    plugins: { vue },
    rules: {
      ...vue.configs["flat/recommended"].rules,
    },
  },
  // Guard 1: third-party UI libraries live behind app/shared/vendor (PRD-v4 §10.3).
  {
    files: ["app/**/*.{ts,vue}"],
    ignores: ["app/shared/vendor/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: thirdPartyUiPackages.map((name) => ({
            name,
            message: vendorMessage(name),
          })),
          patterns: [
            {
              group: thirdPartyUiGroups,
              message:
                "Third-party UI libraries are only allowed inside app/shared/vendor/<tool>/ (PRD-v4 §10.3).",
            },
          ],
        },
      ],
    },
  },
  // Guard 2: app/domain/ has no framework and no data layer (PRD-v4 §11.4).
  {
    files: ["app/domain/**/*.{ts,vue}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [...frameworkPackages, ...thirdPartyUiPackages].map(
            (name) => ({
              name,
              message: domainMessage(name),
            }),
          ),
          patterns: [
            {
              group: domainThirdPartyUiGroups,
              message: domainMessage("a third-party UI library"),
            },
          ],
        },
      ],
    },
  },
];
