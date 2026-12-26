<script setup lang="ts">
import { nextTick, ref, watch } from "vue";
import {
  GLOBAL_SCOPE,
  keyLabels,
  useKeymap,
  useKeymapRegistry,
} from "~/composables/use-keymap";
import { PhX } from "~/shared/vendor/icons";

/**
 * The sheet of `?` (F3, T7, S2).
 *
 * The sheet is the documentation of the keyboard layer and it reads the
 * registry the shortcuts register into: a second list would drift the
 * first time somebody adds a shortcut, and the sheet would teach a key
 * that does nothing.
 *
 * The two shortcuts of the sheet are shortcuts like any other: `?` is
 * global, and Escape lives in the scope of the sheet, which is only
 * active while it is open.
 */
const { t } = useI18n();
const { groups } = useKeymapRegistry();

const SHEET_SCOPE = "shortcuts";

const open = ref(false);
const closeButton = ref<HTMLButtonElement | null>(null);

function close() {
  open.value = false;
}

useKeymap(
  [
    {
      key: "?",
      scope: GLOBAL_SCOPE,
      description: t("shortcuts.open"),
      handler: (event) => {
        // The sheet claims the keystroke: no other surface acts on it.
        event.preventDefault();
        open.value = !open.value;
      },
    },
    {
      key: "Escape",
      scope: SHEET_SCOPE,
      description: t("shortcuts.close"),
      handler: (event) => {
        event.preventDefault();
        close();
      },
    },
  ],
  { scope: () => (open.value ? SHEET_SCOPE : null) },
);

// A dialog that opens with the focus outside of it leaves a keyboard user
// on the element they were on, with the sheet covering what they read.
watch(open, async (isOpen) => {
  if (!isOpen) return;
  await nextTick();
  closeButton.value?.focus();
});

/** The heading of a group: the translated scope, or its id. */
function scopeLabel(scope: string): string {
  const key = `shortcuts.scopes.${scope}`;
  const label = t(key);
  return label === key ? scope : label;
}
</script>

<template>
  <div
    v-if="open"
    class="fixed inset-0 z-50 flex items-start justify-center bg-background/60 p-4 pt-20"
    role="dialog"
    aria-modal="true"
    :aria-label="t('shortcuts.title')"
    data-testid="shortcuts-sheet"
    @click.self="close"
  >
    <div
      class="w-full max-w-lg rounded-[var(--radius)] border border-rule bg-surface p-5 shadow-lg"
    >
      <header class="flex items-start justify-between gap-4">
        <h2 class="text-sm font-semibold text-text-primary">
          {{ t("shortcuts.title") }}
        </h2>
        <button
          ref="closeButton"
          type="button"
          class="rounded-[var(--radius)] p-1 text-text-secondary transition-colors hover:bg-zone hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          :aria-label="t('shortcuts.close')"
          data-testid="shortcuts-close"
          @click="close"
        >
          <PhX :size="16" weight="regular" />
        </button>
      </header>

      <p v-if="groups.length === 0" class="mt-4 text-sm text-text-secondary">
        {{ t("shortcuts.empty") }}
      </p>

      <div
        v-for="group in groups"
        :key="group.scope"
        class="mt-4"
        :data-testid="`shortcut-group-${group.scope}`"
      >
        <h3 class="text-xs font-medium text-text-secondary">
          {{ scopeLabel(group.scope) }}
        </h3>
        <ul class="mt-1 divide-y divide-rule">
          <li
            v-for="binding in group.bindings"
            :key="binding.id"
            class="flex items-center justify-between gap-4 py-1.5"
            data-testid="shortcut-row"
          >
            <span class="text-sm text-text-primary">{{ binding.description }}</span>
            <span class="flex shrink-0 items-center gap-1">
              <kbd
                v-for="label in keyLabels(binding)"
                :key="label"
                class="rounded-sm border border-rule bg-zone px-1.5 py-0.5 text-xs text-text-secondary"
              >
                {{ label }}
              </kbd>
            </span>
          </li>
        </ul>
      </div>
    </div>
  </div>
</template>
