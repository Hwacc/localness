import {
  GitSyncPullReason,
  GitSyncPushReason,
} from '#shared/constants'
import type { ThreeWayDecision } from '#shared/types/GitSync'
import { fpTranslation, isUnnamedKey } from '#shared/utils'
import { decideThreeWay } from './three-way'

/**
 * Pure filter rules shared by pull and push. Kept free of Prisma and fs so
 * the decision logic can be tested on its own.
 */

/**
 * Why a remote batch file is (or is not) a pull candidate.
 *
 * Legacy `seenFiles` rows carry no sha. Those count as seen rather than
 * churning every historical file back into the candidate list.
 */
export function classifyFile(
  relPath: string,
  sha: string,
  seen: Map<string, string>
): GitSyncPullReason {
  if (!seen.has(relPath)) return GitSyncPullReason.NEW_FILE
  const knownSha = seen.get(relPath) ?? ''
  if (!knownSha) return GitSyncPullReason.SEEN_FILE
  return knownSha === sha
    ? GitSyncPullReason.SEEN_FILE
    : GitSyncPullReason.CHANGED_FILE
}

/**
 * Why a source key is (or is not) proposed for push.
 * `remote` is the merged `source/` map (later filename wins).
 *
 * A key missing from the remote has no opinion, not an empty text: sync does
 * not express deletion, so a key deleted in Git reads as unchanged there. An
 * empty `theirs` would make a platform edit a conflict whose Git side is `''`,
 * and Use Git on it would wipe the published text.
 */
export function classifyPush(
  key: string,
  text: string,
  lastPushed: Map<string, string>,
  remote: Map<string, string>
): Exclude<GitSyncPushReason, GitSyncPushReason.IGNORED> {
  if (isUnnamedKey(key)) return GitSyncPushReason.DRAFT_KEY
  if (!text) return GitSyncPushReason.NOT_PUBLISHED
  const base = lastPushed.get(key) ?? ''
  const decision = decideThreeWay(base, text, remote.get(key) ?? base)
  switch (decision) {
    case 'align':
      return GitSyncPushReason.UNCHANGED
    case 'apply-theirs':
      return GitSyncPushReason.REMOTE_CHANGED
    case 'keep-ours':
      return lastPushed.has(key)
        ? GitSyncPushReason.CHANGED
        : GitSyncPushReason.NEW_KEY
    case 'conflict':
      return GitSyncPushReason.CONFLICT
    default: {
      const _exhaustive: never = decision
      return _exhaustive
    }
  }
}

/**
 * How a remote key resolves on pull, or `null` when it takes no part at all.
 *
 * A key kept out of Git sync is excluded in both directions, and agreement is
 * not even an `align` — aligning writes a base, which would sync half of it. A
 * real disagreement still surfaces as a conflict so the user decides, and that
 * matters most when this side has no text: three-way alone would say
 * `apply-theirs` and quietly write the remote text into a key that opted out.
 *
 * Only a disagreement Git has moved into counts. A base equal to the remote
 * text means that text was already settled — by an earlier sync, or by a
 * conflict card resolved to the platform side, which records exactly that
 * base — and re-raising it would make "Use platform" undecidable.
 */
export function classifyPull(params: {
  ours: string | null | undefined
  theirs: string | null | undefined
  base: string | null | undefined
  gitSyncEnabled: boolean
}): ThreeWayDecision | null {
  if (params.gitSyncEnabled) {
    return decideThreeWay(params.base, params.ours, params.theirs)
  }
  const theirs = params.theirs ?? ''
  if ((params.ours ?? '') === theirs) return null
  if (params.base != null && params.base === theirs) return null
  return 'conflict'
}

/**
 * Flags pull rows translated from a source the key no longer has — the case
 * where a later batch changed the source and its translation is still out, so
 * merge order surfaces the older batch's text. Compared against the key's
 * source as it will be after this pull: a Git source edit applied in the same
 * pull beats the platform's current fingerprint. A key with no source yet
 * (`''`) is never stale.
 */
export function flagStaleSources(
  rows: {
    key: string
    locale: string
    decision: ThreeWayDecision
    theirsText: string
    writtenAgainst: string | null
    staleSource: boolean
  }[],
  sourceLocale: string,
  keyFingerprints: Map<string, string>
): void {
  const sourceAfter = new Map<string, string>()
  for (const row of rows) {
    if (row.locale === sourceLocale && row.decision === 'apply-theirs') {
      sourceAfter.set(row.key, fpTranslation(row.theirsText))
    }
  }
  for (const row of rows) {
    if (row.writtenAgainst === null) continue
    const current = sourceAfter.get(row.key) ?? keyFingerprints.get(row.key) ?? ''
    row.staleSource = current !== '' && fpTranslation(row.writtenAgainst) !== current
  }
}

export function emptyPushCounts(): Record<GitSyncPushReason, number> {
  return {
    [GitSyncPushReason.NEW_KEY]: 0,
    [GitSyncPushReason.CHANGED]: 0,
    [GitSyncPushReason.UNCHANGED]: 0,
    [GitSyncPushReason.NOT_PUBLISHED]: 0,
    [GitSyncPushReason.DRAFT_KEY]: 0,
    [GitSyncPushReason.REMOTE_CHANGED]: 0,
    [GitSyncPushReason.CONFLICT]: 0,
    [GitSyncPushReason.UNWRITABLE]: 0,
    [GitSyncPushReason.IGNORED]: 0,
  }
}

/** Reasons that make a push candidate selected by default. */
export function isPushEligible(reason: GitSyncPushReason): boolean {
  return (
    reason === GitSyncPushReason.NEW_KEY ||
    reason === GitSyncPushReason.CHANGED
  )
}

/**
 * Remote-ahead and unchanged keys are not proposed, but the user may check
 * them to overwrite Git with platform published (a force push).
 */
export function isPushSelectable(reason: GitSyncPushReason): boolean {
  return (
    isPushEligible(reason) ||
    reason === GitSyncPushReason.REMOTE_CHANGED ||
    reason === GitSyncPushReason.UNCHANGED
  )
}

/** Reasons that make a pull file selected by default. */
export function isPullProposed(reason: GitSyncPullReason): boolean {
  return (
    reason === GitSyncPullReason.NEW_FILE ||
    reason === GitSyncPullReason.CHANGED_FILE
  )
}
