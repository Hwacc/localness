<script setup lang="tsx">
import type { DropdownMenuItem } from '@nuxt/ui'
import {
  DEFAULT_LOCALE_FALLBACK,
  I18nKeyStatusFilter,
} from '#shared/constants'
import { formatI18nKeyDisplay, parseLocales } from '#shared/utils'
import { localeCoverageState } from '#shared/utils/coverage'
import { resolveProjectLink } from '#shared/utils/project-link'
import type { TranslationsKeyDetail } from '#components'
import {
  AlertModal,
  I18nKeyModal,
  TransferKeysModal,
} from '#components'
import { useDebounceFn, watchIgnorable } from '@vueuse/core'
import {
  getLocalTimeZone,
  parseDate,
  today,
  type DateValue,
} from '@internationalized/date'

definePageMeta({
  middleware: ['protected'],
  ssr: false,
})

const { $dayjs } = useNuxtApp()
const route = useRoute()
const projectStore = useProjectStore()
const pageStore = usePageStore()
const { curProject, curReleases, curReleaseFilter, curNamespaces } =
  storeToRefs(projectStore)
const { openSettings } = useProjectActions()

/*
 * A Consistency "Find" deep link may widen this visit (`?scope=all`) without
 * touching the workspace preference. Deliberately page-local: the editor feeds
 * its sider from a store-level override, but a Find landing here must not
 * widen the editor after navigating away — each page owns its own widening.
 */
const deepLinkScopeAll = ref(route.query.scope === 'all')
const listReleaseFilter = computed(() =>
  deepLinkScopeAll.value ? ('all' as const) : curReleaseFilter.value
)
const { loggedIn } = useUserSession()
const toast = useToast()
const router = useRouter()

const localeCodes = computed(() =>
  parseLocales(curProject.value.settings?.locales),
)

/** The language a key's original text lives in; that cell *is* the original text. */
const sourceLocale = computed(
  () =>
    curProject.value.settings?.localeFallback || DEFAULT_LOCALE_FALLBACK
)

/** Page-local and remembered per project with the other list filters. */
const namespaceFilter = ref<NamespaceFilterValue>('all')

/**
 * The shared query owns the request — filters, paging, rows. What stays here is
 * everything particular to this page: remembering the filters per project,
 * clearing the selection on a load, and the dialogs a row action opens.
 */
const query = useI18nKeyQuery({
  projectId: computed(() => curProject.value.id),
  releaseFilter: listReleaseFilter,
  namespaceFilter,
  limit: 50,
  // Every key, placeholders included: the rail's Unnamed group sorts them out.
  includeDraftKeys: true,
})

const { q, dateRange, page, total, rows, loading, loadCount, limit } = query

const releaseFilterLabel = computed(() => {
  const value = curReleaseFilter.value
  if (value === 'all') return 'All releases'
  if (value === 'unassigned') return 'Unassigned'
  return curReleases.value.find((release) => release.id === value)?.name ?? 'your filter'
})
const statusFilter = query.status
const hasDateRange = query.hasDateRange

const publishing = ref(false)
const rowSelection = ref<Record<string, boolean>>({})

/** The calendar writes its own `DateValue` into the query's untyped range. */
function asDate(value: unknown) {
  return (value ?? undefined) as DateValue | undefined
}

function formatRangeDay(value: DateValue) {
  return $dayjs(value.toDate(getLocalTimeZone())).format('YYYY-MM-DD')
}

const dateRangeLabel = computed(() => {
  const start = asDate(dateRange.value.start)
  const end = asDate(dateRange.value.end)
  if (!start) return 'Updated: any time'
  if (!end) return formatRangeDay(start)
  return `${formatRangeDay(start)} / ${formatRangeDay(end)}`
})

function clearDateRange() {
  dateRange.value = { start: undefined, end: undefined }
}

const statusItems = [
  { label: 'All statuses', value: I18nKeyStatusFilter.ALL },
  { label: 'Draft', value: I18nKeyStatusFilter.DRAFT },
  { label: 'Edited', value: I18nKeyStatusFilter.EDITED },
  { label: 'Published', value: I18nKeyStatusFilter.PUBLISHED },
  { label: 'Outdated', value: I18nKeyStatusFilter.OUTDATED },
]

/**
 * Selected rows split by status. Delete needs a never-published key; publish
 * and unpublish apply to whatever has something to change.
 */
const selectedRows = computed<II18nKeyRow[]>(() =>
  rows.value.filter((r) => rowSelection.value[String(r.id)]),
)
const selectedDraftIds = computed<number[]>(() =>
  selectedRows.value
    .filter((r) => !hasPublishedLocale(r.locales))
    .map((r) => Number(r.id)),
)
/** Selected keys the endpoint would actually change; the rest report zero. */
const selectedPublishableIds = computed<number[]>(() =>
  selectedRows.value
    .filter((r) => hasUnpublishedDraft(r.locales))
    .map((r) => Number(r.id)),
)
const selectedPublishedIds = computed<number[]>(() =>
  selectedRows.value
    .filter((r) => hasPublishedLocale(r.locales))
    .map((r) => Number(r.id)),
)

/** Outdated cells among the selected keys: what the bulk confirm action clears. */
const selectedOutdatedCells = computed(() =>
  selectedRows.value
    .map((row) => ({
      id: Number(row.id),
      locales: localeCodes.value.filter(
        (code) =>
          code !== sourceLocale.value &&
          localeCoverageState(row, code, sourceLocale.value) === 'outdated'
      ),
    }))
    .filter((entry) => entry.locales.length > 0)
)
const selectedOutdatedSummary = computed(() => {
  const entries = selectedOutdatedCells.value
  const languages = new Set(entries.flatMap((entry) => entry.locales))
  return {
    keys: entries.length,
    languages: languages.size,
    cells: entries.reduce((sum, entry) => sum + entry.locales.length, 0),
  }
})
const confirmingOutdated = ref(false)

const { status: aiStatus, refresh: refreshAiStatus } = useAiTranslateStatus(
  computed(() => curProject.value.id),
  computed(() => curProject.value.settings?.aiTranslate),
)
/** A selection wins; otherwise the page the list is showing. */
const aiKeyIds = computed(() =>
  (selectedRows.value.length ? selectedRows.value : rows.value).map((r) =>
    Number(r.id),
  ),
)
const aiScopeLabel = computed(() =>
  selectedRows.value.length
    ? `${selectedRows.value.length} selected key(s)`
    : `${rows.value.length} key(s) on this page`,
)

async function onAiApplied() {
  await Promise.all([loadKeys(), refreshAiStatus()])
}

const overlay = useOverlay()
const createModal = overlay.create(I18nKeyModal)
const deleteModal = overlay.create(AlertModal)
const unpublishModal = overlay.create(AlertModal)
const confirmValidModal = overlay.create(AlertModal)
const transferModal = overlay.create(TransferKeysModal)

function openCreate() {
  if (!validID(curProject.value.id)) return
  createModal.open({
    locales: localeCodes.value,
    projectId: curProject.value.id,
    onSaved: () => loadKeys(),
  })
}

/*
 * The key the inspector shows. Focus is not selection: clicking a row reads it,
 * the checkbox picks it for a bulk action. Seeded from `?key=` so a refresh, a
 * shared link or a Consistency jump lands on the same key.
 */
const focusedId = ref<ID | null>(
  typeof route.query.key === 'string' && route.query.key
    ? route.query.key
    : null,
)
const detail =
  useTemplateRef<InstanceType<typeof TranslationsKeyDetail>>('detail')

/** In the loaded page, found by id: a reload replaces the row object it was focused with. */
const listRow = computed(
  () =>
    rows.value.find((r) => String(r.id) === String(focusedId.value)) ?? null,
)

/**
 * Saving moves a key to the top of an updated-at list, so a reload can push the
 * key the user is working on off its page. The inspector keeps it rather than
 * jumping to whatever now sits first; `heldRow` is that key, kept fresh by a
 * single-key read.
 */
const heldRow = ref<II18nKeyRow | null>(null)
const heldTick = ref(0)
watch(listRow, (row) => {
  if (row) heldRow.value = row
}, { flush: 'sync' })

const focusedRow = computed(
  () =>
    listRow.value ??
    (String(heldRow.value?.id) === String(focusedId.value)
      ? heldRow.value
      : null),
)

/** The inspected key is not in the list that is on screen. */
const offPage = computed(() => !listRow.value && Boolean(focusedRow.value))

/**
 * Set by a filter change. Holding the key only makes sense after a save pushed
 * it off its page — "Show in list" brings it back there. A key the new filter
 * leaves out cannot be shown, so focus moves to the first row instead.
 */
let refocusOnLoad = false
function reloadForFilter(load: () => Promise<unknown>) {
  refocusOnLoad = true
  page.value = 1
  load()
}

/** A focused key that no longer exists falls back to the first one. */
watch(loadCount, async () => {
  const refocus = refocusOnLoad
  refocusOnLoad = false
  const id = focusedId.value
  if (id == null) {
    focusedId.value = rows.value[0]?.id ?? null
    return
  }
  if (listRow.value) return
  if (refocus) {
    heldRow.value = null
    focusedId.value = rows.value[0]?.id ?? null
    return
  }
  const [row] = await query.fetchByIds([id])
  // The user may have moved on while the read was in flight.
  if (String(focusedId.value) !== String(id)) return
  if (row) {
    heldRow.value = row
    heldTick.value += 1
  } else {
    heldRow.value = null
    focusedId.value = rows.value[0]?.id ?? null
  }
})

watch(focusedId, (id) => {
  const key = id == null ? undefined : String(id)
  if (route.query.key === key) return
  router.replace({ query: { ...route.query, key } })
})

/**
 * The inspector saves without being awaited, and publishing copies whatever
 * draft the server holds, so every in-flight write lands first.
 */
async function flushPendingWrites() {
  await detail.value?.flushPendingSaves()
}

function moveFocus(delta: -1 | 1) {
  const index = rows.value.findIndex(
    (r) => String(r.id) === String(focusedId.value),
  )
  const next = rows.value[Math.min(Math.max(index + delta, 0), rows.value.length - 1)]
  if (next) focusedId.value = next.id
}

function toggleFocusedSelection() {
  const id = focusedRow.value?.id
  if (id == null) return
  const key = String(id)
  const rest = Object.fromEntries(
    Object.entries(rowSelection.value).filter(([k]) => k !== key),
  )
  rowSelection.value = rowSelection.value[key] ? rest : { ...rest, [key]: true }
}

/** The Consistency review keys: ↑ ↓ move, ← → turn the page, a letter acts. Typing is never taken. */
function onKeydown(event: KeyboardEvent) {
  if (event.metaKey || event.ctrlKey || event.altKey) return
  const target = event.target as HTMLElement | null
  if (
    target &&
    (target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' ||
      target.isContentEditable)
  ) {
    return
  }
  // A dialog or a drawer over the page owns the keyboard.
  if (document.querySelector('[role="dialog"]')) return
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    moveFocus(event.key === 'ArrowDown' ? 1 : -1)
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault()
    movePage(event.key === 'ArrowRight' ? 1 : -1)
  } else if (event.key === 'x') {
    event.preventDefault()
    toggleFocusedSelection()
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => window.removeEventListener('keydown', onKeydown))

function openUnpublish(row: II18nKeyRow) {
  if (!hasPublishedLocale(row.locales) || !validID(curProject.value.id)) return
  unpublishModal.open({
    mode: 'warning',
    title: 'Unpublish',
    message: `Unpublish “${formatI18nKeyDisplay(row.key)}”? Its published text is withdrawn from export and delivery until you publish again; drafts stay.`,
    okText: 'Unpublish',
    onOk: async (_mode, { close }) => {
      unpublishModal.patch({ loading: true })
      try {
        await unpublishKeys([Number(row.id)])
        close()
      } finally {
        unpublishModal.patch({ loading: false })
      }
    },
  })
}

const bulkReleaseId = ref<number | undefined>(undefined)
const bulkReleasing = ref(false)

const bulkReleaseItems = computed(() =>
  curReleases.value.map((release) => ({
    label: release.name,
    value: Number(release.id),
  })),
)

// Defaults to the release being viewed, so tagging the obvious one is one click.
watch(
  () => curReleaseFilter.value,
  (value) => {
    bulkReleaseId.value = defaultReleaseIdForFilter(value)
  },
  { immediate: true },
)

/**
 * Ignores draft-vs-published: a label sits beside the copy, not on one side of
 * it, so one call covers the whole selection.
 */
async function setBulkRelease(mode: 'add' | 'remove') {
  const releaseId = bulkReleaseId.value
  if (!releaseId || !validID(curProject.value.id)) return
  const ids = selectedRows.value.map((row) => Number(row.id))
  if (!ids.length) return
  bulkReleasing.value = true
  try {
    await useApi(`/api/projects/${curProject.value.id}/release-membership`, {
      method: 'POST',
      body: { releaseId, kind: 'key', ids, mode },
    })
    toast.add({
      title: mode === 'add' ? 'Added to release' : 'Removed from release',
      color: 'success',
      icon: 'i-lucide:check',
    })
    rowSelection.value = {}
    await loadKeys()
  } finally {
    bulkReleasing.value = false
  }
}

/** Everything but the primary action, so the bar carries four controls instead of seven. */
const bulkMenuItems = computed<DropdownMenuItem[][]>(() => [
  [
    {
      label: 'Include in Git sync',
      icon: 'i-lucide:git-branch',
      disabled:
        !selectedRows.value.length ||
        gitSyncBulkPending.value ||
        bulkGitSyncState.value === 'on',
      onSelect: () => setBulkGitSync(true),
    },
    {
      label: 'Exclude from Git sync',
      icon: 'i-lucide:git-branch',
      disabled:
        !selectedRows.value.length ||
        gitSyncBulkPending.value ||
        bulkGitSyncState.value === 'off',
      onSelect: () => setBulkGitSync(false),
    },
  ],
  [
    {
      label: selectedRows.value.length
        ? `Copy ${selectedRows.value.length} to another project`
        : 'Copy to another project',
      icon: 'i-lucide:copy',
      disabled: !canTransfer.value || transferring.value,
      onSelect: () => openTransfer('copy'),
    },
    {
      label: selectedRows.value.length
        ? `Move ${selectedRows.value.length} to another project`
        : 'Move to another project',
      icon: 'i-lucide:folder-output',
      disabled: !canTransfer.value || transferring.value,
      onSelect: () => openTransfer('move'),
    },
  ],
  [
    {
      label: selectedPublishedIds.value.length
        ? `Unpublish ${selectedPublishedIds.value.length}`
        : 'Unpublish',
      icon: 'i-lucide:undo-2',
      disabled: !selectedPublishedIds.value.length || publishing.value,
      onSelect: () => openBulkUnpublish(),
    },
  ],
  [
    {
      label: selectedDraftIds.value.length
        ? `Delete ${selectedDraftIds.value.length} draft`
        : 'Delete draft',
      icon: 'i-lucide:trash-2',
      color: 'error',
      disabled: !selectedDraftIds.value.length,
      onSelect: () => openBulkDelete(),
    },
  ],
])

function openBulkDelete() {
  const targets = selectedRows.value.filter(
    (r) => !hasPublishedLocale(r.locales),
  )
  if (!targets.length) return
  const tagTotal = targets.reduce((sum, r) => sum + (r.tagCount ?? 0), 0)
  const tagHint =
    tagTotal > 0 ? ` This will also delete ${tagTotal} bound tag(s).` : ''
  deleteModal.open({
    mode: 'delete',
    title: 'Delete translations',
    message: `Delete ${targets.length} draft key(s)?${tagHint} Published keys in your selection are skipped.`,
    onOk: async (_mode, { close }) => {
      deleteModal.patch({ loading: true })
      try {
        // No bulk delete endpoint; a partial failure must still report what
        // did land rather than silently rolling the toast into a success.
        const results = await Promise.allSettled(
          targets.map((row) =>
            useApi(`/api/translation/${row.id}`, { method: 'DELETE' }),
          ),
        )
        const failed = results.filter((r) => r.status === 'rejected').length
        const deletedIds = new Set(
          targets
            .filter((_, i) => results[i]!.status === 'fulfilled')
            .map((r) => String(r.id)),
        )
        pageStore.setTags(
          pageStore.tagList.filter((tag) => {
            const boundId = tag.translationID ?? tag.i18nKeyId
            return !deletedIds.has(String(boundId))
          }),
        )
        toast.add({
          title: failed ? 'Partially deleted' : 'Deleted',
          description: `${deletedIds.size} deleted${failed ? `, ${failed} failed` : ''}`,
          color: failed ? 'warning' : 'success',
          icon: failed ? 'i-lucide:triangle-alert' : 'i-lucide:check',
        })
        close()
        rowSelection.value = {}
        await loadKeys()
      } finally {
        deleteModal.patch({ loading: false })
      }
    },
  })
}

function openBulkUnpublish() {
  const ids = selectedPublishedIds.value
  if (!ids.length) return
  unpublishModal.open({
    mode: 'delete',
    title: 'Unpublish',
    message: `Unpublish ${ids.length} key(s)? Their published text is withdrawn from export and delivery until published again; drafts stay.`,
    onOk: async (_mode, { close }) => {
      unpublishModal.patch({ loading: true })
      try {
        await unpublishKeys(ids)
        rowSelection.value = {}
        close()
      } finally {
        unpublishModal.patch({ loading: false })
      }
    },
  })
}

function openBulkConfirmValid() {
  // Freeze the batch: a reload or filter change while the dialog is open must
  // not shrink what the user was told they are confirming.
  const targets = selectedOutdatedCells.value.map((entry) => ({
    id: entry.id,
    locales: [...entry.locales],
  }))
  if (!targets.length) return
  const summary = selectedOutdatedSummary.value
  confirmValidModal.open({
    mode: 'info',
    title: 'Confirm still valid',
    message: `Confirm ${summary.keys} key(s) × ${summary.languages} language(s) (${summary.cells} outdated translation(s)) as still valid? The Outdated marks are cleared; the text is not changed.`,
    okText: 'Confirm',
    onOk: async (_mode, { close }) => {
      confirmingOutdated.value = true
      confirmValidModal.patch({ loading: true })
      try {
        const res = await useApi<{ confirmed: number; skipped: number }>(
          `/api/projects/${curProject.value.id}/confirm-valid`,
          { method: 'POST', body: { keys: targets } }
        )
        if (!res) return
        toast.add({
          title: 'Confirmed still valid',
          description: `${res.confirmed} cleared${res.skipped ? `, ${res.skipped} skipped` : ''}`,
          color: res.confirmed ? 'success' : 'warning',
          icon: res.confirmed ? 'i-lucide:check' : 'i-lucide:circle-alert',
        })
        close()
        rowSelection.value = {}
        await loadKeys()
      } finally {
        confirmingOutdated.value = false
        confirmValidModal.patch({ loading: false })
      }
    },
  })
}

const transferring = ref(false)

/** The row whose Git sync switch is in flight, so only it shows a spinner. */
const gitSyncPending = ref<ID | null>(null)
const gitSyncBulkPending = ref(false)

/**
 * Patches the row in place rather than reloading: `loadKeys` clears the row
 * selection, and toggling sync is exactly the thing you do across several rows
 * in a row.
 */
async function setGitSync(row: II18nKeyRow, enabled: boolean) {
  gitSyncPending.value = row.id
  try {
    await useApi(
      `/api/projects/${curProject.value.id}/i18n-keys/${row.id}/git-sync`,
      { method: 'POST', body: { enabled } }
    )
    row.gitSyncEnabled = enabled
  } finally {
    gitSyncPending.value = null
  }
}

/**
 * What the selection already is, so the no-op half of the pair can be disabled
 * instead of quietly succeeding without changing anything.
 */
const bulkGitSyncState = computed<'on' | 'off' | 'mixed'>(() => {
  const rows = selectedRows.value
  if (!rows.length) return 'mixed'
  const on = rows.filter((row) => row.gitSyncEnabled).length
  if (on === rows.length) return 'on'
  return on === 0 ? 'off' : 'mixed'
})

async function setBulkGitSync(enabled: boolean) {
  const ids = selectedRows.value.map((row) => Number(row.id))
  if (!ids.length) return
  gitSyncBulkPending.value = true
  try {
    await useApi(`/api/projects/${curProject.value.id}/i18n-keys/git-sync`, {
      method: 'POST',
      body: { enabled, keyIds: ids },
    })
    toast.add({
      title: enabled ? 'Included in Git sync' : 'Kept out of Git sync',
      description: `${ids.length} translation(s) updated`,
      color: 'success',
      icon: 'i-lucide:check',
    })
    rowSelection.value = {}
    await loadKeys()
  } finally {
    gitSyncBulkPending.value = false
  }
}

/**
 * Destinations: every project the user can see except this one. `projectStore`
 * only holds projects from Teams they belong to, so this is the client half of
 * the server's 403, not a substitute for it.
 */
const transferableProjects = computed(() =>
  projectStore.projects
    .filter((project) => String(project.id) !== String(curProject.value.id))
    .map((project) => ({ label: project.name, value: Number(project.id) }))
)

/** A copy of a published key lands published, so the confirmation says so. */
const selectionHasPublished = computed(() =>
  selectedRows.value.some((row) => hasPublishedLocale(row.locales))
)

/** Both modes act on the whole selection — drafts and published alike. */
const canTransfer = computed(
  () =>
    Boolean(selectedRows.value.length) &&
    Boolean(transferableProjects.value.length)
)

function openTransfer(mode: 'copy' | 'move') {
  if (!canTransfer.value) return
  // Freeze the batch. `loadKeys()` clears the row selection, so re-reading it
  // inside the modal would let a filter or page change shrink the request
  // between opening this dialog and confirming it.
  const keyIds = selectedRows.value.map((row) => Number(row.id))
  transferModal.open({
    mode,
    keyIds,
    targetProjects: transferableProjects.value,
    sourceProjectName: curProject.value.name,
    hasPublished: selectionHasPublished.value,
    onOk: async ({ targetProjectId, close }) => {
      transferring.value = true
      transferModal.patch({ loading: true })
      try {
        const result = await useApi<II18nTransferResult>(
          `/api/projects/${curProject.value.id}/i18n-keys/transfer`,
          { method: 'POST', body: { mode, targetProjectId, keyIds } }
        )
        if (!result) return
        if (mode === 'move' && result.movedIds.length) {
          // Drop the binding but keep the box: a move relocates text, it does
          // not dismantle the screenshot. Leaving the binding would let the
          // next tag save post the old key name back and re-create it.
          const moved = new Set(result.movedIds.map(String))
          pageStore.setTags(
            pageStore.tagList.map((tag) => {
              const boundId = tag.translationID ?? tag.i18nKeyId
              if (boundId === undefined || !moved.has(String(boundId))) {
                return tag
              }
              return {
                ...tag,
                translationID: undefined,
                i18nKeyId: undefined,
                i18nKey: undefined,
              }
            })
          )
        }
        reportTransfer(result, mode)
        close()
        rowSelection.value = {}
        await loadKeys()
      } finally {
        transferring.value = false
        transferModal.patch({ loading: false })
      }
    },
  })
}

function reportTransfer(result: II18nTransferResult, mode: 'copy' | 'move') {
  const verb = mode === 'move' ? 'moved' : 'copied'
  const done = mode === 'move' ? result.removed : result.copied
  const target =
    transferableProjects.value.find(
      (project) => project.value === Number(result.targetProjectId)
    )?.label ?? 'the target project'

  if (!done) {
    toast.add({
      title: `Nothing ${verb}`,
      description: result.failed.length
        ? `${result.failed.length} key(s) could not be transferred.`
        : `Every selected key already exists in ${target}.`,
      color: 'warning',
      icon: 'i-lucide:triangle-alert',
    })
    return
  }

  const parts = [`${done} ${verb} to ${target}`]
  if (result.skipped.length) {
    const names = result.skipped.map((row) => formatI18nKeyDisplay(row.key))
    const named =
      names.length <= 3
        ? names.join(', ')
        : `${names.slice(0, 3).join(', ')} +${names.length - 3} more`
    parts.push(`${result.skipped.length} skipped, already there: ${named}`)
  }
  if (result.failed.length) parts.push(`${result.failed.length} failed`)

  const problems = result.skipped.length + result.failed.length
  toast.add({
    title: problems
      ? `Partially ${verb}`
      : verb.charAt(0).toUpperCase() + verb.slice(1),
    description: parts.join(', '),
    color: problems ? 'warning' : 'success',
    icon: problems ? 'i-lucide:triangle-alert' : 'i-lucide:check',
  })
}

function openDelete(row: II18nKeyRow) {
  if (hasPublishedLocale(row.locales)) return
  const tagHint =
    row.tagCount > 0
      ? ` This will also delete ${row.tagCount} bound tag(s).`
      : ''
  deleteModal.open({
    mode: 'delete',
    title: 'Delete translation',
    message: `Delete draft key “${formatI18nKeyDisplay(row.key)}”?${tagHint}`,
    onOk: async (_mode, { close }) => {
      deleteModal.patch({ loading: true })
      try {
        await useApi(`/api/translation/${row.id}`, { method: 'DELETE' })
        pageStore.setTags(
          pageStore.tagList.filter((tag) => {
            const boundId = tag.translationID ?? tag.i18nKeyId
            return String(boundId) !== String(row.id)
          }),
        )
        toast.add({
          title: 'Deleted',
          color: 'success',
          icon: 'i-lucide:check',
        })
        close()
        await loadKeys()
      } finally {
        deleteModal.patch({ loading: false })
      }
    },
  })
}

/**
 * Every load drops the selection: the loaded set may no longer hold those ids.
 * The inspector refills its fields off `loadCount`, which is bumped only when
 * rows actually land.
 */
async function loadRows() {
  rowSelection.value = {}
  await query.load()
}

const namespaceCounts = ref<I18nKeyRailCounts | null>(null)
let countsRequest = 0

/** Only the latest request lands: a project switch can overtake a slow one. */
async function loadNamespaceCounts() {
  const request = ++countsRequest
  const res = await query.namespaceCounts()
  if (request === countsRequest) namespaceCounts.value = res ?? null
}

/** Rows and the rail's counts — anything that can change what a key counts toward. */
async function loadKeys() {
  await Promise.all([loadRows(), loadNamespaceCounts()])
}

function onPageChange(next: number) {
  page.value = next
  loadRows()
}

function movePage(delta: -1 | 1) {
  const last = Math.max(Math.ceil(total.value / limit), 1)
  const next = Math.min(Math.max(page.value + delta, 1), last)
  if (next !== page.value && !loading.value) onPageChange(next)
}

function onRowPublish(row: II18nKeyRow) {
  publishKeys([Number(row.id)])
}

function onRowToggleGitSync(row: II18nKeyRow) {
  setGitSync(row, !row.gitSyncEnabled)
}

const searchDebounced = useDebounceFn(() => reloadForFilter(loadKeys), 300)

/**
 * Filters are remembered per project, so switching away and back restores what
 * this project looked like. `watchIgnorable` lets `restoreFilters` write all of
 * them without tripping these watchers — otherwise a single project switch would
 * fire three extra loads, and `loadKeys` has no ordering guard, so a slow one
 * landing last would show the wrong project's rows.
 */
const qWatch = watchIgnorable(q, () => {
  persistFilters()
  searchDebounced()
})

// Status is a discrete choice, not typing — apply it immediately.
const statusWatch = watchIgnorable(statusFilter, () => {
  persistFilters()
  reloadForFilter(loadKeys)
})

// Range calendars emit twice (start, then end). Reload on both so a single
// picked day filters right away instead of waiting for the second click.
const dateWatch = watchIgnorable(
  () => [dateRange.value.start, dateRange.value.end],
  () => {
    persistFilters()
    reloadForFilter(loadKeys)
  },
)

function persistFilters() {
  const start = asDate(dateRange.value.start)
  const end = asDate(dateRange.value.end)
  writeTranslationsFilterForProject(curProject.value.id, {
    q: q.value,
    status: statusFilter.value,
    from: start ? formatRangeDay(start) : undefined,
    to: end ? formatRangeDay(end) : undefined,
    namespace:
      namespaceFilter.value === 'all' ? undefined : namespaceFilter.value,
  })
}

// Counts do not depend on the namespace picked, so only the rows reload.
const namespaceWatch = watchIgnorable(namespaceFilter, () => {
  persistFilters()
  reloadForFilter(loadRows)
})

/**
 * Namespaces change from Project Settings or the rail's suggestions. The
 * picked one may be gone, and every count may have moved. A project switch
 * changes them too, but that watcher reloads everything itself.
 */
watch(
  () => [curProject.value.id, curNamespaces.value] as const,
  ([id], [prevId]) => {
    if (id !== prevId) return
    namespaceFilter.value = resolveNamespaceFilterValue(
      namespaceFilter.value,
      curNamespaces.value,
    )
    loadNamespaceCounts()
  },
)

const canManageNamespaces = computed(() =>
  canManageProjectSettings(curProject.value),
)

/**
 * Hidden until there is something to group by, an owner could start, or the
 * editor left placeholder keys — Unnamed is the only way to list just those.
 */
const showNamespaceNav = computed(
  () =>
    curNamespaces.value.length > 0 ||
    Boolean(namespaceCounts.value?.unnamed) ||
    namespaceFilter.value === 'unnamed' ||
    (canManageNamespaces.value &&
      Boolean(namespaceCounts.value?.suggestions.length)),
)

const addingNamespace = ref(false)

async function addNamespace(name: string) {
  if (!validID(curProject.value.id)) return
  addingNamespace.value = true
  try {
    const created = await useApi(
      `/api/projects/${curProject.value.id}/namespaces`,
      { method: 'POST', body: { name } },
    )
    if (created) await projectStore.getProjects()
  } finally {
    addingNamespace.value = false
  }
}

function restoreFilters(projectId: ID) {
  const saved = readTranslationsFilterForProject(projectId)
  // These do not nest: each watcher counts changes to its own sources only.
  qWatch.ignoreUpdates(() => {
    q.value = saved.q
  })
  namespaceWatch.ignoreUpdates(() => {
    namespaceFilter.value = resolveNamespaceFilterValue(
      saved.namespace,
      curNamespaces.value,
    )
  })
  statusWatch.ignoreUpdates(() => {
    statusFilter.value = saved.status
  })
  dateWatch.ignoreUpdates(() => {
    // `parseDate` hands back our copy's `DateValue`; the calendar's model type
    // is reka-ui's copy — same shape, different type identity. Casting here is
    // the price of leaving the range untyped, which `v-model` requires.
    dateRange.value = {
      start: saved.from ? parseDate(saved.from) : undefined,
      end: saved.to ? parseDate(saved.to) : undefined,
    } as typeof dateRange.value
  })
}

/*
 * The list's effective scope: a page-local deep-link widening on top of the
 * workspace preference. Ignorable so switching projects can drop a link's
 * scope without triggering a second load.
 */
const scopeWatch = watchIgnorable(listReleaseFilter, () => {
  page.value = 1
  loadKeys()
})

// The filter lives in the workspace bar, so this tab has to follow it — and
// touching the bar is an explicit scope choice, so it beats a link's scope.
// Only a change within one project counts: a hard load sets the project and
// its remembered filter in one go, and that is not the user touching the bar.
// The reload, when the effective scope changed, comes from `scopeWatch`.
watch(
  [curReleaseFilter, () => curProject.value.id],
  ([, id], [, prevId]) => {
    if (id === prevId) deepLinkScopeAll.value = false
  },
)

/*
 * A Consistency link names keys the report found regardless of any filter, so
 * for this visit it searches its own text and lifts every list filter that
 * could hide them — status, namespace, dates. Written through the ignorables:
 * nothing reloads twice, nothing is persisted until the user edits a filter.
 * Applied once, to the first real project (a hard load sets it after mount).
 */
const linkedQ =
  typeof route.query.q === 'string' ? route.query.q.trim() : ''
let deepLinkApplied = false
function applyDeepLink(projectId: ID) {
  if (deepLinkApplied || !validID(projectId)) return
  deepLinkApplied = true
  if (!linkedQ && !deepLinkScopeAll.value) return
  if (linkedQ) {
    qWatch.ignoreUpdates(() => {
      q.value = linkedQ
    })
  }
  statusWatch.ignoreUpdates(() => {
    statusFilter.value = I18nKeyStatusFilter.ALL
  })
  namespaceWatch.ignoreUpdates(() => {
    namespaceFilter.value = 'all'
  })
  dateWatch.ignoreUpdates(() => {
    dateRange.value = { start: undefined, end: undefined } as typeof dateRange.value
  })
}

const projectWatch = watchIgnorable(
  () => curProject.value.id,
  (id) => {
    // The outgoing project is already saved — every filter change writes.
    restoreFilters(id)
    if (deepLinkApplied) {
      // A link's scope belongs to the visit on the project it named.
      scopeWatch.ignoreUpdates(() => {
        deepLinkScopeAll.value = false
      })
      // So does its key; the reload focuses the new project's first one.
      focusedId.value = null
    } else {
      applyDeepLink(id)
    }
    page.value = 1
    loadKeys()
  },
)

// Always scoped to explicit keys. The endpoint also accepts an empty body to
// publish the whole project, but no UI offers that — bulk actions cover it.
async function publishKeys(keyIds: number[], locales?: string[]) {
  if (!validID(curProject.value.id) || keyIds.length === 0) return
  publishing.value = true
  try {
    // Publishing before an in-flight save lands would copy the previous draft.
    await flushPendingWrites()
    const res = await useApi<{ updated: number }>(
      `/api/projects/${curProject.value.id}/publish`,
      {
        method: 'POST',
        body: { keyIds, ...(locales?.length ? { locales } : {}) },
      },
    )
    // `useApi` has already reported a failed request.
    if (!res) return
    if (res.updated === 0) {
      /*
       * The server only touches rows whose draft differs from what is published,
       * so zero is a real answer for a key with no draft text (or none at all).
       * Reporting that as success is what made this look like a publish that
       * quietly did nothing.
       */
      toast.add({
        title: 'Nothing to publish',
        description:
          'No draft text on the selected rows differs from what is already published.',
        color: 'warning',
        icon: 'i-lucide:circle-alert',
      })
    } else {
      toast.add({
        title: 'Published',
        description: `${res.updated} locale row(s) published`,
        color: 'success',
        icon: 'i-lucide:check',
      })
    }
    await loadKeys()
  } finally {
    publishing.value = false
  }
}

async function unpublishKeys(keyIds: number[]) {
  if (!validID(curProject.value.id) || keyIds.length === 0) return
  publishing.value = true
  try {
    // Publishing before an in-flight save lands would copy the previous draft.
    await flushPendingWrites()
    const res = await useApi<{ updated: number }>(
      `/api/projects/${curProject.value.id}/unpublish`,
      {
        method: 'POST',
        body: { keyIds },
      },
    )
    if (!res) return
    if (res.updated === 0) {
      toast.add({
        title: 'Nothing to unpublish',
        description: 'The selected rows have no published text to withdraw.',
        color: 'warning',
        icon: 'i-lucide:circle-alert',
      })
    } else {
      toast.add({
        title: 'Unpublished',
        description: `${res.updated} locale row(s) unpublished`,
        color: 'success',
        icon: 'i-lucide:undo-2',
      })
    }
    await loadKeys()
  } finally {
    publishing.value = false
  }
}

/*
 * `?project=` names the project a link's `?key=` belongs to (a VS Code link, a
 * shared one). It is consumed once: switched through the store's own
 * `setCurrentProject` (as the Workspace Bar does) before the page reads its
 * filters, then dropped from the URL — unlike `key`, it is not page state, and
 * a stale one would pull a refresh back after the user picked another project.
 * The switch is ignored by the project watch, which would otherwise treat it as
 * a user switch and discard the link's key and scope.
 */
function applyProjectLink() {
  const result = resolveProjectLink(
    route.query.project,
    projectStore.projects,
    curProject.value.id,
  )
  if (result.kind === 'none') return
  if (result.kind === 'switch') {
    projectWatch.ignoreUpdates(() => {
      projectStore.setCurrentProject(result.project)
    })
  } else if (result.kind === 'unavailable') {
    toast.add({
      title: 'Project not available',
      description: `You cannot open project "${result.requested}" — it does not exist or you are not a member. Showing the current project.`,
      color: 'warning',
      icon: 'i-lucide:circle-alert',
    })
  }
  const { project: _project, ...rest } = route.query
  router.replace({ query: rest })
}

onMounted(async () => {
  if (loggedIn.value && projectStore.projects.length === 0) {
    await projectStore.getProjects()
  }
  applyProjectLink()
  // Before the first load, so a reload keeps this project's filters too.
  restoreFilters(curProject.value.id)
  applyDeepLink(curProject.value.id)
  await loadKeys()
})
</script>

<template>
  <div class="h-full min-w-0 overflow-hidden flex flex-col bg-muted">
    <!-- Header, filter strip and panes follow the Consistency page. -->
    <header
      class="shrink-0 px-6 py-5 bg-default border-b border-default flex items-center gap-3"
    >
      <h1 class="text-xl font-semibold tracking-tight">Translations</h1>
      <div class="ml-auto shrink-0 flex items-center gap-2">
        <AiTranslateSlideover
          v-if="aiStatus?.enabled && aiStatus.configured"
          :project-id="curProject.id"
          :key-ids="aiKeyIds"
          :scope-label="aiScopeLabel"
          :locale-codes="localeCodes"
          :source-locale="sourceLocale"
          :status="aiStatus"
          @applied="onAiApplied"
        />
        <ImportKeysSlideover
          :project-id="curProject.id"
          :locale-codes="localeCodes"
          :source-locale="sourceLocale"
          :releases="curReleases"
          @imported="loadKeys"
        />
        <UButton
          size="sm"
          color="neutral"
          variant="soft"
          label="New translation"
          icon="i-lucide:plus"
          :disabled="!validID(curProject.id)"
          @click="openCreate"
        />
      </div>
    </header>

    <UAlert
      v-if="deepLinkScopeAll && curReleaseFilter !== 'all'"
      class="shrink-0 rounded-none border-b border-default px-6 py-2.5"
      color="neutral"
      variant="soft"
      icon="i-lucide:link"
      orientation="horizontal"
      title="Showing all releases"
    >
      <template #description>
        Opened from Consistency — every release, status and date is shown for
        this visit only. Your saved filters are untouched.
      </template>
      <template #actions>
        <UButton
          size="xs"
          color="neutral"
          variant="soft"
          icon="i-lucide:rotate-ccw"
          @click="deepLinkScopeAll = false"
        >
          Restore {{ releaseFilterLabel }}
        </UButton>
      </template>
    </UAlert>

    <div
      class="shrink-0 px-6 py-3 bg-default border-b border-default flex flex-wrap items-center gap-2"
    >
      <UInput
        v-model="q"
        size="sm"
        class="w-56"
        icon="i-lucide:search"
        placeholder="Search key or text"
      />
      <USelectMenu
        v-model="statusFilter"
        :items="statusItems"
        value-key="value"
        size="sm"
        class="w-40"
        :search-input="false"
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
      <div class="ml-auto flex items-center gap-2">
        <UButton
          size="sm"
          color="neutral"
          variant="ghost"
          icon="i-lucide:refresh-cw"
          aria-label="Reload"
          :loading="loading"
          @click="loadKeys"
        />
      </div>
    </div>

    <div
      v-if="selectedRows.length"
      class="shrink-0 px-6 py-2 bg-primary/10 border-b border-primary/30 flex flex-wrap items-center gap-3"
    >
      <p class="min-w-0 text-sm">
        <span class="font-medium">{{ selectedRows.length }} selected</span>
        <span
          v-if="selectedDraftIds.length && selectedPublishedIds.length"
          class="text-xs text-muted"
        >
          · {{ selectedDraftIds.length }} draft ·
          {{ selectedPublishedIds.length }} published
        </span>
      </p>
      <div class="ml-auto flex flex-wrap items-center justify-end gap-2">
        <!-- The one action a selection usually leads to. -->
        <UTooltip
          :text="
            selectedPublishableIds.length
              ? 'Publish the selected drafts'
              : 'Nothing to publish — no draft text differs from what is published'
          "
        >
          <UButton
            size="sm"
            color="primary"
            icon="i-lucide:check-check"
            :loading="publishing"
            :disabled="selectedPublishableIds.length === 0"
            @click="publishKeys(selectedPublishableIds)"
          >
            Publish {{ selectedPublishableIds.length || '' }}
          </UButton>
        </UTooltip>
        <UButton
          v-if="selectedOutdatedCells.length"
          size="sm"
          color="neutral"
          variant="outline"
          icon="i-lucide:check-check"
          :loading="confirmingOutdated"
          @click="openBulkConfirmValid"
        >
          Confirm valid ({{ selectedOutdatedSummary.cells }})
        </UButton>
        <!-- One popover rather than the select + add + remove it replaced. -->
        <UPopover v-if="curReleases.length">
          <UButton
            size="sm"
            color="neutral"
            variant="outline"
            icon="i-lucide:tag"
            :loading="bulkReleasing"
          >
            Release
          </UButton>
          <template #content>
            <div class="w-64 p-3 flex flex-col gap-3">
              <p class="text-sm font-medium">Release labels</p>
              <USelectMenu
                v-model="bulkReleaseId"
                class="w-full"
                :items="bulkReleaseItems"
                value-key="value"
                placeholder="Pick a release"
              />
              <div class="flex items-center gap-2">
                <UButton
                  class="flex-1 justify-center"
                  size="xs"
                  icon="i-lucide:tag"
                  label="Add"
                  :loading="bulkReleasing"
                  :disabled="!bulkReleaseId"
                  @click="setBulkRelease('add')"
                />
                <UButton
                  class="flex-1"
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide:tag-off"
                  label="Remove"
                  :disabled="!bulkReleaseId || bulkReleasing"
                  @click="setBulkRelease('remove')"
                />
              </div>
              <p class="text-xs text-muted">
                Applies to all {{ selectedRows.length }} selected.
              </p>
            </div>
          </template>
        </UPopover>
        <UDropdownMenu :items="bulkMenuItems">
          <UButton
            size="sm"
            color="neutral"
            variant="outline"
            icon="i-lucide:ellipsis"
            square
            aria-label="More actions"
          />
        </UDropdownMenu>
        <UTooltip text="Clear selection">
          <UButton
            size="sm"
            color="neutral"
            variant="ghost"
            icon="i-lucide:x"
            square
            aria-label="Clear selection"
            @click="rowSelection = {}"
          />
        </UTooltip>
      </div>
    </div>

    <!-- Stacks below `lg`, like the Consistency review. -->
    <div class="flex-1 min-h-0 min-w-0 flex flex-col lg:flex-row">
      <div
        class="max-h-[45%] lg:max-h-none lg:w-96 shrink-0 min-h-0 flex flex-col border-b lg:border-b-0 lg:border-r border-default"
      >
        <TranslationsNamespaceNav
          v-if="showNamespaceNav"
          v-model="namespaceFilter"
          class="shrink-0 border-b border-default"
          :namespaces="curNamespaces"
          :counts="namespaceCounts"
          :can-manage="canManageNamespaces"
          :adding="addingNamespace"
          @manage="openSettings(undefined, 'namespaces')"
          @add="addNamespace"
        />
        <TranslationsKeyList
          v-model:focused="focusedId"
          v-model:row-selection="rowSelection"
          class="flex-1"
          :page="page"
          :project-id="curProject.id"
          :rows="rows"
          :loading="loading"
          :total="total"
          :limit="limit"
          :locale-codes="localeCodes"
          :source-locale="sourceLocale"
          @update:page="onPageChange"
        />
      </div>
      <main class="flex-1 min-h-0 min-w-0 flex flex-col bg-default">
        <div
          v-if="offPage"
          class="shrink-0 flex flex-wrap items-center gap-2 px-4 py-2 bg-warning/10 border-b border-warning/30 text-xs"
        >
          <UIcon name="i-lucide:info" class="size-4 shrink-0 text-warning" />
          <span>
            This key moved off the current page after your change — saved keys
            go to the top of the list.
          </span>
          <UButton
            class="ml-auto"
            size="xs"
            color="neutral"
            variant="outline"
            label="Show in list"
            :disabled="loading"
            @click="onPageChange(1)"
          />
        </div>
        <div class="flex-1 min-h-0 overflow-auto">
          <TranslationsKeyDetail
            ref="detail"
            :project-id="curProject.id"
            :row="focusedRow"
            :locale-codes="localeCodes"
            :source-locale="sourceLocale"
            :git-sync-busy-id="gitSyncPending"
            :publishing="publishing"
            :load-count="loadCount + heldTick"
            @publish="onRowPublish"
            @publish-locale="(row, locale) => publishKeys([Number(row.id)], [locale])"
            @unpublish="openUnpublish"
            @delete="openDelete"
            @toggle-git-sync="onRowToggleGitSync"
            @changed="loadKeys"
          />
        </div>
        <footer
          class="shrink-0 flex flex-wrap items-center justify-end gap-x-4 gap-y-1 px-4 py-2 border-t border-default text-xs text-muted"
        >
          <span class="flex items-center gap-1">
            <UKbd>↑</UKbd><UKbd>↓</UKbd> Switch key
          </span>
          <span class="flex items-center gap-1">
            <UKbd>←</UKbd><UKbd>→</UKbd> Turn page
          </span>
          <span class="flex items-center gap-1">
            <UKbd>X</UKbd> Select key
          </span>
        </footer>
      </main>
    </div>
  </div>
</template>
