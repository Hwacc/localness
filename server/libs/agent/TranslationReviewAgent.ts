import type { ChatCompletionMessageParam } from 'openai/resources/chat/completions'
import { AgentError } from './AbstractAgent'
import { extractJson } from './I18nKeyGenerateAgent'
import { logAiPayload } from './debug'
import { OpenAIAgent } from './OpenAIAgent'

export type ReviewVerdict = 'still-valid' | 'needs-update' | 'unsure'

export type ReviewItem = {
  /** Ours to match the answer back with; never a position. */
  id: string
  /** The current source sentence. */
  source: string
  /** The existing translation being checked. */
  translation: string
  /** Context for the model only; never part of the answer. */
  key?: string
  /** The source sentence the translation was written against, when known. */
  oldSource?: string
}

export type ReviewParams = {
  sourceLocale: string
  targetLocale: string
  items: ReviewItem[]
}

/** `verdict` is null when the model returned nothing usable for the item. */
export type ReviewResult = {
  id: string
  verdict: ReviewVerdict | null
  reason: string | null
  /** The revised translation the model proposes, when it has one. */
  suggestion: string | null
}

const VERDICTS: ReviewVerdict[] = ['still-valid', 'needs-update', 'unsure']

/** Pure: the user turn, i.e. everything except the system prompt. */
export function buildReviewUserTurn(
  params: ReviewParams
): ChatCompletionMessageParam {
  const items = params.items.map(({ id, source, translation, key, oldSource }) => ({
    id,
    key: key?.trim() || undefined,
    oldSource: oldSource?.trim() || undefined,
    source,
    translation,
  }))
  return {
    role: 'user',
    content: [
      `Source locale: ${params.sourceLocale}`,
      `Target locale: ${params.targetLocale}`,
      `Items:\n${JSON.stringify(items)}`,
    ].join('\n'),
  }
}

/**
 * Matches answers back by `id`, never by position. A missing or invalid verdict
 * is `null` so one bad item does not spoil the block; only an answer that is not
 * JSON at all throws.
 */
export function parseReviewContent(
  content: string,
  items: ReviewItem[]
): ReviewResult[] {
  let parsed: unknown
  try {
    const json = extractJson(content)
    if (!json) throw new SyntaxError('no JSON found')
    parsed = JSON.parse(json)
  } catch (error) {
    throw new AgentError(
      'upstream',
      `The AI service did not answer with JSON: ${content.slice(0, 200)}`,
      { cause: error }
    )
  }

  const answers = new Map<
    string,
    { verdict: ReviewVerdict; reason: string | null; suggestion: string | null }
  >()
  for (const entry of Array.isArray(parsed) ? parsed : [parsed]) {
    if (!entry || typeof entry !== 'object') continue
    const { id, verdict, reason, translation } = entry as {
      id?: unknown
      verdict?: unknown
      reason?: unknown
      translation?: unknown
    }
    const itemId =
      typeof id === 'string' ? id : typeof id === 'number' ? String(id) : null
    if (itemId === null || answers.has(itemId)) continue
    if (typeof verdict !== 'string' || !VERDICTS.includes(verdict as ReviewVerdict))
      continue
    const suggested =
      typeof translation === 'string' && translation.trim()
        ? translation.trim()
        : null
    answers.set(itemId, {
      verdict: verdict as ReviewVerdict,
      reason: typeof reason === 'string' && reason.trim() ? reason.trim() : null,
      suggestion: verdict === 'still-valid' ? null : suggested,
    })
  }

  return items.map(({ id, translation }) => {
    const answer = answers.get(id)
    if (!answer) return { id, verdict: null, reason: null, suggestion: null }
    const suggestion =
      answer.suggestion && answer.suggestion !== translation.trim()
        ? answer.suggestion
        : null
    return { id, ...answer, suggestion }
  })
}

export class TranslationReviewAgent extends OpenAIAgent {
  readonly feature = 'translation-review'

  private async messages(
    params: ReviewParams
  ): Promise<ChatCompletionMessageParam[]> {
    if (!params.items.length) {
      throw new AgentError('bad-params', 'There is nothing to review')
    }
    return [
      { role: 'system', content: await this.systemPrompt() },
      buildReviewUserTurn(params),
    ]
  }

  private static readonly OPTIONS = {
    temperature: 0.1,
    enableThinking: false,
    n: 1,
  }

  /** One result per item, in input order; see {@link parseReviewContent}. */
  public async review(params: ReviewParams): Promise<ReviewResult[]> {
    const content = await this.complete(await this.messages(params), TranslationReviewAgent.OPTIONS)
    const results = parseReviewContent(content, params.items)
    logAiPayload('parsed', results)
    return results
  }
}
