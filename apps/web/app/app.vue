<script setup lang="ts">
import type { Component } from 'vue'
import { computed, markRaw, onMounted, watch } from 'vue'
import AuthLayout from '~/layouts/auth.vue'
import DefaultLayout from '~/layouts/default.vue'
import LegalLayout from '~/layouts/legal.vue'
import { useThemeStore } from '~/stores/theme'
import { Toaster } from '~/shared/vendor/toast'

const route = useRoute()
const theme = useThemeStore()
const { t } = useI18n()

const layouts: Record<string, Component> = {
  default: markRaw(DefaultLayout),
  auth: markRaw(AuthLayout),
  legal: markRaw(LegalLayout),
}

const layout = computed<Component>(() => {
  const name = typeof route.meta.layout === 'string' ? route.meta.layout : 'default'
  return layouts[name] ?? DefaultLayout
})

// The public screens (login, OTP, legal) follow `prefers-color-scheme` and the
// Neutro palette, whatever the visitor picked inside the app (DESIGN.md §5).
const isPublicPage = computed(
  () => route.meta.layout === 'auth' || route.meta.layout === 'legal'
)

onMounted(() => theme.init({ publicPage: isPublicPage.value }))

watch(isPublicPage, (publicPage) => theme.setPublicPage(publicPage))
</script>

<template>
  <div>
    <!-- The accessible name of the live region of the toasts: the library
         ships the English "Notifications" and the product speaks Spanish. -->
    <Toaster :container-aria-label="t('feedback.containerLabel')" />
    <!-- With `pages: false` there is no pages module, so each layout renders the
         matched view itself through RouterView (PRD-v4 §12.3). -->
    <component :is="layout" />
  </div>
</template>
