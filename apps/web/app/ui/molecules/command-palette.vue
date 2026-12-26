<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from "vue";
import {
  GLOBAL_SCOPE,
  useKeymap,
  useKeymapScopedOwner,
} from "~/composables/use-keymap";
import {
  usePaletteEntries,
  type PaletteEntry,
} from "~/composables/use-palette-entries";
import { PhMagnifyingGlass } from "~/shared/vendor/icons";

/**
 * The command palette (T8, S2, D4).
 *
 * One surface that reaches every screen, every creation and the actions of
 * the shell. It is keyboard-first: the shortcuts live in the keymap the app
 * already has (there is no second document listener), the arrows move, Enter
 * runs and Escape closes.
 *
 * `/` opens it only where that key is free: /tasks binds `/` to its search
 * box, and the registry says so instead of a list of screens kept by hand.
 */
const { t } = useI18n();

const PALETTE_SCOPE = "palette";

const open = ref(false);
const query = ref("");
const activeIndex = ref(0);
const input = ref<HTMLInputElement | null>(null);
const listId = useId();

const entries = usePaletteEntries();
const slashIsTaken = useKeymapScopedOwner("/");

/** What the query leaves on screen: it matches the label AND the screen. */
const visible = computed(() => {
  const needle = query.value.trim().toLowerCase();
  if (!needle) return entries.value;
  return entries.value.filter(
    (entry) =>
      entry.label.toLowerCase().includes(needle) ||
      entry.screen.toLowerCase().includes(needle),
  );
});

// A new query is a new list: the selection starts again at its top, or the
// highlight would point at an entry that is no longer there.
watch(visible, () => {
  activeIndex.value = 0;
});

const activeEntry = computed<PaletteEntry | null>(
  () => visible.value[activeIndex.value] ?? null,
);

async function openPalette() {
  open.value = true;
  query.value = "";
  activeIndex.value = 0;
  await nextTick();
  input.value?.focus();
}

function close() {
  open.value = false;
}

function toggle() {
  if (open.value) {
    close();
    return;
  }
  void openPalette();
}

function move(step: number) {
  const total = visible.value.length;
  if (total === 0) return;
  activeIndex.value = (activeIndex.value + step + total) % total;
}

function run(entry: PaletteEntry | null) {
  if (!entry) return;
  close();
  entry.run();
}

useKeymap(
  [
    {
      key: "k",
      modifiers: ["meta"],
      scope: GLOBAL_SCOPE,
      description: t("palette.open"),
      handler: (event) => {
        event.preventDefault();
        toggle();
      },
      allowInInput: true,
    },
    {
      key: "k",
      modifiers: ["ctrl"],
      scope: GLOBAL_SCOPE,
      description: t("palette.openCtrl"),
      handler: (event) => {
        event.preventDefault();
        toggle();
      },
      allowInInput: true,
    },
    {
      key: "/",
      scope: GLOBAL_SCOPE,
      description: t("palette.openSlash"),
      handler: (event) => {
        // Another surface owns the key: leave it to that surface.
        if (slashIsTaken.value) return;
        event.preventDefault();
        void openPalette();
      },
    },
    {
      key: "Escape",
      scope: PALETTE_SCOPE,
      description: t("palette.close"),
      handler: (event) => {
        event.preventDefault();
        close();
      },
      allowInInput: true,
    },
    {
      key: "ArrowDown",
      scope: PALETTE_SCOPE,
      description: t("palette.next"),
      handler: (event) => {
        event.preventDefault();
        move(1);
      },
      allowInInput: true,
    },
    {
      key: "ArrowUp",
      scope: PALETTE_SCOPE,
      description: t("palette.previous"),
      handler: (event) => {
        event.preventDefault();
        move(-1);
      },
      allowInInput: true,
    },
    {
      key: "Enter",
      scope: PALETTE_SCOPE,
      description: t("palette.run"),
      handler: (event) => {
        event.preventDefault();
        run(activeEntry.value);
      },
      allowInInput: true,
    },
  ],
  { scope: () => (open.value ? PALETTE_SCOPE : null) },
);
</script>

<template>
  <div
    v-if="open"
    class="fixed inset-0 z-50 flex items-start justify-center bg-background/60 p-4 pt-20"
    role="dialog"
    aria-modal="true"
    :aria-label="t('palette.title')"
    data-testid="command-palette"
    @click.self="close"
  >
    <div
      class="w-full max-w-lg overflow-hidden rounded-[var(--radius)] border border-rule bg-surface shadow-lg"
    >
      <div class="flex items-center gap-2 border-b border-rule px-3">
        <PhMagnifyingGlass
          :size="16"
          class="shrink-0 text-text-secondary"
          aria-hidden="true"
        />
        <input
          ref="input"
          v-model="query"
          type="text"
          role="combobox"
          aria-expanded="true"
          :aria-controls="listId"
          :aria-activedescendant="
            activeEntry ? `${listId}-${activeIndex}` : undefined
          "
          :aria-label="t('palette.title')"
          :placeholder="t('palette.placeholder')"
          class="h-10 w-full bg-transparent text-sm text-text-primary transition-colors placeholder:text-text-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          data-testid="command-palette-input"
        />
      </div>

      <ul
        :id="listId"
        role="listbox"
        :aria-label="t('palette.title')"
        class="max-h-80 overflow-y-auto p-1"
        data-testid="command-palette-list"
      >
        <li
          v-for="(entry, index) in visible"
          :id="`${listId}-${index}`"
          :key="entry.id"
          role="option"
          :aria-selected="index === activeIndex"
          class="flex cursor-pointer items-center justify-between gap-4 rounded-[var(--radius-sm)] px-2 py-1.5 text-sm"
          :class="
            index === activeIndex
              ? 'bg-selected font-medium text-primary-text'
              : 'text-text-primary hover:bg-hover'
          "
          :data-entry-id="entry.id"
          :data-group="entry.group"
          data-testid="command-palette-entry"
          @click="run(entry)"
          @mouseenter="activeIndex = index"
        >
          <span class="truncate">{{ entry.label }}</span>
          <span class="shrink-0 text-xs text-text-secondary">
            {{ entry.screen }}
          </span>
        </li>
      </ul>

      <p
        v-if="visible.length === 0"
        class="px-3 py-6 text-center text-sm text-text-secondary"
        data-testid="command-palette-empty"
      >
        {{ t("palette.empty") }}
      </p>
    </div>
  </div>
</template>
