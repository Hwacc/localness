import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  localOnlyStateSchema,
  localOnlyWriteInputSchema,
  localOnlyWriteResultSchema,
} from '#shared/contract'

const db = vi.hoisted(() => ({
  platformKeys: [] as string[],
  localOnly: [] as { projectId: number; key: string }[],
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
    localOnlyKey: {
      findMany: async ({ where }: any) =>
        db.localOnly.filter(
          (row) =>
            row.projectId === where.projectId &&
            (!where.key || where.key.in.includes(row.key)),
        ),
      createMany: async ({ data }: any) => {
        db.localOnly.push(...data)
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

const { dropLocalOnly, readLocalOnly, writeLocalOnly } = await import(
  '#server/helper/local-only'
)
const { default: prisma } = await import('#server/libs/prisma')

beforeEach(() => {
  db.platformKeys = ['home.title']
  db.localOnly = []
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
