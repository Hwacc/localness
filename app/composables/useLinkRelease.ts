/**
 * A box shows under the releases of the entry it is bound to. Linking an entry
 * that is not in the release being viewed would hide the box from that very
 * view, so the viewed release is added to the entry — a set operation, so an
 * entry already in it is left alone.
 */
export function useLinkRelease() {
  const projectStore = useProjectStore()
  const toast = useToast()

  async function addViewedRelease(entry: {
    id?: ID
    releaseIds?: ID[]
  }) {
    const releaseId = defaultReleaseIdForFilter(projectStore.curReleaseFilter)
    if (!releaseId || !validID(entry.id)) return
    if ((entry.releaseIds ?? []).some((id) => Number(id) === releaseId)) return
    await useApi(
      `/api/projects/${projectStore.curProject.id}/release-membership`,
      {
        method: 'POST',
        body: { releaseId, kind: 'key', ids: [Number(entry.id)], mode: 'add' },
      }
    )
    const name = projectStore.curReleases.find(
      (release) => Number(release.id) === releaseId
    )?.name
    toast.add({
      title: 'Added to release',
      description: `The entry is now also in ${name ?? 'the current release'}.`,
      color: 'success',
      icon: 'i-lucide:tag',
    })
  }

  return { addViewedRelease }
}
