import { createError } from 'h3'
import prisma from '#server/libs/prisma'
import { isUnnamedKey } from '#shared/utils'
import type {
  LocalOnlyEntries,
  LocalOnlyState,
  LocalOnlyWriteInput,
  LocalOnlyWriteResult,
} from '#shared/contract'

/** Narrow view of the Prisma client so callers can pass a transaction client. */
type LocalOnlyDb = Pick<typeof prisma, 'localOnlyKey'>

export async function readLocalOnly(projectId: number): Promise<LocalOnlyState> {
  const [project, rows] = await Promise.all([
    prisma.project.findUniqueOrThrow({
      where: { id: projectId },
      select: { localOnlyAdoptedAt: true },
    }),
    prisma.localOnlyKey.findMany({
      where: { projectId },
      select: { key: true },
    }),
  ])
  return {
    adoptedAt: project.localOnlyAdoptedAt?.toISOString() ?? null,
    keys: rows.map((row) => row.key).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
  }
}

export async function readLocalOnlyEntries(
  projectId: number,
): Promise<LocalOnlyEntries> {
  const [project, rows] = await Promise.all([
    prisma.project.findUniqueOrThrow({
      where: { id: projectId },
      select: { localOnlyAdoptedAt: true },
    }),
    prisma.localOnlyKey.findMany({
      where: { projectId },
      select: { key: true, createdAt: true, createdById: true },
    }),
  ])
  const creatorIds = [
    ...new Set(
      rows.flatMap((row) => (row.createdById == null ? [] : [row.createdById])),
    ),
  ]
  const users = creatorIds.length
    ? await prisma.user.findMany({
        where: { id: { in: creatorIds } },
        select: { id: true, username: true, nickname: true },
      })
    : []
  const names = new Map(
    users.map((user) => [user.id, user.nickname || user.username]),
  )
  return {
    adoptedAt: project.localOnlyAdoptedAt?.toISOString() ?? null,
    entries: rows
      .map((row) => ({
        key: row.key,
        createdAt: row.createdAt.toISOString(),
        addedBy:
          row.createdById == null ? null : (names.get(row.createdById) ?? null),
      }))
      .sort((a, b) => {
        if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1
        return a.key < b.key ? -1 : a.key > b.key ? 1 : 0
      }),
  }
}

export async function writeLocalOnly(
  params: LocalOnlyWriteInput & { projectId: number; userId?: number },
): Promise<LocalOnlyWriteResult> {
  const keys = [...new Set(params.keys)]
  if (params.mode === 'add') {
    const reserved = keys.filter(isUnnamedKey)
    if (reserved.length > 0) {
      throw createError({
        statusCode: 400,
        statusMessage: `Unnamed keys cannot be local-only: ${reserved.join(', ')}`,
      })
    }
  }

  return prisma.$transaction(async (tx) => {
    let added = 0
    let removed = 0
    if (params.mode === 'add' && keys.length > 0) {
      const onPlatform = await tx.i18nKey.findMany({
        where: { projectId: params.projectId, key: { in: keys } },
        select: { key: true },
      })
      if (onPlatform.length > 0) {
        throw createError({
          statusCode: 400,
          statusMessage: `Already platform keys: ${onPlatform
            .map((row) => row.key)
            .join(', ')}`,
        })
      }
      const present = await tx.localOnlyKey.findMany({
        where: { projectId: params.projectId, key: { in: keys } },
        select: { key: true },
      })
      const known = new Set(present.map((row) => row.key))
      const fresh = keys.filter((key) => !known.has(key))
      if (fresh.length > 0) {
        await tx.localOnlyKey.createMany({
          data: fresh.map((key) => ({
            projectId: params.projectId,
            key,
            createdById: params.userId,
          })),
        })
      }
      added = fresh.length
    }
    if (params.mode === 'remove' && keys.length > 0) {
      removed = (await dropLocalOnly(tx, params.projectId, keys)).count
    }
    if (params.adopt) {
      await tx.project.updateMany({
        where: { id: params.projectId, localOnlyAdoptedAt: null },
        data: { localOnlyAdoptedAt: new Date() },
      })
    }
    const project = await tx.project.findUniqueOrThrow({
      where: { id: params.projectId },
      select: { localOnlyAdoptedAt: true },
    })
    return {
      adoptedAt: project.localOnlyAdoptedAt?.toISOString() ?? null,
      added,
      removed,
    }
  })
}

/** Called wherever a platform key is created: a key is never both. */
export function dropLocalOnly(
  db: LocalOnlyDb,
  projectId: number,
  keys: string[],
) {
  return db.localOnlyKey.deleteMany({
    where: { projectId, key: { in: keys } },
  })
}
