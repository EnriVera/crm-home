<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import type { TaskState, TypeModule } from "~/domain/config/entities";
import { categoryTypeName } from "~/domain/config/entities";
import {
  DEFAULT_PALETTE,
  isPaletteId,
  type PaletteId,
} from "~/domain/theme/palettes";
import { useConfig } from "~/shared/composables/use-config";
import { useRouteSearch } from "~/shared/composables/use-route-search";
import type { SearchParams } from "~/router/search-schemas";
import { useAuthStore } from "~/stores/auth";
import { useThemeStore } from "~/stores/theme";
import AppearanceSettings from "~/ui/organisms/appearance-settings.vue";
import BaseView from "~/ui/organisms/base-view.vue";
import ConfigCategoryDrawer from "~/ui/organisms/config-drawers/config-category-drawer.vue";
import ConfigCurrencyDrawer from "~/ui/organisms/config-drawers/config-currency-drawer.vue";
import ConfigStateDrawer from "~/ui/organisms/config-drawers/config-state-drawer.vue";
import ConfigTypeDrawer from "~/ui/organisms/config-drawers/config-type-drawer.vue";
import ConfigCard from "~/ui/molecules/config-card.vue";
import ConfigDeleteAction from "~/ui/molecules/config-delete-action.vue";
import {
  PhGear,
  PhInfo,
  PhPencilSimple,
  PhPlus,
  PhSignOut,
} from "~/shared/vendor/icons";

const { t } = useI18n();
const auth = useAuthStore();
const theme = useThemeStore();
const { params, set } = useRouteSearch("config");
const {
  types,
  states,
  categories,
  apps,
  currencies,
  typeSearch,
  stateSearch,
  categorySearch,
  currencySearch,
  visibleTypes,
  visibleCategories,
  visibleStates,
  visibleCurrencies,
  orderedStates,
  isLoading,
  error,
  load,
  addType,
  editType,
  deleteType,
  addState,
  editState,
  deleteState,
  moveState,
  addCategory,
  editCategory,
  deleteCategory,
  addCurrency,
  saveProfile,
  setTheme,
  logout,
} = useConfig();

interface Tab {
  id: NonNullable<SearchParams<"config">["tab"]>;
  label: string;
  subtitle: string;
}

// A computed and not a fixed array: the labels are translated and have to
// follow the locale when it changes.
const tabs = computed<Tab[]>(() => [
  { id: "perfil", label: t("config.tabs.perfil"), subtitle: t("config.tabs.perfilSubtitle") },
  { id: "apariencia", label: t("config.tabs.apariencia"), subtitle: t("config.tabs.aparienciaSubtitle") },
  { id: "estados", label: t("config.tabs.estados"), subtitle: t("config.tabs.estadosSubtitle") },
  { id: "tipos", label: t("config.tabs.tipos"), subtitle: t("config.tabs.tiposSubtitle") },
  { id: "categorias", label: t("config.tabs.categorias"), subtitle: t("config.tabs.categoriasSubtitle") },
  { id: "apps", label: t("config.tabs.apps"), subtitle: t("config.tabs.appsSubtitle") },
  { id: "monedas", label: t("config.tabs.monedas"), subtitle: t("config.tabs.monedasSubtitle") },
]);

const activeTab = computed(() => params.value.tab ?? "perfil");

/**
 * The position of a state in the board (1 = first column).
 *
 * It is the index in the ORDERED list, not in the filtered one: with the
 * search box filtering, the filtered index showed a wrong position.
 */
function statePosition(state: TaskState): number {
  const index = orderedStates.value.findIndex((item) => item.id === state.id);
  return index === -1 ? 1 : index + 1;
}

const activeTabMeta = computed(
  () => tabs.value.find((tab) => tab.id === activeTab.value) ?? tabs.value[0]!,
);

/** The tabs that list records through BaseView. */
const LIST_TABS = ["estados", "tipos", "categorias", "monedas"] as const;

const drawerOpen = computed(
  () =>
    (LIST_TABS as readonly string[]).includes(activeTab.value) &&
    (params.value.drawer === "new" || params.value.edit !== undefined),
);

const editingType = computed(
  () => types.value.find((type) => type.id === params.value.edit) ?? null,
);
const editingState = computed(
  () => states.value.find((state) => state.id === params.value.edit) ?? null,
);
const editingCategory = computed(
  () =>
    categories.value.find((category) => category.id === params.value.edit) ??
    null,
);

const saving = ref(false);
const drawerError = ref<string | null>(null);

function openCreate(tab: (typeof LIST_TABS)[number]) {
  drawerError.value = null;
  void set({ tab, drawer: "new", edit: "" });
}

function openEdit(tab: (typeof LIST_TABS)[number], id: string) {
  drawerError.value = null;
  void set({ tab, edit: id, drawer: "" });
}

function closeDrawer() {
  return set({ drawer: "", edit: "" });
}

/** The labels of the delete confirmation for one record. */
function deleteLabels(name: string) {
  return {
    action: t("config.card.delete"),
    question: t("config.card.deleteConfirm", { name }),
    confirm: t("config.card.confirm"),
    cancel: t("config.drawer.cancel"),
  };
}

/**
 * Deletes a record of the tab.
 *
 * The error goes to the screen (the same line the drawer uses): a delete
 * that fails silently leaves the user thinking it worked.
 */
async function removeRecord(
  remove: (id: string) => Promise<void>,
  id: string,
): Promise<void> {
  error.value = null;
  try {
    await remove(id);
  } catch {
    error.value = "config.deleteError";
  }
}

async function submitType(values: {
  name: string;
  modules: TypeModule[];
  color: string | null;
}) {
  drawerError.value = null;
  saving.value = true;
  try {
    if (editingType.value) {
      await editType({ id: editingType.value.id, ...values });
    } else {
      await addType(values);
    }
    await closeDrawer();
  } catch {
    drawerError.value = "config.drawer.saveError";
  } finally {
    saving.value = false;
  }
}

async function submitState(values: {
  name: string;
  position: number;
  color: string | null;
}) {
  drawerError.value = null;
  saving.value = true;
  try {
    if (editingState.value) {
      const state = editingState.value;
      await editState({
        id: state.id,
        name: values.name,
        color: values.color,
      });
      // The update endpoint only takes the name: the position of a column
      // is an order, and the order moves with the reorder endpoint.
      const current = orderedStates.value.findIndex((item) => item.id === state.id);
      if (current !== -1 && current !== values.position) {
        await moveState(state.id, values.position);
      }
    } else {
      await addState({
        name: values.name,
        position: values.position,
        color: values.color,
      });
    }
    await closeDrawer();
  } catch {
    drawerError.value = "config.drawer.saveError";
  } finally {
    saving.value = false;
  }
}

async function submitCategory(values: {
  name: string;
  typeId: string;
  color: string | null;
}) {
  drawerError.value = null;
  saving.value = true;
  try {
    if (editingCategory.value) {
      await editCategory({ id: editingCategory.value.id, ...values });
    } else {
      await addCategory(values);
    }
    await closeDrawer();
  } catch {
    drawerError.value = "config.drawer.saveError";
  } finally {
    saving.value = false;
  }
}

async function submitCurrency(values: {
  name: string;
  symbol: string;
  decimals: number;
}) {
  drawerError.value = null;
  saving.value = true;
  try {
    await addCurrency(values);
    await closeDrawer();
  } catch {
    drawerError.value = "config.drawer.saveError";
  } finally {
    saving.value = false;
  }
}

/**
 * The palette that is applied right now.
 *
 * The store only accepts the seven ids of the domain, but it reads them
 * back from `localStorage`, where anything can be written by hand: the
 * guard keeps a value that is not a palette out of the screen.
 */
const activePalette = computed<PaletteId>(() =>
  isPaletteId(theme.palette) ? theme.palette : DEFAULT_PALETTE,
);

/**
 * Applies a palette.
 *
 * The store is the only writer of `data-palette` and of `user_palette`:
 * it applies the attribute and persists the choice at the same time, so
 * the switch has no flicker and the next paint starts with it (DESIGN.md §5).
 */
function selectPalette(palette: PaletteId): void {
  theme.setPalette(palette);
}

const initials = computed(() => {
  const name = auth.session?.name?.trim() ?? "";
  const letters = name ? name.split(/\s+/).slice(0, 2) : [];
  return letters.map((part) => part[0]?.toUpperCase() ?? "").join("") || "?";
});

/* ------------------------------------------------------------------ */
/*  Editable profile (PRD-v4 §8.8, tab `perfil`)                       */
/* ------------------------------------------------------------------ */

const profileName = ref("");
const profileStudio = ref("");
const savingProfile = ref(false);
const profileError = ref<string | null>(null);
const profileSaved = ref(false);

/**
 * Fills the form from the session.
 *
 * The session is the source of truth: it arrives when the app boots, and
 * the API does not send the `studio` on the session, so the field starts
 * empty unless the user saved one before (the store keeps it).
 */
function syncProfileFields(): void {
  profileName.value = auth.profile?.name ?? auth.session?.name ?? "";
  profileStudio.value = auth.profile?.studio ?? "";
}

watch(
  () => [auth.session?.name, auth.profile?.studio] as const,
  () => {
    // Only while the user is not editing: a save rewrites the session and
    // would wipe what is being typed.
    if (!savingProfile.value) syncProfileFields();
  },
  { immediate: true },
);

async function submitProfile(): Promise<void> {
  const name = profileName.value.trim();
  if (!name) {
    profileError.value = "config.profile.nameRequired";
    return;
  }
  profileError.value = null;
  profileSaved.value = false;
  savingProfile.value = true;
  try {
    await saveProfile({
      name,
      studio: profileStudio.value.trim() || null,
    });
    profileSaved.value = true;
  } catch {
    profileError.value = "config.profile.saveError";
  } finally {
    savingProfile.value = false;
    syncProfileFields();
  }
}

/** Module ids of a type, translated, for the card subtitle. */
function modulesLabel(modules: readonly string[]): string {
  if (modules.length === 0) return t("config.drawer.modulesEmpty");
  return modules.map((module) => t(`config.modules.${module}`)).join(" · ");
}

onMounted(() => {
  void load(activeTab.value);
});

watch(activeTab, (tab) => {
  void load(tab);
});

function selectTab(id: Tab["id"]) {
  void set({ tab: id });
}

/**
 * The keyboard half of the tab pattern (ARIA APG): the arrows move, Home and
 * End jump, and the selection follows the focus.
 */
function onTabKeydown(event: KeyboardEvent, id: Tab["id"]) {
  const order = tabs.value.map((tab) => tab.id);
  const index = order.indexOf(id);
  let next: number;
  switch (event.key) {
    case "ArrowRight":
      next = (index + 1) % order.length;
      break;
    case "ArrowLeft":
      next = (index - 1 + order.length) % order.length;
      break;
    case "Home":
      next = 0;
      break;
    case "End":
      next = order.length - 1;
      break;
    default:
      return;
  }
  event.preventDefault();
  const target = order[next]!;
  selectTab(target);
  document.getElementById(`config-tab-${target}`)?.focus();
}
</script>

<template>
  <!-- The padding of a settings page: 32–56 px (DESIGN.md §4). The shell
       already leaves 32 px on the wide screens; the section adds the rest
       for the narrow ones. -->
  <section class="mx-auto w-full max-w-5xl px-4 py-4 md:px-0">
    <header>
      <h1 class="text-2xl font-semibold tracking-tight text-text-primary">
        {{ t("config.title") }}
      </h1>
      <p class="mt-1 text-sm text-text-secondary">{{ activeTabMeta.subtitle }}</p>
    </header>

    <!-- Tab bar: full-width pill segmented, active in green tint (PRD §8.8). -->
    <nav
      class="mt-5 flex gap-1 overflow-x-auto rounded-full bg-zone p-1 sm:flex-wrap"
      :aria-label="t('config.tabs.ariaLabel')"
      role="tablist"
    >
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        role="tab"
        class="flex-none whitespace-nowrap rounded-full px-3 py-2 text-sm transition-colors sm:flex-1"
        :class="
          activeTab === tab.id
            ? 'bg-primary-subtle font-medium text-primary-text'
            : 'text-text-secondary hover:text-text-primary'
        "
        :id="`config-tab-${tab.id}`"
        :tabindex="activeTab === tab.id ? 0 : -1"
        :aria-selected="activeTab === tab.id"
        :aria-controls="`config-panel-${tab.id}`"
        :data-testid="`config-tab-${tab.id}`"
        @click="selectTab(tab.id)"
        @keydown="onTabKeydown($event, tab.id)"
      >
        {{ tab.label }}
      </button>
    </nav>

    <p v-if="error" class="mt-4 text-sm text-error" data-testid="config-error">
      {{ t(error) }}
    </p>

    <div v-if="activeTab === 'perfil'" role="tabpanel"
      :id="`config-panel-perfil`"
      :aria-labelledby="`config-tab-perfil`"
      class="mt-6 space-y-6" data-testid="config-perfil">
      <article class="rounded-lg border border-rule bg-surface p-6">
        <h2 class="text-base font-semibold text-text-primary">
          {{ t("config.profile.title") }}
        </h2>
        <p class="mt-1 text-sm text-text-secondary">
          {{ t("config.profile.subtitle") }}
        </p>

        <div class="mt-5 flex items-center gap-4">
          <span
            class="grid size-12 shrink-0 place-items-center rounded-full bg-primary-subtle text-sm font-semibold text-primary-text"
            aria-hidden="true"
          >
            {{ initials }}
          </span>
        </div>

        <!-- The editable profile: name + studio. The email is read-only:
             it is the identity of the account (the OTP lives on it). -->
        <form
          class="mt-5 space-y-4"
          data-testid="config-profile-form"
          @submit.prevent="submitProfile"
        >
          <div>
            <label
              for="profile-name"
              class="mb-1.5 block text-sm font-medium text-text-primary"
            >
              {{ t("config.profile.name") }}
            </label>
            <input
              id="profile-name"
              v-model="profileName"
              type="text"
              required
              maxlength="120"
              class="h-10 w-full max-w-sm rounded-[var(--radius-sm)] border border-rule bg-surface px-3 text-sm text-text-primary transition-colors placeholder:text-text-secondary focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              data-testid="config-profile-name"
            />
          </div>

          <div>
            <label
              for="profile-studio"
              class="mb-1.5 block text-sm font-medium text-text-primary"
            >
              {{ t("config.profile.studio") }}
            </label>
            <input
              id="profile-studio"
              v-model="profileStudio"
              type="text"
              maxlength="120"
              class="h-10 w-full max-w-sm rounded-[var(--radius-sm)] border border-rule bg-surface px-3 text-sm text-text-primary transition-colors placeholder:text-text-secondary focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              :placeholder="t('config.profile.studioPlaceholder')"
              data-testid="config-profile-studio"
            />
            <p class="mt-1.5 text-xs text-text-secondary">
              {{ t("config.profile.studioHint") }}
            </p>
          </div>

          <div class="flex items-center gap-3">
            <button
              type="submit"
              :disabled="savingProfile"
              class="rounded-[var(--radius)] bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary-hover disabled:opacity-60"
              data-testid="config-profile-save"
            >
              {{ savingProfile ? t("config.profile.saving") : t("config.profile.save") }}
            </button>
            <p
              v-if="profileSaved"
              class="text-sm text-primary-text"
              data-testid="config-profile-saved"
            >
              {{ t("config.profile.saved") }}
            </p>
          </div>

          <p
            v-if="profileError"
            class="text-sm text-error"
            data-testid="config-profile-error"
          >
            {{ t(profileError) }}
          </p>
        </form>

        <dl class="mt-5 grid gap-4 sm:grid-cols-3">
          <div v-if="auth.session?.email">
            <dt class="text-xs font-medium text-text-secondary">
              {{ t("config.profile.email") }}
            </dt>
            <dd class="mt-1 text-sm text-text-primary">{{ auth.session.email }}</dd>
            <dd class="mt-0.5 text-xs text-text-secondary">
              {{ t("config.profile.emailReadOnly") }}
            </dd>
          </div>
        </dl>
      </article>

      <article class="rounded-lg border border-rule bg-surface p-6">
        <h2 class="text-base font-semibold text-text-primary">
          {{ t("config.session.title") }}
        </h2>
        <p class="mt-1 text-sm text-text-secondary">
          {{ t("config.session.subtitle") }}
        </p>
        <div class="mt-4 flex justify-end">
          <button
            type="button"
            class="inline-flex items-center gap-2 rounded-md border border-rule px-4 py-2 text-sm font-medium text-text-primary transition-colors hover:bg-zone"
            data-testid="config-logout"
            @click="logout"
          >
            <PhSignOut :size="16" weight="regular" />
            {{ t("config.session.logout") }}
          </button>
        </div>
      </article>
    </div>

    <!-- The appearance has its own tab (S15): the theme and the palettes
         are not part of the profile. -->
    <div
      v-else-if="activeTab === 'apariencia'"
      role="tabpanel"
      :id="`config-panel-apariencia`"
      :aria-labelledby="`config-tab-apariencia`"
      class="mt-6"
      data-testid="config-apariencia"
    >
      <AppearanceSettings
        :theme="theme.theme"
        :palette="activePalette"
        :dark="theme.isDark"
        @theme-change="setTheme"
        @palette-change="selectPalette"
      />
    </div>

    <div v-else-if="activeTab === 'tipos'" role="tabpanel"
      :id="`config-panel-tipos`"
      :aria-labelledby="`config-tab-tipos`"
      class="mt-6" data-testid="config-tipos">
      <BaseView
        id="config-tipos"
        v-model:search="typeSearch"
        :loading="isLoading"
        :search-placeholder="t('config.types.search')"
      >
        <template #grid>
          <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <ConfigCard
              v-for="type in visibleTypes"
              :key="type.id"
              :name="type.name"
              :subtitle="modulesLabel(type.modules)"
              :color="type.color"
              :edit-label="t('config.drawer.editType')"
              :delete-labels="deleteLabels(type.name)"
              @edit="openEdit('tipos', type.id)"
              @remove="removeRecord(deleteType, type.id)"
            />
            <button
              type="button"
              class="flex min-h-24 flex-col items-center justify-center gap-1 rounded-[var(--radius)] border border-dashed border-rule p-5 text-text-secondary transition-colors hover:border-primary-hover hover:text-text-primary"
              data-testid="config-add-type"
              @click="openCreate('tipos')"
            >
              <PhPlus :size="20" weight="regular" aria-hidden="true" />
              <span class="text-sm">{{ t("config.types.add") }}</span>
            </button>
          </div>
        </template>
        <template #list>
          <ul class="divide-y divide-rule rounded-[var(--radius)] border border-rule bg-surface">
            <li
              v-for="type in visibleTypes"
              :key="type.id"
              class="flex items-center justify-between gap-3 px-4 py-3"
            >
              <div class="min-w-0">
                <p class="truncate text-sm font-medium text-text-primary">{{ type.name }}</p>
                <p class="truncate text-xs text-text-secondary">
                  {{ modulesLabel(type.modules) }}
                </p>
              </div>
              <div class="flex shrink-0 gap-1">
                <button
                  type="button"
                  class="rounded p-1 text-text-secondary transition-colors hover:bg-zone hover:text-text-primary"
                  :aria-label="t('config.drawer.editType')"
                  @click="openEdit('tipos', type.id)"
                >
                  <PhPencilSimple :size="15" weight="regular" />
                </button>
                <ConfigDeleteAction
                  :delete-label="t('config.card.delete')"
                  :delete-confirm="t('config.card.deleteConfirm', { name: type.name })"
                  :confirm-label="t('config.card.confirm')"
                  :cancel-label="t('config.drawer.cancel')"
                  @remove="removeRecord(deleteType, type.id)"
                />
              </div>
            </li>
          </ul>
        </template>
      </BaseView>

      <p
        class="mt-6 flex items-start gap-2 rounded-lg bg-primary-subtle px-4 py-3 text-sm text-primary-text"
      >
        <PhInfo :size="16" weight="bold" class="mt-0.5 shrink-0" aria-hidden="true" />
        <span>{{ t("config.types.info") }}</span>
      </p>
    </div>

    <div
      v-else-if="activeTab === 'estados'"
      role="tabpanel"
      :id="`config-panel-estados`"
      :aria-labelledby="`config-tab-estados`"
      class="mt-6"
      data-testid="config-estados"
    >
      <BaseView
        id="config-estados"
        v-model:search="stateSearch"
        :loading="isLoading"
        :search-placeholder="t('config.states.search')"
      >
        <template #grid>
          <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <ConfigCard
              v-for="state in visibleStates"
              :key="state.id"
              :name="state.name"
              :subtitle="t('config.states.position', { n: statePosition(state) })"
              :color="state.color"
              :edit-label="t('config.drawer.editState')"
              :delete-labels="deleteLabels(state.name)"
              @edit="openEdit('estados', state.id)"
              @remove="removeRecord(deleteState, state.id)"
            />
            <button
              type="button"
              class="flex min-h-24 flex-col items-center justify-center gap-1 rounded-[var(--radius)] border border-dashed border-rule p-5 text-text-secondary transition-colors hover:border-primary-hover hover:text-text-primary"
              data-testid="config-add-state"
              @click="openCreate('estados')"
            >
              <PhPlus :size="20" weight="regular" aria-hidden="true" />
              <span class="text-sm">{{ t("config.states.add") }}</span>
            </button>
          </div>
        </template>
        <template #list>
          <ul class="divide-y divide-rule rounded-[var(--radius)] border border-rule bg-surface">
            <li
              v-for="state in visibleStates"
              :key="state.id"
              class="flex items-center justify-between gap-3 px-4 py-3"
            >
              <div class="min-w-0">
                <p class="truncate text-sm font-medium text-text-primary">{{ state.name }}</p>
                <p class="truncate text-xs text-text-secondary">
                  {{ t("config.states.position", { n: statePosition(state) }) }}
                </p>
              </div>
              <div class="flex shrink-0 gap-1">
                <button
                  type="button"
                  class="rounded p-1 text-text-secondary transition-colors hover:bg-zone hover:text-text-primary"
                  :aria-label="t('config.drawer.editState')"
                  @click="openEdit('estados', state.id)"
                >
                  <PhPencilSimple :size="15" weight="regular" />
                </button>
                <ConfigDeleteAction
                  :delete-label="t('config.card.delete')"
                  :delete-confirm="t('config.card.deleteConfirm', { name: state.name })"
                  :confirm-label="t('config.card.confirm')"
                  :cancel-label="t('config.drawer.cancel')"
                  @remove="removeRecord(deleteState, state.id)"
                />
              </div>
            </li>
          </ul>
        </template>
      </BaseView>

      <p
        class="mt-6 flex items-start gap-2 rounded-lg bg-primary-subtle px-4 py-3 text-sm text-primary-text"
      >
        <PhInfo :size="16" weight="bold" class="mt-0.5 shrink-0" aria-hidden="true" />
        <span>{{ t("config.states.info") }}</span>
      </p>
    </div>

    <div
      v-else-if="activeTab === 'categorias'"
      role="tabpanel"
      :id="`config-panel-categorias`"
      :aria-labelledby="`config-tab-categorias`"
      class="mt-6"
      data-testid="config-categorias"
    >
      <BaseView
        id="config-categorias"
        v-model:search="categorySearch"
        :loading="isLoading"
        :search-placeholder="t('config.categorias.search')"
      >
        <template #grid>
          <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <ConfigCard
              v-for="category in visibleCategories"
              :key="category.id"
              :name="category.name"
              :subtitle="
                categoryTypeName(category, types) ??
                t('config.drawer.type')
              "
              :color="category.color"
              :edit-label="t('config.drawer.editCategory')"
              :delete-labels="deleteLabels(category.name)"
              @edit="openEdit('categorias', category.id)"
              @remove="removeRecord(deleteCategory, category.id)"
            />
            <button
              type="button"
              class="flex min-h-24 flex-col items-center justify-center gap-1 rounded-[var(--radius)] border border-dashed border-rule p-5 text-text-secondary transition-colors hover:border-primary-hover hover:text-text-primary"
              data-testid="config-add-category"
              @click="openCreate('categorias')"
            >
              <PhPlus :size="20" weight="regular" aria-hidden="true" />
              <span class="text-sm">{{ t("config.categorias.add") }}</span>
            </button>
          </div>
        </template>
        <template #list>
          <ul class="divide-y divide-rule rounded-[var(--radius)] border border-rule bg-surface">
            <li
              v-for="category in visibleCategories"
              :key="category.id"
              class="flex items-center justify-between gap-3 px-4 py-3"
            >
              <div class="min-w-0">
                <p class="truncate text-sm font-medium text-text-primary">{{ category.name }}</p>
                <p class="truncate text-xs text-text-secondary">
                  {{ categoryTypeName(category, types) ?? t("config.drawer.type") }}
                </p>
              </div>
              <div class="flex shrink-0 gap-1">
                <button
                  type="button"
                  class="rounded p-1 text-text-secondary transition-colors hover:bg-zone hover:text-text-primary"
                  :aria-label="t('config.drawer.editCategory')"
                  @click="openEdit('categorias', category.id)"
                >
                  <PhPencilSimple :size="15" weight="regular" />
                </button>
                <ConfigDeleteAction
                  :delete-label="t('config.card.delete')"
                  :delete-confirm="t('config.card.deleteConfirm', { name: category.name })"
                  :confirm-label="t('config.card.confirm')"
                  :cancel-label="t('config.drawer.cancel')"
                  @remove="removeRecord(deleteCategory, category.id)"
                />
              </div>
            </li>
          </ul>
        </template>
      </BaseView>

      <p
        class="mt-6 flex items-start gap-2 rounded-lg bg-primary-subtle px-4 py-3 text-sm text-primary-text"
      >
        <PhInfo :size="16" weight="bold" class="mt-0.5 shrink-0" aria-hidden="true" />
        <span>{{ t("config.categorias.info") }}</span>
      </p>
    </div>

    <div v-else-if="activeTab === 'apps'" role="tabpanel"
      :id="`config-panel-apps`"
      :aria-labelledby="`config-tab-apps`"
      class="mt-6" data-testid="config-apps">
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <article
          v-for="app in apps"
          :key="app.id"
          class="rounded-lg border border-rule bg-surface p-5"
        >
          <span
            class="grid size-9 place-items-center rounded-full bg-primary-subtle text-primary-text"
            aria-hidden="true"
          >
            <PhGear :size="16" weight="regular" aria-hidden="true" />
          </span>
          <p class="mt-3 text-sm font-medium text-text-primary">{{ app.name }}</p>
        </article>
      </div>
      <p
        class="mt-6 flex items-start gap-2 rounded-lg bg-primary-subtle px-4 py-3 text-sm text-primary-text"
      >
        <PhInfo :size="16" weight="bold" class="mt-0.5 shrink-0" aria-hidden="true" />
        <span>{{ t("config.apps.info") }}</span>
      </p>
    </div>

    <div
      v-else-if="activeTab === 'monedas'"
      role="tabpanel"
      :id="`config-panel-monedas`"
      :aria-labelledby="`config-tab-monedas`"
      class="mt-6"
      data-testid="config-monedas"
    >
      <BaseView
        id="config-monedas"
        v-model:search="currencySearch"
        :loading="isLoading"
        :search-placeholder="t('config.monedas.search')"
      >
        <template #grid>
          <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <ConfigCard
              v-for="currency in visibleCurrencies"
              :key="currency.id"
              :name="currency.name"
              :subtitle="`${currency.decimals} ${t('config.monedas.decimals')}`"
            />
            <button
              type="button"
              class="flex min-h-24 flex-col items-center justify-center gap-1 rounded-[var(--radius)] border border-dashed border-rule p-5 text-text-secondary transition-colors hover:border-primary-hover hover:text-text-primary"
              data-testid="config-add-currency"
              @click="openCreate('monedas')"
            >
              <PhPlus :size="20" weight="regular" aria-hidden="true" />
              <span class="text-sm">{{ t("config.monedas.add") }}</span>
            </button>
          </div>
        </template>
        <template #list>
          <ul class="divide-y divide-rule rounded-[var(--radius)] border border-rule bg-surface">
            <li
              v-for="currency in visibleCurrencies"
              :key="currency.id"
              class="flex items-center justify-between gap-3 px-4 py-3"
            >
              <div class="min-w-0">
                <p class="truncate text-sm font-medium text-text-primary">{{ currency.name }}</p>
                <p class="truncate text-xs text-text-secondary">
                  {{ currency.decimals }} {{ t("config.monedas.decimals") }}
                </p>
              </div>
            </li>
          </ul>
        </template>
      </BaseView>

      <p
        class="mt-6 flex items-start gap-2 rounded-lg bg-primary-subtle px-4 py-3 text-sm text-primary-text"
      >
        <PhInfo :size="16" weight="bold" class="mt-0.5 shrink-0" aria-hidden="true" />
        <span>{{ t("config.monedas.info") }}</span>
      </p>
    </div>

    <!-- Drawers: creation/edition lives in the URL (PRD §9.1). -->
    <ConfigTypeDrawer
      :open="drawerOpen && activeTab === 'tipos'"
      :initial="editingType"
      :submitting="saving"
      :error="drawerError"
      @close="closeDrawer"
      @submit="submitType"
    />
    <ConfigStateDrawer
      :open="drawerOpen && activeTab === 'estados'"
      :initial="editingState"
      :states="orderedStates"
      :submitting="saving"
      :error="drawerError"
      @close="closeDrawer"
      @submit="submitState"
    />
    <ConfigCategoryDrawer
      :open="drawerOpen && activeTab === 'categorias'"
      :initial="editingCategory"
      :types="types"
      :submitting="saving"
      :error="drawerError"
      @close="closeDrawer"
      @submit="submitCategory"
    />
    <ConfigCurrencyDrawer
      :open="drawerOpen && activeTab === 'monedas'"
      :submitting="saving"
      :error="drawerError"
      @close="closeDrawer"
      @submit="submitCurrency"
    />
  </section>
</template>
