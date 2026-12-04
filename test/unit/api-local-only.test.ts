import { beforeEach, describe, expect, it, vi } from 'vitest'
import { localOnlyStateSchema, localOnlyWriteResultSchema } from '#shared/contract'
import { ApiTokenScope } from '#shared/constants'
import { expectContract } from './contract'

const db = vi.hoisted(() => ({
  scope: 'read' as string,
  body: {} as unknown,
  localOnly: [] as { projectId: number; key: string }[],
  adoptedAt: null as Date | null,
}))

vi.mock('#server/libs/prisma', () => {
  const client = {
    $transaction: async (run: (tx: unknown) => unknown) => run(client),
    apiToken: {
      findUnique: async () => ({
        id: 1,
        createdBy: 7,
        scope: db.scope,
        revokedAt: null,
        lastUsedAt: new Date(),
      }),
      update: async () => ({}),
    },
    project: {
      findUniqueOrThrow: async () => ({ localOnlyAdoptedAt: db.adoptedAt }),
      updateMany: async ({ data }: any) => {
        if (!db.adoptedAt) db.adoptedAt = data.localOnlyAdoptedAt
      },
    },
    i18nKey: { findMany: async () => [] },
    localOnlyKey: {
      findMany: async ({ where }: any) =>
        db.localOnly.filter(
          (row) => !where.key || where.key.in.includes(row.key),
        ),
      createMany: async ({ data }: any) => {
        db.localOnly.push(...data)
      },
      deleteMany: async () => ({ count: 0 }),
    },
  }
  return { default: client }
})

vi.mock('#server/helper/api-token-project', () => ({
  resolveTokenProject: async () => 1,
}))

vi.mock('#server/helper/validate', () => ({
  readZodBody: async (_event: unknown, parse: (value: unknown) => unknown) =>
    parse(db.body),
}))

vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
vi.stubGlobal('getRequestHeader', () => 'Bearer lns_x')
vi.stubGlobal('getQuery', () => ({}))

type Handler = (event: unknown) => Promise<unknown>
const get = (await import('#server/api/v1/local-only.get')).default as Handler
const post = (await import('#server/api/v1/local-only.post')).default as Handler

beforeEach(() => {
  db.scope = ApiTokenScope.READ
  db.body = {}
  db.localOnly = []
  db.adoptedAt = null
})

describe('/api/v1/local-only', () => {
  it('reads with a read-only token', async () => {
    db.localOnly = [
      { projectId: 1, key: 'b.key' },
      { projectId: 1, key: 'a.key' },
    ]
    const state = await get({})
    expectContract(localOnlyStateSchema, state)
    expect(state).toEqual({ adoptedAt: null, keys: ['a.key', 'b.key'] })
  })

  it('refuses writes from a read-only token', async () => {
    db.body = { mode: 'add', keys: ['legacy.title'], adopt: true }
    await expect(post({})).rejects.toMatchObject({ statusCode: 403 })
    expect(db.localOnly).toEqual([])
    expect(db.adoptedAt).toBeNull()
  })

  it('writes with a read & write token', async () => {
    db.scope = ApiTokenScope.WRITE
    db.body = { mode: 'add', keys: ['legacy.title'], adopt: true }
    const result = await post({})
    expectContract(localOnlyWriteResultSchema, result)
    expect(result).toMatchObject({ added: 1, removed: 0 })
    expect((result as { adoptedAt: string | null }).adoptedAt).not.toBeNull()
    expect(db.localOnly).toEqual([
      { projectId: 1, key: 'legacy.title', createdById: 7 },
    ])
  })
})
