<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { LocalOnlyEntries } from '#shared/contract'

const props = defineProps<{ projectId: ID }>()

type Entry = LocalOnlyEntries['entries'][number]
type SortKey = 'newest' | 'oldest' | 'key'

const PAGE_SIZE = 20

const state = ref<LocalOnlyEntries>({ adoptedAt: null, entries: [] })
const loading = ref(true)
const search = ref('')
const sort = ref<SortKey>('newest')
const page = ref(1)
const selected = ref<string[]>([])
const pendingKeys = ref<string[]>([])
const confirmOpen = ref(false)
const removing = ref(false)

const sortItems = [
  { label: 'Newest', value: 'newest' },
  { label: 'Oldest', value: 'oldest' },
  { label: 'Key A–Z', value: 'key' },
]

const columns: TableColumn<Entry>[] = [
  { id: 'select', header: '', enableSorting: false },
  { accessorKey: 'key', header: 'Key', enableSorting: false },
  { accessorKey: 'addedBy', header: 'Added by', enableSorting: false },
  { accessorKey: 'createdAt', header: 'Added', enableSorting: false },
]

const relative = new Intl.RelativeTimeFormat('en', {
  numeric: 'auto',
  style: 'narrow',
})

const RELATIVE_STEPS: { unit: Intl.RelativeTimeFormatUnit; ms: number }[] = [
  { unit: 'year', ms: 365 * 24 * 60 * 60 * 1000 },
  { unit: 'month', ms: 30 * 24 * 60 * 60 * 1000 },
  { unit: 'week', ms: 7 * 24 * 60 * 60 * 1000 },
  { unit: 'day', ms: 24 * 60 * 60 * 1000 },
  { unit: 'hour', ms: 60 * 60 * 1000 },
  { unit: 'minute', ms: 60 * 1000 },
  { unit: 'second', ms: 1000 },
]

/** `narrow` is what yields "3d ago". */
function relativeTime(iso: string) {
  const delta = new Date(iso).getTime() - Date.now()
  const abs = Math.abs(delta)
  const step =
    RELATIVE_STEPS.find((item) => abs >= item.ms) ?? RELATIVE_STEPS.at(-1)
  if (!step) return relative.format(0, 'second')
  return relative.format(Math.round(delta / step.ms), step.unit)
}

function compareKeys(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0
}

function sortEntries(entries: Entry[]) {
  return [...entries].sort((a, b) => {
    if (sort.value === 'key') return compareKeys(a.key, b.key)
    const byTime =
      a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0
    return (sort.value === 'oldest' ? byTime : -byTime) || compareKeys(a.key, b.key)
  })
}

const ordered = computed(() => sortEntries(state.value.entries))

const filtered = computed(() => {
  const needle = search.value.trim().toLowerCase()
  if (!needle) return ordered.value
  return ordered.value.filter((entry) => entry.key.toLowerCase().includes(needle))
})

const pageRows = computed(() => {
  const start = (page.value - 1) * PAGE_SIZE
  return filtered.value.slice(start, start + PAGE_SIZE)
})

const selectedSet = computed(() => new Set(selected.value))

const headerChecked = computed<boolean | 'indeterminate'>(() => {
  if (!pageRows.value.length) return false
  const n = pageRows.value.filter((row) => selectedSet.value.has(row.key)).length
  if (n === 0) return false
  return n === pageRows.value.length ? true : 'indeterminate'
})

const confirmTitle = computed(() => {
  const n = pendingKeys.value.length
  return `Stop skipping ${n} ${n === 1 ? 'key' : 'keys'}?`
})

watch([search, sort], () => {
  page.value = 1
})

watch(filtered, (rows) => {
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  if (page.value > pages) page.value = pages
})

function togglePage(value: boolean | 'indeterminate') {
  const keys = pageRows.value.map((row) => row.key)
  if (value === true) {
    selected.value = [...new Set([...selected.value, ...keys])]
    return
  }
  const drop = new Set(keys)
  selected.value = selected.value.filter((key) => !drop.has(key))
}

function toggleKey(key: string, value: boolean | 'indeterminate') {
  if (value === true) {
    if (!selectedSet.value.has(key)) selected.value = [...selected.value, key]
    return
  }
  selected.value = selected.value.filter((item) => item !== key)
}

function openConfirm() {
  const chosen = selectedSet.value
  pendingKeys.value = ordered.value
    .filter((entry) => chosen.has(entry.key))
    .map((entry) => entry.key)
  confirmOpen.value = true
}

async function load() {
  if (!validID(props.projectId)) {
    loading.value = false
    return
  }
  loading.value = true
  try {
    const res = await useApi<LocalOnlyEntries>(
      `/api/projects/${props.projectId}/local-only`,
    )
    if (res) {
      state.value = res
      const live = new Set(res.entries.map((entry) => entry.key))
      selected.value = selected.value.filter((key) => live.has(key))
    }
  } finally {
    loading.value = false
  }
}

async function stopSkipping() {
  const keys = pendingKeys.value
  if (!keys.length || removing.value) return
  removing.value = true
  try {
    await useApi(`/api/projects/${props.projectId}/local-only/remove`, {
      method: 'POST',
      body: { keys },
    })
    selected.value = []
    confirmOpen.value = false
    await load()
  } finally {
    removing.value = false
  }
}

watch(
  () => props.projectId,
  () => {
    selected.value = []
    pendingKeys.value = []
    confirmOpen.value = false
    search.value = ''
    page.value = 1
    load()
  },
)

onMounted(load)
</script>

<template>
  <div class="flex flex-col gap-3">
    <div class="flex items-baseline justify-between gap-3">
      <p class="text-sm font-medium">Local-only keys</p>
      <span class="text-sm text-muted tabular-nums">
        {{ state.entries.length }} keys
      </span>
    </div>
    <p class="text-sm text-muted">
      Keys that exist only in your code repository.
      <code class="font-mono">localness push</code> skips them.
    </p>

    <div class="flex items-center gap-2">
      <UInput
        v-model="search"
        class="min-w-0 flex-1"
        size="sm"
        icon="i-lucide:search"
        placeholder="Search keys"
      />
      <USelect
        v-model="sort"
        class="w-36 shrink-0"
        size="sm"
        :items="sortItems"
      />
    </div>

    <p v-if="loading && !state.entries.length" class="text-sm text-muted">
      Loading…
    </p>
    <div v-else-if="!state.entries.length" class="flex flex-col gap-1">
      <p class="text-sm">No local-only keys</p>
      <p class="text-sm text-muted">
        Keys you choose to keep out of the platform during
        <code class="font-mono">localness push</code> will show up here.
      </p>
    </div>
    <p v-else-if="!filtered.length" class="text-sm text-muted">No key matches.</p>
    <template v-else>
      <div class="overflow-hidden rounded-lg border border-default">
        <UTable
          :data="pageRows"
          :columns="columns"
          :loading="loading"
          :get-row-id="(row: Entry) => row.key"
        >
          <template #select-header>
            <UCheckbox
              :model-value="headerChecked"
              aria-label="Select all on this page"
              @update:model-value="togglePage"
            />
          </template>
          <template #select-cell="{ row }">
            <UCheckbox
              :model-value="selectedSet.has(row.original.key)"
              :aria-label="`Select ${row.original.key}`"
              @update:model-value="toggleKey(row.original.key, $event)"
            />
          </template>
          <template #key-cell="{ row }">
            <span
              class="block max-w-64 truncate font-mono text-sm"
              :title="row.original.key"
            >
              {{ row.original.key }}
            </span>
          </template>
          <template #addedBy-cell="{ row }">
            <span class="text-sm">{{ row.original.addedBy ?? '—' }}</span>
          </template>
          <template #createdAt-cell="{ row }">
            <span
              class="text-sm text-muted whitespace-nowrap"
              :title="$dayjs(row.original.createdAt).format('YYYY-MM-DD HH:mm:ss')"
            >
              {{ relativeTime(row.original.createdAt) }}
            </span>
          </template>
        </UTable>
      </div>
      <div v-if="filtered.length > PAGE_SIZE" class="flex justify-center">
        <UPagination
          v-model:page="page"
          size="xs"
          :items-per-page="PAGE_SIZE"
          :total="filtered.length"
        />
      </div>
    </template>

    <div
      v-if="selected.length"
      class="flex items-center gap-2 rounded-md border border-default bg-elevated/40 px-3 py-2"
    >
      <span class="text-sm tabular-nums">{{ selected.length }} selected</span>
      <UButton
        class="ml-auto"
        size="sm"
        color="neutral"
        variant="ghost"
        label="Clear"
        @click="selected = []"
      />
      <UButton
        size="sm"
        color="primary"
        label="Stop skipping…"
        @click="openConfirm"
      />
    </div>

    <UModal
      v-model:open="confirmOpen"
      :title="confirmTitle"
      :dismissible="!removing"
    >
      <template #body>
        <div class="flex flex-col gap-3">
          <p class="text-sm">
            The next <code class="font-mono">localness push</code> will offer
            these keys to the platform as new keys. Nothing is deleted from
            your repository.
          </p>
          <ul class="max-h-48 overflow-y-auto rounded-md border border-default">
            <li
              v-for="key in pendingKeys"
              :key="key"
              class="truncate px-2 py-1 font-mono text-sm"
              :title="key"
            >
              {{ key }}
            </li>
          </ul>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full items-center justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            :disabled="removing"
            @click="confirmOpen = false"
          />
          <UButton
            color="primary"
            label="Stop skipping"
            :loading="removing"
            @click="stopSkipping"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
