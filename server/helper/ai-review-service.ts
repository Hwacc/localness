import prisma from '#server/libs/prisma'
import AgentManager from '#server/libs/agent'
import { AI_TRANSLATE_MAX_CELLS } from '#shared/schemas'
import { sourceLocaleOf } from '#server/helper/i18n'
import { reviewInputFingerprint, selectReviewCells } from '#server/helper/ai-review'
import type { ReviewVerdict } from '#server/libs/agent/TranslationReviewAgent'
import {
  createAiReviewJobs,
  type AiReviewCachedResult,
} from '#server/helper/ai-review-jobs'

const DEFAULT_CONCURRENCY = 2
const VERDICTS = new Set<ReviewVerdict>(['still-valid', 'needs-update', 'unsure'])

function readConcurrency(env: NodeJS.ProcessEnv = process.env) {
  const value = Number.parseInt(env.NUXT_AI_TRANSLATE_CONCURRENCY ?? '', 10)
  return Number.isFinite(value) && value >= 1 ? value : DEFAULT_CONCURRENCY
}

export async function dropAiReviewResults(
  cells: Array<{ keyId: number; locale: string }>,
  db: {
    aiReviewResult: {
      deleteMany: (args: {
        where: { OR: Array<{ i18nKeyId: number; locale: string }> }
      }) => Promise<unknown>
    }
  } = prisma
) {
  if (!cells.length) return
  await db.aiReviewResult.deleteMany({
    where: {
      OR: cells.map((cell) => ({
        i18nKeyId: cell.keyId,
        locale: cell.locale,
      })),
    },
  })
}

export const aiReviewJobs = createAiReviewJobs({
  review: (params) => AgentManager.review(params),
  concurrency: readConcurrency(),
  save: async (entries) => {
    for (const entry of entries) {
      const where = {
        i18nKeyId_locale: { i18nKeyId: entry.keyId, locale: entry.locale },
      }
      const data = {
        inputFingerprint: entry.inputFingerprint,
        verdict: entry.verdict,
        reason: entry.reason,
        suggestion: entry.suggestion,
        model: entry.model,
      }
      await prisma.aiReviewResult.upsert({
        where,
        create: {
          i18nKeyId: entry.keyId,
          locale: entry.locale,
          ...data,
        },
        update: data,
      })
    }
  },
})

export type ReviewPlanItem = ReturnType<typeof selectReviewCells>[number] & {
  inputFingerprint: string
  cached?: AiReviewCachedResult
}

export interface ReviewPlan {
  sourceLocale: string
  plan: ReviewPlanItem[]
  /** Outdated cells in the selection before the batch cap. */
  eligible: number
  /** How many eligible cells the cap left out. */
  capped: number
}

/**
 * Outdated cells of the given keys and languages, cut to the batch cap. A cell
 * whose stored verdict was produced for the same inputs (source, previous
 * source, translation and model) carries that verdict as `cached`, so opening
 * the review again does not call the model for it.
 */
export async function loadReviewPlan(
  projectId: number,
  body: { keyIds: number[]; locales?: string[]; refresh?: boolean },
  model: string
): Promise<ReviewPlan> {
  const sourceLocale = await sourceLocaleOf(projectId)
  const keys = await prisma.i18nKey.findMany({
    where: { projectId, id: { in: body.keyIds } },
    select: {
      id: true,
      key: true,
      fingerprint: true,
      locales: {
        select: {
          locale: true,
          draftText: true,
          publishedText: true,
          sourceFingerprint: true,
          sourceSnapshot: true,
        },
      },
    },
  })
  const cells = selectReviewCells(keys, {
    sourceLocale,
    locales: body.locales,
  })
  const cappedCells = cells.slice(0, AI_TRANSLATE_MAX_CELLS)
  const stored = body.refresh
    ? []
    : await prisma.aiReviewResult.findMany({
        where: {
          i18nKeyId: { in: keys.map((key) => key.id) },
          locale: { in: [...new Set(cappedCells.map((cell) => cell.locale))] },
        },
      })
  const storedByCell = new Map(
    stored.map((row) => [`${row.i18nKeyId}:${row.locale}`, row])
  )
  const plan: ReviewPlanItem[] = cappedCells.map((cell) => {
    const inputFingerprint = reviewInputFingerprint({
      sourceLocale,
      locale: cell.locale,
      source: cell.source,
      oldSource: cell.oldSource,
      translation: cell.translation,
      model,
    })
    const row = storedByCell.get(`${cell.keyId}:${cell.locale}`)
    const verdict = row?.verdict as ReviewVerdict | undefined
    const cached =
      row && row.inputFingerprint === inputFingerprint && verdict && VERDICTS.has(verdict)
        ? {
            verdict,
            reason: row.reason,
            suggestion: row.suggestion,
          }
        : undefined
    return {
      ...cell,
      inputFingerprint,
      ...(cached ? { cached } : {}),
    }
  })
  return {
    sourceLocale,
    plan,
    eligible: cells.length,
    capped: cells.length - plan.length,
  }
}
