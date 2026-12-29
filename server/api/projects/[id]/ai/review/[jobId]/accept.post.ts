import { numericID } from '#server/helper/id'
import { requireTeamMember } from '#server/helper/access'
import { readZodBody } from '#server/helper/validate'
import { requireAiTranslate } from '#server/helper/ai-translate-service'
import { aiReviewJobs } from '#server/helper/ai-review-service'
import { confirmValidLocales } from '#server/helper/confirm-valid'
import { zAiReviewAccept } from '#shared/schemas'

/**
 * @route POST /api/projects/:id/ai/review/:jobId/accept
 * @description Accept `still-valid` verdicts: run the same confirm-valid stamp
 * as the human action, audited with `source = ai`, the batch id and the model.
 * Rows no longer outdated are skipped and counted; an answered row cannot be
 * accepted twice.
 * @access Private (team member)
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  const jobId = getRouterParam(event, 'jobId')
  if (!id || !jobId) {
    throw createError({ statusCode: 400, statusMessage: 'Missing id' })
  }
  const nID = numericID(id)
  const { userId } = await requireTeamMember(event, nID)
  await requireAiTranslate(nID)
  const job = aiReviewJobs.get(nID, jobId)
  if (!job) {
    throw createError({ statusCode: 404, statusMessage: 'Review not found' })
  }
  const body = await readZodBody(event, zAiReviewAccept.parse)

  const picked = body.items.map((pick) => ({
    pick,
    item: job.items.find((one) => one.id === pick.id),
  }))
  const invalid = picked.filter(
    ({ item }) => !item || item.status !== 'done' || item.verdict !== 'still-valid'
  )
  if (invalid.length) {
    throw createError({
      statusCode: 400,
      statusMessage: `Not a still-valid row of this review: ${invalid
        .map(({ pick }) => pick.id)
        .join(', ')}`,
    })
  }
  const fresh = picked.filter(({ item }) => !item!.applied)
  const byKey = new Map<number, string[]>()
  for (const { item } of fresh) {
    byKey.set(item!.keyId, [...(byKey.get(item!.keyId) ?? []), item!.locale])
  }
  const result = byKey.size
    ? await confirmValidLocales(
        nID,
        [...byKey].map(([keyId, locales]) => ({ id: keyId, locales })),
        {
          userId,
          source: 'ai',
          batchId: job.id,
          model: job.model,
        }
      )
    : { confirmed: 0, skipped: 0 }
  for (const { item } of fresh) item!.applied = true
  return {
    batchId: job.id,
    applied: result.confirmed,
    skipped: result.skipped + (picked.length - fresh.length),
  }
})
