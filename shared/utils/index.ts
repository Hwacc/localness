import type { ID } from '../types'
import clsx from 'clsx'
import { twMerge } from 'tailwind-merge'
import { DEFAULT_LOCALES } from '../constants'
import { fileBaseName, fileExtension } from './file'
import { zID } from '../schemas'

export function cn(...args: any[]) {
  return twMerge(clsx(...args))
}

export async function sleep(ms: number) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

export function validID(id: ID | null | undefined): id is ID {
  return zID.safeParse(id).success
}

/**
 * The project's locale list, as stored in `ProjectSettings.locales`. Anything
 * unreadable falls back to the default set, which is what a project starts on.
 */
export function parseLocales(raw: unknown): string[] {
  if (Array.isArray(raw) && raw.every((v) => typeof v === 'string')) {
    return raw as string[]
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed
    } catch {
      return [...DEFAULT_LOCALES]
    }
  }
  return [...DEFAULT_LOCALES]
}

export const timestampFilename = (file: File) => {
  const timestamp = Date.now()
  const base = fileBaseName(file.name)
  const ext = fileExtension(file.name)
  return ext ? `${base}-${timestamp}.${ext}` : `${base}-${timestamp}`
}

import { formatI18nKeyDisplay } from '../contract/rules'

export {
  UNNAMED_KEY_PREFIX,
  LEGACY_DRAFT_KEY_PREFIX,
  isUnnamedKey,
  fpTranslation,
  formatI18nKeyDisplay,
} from '../contract/rules'

export * from './text-diff'

/**
 * The key to save when it was typed into a field showing the display form, or
 * null when nothing changed. Without it, saving an untouched `__unnamed_…` field
 * would write its five-character preview over the full fingerprint.
 */
export function resolveEditedKey(
  currentKey: string,
  typedValue: string,
): string | null {
  const next = typedValue.trim()
  if (next === currentKey.trim()) return null
  if (next === formatI18nKeyDisplay(currentKey)) return null
  return next
}

/**
 * Any locale published. Such a key's name is live — code and `/bundle` read it —
 * so renaming and deleting wait for an unpublish, even while edited drafts sit
 * on top of the published text.
 */
export function hasPublishedLocale(
  locales: Array<{ publishedText?: string | null }>
): boolean {
  return locales.some((locale) => (locale.publishedText ?? '') !== '')
}

/** Draft = never published, or any locale draft differs from published. */
export function isI18nKeyDraft(
  locales: Array<{ draftText: string | null; publishedText?: string | null }>
) {
  if (!locales.length) return true
  if (!hasPublishedLocale(locales)) return true
  return locales.some(
    (locale) => (locale.draftText ?? '') !== (locale.publishedText ?? '')
  )
}

/**
 * Whether publishing this key would change anything — the mirror of the
 * server's "changed only" clause, which skips a row whose drafts are all empty
 * or already published. Both the row action and the bulk bar's count read it,
 * so a drift here would disagree with what the endpoint actually does.
 */
export function hasUnpublishedDraft(
  locales: Array<{ draftText: string | null; publishedText?: string | null }>
): boolean {
  return locales.some(
    (locale) => (locale.draftText ?? '') !== (locale.publishedText ?? '')
  )
}

/**
 * What a key's badge says. `edited` is the draft overlay: published text is
 * still what export and delivery serve, with unpublished edits on top.
 */
export type I18nKeyStatus = 'draft' | 'edited' | 'published'

export function i18nKeyStatus(
  locales: Array<{ draftText: string | null; publishedText?: string | null }>
): I18nKeyStatus {
  if (!hasPublishedLocale(locales)) return 'draft'
  return hasUnpublishedDraft(locales) ? 'edited' : 'published'
}

export type LocaleDraftWrite =
  | { kind: 'write'; body: Record<string, string> }
  | { kind: 'unchanged' }
  | { kind: 'source-required' }

/**
 * What to send to `POST /api/translation/:id/vue` for one locale cell, or why
 * there is nothing to send. The source locale is the key's original text, and
 * the endpoint refuses to blank it: it ignores an empty source, and reads a
 * `null` as the literal string "null". Believing either one stored the empty
 * value is what left the grid showing a blank source the server never took.
 */
export function localeDraftWrite(input: {
  locale: string
  sourceLocale: string
  value: string
  previous: string
}): LocaleDraftWrite {
  if (input.value === input.previous) return { kind: 'unchanged' }
  if (input.locale === input.sourceLocale && !input.value.trim()) {
    return { kind: 'source-required' }
  }
  return { kind: 'write', body: { [input.locale]: input.value } }
}