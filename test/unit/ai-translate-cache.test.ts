import { describe, expect, it } from 'vitest'
import {
  aiTranslateCacheKey,
  createAiTranslateCache,
} from '#server/helper/ai-translate-cache'

describe('aiTranslateCache', () => {
  it('returns a stored value until its TTL expires', () => {
    let clock = 0
    const cache = createAiTranslateCache({ ttlMs: 1000, now: () => clock })
    cache.set('a', '保存')
    expect(cache.get('a')).toBe('保存')
    clock = 1000
    expect(cache.get('a')).toBeUndefined()
  })

  it('evicts the oldest entry past the capacity', () => {
    const cache = createAiTranslateCache({ maxEntries: 2 })
    cache.set('a', '1')
    cache.set('b', '2')
    cache.set('c', '3')
    expect(cache.get('a')).toBeUndefined()
    expect(cache.get('b')).toBe('2')
    expect(cache.get('c')).toBe('3')
  })

  it('removes entries by key', () => {
    const cache = createAiTranslateCache()
    cache.set('a', '1')
    cache.set('b', '2')
    cache.remove(['a'])
    expect(cache.get('a')).toBeUndefined()
    expect(cache.get('b')).toBe('2')
  })
})

describe('aiTranslateCacheKey', () => {
  const base = {
    projectId: 1,
    model: 'm',
    sourceLocale: 'en',
    keyId: 7,
    key: 'btn.save',
    locale: 'ja',
    source: 'Save changes',
    other: { zh_cn: '保存', fr: 'Enregistrer' },
  }

  it('is stable regardless of the other-locale order', () => {
    expect(aiTranslateCacheKey(base)).toBe(
      aiTranslateCacheKey({
        ...base,
        other: { fr: 'Enregistrer', zh_cn: '保存' },
      })
    )
  })

  it('changes when the cell inputs or model change', () => {
    const key = aiTranslateCacheKey(base)
    expect(aiTranslateCacheKey({ ...base, source: 'Save' })).not.toBe(key)
    expect(aiTranslateCacheKey({ ...base, locale: 'fr' })).not.toBe(key)
    expect(aiTranslateCacheKey({ ...base, model: 'other' })).not.toBe(key)
    expect(
      aiTranslateCacheKey({ ...base, other: { zh_cn: '存储' } })
    ).not.toBe(key)
  })
})
