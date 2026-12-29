import { numericID } from '#server/helper/id'
import { requireTeamMember } from '#server/helper/access'
import { readZodBody } from '#server/helper/validate'
import { requireAiTranslate } from '#server/helper/ai-translate-service'
import { aiReviewJobs, loadReviewPlan } from '#server/helper/ai-review-service'
import { zAiReviewCreate } from '#shared/schemas'

/**
 * @route POST /api/projects/:id/ai/review
 * @description Check the outdated translations of the given keys against the
 * current source text: start a background job and return its `jobId` at once.
 * Verdicts arrive on GET …/review/:jobId; nothing is stamped until …/accept.
 * @access Private (team member)
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'Missing id' })
  }
  const nID = numericID(id)
  const { userId } = await requireTeamMember(event, nID)
  const { model } = await requireAiTranslate(nID)
  const body = await readZodBody(event, zAiReviewCreate.parse)

  const { sourceLocale, plan, eligible, capped } = await loadReviewPlan(
    nID,
    body,
    model
  )
  if (!plan.length) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Nothing outdated in this selection',
    })
  }
  const job = aiReviewJobs.start({
    projectId: nID,
    userId,
    model,
    sourceLocale,
    plan,
  })
  return { jobId: job.id, model, total: plan.length, eligible, capped }
})
