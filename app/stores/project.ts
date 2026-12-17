import { isEmpty, merge } from 'lodash-es'

export const useProjectStore = defineStore('project', () => {
  const toast = useToast()
  const { user } = useUserSession()
  const projects = ref<IProject[]>([])
  const teams = ref<ITeam[]>([])
  const curProject = ref<IProject>(emptyProject())
  const curTeamId = ref<ID | undefined>()
  const curReleaseFilter = ref<ReleaseFilterValue>('all')
  /**
   * A deep link can widen what this visit SEES (Consistency's Find / Open in
   * editor) without writing the preference: every view reads `releaseScope`,
   * never the raw filter. Cleared when the user touches the bar or the page
   * that received the link dismisses it. Operations — export, new-entry
   * defaults, the bar's own display — deliberately stay on the preference.
   */
  const releaseScopeOverride = ref<ReleaseFilterValue | null>(null)
  const releaseScope = computed<ReleaseFilterValue>(
    () => releaseScopeOverride.value ?? curReleaseFilter.value
  )
  /** teamId -> this user's card order. Mirrors storage so both surfaces react. */
  const projectOrder = ref<Record<string, ID[]>>({})
  const pageStore = usePageStore()

  /** The project's release labels, in display order. */
  const curReleases = computed(() => curProject.value.releases ?? [])

  /** The project's key namespaces, in display order. */
  const curNamespaces = computed(() => curProject.value.namespaces ?? [])

  /** The effective scope applies everywhere at once, from the editor sider's list outward. */
  const pageList = computed(() =>
    (curProject.value.pages ?? []).filter((page) =>
      pageMatchesReleaseFilter(page, releaseScope.value)
    )
  )

  const curTeam = computed(
    () => teams.value.find((t) => String(t.id) === String(curTeamId.value)) ?? null
  )

  function loadProjectOrder() {
    const userId = user.value?.id
    projectOrder.value = validID(userId) ? readProjectOrderByTeam(userId) : {}
  }
  // Not a one-shot read: on an `ssr: false` page the session resolves a tick
  // after setup, so a hard load has no user yet.
  watch(() => user.value?.id, loadProjectOrder, { immediate: true })

  /**
   * The one ordering seam. Keyed on `String(teamId)` rather than `validID`,
   * which rejects 0 and would quietly change which projects a surface lists.
   */
  function orderedTeamProjects(teamId: ID | undefined): IProject[] {
    const key = String(teamId)
    return applyProjectOrder(
      projects.value.filter((p) => String(p.teamId) === key),
      projectOrder.value[key]
    )
  }

  const projectsByTeam = computed(() =>
    teams.value.map((team) => ({
      team,
      projects: orderedTeamProjects(team.id),
    }))
  )

  /**
   * The strip's list: the current Team, or the current project's Team. Follows
   * the card order set on the dashboard; the strip itself is not draggable.
   */
  const curTeamProjects = computed(() =>
    orderedTeamProjects(curTeam.value?.id ?? curProject.value.teamId)
  )

  async function getTeams() {
    teams.value = (await useApi<ITeam[]>('/api/teams')) ?? []
    return teams.value
  }

  function persistWorkspace() {
    writeWorkspaceIds(curTeamId.value, curProject.value.id)
  }

  function applyPageForProject(project: IProject) {
    const pages = (project.pages ?? []).filter((page) =>
      pageMatchesReleaseFilter(page, releaseScope.value)
    )
    if (isEmpty(pages)) {
      pageStore.setCurrentPage(emptyPage())
      return
    }
    const remembered = readPageByProject()[String(project.id)]
    const match = pages.find((p) => String(p.id) === String(remembered))
    pageStore.setCurrentPage(match ?? pages[0]!)
  }

  /**
   * The current page has to be one the release filter shows. Everything that can
   * move either side of that — the filter itself, a page's own labels — goes
   * through here, so the two cannot drift apart and leave the editor drawing on
   * a page the sider no longer lists.
   */
  function ensureCurrentPageVisible() {
    const visible = pageList.value
    if (
      visible.some((page) => String(page.id) === String(pageStore.curPage.id))
    ) {
      return
    }
    pageStore.setCurrentPage(visible[0] ?? emptyPage())
  }

  /** Remembered per project; a page outside the new filter cannot stay selected. */
  function setReleaseFilter(value: ReleaseFilterValue) {
    // Touching the bar is an explicit scope choice — it beats a link's scope.
    releaseScopeOverride.value = null
    curReleaseFilter.value = value
    writeReleaseFilterForProject(curProject.value.id, value)
    ensureCurrentPageVisible()
  }

  function setReleaseScopeOverride(value: ReleaseFilterValue | null) {
    releaseScopeOverride.value = value
    // The same seam as the bar: a page outside the effective scope cannot stay
    // selected, or the sider empties while the canvas keeps the old frame —
    // exactly what a Restore in the editor used to leave behind.
    ensureCurrentPageVisible()
  }

  function setCurrentProject(proj: IProject | ID) {
    // A fresh project is a fresh context: a deep link's widening belongs to
    // the visit on the project it named.
    releaseScopeOverride.value = null
    if (typeof proj === 'object' && proj) {
      curProject.value = proj
    } else {
      curProject.value =
        projects.value.find((p) => String(p.id) === String(proj)) ??
        emptyProject()
    }
    if (validID(curProject.value.teamId)) {
      curTeamId.value = curProject.value.teamId
    }
    // Loaded before the page is picked, so the picker already sees the filter.
    curReleaseFilter.value = resolveReleaseFilterValue(
      readReleaseFilterForProject(curProject.value.id),
      curProject.value.releases
    )
    persistWorkspace()
    applyPageForProject(curProject.value)
  }

  function setCurrentTeam(teamId: ID | undefined) {
    curTeamId.value = teamId
    persistWorkspace()
    if (!validID(teamId)) return
    if (String(curProject.value.teamId) === String(teamId)) return
    const inTeam = projects.value.filter(
      (p) => String(p.teamId) === String(teamId)
    )
    if (inTeam[0]) setCurrentProject(inTeam[0])
  }

  /**
   * Moves one project to a new slot within its own Team, then persists the whole
   * resulting order — so an id this user never ordered stays where it was.
   */
  function moveProject(teamId: ID, projectId: ID, toIndex: number) {
    if (!validID(teamId) || !validID(projectId)) return
    const current = orderedTeamProjects(teamId).map((p) => p.id)
    if (current.length < 2) return
    const next = moveProjectInOrder(current, projectId, toIndex)
    if (next.length !== current.length) return
    projectOrder.value = { ...projectOrder.value, [String(teamId)]: next }
    const userId = user.value?.id
    if (validID(userId)) writeProjectOrderForTeam(userId, teamId, next)
  }

  function restoreWorkspace() {
    const stored = readWorkspaceIds()
    if (validID(stored.projectId)) {
      const found = projects.value.find(
        (p) => String(p.id) === String(stored.projectId)
      )
      if (found) {
        setCurrentProject(found)
        return
      }
    }
    if (validID(stored.teamId)) {
      const teamExists = teams.value.some(
        (t) => String(t.id) === String(stored.teamId)
      )
      if (teamExists) {
        setCurrentTeam(stored.teamId)
        return
      }
    }
    if (projects.value[0]) {
      setCurrentProject(projects.value[0])
      return
    }
    if (teams.value[0]) {
      curTeamId.value = teams.value[0].id
      persistWorkspace()
    }
  }

  async function getProjects() {
    try {
      const [projs] = await Promise.all([
        useApi<IProject[]>('/api/project'),
        getTeams(),
      ])
      projects.value = projs ?? []
    } catch (error) {
      console.error('getProjects failed', error)
      return projects.value
    }
    if (validID(curProject.value.id)) {
      const fresh = projects.value.find(
        (p) => String(p.id) === String(curProject.value.id)
      )
      if (fresh) {
        curProject.value = fresh
        if (validID(fresh.teamId)) curTeamId.value = fresh.teamId
        // The label this filter pointed at may have just been deleted.
        curReleaseFilter.value = resolveReleaseFilterValue(
          curReleaseFilter.value,
          fresh.releases
        )
        persistWorkspace()
        const pageStillThere = pageList.value.some(
          (p) => String(p.id) === String(pageStore.curPage.id)
        )
        if (!pageStillThere) applyPageForProject(fresh)
        return projects.value
      }
      // The selected project is not in the list any more — usually because its
      // Team stopped being visible. Drop it and its page so the fallbacks below
      // repick, rather than leave an id for the next request to be refused.
      setCurrentProject(emptyProject())
    }
    restoreWorkspace()
    return projects.value
  }

  async function createProject(
    project: Omit<IProject, 'id' | 'pages' | 'users'>
  ) {
    const newProject = await useApi<IProject>('/api/project', {
      method: 'POST',
      body: project,
    })
    if (!newProject) return null
    projects.value.unshift(newProject)
    return newProject
  }

  async function updateProject(
    pid: ID,
    project: Omit<IProject, 'id' | 'pages' | 'users'>
  ) {
    if (!validID(pid)) return
    const updatedProject = await useApi<{
      id: ID
      name: string
      description: string
      updatedAt: Date
      settings?: IProjectSetting
    }>(`/api/project/${pid}`, {
      method: 'POST',
      body: project,
    })
    if (updatedProject) {
      const locales = updatedProject.settings?.locales
      const localeLabels = updatedProject.settings?.localeLabels
      const apply = (target: IProject) => {
        const next = merge(target, updatedProject)
        if (next.settings && locales) {
          // lodash merge keeps leftover array entries, which would resurrect
          // a language the save just removed.
          next.settings.locales = [...locales]
          next.settings.localeLabels = { ...(localeLabels ?? {}) }
        }
        return next
      }
      if (updatedProject.id === curProject.value.id) {
        curProject.value = apply(curProject.value)
      }
      projects.value = projects.value.map((p) =>
        p.id === updatedProject.id ? apply(p) : p
      )
      toast.add({
        title: 'Success',
        description: 'Project updated successfully',
        color: 'success',
        icon: 'i-lucide:circle-check',
      })
      return true
    }
    return false
  }

  /** The page list is whatever arrived with the project. Plugin uploads land after that. */
  async function reloadCurrentPages() {
    const id = curProject.value.id
    if (!validID(id)) return
    const list = await useApi<IProject[]>('/api/project')
    const fresh = list?.find((project) => String(project.id) === String(id))
    if (!fresh) return
    const openId = pageStore.curPage.id
    curProject.value = {
      ...curProject.value,
      name: fresh.name,
      pages: fresh.pages,
      releases: fresh.releases ?? curProject.value.releases,
    }
    projects.value = projects.value.map((project) =>
      String(project.id) === String(id)
        ? { ...project, name: fresh.name, pages: fresh.pages, releases: fresh.releases }
        : project
    )
    ensureCurrentPageVisible()
    const stillOpen = (fresh.pages ?? []).find((page) => String(page.id) === String(openId))
    if (!stillOpen || String(pageStore.curPage.id) !== String(openId)) return
    pageStore.curPage = { ...pageStore.curPage, ...stillOpen }
    await pageStore.loadTags(openId)
  }

  return {
    projects,
    teams,
    curProject,
    curTeamId,
    curTeam,
    curReleases,
    curNamespaces,
    curReleaseFilter,
    releaseScope,
    releaseScopeOverride,
    setReleaseScopeOverride,
    pageList,
    projectsByTeam,
    curTeamProjects,
    getProjects,
    reloadCurrentPages,
    getTeams,
    createProject,
    updateProject,
    setCurrentProject,
    setCurrentTeam,
    setReleaseFilter,
    ensureCurrentPageVisible,
    moveProject,
  }
})

export type ProjectStore = ReturnType<typeof useProjectStore>
