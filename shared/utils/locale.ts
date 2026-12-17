import { localeToLanguageTag } from '../contract/locale-file'
import { DEFAULT_LOCALES, LILT_DEFAULT_LOCALE_MAP } from '../constants'


export const LOCALE_CODE_RE = /^[a-z]{2,3}(_[a-z0-9]{2,8})*$/

export const LOCALE_CODE_MAX = 32
export const LOCALE_LABEL_MAX = 80
export const LOCALE_LIST_MAX = 100

export const LOCALE_GLOBE_ICON = 'i-lucide:globe'

export type LocaleMeta = {
  value: string
  label: string
  short: string
  icon: string
  bcp47: string
}

export type LocaleTextCount = {
  locale: string
  count: number
}

export type LocaleConfig = {
  /**
   * `null` when the stored value is not a locale list. An empty array is a
   * real list — callers that treat "unreadable" as "no filter" need the
   * difference.
   */
  codes: string[] | null
  labels: Record<string, string>
}

export function isLocaleCode(code: string): boolean {
  return code.length <= LOCALE_CODE_MAX && LOCALE_CODE_RE.test(code)
}

export function localeCodeError(code: string): string | null {
  if (!code) return 'Enter a locale code'
  if (code.length > LOCALE_CODE_MAX) return 'Locale code is too long'
  if (code.includes('-') || /[A-Z]/.test(code)) {
    return 'Use a lowercase code with underscores, such as zh_cn. zh-CN is not a code.'
  }
  if (!isLocaleCode(code)) {
    return 'Use a lowercase code with underscores, such as zh_cn or pt_br.'
  }
  return null
}

export function normalizeLocaleList(
  codes: string[]
): { ok: true; codes: string[] } | { ok: false; message: string } {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of codes) {
    const code = raw.trim().toLowerCase()
    const error = localeCodeError(code)
    if (error) return { ok: false, message: error }
    if (seen.has(code)) continue
    seen.add(code)
    out.push(code)
  }
  if (!out.length) return { ok: false, message: 'Pick at least one language' }
  if (out.length > LOCALE_LIST_MAX) {
    return { ok: false, message: `A project can have at most ${LOCALE_LIST_MAX} languages` }
  }
  return { ok: true, codes: out }
}

export function localeToBcp47(code: string): string {
  return LILT_DEFAULT_LOCALE_MAP[code] ?? localeToLanguageTag(code)
}

export function bcp47ToLocale(tag: string): string | null {
  const trimmed = tag.trim()
  if (!trimmed) return null
  const folded = trimmed.toLowerCase()
  const known = Object.entries(LILT_DEFAULT_LOCALE_MAP).find(
    ([, bcp]) => bcp.toLowerCase() === folded
  )
  if (known) return known[0]
  const code = folded.replace(/-/g, '_')
  return isLocaleCode(code) ? code : null
}

let languageNames: Intl.DisplayNames | undefined

function displayNames(): Intl.DisplayNames {
  languageNames ??= new Intl.DisplayNames(['en'], { type: 'language' })
  return languageNames
}

function named(tag: string): string | null {
  try {
    const label = displayNames().of(tag)
    if (label && label.toLowerCase() !== tag.toLowerCase()) return label
  } catch {
    // Intl throws on a tag it refuses. The code is still showable.
  }
  return null
}

export function localeDisplayName(code: string, override?: string | null): string {
  const custom = override?.trim()
  if (custom) return custom
  return named(localeToBcp47(code)) ?? code
}

export function localeNameAliases(code: string, override?: string | null): string[] {
  const names = new Set<string>()
  const custom = override?.trim()
  if (custom) names.add(custom)
  const full = named(localeToBcp47(code))
  if (full) names.add(full)
  const language = localeToBcp47(code).split('-')[0]
  if (language) {
    const short = named(language)
    if (short) names.add(short)
  }
  return [...names]
}

export function localeShort(code: string): string {
  const parts = code.split('_').filter(Boolean)
  if (parts.length <= 1) {
    const language = localeToBcp47(code).split('-')[0] ?? code
    const word = (named(language) ?? code).replace(/[^A-Za-z]/g, '')
    if (word.length >= 3) {
      return word[0]!.toUpperCase() + word.slice(1, 3).toLowerCase()
    }
    const head = parts[0] ?? code
    return head.slice(0, 1).toUpperCase() + head.slice(1, 3)
  }
  const head = parts[0]!
  const tail = parts[parts.length - 1]!
  return (
    head.slice(0, 1).toUpperCase() + head.slice(1, 2) + tail.slice(0, 1).toUpperCase()
  )
}

function regionOf(bcp47: string): string | null {
  for (const part of bcp47.split('-').slice(1)) {
    if (/^[A-Z]{2}$/.test(part) || /^\d{3}$/.test(part)) return part
  }
  return null
}

export function localeFlagIcon(code: string): string {
  const region = regionOf(localeToBcp47(code))
  if (!region || !/^[A-Z]{2}$/.test(region)) return LOCALE_GLOBE_ICON
  return `i-circle-flags:${region.toLowerCase()}`
}

export function localeMeta(code: string, override?: string | null): LocaleMeta {
  const label = localeDisplayName(code, override)
  return {
    value: code,
    label,
    short: localeShort(code),
    icon: localeFlagIcon(code),
    bcp47: localeToBcp47(code),
  }
}

export function localeForModel(code: string): string {
  return `${code} (${localeToBcp47(code)}, ${localeDisplayName(code)})`
}

export function builtinLocaleCatalog(): LocaleMeta[] {
  return DEFAULT_LOCALES.map((code) => localeMeta(code))
}

function readLabels(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value !== 'string' || !isLocaleCode(key)) continue
    const label = value.trim()
    if (label) out[key] = label
  }
  return out
}

export function readLocaleConfig(raw: unknown): LocaleConfig {
  if (typeof raw === 'string') {
    try {
      return readLocaleConfig(JSON.parse(raw))
    } catch {
      return { codes: null, labels: {} }
    }
  }
  if (Array.isArray(raw)) {
    const codes = raw.filter((item): item is string => typeof item === 'string')
    return { codes: codes.length ? codes : null, labels: {} }
  }
  if (raw && typeof raw === 'object') {
    const body = raw as { codes?: unknown; labels?: unknown }
    if (Array.isArray(body.codes)) {
      return {
        codes: body.codes.filter((item): item is string => typeof item === 'string'),
        labels: readLabels(body.labels),
      }
    }
  }
  return { codes: null, labels: {} }
}

export function parseLocales(raw: unknown): string[] {
  return readLocaleConfig(raw).codes ?? [...DEFAULT_LOCALES]
}

export function parseLocaleLabels(raw: unknown): Record<string, string> {
  return readLocaleConfig(raw).labels
}

export function presentProjectLocales(raw: unknown): {
  locales: string[]
  localeLabels: Record<string, string>
} {
  return {
    locales: parseLocales(raw),
    localeLabels: parseLocaleLabels(raw),
  }
}

export function presentSettings<T extends { locales?: unknown }>(
  settings: T
): T & { locales: string[]; localeLabels: Record<string, string> } {
  const presented = presentProjectLocales(settings.locales)
  return { ...settings, ...presented }
}

/** Writes a string array when nothing is overridden, so old readers keep working. */
export function packProjectLocales(
  codes: string[],
  labels?: Record<string, string> | null
): string[] | { codes: string[]; labels: Record<string, string> } {
  const kept: Record<string, string> = {}
  for (const code of codes) {
    const label = labels?.[code]?.trim()
    if (label) kept[code] = label.slice(0, LOCALE_LABEL_MAX)
  }
  if (!Object.keys(kept).length) return codes
  return { codes, labels: kept }
}

export function localeRemovalConflict(input: {
  previous: string[]
  next: string[]
  counts: LocaleTextCount[]
  acknowledged: boolean
}): LocaleTextCount[] {
  if (input.acknowledged) return []
  const dropped = new Set(
    input.previous.filter((code) => !input.next.includes(code))
  )
  return input.counts.filter((row) => dropped.has(row.locale) && row.count > 0)
}

export function reviewLocaleChange(input: {
  previous: string[]
  next: string[]
  sourceLocale: string
  counts: LocaleTextCount[]
  acknowledged: boolean
}):
  | { ok: true }
  | {
      ok: false
      status: 400 | 409
      message: string
      affected?: LocaleTextCount[]
    } {
  if (!input.next.includes(input.sourceLocale)) {
    return {
      ok: false,
      status: 400,
      message: `Source language must be one of the project's locales: ${input.sourceLocale}`,
    }
  }
  const affected = localeRemovalConflict(input)
  if (affected.length) {
    const detail = affected
      .map((row) => `${row.locale} (${row.count})`)
      .join(', ')
    return {
      ok: false,
      status: 409,
      message: `These languages still have text: ${detail}. Confirm removal to hide it from the project.`,
      affected,
    }
  }
  return { ok: true }
}
