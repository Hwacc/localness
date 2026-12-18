import { numericID } from '#server/helper/id'
import { requireTeamMember } from '#server/helper/access'
import { readLocalOnlyEntries } from '#server/helper/local-only'

/**
 * @route GET /api/projects/:id/local-only
 * @description Local-only keys, newest first, with who added each one.
 * @access Private (team member)
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'Missing id' })
  }
  const projectId = numericID(id)
  await requireTeamMember(event, projectId)
  return readLocalOnlyEntries(projectId)
})
