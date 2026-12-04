import prisma from '#server/libs/prisma'
import { numericID } from '#server/helper/id'
import { requireTeamMember } from '#server/helper/access'
import { readZodBody } from '#server/helper/validate'
import { zExportPages } from '#shared/schemas'

/**
 * @route POST /api/projects/:id/export/pages
 * Pages with a screenshot that carry at least one tag of the given keys, with
 * how many such tags each holds. Screenshots follow the keys, never the other
 * way round, so this is how the export picks its images.
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'Missing project id' })
  }
  const projectId = numericID(id)
  await requireTeamMember(event, projectId)
  const { keyIds } = await readZodBody(event, zExportPages.parse)
  if (!keyIds.length) return []

  const counts = await prisma.tag.groupBy({
    by: ['pageID'],
    where: {
      i18nKeyId: { in: keyIds },
      page: {
        projectID: projectId,
        AND: [{ image: { not: null } }, { image: { not: '' } }],
      },
    },
    _count: { _all: true },
  })
  if (!counts.length) return []

  const tagCountByPage = new Map(
    counts.map((row) => [row.pageID, row._count._all])
  )
  const pages = await prisma.page.findMany({
    where: { id: { in: [...tagCountByPage.keys()] } },
    // Same order the export paints them in.
    orderBy: { updatedAt: 'desc' },
    select: { id: true, name: true, updatedAt: true },
  })
  return pages.map((page) => ({
    ...page,
    tagCount: tagCountByPage.get(page.id) ?? 0,
  }))
})
