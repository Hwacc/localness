<script setup lang="ts">
import { DEFAULT_LOCALE_FALLBACK } from '#shared/constants'
import { formatI18nKeyDisplay } from '#shared/utils'
import { localeMeta, parseLocales } from '#shared/utils/locale'
import { isEmpty, omit } from 'lodash-es'
import type { ZTagState } from '~/composables/useEditTagState'
import { zTagState } from '~/composables/useEditTagState'
import InputModal from './InputModal.vue'
import { AlertModal, HistoryModal } from '#components'
import type { ITranslationLog } from '~~/shared/types/Translation'

const props = defineProps<{
  tag: ITag
  clip: string
  loading?: boolean
  /** The last generation for this tag. Cleared when a new one starts. */
  suggestion?: I18nKeySuggestion | null
}>()
const { tag, clip, loading } = toRefs(props)

/*
 * `suggestion` is a prop the parent patches per generation, so waving the panel
 * away is a local decision: it hides here, and the parent's copy is replaced the
 * next time it generates anyway.
 */
const suggestionDismissed = ref(false)
watch(
  () => props.suggestion,
  () => {
    suggestionDismissed.value = false
  },
)
function dismissSuggestion() {
  suggestionDismissed.value = true
}
const tabsItems = [
  {
    label: 'Basic',
    desc: '',
    icon: 'i-lucide:info',
    slot: 'basic',
  },
  {
    label: 'Styles',
    desc: '',
    icon: 'i-devicon:styledcomponents',
    slot: 'styles',
  },
  {
    label: 'Prompt',
    desc: '',
    icon: 'i-mage:stars-c',
    slot: 'prompt',
  },
  {
    label: 'Translations',
    desc: '',
    icon: 'i-garden:translation-exists-stroke-12',
    slot: 'translations',
  },
]

const emit = defineEmits<{
  close: [value: boolean]
  save: [
    payload: {
      tag: Omit<ZTagState, 'translation' | 'settings'>
      settings: ZTagSetting
      translation?: ZTranslation
      close: () => void
    },
  ]
  createTrans: [
    payload: {
      type: 'ocr' | 'link' | 'manual'
      translation?: ZTranslation
      /** Labels for the entry this creates; unused by the `link` branch. */
      releaseIds?: number[]
    },
  ]
  createI18nKey: [
    payload: {
      id: ID
      sourceText: string
      i18nKey?: string
      prompt?: string
    },
  ]
  /** The entry was unpublished here, so the tag has to be picked up again. */
  reverted: []
  /** AI wrote, accepted or reverted a draft on the entry; the tag is now stale. */
  aiChanged: []
}>()

const overlay = useOverlay()
const projectStore = useProjectStore()

/** The language a key's original text lives in; the source block here edits it. */
const sourceLocale = computed(
  () =>
    projectStore.curProject?.settings?.localeFallback ||
    DEFAULT_LOCALE_FALLBACK,
)
const labelOverrides = computed(
  () => projectStore.curProject?.settings?.localeLabels,
)
const sourceItem = computed(() =>
  localeMeta(sourceLocale.value, labelOverrides.value?.[sourceLocale.value]),
)
/** The source language is edited in the block above, so it is not a target here. */
const targetLanguages = computed(() =>
  parseLocales(projectStore.curProject?.settings?.locales)
    .filter((code) => code !== sourceLocale.value)
    .map((code) => localeMeta(code, labelOverrides.value?.[code])),
)

const selectedLanguage = ref('')
watch(
  targetLanguages,
  (list) => {
    if (!list.some((item) => item.value === selectedLanguage.value)) {
      selectedLanguage.value = list[0]?.value ?? ''
    }
  },
  { immediate: true },
)
const selectedItem = computed(() => {
  const language = targetLanguages.value.find(
    (item) => item.value === selectedLanguage.value,
  )
  return {
    icon: language?.icon || 'i-lucide:languages',
    label: language?.label || 'Unknown',
  }
})

const selectedFramework = ref<'vue' | 'react'>('vue')
const { state, seededReleaseIds } = useEditTagState(tag)

/** Boxes bound to this key: a label change on it reaches every one of them. */
const keyBoxCount = ref(0)
watch(
  () => [tag.value.translationID, projectStore.curProject?.id] as const,
  async ([keyId, projectId]) => {
    keyBoxCount.value = 0
    if (!validID(keyId) || !validID(projectId)) return
    const refs = await useApi<II18nKeyRefs>(
      `/api/projects/${projectId}/i18n-keys/${keyId}/refs`,
    ).catch(() => null)
    if (tag.value.translationID !== keyId) return
    keyBoxCount.value = (refs?.pages ?? []).reduce(
      (sum, page) => sum + page.tags.length,
      0,
    )
  },
  { immediate: true },
)
const releasesSharedNote = computed(() => {
  if (keyBoxCount.value < 2) return ''
  const changed = !sameReleaseIds(
    state.releaseIds ?? [],
    seededReleaseIds.value,
  )
  return changed
    ? `This key is used by ${keyBoxCount.value} boxes, so this change applies to all of them. Bind a separate key to give one box its own releases.`
    : `Shared by ${keyBoxCount.value} boxes that use this key.`
})

/** `vue` and `react` are one value under two names, so an edit lands in both. */
function setLocaleDraft(locale: string, value: string) {
  if (!state.translation) {
    state.translation = {}
  }
  for (const framework of ['vue', 'react'] as const) {
    const temp = state.translation[framework] ?? {}
    temp[locale] = value
    state.translation[framework] = temp
  }
}

/** The original text is the source language's entry, not a field beside the map. */
const sourceText = computed<string>({
  get(): string {
    return (
      (state.translation?.[selectedFramework.value]?.[
        sourceLocale.value
      ] as string) || ''
    )
  },
  set(value: string) {
    setLocaleDraft(sourceLocale.value, value)
  },
})

/** Shows the `New` button — the only way to spin off a separate entry here. */
const isSourceTextChanged = computed(() => {
  const edited = sourceText.value.trim()
  if (!edited) return false
  const original = String(
    (
      tag.value.translation?.[selectedFramework.value] as
        | Record<string, string>
        | undefined
    )?.[sourceLocale.value] ?? '',
  )
  return edited !== original.trim()
})

/**
 * Text edits on a published entry land as drafts, served once published again.
 * Only the key is fixed: code and delivery look it up by name.
 */
const isPublished = computed(() => state.translation?.published === true)

const { status: aiStatus } = useAiTranslateStatus(
  computed(() => projectStore.curProject?.id),
)
const aiReady = computed(() =>
  Boolean(
    aiStatus.value?.enabled &&
    aiStatus.value.configured &&
    validID(tag.value.translationID),
  ),
)

function storedText(locale: string) {
  return String(
    (tag.value.translation?.vue as Record<string, string> | undefined)?.[
      locale
    ] ?? '',
  )
}

const ai = useAiCell({
  projectId: computed(() => projectStore.curProject?.id),
  keyId: () => tag.value.translationID,
  writable: () => true,
  getText: (locale) =>
    String(
      (state.translation?.vue as Record<string, string> | undefined)?.[
        locale
      ] ?? '',
    ),
  setText: setLocaleDraft,
  original: storedText,
  onChanged: () => emit('aiChanged'),
})
const aiResult = computed(() => ai.resultFor(selectedLanguage.value)[0])

/** A proposal nobody accepted is not the user's text, so Save must not write it. */
function withoutProposals<T extends object>(map: T | null | undefined) {
  const pending = Object.keys(ai.results.value).filter(
    (locale) => ai.results.value[locale]?.proposal,
  )
  return map ? omit(map, pending) : map
}

/** AI writes straight to the entry, so an unsaved edit in the field would be lost. */
const hasUnsavedLocaleEdit = computed(
  () =>
    !aiResult.value &&
    ai.run.value?.code !== selectedLanguage.value &&
    editableTranslationContent.value !== storedText(selectedLanguage.value),
)
const aiButtonHint = computed(() => {
  if (ai.run.value?.code === selectedLanguage.value) return 'Stop'
  if (hasUnsavedLocaleEdit.value) return 'Save your edits first'
  return storedText(selectedLanguage.value)
    ? 'Re-translate with AI'
    : 'Translate with AI'
})

const i18nKeyDisplay = computed({
  get: () => formatI18nKeyDisplay(state.i18nKey),
  set: (value: string) => {
    const next = value.trim()
    if (next === formatI18nKeyDisplay(state.i18nKey)) return
    state.i18nKey = next
  },
})

/** Taking a suggestion ends the panel's job, the same way waving it away does. */
function onPickSuggestion(key: string) {
  i18nKeyDisplay.value = key
  dismissSuggestion()
}

/*
 * A typed key can already be in the project, and the tag save path reuses the
 * existing entry silently — so this is the only place a user finds out that the
 * key they typed belongs to a different text.
 */
const keyDuplicate = ref<I18nKeyDuplicate | null>(null)
let duplicateTimer: ReturnType<typeof setTimeout> | undefined

async function lookupDuplicate() {
  const key = state.i18nKey?.trim()
  const projectId = projectStore.curProject.id
  // Nothing to say about the key this tag already carries.
  if (key === (tag.value.i18nKey ?? '').trim()) {
    keyDuplicate.value = null
    return
  }
  if (!key || !validID(projectId)) {
    keyDuplicate.value = null
    return
  }
  const params = new URLSearchParams({
    sourceText: sourceText.value,
  })
  params.append('keys', key)
  const res = await useApi<{ duplicates: I18nKeyDuplicate[] }>(
    `/api/projects/${projectId}/i18n-keys/check?${params}`,
  )
  keyDuplicate.value = res?.duplicates?.[0] ?? null
}

watch(
  () => [state.i18nKey, sourceText.value],
  () => {
    clearTimeout(duplicateTimer)
    duplicateTimer = setTimeout(lookupDuplicate, 400)
  },
  { immediate: true },
)
onBeforeUnmount(() => clearTimeout(duplicateTimer))

const editableTranslationContent = computed<string>({
  get(): string {
    return (
      (state.translation?.[selectedFramework.value]?.[
        selectedLanguage.value
      ] as string) || ''
    )
  },
  set(value: string) {
    setLocaleDraft(selectedLanguage.value, value)
  },
})

/** Order-insensitive: the picker appends, so the same set can come back reordered. */
function sameReleaseIds(a: number[], b: number[]) {
  const left = [...a].sort()
  const right = [...b].sort()
  return left.length === right.length && left.every((id, i) => id === right[i])
}

/**
 * A save that would bind an entry whose labels this dialog never saw must not send
 * the default we seeded — that would refile someone else's entry. Every other case
 * is safe: an untouched set is exactly what the bound entry already carries.
 */
function releaseIdsForSave() {
  const chosen = state.releaseIds ?? []
  const bindsUnseenEntry =
    !validID(tag.value.translationID) && Boolean(keyDuplicate.value)
  if (bindsUnseenEntry && sameReleaseIds(chosen, seededReleaseIds.value)) {
    return undefined
  }
  return chosen
}

async function onSubmit() {
  // The debounce may not have run yet, and that lookup is the only thing that says
  // whether this save creates an entry or binds one that already exists.
  if (!validID(tag.value.translationID) && state.i18nKey.trim()) {
    await lookupDuplicate()
  }
  try {
    emit('save', {
      tag: {
        ...omit(state, ['translation', 'settings']),
        releaseIds: releaseIdsForSave(),
      },
      settings: state.settings,
      translation: {
        id: tag.value.translationID,
        ...state.translation,
        vue: withoutProposals(state.translation?.vue),
        react: withoutProposals(state.translation?.react),
      },
      close: () => emit('close', true),
    })
  } catch (error) {
    console.error(error)
  }
}

const inputModal = overlay.create(InputModal)
function onCreateTranslation(type: 'ocr' | 'link' | 'manual') {
  if (type === 'manual') {
    const _emit = () => {
      const trimmed = sourceText.value.trim()
      if (!trimmed) return
      emit('createTrans', {
        type,
        translation: {
          ...state.translation,
          fingerprint: fpTranslation(trimmed),
        },
        releaseIds: state.releaseIds,
      })
    }
    if (!sourceText.value.trim()) {
      inputModal.open({
        title: 'Input Dialog',
        label: 'Enter the original text to create',
        textArea: true,
        onClose: (value) => {
          if (value) {
            sourceText.value = value
            _emit()
          }
        },
      })
    } else {
      _emit()
    }
    return
  }
  emit('createTrans', {
    type,
    // Only a branch that creates an entry has one to label: `link` binds an entry
    // that already carries its own.
    releaseIds: type === 'ocr' ? state.releaseIds : undefined,
  })
}

async function onCreateI18nKey() {
  const trimmed = sourceText.value.trim()
  if (!trimmed) return
  emit('createI18nKey', {
    id: tag.value.id,
    i18nKey: state.i18nKey,
    sourceText: trimmed,
    prompt: state.settings.prompt,
  })
}

const unpublishModal = overlay.create(AlertModal)

/** Lives here rather than with the save flow: nothing about the tag is written. */
function onUnpublish() {
  unpublishModal.open({
    mode: 'warning',
    title: 'Unpublish',
    message: `Unpublish “${formatI18nKeyDisplay(
      tag.value.i18nKey ?? '',
    )}”? Its published text is withdrawn from export and delivery until you publish again; drafts stay.`,
    okText: 'Unpublish',
    onOk: async (_mode, { close }) => {
      unpublishModal.patch({ loading: true })
      try {
        await useApi(`/api/projects/${projectStore.curProject.id}/unpublish`, {
          method: 'POST',
          body: { keyIds: [tag.value.translationID] },
        })
        close()
        emit('reverted')
      } finally {
        unpublishModal.patch({ loading: false })
      }
    },
  })
}

const transHistoryModal = overlay.create(HistoryModal)
async function onViewTranslationHistory() {
  const history = await useApi<ITranslationLog[]>(
    `/api/translation/${tag.value.translationID}/history`,
    {
      method: 'GET',
    },
  )
  transHistoryModal.open({
    title: 'Translation History',
    history,
  })
}

const previewStyle = computed(() => ({
  border: `${state.settings.style.strokeWidth}px solid ${state.settings.style.stroke}`,
  borderRadius: `${state.settings.style.cornerRadius}px`,
}))

const previewLabelStyle = computed(() => {
  let position: {
    top?: number | string
    right?: number | string
    bottom?: number | string
    left?: number | string
    transform: string
  } = {
    top: 0,
    right: 0,
    transform: 'translateY(-100%)',
  }
  switch (state.settings.labelStyle.align) {
    case 'top-left':
      position = {
        top: '2px',
        left: 0,
        transform: 'translateY(-100%)',
      }
      break
    case 'top-right':
    default:
      break
    case 'bottom-left':
      position = {
        bottom: '-2px',
        left: 0,
        transform: 'translateY(100%)',
      }
      break
    case 'bottom-right':
      position = {
        bottom: '-2px',
        right: 0,
        transform: 'translateY(100%)',
      }
      break
    case 'left':
      position = {
        top: '50%',
        left: '-2px',
        transform: 'translateX(-100%) translateY(-50%)',
      }
      break
    case 'right':
      position = {
        top: '50%',
        right: '-2px',
        transform: 'translateX(100%) translateY(-50%)',
      }
      break
  }
  return {
    color: state.settings.labelStyle.fill,
    fontSize: state.settings.labelStyle.fontSize + 'px',
    fontWeight: state.settings.labelStyle.fontWeight,
    ...position,
  }
})
</script>

<template>
  <UModal
    title="Tag Info"
    :dismissible="!loading"
    :ui="{ content: 'sm:max-w-3xl' }"
    @update:open="(isOpen) => !isOpen && emit('close', false)"
  >
    <template #body>
      <UForm
        class="w-full"
        :schema="zTagState"
        :state="state"
        @submit="onSubmit"
        @error="(e) => console.error('error', e)"
      >
        <SettingsTabs :items="tabsItems">
          <template #basic>
            <div class="flex flex-col gap-2.5">
              <UFormField label="Tag Clip">
                <img
                  class="w-full h-25 object-center object-scale-down"
                  :src="clip"
                />
              </UFormField>
              <div class="w-full flex items-center gap-2.5">
                <UFormField class="flex-1" label="ID">
                  <UInput
                    class="w-full"
                    disabled
                    :model-value="String(tag.id)"
                  />
                </UFormField>
                <UFormField class="flex-1" label="TagID">
                  <UInput class="w-full" disabled :model-value="tag.tagID" />
                </UFormField>
              </div>
              <UFormField
                class="w-full"
                label="Size"
                :ui="{ container: 'grow flex items-center gap-2.5' }"
              >
                <UInput
                  class="grow"
                  disabled
                  :model-value="Math.floor(tag.width)"
                />
                <span class="text-muted">x</span>
                <UInput
                  class="grow"
                  disabled
                  :model-value="Math.floor(tag.height)"
                />
              </UFormField>
              <UFormField
                class="w-full"
                label="Position"
                :ui="{ container: 'grow flex items-center gap-2.5' }"
              >
                <UInput
                  class="grow"
                  disabled
                  :model-value="Math.floor(tag.x)"
                />
                <span class="text-muted">,</span>
                <UInput
                  class="grow"
                  disabled
                  :model-value="Math.floor(tag.y)"
                />
                <UButton
                  :icon="
                    state.settings.locked
                      ? 'i-lucide:lock-keyhole'
                      : 'i-lucide:lock-keyhole-open'
                  "
                  size="md"
                  color="primary"
                  variant="outline"
                  @click="state.settings.locked = !state.settings.locked"
                />
              </UFormField>
            </div>
          </template>
          <template #styles>
            <div class="flex flex-col gap-4">
              <UFormField label="Preview">
                <div
                  class="w-full flex items-center justify-center h-16 image-container"
                >
                  <div
                    class="w-[50%] h-[calc(100%-2rem)] my-auto relative"
                    :style="previewStyle"
                  >
                    <div class="absolute" :style="previewLabelStyle">Label</div>
                  </div>
                </div>
              </UFormField>
              <div class="grid grid-cols-3 gap-4">
                <UFormField label="Stroke Color">
                  <LineColorPicker
                    v-model="state.settings.style.stroke"
                    class="w-full h-8"
                  />
                </UFormField>
                <UFormField label="Stroke Width">
                  <LineWidthSelect
                    v-model="state.settings.style.strokeWidth"
                    class="w-full h-8 line-width-select"
                    :line-color="state.settings.style.stroke"
                  />
                </UFormField>
                <UFormField label="Corner Radius">
                  <div class="flex items-center gap-4 h-8">
                    <USlider
                      v-model="state.settings.style.cornerRadius"
                      class="flex-1"
                      :min="0"
                      :max="10"
                      :step="1"
                    />
                    <span>{{ state.settings.style.cornerRadius }} px</span>
                  </div>
                </UFormField>
                <UFormField label="Text Color">
                  <LineColorPicker
                    v-model="state.settings.labelStyle.fill"
                    class="w-full h-8"
                  />
                </UFormField>
                <UFormField label="Text Weight">
                  <USelect
                    v-model="state.settings.labelStyle.fontWeight"
                    :items="[
                      { label: 'Normal', value: 'normal' },
                      { label: 'Bold', value: 'bold' },
                    ]"
                    class="w-full h-8"
                  />
                </UFormField>
                <UFormField label="Text Size">
                  <div class="flex items-center gap-4 h-8">
                    <USlider
                      v-model="state.settings.labelStyle.fontSize"
                      class="flex-1"
                      :min="12"
                      :max="20"
                      :step="1"
                    />
                    <span>{{ state.settings.labelStyle.fontSize }} px</span>
                  </div>
                </UFormField>
                <UFormField label="Text Align">
                  <USelect
                    v-model="state.settings.labelStyle.align"
                    :items="[
                      { label: 'Top-Left', value: 'top-left' },
                      { label: 'Top-Right', value: 'top-right' },
                      { label: 'Bottom-Left', value: 'bottom-left' },
                      { label: 'Bottom-Right', value: 'bottom-right' },
                      { label: 'Left', value: 'left' },
                      { label: 'Right', value: 'right' },
                    ]"
                    class="w-full h-8"
                  />
                </UFormField>
              </div>
            </div>
          </template>
          <template #prompt>
            <MarkdownPrompt v-model="state.settings.prompt" />
          </template>
          <template #translations>
            <!-- The box's own pixels, so text can be checked against the screenshot while editing. -->
            <img
              v-if="clip"
              class="mb-2.5 h-25 w-full rounded-lg border border-default bg-elevated object-scale-down object-center"
              :src="clip"
              alt="Tag clip"
            />
            <div
              v-if="isEmpty(state.translation)"
              class="flex flex-col items-center justify-center min-h-50 gap-4"
            >
              <UIcon name="mingcute:empty-box-line" size="4rem" />
              <p class="text-muted">No translation yet</p>
              <UButton
                color="neutral"
                variant="soft"
                icon="i-lucide-link"
                :disabled="loading"
                @click="onCreateTranslation('link')"
              >
                Link an existing translation
              </UButton>
              <span>OR</span>
              <div class="flex gap-4">
                <UButton
                  color="neutral"
                  variant="soft"
                  icon="i-lucide:a-large-small"
                  :disabled="loading"
                  @click="onCreateTranslation('manual')"
                >
                  Create New
                </UButton>
                <UButton
                  color="primary"
                  variant="solid"
                  icon="i-mdi:ocr"
                  :disabled="loading"
                  @click="onCreateTranslation('ocr')"
                >
                  Create with OCR
                </UButton>
              </div>
            </div>
            <div v-else class="flex flex-col gap-2.5">
              <div
                v-if="isPublished"
                class="flex items-center gap-2 rounded-lg border border-default px-3 py-2"
              >
                <UIcon
                  name="i-lucide:lock"
                  class="size-4 shrink-0 text-muted"
                />
                <p class="text-xs text-muted">
                  Published. Text edits are saved as drafts and go live when you
                  publish; unpublish to change the key.
                </p>
                <UButton
                  class="ml-auto shrink-0"
                  size="xs"
                  color="warning"
                  variant="soft"
                  label="Unpublish"
                  @click="onUnpublish"
                />
              </div>
              <p v-else class="text-xs text-muted">
                Not published yet; export and the API include it only after you
                publish.
              </p>
              <UFormField label="I18n Key">
                <div class="w-full flex flex-col gap-2">
                  <div class="w-full flex items-center gap-2.5">
                    <UInput
                      v-model="i18nKeyDisplay"
                      class="w-full font-mono"
                      :disabled="isPublished"
                    />
                    <AIButton
                      :loading="loading"
                      :disabled="isPublished"
                      @click="onCreateI18nKey"
                    />
                  </div>
                  <AIKeySuggestion
                    v-if="suggestion && !suggestionDismissed"
                    :suggestion="suggestion"
                    :source-text="sourceText"
                    @pick="onPickSuggestion"
                    @cancel="dismissSuggestion"
                  />
                  <KeyDuplicateNote
                    v-if="keyDuplicate"
                    :duplicate="keyDuplicate"
                  />
                </div>
              </UFormField>
              <UFormField
                label="Releases"
                name="releaseIds"
                description="Labels on the translation entry, not on this box."
                :help="releasesSharedNote || undefined"
                :ui="{
                  help: releasesSharedNote.startsWith('This key')
                    ? 'text-warning'
                    : '',
                }"
              >
                <ReleaseSelect v-model="state.releaseIds" :disabled="loading" />
              </UFormField>
              <UFormField
                :label="sourceItem?.label || 'Text'"
                :ui="{ label: 'w-full' }"
              >
                <template #label="{ label }">
                  <div class="flex items-center justify-between gap-3">
                    <div class="flex min-w-0 items-center gap-2">
                      <UIcon
                        :name="sourceItem?.icon || 'i-lucide:languages'"
                        :size="12"
                        class="shrink-0"
                      />
                      <span class="truncate">{{ label }}</span>
                    </div>
                    <div class="flex shrink-0 items-center gap-2">
                      <UButton
                        label="Link"
                        icon="i-lucide-link"
                        size="xs"
                        variant="outline"
                        @click="onCreateTranslation('link')"
                      />
                      <UButton
                        v-if="isSourceTextChanged"
                        label="New"
                        color="neutral"
                        size="xs"
                        variant="outline"
                        icon="i-lucide:copy-plus"
                        @click="onCreateTranslation('manual')"
                      />
                      <UButton
                        label="History"
                        icon="i-lucide:history"
                        size="xs"
                        color="secondary"
                        variant="outline"
                        @click="onViewTranslationHistory"
                      />
                    </div>
                  </div>
                </template>
                <template #default>
                  <div class="flex flex-col gap-1">
                    <UTextarea
                      v-model="sourceText"
                      class="w-full"
                      :maxrows="4"
                      autoresize
                    />
                    <span class="text-xs text-muted text-end">
                      Finger: {{ tag.translation?.fingerprint }}
                    </span>
                  </div>
                </template>
              </UFormField>
              <UFormField label="Translations" :ui="{ label: 'w-full' }">
                <template #label="{ label }">
                  <div class="flex items-center gap-3">
                    <span>{{ label }}</span>

                    <USelect
                      v-model="selectedLanguage"
                      :items="targetLanguages"
                      size="sm"
                      class="min-w-50"
                    >
                      <template #default>
                        <div class="flex items-center gap-2">
                          <UIcon :name="selectedItem.icon" :size="12" />
                          <span>{{ selectedItem.label }}</span>
                        </div>
                      </template>
                    </USelect>
                    <UTooltip v-if="aiReady" :text="aiButtonHint">
                      <UButton
                        v-if="ai.run.value?.code !== selectedLanguage"
                        size="xs"
                        color="neutral"
                        variant="soft"
                        icon="i-lucide:wand-sparkles"
                        aria-label="Translate with AI"
                        :disabled="
                          Boolean(ai.run.value) || hasUnsavedLocaleEdit
                        "
                        @click="ai.translate(selectedLanguage)"
                      />
                      <UButton
                        v-else
                        size="xs"
                        color="neutral"
                        variant="soft"
                        icon="i-lucide:square"
                        aria-label="Stop"
                        @click="ai.run.value?.controller.abort()"
                      />
                    </UTooltip>
                    <!-- Vue / React switch hidden: both copies hold the same set. -->
                  </div>
                </template>
                <template #default>
                  <UTextarea
                    v-model="editableTranslationContent"
                    class="w-full"
                    :maxrows="4"
                    autoresize
                    :disabled="ai.run.value?.code === selectedLanguage"
                  />
                  <div
                    v-if="aiResult"
                    class="mt-1.5 flex items-center gap-1.5 text-xs text-muted"
                  >
                    <UTooltip
                      :text="
                        aiResult.done.status === 'fail'
                          ? 'Breaks a rule, cannot be accepted'
                          : 'AI generated'
                      "
                    >
                      <UIcon
                        name="i-lucide:wand-sparkles"
                        class="size-3.5"
                        :class="
                          aiResult.done.status === 'fail' ? 'text-error' : ''
                        "
                      />
                    </UTooltip>
                    <span>{{ aiResult.done.model }}</span>
                    <div
                      v-if="aiResult.proposal || aiResult.done.batchId"
                      class="ml-auto flex items-center gap-1"
                    >
                      <template v-if="aiResult.proposal">
                        <UTooltip
                          v-if="aiResult.done.status !== 'fail'"
                          text="Accept as draft"
                        >
                          <UButton
                            size="xs"
                            color="primary"
                            variant="soft"
                            icon="i-lucide:check"
                            aria-label="Accept as draft"
                            @click="ai.accept(selectedLanguage)"
                          />
                        </UTooltip>
                        <UTooltip text="Discard">
                          <UButton
                            size="xs"
                            color="neutral"
                            variant="ghost"
                            icon="i-lucide:x"
                            aria-label="Discard"
                            @click="ai.discard(selectedLanguage)"
                          />
                        </UTooltip>
                      </template>
                      <UTooltip v-else text="Undo">
                        <UButton
                          size="xs"
                          color="neutral"
                          variant="ghost"
                          icon="i-lucide:undo-2"
                          aria-label="Undo"
                          @click="ai.undo(selectedLanguage)"
                        />
                      </UTooltip>
                    </div>
                  </div>
                </template>
              </UFormField>
            </div>
          </template>
        </SettingsTabs>
        <div class="w-full flex justify-end gap-6 mt-6">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            :disabled="loading"
            @click="emit('close', false)"
          />
          <UButton
            label="Save"
            type="submit"
            icon="i-lucide-save"
            :loading="loading"
          />
        </div>
      </UForm>
    </template>
  </UModal>
</template>

<style lang="css" scoped>
.image-container {
  background: repeating-linear-gradient(
    45deg,
    #f0f0f0,
    #f0f0f0 10px,
    #e0e0e0 10px,
    #e0e0e0 20px
  );
}

:deep(.line-width-select) {
  & :deep(.line-wrap) {
    width: 100%;
  }
  & :deep(.line) {
    flex: 1;
    width: 100%;
  }
}
</style>
