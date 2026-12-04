import { getLocalTimeZone, type DateValue } from '@internationalized/date'
import { I18nKeyStatusFilter } from '#shared/constants'

/** The calendar writes its own `DateValue` into the untyped range below. */
function asDate(value: unknown) {
  return (value ?? undefined) as DateValue | undefined
}

/**
 * Shared query state for the i18n key list: search, status, updated-at range,
 * page scope, paging. Owns the request, not the presentation, so the
 * translations table and the export picker can filter the same way.
 */
export function useI18nKeyQuery(options: {
  projectId: Ref<ID>
  /** Restrict to keys tagged on these pages (plus keys with no tag at all). */
  pageIds?: Ref<number[]>
  /** Restrict to one release label, or to the unlabelled entries. */
  releaseFilter?: Ref<ReleaseFilterValue>
  /** Restrict to one key namespace, or to the keys in none. */
  namespaceFilter?: Ref<NamespaceFilterValue>
  limit?: number
  /**
   * Auto draft keys (`__unnamed_…` from tagging a screenshot) start hidden here,
   * because the picker's job is choosing keys to export. The translations table
   * needs them visible by default — hiding them made a freshly tagged
   * translation unreachable from any status filter.
   */
  includeDraftKeys?: boolean
  /** Only keys whose source text is published: the export picker's universe. */
  exportable?: boolean
}) {
  const { $dayjs } = useNuxtApp()
  const limit = options.limit ?? 20
  // `limit` stays the initial size for callers that never resize.
  const pageSize = ref(limit)
  /** Restricts the list to exactly these keys; empty means no restriction. */
  const onlyIds = ref<number[]>([])

  const q = ref('')
  const status = ref<I18nKeyStatusFilter>(I18nKeyStatusFilter.ALL)
  const includeDraftKeys = ref(options.includeDraftKeys ?? false)
  // A ref, not reactive: the range calendar replaces the whole object.
  const dateRange = ref({ start: undefined, end: undefined })
  const page = ref(1)
  const total = ref(0)
  const rows = ref<II18nKeyRow[]>([])
  const loading = ref(false)
  /**
   * Bumped when a load actually lands. Callers use it to reset state that must
   * not survive a reload but must survive an in-place row patch — a rename
   * reassigns `rows`, so watching the array is not the same signal.
   */
  const loadCount = ref(0)

  const hasDateRange = computed(() =>
    Boolean(dateRange.value.start || dateRange.value.end)
  )

  /** Whole local days, so a single picked day covers that day end to end. */
  function dateParams() {
    const start = asDate(dateRange.value.start)
    const end = asDate(dateRange.value.end)
    const params: Record<string, string> = {}
    if (start) {
      params.from = $dayjs(start.toDate(getLocalTimeZone()))
        .startOf('day')
        .toISOString()
    }
    if (end || start) {
      params.to = $dayjs((end ?? start)!.toDate(getLocalTimeZone()))
        .endOf('day')
        .toISOString()
    }
    return params
  }

  function baseParams() {
    const params = new URLSearchParams(dateParams())
    if (q.value.trim()) params.set('q', q.value.trim())
    if (status.value !== I18nKeyStatusFilter.ALL) {
      params.set('status', status.value)
    }
    if (includeDraftKeys.value) params.set('includeDraftKeys', '1')
    if (options.exportable) params.set('exportable', '1')
    if (onlyIds.value.length) params.set('ids', onlyIds.value.join(','))
    const pageIds = options.pageIds?.value ?? []
    if (pageIds.length) params.set('pageIds', pageIds.join(','))
    const releaseFilter = options.releaseFilter?.value
    if (releaseFilter === 'unassigned') {
      params.set('unassigned', '1')
    } else if (typeof releaseFilter === 'number') {
      params.set('releaseId', String(releaseFilter))
    }
    const namespaceFilter = options.namespaceFilter?.value
    if (namespaceFilter === 'ungrouped') {
      params.set('ungrouped', '1')
    } else if (namespaceFilter === 'unnamed') {
      params.set('unnamed', '1')
    } else if (typeof namespaceFilter === 'number') {
      params.set('namespaceId', String(namespaceFilter))
    }
    return params
  }

  /**
   * Keys per namespace under every other filter, so each count is what picking
   * that namespace would list. The server ignores the namespace filter here.
   */
  async function namespaceCounts() {
    if (!validID(options.projectId.value)) return null
    return useApi<I18nKeyRailCounts>(
      `/api/projects/${options.projectId.value}/i18n-keys/namespaces?${baseParams()}`
    )
  }

  async function load() {
    if (!validID(options.projectId.value)) {
      rows.value = []
      total.value = 0
      return
    }
    loading.value = true
    try {
      const params = baseParams()
      params.set('page', String(page.value))
      params.set('limit', String(pageSize.value))
      const res = await useApi<IPagination<II18nKeyRow[]>>(
        `/api/projects/${options.projectId.value}/i18n-keys?${params}`
      )
      if (!res) return
      rows.value = res.data ?? []
      total.value = res.total
      page.value = res.page
      // After the `!res` guard on purpose: a failed request must leave whatever
      // was on screen alone, including anything keyed off `loadCount`.
      loadCount.value += 1
    } finally {
      loading.value = false
    }
  }

  /** Every id the current filters match, for a "select all matching" action. */
  async function matchingIds() {
    if (!validID(options.projectId.value)) return []
    const params = baseParams()
    params.set('idsOnly', '1')
    const res = await useApi<{ ids: number[] }>(
      `/api/projects/${options.projectId.value}/i18n-keys?${params}`
    )
    return res?.ids ?? []
  }

  /** Rows for exactly these ids, whatever page or filter they would fall on. */
  async function fetchByIds(ids: ID[]) {
    if (!validID(options.projectId.value) || !ids.length) return []
    const params = new URLSearchParams({
      ids: ids.join(','),
      includeDraftKeys: '1',
      limit: String(Math.min(ids.length, 100)),
    })
    const res = await useApi<IPagination<II18nKeyRow[]>>(
      `/api/projects/${options.projectId.value}/i18n-keys?${params}`
    )
    return res?.data ?? []
  }

  /** Returns the request so callers can keep a dialog busy until rows land. */
  function reload() {
    page.value = 1
    return load()
  }

  return {
    q,
    status,
    includeDraftKeys,
    dateRange,
    hasDateRange,
    page,
    limit,
    pageSize,
    onlyIds,
    total,
    rows,
    loading,
    loadCount,
    load,
    reload,
    matchingIds,
    fetchByIds,
    namespaceCounts,
  }
}
