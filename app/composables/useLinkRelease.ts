/**
 * A box shows under the releases of the entry it is bound to. Linking an entry
 * that is not in the release being viewed would hide the box from that very
 * view, so the viewed release is added to the entry — a set operation, so an
 * entry already in it is left alone.
 */
export function useLinkRelease() {
  const projectStore = useProjectStore()
  const toast = useToast()

  function membership(
    entryId: number,
    releaseId: number,
    mode: 'add' | 'remove'
  ) {
    return useApi(
      `/api/projects/${projectStore.curProject.id}/release-membership`,
      {
        method: 'POST',
        body: { releaseId, kind: 'key', ids: [entryId], mode },
      }
    )
  }

  /**
   * `onUndone` opts into an Undo action on the toast; it runs after the label
   * is taken off again, so the caller can refresh whatever showed it.
   */
  async function addViewedRelease(
    entry: { id?: ID; releaseIds?: ID[] },
    options: { releaseId?: number; onUndone?: () => Promise<void> } = {}
  ) {
    const releaseId =
      options.releaseId ??
      defaultReleaseIdForFilter(projectStore.curReleaseFilter)
    if (!releaseId || !validID(entry.id)) return
    if ((entry.releaseIds ?? []).some((id) => Number(id) === releaseId)) return
    const entryId = Number(entry.id)
    await membership(entryId, releaseId, 'add')
    const name = projectStore.curReleases.find(
      (release) => Number(release.id) === releaseId
    )?.name
    const { onUndone } = options
    toast.add({
      title: 'Added to release',
      description: `The entry is now also in ${name ?? 'the current release'}.`,
      color: 'success',
      icon: 'i-lucide:tag',
      actions: onUndone
        ? [
            {
              label: 'Undo',
              color: 'neutral',
              variant: 'outline',
              onClick: async () => {
                await membership(entryId, releaseId, 'remove')
                await onUndone()
              },
            },
          ]
        : undefined,
    })
  }

  return { addViewedRelease }
}
