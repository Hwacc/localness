import { describe, expect, it } from 'vitest'
import {
  isSourceSettled,
  isTranslationOutdated,
  outdatedLocalesOf,
} from '#shared/utils/outdated'

const base = {
  locale: 'ja',
  sourceLocale: 'en',
  draftText: '保存',
  publishedText: '保存',
  sourceFingerprint: 'old',
  keyFingerprint: 'new',
}

describe('isSourceSettled', () => {
  it('is settled only when the source is published without a pending edit', () => {
    const en = (draftText: string | null, publishedText: string | null) => [
      { locale: 'en', draftText, publishedText },
    ]
    expect(isSourceSettled(en('Save', 'Save'), 'en')).toBe(true)
    expect(isSourceSettled(en('Save now', 'Save'), 'en')).toBe(false)
    expect(isSourceSettled(en('Save', null), 'en')).toBe(false)
    expect(isSourceSettled([], 'en')).toBe(false)
  })
})

describe('isTranslationOutdated', () => {
  it('marks a translation written against an older source sentence', () => {
    expect(isTranslationOutdated(base)).toBe(true)
  })

  it('is fresh when the stamp matches the current source', () => {
    expect(isTranslationOutdated({ ...base, sourceFingerprint: 'new' })).toBe(false)
  })

  it('ignores the source locale', () => {
    expect(isTranslationOutdated({ ...base, locale: 'en' })).toBe(false)
  })

  it('ignores translations while the source is pending', () => {
    expect(isTranslationOutdated({ ...base, sourcePending: true })).toBe(false)
  })

  it('ignores a translation with its own pending edit', () => {
    expect(isTranslationOutdated({ ...base, draftText: '保存する' })).toBe(false)
  })

  it('ignores an empty translation — missing is not outdated', () => {
    expect(
      isTranslationOutdated({ ...base, draftText: '', publishedText: null })
    ).toBe(false)
  })
})

describe('outdatedLocalesOf', () => {
  const key = {
    fingerprint: 'new',
    locales: [
      { locale: 'en', draftText: 'Save', publishedText: 'Save', sourceFingerprint: '' },
      { locale: 'ja', draftText: '保存', publishedText: '保存', sourceFingerprint: 'old' },
      { locale: 'zh_cn', draftText: '保存', publishedText: '保存', sourceFingerprint: 'new' },
      { locale: 'fr', draftText: '', publishedText: '', sourceFingerprint: 'old' },
    ],
  }

  it('returns only the requested locales that are currently outdated', () => {
    expect(outdatedLocalesOf(key, ['ja', 'zh_cn', 'fr'], 'en')).toEqual(['ja'])
  })

  it('keeps a locale outdated while another translation has a draft', () => {
    const locales = key.locales.map((row) =>
      row.locale === 'zh_cn' ? { ...row, draftText: '存' } : row
    )
    expect(outdatedLocalesOf({ ...key, locales }, ['ja'], 'en')).toEqual(['ja'])
  })

  it('returns nothing while the source has a pending edit', () => {
    const locales = key.locales.map((row) =>
      row.locale === 'en' ? { ...row, draftText: 'Save now' } : row
    )
    expect(outdatedLocalesOf({ ...key, locales }, ['ja'], 'en')).toEqual([])
  })

  it('ignores locales the key has no row for', () => {
    expect(outdatedLocalesOf(key, ['ja', 'de'], 'en')).toEqual(['ja'])
  })
})
