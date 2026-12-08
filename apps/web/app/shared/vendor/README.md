# Vendor wrappers

The only place in the web app allowed to import third-party UI libraries (PRD-v4 §10.3,
§11.4). Each tool gets its own subfolder that re-exports a narrow surface, and the
rest of the app imports the wrapper instead of the library.

- `icons/`: `@iconify/vue` (the Keyline Icons collection, vendored and registered
  offline)
- `toast/`: `vue-sonner`
- `primevue/`: `primevue` (the components) and `@primeuix/themes` (the preset
  over `aura-compat` that reads the variables of `assets/css/tokens.css`)

`eslint.config.ts` fails the build on a direct import of those libraries anywhere
else, so a new tool lands here the first time it is used.

The only exception is `@primevue/nuxt-module` (S17): the build configuration
needs the module itself, so it stays importable while the rest of the
`@primevue/*` entry points stay blocked.
