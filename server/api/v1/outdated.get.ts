import { authenticateDeliveryRequest, touchApiToken } from '#server/helper/api-token'
import { resolveTokenProject } from '#server/helper/api-token-project'
import { sourceLocaleOf } from '#server/helper/i18n'
import prisma from '#server/libs/prisma'
import type { DeliveryOutdated } from '#shared/contract'
import { isSourceSettled, isTranslationOutdated } from '#shared/utils/outdated'

/**
 * @route GET /api/v1/outdated
 * @description Keys whose non-source translation was written against an older
 * source sentence. The bundle itself is unchanged; this is only a marker.
 * Keys whose source is unpublished or being edited are skipped. Two phases on
 * purpose: every non-source row is cheap to compare, and only the mismatched
 * keys are worth a second query for their source.
 */
export default defineEventHandler(async (event): Promise<DeliveryOutdated> => {
  const token = await authenticateDeliveryRequest(getRequestHeader(event, 'authorization'))
  const projectId = await resolveTokenProject(token, getQuery(event).project)
  const sourceLocale = await sourceLocaleOf(projectId)
  const rows = await prisma.localeValue.findMany({
    where: { i18nKey: { projectId }, NOT: { locale: sourceLocale } },
    select: {
      locale: true,
      draftText: true,
      publishedText: true,
      sourceFingerprint: true,
      i18nKey: { select: { id: true, key: true, fingerprint: true } },
    },
  })
  const candidates: Array<{ keyId: number; key: string; locale: string }> = []
  for (const row of rows) {
    if (
      !isTranslationOutdated({
        locale: row.locale,
        sourceLocale,
        draftText: row.draftText,
        publishedText: row.publishedText,
        sourceFingerprint: row.sourceFingerprint,
        keyFingerprint: row.i18nKey.fingerprint,
      })
    ) {
      continue
    }
    candidates.push({ keyId: row.i18nKey.id, key: row.i18nKey.key, locale: row.locale })
  }
  const settledKeys = new Set<number>()
  if (candidates.length) {
    const keyIds = [...new Set(candidates.map((hit) => hit.keyId))]
    const sources = await prisma.localeValue.findMany({
      where: { i18nKeyId: { in: keyIds }, locale: sourceLocale },
      select: { i18nKeyId: true, locale: true, draftText: true, publishedText: true },
    })
    for (const source of sources) {
      if (isSourceSettled([source], sourceLocale)) settledKeys.add(source.i18nKeyId)
    }
  }
  const outdated: Record<string, string[]> = {}
  for (const hit of candidates) {
    if (!settledKeys.has(hit.keyId)) continue
    const keys = outdated[hit.locale] ?? []
    keys.push(hit.key)
    outdated[hit.locale] = keys
  }
  await touchApiToken(token)
  return { outdated }
})
