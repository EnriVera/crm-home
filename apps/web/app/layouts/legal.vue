<script setup lang="ts">
const { t } = useI18n()
</script>

<template>
  <div class="min-h-screen bg-background text-text-primary">
    <header class="border-b border-rule">
      <div class="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-4">
        <span class="text-sm font-semibold">{{ t('app.name') }}</span>
        <NuxtLink
          to="/"
          class="rounded text-sm text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          {{ t('legal.backHome') }}
        </NuxtLink>
      </div>
    </header>

    <main class="mx-auto max-w-3xl px-4 py-10">
      <RouterView />
    </main>
  </div>
</template>
