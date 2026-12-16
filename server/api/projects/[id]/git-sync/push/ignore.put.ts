import { z } from 'zod'
import { numericID } from '#server/helper/id'
import { requireTeamMember } from '#server/helper/access'
import { readZodBody } from '#server/helper/validate'
import { withSyncLease } from '#server/libs/git-sync/engine/lease'
import prisma from '#server/libs/prisma'

const bodySchema = z.object({
  keyId: z.number().int().positive(),
  ignored: z.boolean(),
})

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'Missing project id' })
  }
  const projectId = numericID(id)
  const { session } = await requireTeamMember(event, projectId)
  const { keyId, ignored } = await readZodBody(event, bodySchema.parse)
  return withSyncLease(projectId, session.user.username || 'unknown', async () => {
    const updated = await prisma.i18nKey.updateMany({
      where: { id: keyId, projectId, gitSyncEnabled: true },
      data: { gitPushIgnored: ignored },
    })
    if (!updated.count) {
      throw createError({ statusCode: 404, statusMessage: 'Git sync key not found' })
    }
    return { ignored }
  })
})
