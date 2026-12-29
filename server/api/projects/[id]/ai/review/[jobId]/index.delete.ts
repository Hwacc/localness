import { numericID } from '#server/helper/id'
import { requireTeamMember } from '#server/helper/access'
import { aiReviewJobs } from '#server/helper/ai-review-service'
import { countReviewItems } from '#server/helper/ai-review-jobs'

/**
 * @route DELETE /api/projects/:id/ai/review/:jobId
 * @description Stop a running review: requests not sent yet are never sent, and
 * the rows already answered stay available to accept.
 * @access Private (team member)
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  const jobId = getRouterParam(event, 'jobId')
  if (!id || !jobId) {
    throw createError({ statusCode: 400, statusMessage: 'Missing id' })
  }
  const nID = numericID(id)
  await requireTeamMember(event, nID)
  const job = aiReviewJobs.get(nID, jobId)
  if (!job) {
    throw createError({ statusCode: 404, statusMessage: 'Review not found' })
  }
  aiReviewJobs.cancel(job)
  return { state: job.state, ...countReviewItems(job.items) }
})
