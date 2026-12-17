<script setup lang="ts">
import { localeFlagIcon } from '#shared/utils/locale'

const props = defineProps<{ locale: string }>()

const icon = computed(() => localeFlagIcon(props.locale))
</script>

<template>
  <UBadge color="neutral" variant="outline" size="sm" :icon="icon">
    {{ locale }}
  </UBadge>
</template>
