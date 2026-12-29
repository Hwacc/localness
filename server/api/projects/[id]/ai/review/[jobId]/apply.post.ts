import prisma from '#server/libs/prisma'
import { numericID } from '#server/helper/id'
import { requireTeamMember } from '#server/helper/access'
import { readZodBody } from '#server/helper/validate'
import { requireAiTranslate } from '#server/helper/ai-translate-service'
import { aiReviewJobs, dropAiReviewResults } from '#server/helper/ai-review-service'
import { applyAiWrites } from '#server/helper/ai-translate'
import { loadScanSettings } from '#server/helper/consistency'
import { gateTranslation } from '#shared/utils/consistency'
import type { GateIssue } from '#shared/utils/consistency'
import { outdatedLocalesOf } from '#shared/utils/outdated'
import { zAiReviewApply } from '#shared/schemas'

/**
 * @route POST /api/projects/:id/ai/review/:jobId/apply
 * @description Publish revised translations from a review. Text goes through
 * the project's exit gate first; a row that breaks a rule is reported in
 * `failed` and not written. A row whose source or translation changed since the
 * review is skipped, so publishing never overwrites a newer edit.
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
  const body = await readZodBody(event, zAiReviewApply.parse)

  const picked = body.items.map((pick) => ({
    pick,
    item: job.items.find((one) => one.id === pick.id),
  }))
  const invalid = picked.filter(
    ({ item }) => !item || item.status !== 'done' || item.applied
  )
  if (invalid.length) {
    throw createError({
      statusCode: 400,
      statusMessage: `Not an answered row of this review: ${invalid
        .map(({ pick }) => pick.id)
        .join(', ')}`,
    })
  }

  const [settings, keys] = await Promise.all([
    loadScanSettings(nID),
    prisma.i18nKey.findMany({
      where: { projectId: nID, id: { in: picked.map(({ item }) => item!.keyId) } },
      include: { locales: true },
    }),
  ])
  const keyById = new Map(keys.map((key) => [key.id, key]))
  const writes: Array<{ keyId: number; locale: string; text: string }> = []
  const appliedIds: string[] = []
  const failed: Array<{
    id: string
    issues: GateIssue[]
  }> = []
  for (const { pick, item } of picked) {
    const key = keyById.get(item!.keyId)
    const textOf = (locale: string) =>
      key?.locales.find((row) => row.locale === locale)?.publishedText
    if (
      !key ||
      !outdatedLocalesOf(key, [item!.locale], job.sourceLocale).length ||
      textOf(job.sourceLocale) !== item!.source ||
      textOf(item!.locale) !== item!.translation
    ) {
      continue
    }
    const gated = gateTranslation(
      {
        source: item!.source,
        sourceLocale: job.sourceLocale,
        targetLocale: item!.locale,
        text: pick.text,
      },
      settings
    )
    if (gated.status === 'fail') {
      failed.push({ id: item!.id, issues: gated.issues })
      continue
    }
    writes.push({ keyId: item!.keyId, locale: item!.locale, text: gated.text })
    appliedIds.push(item!.id)
  }
  if (writes.length) {
    await applyAiWrites({
      batchId: job.id,
      userId,
      model: job.model,
      writes,
      publish: true,
    })
    await dropAiReviewResults(
      writes.map((write) => ({ keyId: write.keyId, locale: write.locale }))
    )
  }
  for (const itemId of appliedIds) {
    const item = job.items.find((one) => one.id === itemId)
    if (item) item.applied = true
  }
  return {
    batchId: job.id,
    applied: appliedIds.length,
    appliedIds,
    skipped: picked.length - writes.length,
    failed,
  }
})
