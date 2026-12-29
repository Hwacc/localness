import prisma from '#server/libs/prisma'
import { LogAction, LogStatus } from '#shared/constants/log'
import { outdatedLocalesOf } from '#shared/utils/outdated'
import { sourceLocaleOf, sourceTextOf } from '#server/helper/i18n'
import { dropAiReviewResults } from '#server/helper/ai-review-service'

export interface ConfirmValidKey {
  id: number
  locales: string[]
}

export interface ConfirmValidOptions {
  /** `ai` when an AI review verdict was accepted; the confirmation itself is still the same action. */
  source?: 'human' | 'ai'
  batchId?: string | null
  model?: string | null
  userId: number | null
}

export interface ConfirmValidResult {
  confirmed: number
  skipped: number
}

/**
 * Stamp each still-outdated locale's `sourceFingerprint` with the key's current
 * source fingerprint, without touching the text. The snapshot moves with it so
 * a later source change diffs against the sentence this translation was
 * actually confirmed against. One CONFIRM_VALID log row per key, recording the
 * fingerprints before and after.
 */
export async function confirmValidLocales(
  projectId: number,
  keys: ConfirmValidKey[],
  options: ConfirmValidOptions
): Promise<ConfirmValidResult> {
  const sourceLocale = await sourceLocaleOf(projectId)
  const wanted = new Map<number, string[]>()
  for (const entry of keys) {
    const seen = new Set(wanted.get(entry.id) ?? [])
    for (const locale of entry.locales) seen.add(locale)
    wanted.set(entry.id, [...seen])
  }
  const ids = [...wanted.keys()]
  return prisma.$transaction(async (tx) => {
    const rows = await tx.i18nKey.findMany({
      where: { projectId, id: { in: ids } },
      include: { locales: true },
    })
    const byId = new Map(rows.map((row) => [row.id, row]))
    let confirmed = 0
    let skipped = 0
    const cleared: Array<{ keyId: number; locale: string }> = []
    for (const [keyId, locales] of wanted) {
      const key = byId.get(keyId)
      if (!key) {
        skipped += locales.length
        continue
      }
      const outdated = new Set(
        outdatedLocalesOf(
          {
            fingerprint: key.fingerprint,
            locales: key.locales,
          },
          locales,
          sourceLocale
        )
      )
      const sourceSnapshot = sourceTextOf(key.locales, sourceLocale)
      const before: Record<string, { sourceFingerprint: string; sourceSnapshot: string }> =
        {}
      const after: Record<string, { sourceFingerprint: string; sourceSnapshot: string }> =
        {}
      for (const locale of locales) {
        if (!outdated.has(locale)) {
          skipped += 1
          continue
        }
        const row = key.locales.find((one) => one.locale === locale)!
        before[locale] = {
          sourceFingerprint: row.sourceFingerprint,
          sourceSnapshot: row.sourceSnapshot,
        }
        after[locale] = {
          sourceFingerprint: key.fingerprint,
          sourceSnapshot,
        }
        await tx.localeValue.update({
          where: { i18nKeyId_locale: { i18nKeyId: keyId, locale } },
          data: after[locale],
        })
        cleared.push({ keyId, locale })
        confirmed += 1
      }
      if (!Object.keys(after).length) continue
      await tx.translationLog.create({
        data: {
          action: LogAction.CONFIRM_VALID,
          status: LogStatus.SUCCESS,
          source: options.source ?? 'human',
          batchId: options.batchId ?? null,
          model: options.model ?? null,
          i18nKeyId: keyId,
          fingerprint: key.fingerprint,
          userID: options.userId,
          beforeData: before,
          afterData: after,
        },
      })
    }
    await dropAiReviewResults(cleared, tx)
    return { confirmed, skipped }
  })
}
