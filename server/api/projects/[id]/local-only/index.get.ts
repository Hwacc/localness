import { numericID } from '#server/helper/id'
import { requireTeamMember } from '#server/helper/access'
import { readLocalOnly } from '#server/helper/local-only'

/**
 * @route GET /api/projects/:id/local-only
 * @description The project's local-only key names and its adoption date.
 * @access Private (team member)
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'Missing id' })
  }
  const projectId = numericID(id)
  await requireTeamMember(event, projectId)
  return readLocalOnly(projectId)
})
