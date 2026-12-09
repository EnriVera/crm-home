<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useAuth } from "~/shared/composables/use-auth";
import { PhShieldCheck } from "~/shared/vendor/icons";
import { OtpInput } from "~/shared/vendor/otp-input";

const { t } = useI18n();
const route = useRoute();
const { isLoading, errorMessage, clearError, requestOtp, verifyOtp } = useAuth();

const RESEND_SECONDS = 30;

const code = ref("");
const isCodeComplete = ref(false);
const secondsLeft = ref(RESEND_SECONDS);
let resendTimer: ReturnType<typeof setInterval> | undefined;

const email = computed(() =>
  typeof route.query.email === "string" ? route.query.email : "",
);

const errorKey = computed(() => errorMessage.value ?? "");

const countdown = computed(() => {
  const total = Math.max(0, secondsLeft.value);
  const minutes = Math.floor(total / 60).toString().padStart(2, "0");
  const seconds = (total % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
});

const canResend = computed(() => secondsLeft.value <= 0);
const canVerify = computed(() => isCodeComplete.value && !isLoading.value);

// The redirect target comes from the URL, so only an internal path is a valid
// destination: a crafted ?redirect= must never send the visitor off site.
function internalTarget(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  return value;
}

function stopResendTimer() {
  if (resendTimer !== undefined) {
    clearInterval(resendTimer);
    resendTimer = undefined;
  }
}

function startResendTimer() {
  stopResendTimer();
  resendTimer = setInterval(() => {
    if (secondsLeft.value <= 0) {
      stopResendTimer();
      return;
    }
    secondsLeft.value -= 1;
  }, 1000);
}

function onCodeInput(value: string) {
  code.value = value;
  isCodeComplete.value = false;
  if (errorMessage.value) clearError();
}

// The six digits already parse as OtpDigits, so the code can be verified.
function onComplete(value: string) {
  code.value = value;
  isCodeComplete.value = true;
}

async function onVerify() {
  if (!canVerify.value) return;
  const verified = await verifyOtp({ email: email.value, code: code.value });
  if (!verified) {
    // The wrong code is cleared so the visitor types a fresh one.
    code.value = "";
    isCodeComplete.value = false;
    return;
  }
  await navigateTo(internalTarget(route.query.redirect) ?? "/dashboard");
}

async function onResend() {
  if (!canResend.value || isLoading.value) return;
  const sent = await requestOtp(email.value);
  if (!sent) return;
  secondsLeft.value = RESEND_SECONDS;
  startResendTimer();
}

onMounted(() => {
  if (!email.value) {
    // Without an email there is nothing to verify, so the visitor goes back
    // to the login form.
    void navigateTo("/login", { replace: true });
    return;
  }
  startResendTimer();
});

onUnmounted(stopResendTimer);
</script>

<template>
  <section class="w-full max-w-sm text-center">
    <div
      class="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-fill"
    >
      <PhShieldCheck :size="24" class="text-text-secondary" />
    </div>

    <h1 class="mt-4 text-xl font-semibold text-text-primary">
      {{ t('auth.verifyTitle') }}
    </h1>
    <p class="mt-1.5 text-sm text-text-secondary">
      {{ t('auth.otpSubtitle', { email }) }}
    </p>

    <div class="auth-otp mt-6 flex justify-center">
      <!-- Verifying shows the skeleton of the six boxes instead of the boxes
           themselves (PRD-v4 §11.5). -->
      <div v-if="isLoading" class="flex items-center gap-2" aria-hidden="true">
        <span
          v-for="cell in 6"
          :key="cell"
          class="otp-shimmer h-8 w-8 rounded-md"
        ></span>
      </div>
      <OtpInput
        v-else
        :model-value="code"
        :invalid="errorMessage !== null"
        :disabled="isLoading"
        @update:model-value="onCodeInput"
        @complete="onComplete"
      />
    </div>

    <p v-if="errorKey" class="mt-4 text-sm text-error" data-testid="otp-error">
      {{ t(errorKey) }}
    </p>

    <!-- The only primary action of the screen (DESIGN.md §6). While it is
         disabled the button drops to the neutral fill, because a faded green
         with its white label would not pass the contrast of DESIGN.md §2.4.
         The drawn height is the 32 px of a normal button and the touch
         target reaches 44 px (R-03). -->
    <button
      type="button"
      :disabled="!canVerify"
      class="relative mt-6 h-8 w-full rounded-md bg-primary text-sm font-semibold text-primary-foreground transition duration-100 ease-out hover:bg-primary-hover active:scale-[0.97] disabled:cursor-not-allowed disabled:bg-fill disabled:text-text-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus after:absolute after:inset-y-[-6px] after:left-0 after:right-0 after:content-['']"
      data-testid="verify-code"
      @click="onVerify"
    >
      {{ t('auth.verify') }}
    </button>

    <div class="mt-4 flex items-center justify-between gap-3 text-sm">
      <button
        v-if="canResend"
        type="button"
        class="rounded text-primary-text transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        @click="onResend"
      >
        {{ t('auth.resendReady') }}
      </button>
      <span v-else class="text-text-secondary">
        {{ t('auth.resend', { seconds: countdown }) }}
      </span>

      <RouterLink
        to="/login"
        class="rounded text-primary-text transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        ← {{ t('auth.backToLogin') }}
      </RouterLink>
    </div>
  </section>
</template>

<style scoped>
/*
 * The six cells of the code are inputs: they take the `fill` background and
 * no 1 px border, and the focus ring of DESIGN.md §2.4 tells the states
 * apart. The behaviour of the cells lives in the vendored `OtpInput`, which
 * is outside the surface of this task, so the page paints them from here.
 */
.auth-otp :deep(input) {
  height: 32px;
  width: 32px;
  border: 0;
  border-radius: var(--radius-md);
  background-color: var(--fill);
  color: var(--text-primary);
  font-size: var(--text-base);
  font-weight: 600;
  letter-spacing: 0;
}

/*
 * The cells are the touch target of the code (R-03). Six cells of 32 px
 * with an 8 px gap cannot carry a 44 px wide target without overlapping
 * each other, so on the small screens they are drawn at 44 px and the gap
 * shrinks to 4 px. The desktop keeps the 32 px of DESIGN.md §4.
 */
@media (max-width: 767px) {
  .auth-otp :deep(div) {
    gap: 4px;
  }

  .auth-otp :deep(input) {
    width: 44px;
    height: 44px;
  }
}

.auth-otp :deep(input:focus-visible) {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}

.auth-otp :deep(input[aria-invalid="true"]) {
  background-color: var(--error-fill);
  color: var(--error);
}
</style>
