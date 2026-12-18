<script setup lang="ts">
import type { FormSubmitEvent } from '@nuxt/ui'
import { AlertModal } from '#components'
import { DEFAULT_LOCALE_FALLBACK, DEFAULT_LOCALES } from '#shared/constants'
import {
  localeCodeError,
  localeFlagIcon,
  localeMeta,
  normalizeLocaleList,
  parseLocaleLabels,
  parseLocales,
} from '#shared/utils/locale'
import {
  DEFAULT_KEY_CONVENTION,
  KEY_STYLES,
  slugKeyPrefix,
} from '#shared/utils/key-convention'
import {
  DEFAULT_I18N_DIALECT,
  i18nDialectItems,
  lintRuleCatalog,
  ruleSeverityItems,
  severityRuleCatalog,
  type RuleSeverity,
} from '#shared/utils/consistency'

type Mode = 'edit' | 'create'
const {
  mode,
  project = new Project(''),
  tab,
} = defineProps<{
  mode: Mode
  project?: IProject
  /** Which tab to open on. */
  tab?: ProjectSettingsTab
}>()

const projectStore = useProjectStore()
const overlay = useOverlay()
const confirmModal = overlay.create(AlertModal)

/*
 * Setup runs per open — the overlay unmounts its component when it closes — so
 * reading `tab` once here is enough, and "Manage releases…" always lands on
 * Releases even when the previous visit ended on another tab.
 */
const activeTab = ref<ProjectSettingsTab>(tab ?? 'basic')

const teams = ref<ITeam[]>([])
const ownedTeams = computed(() =>
  teams.value
    .filter((t) => Boolean(t.role))
    .map((t) => ({ label: t.name, value: t.id })),
)

const state = reactive({
  name: project.name,
  description: project.description ?? '',
  teamId: typeof project.teamId === 'number' ? project.teamId : undefined,
  settings: {
    ocrLanguage: project.settings?.ocrLanguage ?? 'eng',
    ocrEngine: project.settings?.ocrEngine ?? 1,
    prompt: project.settings?.prompt ?? '',
    localeFallback: project.settings?.localeFallback ?? DEFAULT_LOCALE_FALLBACK,
    keyPrefix: project.settings?.keyPrefix ?? '',
    keySeparator:
      project.settings?.keySeparator ?? DEFAULT_KEY_CONVENTION.separator,
    keyStyle: project.settings?.keyStyle ?? DEFAULT_KEY_CONVENTION.style,
    keyMaxDepth:
      project.settings?.keyMaxDepth ?? DEFAULT_KEY_CONVENTION.maxDepth,
    // Materialize the default-on switches so saving writes explicit values.
    lintRules: Object.fromEntries(
      lintRuleCatalog.map(({ id }) => [
        id,
        project.settings?.lintRules?.[id] ?? true,
      ]),
    ),
    i18nDialect: project.settings?.i18nDialect ?? DEFAULT_I18N_DIALECT,
    ruleSeverity: Object.fromEntries(
      severityRuleCatalog.map(({ id }) => [
        id,
        project.settings?.ruleSeverity?.[id] ?? 'error',
      ]),
    ) as Record<string, RuleSeverity>,
    aiTranslate: project.settings?.aiTranslate ?? false,
    aiDailyLimit: project.settings?.aiDailyLimit ?? null,
    locales: [...parseLocales(project.settings?.locales)],
    localeLabels: {
      ...parseLocaleLabels(project.settings?.locales),
      ...(project.settings?.localeLabels ?? {}),
    },
  },
})

const dialectDescription = computed(
  () =>
    i18nDialectItems.find((item) => item.value === state.settings.i18nDialect)
      ?.description,
)

/**
 * The server seeds a new project's prefix from its name, so show what that
 * would be rather than an empty box that fills itself in after saving.
 */
const prefixPlaceholder = computed(() =>
  mode === 'create' ? slugKeyPrefix(state.name) : '',
)

const catalogCodes = DEFAULT_LOCALES as readonly string[]
const newLocaleCode = ref('')
const newLocaleLabel = ref('')
const localeCodeMessage = ref('')

watch(newLocaleCode, () => {
  localeCodeMessage.value = ''
})
const availableBuiltins = computed(() =>
  catalogCodes.filter((code) => !state.settings.locales.includes(code)),
)

const customCodePreview = computed(() => {
  const code = newLocaleCode.value.trim().toLowerCase()
  if (!code || localeCodeError(code)) return null
  return localeMeta(code)
})

function addBuiltin(code: string) {
  if (state.settings.locales.includes(code)) return
  state.settings.locales.push(code)
}

function removeLocale(code: string) {
  if (code === state.settings.localeFallback) return
  state.settings.locales = state.settings.locales.filter((item) => item !== code)
  state.settings.localeLabels = Object.fromEntries(
    Object.entries(state.settings.localeLabels).filter(([key]) => key !== code),
  )
}

function addLocale() {
  const code = newLocaleCode.value.trim().toLowerCase()
  const error = localeCodeError(code)
  localeCodeMessage.value = error ?? ''
  if (error) return
  if (state.settings.locales.includes(code)) {
    localeCodeMessage.value = 'Already in this project'
    return
  }
  state.settings.locales.push(code)
  const label = newLocaleLabel.value.trim()
  if (label) state.settings.localeLabels[code] = label
  newLocaleCode.value = ''
  newLocaleLabel.value = ''
}

const toast = useToast()

/*
 * Releases are project config, so the same gate as the rest of Project Settings:
 * a ProjectOwner row, not a team role.
 */
const canManageReleases = computed(
  () => mode === 'edit' && canManageProjectSettings(project),
)

const releases = ref<IProjectRelease[]>([])
const releasesLoading = ref(false)
const newReleaseName = ref('')
const addingRelease = ref(false)
const renamingId = ref<ID | null>(null)
const renameValue = ref('')

async function loadReleases() {
  if (mode !== 'edit' || !validID(project.id)) return
  releasesLoading.value = true
  try {
    releases.value =
      (await useApi<IProjectRelease[]>(
        `/api/projects/${project.id}/releases`,
      )) ?? []
  } finally {
    releasesLoading.value = false
  }
}

/** Labels live on the project payload too, so the bar's filter refreshes. */
async function refreshProject() {
  await loadReleases()
  await projectStore.getProjects()
}

/** Seeded from the payload so the Namespaces tab has names before the first read. */
const namespaces = ref<IKeyNamespace[]>(project.namespaces ?? [])
const namespacesLoading = ref(false)

/** Keys carrying the saved prefix; fetched once, the saved prefix cannot move while open. */
const savedPrefix = project.settings?.keyPrefix ?? ''
const savedPrefixKeyCount = ref(0)

async function loadPrefixUsage() {
  if (!savedPrefix || !validID(project.id)) return
  const res = await useApi<{ count: number }>(
    `/api/projects/${project.id}/i18n-keys/prefix-usage`,
  )
  savedPrefixKeyCount.value = res?.count ?? 0
}

const prefixChangeWarning = computed(() => {
  if (mode !== 'edit' || !savedPrefixKeyCount.value) return null
  if (state.settings.keyPrefix.trim() === savedPrefix) return null
  const count = savedPrefixKeyCount.value
  return `${count} existing ${count === 1 ? 'key starts' : 'keys start'} with “${savedPrefix}”. They are not renamed: new keys get the new prefix, and the old ones group by namespace only if their full name starts with one.`
})

async function loadNamespaces() {
  if (mode !== 'edit' || !validID(project.id)) return
  namespacesLoading.value = true
  try {
    namespaces.value =
      (await useApi<IKeyNamespace[]>(
        `/api/projects/${project.id}/namespaces`,
      )) ?? []
  } finally {
    namespacesLoading.value = false
  }
}

/** The Translations list reads namespaces off the project payload. */
async function refreshNamespaces() {
  await loadNamespaces()
  await projectStore.getProjects()
}

async function addRelease() {
  const name = newReleaseName.value.trim()
  if (!name || !validID(project.id)) return
  addingRelease.value = true
  try {
    await useApi(`/api/projects/${project.id}/releases`, {
      method: 'POST',
      body: { name },
    })
    newReleaseName.value = ''
    await refreshProject()
  } finally {
    addingRelease.value = false
  }
}

function startRename(release: IProjectRelease) {
  renamingId.value = release.id
  renameValue.value = release.name
}

async function commitRename(release: IProjectRelease) {
  const name = renameValue.value.trim()
  renamingId.value = null
  if (!name || name === release.name) return
  await useApi(`/api/projects/${project.id}/releases/${release.id}`, {
    method: 'PATCH',
    body: { name },
  })
  await refreshProject()
}

function confirmRemoveRelease(release: IProjectRelease) {
  confirmModal.open({
    mode: 'delete',
    title: 'Delete release',
    // The label is all that goes; the copy says so because deleting content is
    // what a reader would fear here.
    message: `Delete “${release.name}”? Pages and translations are not deleted — they simply stop being filterable by this release.`,
    okText: 'Delete',
    onOk: async (_mode, { close }) => {
      await useApi(`/api/projects/${project.id}/releases/${release.id}`, {
        method: 'DELETE',
      })
      await refreshProject()
      close()
    },
  })
}

onMounted(async () => {
  if (mode !== 'edit') {
    if (mode === 'create') {
      teams.value = (await useApi<ITeam[]>('/api/teams')) ?? []
    }
    return
  }
  await Promise.all([loadReleases(), loadNamespaces(), loadPrefixUsage()])
})

// PaddleX has no language option; OCR.space is the only one that reads it.
const showOcrLanguage = useRuntimeConfig().public.ocrProvider === 'ocrspace'

const title = computed(() => {
  switch (mode) {
    case 'create':
    default:
      return 'New Project'
    case 'edit':
      return 'Project Settings'
  }
})

const tabsItems = computed(() => [
  {
    label: 'Basic',
    icon: 'i-lucide:info',
    slot: 'basic',
    value: 'basic',
  },
  {
    label: 'Prompt',
    icon: 'i-mage:stars-c',
    slot: 'prompt',
    value: 'prompt',
  },
  {
    label: 'Settings',
    icon: 'i-lucide:settings',
    slot: 'settings',
    value: 'settings',
  },
  {
    label: 'Languages',
    icon: 'i-lucide:languages',
    slot: 'languages',
    value: 'languages',
  },
  // Creating a project stores no Consistency settings, so edit only.
  ...(mode === 'edit'
    ? [
        {
          label: 'Consistency',
          icon: 'i-lucide:list-checks',
          slot: 'consistency',
          value: 'consistency',
        },
        {
          label: 'AI translation',
          icon: 'i-lucide:wand-sparkles',
          slot: 'ai-translation',
          value: 'ai-translation',
        },
      ]
    : []),
  // Only for an existing project (a new one has no id yet) and only for a
  // Project Owner — everyone else gets the list read-only via the bar's filter.
  ...(canManageReleases.value
    ? [
        {
          label: 'Releases',
          icon: 'i-lucide:tag',
          slot: 'releases',
          value: 'releases',
        },
        {
          label: 'Namespaces',
          icon: 'i-lucide:folder-tree',
          slot: 'namespaces',
          value: 'namespaces',
        },
        {
          label: 'Local-only keys',
          icon: 'i-lucide:file-lock',
          slot: 'local-only',
          value: 'local-only',
        },
        {
          label: 'Danger zone',
          icon: 'i-lucide:triangle-alert',
          slot: 'danger',
          value: 'danger',
        },
      ]
    : []),
])

const emit = defineEmits<{
  close: [boolean]
  save: [
    Pick<IProject, 'name' | 'description' | 'settings' | 'teamId'>,
    {
      close: () => void
    },
  ]
}>()

function removalMessage(rows: { locale: string; count: number }[]) {
  const lines = rows
    .map(
      (row) =>
        `${row.locale} (${row.count} ${row.count === 1 ? 'entry' : 'entries'})`
    )
    .join(', ')
  return `These languages still have text: ${lines}. Removing them hides that text in this project. It is not deleted, and adding the language back shows it again.`
}

function emitSave(acknowledgeLocaleRemoval: boolean) {
  emit(
    'save',
    {
      name: state.name,
      description: state.description,
      teamId: state.teamId,
      settings: {
        ...state.settings,
        ...(acknowledgeLocaleRemoval
          ? { acknowledgeLocaleRemoval: true }
          : {}),
      },
    },
    { close: () => emit('close', true) }
  )
}

async function onProjectDeleted() {
  // The refresh drops the missing project and repicks a fallback.
  await projectStore.getProjects()
  emit('close', true)
}

async function onSubmit(_: FormSubmitEvent<ZProject>) {
  if (mode === 'create' && !state.teamId) {
    return
  }
  const normalized = normalizeLocaleList(state.settings.locales)
  if (!normalized.ok) {
    localeCodeMessage.value = normalized.message
    // The message is rendered on Languages, so a failure from another tab has to land there.
    activeTab.value = 'languages'
    toast.add({
      title: normalized.message,
      color: 'error',
      icon: 'i-lucide:circle-alert',
    })
    return
  }
  state.settings.locales = normalized.codes
  if (!normalized.codes.includes(state.settings.localeFallback)) {
    activeTab.value = 'languages'
    toast.add({
      title: 'Source language has to be one of the selected languages',
      color: 'error',
      icon: 'i-lucide:circle-alert',
    })
    return
  }
  const previous = parseLocales(project.settings?.locales)
  const removed = previous.filter((code) => !normalized.codes.includes(code))
  if (mode === 'edit' && removed.length && validID(project.id)) {
    const usage = await useApi<{ locales: { locale: string; count: number }[] }>(
      `/api/projects/${project.id}/locale-text-counts`,
      { query: { locales: removed.join(',') } }
    )
    const affected = (usage?.locales ?? []).filter((row) => row.count > 0)
    if (affected.length) {
      confirmModal.open({
        mode: 'warning',
        title: 'Remove languages',
        message: removalMessage(affected),
        okText: 'Remove',
        onOk: (_mode, { close }) => {
          close()
          emitSave(true)
        },
      })
      return
    }
  }
  emitSave(false)
}
</script>

<template>
  <UModal
    :title="title"
    :ui="{ content: 'sm:max-w-4xl' }"
    @update:open="(isOpen) => !isOpen && emit('close', false)"
  >
    <template #body>
      <UForm
        class="flex flex-col gap-2.5"
        :schema="zProject"
        :state="state"
        @submit="onSubmit"
      >
        <SettingsTabs v-model="activeTab" :items="tabsItems">
          <template #basic>
            <div class="flex flex-col gap-2.5">
              <UFormField label="Name" name="name">
                <UInput v-model="state.name" class="w-full" />
              </UFormField>
              <UFormField label="Description" name="description">
                <UTextarea
                  v-model="state.description"
                  class="w-full"
                  :rows="3"
                  :maxrows="3"
                  autoresize
                />
              </UFormField>
              <UFormField v-if="mode === 'create'" label="Team" name="teamId">
                <USelect
                  v-model="state.teamId"
                  class="w-full"
                  placeholder="Select a team"
                  :items="ownedTeams"
                />
              </UFormField>
              <UAlert
                v-if="mode === 'create' && ownedTeams.length === 0"
                variant="soft"
                color="warning"
                title="No team"
                description="You need to be in a team to create a project. Ask an Admin to create a team, or join with an invite code."
              />
            </div>
          </template>
          <template #prompt>
            <MarkdownPrompt v-model="state.settings.prompt" />
          </template>
          <template #settings>
            <div class="flex flex-col gap-2.5">
              <!--
                Not `text-sm font-medium`: that is what the field labels below
                already use, so a heading in those clothes reads as one more
                label rather than as a section.
              -->
              <template v-if="showOcrLanguage">
                <h3 class="text-xs font-medium text-muted uppercase">OCR</h3>
                <UFormField label="OCR Language" name="settings.ocrLanguage">
                  <OCRLanguageSelect
                    v-model="state.settings.ocrLanguage"
                    class="w-full"
                    default-value="eng"
                  />
                </UFormField>
              </template>
              <h3 class="text-xs font-medium text-muted uppercase">
                AI key naming
              </h3>
              <div class="flex items-center gap-4">
                <UFormField
                  class="flex-1"
                  label="Key Prefix"
                  name="settings.keyPrefix"
                  description="Optional. Namespaces and page key paths sit after it."
                >
                  <UInput
                    v-model="state.settings.keyPrefix"
                    class="w-full"
                    :placeholder="prefixPlaceholder"
                  />
                </UFormField>
                <UFormField
                  class="flex-1"
                  label="Key Separator"
                  name="settings.keySeparator"
                >
                  <UInput
                    v-model="state.settings.keySeparator"
                    class="w-full font-mono"
                  />
                </UFormField>
              </div>
              <UAlert
                v-if="prefixChangeWarning"
                variant="soft"
                color="warning"
                icon="i-lucide:triangle-alert"
                :description="prefixChangeWarning"
              />
              <div class="flex items-center gap-4">
                <UFormField
                  class="flex-1"
                  label="Key Style"
                  name="settings.keyStyle"
                >
                  <USelect
                    v-model="state.settings.keyStyle"
                    :items="KEY_STYLES"
                    class="w-full"
                  />
                </UFormField>
                <UFormField
                  class="flex-1"
                  label="Key Max Depth"
                  name="settings.keyMaxDepth"
                >
                  <UInput
                    v-model.number="state.settings.keyMaxDepth"
                    type="number"
                    class="w-full"
                    :min="1"
                    :max="10"
                  />
                </UFormField>
              </div>
              <UAlert
                variant="soft"
                color="neutral"
                icon="i-lucide:info"
                description="Used when the AI names a key. A new key must start with the prefix (when set) and use only letters, digits, '.', '_' and '-'. Separator, style and max depth are suggestions: a key that differs is flagged, never refused."
              />
            </div>
          </template>
          <template #languages>
            <div class="flex flex-col gap-4">
              <section class="flex flex-col gap-2">
                <h3 class="text-xs font-medium text-muted uppercase">
                  In this project
                </h3>
                <div class="flex flex-wrap gap-2">
                  <div
                    v-for="code in state.settings.locales"
                    :key="code"
                    class="inline-flex items-center rounded-full border"
                    :class="
                      code === state.settings.localeFallback
                        ? 'border-primary bg-primary/10'
                        : 'border-default bg-elevated'
                    "
                  >
                    <UPopover :content="{ align: 'start', side: 'bottom' }">
                      <button
                        type="button"
                        class="inline-flex min-w-0 cursor-pointer items-center gap-1.5 rounded-full border-0 bg-transparent py-1 pl-2 outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        :class="
                          code === state.settings.localeFallback
                            ? 'pr-2.5'
                            : 'pr-1'
                        "
                      >
                        <UIcon
                          :name="localeFlagIcon(code)"
                          class="size-4 shrink-0"
                        />
                        <span
                          class="min-w-0 max-w-40 truncate text-sm"
                          :title="`${localeMeta(code, state.settings.localeLabels[code]).label} (${code})`"
                        >
                          {{
                            localeMeta(code, state.settings.localeLabels[code])
                              .label
                          }}
                        </span>
                        <span
                          v-if="!catalogCodes.includes(code)"
                          class="size-1.5 shrink-0 rounded-full bg-inverted"
                          title="Custom language"
                        />
                        <span
                          v-if="!catalogCodes.includes(code)"
                          class="sr-only"
                        >
                          Custom language
                        </span>
                        <span
                          v-if="code === state.settings.localeFallback"
                          class="px-0.5 text-sm leading-none text-primary"
                          title="Source language"
                          aria-hidden="true"
                        >
                          ★
                        </span>
                        <span
                          v-if="code === state.settings.localeFallback"
                          class="sr-only"
                        >
                          Source language
                        </span>
                      </button>
                      <template #content>
                        <div class="flex w-64 flex-col gap-3 p-3">
                          <UFormField label="Code">
                            <UInput
                              :model-value="code"
                              readonly
                              :leading-icon="localeFlagIcon(code)"
                              class="w-full font-mono"
                            />
                          </UFormField>
                          <UFormField label="Display name">
                            <UInput
                              :model-value="
                                state.settings.localeLabels[code] ?? ''
                              "
                              :placeholder="localeMeta(code).label"
                              maxlength="80"
                              class="w-full"
                              @keydown.enter.prevent
                              @update:model-value="
                                state.settings.localeLabels[code] = String(
                                  $event,
                                )
                              "
                            />
                          </UFormField>
                          <UButton
                            v-if="code !== state.settings.localeFallback"
                            type="button"
                            color="neutral"
                            variant="soft"
                            icon="i-lucide:star"
                            label="Set as source"
                            class="self-start"
                            @click="state.settings.localeFallback = code"
                          />
                          <p v-else class="text-sm text-muted">
                            This is the source language.
                          </p>
                        </div>
                      </template>
                    </UPopover>
                    <UButton
                      v-if="code !== state.settings.localeFallback"
                      type="button"
                      size="xs"
                      color="neutral"
                      variant="ghost"
                      icon="i-lucide:x"
                      square
                      class="mr-0.5 rounded-full"
                      :aria-label="`Remove ${localeMeta(code, state.settings.localeLabels[code]).label}`"
                      @click="removeLocale(code)"
                    />
                  </div>
                </div>
                <p class="text-xs text-muted">
                  ★ is the source language. Click a language to edit its
                  display name.
                </p>
              </section>
              <section
                class="flex flex-col gap-4 rounded-lg border border-default bg-elevated/50 p-4"
              >
                <h3 class="text-sm font-medium text-highlighted">
                  Add a language
                </h3>
                <div class="flex flex-col gap-2">
                  <h4 class="text-xs font-medium text-muted uppercase">
                    Built-in
                  </h4>
                  <div
                    v-if="availableBuiltins.length"
                    class="flex flex-wrap gap-2"
                  >
                    <button
                      v-for="code in availableBuiltins"
                      :key="code"
                      type="button"
                      class="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-full border border-dashed border-muted bg-transparent px-2 py-1 outline-none hover:border-default hover:bg-elevated focus-visible:ring-2 focus-visible:ring-primary"
                      :aria-label="`Add ${localeMeta(code).label} (${code})`"
                      @click="addBuiltin(code)"
                    >
                      <UIcon
                        name="i-lucide:plus"
                        class="size-3.5 shrink-0 text-muted"
                        aria-hidden="true"
                      />
                      <UIcon
                        :name="localeFlagIcon(code)"
                        class="size-4 shrink-0"
                      />
                      <span
                        class="min-w-0 max-w-40 truncate text-sm"
                        :title="`${localeMeta(code).label} (${code})`"
                      >
                        {{ localeMeta(code).label }}
                      </span>
                    </button>
                  </div>
                  <p v-else class="text-sm text-muted">
                    All built-in languages are added
                  </p>
                </div>
                <div class="flex flex-col gap-3">
                  <h4 class="text-xs font-medium text-muted uppercase">
                    Custom language
                  </h4>
                  <UFormField
                    label="Code"
                    required
                    :error="localeCodeMessage || undefined"
                  >
                    <UInput
                      v-model="newLocaleCode"
                      placeholder="pt_br"
                      class="w-full font-mono"
                      @keydown.enter.prevent="addLocale"
                    />
                  </UFormField>
                  <div class="flex flex-col gap-1 text-xs leading-relaxed text-muted">
                    <p>
                      Lowercase letters and underscores, language first:
                      <code class="font-mono text-default">pt_br</code>,
                      <code class="font-mono text-default">zh_hant</code>,
                      <code class="font-mono text-default">sv_se</code>. Not
                      <code class="font-mono text-default">pt-BR</code>.
                    </p>
                    <p class="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <a
                        href="https://www.w3.org/International/questions/qa-choosing-language-tags"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline"
                      >
                        Choosing language tags
                        <UIcon
                          name="i-lucide:external-link"
                          class="size-3 shrink-0"
                          aria-hidden="true"
                        />
                      </a>
                      <a
                        href="https://r12a.github.io/app-subtags/"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline"
                      >
                        Find a subtag
                        <UIcon
                          name="i-lucide:external-link"
                          class="size-3 shrink-0"
                          aria-hidden="true"
                        />
                      </a>
                    </p>
                    <p>
                      Look up the BCP 47 tag, then lowercase it and replace
                      <code class="font-mono text-default">-</code> with
                      <code class="font-mono text-default">_</code>.
                    </p>
                  </div>
                  <UFormField label="Display name">
                    <UInput
                      v-model="newLocaleLabel"
                      :placeholder="
                        customCodePreview?.label ?? 'Optional'
                      "
                      maxlength="80"
                      class="w-full"
                      @keydown.enter.prevent="addLocale"
                    />
                  </UFormField>
                  <div
                    v-if="customCodePreview"
                    class="inline-flex w-fit items-center gap-1.5 rounded-full border border-default bg-elevated px-2 py-0.5"
                  >
                    <UIcon
                      :name="customCodePreview.icon"
                      class="size-4 shrink-0"
                    />
                    <span class="text-sm">{{ customCodePreview.label }}</span>
                  </div>
                  <UButton
                    type="button"
                    color="neutral"
                    variant="soft"
                    icon="i-lucide:plus"
                    label="Add language"
                    class="self-start"
                    @click="addLocale"
                  />
                </div>
              </section>
            </div>
          </template>
          <template #consistency>
            <div class="flex flex-col gap-5">
              <section class="flex flex-col gap-2">
                <h3 class="text-xs font-medium text-muted uppercase">
                  Message syntax
                </h3>
                <UFormField
                  name="settings.i18nDialect"
                  :description="dialectDescription"
                >
                  <USelect
                    v-model="state.settings.i18nDialect"
                    :items="i18nDialectItems"
                    class="w-full"
                  />
                </UFormField>
              </section>

              <section class="flex flex-col gap-2">
                <h3 class="text-xs font-medium text-muted uppercase">
                  Rule severity
                </h3>
                <div
                  v-for="rule in severityRuleCatalog"
                  :key="rule.id"
                  class="flex items-start justify-between gap-6"
                >
                  <div class="flex flex-col gap-0.5">
                    <span class="text-sm font-medium text-default">
                      {{ rule.label }}
                    </span>
                    <span class="text-xs text-muted">
                      {{ rule.description }}
                    </span>
                  </div>
                  <USelect
                    v-model="state.settings.ruleSeverity[rule.id]"
                    :items="ruleSeverityItems"
                    class="w-32 shrink-0"
                  />
                </div>
              </section>

              <section class="flex flex-col gap-2">
                <h3 class="text-xs font-medium text-muted uppercase">
                  Lint rules
                </h3>
                <div class="grid grid-cols-2 gap-x-6 gap-y-2">
                  <USwitch
                    v-for="rule in lintRuleCatalog"
                    :key="rule.id"
                    v-model="state.settings.lintRules[rule.id]"
                    :label="rule.label"
                  />
                </div>
                <p class="text-xs text-muted">
                  Style suggestions, flagged as info — nothing is ever blocked.
                </p>
              </section>

              <UAlert
                variant="soft"
                color="neutral"
                icon="i-lucide:info"
                description="Applies to the Consistency page (Plus) and the live check in its Resolve drawer."
              />
            </div>
          </template>
          <template #ai-translation>
            <div class="flex flex-col gap-4">
              <USwitch
                v-model="state.settings.aiTranslate"
                label="AI pre-translation"
                description="Adds AI pre-translation to the Translations page. Results are only ever saved as drafts."
              />
              <UFormField
                label="Daily limit"
                name="settings.aiDailyLimit"
                description="Translations AI may write per day, for the whole project. Leave empty for no limit."
              >
                <UInput
                  :model-value="String(state.settings.aiDailyLimit ?? '')"
                  type="number"
                  class="w-40"
                  :min="1"
                  placeholder="No limit"
                  @update:model-value="
                    state.settings.aiDailyLimit =
                      String($event) === '' ? null : Number($event)
                  "
                />
              </UFormField>
              <UAlert
                variant="soft"
                color="neutral"
                icon="i-lucide:info"
                description="Source text is sent to the AI model your server is configured with. The model itself is set by the server, not here."
              />
            </div>
          </template>
          <template #releases>
            <div class="flex flex-col gap-2.5">
              <p v-if="releasesLoading" class="text-xs text-muted">Loading…</p>
              <p v-else-if="releases.length === 0" class="text-xs text-muted">
                No releases yet. Create one to group pages and translations by
                the version they shipped in.
              </p>
              <ul v-else class="flex flex-col gap-1">
                <li
                  v-for="release in releases"
                  :key="release.id"
                  class="flex items-center gap-2"
                >
                  <UInput
                    v-if="renamingId === release.id"
                    v-model="renameValue"
                    class="min-w-0 flex-1"
                    size="sm"
                    autofocus
                    @blur="commitRename(release)"
                    @keydown.enter.prevent="commitRename(release)"
                    @keydown.esc="renamingId = null"
                  />
                  <button
                    v-else
                    type="button"
                    class="min-w-0 flex-1 truncate rounded px-2 py-1 text-left text-sm hover:bg-elevated"
                    @click="startRename(release)"
                  >
                    {{ release.name }}
                  </button>
                  <UButton
                    size="xs"
                    color="error"
                    variant="ghost"
                    icon="i-lucide:trash-2"
                    square
                    :aria-label="`Delete ${release.name}`"
                    @click="confirmRemoveRelease(release)"
                  />
                </li>
              </ul>
              <div class="flex items-center gap-2">
                <UInput
                  v-model="newReleaseName"
                  class="min-w-0 flex-1"
                  size="sm"
                  placeholder="New release name"
                  @keydown.enter.prevent="addRelease"
                />
                <UButton
                  size="sm"
                  label="Add"
                  icon="i-lucide:plus"
                  :loading="addingRelease"
                  :disabled="!newReleaseName.trim()"
                  @click="addRelease"
                />
              </div>
              <p class="text-xs text-muted">
                Renaming or deleting a release never touches the pages and
                translations on it.
              </p>
            </div>
          </template>
          <template #namespaces>
            <ProjectNamespacesPanel
              :project-id="project.id"
              :namespaces="namespaces"
              :loading="namespacesLoading"
              :key-prefix="savedPrefix"
              :separator="
                project.settings?.keySeparator ??
                DEFAULT_KEY_CONVENTION.separator
              "
              @changed="refreshNamespaces"
            />
          </template>
          <template #local-only>
            <ProjectLocalOnlyPanel :project-id="project.id" />
          </template>
          <template #danger>
            <ProjectDangerPanel
              :project="project"
              @deleted="onProjectDeleted"
            />
          </template>
        </SettingsTabs>
        <div class="w-full flex justify-end gap-6 mt-4">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="emit('close', false)"
          />
          <UButton label="Submit" type="submit" icon="i-lucide-save" />
        </div>
      </UForm>
    </template>
  </UModal>
</template>
