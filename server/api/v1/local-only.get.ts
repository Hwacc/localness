import {
  authenticateDeliveryRequest,
  touchApiToken,
} from '#server/helper/api-token'
import { resolveTokenProject } from '#server/helper/api-token-project'
import { readLocalOnly } from '#server/helper/local-only'
import type { LocalOnlyState } from '#shared/contract'

/**
 * @route GET /api/v1/local-only
 * @description Key names the project keeps only in code repositories' locale
 * files, so a push skips them, and when a client first froze them.
 */
export default defineEventHandler(async (event): Promise<LocalOnlyState> => {
  const token = await authenticateDeliveryRequest(
    getRequestHeader(event, 'authorization'),
  )
  const projectId = await resolveTokenProject(token, getQuery(event).project)
  const state = await readLocalOnly(projectId)
  await touchApiToken(token)
  return state
})
