<script setup lang="ts">
import { computed } from "vue";
import { clientInitials, type Client } from "~/domain/client/entities";
import { PhEnvelope, PhPencilSimple, PhTrash } from "~/shared/vendor/icons";
import Button from "~/ui/molecules/button.vue";

/**
 * Client card of the /clients grid (PRD-v4 §8.6): avatar with initials,
 * name, email and phone.
 *
 * The catalogue also shows "Rubro · Ciudad" and a status pill (Activo /
 * Pendiente / Inactivo); neither exists in the data model (the client
 * table has no rubro, no city and no status column), so the card shows
 * what the API carries.
 *
 * The two actions wear the shared `<Button>` (DESIGN.md §12): a card and a
 * row of the same list are the same control, and the pencil of a row is
 * the pencil of a card.
 */
const props = defineProps<{
  client: Client;
  editLabel: string;
  deleteLabel: string;
}>();

const emit = defineEmits<{
  edit: [];
  remove: [];
}>();

const initials = computed(() => clientInitials(props.client.name));
</script>

<template>
  <article
    class="flex flex-col rounded-[var(--radius)] border border-rule bg-surface p-5 transition-[border-color,transform] duration-150 ease-out hover:-translate-y-px hover:border-primary-hover"
    data-testid="client-card"
  >
    <div class="flex items-start justify-between gap-2">
      <div class="flex min-w-0 items-center gap-3">
        <span
          class="grid size-10 shrink-0 place-items-center rounded-full bg-primary-subtle text-sm font-semibold text-primary-text"
          aria-hidden="true"
          data-testid="client-avatar"
        >
          {{ initials }}
        </span>
        <div class="min-w-0">
          <p class="truncate text-sm font-medium text-text-primary">{{ client.name }}</p>
          <p
            v-if="client.phone"
            class="mt-0.5 truncate text-xs text-text-secondary"
            data-testid="client-phone"
          >
            {{ client.phone }}
          </p>
        </div>
      </div>
      <div class="flex shrink-0 gap-1">
        <Button
          variant="ghost"
          size="icon"
          :aria-label="editLabel"
          data-testid="client-card-edit"
          @click="emit('edit')"
        >
          <PhPencilSimple :size="15" weight="regular" />
        </Button>
        <Button
          variant="danger"
          size="icon"
          :aria-label="deleteLabel"
          data-testid="client-card-delete"
          @click="emit('remove')"
        >
          <PhTrash :size="15" weight="regular" />
        </Button>
      </div>
    </div>

    <p
      v-if="client.email"
      class="mt-3 flex items-center gap-1.5 truncate text-xs text-text-secondary"
      data-testid="client-email"
    >
      <PhEnvelope :size="13" weight="regular" class="shrink-0" />
      <span class="truncate">{{ client.email }}</span>
    </p>
  </article>
</template>
