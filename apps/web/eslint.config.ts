import tsParser from "@typescript-eslint/parser";
import type { Rule } from "eslint";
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

/**
 * Guard 3: the legacy token aliases of `app/assets/css/main.css` are gone
 * (T4, S1). Two names for one value was the root of the consistency findings
 * of the audit: a component painted with `text-text` and its neighbour with
 * `text-text-primary`, and no refactor could tell them apart. The aliases are
 * not declared any more, so the utilities that named them paint nothing.
 *
 * The guard reads the pair (utility that paints a colour, legacy token name)
 * instead of a list of whole class names: `divide-border` is the same defect
 * as `border-border`, and enumerating classes by hand is how the eleven
 * `divide-border` lines of the views survived the first sweep.
 */
const legacyTokenNames: ReadonlyArray<readonly [string, string]> = [
  ["accent-hover", "primary-hover"],
  ["accent-fg", "primary-foreground"],
  ["surface-2", "zone"],
  ["text-2", "text-secondary"],
  ["success", "primary-text"],
  ["accent", "primary"],
  ["text", "text-primary"],
  ["border", "rule"],
  ["bg", "background"],
];

const legacyTokenMessage =
  "'{{legacy}}' is a legacy token alias and does not exist any more (T4): use '{{semantic}}' instead. Every colour of the app has one name, the semantic one of app/assets/css/tokens.css.";

const legacyTokenReplacements = new Map(legacyTokenNames);

/**
 * The utilities of Tailwind that take a colour, with the side variants of the
 * borders and the dividers.
 *
 * A variant prefix (`hover:`, `focus:`, ...) ends in a character that is
 * neither a letter nor a digit, so the boundary before the utility lets the
 * prefixed ones through, and the lookahead after the name lets the semantic
 * utilities through even when a legacy name is their prefix (`text-text-primary`
 * starts with `text-text`, `bg-accent-hover` with `bg-accent`).
 */
const colourUtilities = [
  "ring-offset",
  "placeholder",
  "decoration",
  "outline",
  "border-x",
  "border-y",
  "border-t",
  "border-r",
  "border-b",
  "border-l",
  "border-s",
  "border-e",
  "border",
  "divide-x",
  "divide-y",
  "divide",
  "stroke",
  "shadow",
  "accent",
  "caret",
  "text",
  "fill",
  "ring",
  "from",
  "via",
  "to",
  "bg",
];

const legacyTokenPattern = new RegExp(
  `(?:^|[^a-z0-9-])(${colourUtilities.join("|")})-(${[...legacyTokenReplacements.keys()].join("|")})(?![a-z0-9-])`,
  "g",
);

/**
 * Why this is a rule of its own and not `no-restricted-syntax`: ESLint walks
 * the `<script>` of a `.vue` file only, so a selector of the core rule never
 * sees a `class` attribute. Reading the source covers the template, the
 * bindings and the strings of the script with the same check.
 */
const noLegacyTokenUtilities: Rule.RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "The legacy token aliases of app/assets/css/main.css are gone (T4): paint with the semantic utility",
    },
    schema: [],
    messages: { legacyUtility: legacyTokenMessage },
  },
  create(context) {
    return {
      Program() {
        const source = context.sourceCode;
        const text = source.getText();

        for (const match of text.matchAll(legacyTokenPattern)) {
          const utility = match[1]!;
          const legacy = `${utility}-${match[2]!}`;
          const semantic = `${utility}-${legacyTokenReplacements.get(match[2]!)!}`;
          // The match carries the character before the utility.
          const start = match.index + match[0].length - legacy.length;

          context.report({
            loc: {
              start: source.getLocFromIndex(start),
              end: source.getLocFromIndex(start + legacy.length),
            },
            messageId: "legacyUtility",
            data: { legacy, semantic },
          });
        }
      },
    };
  },
};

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
  // Guard 3: the legacy token aliases of main.css are gone (T4, S1).
  {
    files: ["app/**/*.{ts,vue}"],
    // TEMPORARY, and dated by the sweep that deletes it. The four drawers of
    // app/ui/organisms/finance-drawers/ still carry legacy utilities:
    // account-drawer.vue, expense-drawer.vue, income-drawer.vue and
    // transfer-drawer.vue. Another writer owns those files for T19 right now,
    // so this ignore is deleted by the parent's follow-up sweep, which
    // migrates the four files and removes this block. Nothing else belongs in
    // this list: a file added here makes the guard a decoration.
    ignores: ["app/ui/organisms/finance-drawers/**"],
    plugins: {
      app: {
        rules: { "no-legacy-token-utilities": noLegacyTokenUtilities },
      },
    },
    rules: { "app/no-legacy-token-utilities": "error" },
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
