<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useClients } from "~/shared/composables/use-clients";
import { useRouteSearch } from "~/shared/composables/use-route-search";
import { useAnnouncer } from "~/shared/composables/use-announcer";
import { useClient360, type Client360 } from "~/composables/use-client-360";
import { useToast } from "~/composables/use-toast";
import { formatMoney } from "~/domain/finance/entities";
import { formatDuration } from "~/domain/time/entities";
import BaseView from "~/ui/organisms/base-view.vue";
import ClientDrawer from "~/ui/organisms/client-drawer.vue";
import ClientCard from "~/ui/molecules/client-card.vue";
import { PhPencilSimple, PhPlus, PhTrash } from "~/shared/vendor/icons";

const { t } = useI18n();
const { params, set } = useRouteSearch("clients");
const {
  clients,
  search,
  visibleClients,
  isLoading,
  error,
  load,
  add,
  edit,
  deleteClient,
  dependencies,
} = useClients();

const saving = ref(false);
const drawerError = ref<string | null>(null);
const { success: toastSuccess } = useToast();
// The inline errors of the open drawer have no toast: the live region is
// their channel (one channel per message).
const { announce } = useAnnouncer();

/**
 * What each client has (T13): hours, tasks and money. The clients are
 * already on screen, so the 360 loads them from here instead of asking
 * for the list again.
 */
const {
  details: clientDetails,
  partial: hoursPartial,
  error: client360Error,
  load: loadClient360,
} = useClient360();

const drawerOpen = computed(
  () => params.value.drawer === "new" || params.value.edit !== undefined,
);

const editingClient = computed(
  () => clients.value.find((client) => client.id === params.value.edit) ?? null,
);

onMounted(async () => {
  await load();
  await loadClient360({ clients: clients.value });
});

/** The visible clients, each one with what it has (null = nothing yet). */
const visibleWithSummary = computed(() =>
  visibleClients.value.map((client) => ({
    client,
    summary: clientDetails.value.get(client.id) ?? null,
  })),
);

function hoursLabel(summary: Client360 | null): string {
  return formatDuration(summary?.seconds ?? 0);
}

function openCreate() {
  drawerError.value = null;
  void set({ drawer: "new", edit: "", delete: "" });
}

function openEdit(id: string) {
  drawerError.value = null;
  void set({ edit: id, drawer: "", delete: "" });
}

/** The card's trash opens the drawer straight into the delete confirmation. */
function openDelete(id: string) {
  drawerError.value = null;
  void set({ edit: id, drawer: "", delete: "1" });
}

function closeDrawer() {
  return set({ drawer: "", edit: "", delete: "" });
}

async function submitClient(values: {
  name: string;
  email: string | null;
  phone: string | null;
}) {
  drawerError.value = null;
  saving.value = true;
  try {
    if (editingClient.value) {
      await edit({ id: editingClient.value.id, ...values });
      toastSuccess(t("feedback.client.updated"));
    } else {
      await add(values);
      toastSuccess(t("feedback.client.created"));
    }
    await closeDrawer();
  } catch {
    drawerError.value = "clients.drawer.saveError";
    announce(t("clients.drawer.saveError"), { politeness: "assertive" });
  } finally {
    saving.value = false;
  }
}

async function removeClient(id: string) {
  saving.value = true;
  try {
    await deleteClient(id);
    toastSuccess(t("feedback.client.deleted"));
    await closeDrawer();
  } catch {
    // The drawer is open on the confirmation, so the error is visible
    // there; what it lacks is a channel for the reader.
    drawerError.value = "clients.deleteError";
    announce(t("clients.deleteError"), { politeness: "assertive" });
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <section class="mx-auto w-full max-w-5xl">
    <header class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 class="text-2xl font-semibold tracking-tight text-text-primary">
          {{ t("clients.title") }}
        </h1>
        <p class="mt-1 text-sm text-text-secondary">
          {{ t("clients.subtitle", { count: clients.length }) }}
        </p>
      </div>
      <button
        type="button"
        class="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover"
        data-testid="clients-new"
        @click="openCreate"
      >
        <PhPlus :size="16" weight="bold" />
        {{ t("clients.new") }}
      </button>
    </header>

    <p v-if="error" class="mt-4 text-sm text-error" data-testid="clients-error">
      {{ t(error) }}
    </p>

    <p
      v-if="client360Error"
      class="mt-4 text-sm text-error"
      data-testid="clients-360-error"
    >
      {{ t(client360Error) }}
    </p>

    <!--
      The history is paginated and capped, so a full page is a truncated
      history: the hours on screen are a floor and not the total of the
      client. The screen says so instead of letting the number pass for a
      total (T13).
    -->
    <p
      v-if="hoursPartial"
      class="mt-4 text-sm text-text-secondary"
      data-testid="client-360-partial"
    >
      {{ t("clients.summary.partial") }}
    </p>

    <BaseView
      id="clients-list"
      v-model:search="search"
      class="mt-5"
      :loading="isLoading"
      :search-placeholder="t('clients.search')"
    >
      <template #grid>
        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div
            v-for="entry in visibleWithSummary"
            :key="entry.client.id"
            class="flex flex-col gap-2"
          >
            <ClientCard
              :client="entry.client"
              :edit-label="t('clients.drawer.editTitle')"
              :delete-label="t('clients.drawer.delete')"
              @edit="openEdit(entry.client.id)"
              @remove="openDelete(entry.client.id)"
            />
            <!-- What the client has: hours, tasks and money. -->
            <p
              v-if="entry.summary"
              class="px-1 text-xs text-text-secondary"
              data-testid="client-360"
            >
              {{ t("clients.summary.hours", { time: hoursLabel(entry.summary) }) }} ·
              {{ t("clients.summary.tasks", { count: entry.summary.tasks.length }) }}
              <span v-for="money in entry.summary.money" :key="money.currencyId">
                · {{ t("clients.summary.income", { amount: formatMoney(money.income, money.symbol) }) }}
                · {{ t("clients.summary.expense", { amount: formatMoney(money.expense, money.symbol) }) }}
              </span>
            </p>
            <p
              v-else
              class="px-1 text-xs text-text-secondary"
              data-testid="client-360-empty"
            >
              {{ t("clients.summary.empty") }}
            </p>
          </div>
          <button
            type="button"
            class="flex min-h-24 flex-col items-center justify-center gap-1 rounded-[var(--radius)] border border-dashed border-rule p-5 text-text-secondary transition-colors hover:border-primary-hover hover:text-text-primary"
            data-testid="clients-add"
            @click="openCreate"
          >
            <PhPlus :size="20" weight="regular" />
            <span class="text-sm">{{ t("clients.add") }}</span>
          </button>
        </div>
      </template>

      <template #list>
        <ul
          class="divide-y divide-rule rounded-[var(--radius)] border border-rule bg-surface"
        >
          <li
            v-for="entry in visibleWithSummary"
            :key="entry.client.id"
            class="flex items-center justify-between gap-3 px-4 py-3"
          >
            <div class="flex min-w-0 items-center gap-3">
              <span
                class="grid size-8 shrink-0 place-items-center rounded-full bg-primary-subtle text-xs font-semibold text-primary-text"
                aria-hidden="true"
              >
                {{ entry.client.name.slice(0, 2).toUpperCase() }}
              </span>
              <div class="min-w-0">
                <p class="truncate text-sm font-medium text-text-primary">
                  {{ entry.client.name }}
                </p>
                <p
                  v-if="entry.client.email ?? entry.client.phone"
                  class="truncate text-xs text-text-secondary"
                >
                  {{ entry.client.email ?? entry.client.phone }}
                </p>
                <p
                  v-if="entry.summary"
                  class="truncate text-xs text-text-secondary"
                  data-testid="client-360"
                >
                  {{ t("clients.summary.hours", { time: hoursLabel(entry.summary) }) }} ·
                  {{ t("clients.summary.tasks", { count: entry.summary.tasks.length }) }}
                </p>
                <p
                  v-else
                  class="truncate text-xs text-text-secondary"
                  data-testid="client-360-empty"
                >
                  {{ t("clients.summary.empty") }}
                </p>
              </div>
            </div>
            <div class="flex shrink-0 gap-1">
              <button
                type="button"
                class="rounded p-1 text-text-secondary transition-colors hover:bg-zone hover:text-text-primary"
                :aria-label="t('clients.drawer.editTitle')"
                @click="openEdit(entry.client.id)"
              >
                <PhPencilSimple :size="15" weight="regular" />
              </button>
              <button
                type="button"
                class="rounded p-1 text-text-secondary transition-colors hover:bg-zone hover:text-error"
                :aria-label="t('clients.drawer.delete')"
                @click="openDelete(entry.client.id)"
              >
                <PhTrash :size="15" weight="regular" />
              </button>
            </div>
          </li>
        </ul>
      </template>

      <template #empty>
        <p
          v-if="visibleClients.length === 0"
          class="rounded-[var(--radius)] border border-dashed border-rule px-4 py-10 text-center text-sm text-text-secondary"
          data-testid="clients-empty"
        >
          {{ t("clients.empty") }}
        </p>
      </template>
    </BaseView>

    <ClientDrawer
      :open="drawerOpen"
      :initial="editingClient"
      :submitting="saving"
      :error="drawerError"
      :load-dependencies="dependencies"
      :start-in-delete-confirm="params.delete === '1'"
      :summary="editingClient ? (clientDetails.get(editingClient.id) ?? null) : null"
      :summary-partial="hoursPartial"
      @close="closeDrawer"
      @submit="submitClient"
      @remove="removeClient"
    />
  </section>
</template>
