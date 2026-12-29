export type AiReviewVerdict = 'still-valid' | 'needs-update' | 'unsure'

export interface AiReviewItem {
  id: string
  keyId: number
  key: string
  locale: string
  source: string
  translation: string
  oldSource?: string
  status: 'pending' | 'done' | 'error'
  verdict?: AiReviewVerdict
  reason?: string | null
  /** The model's proposed revised translation, when it returned one. */
  suggestion?: string | null
  error?: string
  applied: boolean
  /** How the row was resolved: accepted as still valid, or a revised translation published. */
  resolution?: 'confirmed' | 'applied'
  /** Served from a stored verdict rather than a fresh model call. */
  cached?: boolean
}

export interface AiReviewCounts {
  total: number
  done: number
  error: number
  stillValid: number
  needsUpdate: number
  unsure: number
}

export type AiReviewState = 'idle' | 'starting' | 'running' | 'done' | 'cancelled'

const EMPTY_COUNTS: AiReviewCounts = {
  total: 0,
  done: 0,
  error: 0,
  stillValid: 0,
  needsUpdate: 0,
  unsure: 0,
}

/**
 * One AI review job on the outdated translations of some keys. The server does
 * the checking and streams verdicts back; acceptance is a separate call that
 * runs the same confirm-valid stamp as the human action.
 */
export function useAiReviewRun(projectId: Ref<ID>) {
  const state = ref<AiReviewState>('idle')
  const jobId = ref<string | null>(null)
  const items = ref<AiReviewItem[]>([])
  const counts = ref<AiReviewCounts>({ ...EMPTY_COUNTS })
  const capped = ref(0)
  const model = ref('')
  const error = ref<string | null>(null)
  let source: EventSource | null = null

  const base = () => `/api/projects/${projectId.value}/ai/review`

  function close() {
    source?.close()
    source = null
  }

  function upsert(item: AiReviewItem) {
    const at = items.value.findIndex((one) => one.id === item.id)
    if (at === -1) items.value.push(item)
    else items.value[at] = { ...items.value[at], ...item }
  }

  function attach(id: string) {
    close()
    jobId.value = id
    state.value = 'running'
    items.value = []
    error.value = null
    const startedIn = projectId.value
    const stream = new EventSource(`${base()}/${id}`)
    source = stream
    stream.addEventListener('item', (event) => {
      if (projectId.value !== startedIn) return
      upsert(JSON.parse((event as MessageEvent<string>).data))
    })
    stream.addEventListener('progress', (event) => {
      if (projectId.value !== startedIn) return
      counts.value = JSON.parse((event as MessageEvent<string>).data)
    })
    stream.addEventListener('done', (event) => {
      if (projectId.value !== startedIn) return
      const data = JSON.parse((event as MessageEvent<string>).data)
      counts.value = data
      state.value = data.state
      close()
    })
    stream.addEventListener('error', (event) => {
      if (projectId.value !== startedIn) return
      // A named `error` event carries data; a dropped connection does not and
      // EventSource retries on its own.
      const data = (event as MessageEvent<string>).data
      if (!data) return
      error.value = (JSON.parse(data) as { message?: string }).message ?? null
    })
  }

  async function start(body: {
    keyIds: number[]
    locales?: string[]
    refresh?: boolean
  }) {
    state.value = 'starting'
    error.value = null
    try {
      const started = await useApi<{
        jobId: string
        model: string
        total: number
        capped: number
      }>(base(), { method: 'POST', body })
      if (!started) {
        state.value = 'idle'
        return
      }
      capped.value = started.capped
      model.value = started.model
      counts.value = { ...EMPTY_COUNTS, total: started.total }
      attach(started.jobId)
    } catch (err) {
      state.value = 'idle'
      throw err
    }
  }

  async function cancel() {
    if (!jobId.value) return
    await useApi(`${base()}/${jobId.value}`, { method: 'DELETE' })
    state.value = 'cancelled'
    close()
  }

  async function accept(ids: string[]) {
    if (!jobId.value || !ids.length) return null
    const result = await useApi<{
      batchId: string
      applied: number
      skipped: number
    }>(`${base()}/${jobId.value}/accept`, {
      method: 'POST',
      body: { items: ids.map((id) => ({ id })) },
    })
    if (!result) return null
    const done = new Set(ids)
    items.value = items.value.map((item) =>
      done.has(item.id)
        ? { ...item, applied: true, resolution: 'confirmed' }
        : item
    )
    return result
  }

  async function confirmManually(target: { keyId: number; locale: string }) {
    const result = await useApi<{ confirmed: number; skipped: number }>(
      `/api/projects/${projectId.value}/confirm-valid`,
      { method: 'POST', body: { keys: [{ id: target.keyId, locales: [target.locale] }] } }
    )
    if (!result) return null
    const id = `${target.keyId}:${target.locale}`
    items.value = items.value.map((item) =>
      item.id === id && result.confirmed
        ? { ...item, applied: true, resolution: 'confirmed' }
        : item
    )
    return result
  }

  async function apply(picks: Array<{ id: string; text: string }>) {
    if (!jobId.value || !picks.length) return null
    const result = await useApi<{
      batchId: string
      applied: number
      appliedIds: string[]
      skipped: number
      failed: Array<{ id: string; issues: Array<{ ruleId: string; message: string }> }>
    }>(`${base()}/${jobId.value}/apply`, {
      method: 'POST',
      body: { items: picks },
    })
    if (!result) return null
    const done = new Set(result.appliedIds)
    items.value = items.value.map((item) =>
      done.has(item.id)
        ? { ...item, applied: true, resolution: 'applied' }
        : item
    )
    return result
  }

  function reset() {
    close()
    state.value = 'idle'
    jobId.value = null
    items.value = []
    counts.value = { ...EMPTY_COUNTS }
    capped.value = 0
    model.value = ''
    error.value = null
  }

  onScopeDispose(() => close())

  return {
    state,
    jobId,
    items,
    counts,
    capped,
    model,
    error,
    start,
    attach,
    cancel,
    accept,
    confirmManually,
    apply,
    reset,
  }
}
