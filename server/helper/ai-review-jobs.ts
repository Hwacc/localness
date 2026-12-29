import { randomUUID } from 'node:crypto'
import type {
  ReviewParams,
  ReviewResult,
  ReviewVerdict,
} from '#server/libs/agent/TranslationReviewAgent'
import type { ReviewPlanItem } from '#server/helper/ai-review'

export type AiReviewItemStatus = 'pending' | 'done' | 'error'

export interface AiReviewJobItem extends ReviewPlanItem {
  /** `keyId:locale` — what accept/apply name a row by. */
  id: string
  status: AiReviewItemStatus
  verdict?: ReviewVerdict
  reason?: string | null
  /** The model's proposed revised translation, when it returned one. */
  suggestion?: string | null
  /** Inputs hash the verdict was produced for; what gets stored. */
  inputFingerprint?: string
  /** Served from a stored verdict rather than a fresh model call. */
  cached?: boolean
  error?: string
  applied: boolean
}

export interface AiReviewCachedResult {
  verdict: ReviewVerdict
  reason: string | null
  suggestion: string | null
}

export interface AiReviewPlanItem extends ReviewPlanItem {
  inputFingerprint?: string
  cached?: AiReviewCachedResult
}

export interface AiReviewSavedEntry {
  keyId: number
  locale: string
  inputFingerprint: string
  verdict: ReviewVerdict
  reason: string | null
  suggestion: string | null
  model: string
}

export interface AiReviewCounts {
  total: number
  done: number
  error: number
  stillValid: number
  needsUpdate: number
  unsure: number
}

export interface AiReviewEvent {
  id: number
  event: 'item' | 'progress' | 'done' | 'error'
  data: unknown
}

export type AiReviewJobState = 'running' | 'done' | 'cancelled'

export interface AiReviewJob {
  id: string
  projectId: number
  userId: number | null
  model: string
  sourceLocale: string
  state: AiReviewJobState
  createdAt: number
  finishedAt: number | null
  items: AiReviewJobItem[]
  events: AiReviewEvent[]
}

export interface AiReviewJobDeps {
  review: (params: ReviewParams) => Promise<ReviewResult[]>
  /** Stores fresh verdicts so reopening the drawer does not ask again. */
  save?: (entries: AiReviewSavedEntry[]) => Promise<void>
  /** Items per model request. */
  blockSize?: number
  /** Model requests in flight across the whole instance. */
  concurrency?: number
  /** How long a finished job stays reachable. */
  ttlMs?: number
  now?: () => number
}

const DEFAULT_BLOCK_SIZE = 20
const DEFAULT_CONCURRENCY = 2
const DEFAULT_TTL_MS = 30 * 60 * 1000

export function reviewItemId(keyId: number, locale: string) {
  return `${keyId}:${locale}`
}

export function countReviewItems(items: AiReviewJobItem[]): AiReviewCounts {
  const counts: AiReviewCounts = {
    total: items.length,
    done: 0,
    error: 0,
    stillValid: 0,
    needsUpdate: 0,
    unsure: 0,
  }
  for (const item of items) {
    if (item.status === 'pending') continue
    counts.done++
    if (item.status === 'error' || !item.verdict) {
      counts.error++
      continue
    }
    switch (item.verdict) {
      case 'still-valid':
        counts.stillValid++
        break
      case 'needs-update':
        counts.needsUpdate++
        break
      case 'unsure':
        counts.unsure++
        break
      default: {
        const _exhaustive: never = item.verdict
        throw new Error(`Unknown review verdict: ${String(_exhaustive)}`)
      }
    }
  }
  return counts
}

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

function createLimiter(max: number) {
  let active = 0
  const waiting: Array<() => void> = []
  return async function run<T>(task: () => Promise<T>): Promise<T> {
    if (active >= max) await new Promise<void>((resolve) => waiting.push(resolve))
    active++
    try {
      return await task()
    } finally {
      active--
      waiting.shift()?.()
    }
  }
}

/**
 * Review jobs, held in process memory like translation batches: a restart
 * loses them, and a finished one is dropped after `ttlMs`. Model requests share
 * one instance-wide limit with each other; a project may keep more than one
 * review open because review never writes by itself.
 */
export function createAiReviewJobs(deps: AiReviewJobDeps) {
  const blockSize = deps.blockSize ?? DEFAULT_BLOCK_SIZE
  const ttlMs = deps.ttlMs ?? DEFAULT_TTL_MS
  const now = deps.now ?? Date.now
  const limit = createLimiter(deps.concurrency ?? DEFAULT_CONCURRENCY)
  const jobs = new Map<string, AiReviewJob>()
  const listeners = new Map<string, Set<(event: AiReviewEvent) => void>>()

  function sweep() {
    for (const job of jobs.values()) {
      if (job.finishedAt != null && now() - job.finishedAt > ttlMs) {
        jobs.delete(job.id)
        listeners.delete(job.id)
      }
    }
  }

  function emit(job: AiReviewJob, event: AiReviewEvent['event'], data: unknown) {
    const entry = { id: job.events.length, event, data }
    job.events.push(entry)
    for (const listener of listeners.get(job.id) ?? []) listener(entry)
  }

  function emitProgress(job: AiReviewJob) {
    emit(job, 'progress', countReviewItems(job.items))
  }

  async function runBlock(job: AiReviewJob, locale: string, items: AiReviewJobItem[]) {
    await limit(async () => {
      if (job.state === 'cancelled') return
      let results: ReviewResult[] | null = null
      let failure = ''
      try {
        results = await deps.review({
          sourceLocale: job.sourceLocale,
          targetLocale: locale,
          items: items.map(({ id, source, translation, key, oldSource }) => ({
            id,
            source,
            translation,
            key,
            oldSource,
          })),
        })
      } catch (error) {
        failure = error instanceof Error ? error.message : String(error)
      }
      for (const item of items) {
        const result = results?.find((one) => one.id === item.id)
        if (!result || result.verdict === null) {
          item.status = 'error'
          item.error = failure || 'The model returned no verdict for this item'
          item.verdict = undefined
          item.reason = undefined
          item.suggestion = undefined
        } else {
          item.status = 'done'
          item.verdict = result.verdict
          item.reason = result.reason
          item.suggestion = result.suggestion
          item.cached = false
          item.error = undefined
        }
        emit(job, 'item', item)
      }
      if (deps.save) {
        const entries = items.flatMap((item) =>
          item.status === 'done' &&
          item.verdict &&
          item.inputFingerprint &&
          !item.cached
            ? [
                {
                  keyId: item.keyId,
                  locale: item.locale,
                  inputFingerprint: item.inputFingerprint,
                  verdict: item.verdict,
                  reason: item.reason ?? null,
                  suggestion: item.suggestion ?? null,
                  model: job.model,
                },
              ]
            : []
        )
        if (entries.length) {
          try {
            await deps.save(entries)
          } catch (error) {
            console.error(`[ai-review] job ${job.id} save failed`, error)
          }
        }
      }
      emitProgress(job)
    })
  }

  function run(job: AiReviewJob, items: AiReviewJobItem[]) {
    const byLocale = new Map<string, AiReviewJobItem[]>()
    for (const item of items) {
      byLocale.set(item.locale, [...(byLocale.get(item.locale) ?? []), item])
    }
    const blocks = [...byLocale].flatMap(([locale, list]) =>
      chunk(list, blockSize).map((block) => runBlock(job, locale, block))
    )
    void Promise.all(blocks)
      .then(() => undefined)
      .catch((error: unknown) => {
        console.error(`[ai-review] job ${job.id} failed`, error)
        emit(job, 'error', {
          message: error instanceof Error ? error.message : String(error),
        })
      })
      .finally(() => {
        if (job.state === 'cancelled') return
        job.state = 'done'
        job.finishedAt = now()
        emit(job, 'done', { state: job.state, ...countReviewItems(job.items) })
      })
  }

  return {
    start(params: {
      projectId: number
      userId: number | null
      model: string
      sourceLocale: string
      plan: AiReviewPlanItem[]
    }): AiReviewJob {
      sweep()
      const items: AiReviewJobItem[] = params.plan.map(({ cached, ...cell }) => {
        const base: AiReviewJobItem = {
          ...cell,
          id: reviewItemId(cell.keyId, cell.locale),
          status: 'pending',
          cached: false,
          applied: false,
        }
        if (!cached) return base
        return {
          ...base,
          status: 'done',
          verdict: cached.verdict,
          reason: cached.reason,
          suggestion: cached.suggestion,
          cached: true,
        }
      })
      const job: AiReviewJob = {
        id: randomUUID(),
        projectId: params.projectId,
        userId: params.userId,
        model: params.model,
        sourceLocale: params.sourceLocale,
        state: 'running',
        createdAt: now(),
        finishedAt: null,
        items,
        events: [],
      }
      jobs.set(job.id, job)
      for (const item of items) {
        if (item.status === 'done') emit(job, 'item', item)
      }
      emitProgress(job)
      const pending = items.filter((item) => item.status === 'pending')
      if (!pending.length) {
        job.state = 'done'
        job.finishedAt = now()
        emit(job, 'done', { state: job.state, ...countReviewItems(job.items) })
      } else {
        run(job, pending)
      }
      return job
    },

    get(projectId: number, jobId: string): AiReviewJob | undefined {
      sweep()
      const job = jobs.get(jobId)
      return job?.projectId === projectId ? job : undefined
    },

    /** Items already answered stay; the ones not yet sent are never sent. */
    cancel(job: AiReviewJob) {
      if (job.state !== 'running') return
      job.state = 'cancelled'
      job.finishedAt = now()
      emit(job, 'done', { state: job.state, ...countReviewItems(job.items) })
    },

    /** Events from `from` on, then every later one until `unsubscribe`. */
    subscribe(job: AiReviewJob, from: number, onEvent: (event: AiReviewEvent) => void) {
      for (const event of job.events.slice(from)) onEvent(event)
      const set = listeners.get(job.id) ?? new Set()
      set.add(onEvent)
      listeners.set(job.id, set)
      return () => {
        set.delete(onEvent)
      }
    },
  }
}
