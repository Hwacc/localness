import { z } from 'zod/v4'
import { numericID } from '#server/helper/id'
import { requireProjectOwner } from '#server/helper/access'
import { readZodBody } from '#server/helper/validate'
import { writeLocalOnly } from '#server/helper/local-only'

/**
 * @route POST /api/projects/:id/local-only/remove
 * @description Stop treating key names as local-only; clients push them again.
 * @access Private (project owner)
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'Missing id' })
  }
  const projectId = numericID(id)
  await requireProjectOwner(event, projectId)
  const { keys } = await readZodBody(
    event,
    z.object({ keys: z.array(z.string()).min(1).max(5000) }).parse,
  )
  return writeLocalOnly({ projectId, mode: 'remove', keys })
})
