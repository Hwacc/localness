import {
  authenticateWriteRequest,
  touchApiToken,
} from '#server/helper/api-token'
import { resolveTokenProject } from '#server/helper/api-token-project'
import { readZodBody } from '#server/helper/validate'
import { writeLocalOnly } from '#server/helper/local-only'
import { localOnlyWriteInputSchema } from '#shared/contract'
import type { LocalOnlyWriteResult } from '#shared/contract'

/**
 * @route POST /api/v1/local-only
 * @description Add or remove local-only key names; both are idempotent. A name
 * that is already a platform key is a 400. `adopt` stamps the first adoption
 * and never rewrites it, with or without keys.
 */
export default defineEventHandler(async (event): Promise<LocalOnlyWriteResult> => {
  const token = await authenticateWriteRequest(
    getRequestHeader(event, 'authorization'),
  )
  const projectId = await resolveTokenProject(token, getQuery(event).project)
  const body = await readZodBody(event, localOnlyWriteInputSchema.parse)
  const result = await writeLocalOnly({
    projectId,
    userId: token.createdBy,
    ...body,
  })
  await touchApiToken(token)
  return result
})
