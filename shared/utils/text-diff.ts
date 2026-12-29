export type DiffSegmentType = 'same' | 'added' | 'removed'

export interface DiffSegment {
  type: DiffSegmentType
  text: string
}

export interface WordDiff {
  /** The old sentence, with the parts dropped from the new one marked `removed`. */
  old: DiffSegment[]
  /** The new sentence, with the parts added since the old one marked `added`. */
  current: DiffSegment[]
}

/** Latin words and numbers, single CJK characters, punctuators, or whitespace runs. */
const TOKEN = /(\s+|[\u3000-\u9fff\u3400-\u4dbf\uac00-\ud7af]|[A-Za-z0-9_]+|[^\sA-Za-z0-9_\u3000-\u9fff\u3400-\u4dbf\uac00-\ud7af])/gu

/** O(n·m) matrix guard: a sentence this long falls back to whole-text segments. */
const MAX_TOKENS = 400

export function tokenizeForDiff(text: string): string[] {
  return text.match(TOKEN) ?? []
}

function push(
  segments: DiffSegment[],
  type: DiffSegmentType,
  text: string
) {
  if (!text) return
  const last = segments[segments.length - 1]
  if (last && last.type === type) last.text += text
  else segments.push({ type, text })
}

/**
 * Word-level diff of two sentences, enough for highlighting what changed in a
 * source text. Pure and dependency-free; equal inputs come back as one `same`
 * segment each side.
 */
export function diffWords(oldText: string, newText: string): WordDiff {
  const a = tokenizeForDiff(oldText)
  const b = tokenizeForDiff(newText)
  const out: WordDiff = { old: [], current: [] }
  if (oldText === newText) {
    push(out.old, 'same', oldText)
    push(out.current, 'same', newText)
    return out
  }
  if (a.length > MAX_TOKENS || b.length > MAX_TOKENS) {
    push(out.old, 'removed', oldText)
    push(out.current, 'added', newText)
    return out
  }

  const dp: number[][] = Array.from({ length: a.length + 1 }, () =>
    Array.from({ length: b.length + 1 }, () => 0)
  )
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i]![j] =
        a[i] === b[j]
          ? dp[i + 1]![j + 1]! + 1
          : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!)
    }
  }

  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push(out.old, 'same', a[i]!)
      push(out.current, 'same', b[j]!)
      i++
      j++
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      push(out.old, 'removed', a[i]!)
      i++
    } else {
      push(out.current, 'added', b[j]!)
      j++
    }
  }
  while (i < a.length) push(out.old, 'removed', a[i++]!)
  while (j < b.length) push(out.current, 'added', b[j++]!)
  return out
}
