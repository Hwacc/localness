import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  localOnlyEntriesSchema,
  localOnlyStateSchema,
  localOnlyWriteInputSchema,
  localOnlyWriteResultSchema,
} from '#shared/contract'

const db = vi.hoisted(() => ({
  platformKeys: [] as string[],
  localOnly: [] as {
    projectId: number
    key: string
    createdAt: Date
    createdById: number | null
  }[],
  users: [] as { id: number; username: string; nickname: string | null }[],
  adoptedAt: null as Date | null,
}))

vi.mock('#server/libs/prisma', () => {
  const client = {
    $transaction: async (run: (tx: unknown) => unknown) => run(client),
    project: {
      findUniqueOrThrow: async () => ({ localOnlyAdoptedAt: db.adoptedAt }),
      updateMany: async ({ data }: any) => {
        if (!db.adoptedAt) db.adoptedAt = data.localOnlyAdoptedAt
      },
    },
    i18nKey: {
      findMany: async ({ where }: any) =>
        db.platformKeys
          .filter((key) => where.key.in.includes(key))
          .map((key) => ({ key })),
    },
    user: {
      findMany: async ({ where }: any) =>
        db.users.filter((user) => where.id.in.includes(user.id)),
    },
    localOnlyKey: {
      findMany: async ({ where }: any) =>
        db.localOnly.filter(
          (row) =>
            row.projectId === where.projectId &&
            (!where.key || where.key.in.includes(row.key)),
        ),
      createMany: async ({ data }: any) => {
        db.localOnly.push(
          ...data.map((row: any) => ({
            ...row,
            createdAt: row.createdAt ?? new Date(),
            createdById: row.createdById ?? null,
          })),
        )
      },
      deleteMany: async ({ where }: any) => {
        const before = db.localOnly.length
        db.localOnly = db.localOnly.filter(
          (row) =>
            !(row.projectId === where.projectId && where.key.in.includes(row.key)),
        )
        return { count: before - db.localOnly.length }
      },
    },
  }
  return { default: client }
})

const { dropLocalOnly, readLocalOnly, readLocalOnlyEntries, writeLocalOnly } =
  await import('#server/helper/local-only')
const { default: prisma } = await import('#server/libs/prisma')

beforeEach(() => {
  db.platformKeys = ['home.title']
  db.localOnly = []
  db.users = []
  db.adoptedAt = null
})

describe('writeLocalOnly', () => {
  it('adds idempotently and reads keys sorted', async () => {
    const first = await writeLocalOnly({
      projectId: 1,
      mode: 'add',
      keys: ['b.key', 'a.key', 'a.key'],
    })
    const again = await writeLocalOnly({
      projectId: 1,
      mode: 'add',
      keys: ['a.key'],
    })
    expect(first.added).toBe(2)
    expect(again.added).toBe(0)
    const state = await readLocalOnly(1)
    expect(state.keys).toEqual(['a.key', 'b.key'])
    localOnlyStateSchema.parse(state)
    localOnlyWriteResultSchema.parse(first)
  })

  it('removes idempotently and ignores unknown keys', async () => {
    await writeLocalOnly({ projectId: 1, mode: 'add', keys: ['a.key'] })
    const first = await writeLocalOnly({
      projectId: 1,
      mode: 'remove',
      keys: ['a.key', 'nope'],
    })
    const again = await writeLocalOnly({
      projectId: 1,
      mode: 'remove',
      keys: ['a.key'],
    })
    expect([first.removed, again.removed]).toEqual([1, 0])
  })

  it('refuses names that are platform keys and names the keys', async () => {
    await expect(
      writeLocalOnly({ projectId: 1, mode: 'add', keys: ['x.key', 'home.title'] }),
    ).rejects.toMatchObject({
      statusCode: 400,
      statusMessage: expect.stringContaining('home.title'),
    })
    expect(db.localOnly).toEqual([])
  })

  it('refuses unnamed placeholders', async () => {
    await expect(
      writeLocalOnly({ projectId: 1, mode: 'add', keys: ['__unnamed_abc'] }),
    ).rejects.toMatchObject({ statusCode: 400 })
  })

  it('adopts once and never overwrites, even with no keys', async () => {
    const first = await writeLocalOnly({
      projectId: 1,
      mode: 'add',
      keys: [],
      adopt: true,
    })
    const stamped = first.adoptedAt
    expect(stamped).not.toBeNull()
    vi.useFakeTimers().setSystemTime(Date.now() + 60_000)
    const second = await writeLocalOnly({
      projectId: 1,
      mode: 'add',
      keys: ['a.key'],
      adopt: true,
    })
    vi.useRealTimers()
    expect(second.adoptedAt).toBe(stamped)
  })
})

describe('readLocalOnlyEntries', () => {
  it('returns newest keys first and breaks ties by key', async () => {
    await writeLocalOnly({
      projectId: 1,
      mode: 'add',
      keys: ['d.key', 'a.key', 'b.key', 'c.key'],
    })
    const stamped: Record<string, string> = {
      'd.key': '2024-12-01T00:00:00.000Z',
      'a.key': '2024-06-01T00:00:00.000Z',
      'b.key': '2024-06-01T00:00:00.000Z',
      'c.key': '2024-01-01T00:00:00.000Z',
    }
    for (const row of db.localOnly) {
      const iso = stamped[row.key]
      if (iso) row.createdAt = new Date(iso)
    }
    const result = await readLocalOnlyEntries(1)
    expect(result.entries.map((entry) => entry.key)).toEqual([
      'd.key',
      'a.key',
      'b.key',
      'c.key',
    ])
    localOnlyEntriesSchema.parse(result)
  })

  it('names the adder by nickname, then username, else null', async () => {
    db.users = [
      { id: 1, username: 'ada', nickname: 'Ada Lovelace' },
      { id: 2, username: 'grace', nickname: null },
      { id: 3, username: 'linus', nickname: '' },
    ]
    await writeLocalOnly({
      projectId: 1,
      mode: 'add',
      keys: ['nick.key'],
      userId: 1,
    })
    await writeLocalOnly({
      projectId: 1,
      mode: 'add',
      keys: ['user.key'],
      userId: 2,
    })
    await writeLocalOnly({
      projectId: 1,
      mode: 'add',
      keys: ['blank.key'],
      userId: 3,
    })
    await writeLocalOnly({ projectId: 1, mode: 'add', keys: ['anon.key'] })
    await writeLocalOnly({
      projectId: 1,
      mode: 'add',
      keys: ['gone.key'],
      userId: 4,
    })
    const result = await readLocalOnlyEntries(1)
    expect(
      Object.fromEntries(result.entries.map((entry) => [entry.key, entry.addedBy])),
    ).toEqual({
      'nick.key': 'Ada Lovelace',
      'user.key': 'grace',
      'blank.key': 'linus',
      'anon.key': null,
      'gone.key': null,
    })
    localOnlyEntriesSchema.parse(result)
  })
})

describe('dropLocalOnly', () => {
  it('removes the local-only row of a key being created', async () => {
    await writeLocalOnly({ projectId: 1, mode: 'add', keys: ['a.key', 'b.key'] })
    await dropLocalOnly(prisma, 1, ['a.key'])
    expect((await readLocalOnly(1)).keys).toEqual(['b.key'])
  })
})

describe('localOnlyWriteInputSchema', () => {
  it('caps a request at 5000 keys and rejects blank names', () => {
    const keys = Array.from({ length: 5001 }, (_, i) => `k${i}`)
    expect(
      localOnlyWriteInputSchema.safeParse({ mode: 'add', keys }).success,
    ).toBe(false)
    expect(
      localOnlyWriteInputSchema.safeParse({ mode: 'add', keys: ['  '] }).success,
    ).toBe(false)
  })
})
