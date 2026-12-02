<script setup lang="ts">
import type { Editor, EditorMode } from '~/core/Editor'
import { useDebounceFn, useLocalStorage, useResizeObserver } from '@vueuse/core'
import EditorProvider, {
  provideEditorContext,
} from '~/providers/EditorProvider.vue'
import AlertModal from '~/components/modals/AlertModal.vue'
import { DEFAULT_LINE_COLOR, DEFAULT_LINE_WIDTH } from '#shared/constants'
import { TranslationLinkModal } from '#components'
import {
  entryMatchesReleaseFilter,
  releaseNameForExport,
  tagMissingRelease,
  tagReleaseIds,
} from '#shared/utils/release'

definePageMeta({
  middleware: ['protected'],
  ssr: false,
})

const pageStore = usePageStore()
const { curPage, tagList } = storeToRefs(pageStore)
const projectStore = useProjectStore()
const { curProject, curReleaseFilter, curReleases, releaseScope, releaseScopeOverride } =
  storeToRefs(projectStore)
const tagStore = useTagStore()
const ossImage = useOSSImage()
const autoSave = useAutoSave()
const taskStore = useTaskStore()
const translationGenerator = useTranslationGenerator()
const { addViewedRelease } = useLinkRelease()

const editor = shallowRef<Editor>()
const editorContainer = useTemplateRef<HTMLDivElement>('editor-container')
const isEditorReady = ref<boolean>(false)
const scale = ref<number>(1)
const mode = ref<EditorMode>('draw')
const lineWidth = ref<number>(DEFAULT_LINE_WIDTH)
const lineColor = ref<string>(DEFAULT_LINE_COLOR)
const toast = useToast()
const { open: openTagModal } = useTagModal()

const route = useRoute()
const router = useRouter()
const pendingTagId = ref<ID | undefined>()

async function applyEditorDeepLink() {
  const pageIdRaw = route.query.pageId
  const tagIdRaw = route.query.tagId
  const pageId = Number(Array.isArray(pageIdRaw) ? pageIdRaw[0] : pageIdRaw)
  const tagId = Number(Array.isArray(tagIdRaw) ? tagIdRaw[0] : tagIdRaw)
  if (validID(pageId)) {
    /*
     * Searched among *all* pages, not `pageList`: the deep link names a page
     * explicitly, so a release filter hiding it must not make the link silently
     * do nothing. When it is hidden, the visit's scope is widened — via the
     * store override, never by writing the preference — so the sider shows the
     * page being edited instead of no selection at all. Same model as the
     * translations Find landing: visible, dismissable, preference untouched.
     */
    projectStore.setReleaseScopeOverride(null)
    const page = (projectStore.curProject.pages ?? []).find(
      (p) => String(p.id) === String(pageId)
    )
    if (page) {
      const visible = projectStore.pageList.some(
        (p) => String(p.id) === String(page.id)
      )
      if (!visible) projectStore.setReleaseScopeOverride('all')
      await pageStore.setCurrentPage(page)
    }
  }
  pendingTagId.value = validID(tagId) ? tagId : undefined
  if (pageIdRaw != null || tagIdRaw != null) {
    await router.replace({ path: '/editor', query: {} })
  }
}

useResizeObserver(
  editorContainer,
  useDebounceFn(() => {
    if (editor.value?.ready) {
      editor.value?.autoFitImage()
    }
  }, 200)
)

const overlay = useOverlay()
const transLinkModal = overlay.create(TranslationLinkModal, {
  props: {
    onClose: () => {},
  },
})

const showCanvasErrorMask = computed(() => {
  return !validID(curPage.value?.id) || !curPage.value?.image
})

const isImageLoading = ref(false)
watchEffect(() => {
  if (!editor.value || !curPage.value) return
  const initImage = async () => {
    const imageUrl = await ossImage.get(curPage.value?.image)
    editor.value?.setImage(imageUrl)
  }
  if (!editor.value.ready) {
    editor.value.waitReady(initImage)
    return
  }
  initImage()
})

const releaseFilterLabel = computed(() => {
  const value = curReleaseFilter.value
  if (value === 'all') return 'All releases'
  if (value === 'unassigned') return 'Unassigned'
  return curReleases.value.find((release) => release.id === value)?.name ?? 'your filter'
})

function tagsOnCanvas() {
  return tagList.value.filter((tag) =>
    entryMatchesReleaseFilter(
      tagReleaseIds(tag, curPage.value?.releaseIds),
      releaseScope.value
    )
  )
}

/*
 * Page labels and key labels are independent: a linked page can be in scope
 * while the linked box's key is not, and the canvas filters boxes by key. The
 * link names that box explicitly, so widen the visit rather than select nothing.
 */
function revealPendingTag() {
  const id = pendingTagId.value
  if (!validID(id)) return
  const exists = tagList.value.some((tag) => String(tag.id) === String(id))
  const shown = tagsOnCanvas().some((tag) => String(tag.id) === String(id))
  if (exists && !shown) projectStore.setReleaseScopeOverride('all')
}

function syncCanvasTags() {
  editor.value?.setTags(tagsOnCanvas())
  syncGhostTags()
}

/** The release the canvas is filtered to, when it is one release rather than All / Unassigned. */
const scopedReleaseId = computed(() =>
  defaultReleaseIdForFilter(releaseScope.value)
)
const showGhostTags = useLocalStorage('localness:editor:ghost-tags', true)
const outsideRelease = computed(() =>
  tagList.value.filter((tag) => tagMissingRelease(tag, scopedReleaseId.value))
)

function syncGhostTags() {
  editor.value?.setGhostTags(showGhostTags.value ? outsideRelease.value : [])
}

watch(showGhostTags, () => {
  if (editor.value?.ready) syncGhostTags()
})

function syncReleaseWatermark() {
  editor.value?.setReleaseWatermark(
    releaseNameForExport(releaseScope.value, curReleases.value) ?? ''
  )
}

watch([tagList, releaseScope], () => {
  if (editor.value?.ready) syncCanvasTags()
})

watch([releaseScope, curReleases], () => {
  if (editor.value?.ready) syncReleaseWatermark()
})

watch(
  () => curProject.value.id,
  async (id, prev) => {
    if (id === prev) return
    await autoSave.ask()
    editor.value?.clear()
  }
)

// A link followed while the editor is already open (e.g. from the task list).
watch(
  () => [route.query.pageId, route.query.tagId],
  async ([pageId, tagId]) => {
    if (pageId == null && tagId == null) return
    const samePage = String(pageId) === String(curPage.value.id)
    await applyEditorDeepLink()
    if (!samePage || !validID(pendingTagId.value)) return
    // The canvas is not reloaded for the same page, so select the box now.
    revealPendingTag()
    await nextTick()
    editor.value?.selectTagById(pendingTagId.value)
    pendingTagId.value = undefined
  }
)

onMounted(async () => {
  await applyEditorDeepLink()
  if (validID(curPage.value.id)) {
    await pageStore.loadTags(curPage.value.id)
  }
  revealPendingTag()
  const imageUrl = await ossImage.get(curPage.value?.image)
  const { Editor } = await import('~/core/Editor')

  if (!editorContainer.value) return

  editor.value = new Editor(editorContainer.value, mode.value)
  editor.value.setImage(imageUrl)
  editor.value.setLineWidth(lineWidth.value)

  editor.value.on('ready', () => {
    isEditorReady.value = true
  })

  editor.value.on('image-load', () => {
    isImageLoading.value = true
  })
  editor.value.on('image-loaded', () => {
    const _setTags = () => {
      editor.value?.setTags(tagsOnCanvas())
      syncGhostTags()
      syncReleaseWatermark()
      if (validID(pendingTagId.value)) {
        editor.value?.selectTagById(pendingTagId.value)
        pendingTagId.value = undefined
      }
      isImageLoading.value = false
    }
    if (!editor.value?.ready) {
      editor.value?.waitReady(_setTags)
      return
    }
    _setTags()
  })
  editor.value.on('image-error', () => {
    isImageLoading.value = false
  })

  editor.value.on('mode-change', (_mode: EditorMode) => {
    mode.value = _mode
  })
  editor.value.on('scale-change', (_scale: number) => {
    scale.value = _scale
  })
  editor.value.on('save', () => {
    autoSave.immediate()
  })

  editor.value.asyncOn<ITag>(
    'async-tag-add',
    async ({ success, fail, payload }) => {
      try {
        const addedTag = await tagStore.addTag(payload)
        success(addedTag)
      } catch (error) {
        fail(error)
      }
    }
  )

  editor.value.asyncOn<ITag>(
    'async-tag-remove',
    async ({ success, fail, payload }) => {
      if (payload.translationID || payload.translation) {
        const _deleteModal = overlay.create(AlertModal, {
          props: {
            mode: 'delete',
            title: 'Delete Tag',
            message:
              'This tag has content text or translations. Are you sure you want to delete it?',
            onOk: async (_, { close }) => {
              try {
                _deleteModal.patch({ loading: true })
                await tagStore.deleteTag(payload.id)
                autoSave.remove(payload.id)
                success(true)
                toast.add({
                  title: 'Success',
                  description: 'Tag deleted successfully',
                  color: 'success',
                  icon: 'i-lucide:circle-check',
                })
                close()
              } catch (error) {
                fail(error)
              } finally {
                _deleteModal.patch({ loading: false })
              }
            },
            onClose: (isOK: boolean) => {
              !isOK && success(false)
            },
          },
        })
        _deleteModal.open()
      } else {
        try {
          await tagStore.deleteTag(payload.id)
          autoSave.remove(payload.id)
          success(true)
        } catch (error) {
          fail(error)
        }
      }
    }
  )

  editor.value.asyncOn<{ id: ID; update: Partial<ITag> }>(
    'async-tag-update',
    async ({ success, fail, payload }) => {
      try {
        const { id, update } = payload
        const updatedTag = await tagStore.updateTag(id, update)
        success(updatedTag)
      } catch (error) {
        fail(error)
      }
    }
  )

  editor.value.on('tag-change', (arg: { action: string; tag: ITag }) =>
    autoSave.add(arg.tag)
  )

  editor.value.connectOn<'connect-tag-info', ITag, ITag | undefined>(
    'connect-tag-info',
    async ({ send, disconnect, payload }) => {
      const rect = {
        x: payload.x,
        y: payload.y,
        width: payload.width,
        height: payload.height,
      }
      const clip = await Editor.imageClipper.clip({ ...rect, quality: 1 })
      openTagModal({
        tag: payload,
        clip,
        ocrImage: () => Editor.imageClipper.clipForOcr(rect),
        onSave: (updatedTag) => send(updatedTag),
        onCreateTranslation: (updatedTag) => send(updatedTag),
        onClose: (isOK) => {
          !isOK && send(undefined)
          disconnect()
        },
      })
    }
  )

  editor.value.asyncOn<{ image: string; tag: ITag }>(
    'async-tag-ocr',
    async ({ success, fail, payload }) => {
      const { promise } = taskStore.run(
        {
          type: 'editor:ocr',
          projectId: projectStore.curProject.id,
          label: 'Tag OCR',
          detail: `Page “${curPage.value.name}” · tag #${payload.tag.id}`,
          path: `/editor?pageId=${payload.tag.pageID}&tagId=${payload.tag.id}`,
          // The self-hosted OCR runs one request at a time and the gateway rejects extras.
          lane: 'ocr',
        },
        async () => {
          try {
            const { image, tag } = payload
            const updatedTranslation = await translationGenerator.ocr({ image })
            if (updatedTranslation) {
              const updatedTag = await tagStore.updateTag(tag.id, {
                translationID: updatedTranslation.id,
              })
              success(updatedTag)
              toast.add({
                title: 'Success',
                description: 'Translation created',
                color: 'success',
                icon: 'i-lucide:check',
              })
            } else success(undefined)
          } catch (error) {
            fail(error)
            throw error
          }
        }
      )
      // The failure is already on the task and reported through `fail`.
      promise.catch(() => {})
    }
  )

  editor.value.asyncOn<ITag>(
    'async-tag-link',
    async ({ success, fail, payload }) => {
      try {
        transLinkModal.open({
          onSave: async (translation, { close }: { close: () => void }) => {
            if (translation) {
              await addViewedRelease(translation)
              const updatedTag = await tagStore.updateTag(payload.id, {
                translationID: translation.id,
                i18nKey:
                  typeof translation.key === 'string'
                    ? translation.key
                    : undefined,
              })
              success(updatedTag)
              toast.add({
                title: 'Success',
                description: 'Translation linked',
                color: 'success',
                icon: 'i-lucide:check',
              })
            } else {
              success(undefined)
            }
            close()
          },
          onClose: (isOK: boolean) => {
            !isOK && success(undefined)
          },
        })
      } catch (error) {
        fail(error)
      }
    }
  )

  editor.value.asyncOn<ITag>(
    'async-tag-release',
    async ({ success, fail, payload }) => {
      try {
        const releaseId = scopedReleaseId.value
        if (!releaseId || !tagMissingRelease(payload, releaseId)) {
          success()
          return
        }
        // The label sits on the entry, so every box bound to it changes with it.
        const refreshSharing = async () => {
          const keyId = String(payload.translationID)
          await Promise.all(
            tagList.value
              .filter((tag) => String(tag.translationID) === keyId)
              .map((tag) => tagStore.refreshTag(tag.id))
          )
        }
        await addViewedRelease(payload.translation!, {
          releaseId,
          onUndone: refreshSharing,
        })
        await refreshSharing()
        success()
      } catch (error) {
        fail(error)
      }
    }
  )

  editor.value.on('tag-click', (_: ITag) => {})
})

onBeforeUnmount(() => {
  // A deep link's widening belongs to this visit only: leaving the editor
  // restores the preference everywhere the store's scope is read.
  projectStore.setReleaseScopeOverride(null)
  editor.value?.destroy()
  editor.value = undefined
})

provideEditorContext({
  editor,
  ready: isEditorReady,
  scale,
  mode,
  lineWidth,
  lineColor,
  autoSave,
})
</script>

<template>
  <div class="flex flex-col h-full">
    <UAlert
      v-if="releaseScopeOverride && curReleaseFilter !== 'all'"
      color="neutral"
      variant="subtle"
      icon="i-lucide:link"
      orientation="horizontal"
      title="Showing all releases"
      class="shrink-0 border-b border-default"
    >
      <template #description>
        Opened from a deep link — widened for this visit only. Your release
        filter is untouched.
      </template>
      <template #actions>
        <UButton
          size="xs"
          color="neutral"
          variant="soft"
          icon="i-lucide:rotate-ccw"
          @click="projectStore.setReleaseScopeOverride(null)"
        >
          Restore {{ releaseFilterLabel }}
        </UButton>
      </template>
    </UAlert>

    <div class="flex flex-1 min-h-0">
      <EditorProvider>
      <AppSider class="relative z-10" />
      <div class="relative flex-1 overflow-hidden flex flex-col">
        <AppToolbar />
        <div class="relative flex-1 p-2 bg-elevated">
          <div
            v-if="showCanvasErrorMask"
            class="absolute inset-0 flex flex-col items-center justify-center gap-6 bg-black/50 z-10"
          >
            <UIcon
              class="text-gray-100"
              name="i-hugeicons:sad-dizzy"
              size="64"
            />
            <p class="text-gray-200 text-2xl">Opps, No Page or Image Found</p>
          </div>
          <LoadingSpinner :loading="isImageLoading" />
          <UTooltip
            v-if="scopedReleaseId"
            :text="
              showGhostTags
                ? 'Hide boxes outside this release'
                : 'Show boxes outside this release'
            "
          >
            <UButton
              class="absolute right-4 top-4 z-10"
              size="xs"
              color="neutral"
              variant="subtle"
              :icon="showGhostTags ? 'i-lucide:eye' : 'i-lucide:eye-off'"
              :label="
                outsideRelease.length
                  ? `${outsideRelease.length} outside ${releaseFilterLabel}`
                  : undefined
              "
              aria-label="Toggle boxes outside the release"
              @click="showGhostTags = !showGhostTags"
            />
          </UTooltip>
          <div ref="editor-container" class="size-full" />
        </div>
      </div>
      </EditorProvider>
    </div>
  </div>
</template>
