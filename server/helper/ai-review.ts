import { fpTranslation } from '#shared/utils'
import { outdatedLocalesOf } from '#shared/utils/outdated'

export interface ReviewKey {
  id: number
  key: string
  fingerprint?: string
  locales: Array<{
    locale: string
    draftText: string | null
    publishedText: string | null
    sourceFingerprint?: string
    sourceSnapshot?: string
  }>
}

export interface ReviewPlanItem {
  keyId: number
  key: string
  locale: string
  /** The current source sentence. */
  source: string
  /** The existing translation being checked. */
  translation: string
  /** The source sentence this translation was written against, when known. */
  oldSource?: string
}

export interface ReviewRange {
  sourceLocale: string
  /** Only these target locales; omitted means every non-source locale the key has. */
  locales?: string[]
}

/** What the model was shown; any change here makes a stored verdict stale. */
export function reviewInputFingerprint(input: {
  sourceLocale: string
  locale: string
  source: string
  oldSource?: string
  translation: string
  model: string
}) {
  return fpTranslation(
    JSON.stringify([
      input.sourceLocale,
      input.locale,
      input.model,
      input.source,
      input.oldSource ?? '',
      input.translation,
    ])
  )
}

/** The outdated language cells of `keys`, which is what AI review may look at. */
export function selectReviewCells(
  keys: ReviewKey[],
  range: ReviewRange
): ReviewPlanItem[] {
  const cells: ReviewPlanItem[] = []
  for (const key of keys) {
    const sourceText =
      key.locales.find((row) => row.locale === range.sourceLocale)?.draftText ?? ''
    if (!sourceText) continue
    const candidates =
      range.locales ??
      key.locales
        .filter((row) => row.locale !== range.sourceLocale)
        .map((row) => row.locale)
    const outdated = outdatedLocalesOf(
      {
        fingerprint: key.fingerprint ?? '',
        locales: key.locales,
      },
      candidates,
      range.sourceLocale
    )
    for (const locale of outdated) {
      const row = key.locales.find((one) => one.locale === locale)!
      const translation = row.draftText || row.publishedText || ''
      if (!translation) continue
      cells.push({
        keyId: key.id,
        key: key.key,
        locale,
        source: sourceText,
        translation,
        ...(row.sourceSnapshot ? { oldSource: row.sourceSnapshot } : {}),
      })
    }
  }
  return cells
}
