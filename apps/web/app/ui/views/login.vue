<script setup lang="ts">
import { computed, ref } from "vue";
import { useAuth } from "~/shared/composables/use-auth";
import { PhEnvelope, PhInfo } from "~/shared/vendor/icons";

const { t } = useI18n();
const route = useRoute();
const { isLoading, errorMessage, clearError, requestOtp } = useAuth();

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const email = ref("");
const validationError = ref<string | null>(null);

// The composable reports the failure as an i18n key and the view owns the
// copy, so both sources of failure read the same way inline (PRD-v4 §11.5).
const errorKey = computed(
  () => validationError.value ?? errorMessage.value ?? "",
);

async function onSubmit() {
  validationError.value = null;
  clearError();

  const value = email.value.trim();
  if (!EMAIL_PATTERN.test(value)) {
    validationError.value = "auth.errors.invalidEmail";
    return;
  }

  const sent = await requestOtp(value);
  if (!sent) return;

  // The redirect target travels with the flow so the visitor lands on the
  // page the guard interrupted (PRD-v4 §12.4).
  const redirect =
    typeof route.query.redirect === "string" ? route.query.redirect : undefined;

  await navigateTo({
    path: "/login-verification",
    query: { email: value, redirect },
  });
}
</script>

<template>
  <section class="w-full max-w-sm">
    <h1 class="text-xl font-semibold text-text-primary">
      {{ t('auth.title') }}
    </h1>
    <p class="mt-1.5 text-sm text-text-secondary">{{ t('auth.subtitle') }}</p>

    <form class="mt-6 flex flex-col gap-4" novalidate @submit.prevent="onSubmit">
      <label class="flex flex-col gap-1.5">
        <span class="text-sm font-medium text-text-primary">{{ t('auth.emailLabel') }}</span>
        <span
          class="relative block before:absolute before:left-0 before:right-0 before:top-[-6px] before:h-1.5 before:content-[''] after:absolute after:left-0 after:right-0 after:bottom-[-6px] after:h-1.5 after:content-['']"
        >
          <PhEnvelope
            :size="16"
            class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary"
          />
          <!-- The input carries no border: the `fill` background separates it
               from the card and the focus ring tells the states apart
               (DESIGN.md §4). 32 px is the height of a normal control. The
               touch target of 44 px (R-03) is the band of the wrapper: a
               tap there is a tap on the label, so the input takes the
               focus. Chromium draws no pseudo element on an input, so the
               band cannot live on it. -->
          <input
            v-model="email"
            type="email"
            name="email"
            autocomplete="email"
            :placeholder="t('auth.emailPlaceholder')"
            class="h-8 w-full rounded-md bg-fill pl-9 pr-3 text-sm text-text-primary transition-colors placeholder:text-text-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          />
        </span>
      </label>

      <p class="flex items-start gap-1.5 text-xs text-text-secondary">
        <PhInfo :size="14" class="mt-0.5 shrink-0" />
        <span>{{ t('auth.hint') }}</span>
      </p>

      <p v-if="errorKey" class="text-sm text-error" data-testid="login-error">
        {{ t(errorKey) }}
      </p>

      <!-- The only primary action of the screen (DESIGN.md §6): the solid
           green is reserved for it. While it is disabled the button drops to
           the neutral fill, because a faded green with its white label would
           not pass the contrast of DESIGN.md §2.4. The drawn height is the
           32 px of a normal button and the touch target reaches 44 px
           (R-03). -->
      <button
        type="submit"
        :disabled="isLoading"
        class="relative h-8 w-full rounded-md bg-primary text-sm font-semibold text-primary-foreground transition duration-100 ease-out hover:bg-primary-hover active:scale-[0.97] disabled:cursor-not-allowed disabled:bg-fill disabled:text-text-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus after:absolute after:inset-y-[-6px] after:left-0 after:right-0 after:content-['']"
      >
        {{ isLoading ? t('auth.sending') : t('auth.sendCode') }}
      </button>
    </form>
  </section>
</template>
