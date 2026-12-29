import { beforeEach, describe, expect, it, vi } from 'vitest'

type Value = {
  i18nKeyId: number
  locale: string
  draftText: string | null
  publishedText: string | null
  sourceFingerprint: string
  sourceSnapshot: string
}
type Key = {
  id: number
  projectId: number
  key: string
  fingerprint: string
  locales: Value[]
}

const db = vi.hoisted(() => ({
  keys: [] as Key[],
  logs: [] as any[],
  updates: [] as any[],
  dropped: [] as Array<{ i18nKeyId: number; locale: string }>,
}))

vi.mock('#server/libs/prisma', () => {
  const client = {
    projectSettings: {
      findUnique: async () => ({ localeFallback: 'en' }),
    },
    i18nKey: {
      findMany: async ({ where }: any) =>
        db.keys.filter(
          (key) =>
            key.projectId === where.projectId && where.id.in.includes(key.id)
        ),
    },
    localeValue: {
      update: async ({ where, data }: any) => {
        const { i18nKeyId, locale } = where.i18nKeyId_locale
        const key = db.keys.find((one) => one.id === i18nKeyId)!
        const row = key.locales.find((one) => one.locale === locale)!
        Object.assign(row, data)
        db.updates.push({ i18nKeyId, locale, ...data })
        return row
      },
    },
    translationLog: {
      create: async ({ data }: any) => db.logs.push(data),
    },
    aiReviewResult: {
      deleteMany: async ({ where }: any) => {
        db.dropped.push(...(where.OR ?? []))
        return { count: where.OR?.length ?? 0 }
      },
    },
  }
  return {
    default: {
      ...client,
      $transaction: async (run: (tx: typeof client) => Promise<unknown>) =>
        run(client),
    },
  }
})

const { confirmValidLocales } = await import('#server/helper/confirm-valid')

function makeKey(id: number, overrides: Partial<Key> = {}): Key {
  return {
    id,
    projectId: 1,
    key: `k${id}`,
    fingerprint: 'new-fp',
    locales: [
      {
        i18nKeyId: id,
        locale: 'en',
        draftText: 'New source',
        publishedText: 'New source',
        sourceFingerprint: '',
        sourceSnapshot: '',
      },
      {
        i18nKeyId: id,
        locale: 'ja',
        draftText: '古い訳',
        publishedText: '古い訳',
        sourceFingerprint: 'old-fp',
        sourceSnapshot: 'Old source',
      },
      {
        i18nKeyId: id,
        locale: 'zh_cn',
        draftText: '译文',
        publishedText: '译文',
        sourceFingerprint: 'new-fp',
        sourceSnapshot: 'New source',
      },
    ],
    ...overrides,
  }
}

beforeEach(() => {
  db.keys = []
  db.logs = []
  db.updates = []
  db.dropped = []
})

describe('confirmValidLocales', () => {
  it('re-stamps only outdated locales and records the fingerprints', async () => {
    db.keys.push(makeKey(1))
    const result = await confirmValidLocales(
      1,
      [{ id: 1, locales: ['ja', 'zh_cn'] }],
      { userId: 9 }
    )
    expect(result).toEqual({ confirmed: 1, skipped: 1 })
    expect(db.updates).toHaveLength(1)
    expect(db.updates[0]).toMatchObject({
      i18nKeyId: 1,
      locale: 'ja',
      sourceFingerprint: 'new-fp',
      sourceSnapshot: 'New source',
    })
    expect(db.logs).toHaveLength(1)
    expect(db.logs[0]).toMatchObject({
      action: 'CONFIRM_VALID',
      status: 'SUCCESS',
      source: 'human',
      i18nKeyId: 1,
      fingerprint: 'new-fp',
      userID: 9,
      beforeData: {
        ja: { sourceFingerprint: 'old-fp', sourceSnapshot: 'Old source' },
      },
      afterData: {
        ja: { sourceFingerprint: 'new-fp', sourceSnapshot: 'New source' },
      },
    })
    expect(db.dropped).toEqual([{ i18nKeyId: 1, locale: 'ja' }])
  })

  it('skips every locale while the source has a pending edit', async () => {
    const key = makeKey(1)
    key.locales[0]!.draftText = 'Edited source'
    db.keys.push(key)
    const result = await confirmValidLocales(
      1,
      [{ id: 1, locales: ['ja'] }],
      { userId: 9 }
    )
    expect(result).toEqual({ confirmed: 0, skipped: 1 })
    expect(db.updates).toHaveLength(0)
    expect(db.logs).toHaveLength(0)
    expect(db.dropped).toHaveLength(0)
  })

  it('carries the AI source, model and batch id when accepting a verdict', async () => {
    db.keys.push(makeKey(1))
    await confirmValidLocales(1, [{ id: 1, locales: ['ja'] }], {
      userId: 9,
      source: 'ai',
      batchId: 'batch-1',
      model: 'model-x',
    })
    expect(db.logs[0]).toMatchObject({
      source: 'ai',
      batchId: 'batch-1',
      model: 'model-x',
    })
  })

  it('skips keys that are missing or belong to another project', async () => {
    db.keys.push(makeKey(2, { projectId: 2 }))
    const result = await confirmValidLocales(
      1,
      [{ id: 2, locales: ['ja'] }],
      { userId: 9 }
    )
    expect(result).toEqual({ confirmed: 0, skipped: 1 })
    expect(db.updates).toHaveLength(0)
  })
})
