<script setup lang="ts">
import { DEFAULT_LOCALE_FALLBACK, I18nKeyStatusFilter } from '#shared/constants'
import { parseLocales } from '#shared/utils/locale'
import { exportBundleName } from '#shared/utils/file'
import {
  releaseFilterLabel,
  releaseNameForExport,
  type ReleaseFilterValue,
} from '#shared/utils/release'
import { TaskState } from '~/libs/task-queue/types'
import { useDebounceFn } from '@vueuse/core'

/*
 * Two independent axes: keys decide the rows, and screenshots follow the keys.
 * Pages never narrow the key list.
 */

const { $dayjs } = useNuxtApp()
const projectStore = useProjectStore()
const router = useRouter()

const emit = defineEmits<{
  close: [boolean]
}>()

const projectId = computed(() => projectStore.curProject.id)

/** Column set and order follow the project, same as the Translations table. */
const projectLocales = computed(() =>
  parseLocales(projectStore.curProject?.settings?.locales)
)
const fallbackLocale = computed(
  () =>
    projectStore.curProject?.settings?.localeFallback ||
    DEFAULT_LOCALE_FALLBACK
)

const state = reactive({
  releaseFilter: projectStore.curReleaseFilter as ReleaseFilterValue,
  selectedKeyIds: [] as number[],
  selectedLocales: [...projectLocales.value],
  includeFallbackLocale: true,
  fileFormat: ['xlsx'] as ('xlsx' | 'json')[],
  /** Unchecked screenshots; kept as exclusions so re-deriving pages keeps them off. */
  excludedPageIds: [] as string[],
})

const releaseItems = computed(() => [
  { label: 'All releases', value: 'all' as ReleaseFilterValue },
  { label: 'Unassigned', value: 'unassigned' as ReleaseFilterValue },
  ...(projectStore.curReleases ?? []).map((release) => ({
    label: release.name,
    value: Number(release.id) as ReleaseFilterValue,
  })),
])

const releaseLabel = computed(() =>
  releaseFilterLabel(state.releaseFilter, projectStore.curReleases)
)

const scopeTotal = ref(0)
const unpublishedCount = ref(0)
const scopeLoading = ref(false)
const customizing = ref(false)

function releaseQuery(): Record<string, string> {
  const filter = state.releaseFilter
  if (filter === 'unassigned') return { unassigned: '1' }
  if (typeof filter === 'number') return { releaseId: String(filter) }
  return {}
}

async function scopeIds(exportable: boolean) {
  const res = await useApi<{ ids: number[] }>(
    `/api/projects/${projectId.value}/i18n-keys`,
    {
      query: {
        idsOnly: '1',
        // Fully published only: a pending edit or a draft is not ready to hand off.
        ...(exportable
          ? { exportable: '1', status: I18nKeyStatusFilter.PUBLISHED }
          : {}),
        ...releaseQuery(),
      },
    }
  )
  return res?.ids ?? []
}

/** The default pick: every fully published key in the release. */
async function selectScope() {
  if (!validID(projectId.value)) return
  scopeLoading.value = true
  try {
    const [exportable, all] = await Promise.all([
      scopeIds(true),
      scopeIds(false),
    ])
    state.selectedKeyIds = exportable
    scopeTotal.value = exportable.length
    unpublishedCount.value = all.length - exportable.length
  } finally {
    scopeLoading.value = false
  }
}

const customized = computed(
  () => state.selectedKeyIds.length !== scopeTotal.value
)

watch(
  () => state.releaseFilter,
  () => selectScope()
)

onMounted(() => selectScope())

function openTranslations() {
  emit('close', false)
  void router.push('/translations')
}

function toggleLocale(code: string) {
  const index = state.selectedLocales.indexOf(code)
  if (index > -1) state.selectedLocales.splice(index, 1)
  else state.selectedLocales.push(code)
}

/** Locale columns as the server will build them. */
const localeColumns = computed(() => {
  const picked = projectLocales.value.filter((code) =>
    state.selectedLocales.includes(code)
  )
  if (
    state.includeFallbackLocale &&
    fallbackLocale.value &&
    !picked.includes(fallbackLocale.value)
  ) {
    return [fallbackLocale.value, ...picked]
  }
  return picked
})

const fileItems = [
  {
    label: 'XLSX',
    value: 'xlsx',
    icon: 'i-vscode-icons:file-type-excel',
    hint: 'One row per tag, plus one annotated screenshot per page',
  },
  {
    label: 'JSON',
    value: 'json',
    icon: 'i-vscode-icons:file-type-json',
    hint: 'Flat { key: text } per locale, no screenshots',
  },
] as const

function toggleFileFormat(val: 'xlsx' | 'json') {
  const index = state.fileFormat.indexOf(val)
  if (index > -1) state.fileFormat.splice(index, 1)
  else state.fileFormat.push(val)
}

const wantsXlsx = computed(() => state.fileFormat.includes('xlsx'))

type CandidatePage = {
  id: number
  name: string
  updatedAt: string
  tagCount: number
}

const candidatePages = ref<CandidatePage[]>([])
const pagesLoading = ref(false)

async function loadPages() {
  if (!validID(projectId.value) || !state.selectedKeyIds.length) {
    candidatePages.value = []
    return
  }
  pagesLoading.value = true
  try {
    candidatePages.value =
      (await useApi<CandidatePage[]>(
        `/api/projects/${projectId.value}/export/pages`,
        { method: 'POST', body: { keyIds: state.selectedKeyIds } }
      )) ?? []
  } finally {
    pagesLoading.value = false
  }
}

const selectedPages = computed<string[]>({
  get: () =>
    candidatePages.value
      .map((page) => String(page.id))
      .filter((id) => !state.excludedPageIds.includes(id)),
  set: (ids) => {
    state.excludedPageIds = candidatePages.value
      .map((page) => String(page.id))
      .filter((id) => !ids.includes(id))
  },
})

const allPagesChecked = computed<boolean | 'indeterminate'>({
  get: () => {
    const n = selectedPages.value.length
    if (!n) return false
    return n === candidatePages.value.length ? true : 'indeterminate'
  },
  set: (on) => {
    selectedPages.value = on
      ? candidatePages.value.map((page) => String(page.id))
      : []
  },
})

const pageItems = computed(() =>
  candidatePages.value.map((page) => ({
    label: page.name,
    value: String(page.id),
    description: `${page.tagCount} tag(s) · updated ${$dayjs(page.updatedAt).format('YYYY-MM-DD')}`,
  }))
)

type ExportSummary = {
  keys: number
  rows: number
  tags: number
  pages: number
  locales: string[]
  keysWithoutTag: number
  skipped: Record<string, number>
}

const summary = ref<ExportSummary | null>(null)
const summaryLoading = ref(false)

function selectionBody() {
  return {
    pages: wantsXlsx.value ? selectedPages.value : [],
    keyIds: state.selectedKeyIds,
    locales: state.selectedLocales,
    includeFallbackLocale: state.includeFallbackLocale,
  }
}

async function loadSummary() {
  if (!validID(projectId.value) || !state.selectedKeyIds.length) {
    summary.value = null
    return
  }
  summaryLoading.value = true
  try {
    summary.value =
      (await useApi<ExportSummary>(
        `/api/projects/${projectId.value}/export/summary`,
        { method: 'POST', body: selectionBody() }
      )) ?? null
  } finally {
    summaryLoading.value = false
  }
}

const pagesDebounced = useDebounceFn(loadPages, 300)
const summaryDebounced = useDebounceFn(loadSummary, 300)

watch(
  () => state.selectedKeyIds,
  () => {
    void pagesDebounced()
    void summaryDebounced()
  }
)
watch(
  () => [
    state.selectedLocales.length,
    state.includeFallbackLocale,
    selectedPages.value.length,
    wantsXlsx.value,
  ],
  () => summaryDebounced()
)

const steps = [
  { title: 'Scope', icon: 'i-lucide:tag', slot: 'scope' },
  { title: 'Output', icon: 'i-lucide:file-output', slot: 'output' },
  { title: 'Export', icon: 'i-lucide:hard-drive-download', slot: 'export' },
]

const curStep = ref(0)
const stepper = useTemplateRef<any>('stepper')
const exporter = useProjectExport()

const exportFileName = computed(
  () =>
    `${exportBundleName({
      projectName: projectStore.curProject.name,
      releaseName: releaseNameForExport(
        state.releaseFilter,
        projectStore.curReleases
      ),
    })}.zip`
)

const exportTasks = ref<
  Array<{ id: string; name?: string; description?: string; state: TaskState }>
>([])

const exportState = ref<'idle' | 'exporting' | 'exported'>('idle')

function onExportClick() {
  exportState.value = 'exporting'
  const queue = exporter.exportProject(
    { ...selectionBody(), fileFormat: state.fileFormat },
    state.releaseFilter
  )
  exportTasks.value =
    queue?.tasks.map((t) => ({
      id: t.options.id,
      name: t.options.name,
      description: t.options.description,
      state: t.options.state,
    })) || []

  const replaceState = (e: any) => {
    exportTasks.value = exportTasks.value.map((t) =>
      t.id === e.detail.info.id ? { ...t, state: e.detail.state } : t
    )
  }
  queue?.addEventListener('start', replaceState)
  queue?.addEventListener('success', replaceState)
  queue?.addEventListener('timeout', replaceState)
  queue?.addEventListener('error', replaceState)
  queue?.addEventListener('end', () => {
    exportState.value = 'exported'
  })
  queue?.start()
}

const showPrevButton = computed(
  () => exportState.value === 'idle' && stepper?.value?.hasPrev
)
const showNextButton = computed(
  () => exportState.value === 'idle' && stepper?.value?.hasNext
)

const nextDisabled = computed(() => {
  if (curStep.value === 0) {
    return scopeLoading.value || !state.selectedKeyIds.length
  }
  return !state.fileFormat.length || !localeColumns.value.length
})

const canExport = computed(
  () =>
    // The worker renders screenshots and encodes the sheet; JSON needs neither.
    (!wantsXlsx.value || exporter.ready) &&
    state.selectedKeyIds.length > 0 &&
    localeColumns.value.length > 0 &&
    state.fileFormat.length > 0 &&
    (summary.value ? summary.value.rows > 0 : true)
)
</script>

<template>
  <UModal
    title="Export Project"
    class="min-w-208 max-w-[92vw]"
    :dismissible="exportState !== 'exporting'"
    :ui="{
      close: exportState === 'exporting' ? 'hidden' : '',
      footer: showPrevButton ? 'justify-between gap-4' : 'justify-end gap-4',
    }"
    @update:open="(isOpen: boolean) => !isOpen && emit('close', false)"
  >
    <template #body>
      <UStepper ref="stepper" v-model="curStep" :items="steps" disabled>
        <template #scope>
          <div class="flex flex-col gap-3">
            <div class="flex items-center gap-3">
              <span class="text-sm font-medium">Release</span>
              <USelect
                v-model="state.releaseFilter"
                class="w-64"
                value-key="value"
                :items="releaseItems"
              />
            </div>

            <div class="rounded-lg border border-default p-3 flex flex-col gap-1">
              <p v-if="scopeLoading" class="text-sm text-muted">
                Counting keys…
              </p>
              <template v-else>
                <p class="text-sm">
                  <template v-if="customized">
                    <span class="font-semibold">{{ state.selectedKeyIds.length }}</span>
                    of {{ scopeTotal }} published key(s) in “{{ releaseLabel }}”
                    selected
                  </template>
                  <template v-else>
                    <span class="font-semibold">{{ scopeTotal }}</span>
                    published key(s) in “{{ releaseLabel }}” will be exported
                  </template>
                </p>
                <p
                  v-if="unpublishedCount"
                  class="text-xs text-warning flex items-center gap-1"
                >
                  {{ unpublishedCount }} draft or edited key(s) are left out —
                  publish them first to include them.
                  <UButton
                    size="xs"
                    variant="link"
                    color="warning"
                    label="Open Translations"
                    trailing-icon="i-lucide:arrow-right"
                    @click="openTranslations"
                  />
                </p>
                <p v-if="!scopeTotal" class="text-xs text-muted">
                  Nothing in this release is published yet.
                </p>
              </template>
            </div>

            <UCollapsible v-model:open="customizing" :disabled="!scopeTotal">
              <UButton
                size="sm"
                color="neutral"
                variant="ghost"
                :icon="customizing ? 'i-lucide:chevron-down' : 'i-lucide:chevron-right'"
                :label="customized ? 'Customize keys (customized)' : 'Customize keys'"
              />
              <template #content>
                <div class="pt-2">
                  <I18nKeyPickerTable
                    v-model="state.selectedKeyIds"
                    :project-id="projectId"
                    :release-filter="state.releaseFilter"
                    :scope-total="scopeTotal"
                    :scope-label="releaseLabel"
                    @select-scope="selectScope"
                  />
                </div>
              </template>
            </UCollapsible>
          </div>
        </template>

        <template #output>
          <div class="flex flex-col gap-4">
            <div class="flex items-center gap-4">
              <span class="w-28 shrink-0 text-sm font-medium">Format</span>
              <UTooltip
                v-for="item in fileItems"
                :key="item.value"
                :text="item.hint"
              >
                <button
                  type="button"
                  :class="[
                    'flex items-center gap-2 rounded border px-3 py-2 text-sm',
                    state.fileFormat.includes(item.value)
                      ? 'border-primary'
                      : 'border-default grayscale opacity-60',
                  ]"
                  @click="toggleFileFormat(item.value)"
                >
                  <UIcon size="24" :name="item.icon" />
                  {{ item.label }}
                </button>
              </UTooltip>
            </div>

            <div class="flex items-start gap-4">
              <span class="w-28 shrink-0 pt-1 text-sm font-medium">Locales</span>
              <div class="flex flex-col gap-2">
                <div class="flex flex-wrap items-center gap-1.5">
                  <button
                    v-for="code in projectLocales"
                    :key="code"
                    type="button"
                    :class="[
                      'rounded transition-opacity',
                      state.selectedLocales.includes(code)
                        ? 'ring-1 ring-primary'
                        : 'opacity-40',
                    ]"
                    @click="toggleLocale(code)"
                  >
                    <LocaleBadge :locale="code" />
                  </button>
                </div>
                <UCheckbox
                  v-model="state.includeFallbackLocale"
                  :label="`Always include source (${fallbackLocale})`"
                  :ui="{ label: 'text-xs' }"
                />
              </div>
            </div>

            <div v-if="wantsXlsx" class="flex items-start gap-4">
              <span class="w-28 shrink-0 pt-1 text-sm font-medium">
                Screenshots
              </span>
              <div class="flex grow flex-col gap-2">
                <p class="text-xs text-muted">
                  Pages where the selected keys are tagged. Unchecking a page
                  only drops its image; its keys still export, with an empty
                  pic.
                </p>
                <p v-if="pagesLoading" class="text-sm text-muted">
                  Finding pages…
                </p>
                <p v-else-if="!candidatePages.length" class="text-sm text-muted">
                  None of the selected keys are tagged on a screenshot.
                </p>
                <template v-else>
                  <UCheckbox
                    v-model="allPagesChecked"
                    :label="`${selectedPages.length} of ${candidatePages.length} page(s)`"
                  />
                  <div class="max-h-64 overflow-auto">
                    <UCheckboxGroup
                      v-model="selectedPages"
                      :items="pageItems"
                      variant="card"
                    />
                  </div>
                </template>
              </div>
            </div>
          </div>
        </template>

        <template #export>
          <div class="flex flex-col gap-3 py-2.5 px-10">
            <p class="text-sm">
              <span class="text-muted">File name: </span>
              <span class="font-medium">{{ exportFileName }}</span>
            </p>
            <div
              v-if="exportState === 'idle'"
              class="rounded-lg border border-default px-3 py-2 text-sm flex flex-col gap-1"
            >
              <template v-if="summary">
                <p>
                  <span class="font-medium">{{ summary.keys }}</span> key(s) ·
                  {{ summary.locales.length }} locale(s):
                  {{ summary.locales.join(', ') }}
                </p>
                <p v-if="wantsXlsx">
                  XLSX: {{ summary.rows }} row(s), {{ summary.pages }}
                  screenshot(s) with {{ summary.tags }} tag(s)
                  <span v-if="summary.keysWithoutTag" class="text-muted">
                    · {{ summary.keysWithoutTag }} key(s) without a screenshot
                  </span>
                </p>
                <p v-if="state.fileFormat.includes('json')">
                  JSON: one file per locale
                </p>
              </template>
              <p v-else class="text-muted">
                {{ summaryLoading ? 'Checking selection…' : '—' }}
              </p>
            </div>
            <div
              v-for="task in exportTasks"
              :key="task.id"
              class="flex items-center gap-4"
            >
              <UIcon
                v-if="task.state === TaskState.Pending"
                name="i-eos-icons:three-dots-loading"
                size="20"
              />
              <UIcon
                v-else-if="task.state === TaskState.Running"
                class="text-green-400"
                name="i-eos-icons:bubble-loading"
                size="20"
              />
              <UIcon
                v-else-if="task.state === TaskState.Timeout"
                class="text-yellow-400"
                name="i-lucide:clock"
                size="20"
              />
              <UIcon
                v-else-if="task.state === TaskState.Error"
                class="text-red-400"
                name="i-lucide:x"
                size="20"
              />
              <UIcon
                v-else-if="task.state === TaskState.Success"
                class="text-green-400"
                name="i-lucide:check"
                size="20"
              />
              <div class="flex flex-col gap-1 grow">
                <p class="font-bold">Task: {{ task.name }}</p>
                <p class="text-xs color-secondary">
                  <span v-if="task.state === TaskState.Pending">Pending...</span>
                  <span v-else-if="task.state === TaskState.Running">
                    {{ task.description }}
                  </span>
                  <span
                    v-else-if="task.state === TaskState.Timeout"
                    class="text-yellow-500"
                  >
                    Timeout
                  </span>
                  <span
                    v-else-if="task.state === TaskState.Error"
                    class="text-red-500"
                  >
                    Error
                  </span>
                  <span
                    v-else-if="task.state === TaskState.Success"
                    class="text-green-500"
                  >
                    Success
                  </span>
                </p>
              </div>
            </div>
          </div>
        </template>
      </UStepper>
    </template>
    <template #footer>
      <UButton
        v-if="showPrevButton"
        color="neutral"
        variant="ghost"
        label="Back"
        icon="i-lucide:arrow-left"
        @click="() => stepper?.prev()"
      />
      <UButton
        v-if="showNextButton"
        color="primary"
        label="Next"
        trailing-icon="i-lucide:arrow-right"
        :disabled="nextDisabled"
        @click="() => stepper?.next()"
      />
      <UButton
        v-else-if="exportState === 'idle'"
        color="primary"
        label="Export"
        icon="i-lucide:hard-drive-download"
        :disabled="!canExport"
        @click="onExportClick"
      />
      <UButton
        v-else-if="exportState === 'exported'"
        color="primary"
        label="Done"
        icon="i-lucide:check"
        @click="emit('close', false)"
      />
    </template>
  </UModal>
</template>
