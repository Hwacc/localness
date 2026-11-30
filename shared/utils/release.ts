import type { ID } from '../types'
import type { IPage } from '../types/Page'
import type { IProjectRelease } from '../types/Project'
import { entryMatchesReleaseFilter, type ReleaseFilterValue } from '../contract/rules'

export { entryMatchesReleaseFilter }
export type { ReleaseFilterValue }

export function pageMatchesReleaseFilter(
  page: IPage,
  filter: ReleaseFilterValue
) {
  return entryMatchesReleaseFilter(page.releaseIds, filter)
}

/** Names of the releases an entry carries, in the project's order. Empty when it has none. */
export function releaseNamesForIds(
  releaseIds: ID[] | undefined,
  releases: Array<{ id: ID; name: string }> | undefined
): string {
  const ids = releaseIds ?? []
  if (!ids.length) return ''
  const names = (releases ?? []).flatMap((release) =>
    ids.some((id) => String(id) === String(release.id)) ? [release.name] : []
  )
  return names.join(', ')
}

export function defaultReleaseIdForFilter(
  filter: ReleaseFilterValue
): number | undefined {
  return typeof filter === 'number' ? filter : undefined
}

/**
 * A box has no labels of its own: they come from the key it is bound to. A box
 * with no key yet follows its page, so drawing one under a release does not
 * make it vanish from that release's canvas.
 */
export function tagReleaseIds(
  tag: { translation?: { releaseIds?: ID[] } | null },
  pageReleaseIds: ID[] | undefined
): ID[] | undefined {
  return tag.translation ? tag.translation.releaseIds : pageReleaseIds
}

/** True when the box is bound to an entry that is not in `releaseId` — hidden by that filter. */
export function tagMissingRelease(
  tag: { translation?: { releaseIds?: ID[] } | null } | undefined,
  releaseId: number | undefined
): boolean {
  if (!releaseId || !tag?.translation) return false
  return !(tag.translation.releaseIds ?? []).some(
    (id) => Number(id) === releaseId
  )
}

/** Labels a new key starts with: the release being viewed, else its page's. */
export function defaultReleaseIdsFor(
  filter: ReleaseFilterValue,
  pageReleaseIds: ID[] | undefined
): number[] {
  const viewing = defaultReleaseIdForFilter(filter)
  if (viewing) return [viewing]
  return (pageReleaseIds ?? []).map(Number)
}

export function releaseFilterLabel(
  filter: ReleaseFilterValue,
  releases: IProjectRelease[] | undefined
): string {
  if (filter === 'all') return 'All releases'
  if (filter === 'unassigned') return 'Unassigned'
  return (
    (releases ?? []).find(
      (release) => String(release.id) === String(filter)
    )?.name ?? 'Release'
  )
}

/** `All` is not a release, so an export of everything carries no release name. */
export function releaseNameForExport(
  filter: ReleaseFilterValue,
  releases: IProjectRelease[] | undefined
): string | null {
  return filter === 'all' ? null : releaseFilterLabel(filter, releases)
}

/** Parses a stored value: anything unreadable falls back to All. */
export function resolveReleaseFilterValue(
  stored: ReleaseFilterValue,
  releases: IProjectRelease[] | undefined
): ReleaseFilterValue {
  if (typeof stored !== 'number') return stored
  const exists = (releases ?? []).some(
    (release) => String(release.id) === String(stored)
  )
  return exists ? stored : 'all'
}

/**
 * The two sets of single-label calls that turn `current` into `next`. The
 * membership endpoint is a per-release set operation, so a whole-set change has
 * to be spelled as one add or remove each; ids are compared as numbers because
 * a row's ids come back from JSON while the picker emits numbers.
 */
export function releaseMembershipDiff(
  current: ID[],
  next: number[]
): { add: number[]; remove: number[] } {
  const currentIds = new Set(current.map(Number))
  const nextIds = new Set(next.map(Number))
  return {
    add: [...nextIds].filter((id) => !currentIds.has(id)),
    remove: [...currentIds].filter((id) => !nextIds.has(id)),
  }
}