import { describe, expect, it } from 'vitest'
import { AgentError } from '#server/libs/agent/AbstractAgent'
import {
  buildReviewUserTurn,
  parseReviewContent,
  type ReviewItem,
} from '#server/libs/agent/TranslationReviewAgent'
import { readClientConfig, resolveModel } from '#server/libs/agent/OpenAIAgent'
import { loadAgentPrompt } from '#server/libs/agent/prompt'
import { reviewInputFingerprint, selectReviewCells } from '#server/helper/ai-review'
import { createAiReviewJobs } from '#server/helper/ai-review-jobs'

const items: ReviewItem[] = [
  {
    id: '1:zh_cn',
    source: 'Save changes',
    translation: '保存变更',
    oldSource: 'Save change',
  },
  { id: '2:zh_cn', source: 'Delete 3 files?', translation: '删除文件？' },
]

describe('review prompt and user turn', () => {
  it('ships the review prompt file', async () => {
    const prompt = await loadAgentPrompt('translation-review')
    expect(prompt).toContain('still-valid')
    expect(prompt).toContain('needs-update')
    expect(prompt).toContain('JSON')
  })

  it('puts source, translation and oldSource in the user turn', () => {
    const turn = buildReviewUserTurn({
      sourceLocale: 'en',
      targetLocale: 'zh_cn',
      items,
    })
    expect(turn.role).toBe('user')
    const content = String(turn.content)
    expect(content).toContain('Source locale: en')
    expect(content).toContain('Target locale: zh_cn')
    expect(content).toContain('"oldSource":"Save change"')
    expect(content).toContain('"translation":"删除文件？"')
  })
})

describe('parseReviewContent', () => {
  it('maps answers by id and keeps input order', () => {
    const content = JSON.stringify([
      { id: '2:zh_cn', verdict: 'needs-update', reason: 'Count added.' },
      { id: '1:zh_cn', verdict: 'still-valid', reason: 'Typo only.' },
    ])
    expect(parseReviewContent(content, items)).toEqual([
      { id: '1:zh_cn', verdict: 'still-valid', reason: 'Typo only.', suggestion: null },
      { id: '2:zh_cn', verdict: 'needs-update', reason: 'Count added.', suggestion: null },
    ])
  })

  it('marks missing or invalid verdicts null instead of failing the block', () => {
    const content = JSON.stringify([
      { id: '1:zh_cn', verdict: 'maybe', reason: 'nope' },
    ])
    expect(parseReviewContent(content, items)).toEqual([
      { id: '1:zh_cn', verdict: null, reason: null, suggestion: null },
      { id: '2:zh_cn', verdict: null, reason: null, suggestion: null },
    ])
  })

  it('strips fences the model wrapped around the array', () => {
    const content =
      'Here you go:\n```json\n[{"id":"1:zh_cn","verdict":"unsure","reason":"Ambiguous."}]\n```'
    expect(parseReviewContent(content, items)[0]).toEqual({
      id: '1:zh_cn',
      verdict: 'unsure',
      reason: 'Ambiguous.',
      suggestion: null,
    })
  })

  it('keeps a revised translation for needs-update and drops it for still-valid', () => {
    const content = JSON.stringify([
      {
        id: '1:zh_cn',
        verdict: 'still-valid',
        reason: 'Still fits.',
        translation: '保存变更',
      },
      {
        id: '2:zh_cn',
        verdict: 'needs-update',
        reason: 'Count added.',
        translation: '删除 3 个文件？',
      },
    ])
    expect(parseReviewContent(content, items)).toEqual([
      { id: '1:zh_cn', verdict: 'still-valid', reason: 'Still fits.', suggestion: null },
      {
        id: '2:zh_cn',
        verdict: 'needs-update',
        reason: 'Count added.',
        suggestion: '删除 3 个文件？',
      },
    ])
  })

  it('drops a suggestion identical to the existing translation', () => {
    const content = JSON.stringify([
      {
        id: '2:zh_cn',
        verdict: 'needs-update',
        reason: 'Same text.',
        translation: '删除文件？',
      },
    ])
    expect(parseReviewContent(content, items)[1]).toEqual({
      id: '2:zh_cn',
      verdict: 'needs-update',
      reason: 'Same text.',
      suggestion: null,
    })
  })

  it('throws an upstream AgentError when the answer is not JSON', () => {
    expect(() => parseReviewContent('not json', items)).toThrow(AgentError)
  })
})

describe('review provider config', () => {
  it('borrows the translation provider settings by default', () => {
    expect(
      resolveModel('translation-review', {
        NUXT_OPENAI_TRANSLATION_MODEL: 'trans-model',
      })
    ).toBe('trans-model')
    expect(
      readClientConfig('translation-review', {
        NUXT_OPENAI_TRANSLATION_API_KEY: 'trans-key',
        NUXT_OPENAI_TRANSLATION_BASE_URL: 'https://example.test/v1',
      })
    ).toEqual({
      apiKey: 'trans-key',
      baseURL: 'https://example.test/v1',
    })
  })

  it('lets review-specific values override the translation ones', () => {
    expect(
      resolveModel('translation-review', {
        NUXT_OPENAI_TRANSLATION_MODEL: 'trans-model',
        NUXT_OPENAI_TRANSLATION_REVIEW_MODEL: 'review-model',
      })
    ).toBe('review-model')
    expect(
      readClientConfig('translation-review', {
        NUXT_OPENAI_TRANSLATION_API_KEY: 'trans-key',
        NUXT_OPENAI_TRANSLATION_REVIEW_API_KEY: 'review-key',
      })?.apiKey
    ).toBe('review-key')
  })

  it('falls back to the shared values when neither feature has one', () => {
    expect(
      resolveModel('translation-review', { NUXT_OPENAI_MODEL: 'shared' })
    ).toBe('shared')
    expect(
      readClientConfig('translation-review', { NUXT_OPENAI_API_KEY: 'shared' })
        ?.apiKey
    ).toBe('shared')
  })
})

describe('selectReviewCells', () => {
  const key = {
    id: 7,
    key: 'btn.save',
    fingerprint: 'new-fp',
    locales: [
      { locale: 'en', draftText: 'Save changes', publishedText: 'Save changes', sourceFingerprint: '', sourceSnapshot: '' },
      { locale: 'ja', draftText: '保存', publishedText: '保存', sourceFingerprint: 'old-fp', sourceSnapshot: 'Save change' },
      { locale: 'zh_cn', draftText: '保存', publishedText: '保存', sourceFingerprint: 'new-fp', sourceSnapshot: 'Save changes' },
    ],
  }

  it('picks only outdated cells and carries both source sentences', () => {
    expect(selectReviewCells([key], { sourceLocale: 'en' })).toEqual([
      {
        keyId: 7,
        key: 'btn.save',
        locale: 'ja',
        source: 'Save changes',
        translation: '保存',
        oldSource: 'Save change',
      },
    ])
  })

  it('honours the locale filter', () => {
    expect(selectReviewCells([key], { sourceLocale: 'en', locales: ['zh_cn'] })).toEqual([])
  })

  it('skips keys whose source is pending or missing', () => {
    expect(
      selectReviewCells(
        [
          {
            ...key,
            locales: key.locales.map((row) =>
              row.locale === 'en' ? { ...row, draftText: 'Save now' } : row
            ),
          },
          {
            ...key,
            id: 8,
            locales: key.locales.map((row) =>
              row.locale === 'en' ? { ...row, draftText: '' } : row
            ),
          },
        ],
        { sourceLocale: 'en' }
      )
    ).toEqual([])
  })
})

describe('reviewInputFingerprint', () => {
  const base = {
    sourceLocale: 'en',
    locale: 'ja',
    source: 'Save changes',
    oldSource: 'Save change',
    translation: '保存',
    model: 'm',
  }

  it('is stable for the same inputs', () => {
    expect(reviewInputFingerprint(base)).toBe(reviewInputFingerprint({ ...base }))
  })

  it('changes when the source, old source, translation or model changes', () => {
    const fp = reviewInputFingerprint(base)
    expect(reviewInputFingerprint({ ...base, source: 'Save' })).not.toBe(fp)
    expect(reviewInputFingerprint({ ...base, oldSource: 'Save' })).not.toBe(fp)
    expect(reviewInputFingerprint({ ...base, translation: '保存する' })).not.toBe(fp)
    expect(reviewInputFingerprint({ ...base, model: 'other' })).not.toBe(fp)
  })
})

describe('createAiReviewJobs', () => {
  function waitDone(
    jobs: ReturnType<typeof createAiReviewJobs>,
    job: ReturnType<ReturnType<typeof createAiReviewJobs>['start']>
  ) {
    return new Promise<void>((resolve) => {
      jobs.subscribe(job, 0, (event) => {
        if (event.event === 'done') resolve()
      })
    })
  }

  const plan = selectReviewCells(
    [
      {
        id: 1,
        key: 'k',
        fingerprint: 'new',
        locales: [
          { locale: 'en', draftText: 'Save changes', publishedText: 'Save changes' },
          { locale: 'ja', draftText: '保存', publishedText: '保存', sourceFingerprint: 'old', sourceSnapshot: 'Save change' },
          { locale: 'zh_cn', draftText: '保存', publishedText: '保存', sourceFingerprint: 'old', sourceSnapshot: 'Save change' },
        ],
      },
    ],
    { sourceLocale: 'en' }
  )

  it('records verdicts and counts them', async () => {
    const jobs = createAiReviewJobs({
      review: async (params) =>
        params.items.map((item) => ({
          id: item.id,
          verdict: item.id === '1:ja' ? 'still-valid' : 'needs-update',
          reason: 'because',
          suggestion: item.id === '1:ja' ? null : '新しい訳',
        })),
    })
    const job = jobs.start({
      projectId: 1,
      userId: 2,
      model: 'm',
      sourceLocale: 'en',
      plan,
    })
    await waitDone(jobs, job)
    expect(job.state).toBe('done')
    expect(job.items.map((item) => item.verdict)).toEqual([
      'still-valid',
      'needs-update',
    ])
    expect(job.items.map((item) => item.suggestion)).toEqual([null, '新しい訳'])
    expect(jobs.get(1, job.id)?.items[0]?.status).toBe('done')
  })

  it('marks an item as error when the model returns no verdict', async () => {
    const jobs = createAiReviewJobs({
      review: async (params) =>
        params.items.map((item) => ({
          id: item.id,
          verdict: null,
          reason: null,
          suggestion: null,
        })),
    })
    const job = jobs.start({
      projectId: 1,
      userId: 2,
      model: 'm',
      sourceLocale: 'en',
      plan,
    })
    await waitDone(jobs, job)
    expect(job.items.every((item) => item.status === 'error')).toBe(true)
  })

  it('serves cached verdicts without calling the model', async () => {
    let calls = 0
    const jobs = createAiReviewJobs({
      review: async () => {
        calls++
        return []
      },
    })
    const job = jobs.start({
      projectId: 1,
      userId: 2,
      model: 'm',
      sourceLocale: 'en',
      plan: [
        {
          ...plan[0]!,
          cached: {
            verdict: 'still-valid',
            reason: 'stored reason',
            suggestion: null,
          },
        },
      ],
    })
    await waitDone(jobs, job)
    expect(calls).toBe(0)
    expect(job.state).toBe('done')
    expect(job.items[0]).toMatchObject({
      status: 'done',
      verdict: 'still-valid',
      reason: 'stored reason',
      cached: true,
    })
  })

  it('saves fresh verdicts with their input fingerprint and model', async () => {
    const saved: unknown[] = []
    const jobs = createAiReviewJobs({
      review: async (params) =>
        params.items.map((item) => ({
          id: item.id,
          verdict: 'still-valid' as const,
          reason: 'ok',
          suggestion: null,
        })),
      save: async (entries) => {
        saved.push(...entries)
      },
    })
    const job = jobs.start({
      projectId: 1,
      userId: 2,
      model: 'm',
      sourceLocale: 'en',
      plan: [{ ...plan[0]!, inputFingerprint: 'fp-1' }],
    })
    await waitDone(jobs, job)
    expect(saved).toEqual([
      {
        keyId: 1,
        locale: 'ja',
        inputFingerprint: 'fp-1',
        verdict: 'still-valid',
        reason: 'ok',
        suggestion: null,
        model: 'm',
      },
    ])
  })
})
