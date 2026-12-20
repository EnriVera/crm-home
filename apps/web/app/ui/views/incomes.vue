<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { PhPencilSimple, PhPlus } from "~/shared/vendor/icons";
import { useRouteSearch } from "~/shared/composables/use-route-search";
import { useIncomes } from "~/shared/composables/use-incomes";
import { useAnnouncer } from "~/shared/composables/use-announcer";
import { useToast } from "~/composables/use-toast";
import { listClients } from "~/infrastructure/client/orpc-client";
import type { ClientOption } from "~/infrastructure/task/orpc-task";
import {
  accountColor,
  formatDateShort,
  formatMoney,
  type Account,
  type Income,
} from "~/domain/finance/entities";
import BaseView from "~/ui/organisms/base-view.vue";
import AccountIcon from "~/ui/molecules/account-icon.vue";
import ConfigDeleteAction from "~/ui/molecules/config-delete-action.vue";
import AccountDrawer from "~/ui/organisms/finance-drawers/account-drawer.vue";
import IncomeDrawer from "~/ui/organisms/finance-drawers/income-drawer.vue";

/**
 * /incomes — los ingresos del estudio (PRD-v4 §8.7).
 *
 * La tabla del catálogo muestra FECHA · CONCEPTO · CLIENTE · CUENTA · MONTO ·
 * ESTADO; el wire no tiene columna de cliente ni de estado (la tabla
 * `income` sólo tiene cuenta, monto, moneda, concepto, categoría y fecha),
 * así que la pantalla muestra lo que la API trae.
 */
const { t } = useI18n();
const { params, set } = useRouteSearch("incomes");
const {
  incomes,
  accounts,
  currencies,
  search,
  visibleIncomes,
  monthTotal,
  monthCount,
  ticketAverage,
  isLoading,
  error,
  accountName,
  accountIconOf,
  accountColorOf,
  load,
  loadCatalogs,
  add,
  edit,
  deleteIncome,
  addAccount,
} = useIncomes();

const saving = ref(false);
const drawerError = ref<string | null>(null);
const { success: toastSuccess, error: toastError } = useToast();
// The inline errors of an open drawer have no toast: the live region is
// their channel (one channel per message).
const { announce } = useAnnouncer();
const accountDrawerOpen = ref(false);
const clients = ref<ClientOption[]>([]);

/** Si la lista falla, el ingreso se guarda igual sin cliente. */
async function loadClients() {
  const list = await listClients().catch(() => []);
  clients.value = list.map((client) => ({ id: client.id, name: client.name }));
}

const drawerOpen = computed(
  () => params.value.drawer === "new" || params.value.edit !== undefined,
);
const editingIncome = computed(
  () => incomes.value.find((income) => income.id === params.value.edit) ?? null,
);

/** El último ingreso (el más reciente por fecha). */
const lastIncome = computed<Income | null>(() => {
  if (incomes.value.length === 0) return null;
  return [...incomes.value].sort((a, b) => b.date.localeCompare(a.date))[0]!;
});

/**
 * The average ticket only exists when there is at least one income: the
 * average of zero incomes is not zero, it does not exist. The card says so
 * with the same voice as "Último ingreso", which depends on the same thing.
 */
const hasAverage = computed(() => incomes.value.length > 0);

/** El símbolo de una moneda (cada movimiento tiene la suya). */
function symbolOf(currencyId: string): string {
  return (
    currencies.value.find((currency) => currency.id === currencyId)?.symbol ?? ""
  );
}

/**
 * El símbolo de los totales: el del primer ingreso (o el de la primera
 * cuenta cuando todavía no hay ingresos). Mezclar monedas en un total
 * sería mentir, así que el total se muestra en una sola.
 */
const currencySymbol = computed(() => {
  const currencyId =
    incomes.value[0]?.currencyId ?? accounts.value[0]?.currencyId ?? "";
  return symbolOf(currencyId);
});

function openCreate() {
  drawerError.value = null;
  void set({ drawer: "new", edit: "" });
}

function openEdit(id: string) {
  drawerError.value = null;
  void set({ edit: id, drawer: "" });
}

function closeDrawer() {
  return set({ drawer: "", edit: "" });
}

async function submitIncome(values: {
  accountId: string;
  amount: string;
  currencyId: string;
  description: string | null;
  clientId: string | null;
  date: string;
}) {
  drawerError.value = null;
  saving.value = true;
  try {
    if (editingIncome.value) {
      await edit({ id: editingIncome.value.id, ...values });
      toastSuccess(t("feedback.income.updated"));
    } else {
      await add(values);
      toastSuccess(t("feedback.income.created"));
    }
    await closeDrawer();
  } catch {
    drawerError.value = "incomes.saveError";
    announce(t("incomes.saveError"), { politeness: "assertive" });
  } finally {
    saving.value = false;
  }
}

async function submitAccount(values: {
  name: string;
  icon: string;
  color: string;
  currencyId: string;
  initialAmount: string;
}) {
  drawerError.value = null;
  saving.value = true;
  try {
    await addAccount({
      name: values.name,
      icon: values.icon,
      color: values.color,
      currencyId: values.currencyId,
      initialAmount: values.initialAmount,
    });
    accountDrawerOpen.value = false;
  } catch {
    drawerError.value = "accounts.saveError";
    announce(t("accounts.saveError"), { politeness: "assertive" });
  } finally {
    saving.value = false;
  }
}

async function remove(id: string) {
  drawerError.value = null;
  try {
    await deleteIncome(id);
    toastSuccess(t("feedback.income.deleted"));
  } catch {
    // The delete fires from the list, with the drawer closed: the error
    // used to land on a drawer nobody could see, so the toast is the only
    // channel it has.
    toastError(t("feedback.income.deleteError"));
  }
}

onMounted(async () => {
  await Promise.all([load(), loadCatalogs(), loadClients()]);
});
</script>

<template>
  <section class="mx-auto w-full max-w-5xl">
    <header class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 class="text-2xl font-semibold tracking-tight text-text-primary">
          {{ t("incomes.title") }}
        </h1>
        <p class="mt-1 text-sm text-text-secondary">{{ t("incomes.subtitle") }}</p>
      </div>
      <!--
        The one invitation of the screen. It lives in the header because
        that is where it works in every view (grilla and lista), and it is
        the only solid action the screen has. The grilla does not repeat it
        with a dashed tile: two entrances to the same action is one too
        many.
      -->
      <button
        type="button"
        class="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover"
        data-testid="incomes-new"
        @click="openCreate"
      >
        <PhPlus :size="16" weight="bold" />
        {{ t("incomes.new") }}
      </button>
    </header>

    <p v-if="error" class="mt-4 text-sm text-error" data-testid="incomes-error">
      {{ t(error) }}
    </p>

    <div class="mt-5 grid gap-4 sm:grid-cols-3">
      <article class="rounded-[var(--radius)] border border-rule bg-surface p-5">
        <p class="text-xs font-medium uppercase tracking-wide text-text-secondary">
          {{ t("incomes.cards.monthTotal") }}
        </p>
        <p class="mt-2 text-2xl font-semibold tabular-nums text-text-primary">
          {{ formatMoney(monthTotal, currencySymbol) }}
        </p>
        <p class="mt-1 text-xs text-text-secondary">
          {{ t("incomes.cards.monthTotalHint", { count: monthCount }) }}
        </p>
      </article>
      <article class="rounded-[var(--radius)] border border-rule bg-surface p-5">
        <p class="text-xs font-medium uppercase tracking-wide text-text-secondary">
          {{ t("incomes.cards.ticketAverage") }}
        </p>
        <p class="mt-2 text-2xl font-semibold tabular-nums text-text-primary">
          {{ hasAverage ? formatMoney(ticketAverage, currencySymbol) : "—" }}
        </p>
        <p class="mt-1 text-xs text-text-secondary">
          {{
            hasAverage
              ? t("incomes.cards.ticketAverageHint")
              : t("incomes.cards.noLast")
          }}
        </p>
      </article>
      <article class="rounded-[var(--radius)] border border-rule bg-surface p-5">
        <p class="text-xs font-medium uppercase tracking-wide text-text-secondary">
          {{ t("incomes.cards.lastIncome") }}
        </p>
        <p class="mt-2 text-2xl font-semibold tabular-nums text-text-primary">
          {{ lastIncome ? formatDateShort(lastIncome.date) : "—" }}
        </p>
        <p class="mt-1 truncate text-xs text-text-secondary">
          {{ lastIncome?.description ?? t("incomes.cards.noLast") }}
        </p>
      </article>
    </div>

    <BaseView
      id="incomes-list"
      v-model:search="search"
      class="mt-5"
      :loading="isLoading"
      :search-placeholder="t('incomes.search')"
    >
      <template #grid>
        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <article
            v-for="income in visibleIncomes"
            :key="income.id"
            class="flex flex-col rounded-[var(--radius)] border border-rule bg-surface p-5"
            data-testid="income-card"
          >
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <p class="truncate text-sm font-medium text-text-primary">
                  {{ income.description ?? t("incomes.noConcept") }}
                </p>
                <p class="mt-1 truncate text-xs text-text-secondary">
                  {{ formatDateShort(income.date) }}
                </p>
              </div>
              <p class="shrink-0 text-sm font-semibold tabular-nums text-text-primary">
                {{ formatMoney(income.amount, symbolOf(income.currencyId)) }}
              </p>
            </div>
            <div class="mt-3 flex items-center justify-between gap-2">
              <span class="flex min-w-0 items-center gap-2 text-xs text-text-secondary">
                <AccountIcon
                  :icon="accountIconOf(income.accountId)"
                  :color="accountColorOf(income.accountId)"
                  size="sm"
                />
                <span class="truncate">{{ accountName(income.accountId) }}</span>
              </span>
              <div class="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  class="rounded p-1 text-text-secondary transition-colors hover:bg-zone hover:text-text-primary"
                  :aria-label="t('incomes.drawer.editTitle')"
                  @click="openEdit(income.id)"
                >
                  <PhPencilSimple :size="15" weight="regular" aria-hidden="true" />
                </button>
                <ConfigDeleteAction
                  :delete-label="t('incomes.delete')"
                  :delete-confirm="t('incomes.deleteConfirm', { name: income.description ?? t('incomes.noConcept') })"
                  :confirm-label="t('incomes.deleteConfirmYes')"
                  :cancel-label="t('config.drawer.cancel')"
                  @remove="remove(income.id)"
                />
              </div>
            </div>
          </article>
        </div>
      </template>

      <template #list>
        <div
          class="overflow-hidden rounded-[var(--radius)] border border-rule bg-surface"
        >
          <div
            class="grid grid-cols-[6rem_1fr_10rem_7rem_2rem] items-center gap-3 border-b border-rule px-4 py-2 text-xs font-medium uppercase tracking-wide text-text-secondary"
          >
            <span>{{ t("incomes.columns.date") }}</span>
            <span>{{ t("incomes.columns.concept") }}</span>
            <span>{{ t("incomes.columns.account") }}</span>
            <span class="text-right">{{ t("incomes.columns.amount") }}</span>
            <span></span>
          </div>
          <ul class="divide-y divide-rule">
            <li
              v-for="income in visibleIncomes"
              :key="income.id"
              class="grid grid-cols-[6rem_1fr_10rem_7rem_2rem] items-center gap-3 px-4 py-3"
              data-testid="income-row"
            >
              <span class="text-sm text-text-secondary">{{ formatDateShort(income.date) }}</span>
              <span class="truncate text-sm font-medium text-text-primary">
                {{ income.description ?? t("incomes.noConcept") }}
              </span>
              <span class="flex min-w-0 items-center gap-2 text-sm text-text-secondary">
                <AccountIcon
                  :icon="accountIconOf(income.accountId)"
                  :color="accountColorOf(income.accountId)"
                  size="sm"
                />
                <span class="truncate">{{ accountName(income.accountId) }}</span>
              </span>
              <span class="text-right text-sm font-semibold tabular-nums text-text-primary">
                {{ formatMoney(income.amount, symbolOf(income.currencyId)) }}
              </span>
              <span class="flex justify-end gap-1">
                <button
                  type="button"
                  class="rounded p-1 text-text-secondary transition-colors hover:bg-zone hover:text-text-primary"
                  :aria-label="t('incomes.drawer.editTitle')"
                  @click="openEdit(income.id)"
                >
                  <PhPencilSimple :size="15" weight="regular" aria-hidden="true" />
                </button>
                <ConfigDeleteAction
                  :delete-label="t('incomes.delete')"
                  :delete-confirm="t('incomes.deleteConfirm', { name: income.description ?? t('incomes.noConcept') })"
                  :confirm-label="t('incomes.deleteConfirmYes')"
                  :cancel-label="t('config.drawer.cancel')"
                  @remove="remove(income.id)"
                />
              </span>
            </li>
          </ul>
        </div>
      </template>

      <template #empty>
        <p
          v-if="visibleIncomes.length === 0"
          class="rounded-[var(--radius)] border border-dashed border-rule px-4 py-10 text-center text-sm text-text-secondary"
          data-testid="incomes-empty"
        >
          {{ t("incomes.empty") }}
        </p>
      </template>
    </BaseView>

    <IncomeDrawer
      :open="drawerOpen"
      :initial="editingIncome"
      :accounts="accounts"
      :currencies="currencies"
      :clients="clients"
      :submitting="saving"
      :error="drawerError"
      @close="closeDrawer"
      @submit="submitIncome"
      @create-account="accountDrawerOpen = true"
    />

    <AccountDrawer
      :open="accountDrawerOpen"
      :currencies="currencies"
      :submitting="saving"
      :error="drawerError"
      @close="accountDrawerOpen = false"
      @submit="submitAccount"
    />
  </section>
</template>
