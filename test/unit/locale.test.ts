import { describe, expect, it } from 'vitest'
import {
  bcp47ToLocale,
  isLocaleCode,
  localeCodeError,
  localeDisplayName,
  localeFlagIcon,
  localeForModel,
  localeMeta,
  localeShort,
  localeToBcp47,
  normalizeLocaleList,
  packProjectLocales,
  parseLocales,
  parseLocaleLabels,
  readLocaleConfig,
  reviewLocaleChange,
} from '#shared/utils/locale'
import { DEFAULT_LOCALES } from '#shared/constants'
import {
  localeToRemote,
  remoteToLocale,
} from '#server/libs/git-sync/layouts/lilt-swbu/locale-map'

describe('locale codes', () => {
  it('accepts lowercase underscore codes and rejects BCP-47', () => {
    expect(isLocaleCode('en')).toBe(true)
    expect(isLocaleCode('zh_cn')).toBe(true)
    expect(isLocaleCode('pt_br')).toBe(true)
    expect(isLocaleCode('zh_hans')).toBe(true)
    expect(isLocaleCode('zh-CN')).toBe(false)
    expect(isLocaleCode('ZH_CN')).toBe(false)
    expect(isLocaleCode('e')).toBe(false)
    expect(localeCodeError('zh-cn')).toMatch(/zh-CN is not a code/)
    expect(localeCodeError('')).toMatch(/Enter a locale code/)
  })

  it('normalizes a list and keeps the first of a duplicate', () => {
    expect(normalizeLocaleList([' EN ', 'zh_cn', 'en'])).toEqual({
      ok: true,
      codes: ['en', 'zh_cn'],
    })
    expect(normalizeLocaleList(['zh-CN']).ok).toBe(false)
    expect(normalizeLocaleList([]).ok).toBe(false)
  })
})

describe('locale metadata', () => {
  it('uses the LILT pairs and derives the rest', () => {
    expect(localeToBcp47('en')).toBe('en-US')
    expect(localeToBcp47('pt')).toBe('pt-BR')
    expect(localeToBcp47('zh_cn')).toBe('zh-CN')
    expect(localeToBcp47('zh_tw')).toBe('zh-TW')
    expect(localeToBcp47('pt_pt')).toBe('pt-PT')
    expect(localeToBcp47('zh_hk')).toBe('zh-HK')
    expect(localeToBcp47('zh_hans')).toBe('zh-Hans')
    expect(localeToBcp47('sv')).toBe('sv')
  })

  it('inverts a tag back to a project code', () => {
    expect(bcp47ToLocale('en-US')).toBe('en')
    expect(bcp47ToLocale('PT-br')).toBe('pt')
    expect(bcp47ToLocale('zh-CN')).toBe('zh_cn')
    expect(bcp47ToLocale('sv-SE')).toBe('sv_se')
    expect(bcp47ToLocale('not a locale')).toBeNull()
  })

  it('derives a flag from the region and a globe otherwise', () => {
    expect(localeFlagIcon('zh_cn')).toBe('i-circle-flags:cn')
    expect(localeFlagIcon('zh_tw')).toBe('i-circle-flags:tw')
    expect(localeFlagIcon('en')).toBe('i-circle-flags:us')
    expect(localeFlagIcon('pt')).toBe('i-circle-flags:br')
    expect(localeFlagIcon('ja')).toBe('i-circle-flags:jp')
    expect(localeFlagIcon('sv')).toBe('i-lucide:globe')
    expect(localeFlagIcon('es_419')).toBe('i-lucide:globe')
  })

  it('names a code in English and lets an override win', () => {
    expect(localeDisplayName('en').toLowerCase()).toContain('english')
    expect(localeDisplayName('zh_cn')).not.toBe('zh_cn')
    expect(localeDisplayName('sv', 'Svenska')).toBe('Svenska')
    expect(localeShort('en')).toBe('Eng')
    expect(localeShort('zh_cn')).toBe('ZhC')
    expect(localeShort('zh_tw')).toBe('ZhT')
    expect(localeMeta('sv').icon).toBe('i-lucide:globe')
    expect(localeForModel('zh_cn')).toContain('zh_cn')
    expect(localeForModel('zh_cn')).toContain('zh-CN')
  })
})

describe('stored locale config', () => {
  it('keeps a legacy string array and packs overrides beside the codes', () => {
    expect(parseLocales(['ja', 'en'])).toEqual(['ja', 'en'])
    expect(parseLocales(['ja', 7, 'en'])).toEqual(['ja', 'en'])
    expect(parseLocales(undefined)).toEqual([...DEFAULT_LOCALES])
    expect(readLocaleConfig(['ja', 7, 'en']).codes).toEqual(['ja', 'en'])
    const packed = packProjectLocales(['en', 'zh_cn'], {
      zh_cn: ' Simplified ',
      fr: 'dropped',
      en: '   ',
    })
    expect(packed).toEqual({ codes: ['en', 'zh_cn'], labels: { zh_cn: 'Simplified' } })
    expect(parseLocales(packed)).toEqual(['en', 'zh_cn'])
    expect(parseLocaleLabels(packed)).toEqual({ zh_cn: 'Simplified' })
    expect(packProjectLocales(['en'], { en: '  ' })).toEqual(['en'])
  })
})

describe('locale change guard', () => {
  const counts = [
    { locale: 'fr', count: 4 },
    { locale: 'de', count: 0 },
  ]

  it('refuses a source language that is not in the list', () => {
    const review = reviewLocaleChange({
      previous: ['en', 'fr'],
      next: ['fr'],
      sourceLocale: 'en',
      counts,
      acknowledged: true,
    })
    expect(review.ok).toBe(false)
    if (review.ok) return
    expect(review.status).toBe(400)
  })

  it('requires confirmation before hiding a language that has text', () => {
    const blocked = reviewLocaleChange({
      previous: ['en', 'fr', 'de'],
      next: ['en', 'de'],
      sourceLocale: 'en',
      counts,
      acknowledged: false,
    })
    expect(blocked.ok).toBe(false)
    if (blocked.ok) return
    expect(blocked.status).toBe(409)
    expect(blocked.affected).toEqual([{ locale: 'fr', count: 4 }])
    expect(blocked.message).toContain('fr (4)')

    const allowed = reviewLocaleChange({
      previous: ['en', 'fr', 'de'],
      next: ['en', 'de'],
      sourceLocale: 'en',
      counts,
      acknowledged: true,
    })
    expect(allowed.ok).toBe(true)
  })

  it('drops a language with no text without confirmation', () => {
    expect(
      reviewLocaleChange({
        previous: ['en', 'de'],
        next: ['en'],
        sourceLocale: 'en',
        counts,
        acknowledged: false,
      }).ok
    ).toBe(true)
  })
})

describe('LILT locale map', () => {
  it('round-trips built-in and custom codes', () => {
    expect(localeToRemote('en')).toBe('en-US')
    expect(localeToRemote('zh_cn')).toBe('zh-CN')
    expect(localeToRemote('pt_pt')).toBe('pt-PT')
    expect(localeToRemote('sv')).toBe('sv')
    expect(localeToRemote('en', { en: 'en-GB' })).toBe('en-GB')
    expect(remoteToLocale('en-US')).toBe('en')
    expect(remoteToLocale('zh-CN')).toBe('zh_cn')
    expect(remoteToLocale('sv-SE')).toBe('sv_se')
    expect(remoteToLocale('zt-TW')).toBe('zh_tw')
    expect(remoteToLocale('en-GB', { en: 'en-GB' })).toBe('en')
    expect(remoteToLocale('nope')).toBeNull()
  })
})
