import { beforeEach, describe, expect, it, vi } from 'vitest'

const db = vi.hoisted(() => ({
  rows: [] as Array<{ locale: string; draftText: string | null }>,
  upserts: [] as Array<{ where: unknown; create: unknown; update: unknown }>,
}))

vi.mock('#server/libs/prisma', () => ({
  default: {
    projectSettings: {
      findUnique: async () => ({ localeFallback: 'en' }),
    },
    i18nKey: {
      findUnique: async () => ({ fingerprint: 'fp-new', projectId: 1 }),
    },
    localeValue: {
      findMany: async () => db.rows,
      findUnique: async ({ where }: any) =>
        where.i18nKeyId_locale.locale === 'en'
          ? { draftText: 'New source' }
          : (db.rows.find(
              (row) => row.locale === where.i18nKeyId_locale.locale
            ) ?? null),
      upsert: async (args: any) => {
        db.upserts.push(args)
      },
    },
  },
}))

const { upsertLocaleDrafts } = await import('#server/helper/i18n')

beforeEach(() => {
  db.rows = []
  db.upserts = []
})

describe('upsertLocaleDrafts', () => {
  it('stamps a changed translation with the current fingerprint and source', async () => {
    db.rows = [{ locale: 'ja', draftText: '古い訳' }]
    await upsertLocaleDrafts(1, { ja: '新しい訳' })
    expect(db.upserts).toHaveLength(1)
    expect(db.upserts[0]).toMatchObject({
      where: { i18nKeyId_locale: { i18nKeyId: 1, locale: 'ja' } },
      update: {
        draftText: '新しい訳',
        sourceFingerprint: 'fp-new',
        sourceSnapshot: 'New source',
      },
    })
  })

  it('leaves an unchanged translation alone so its Outdated mark survives', async () => {
    db.rows = [{ locale: 'ja', draftText: '保存' }]
    await upsertLocaleDrafts(1, { ja: '保存', zh_cn: '保存' })
    expect(db.upserts).toHaveLength(1)
    expect(db.upserts[0]).toMatchObject({
      where: { i18nKeyId_locale: { i18nKeyId: 1, locale: 'zh_cn' } },
    })
  })
})
