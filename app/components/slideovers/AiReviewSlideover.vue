<script setup lang="ts">
import { formatI18nKeyDisplay } from '#shared/utils'
import type { AiReviewItem, AiReviewVerdict } from '~/composables/useAiReview'

/**
 * AI review of outdated translations: checks each one against the current
 * source text, proposes a revised translation when needed, and lets the
 * reviewer accept a still-valid verdict or publish a revised translation.
 */
const props = defineProps<{
  projectId: ID
  keyIds: number[]
  keyName?: string
  locales?: string[]
  scopeLabel: string
  sourceLocale?: string
  model?: string
  /** False when AI is off or unconfigured: show the source diff and manual confirm only. */
  aiReady?: boolean
  /** Outdated cells for the manual-only mode, when no AI job is started. */
  manualItems?: AiReviewItem[]
}>()

const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ applied: [] }>()

const toast = useToast()
const run = useAiReviewRun(computed(() => props.projectId))
const edits = ref<Record<string, string>>({})
const applyingId = ref<string | null>(null)
const confirmingId = ref<string | null>(null)
const accepting = ref(false)

const running = computed(
  () => run.state.value === 'starting' || run.state.value === 'running'
)
const percent = computed(() =>
  run.counts.value.total
    ? Math.round((run.counts.value.done / run.counts.value.total) * 100)
    : 0
)
const acceptable = computed(() =>
  run.items.value.filter(
    (item) => item.verdict === 'still-valid' && !item.applied
  )
)
const displayItems = computed(() =>
  props.aiReady === false ? (props.manualItems ?? []) : run.items.value
)

function textOf(item: AiReviewItem) {
  return edits.value[item.id] ?? item.suggestion ?? ''
}

function suggestable(item: AiReviewItem) {
  return (
    item.status === 'done' &&
    !item.applied &&
    item.verdict !== 'still-valid' &&
    Boolean(item.suggestion)
  )
}

function borderOf(item: AiReviewItem) {
  if (item.status === 'error') return 'border-error/60'
  if (item.applied) return 'border-success/60'
  if (item.verdict === 'still-valid') return 'border-success/60'
  if (item.verdict === 'needs-update') return 'border-warning/60'
  if (item.status === 'pending') return 'border-default'
  return 'border-warning/40'
}

async function startRun(refresh = false) {
  if (props.aiReady === false) return
  try {
    await run.start({
      keyIds: props.keyIds,
      ...(props.locales?.length ? { locales: props.locales } : {}),
      ...(refresh ? { refresh: true } : {}),
    })
  } catch (error) {
    console.error(error)
    open.value = false
  }
}

watch(open, (value) => {
  if (!value) return
  edits.value = {}
  run.reset()
  if (props.aiReady !== false) void startRun(false)
})

watch(
  () => props.manualItems?.length ?? 0,
  (length) => {
    if (open.value && props.aiReady === false && length === 0) open.value = false
  }
)

async function onAccept(ids: string[]) {
  if (!ids.length) return
  accepting.value = true
  try {
    const result = await run.accept(ids)
    if (!result) return
    toast.add({
      title: `${result.applied} translation(s) confirmed still valid`,
      description: result.skipped
        ? `${result.skipped} skipped — no longer outdated.`
        : undefined,
      color: 'success',
      icon: 'i-lucide:check',
    })
    emit('applied')
  } finally {
    accepting.value = false
  }
}

async function onConfirmItem(item: AiReviewItem) {
  if (item.applied) return
  if (item.verdict === 'still-valid') {
    await onAccept([item.id])
    return
  }
  confirmingId.value = item.id
  try {
    const result = await run.confirmManually(item)
    if (!result) return
    toast.add({
      title: result.confirmed ? 'Confirmed still valid' : 'Nothing to confirm',
      description: result.confirmed
        ? 'Cleared the Outdated mark; the text is unchanged.'
        : 'This language is no longer outdated.',
      color: result.confirmed ? 'success' : 'warning',
      icon: result.confirmed ? 'i-lucide:check' : 'i-lucide:circle-alert',
    })
    emit('applied')
  } finally {
    confirmingId.value = null
  }
}

async function onApply(item: AiReviewItem) {
  if (!suggestable(item)) return
  applyingId.value = item.id
  try {
    const result = await run.apply([{ id: item.id, text: textOf(item) }])
    if (!result) return
    const failed = result.failed.find((entry) => entry.id === item.id)
    if (failed?.issues.length) {
      toast.add({
        title: 'Not applied',
        description: failed.issues.map((issue) => issue.message).join(' · '),
        color: 'error',
        icon: 'i-lucide:circle-alert',
      })
    } else if (result.appliedIds.includes(item.id)) {
      toast.add({
        title: `${item.locale} published`,
        color: 'success',
        icon: 'i-lucide:check',
      })
      emit('applied')
    } else {
      toast.add({
        title: 'Not applied',
        description: 'This translation changed since the review. Run the review again.',
        color: 'warning',
        icon: 'i-lucide:circle-alert',
      })
    }
  } finally {
    applyingId.value = null
  }
}

function onNewReview() {
  run.reset()
  void startRun(true)
}

const verdictLabel: Record<AiReviewVerdict, string> = {
  'still-valid': 'Still valid',
  'needs-update': 'Needs update',
  unsure: 'Unsure',
}
</script>

<template>
  <USlideover
    v-model:open="open"
    title="AI review"
    :description="`${scopeLabel} · outdated only`"
    side="right"
    :close="{ icon: 'i-lucide:x' }"
    :ui="{
      content:
        'max-w-3xl sm:shadow-[-16px_0_48px_-8px_rgb(0_0_0/0.75)] sm:ring-0 border-l border-accented',
      body: 'p-4 sm:p-4',
    }"
  >
    <template #body>
      <div class="flex flex-col gap-4">
        <div v-if="aiReady !== false" class="flex flex-col gap-2">
          <UProgress :model-value="percent" size="sm" />
          <div
            class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted"
          >
            <span>{{ run.counts.value.done }} / {{ run.counts.value.total }}</span>
            <span class="text-success">
              {{ run.counts.value.stillValid }} still valid
            </span>
            <span class="text-warning">
              {{ run.counts.value.needsUpdate }} need update
            </span>
            <span>{{ run.counts.value.unsure }} unsure</span>
            <span v-if="run.counts.value.error" class="text-error">
              {{ run.counts.value.error }} error
            </span>
            <span v-if="run.capped.value">
              {{ run.capped.value }} more not included (max 200 per batch)
            </span>
            <UButton
              v-if="running"
              class="ml-auto"
              size="xs"
              color="neutral"
              variant="soft"
              icon="i-lucide:square"
              label="Cancel"
              @click="run.cancel"
            />
          </div>
          <p v-if="run.error.value" class="text-xs text-error">
            {{ run.error.value }}
          </p>
          <p class="text-xs text-muted">
            Source and existing translation are sent to
            {{ run.model.value || model || 'the translation model' }}. Nothing
            changes until you accept or apply a row.
          </p>
        </div>
        <p v-else class="text-xs text-muted">
          Compare the source change and confirm the translations that still
          hold. AI checking is not configured.
        </p>

        <div class="flex flex-col gap-4">
          <code
            v-if="keyName || displayItems[0]"
            class="text-sm font-medium break-all"
          >
            {{ formatI18nKeyDisplay(keyName || displayItems[0]!.key) }}
          </code>
          <div
            v-for="item in displayItems"
            :key="item.id"
            class="flex flex-col gap-2 border-l-2 pl-3"
            :class="borderOf(item)"
          >
            <div class="flex flex-wrap items-baseline gap-2">
              <LocaleBadge :locale="item.locale" />
              <span v-if="item.status === 'done' && item.verdict" class="text-sm">
                {{ verdictLabel[item.verdict] }}<template v-if="item.reason">
                  — {{ item.reason }}</template>
              </span>
              <span
                v-else-if="item.status === 'pending'"
                class="text-sm text-muted"
              >
                Reviewing…
              </span>
              <span
                v-else-if="item.status === 'error'"
                class="text-sm text-error"
              >
                {{ item.error || 'The model request failed' }}
              </span>
              <span
                v-if="item.cached && item.status === 'done' && !item.applied"
                class="text-xs text-muted"
              >
                · cached
              </span>
              <UBadge
                v-if="item.applied"
                class="ml-auto shrink-0"
                size="sm"
                color="success"
                variant="subtle"
                :label="item.resolution === 'confirmed' ? 'Confirmed' : 'Applied'"
              />
            </div>

            <SourceChangeDiff
              v-if="item.oldSource && item.oldSource !== item.source"
              :old-source="item.oldSource"
              :current="item.source"
              :source-locale="sourceLocale"
            />
            <p v-else class="text-xs text-muted">
              Written against an earlier source sentence.
            </p>

            <div class="flex flex-col gap-0.5">
              <p class="text-xs font-medium text-muted">Current translation</p>
              <p class="text-sm whitespace-pre-wrap break-words">
                {{ item.translation }}
              </p>
            </div>

            <template v-if="item.status === 'done' && !item.applied">
              <div v-if="suggestable(item)" class="flex flex-col gap-1">
                <p class="text-xs font-medium text-muted">
                  AI suggestion · editable
                </p>
                <UTextarea
                  :model-value="textOf(item)"
                  class="w-full"
                  :ui="{ base: 'resize-y' }"
                  :rows="2"
                  :maxrows="8"
                  autoresize
                  @update:model-value="edits[item.id] = $event as string"
                />
              </div>
              <div class="flex flex-wrap items-center justify-end gap-2">
                <UButton
                  size="xs"
                  color="neutral"
                  variant="soft"
                  icon="i-lucide:check"
                  label="Confirm still valid"
                  :loading="
                    item.verdict === 'still-valid'
                      ? accepting
                      : confirmingId === item.id
                  "
                  :disabled="confirmingId !== null"
                  @click="onConfirmItem(item)"
                />
                <UButton
                  v-if="suggestable(item)"
                  size="xs"
                  color="primary"
                  icon="i-lucide:upload"
                  label="Apply & publish"
                  :loading="applyingId === item.id"
                  :disabled="applyingId !== null"
                  @click="onApply(item)"
                />
              </div>
            </template>
          </div>
        </div>
      </div>
    </template>

    <template #footer>
      <div class="flex items-center gap-2 w-full">
        <UButton
          v-if="acceptable.length"
          color="neutral"
          variant="soft"
          icon="i-lucide:check"
          :label="`Confirm ${acceptable.length} still valid`"
          :loading="accepting"
          @click="onAccept(acceptable.map((item) => item.id))"
        />
        <UTooltip text="Ask the model again — ignores the stored result">
          <UButton
            v-if="
              aiReady !== false && !running && run.state.value !== 'idle'
            "
            color="neutral"
            variant="ghost"
            icon="i-lucide:rotate-cw"
            label="Run again"
            @click="onNewReview"
          />
        </UTooltip>
        <UButton
          color="neutral"
          variant="ghost"
          label="Close"
          class="ml-auto"
          @click="open = false"
        />
      </div>
    </template>
  </USlideover>
</template>
