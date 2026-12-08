<script setup lang="ts">
import { onMounted, onUnmounted } from "vue";
import { PhCheck } from "~/shared/vendor/icons";
import { useThemeStore } from "~/stores/theme";

const { t } = useI18n();
const theme = useThemeStore();

const highlights = ["brand.task", "brand.timer", "brand.finance"];

// Public pages follow the operating system preference (DESIGN.md §5) and the
// Neutro palette. The theme store owns the class of `<html>`, so the layout
// does not paint a theme of its own: it only tells the store that the
// preference changed while the visitor was reading the page.
const schemeQuery = window.matchMedia("(prefers-color-scheme: dark)");

function onSchemeChange(event: MediaQueryListEvent) {
  theme.prefersDark = event.matches;
  theme.applyTheme();
}

onMounted(() => {
  schemeQuery.addEventListener("change", onSchemeChange);
});

onUnmounted(() => {
  schemeQuery.removeEventListener("change", onSchemeChange);
});
</script>

<template>
  <!-- The shell is the page: the `background` token. The card below is the
       only elevated surface, separated from the page with space, a change of
       background and a soft shadow, never with a 1 px border (DESIGN.md §4). -->
  <div class="auth-shell flex min-h-screen flex-col bg-background text-text-primary">
    <main class="flex flex-1 items-center justify-center px-4 py-12">
      <div class="grid w-full max-w-5xl items-center gap-12 md:grid-cols-2">
        <section class="hidden md:block">
          <div class="flex items-center gap-2.5">
            <span
              class="flex h-9 w-9 items-center justify-center rounded-md bg-fill text-sm font-bold text-text-primary"
            >
              C
            </span>
            <span class="text-sm font-semibold text-text-primary">{{ t('app.name') }}</span>
          </div>

          <h1 class="mt-8 text-2xl font-semibold text-text-primary">
            {{ t('brand.headline') }}
          </h1>
          <p class="mt-3 max-w-sm text-sm text-text-secondary">{{ t('brand.subtitle') }}</p>

          <ul class="mt-8 space-y-3">
            <li v-for="item in highlights" :key="item" class="flex items-start gap-3">
              <span
                class="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-fill"
              >
                <PhCheck :size="14" class="text-text-secondary" />
              </span>
              <span class="text-sm text-text-secondary">{{ t(item) }}</span>
            </li>
          </ul>
        </section>

        <section class="mx-auto w-full max-w-sm rounded-xl bg-surface p-8 shadow-md">
          <RouterView />
        </section>
      </div>
    </main>

    <!-- The legal links are the last region of the page: the space above them
         separates them, so the footer carries no 1 px rule (DESIGN.md §4). -->
    <footer class="px-4 py-5">
      <nav
        class="flex flex-wrap items-center justify-center gap-4 text-sm"
        :aria-label="t('legal.navLabel')"
      >
        <NuxtLink
          to="/terms"
          class="rounded text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          {{ t('legal.terms.label') }}
        </NuxtLink>
        <NuxtLink
          to="/privacy"
          class="rounded text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          {{ t('legal.privacy.label') }}
        </NuxtLink>
        <NuxtLink
          to="/cookies"
          class="rounded text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          {{ t('legal.cookies.label') }}
        </NuxtLink>
      </nav>
    </footer>
  </div>
</template>

<style scoped>
/* Page entry fade (PRD-v4 §11.5 #1). */
.auth-shell {
  animation: auth-enter 180ms ease-out both;
}

@keyframes auth-enter {
  from {
    opacity: 0;
    transform: translateY(4px);
  }

  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .auth-shell {
    animation: none;
  }
}
</style>
