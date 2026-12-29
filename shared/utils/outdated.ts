type LocaleText = {
  locale: string
  draftText: string | null
  publishedText?: string | null
}

/**
 * Whether a key's source text is settled enough to judge its translations
 * against: published, with no pending edit on top. A draft in another language
 * does not unsettle it.
 */
export function isSourceSettled(locales: LocaleText[], sourceLocale: string): boolean {
  const source = locales.find((row) => row.locale === sourceLocale)
  const published = source?.publishedText ?? ''
  return published !== '' && (source?.draftText ?? '') === published
}

/**
 * A non-source locale is outdated when its published text was written against
 * a different source sentence. Empty text is "missing" and a pending edit is a
 * draft; neither is outdated.
 */
export function isTranslationOutdated(input: {
  locale: string
  sourceLocale: string
  draftText: string | null
  publishedText?: string | null
  sourceFingerprint: string
  keyFingerprint: string
  /** The source is unpublished or being edited, so nothing is judged against it. */
  sourcePending?: boolean
}): boolean {
  if (input.sourcePending) return false
  if (input.locale === input.sourceLocale) return false
  const published = input.publishedText ?? ''
  if (published === '' || (input.draftText ?? '') !== published) return false
  return input.sourceFingerprint !== input.keyFingerprint
}

/** Which of `locales` currently read as outdated on one key. */
export function outdatedLocalesOf(
  key: {
    fingerprint: string
    locales: Array<LocaleText & { sourceFingerprint?: string }>
  },
  locales: string[],
  sourceLocale: string
): string[] {
  const wanted = new Set(locales)
  const sourcePending = !isSourceSettled(key.locales, sourceLocale)
  return key.locales
    .filter((row) => wanted.has(row.locale))
    .filter((row) =>
      isTranslationOutdated({
        locale: row.locale,
        sourceLocale,
        draftText: row.draftText,
        publishedText: row.publishedText,
        sourceFingerprint: row.sourceFingerprint ?? '',
        keyFingerprint: key.fingerprint,
        sourcePending,
      })
    )
    .map((row) => row.locale)
}
