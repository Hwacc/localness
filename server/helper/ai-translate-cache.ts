import { createHash } from 'node:crypto'

export interface AiTranslateCacheOptions {
  ttlMs?: number
  maxEntries?: number
  now?: () => number
}

const DEFAULT_TTL_MS = 30 * 60 * 1000
const DEFAULT_MAX_ENTRIES = 5000

/**
 * Process-memory cache of raw model translations, keyed per cell input. Not
 * shared across instances and lost on restart on purpose: it only saves model
 * calls while the same inputs are still around.
 */
export function createAiTranslateCache(options: AiTranslateCacheOptions = {}) {
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES
  const now = options.now ?? Date.now
  const entries = new Map<string, { text: string; expiresAt: number }>()

  function sweep() {
    const at = now()
    for (const [key, entry] of entries) {
      if (entry.expiresAt <= at) entries.delete(key)
    }
  }

  function get(key: string) {
    sweep()
    return entries.get(key)?.text
  }

  function set(key: string, text: string) {
    sweep()
    entries.delete(key)
    entries.set(key, { text, expiresAt: now() + ttlMs })
    while (entries.size > maxEntries) {
      const oldest = entries.keys().next().value
      if (oldest === undefined) break
      entries.delete(oldest)
    }
  }

  function remove(keys: string[]) {
    for (const key of keys) entries.delete(key)
  }

  function clear() {
    entries.clear()
  }

  function size() {
    sweep()
    return entries.size
  }

  return { get, set, remove, clear, size }
}

export type AiTranslateCache = ReturnType<typeof createAiTranslateCache>

/** Stable hash of everything the model is sent for one cell. */
export function aiTranslateCacheKey(input: {
  projectId: number
  model: string
  sourceLocale: string
  keyId: number
  key: string
  locale: string
  source: string
  other?: Record<string, string>
}) {
  const other = Object.entries(input.other ?? {}).sort(([a], [b]) =>
    a.localeCompare(b)
  )
  return createHash('sha256')
    .update(
      JSON.stringify([
        input.projectId,
        input.model,
        input.sourceLocale,
        input.keyId,
        input.key,
        input.locale,
        input.source,
        other,
      ])
    )
    .digest('hex')
}

export const aiTranslateCache = createAiTranslateCache()
