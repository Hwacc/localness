export type TaskType =
  | 'git:pull-preview'
  | 'git:push-preview'
  | 'git:pull-apply'
  | 'git:push-apply'
  | 'git:bulk-resolve'
  | 'git:products'
  | 'ai:translate'
  | 'consistency:scan'
  | 'editor:ocr'

export type TaskStatus = 'running' | 'success' | 'failed'

export interface AppTask {
  id: string
  type: TaskType
  projectId: ID
  label: string
  status: TaskStatus
  startedAt: number
  finishedAt?: number
  result?: unknown
  /** Whether a page has taken the result; an unclaimed one is still owed to the user. */
  claimed: boolean
  projectName: string
  /** Route the task was started from, for "Open". */
  path: string
  detail?: string
  error?: string
  /** Set once the indicator popover has shown a failure. */
  seen: boolean
}

export interface TaskMeta {
  type: TaskType
  projectId: ID
  label: string
  /** Tasks sharing a lane run one at a time, in the order they were started. */
  lane?: string
  /** One line under the label in the task list. */
  detail?: string
  /** Where "Open" goes; defaults to the route the task was started from. */
  path?: string
  /** Toast shown when the task finishes while the user is on another route. */
  doneToast?: { title: string; description?: string }
  /**
   * For a server job nobody else is watching: asked every few seconds until it
   * reports done, so the task ends even after the page that started it is gone.
   */
  poll?: () => Promise<{ done: false } | { done: true; error?: string }>
}

const MAX_FINISHED = 20
const POLL_MS = 3000

function errorSummary(error: unknown) {
  const e = error as {
    data?: { statusMessage?: string; message?: string }
    statusMessage?: string
    message?: string
  } | null
  return (
    e?.data?.statusMessage ??
    e?.data?.message ??
    e?.statusMessage ??
    e?.message ??
    'Failed'
  ).slice(0, 200)
}

/**
 * Long requests live here rather than in the page that started them, so the
 * state survives leaving the route. Errors are not toasted: `useApi` already
 * shows them.
 */
export const useTaskStore = defineStore('task', () => {
  const router = useRouter()
  const toast = useToast()
  const tasks = ref<AppTask[]>([])
  const promises = new Map<string, Promise<unknown>>()
  const lanes = new Map<string, Promise<unknown>>()
  const origins = new Map<
    string,
    { name: unknown; doneToast?: TaskMeta['doneToast'] }
  >()
  let seq = 0

  function create(meta: TaskMeta) {
    const projectStore = useProjectStore()
    const projectName =
      projectStore.projects.find((p) => String(p.id) === String(meta.projectId))
        ?.name ?? ''
    tasks.value.push({
      id: `task-${++seq}`,
      type: meta.type,
      projectId: meta.projectId,
      label: meta.label,
      status: 'running',
      startedAt: Date.now(),
      claimed: false,
      projectName,
      path: meta.path ?? router.currentRoute.value.fullPath,
      detail: meta.detail,
      seen: false,
    })
    const stored = tasks.value[tasks.value.length - 1]!
    origins.set(stored.id, {
      name: router.currentRoute.value.name,
      doneToast: meta.doneToast,
    })
    if (meta.poll) pollUntilDone(stored, meta.poll)
    return stored
  }

  function pollUntilDone(stored: AppTask, poll: NonNullable<TaskMeta['poll']>) {
    const timer: ReturnType<typeof setInterval> = setInterval(async () => {
      if (stored.status !== 'running') return clearInterval(timer)
      const next = await poll().catch(() => ({ done: false }) as const)
      if (!next.done || stored.status !== 'running') return
      clearInterval(timer)
      if (next.error) fail(stored, new Error(next.error))
      else succeed(stored)
    }, POLL_MS)
  }

  function succeed(stored: AppTask, result?: unknown) {
    stored.status = 'success'
    stored.finishedAt = Date.now()
    stored.result = result
    const origin = origins.get(stored.id)
    const projectStore = useProjectStore()
    const away =
      router.currentRoute.value.name !== origin?.name ||
      String(projectStore.curProject.id) !== String(stored.projectId)
    if (origin?.doneToast && away) {
      toast.add({
        title: stored.projectName
          ? `${origin.doneToast.title} · ${stored.projectName}`
          : origin.doneToast.title,
        description: origin.doneToast.description,
        color: 'success',
        actions: [{ label: 'Open', onClick: () => open(stored) }],
      })
    }
    origins.delete(stored.id)
    trim()
  }

  function fail(stored: AppTask, error: unknown) {
    stored.status = 'failed'
    stored.finishedAt = Date.now()
    stored.error = errorSummary(error)
    origins.delete(stored.id)
    trim()
  }

  function run<T>(meta: TaskMeta, fn: () => Promise<T>) {
    const stored = create(meta)
    const previous = meta.lane ? lanes.get(meta.lane) : undefined
    const start = () => {
      stored.startedAt = Date.now()
      return fn()
    }
    const promise = (previous ? previous.then(start, start) : start()).then(
      (result) => {
        succeed(stored, result)
        return result
      },
      (error) => {
        fail(stored, error)
        throw error
      }
    )
    if (meta.lane) {
      lanes.set(
        meta.lane,
        promise.catch(() => {})
      )
    }
    promises.set(stored.id, promise)
    return { id: stored.id, promise }
  }

  /**
   * Follows a job the server already runs. Calling it again while one is
   * tracked is a no-op, so a page can re-attach on every mount.
   */
  function track(meta: TaskMeta) {
    return active(meta.type, meta.projectId) ?? create(meta)
  }

  function settle(
    type: TaskType,
    projectId: ID,
    outcome: { ok: true } | { ok: false; error?: unknown }
  ) {
    const stored = active(type, projectId)
    if (!stored) return
    if (outcome.ok) succeed(stored)
    else fail(stored, outcome.error)
  }

  function trim() {
    const finished = tasks.value.filter((t) => t.status !== 'running')
    for (const old of finished.slice(0, -MAX_FINISHED)) {
      tasks.value = tasks.value.filter((t) => t.id !== old.id)
      promises.delete(old.id)
    }
  }

  function active(type: TaskType, projectId: ID) {
    return tasks.value.find(
      (t) => t.type === type && t.projectId === projectId && t.status === 'running'
    )
  }

  /** A running task, or one that finished while nobody was looking. */
  function adoptable(type: TaskType, projectId: ID) {
    return tasks.value.find(
      (t) =>
        t.type === type &&
        t.projectId === projectId &&
        !t.claimed &&
        t.status !== 'failed'
    )
  }

  /** First caller wins, so a result is shown by one page only. */
  function claim(id: string) {
    const task = tasks.value.find((t) => t.id === id)
    if (!task || task.claimed) return false
    task.claimed = true
    return true
  }

  function wait<T>(id: string) {
    return promises.get(id) as Promise<T> | undefined
  }

  function open(task: AppTask) {
    useProjectStore().setCurrentProject(task.projectId)
    void router.push(task.path)
  }

  function markSeen() {
    for (const t of tasks.value) t.seen = true
  }

  function clearFinished() {
    const keep = tasks.value.filter((t) => t.status === 'running')
    for (const t of tasks.value) {
      if (t.status !== 'running') promises.delete(t.id)
    }
    tasks.value = keep
  }

  return {
    tasks,
    run,
    track,
    settle,
    active,
    adoptable,
    claim,
    wait,
    open,
    markSeen,
    clearFinished,
  }
})
