import { numericID } from '#server/helper/id'
import { requireProjectOwner } from '#server/helper/access'
import { localeTextCounts } from '#server/helper/project-locales'

/**
 * @route GET /api/projects/:id/locale-text-counts?locales=ja,fr
 * @description How many keys still have text in the named languages. Project
 * Settings asks before those languages leave the project.
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Missing project id',
    })
  }
  const projectId = numericID(id)
  await requireProjectOwner(event, projectId)
  const query = getQuery(event)
  const raw = typeof query.locales === 'string' ? query.locales : ''
  const locales = raw
    .split(',')
    .map((code) => code.trim())
    .filter(Boolean)
  return { locales: await localeTextCounts(projectId, locales) }
})
