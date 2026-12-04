<script setup lang="ts">
/**
 * Project Settings → Local-only keys: key names that exist only in a code
 * repository's locale files, which `localness push` skips. Removing one makes
 * the next push offer it as a new key. Names are added by the CLI.
 */
const props = defineProps<{ projectId: ID }>()

const state = ref<{ adoptedAt: string | null; keys: string[] }>({
  adoptedAt: null,
  keys: [],
})
const loading = ref(false)
const search = ref('')
const removing = ref<string | null>(null)

const shown = computed(() => {
  const needle = search.value.trim().toLowerCase()
  return needle
    ? state.value.keys.filter((key) => key.toLowerCase().includes(needle))
    : state.value.keys
})

async function load() {
  if (!validID(props.projectId)) return
  loading.value = true
  try {
    const res = await useApi<typeof state.value>(
      `/api/projects/${props.projectId}/local-only`
    )
    if (res) state.value = res
  } finally {
    loading.value = false
  }
}

async function remove(key: string) {
  removing.value = key
  try {
    await useApi(`/api/projects/${props.projectId}/local-only/remove`, {
      method: 'POST',
      body: { keys: [key] },
    })
    await load()
  } finally {
    removing.value = null
  }
}

onMounted(load)
</script>

<template>
  <div class="flex flex-col gap-3">
    <p class="text-sm">
      <template v-if="state.adoptedAt">
        Adopted on {{ new Date(state.adoptedAt).toLocaleDateString() }}.
      </template>
      <template v-else>Not adopted yet.</template>
      <span class="text-muted tabular-nums">
        {{ state.keys.length }} local-only
        {{ state.keys.length === 1 ? 'key' : 'keys' }}
      </span>
    </p>
    <UInput
      v-model="search"
      size="sm"
      icon="i-lucide:search"
      placeholder="Search keys"
    />
    <p v-if="loading && !state.keys.length" class="text-sm text-muted">
      Loading…
    </p>
    <p v-else-if="!shown.length" class="text-sm text-muted">
      {{ state.keys.length ? 'No key matches.' : 'No local-only keys.' }}
    </p>
    <ul v-else class="flex max-h-80 flex-col gap-1 overflow-y-auto">
      <li v-for="key in shown" :key="key" class="flex items-center gap-1">
        <span class="min-w-0 flex-1 truncate px-2 font-mono text-sm">
          {{ key }}
        </span>
        <UButton
          size="xs"
          color="error"
          variant="ghost"
          icon="i-lucide:trash-2"
          square
          :loading="removing === key"
          :aria-label="`Remove ${key}`"
          @click="remove(key)"
        />
      </li>
    </ul>
    <p class="text-xs text-muted">
      Removing a key only lifts the skip: the next push offers it to the
      platform as a new key.
    </p>
  </div>
</template>
