import { describe, expect, it, vi, beforeEach } from 'vitest'
import { GitSyncErrorCode } from '#shared/constants'
import { fpTranslation } from '#shared/utils'

const db = vi.hoisted(() => ({
  binding: null as Record<string, unknown> | null,
  previews: [] as Record<string, unknown>[],
  transactions: 0,
  /** The key-row writes, so the fingerprint rule for the source language is asserted. */
  keyWrites: [] as Array<{ create: unknown; update: unknown }>,
  localeWrites: [] as Record<string, unknown>[],
  basesWritten: [] as Record<string, unknown>[],
  conflictRow: null as { status: string } | null,
  openConflict: null as Record<string, unknown> | null,
  /** Keys with an open conflict card, as apply sees them. */
  openCardKeys: [] as string[],
  /** A newer preview cancelled this one after apply loaded it. */
  previewLost: false,
  logs: [] as Record<string, unknown>[],
}))

const remote = vi.hoisted(() => ({
  headSha: 'sha-preview',
  /** Tree id of the bound folder on the remote now; null = clone not allowed. */
  scopeTree: null as string | null,
}))

// The lease is a conditional update on the binding row; git-sync-flow covers it.
vi.mock('#server/libs/git-sync/engine/lease', () => ({
  withSyncLease: (_projectId: number, _owner: string, run: () => Promise<unknown>) => run(),
  assertNoSyncRunning: async () => {},
}))

vi.mock('#server/libs/prisma', () => {
  const tx = {
    localOnlyKey: { deleteMany: async () => ({ count: 0 }) },
    i18nKey: {
      upsert: async ({
        create,
        update,
      }: {
        create: unknown
        update: unknown
      }) => {
        db.keyWrites.push({ create, update })
        return { id: 1 }
      },
      // Apply re-reads the platform side; nothing on it means Git still leads.
      findMany: async () => [],
    },
    // The project's source language, read before the transaction and stubbed here
    // so both the client and its transaction answer it.
    projectSettings: {
      findUnique: async () => ({ localeFallback: 'en' }),
    },
    localeValue: {
      upsert: async ({
        create,
        update,
      }: {
        create: Record<string, unknown>
        update: Record<string, unknown>
      }) => {
        db.localeWrites.push({ create, update })
        return {}
      },
      findFirst: async () => ({ draftText: 'platform', publishedText: 'platform' }),
      findMany: async () => [],
      findUnique: async () => ({ draftText: 'platform' }),
    },
    gitSyncBase: {
      upsert: async ({
        create,
        update,
      }: {
        create: Record<string, unknown>
        update: Record<string, unknown>
      }) => {
        db.basesWritten.push({ create, update })
        return {}
      },
      findMany: async () => [],
    },
    gitSyncConflict: {
      upsert: async () => ({}),
      count: async () => 0,
      findFirst: async ({
        where,
      }: {
        where: Record<string, unknown>
      }) => {
        if ('id' in where) return db.openConflict
        return db.conflictRow
      },
      // No live platform row and an empty `oursText`: the card still holds.
      findMany: async () =>
        db.openCardKeys.map((key, id) => ({ id, key, locale: 'en', oursText: '' })),
      updateMany: async () => ({ count: 1 }),
      update: async ({ data }: { data: Record<string, unknown> }) => data,
    },
    gitSyncBinding: {
      findUnique: async () => db.binding,
      findMany: async () => [],
      update: async () => ({}),
    },
    gitSyncPreview: {
      update: async () => ({}),
      updateMany: async () => ({ count: db.previewLost ? 0 : 1 }),
      findUnique: async () => ({ status: 'cancelled' }),
      findFirst: async () => ({ createdBy: 'bob' }),
    },
    gitSyncLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        db.logs.push(data)
        return {}
      },
    },
  }
  return {
    default: {
      ...tx,
      gitSyncBinding: {
        findUnique: async () => db.binding,
        findMany: async () => [],
        update: async () => ({}),
      },
      gitSyncPreview: {
        findFirst: async ({ where }: { where: { id: number } }) =>
          db.previews.find((p) => p.id === where.id) ?? null,
        update: async () => ({}),
      },
      $transaction: async (fn: (c: unknown) => Promise<void>) => {
        db.transactions += 1
        return fn(tx)
      },
    },
  }
})

vi.mock('#server/libs/git-sync/remote/git-remote', () => ({
  remoteHeadSha: async () => remote.headSha,
  withClonedRepo: async ({ run }: { run: (dir: string) => Promise<unknown> }) => {
    if (remote.scopeTree == null) {
      throw new Error('apply must not clone when the head is unchanged')
    }
    return run('/repo')
  },
  treeSha: async () => remote.scopeTree,
  commitAndPush: async () => ({ pushed: true, commitSha: 'sha-pushed' }),
  findCommitByTrailer: async () => null,
}))

const { applyPull, resolveConflict } = await import(
  '#server/libs/git-sync/sync'
)

const snapshot = {
  files: [{ relPath: 'cortex/source/a.json', sha: 'blob1' }],
  candidates: [
    {
      key: 'a',
      locale: 'en',
      baseText: '',
      oursText: '',
      theirsText: 'Git text',
      publishedText: null,
      decision: 'apply-theirs',
    },
    {
      key: 'b',
      locale: 'en',
      baseText: 'base',
      oursText: 'ours',
      theirsText: 'theirs',
      publishedText: null,
      decision: 'conflict',
    },
    {
      key: 'b',
      locale: 'de',
      baseText: '',
      oursText: '',
      theirsText: 'Git de',
      publishedText: null,
      decision: 'apply-theirs',
    },
  ],
}

function pending(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    kind: 'pull',
    status: 'pending',
    commitSha: 'sha-preview',
    expiresAt: new Date(Date.now() + 60_000),
    candidates: snapshot,
    ...overrides,
  }
}

beforeEach(() => {
  db.binding = {
    id: 1,
    token: 'tok',
    enabled: true,
    adapter: 'lilt-swbu',
    product: 'cortex',
    remoteUrl: 'https://example.test/w/r.git',
    branch: 'main',
    credentialKind: 'repo_access_token',
    localeMap: null,
    seenFiles: [],
  }
  db.previews = [pending()]
  db.transactions = 0
  db.keyWrites = []
  db.localeWrites = []
  db.basesWritten = []
  db.conflictRow = { status: 'theirs' }
  db.openConflict = null
  db.openCardKeys = []
  db.previewLost = false
  db.logs = []
  remote.headSha = 'sha-preview'
  remote.scopeTree = null
})

describe('applyPull', () => {
  it('reuses the snapshot without cloning when the head is unchanged', async () => {
    // The git-remote mock throws if `withClonedRepo` is called.
    const result = await applyPull({
      projectId: 2,
      triggeredBy: 'tester',
      previewId: 1,
      selectedFiles: ['cortex/source/a.json'],
      selectedKeys: ['a\0en'],
    })
    expect(result.applied).toBe(1)
    expect(db.transactions).toBe(1)
  })

  it('refuses when the remote moved since the preview', async () => {
    remote.headSha = 'sha-moved'
    await expect(
      applyPull({
        projectId: 2,
        triggeredBy: 'tester',
        previewId: 1,
        selectedFiles: ['cortex/source/a.json'],
        selectedKeys: ['a\0en'],
      })
    ).rejects.toMatchObject({ statusCode: 409 })
  })

  it('reuses the snapshot when only another folder moved on the remote', async () => {
    remote.headSha = 'sha-moved'
    remote.scopeTree = 'tree-cortex'
    db.previews = [
      pending({ candidates: { ...snapshot, scopeTree: 'tree-cortex' } }),
    ]
    const result = await applyPull({
      projectId: 2,
      triggeredBy: 'tester',
      previewId: 1,
      selectedFiles: ['cortex/source/a.json'],
      selectedKeys: ['a\0en'],
    })
    expect(result.applied).toBe(1)
  })

  it('refuses when the bound folder itself moved', async () => {
    remote.headSha = 'sha-moved'
    remote.scopeTree = 'tree-new'
    db.previews = [
      pending({ candidates: { ...snapshot, scopeTree: 'tree-cortex' } }),
    ]
    await expect(
      applyPull({
        projectId: 2,
        triggeredBy: 'tester',
        previewId: 1,
        selectedFiles: ['cortex/source/a.json'],
        selectedKeys: ['a\0en'],
      })
    ).rejects.toMatchObject({ statusCode: 409 })
  })

  it('applies only the selected keys', async () => {
    const result = await applyPull({
      projectId: 2,
      triggeredBy: 'tester',
      previewId: 1,
      selectedFiles: ['cortex/source/a.json'],
      selectedKeys: ['a\0en'],
    })
    expect(result.applied).toBe(1)
    expect(result.kept).toBe(0)
  })

  it('fails the write transaction when a newer preview replaced this one', async () => {
    db.previewLost = true
    await expect(
      applyPull({
        projectId: 2,
        triggeredBy: 'tester',
        previewId: 1,
        selectedFiles: ['cortex/source/a.json'],
        selectedKeys: ['a\0en'],
      })
    ).rejects.toMatchObject({
      statusCode: 409,
      data: { code: GitSyncErrorCode.PREVIEW_REPLACED },
    })
    expect(db.logs).toHaveLength(0)
  })

  it('refuses when every selected row waits on an open card', async () => {
    db.openCardKeys = ['a']
    await expect(
      applyPull({
        projectId: 2,
        triggeredBy: 'tester',
        previewId: 1,
        selectedFiles: ['cortex/source/a.json'],
        selectedKeys: ['a\0en'],
      })
    ).rejects.toMatchObject({ statusCode: 409 })
    expect(db.transactions).toBe(0)
  })

  it('applies other keys while an unrelated card is open', async () => {
    db.openCardKeys = ['b']
    const result = await applyPull({
      projectId: 2,
      triggeredBy: 'tester',
      previewId: 1,
      selectedFiles: ['cortex/source/a.json'],
      selectedKeys: ['a\0en', 'b\0de'],
    })
    expect(result.applied).toBe(1)
    expect(result.blocked).toEqual([{ key: 'b', locale: 'de' }])
    expect(db.logs[0]?.status).toBe('partial')
  })

  it('applies Git-ahead rows after the conflict card is resolved', async () => {
    const result = await applyPull({
      projectId: 2,
      triggeredBy: 'tester',
      previewId: 1,
      selectedFiles: ['cortex/source/a.json'],
      selectedKeys: ['a\0en'],
    })
    expect(result.applied).toBe(1)
    expect(result.kept).toBe(0)
  })

  it('publishes apply-theirs rows instead of leaving them as draft', async () => {
    const result = await applyPull({
      projectId: 2,
      triggeredBy: 'tester',
      previewId: 1,
      selectedFiles: ['cortex/source/a.json'],
      selectedKeys: ['a\0en'],
    })
    expect(result.applied).toBe(1)
    expect(result.kept).toBe(0)
    expect(db.localeWrites).toHaveLength(1)
    expect(db.localeWrites[0]!.create).toMatchObject({
      draftText: 'Git text',
      publishedText: 'Git text',
    })
    expect(db.localeWrites[0]!.update).toMatchObject({
      draftText: 'Git text',
      publishedText: 'Git text',
    })
    /*
     * This is the project's source language, so the key's fingerprint follows the
     * text Git just landed — the original text is that locale's row now, and the
     * column that used to hold it is gone.
     */
    expect(db.keyWrites[0]!.update).toEqual({
      fingerprint: fpTranslation('Git text'),
    })
  })

  it('rejects an empty selection', async () => {
    await expect(
      applyPull({
        projectId: 2,
        triggeredBy: 'tester',
        previewId: 1,
        selectedFiles: [],
        selectedKeys: [],
      })
    ).rejects.toMatchObject({ statusCode: 400 })
  })

  it('rejects an expired preview', async () => {
    db.previews = [pending({ expiresAt: new Date(Date.now() - 1000) })]
    await expect(
      applyPull({
        projectId: 2,
        triggeredBy: 'tester',
        previewId: 1,
        selectedFiles: ['cortex/source/a.json'],
        selectedKeys: ['a\0en'],
      })
    ).rejects.toMatchObject({ statusCode: 409 })
  })

  it('logs the landing with the acting user and commit', async () => {
    await applyPull({
      projectId: 2,
      triggeredBy: 'tester',
      previewId: 1,
      selectedFiles: ['cortex/source/a.json'],
      selectedKeys: ['a\0en'],
      userId: 7,
    })
    expect(db.logs).toHaveLength(1)
    expect(db.logs[0]).toMatchObject({
      action: 'pull-apply',
      status: 'success',
      previewId: 1,
      commitSha: 'sha-preview',
      userID: 7,
      detail: { applied: 1, aligned: 0, kept: 0, files: 1 },
    })
  })

  it('does not log a refused apply', async () => {
    db.openCardKeys = ['a']
    await expect(
      applyPull({
        projectId: 2,
        triggeredBy: 'tester',
        previewId: 1,
        selectedFiles: ['cortex/source/a.json'],
        selectedKeys: ['a\0en'],
      })
    ).rejects.toMatchObject({ statusCode: 409 })
    expect(db.logs).toHaveLength(0)
  })

  it('counts only files the user accepted as seen', async () => {
    // Selecting no files but keeping a key means the file stays a candidate.
    const result = await applyPull({
      projectId: 2,
      triggeredBy: 'tester',
      previewId: 1,
      selectedFiles: [],
      selectedKeys: ['a\0en'],
    })
    expect(result.files).toBe(0)
  })
})

describe('resolveConflict', () => {
  beforeEach(() => {
    db.openConflict = {
      id: 9,
      projectId: 2,
      key: 'cortex_mobile_desc',
      locale: 'en-US',
      status: 'open',
      baseText: 'base',
      oursText: 'platform',
      theirsText: 'git',
      publishedText: 'platform',
    }
  })

  it('keeps Git as the last-seen base when using platform text', async () => {
    await resolveConflict({
      projectId: 2,
      conflictId: 9,
      action: 'ours',
    })
    // Use platform leaves the platform's rows exactly as they are.
    expect(db.localeWrites).toHaveLength(0)
    expect(db.basesWritten[0]!.update).toMatchObject({ baseText: 'git' })
  })

  it('logs which side the user picked', async () => {
    await resolveConflict({
      projectId: 2,
      conflictId: 9,
      action: 'ours',
      userId: 7,
    })
    expect(db.logs).toHaveLength(1)
    expect(db.logs[0]).toMatchObject({
      action: 'conflict-resolve',
      status: 'success',
      userID: 7,
      detail: { key: 'cortex_mobile_desc', locale: 'en-US', action: 'ours' },
    })
  })

  it('writes Git text and Git base when using Git', async () => {
    await resolveConflict({
      projectId: 2,
      conflictId: 9,
      action: 'theirs',
    })
    expect(db.localeWrites[0]!.update).toMatchObject({
      draftText: 'git',
      publishedText: 'git',
    })
    expect(db.basesWritten[0]!.update).toMatchObject({ baseText: 'git' })
    // `en-US` is not the source language here, so the key row keeps its fingerprint
    // and nothing else is written.
    expect(db.keyWrites[0]!.update).toEqual({})
  })
})
