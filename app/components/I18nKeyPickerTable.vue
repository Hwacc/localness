<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import {
  getLocalTimeZone,
  today,
  type DateValue,
} from '@internationalized/date'
import {
  DEFAULT_LOCALE_FALLBACK,
  I18nKeyStatusFilter,
} from '#shared/constants'
import { formatI18nKeyDisplay } from '#shared/utils'
import { localeMeta } from '#shared/utils/locale'
import { useDebounceFn } from '@vueuse/core'

/**
 * The export's "customize keys" table. It lists only what export ships: fully
 * published keys. Filters narrow the list; the selection is explicit ids and
 * survives filtering and paging.
 */
const props = defineProps<{
  projectId: ID
  releaseFilter: ReleaseFilterValue
  /** Exportable keys in the release, the denominator for "selected of". */
  scopeTotal: number
  scopeLabel: string
}>()

const emit = defineEmits<{ selectScope: [] }>()
const selected = defineModel<number[]>({ default: () => [] })

const { $dayjs } = useNuxtApp()
const toast = useToast()
const projectId = computed(() => props.projectId)
const releaseFilter = computed(() => props.releaseFilter)

const projectStore = useProjectStore()
const sourceLocale = computed(
  () =>
    projectStore.curProject?.settings?.localeFallback || DEFAULT_LOCALE_FALLBACK
)
const sourceItem = computed(() =>
  localeMeta(
    sourceLocale.value,
    projectStore.curProject?.settings?.localeLabels?.[sourceLocale.value]
  )
)

function sourceText(row: II18nKeyRow) {
  return (
    row.locales.find((locale) => locale.locale === sourceLocale.value)
      ?.publishedText ?? ''
  )
}

const query = useI18nKeyQuery({
  projectId,
  releaseFilter,
  limit: 10,
  exportable: true,
})
query.status.value = I18nKeyStatusFilter.PUBLISHED
const {
  q,
  dateRange,
  hasDateRange,
  page,
  pageSize,
  onlyIds,
  total,
  rows,
  loading,
} = query

const pageSizeItems = [10, 25, 50, 100].map((n) => ({
  label: `${n} / page`,
  value: n,
}))

const columns: TableColumn<II18nKeyRow>[] = [
  { id: 'select', header: '', enableSorting: false },
  { id: 'key', accessorKey: 'key', header: 'Key' },
  /* No accessor: the value is one entry of `locales`, not a field of the row. */
  { id: 'sourceText', header: 'Source' },
  { id: 'status', header: 'Status' },
  { id: 'tags', header: 'Tags' },
  { id: 'updatedAt', header: 'Updated' },
]

const selectedSet = computed(() => new Set(selected.value))

function isSelected(row: II18nKeyRow) {
  return selectedSet.value.has(Number(row.id))
}

function setSelected(row: II18nKeyRow, on: unknown) {
  const id = Number(row.id)
  if (on === true) {
    if (!selectedSet.value.has(id)) selected.value = [...selected.value, id]
    return
  }
  selected.value = selected.value.filter((value) => value !== id)
}

/** Covers the rows on this page, nothing else. */
const headerChecked = computed<boolean | 'indeterminate'>(() => {
  if (!rows.value.length) return false
  const listed = rows.value.map((row) => Number(row.id))
  const n = listed.filter((id) => selectedSet.value.has(id)).length
  if (n === 0) return false
  return n === listed.length ? true : 'indeterminate'
})

function toggleListed(on: boolean) {
  const listed = rows.value.map((row) => Number(row.id))
  if (on) {
    selected.value = [...new Set([...selected.value, ...listed])]
    return
  }
  const drop = new Set(listed)
  selected.value = selected.value.filter((id) => !drop.has(id))
}

/** Ids under the current filters, across every page. */
const matchingIds = ref<number[]>([])

async function refreshMatching() {
  matchingIds.value = await query.matchingIds()
}

const allMatchingSelected = computed(
  () =>
    matchingIds.value.length > 0 &&
    matchingIds.value.every((id) => selectedSet.value.has(id))
)

/** Shown in the selection bar right after a page-level select, like Gmail. */
const pageHint = computed<'page' | 'matching' | null>(() => {
  if (selectedOnly.value || headerChecked.value !== true) return null
  if (matchingIds.value.length <= rows.value.length) return null
  return allMatchingSelected.value ? 'matching' : 'page'
})

const headerIcon = computed(() => {
  if (headerChecked.value === true) return 'i-lucide:square-check-big'
  if (headerChecked.value === 'indeterminate') return 'i-lucide:square-minus'
  return 'i-lucide:square'
})

const headerMenuItems = computed(() => [
  [
    {
      label: `Select this page (${rows.value.length})`,
      icon: 'i-lucide:square-check',
      disabled: !rows.value.length,
      onSelect: () => toggleListed(true),
    },
    {
      label: `Select all ${matchingIds.value.length} matching filters`,
      icon: 'i-lucide:check-check',
      disabled: !matchingIds.value.length,
      onSelect: selectAllMatching,
    },
  ],
  [
    {
      label: 'Deselect this page',
      icon: 'i-lucide:square',
      onSelect: () => toggleListed(false),
    },
    {
      label: 'Clear all selection',
      icon: 'i-lucide:x',
      disabled: !selected.value.length,
      onSelect: clearSelection,
    },
  ],
])

function selectAllMatching() {
  selected.value = [...new Set([...selected.value, ...matchingIds.value])]
}

function deselectAllMatching() {
  const drop = new Set(matchingIds.value)
  selected.value = selected.value.filter((id) => !drop.has(id))
}

function clearSelection() {
  selected.value = []
  selectedOnly.value = false
}

/** Ids travel in the query string, so the review view caps how many it sends. */
const SELECTED_ONLY_MAX = 800
const selectedOnly = ref(false)
const selectedOnlyDisabled = computed(
  () =>
    !selectedOnly.value &&
    (!selected.value.length || selected.value.length > SELECTED_ONLY_MAX)
)

function reloadAll() {
  return Promise.all([query.reload(), refreshMatching()])
}

watch(selectedOnly, (on) => {
  onlyIds.value = on ? [...selected.value] : []
  void reloadAll()
})

function formatRangeDay(value: DateValue) {
  return $dayjs(value.toDate(getLocalTimeZone())).format('YYYY-MM-DD')
}

const dateRangeLabel = computed(() => {
  const start = dateRange.value.start as DateValue | undefined
  const end = dateRange.value.end as DateValue | undefined
  if (!start) return 'Updated: any time'
  if (!end) return formatRangeDay(start)
  return `${formatRangeDay(start)} / ${formatRangeDay(end)}`
})

function clearDateRange() {
  dateRange.value = { start: undefined, end: undefined }
}

/** Filters narrow the list, not the selection, so say what stayed picked. */
function notifyKeptSelection() {
  if (!selected.value.length || selectedOnly.value) return
  toast.add({
    title: 'Selection unchanged',
    description: `Filters only change what is listed. ${selected.value.length} key(s) stay selected — use “Selected only” to review them.`,
    color: 'neutral',
  })
}

const searchDebounced = useDebounceFn(() => reloadAll(), 300)
const notifyDebounced = useDebounceFn(notifyKeptSelection, 1200)

watch(q, () => {
  void searchDebounced()
  void notifyDebounced()
})
watch(
  () => [
    dateRange.value.start,
    dateRange.value.end,
  ],
  () => {
    void reloadAll()
    void notifyDebounced()
  }
)
watch(releaseFilter, () => reloadAll())
watch(pageSize, () => query.reload())
watch(page, () => query.load())

onMounted(() => reloadAll())
</script>

<template>
  <div class="flex flex-col gap-3">
    <div class="flex flex-wrap items-center gap-2">
      <UInput
        v-model="q"
        class="w-56"
        size="sm"
        icon="i-lucide:search"
        placeholder="Search key or text"
      />
      <UPopover>
        <UButton
          size="sm"
          color="neutral"
          variant="outline"
          icon="i-lucide:calendar"
          :label="dateRangeLabel"
        />
        <template #content>
          <div class="p-2 flex flex-col gap-2">
            <UCalendar
              v-model="dateRange"
              range
              :number-of-months="2"
              :is-date-unavailable="
                (date: DateValue) =>
                  date.compare(today(getLocalTimeZone())) > 0
              "
            />
            <UButton
              block
              size="xs"
              color="neutral"
              variant="ghost"
              label="Clear"
              :disabled="!hasDateRange"
              @click="clearDateRange"
            />
          </div>
        </template>
      </UPopover>
      <span class="ml-auto text-xs text-muted">
        {{ total }} published key(s) listed
      </span>
    </div>

    <div
      class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2"
    >
      <UIcon name="i-lucide:list-checks" class="text-primary" size="18" />
      <span class="text-sm">
        <span class="text-base font-semibold text-primary">{{ selected.length }}</span>
        / {{ scopeTotal }} selected
        <span class="text-muted">in “{{ scopeLabel }}”</span>
      </span>
      <span v-if="pageHint === 'page'" class="text-xs flex items-center gap-1">
        <span class="text-muted">
          · All {{ rows.length }} on this page selected.
        </span>
        <UButton
          size="xs"
          variant="link"
          class="px-0"
          :label="`Select all ${matchingIds.length} matching filters`"
          @click="selectAllMatching"
        />
      </span>
      <span v-else-if="pageHint === 'matching'" class="text-xs flex items-center gap-1">
        <span class="text-muted">
          · All {{ matchingIds.length }} matching filters selected.
        </span>
        <UButton
          size="xs"
          variant="link"
          class="px-0"
          label="Deselect them"
          @click="deselectAllMatching"
        />
      </span>
      <div class="ml-auto flex items-center gap-2">
        <UTooltip
          :text="
            selected.length > SELECTED_ONLY_MAX
              ? `Available up to ${SELECTED_ONLY_MAX} selected keys`
              : 'List only the keys you selected'
          "
        >
          <USwitch
            v-model="selectedOnly"
            size="sm"
            label="Selected only"
            :disabled="selectedOnlyDisabled"
            :ui="{ label: 'text-xs whitespace-nowrap' }"
          />
        </UTooltip>
        <UButton
          v-if="selected.length !== scopeTotal"
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-lucide:rotate-ccw"
          label="Reset to all"
          @click="emit('selectScope')"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-lucide:x"
          label="Clear"
          :disabled="!selected.length"
          @click="clearSelection"
        />
      </div>
    </div>

    <!-- Vertical scrolling only: cells are capped so nothing overflows
         sideways, otherwise the x-scrollbar hides at the bottom of the rows. -->
    <div class="rounded-lg border border-default overflow-y-auto max-h-80">
      <UTable
        sticky="header"
        class="w-full"
        :data="rows"
        :columns="columns"
        :loading="loading"
        :get-row-id="(row: II18nKeyRow) => String(row.id)"
        :ui="{ th: 'bg-default', td: 'align-middle bg-default' }"
      >
        <template #select-header>
          <UDropdownMenu :items="headerMenuItems">
            <UButton
              size="xs"
              :color="headerChecked ? 'primary' : 'neutral'"
              variant="soft"
              :icon="headerIcon"
              trailing-icon="i-lucide:chevron-down"
              aria-label="Selection options"
              :ui="{ base: 'gap-0.5 px-1' }"
            />
          </UDropdownMenu>
        </template>
        <template #select-cell="{ row }">
          <UCheckbox
            :model-value="isSelected(row.original)"
            @update:model-value="setSelected(row.original, $event)"
          />
        </template>
        <template #key-cell="{ row }">
          <code
            class="block max-w-56 truncate text-xs font-mono"
            :title="row.original.key"
          >
            {{ formatI18nKeyDisplay(row.original.key) }}
          </code>
        </template>
        <template #sourceText-header>
          <div class="flex items-center gap-1">
            <UIcon v-if="sourceItem" :name="sourceItem.icon" size="14" />
            <span>{{ sourceItem?.short || 'Source' }}</span>
          </div>
        </template>
        <template #sourceText-cell="{ row }">
          <p
            class="max-w-64 truncate text-sm text-muted"
            :title="sourceText(row.original)"
          >
            {{ sourceText(row.original) || '—' }}
          </p>
        </template>
        <template #status-cell="{ row }">
          <I18nKeyStatusBadge
            :locales="row.original.locales"
            size="md"
            draft-color="neutral"
          />
        </template>
        <template #tags-cell="{ row }">
          <span class="text-sm text-muted">{{ row.original.tagCount }}</span>
        </template>
        <template #updatedAt-cell="{ row }">
          <span class="text-xs text-muted">
            {{ $dayjs(row.original.updatedAt).format('YYYY-MM-DD HH:mm') }}
          </span>
        </template>
        <template #empty>
          <div class="py-8 text-center text-sm text-muted">
            No keys match these filters.
          </div>
        </template>
      </UTable>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <p class="text-xs text-muted">
        Only fully published keys are listed. Draft and edited keys must be
        published before they can be exported.
      </p>
      <USelect
        v-model="pageSize"
        class="ml-auto w-28"
        size="xs"
        value-key="value"
        :items="pageSizeItems"
      />
      <UPagination
        v-model:page="page"
        size="xs"
        :items-per-page="pageSize"
        :total="total"
      />
    </div>
  </div>
</template>
