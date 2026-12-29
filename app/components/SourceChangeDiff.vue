<script setup lang="ts">
import { diffWords } from '#shared/utils'
import type { HighlightSegment } from '#shared/utils/consistency'

/**
 * How the source moved on since this translation was written against it: the
 * current sentence first, then the old one, with changed parts highlighted the
 * same way Consistency marks tokens.
 */
const props = defineProps<{
  oldSource: string
  current: string
  sourceLocale?: string
}>()

const diff = computed(() => diffWords(props.oldSource, props.current))
const currentSegments = computed<HighlightSegment[]>(() =>
  diff.value.current.map((segment) => ({
    text: segment.text,
    hit: segment.type === 'added',
  }))
)
const oldSegments = computed<HighlightSegment[]>(() =>
  diff.value.old.map((segment) => ({
    text: segment.text,
    hit: segment.type === 'removed',
  }))
)
</script>

<template>
  <div
    class="flex flex-col gap-1 rounded-md border border-warning/30 bg-warning/5 px-2 py-1.5 text-xs"
  >
    <div class="flex items-center gap-1.5 font-medium text-warning">
      <UIcon name="i-lucide:file-diff" class="size-3.5" />
      <span>Source Diff</span>
      <span v-if="sourceLocale" class="font-normal text-muted">
        · {{ sourceLocale }}
      </span>
    </div>
    <p
      class="flex flex-wrap items-baseline gap-x-2 whitespace-pre-wrap break-words"
    >
      <span class="shrink-0 font-medium text-muted">Now</span>
      <ConsistencyHighlightedText :segments="currentSegments" />
    </p>
    <p
      class="flex flex-wrap items-baseline gap-x-2 text-muted whitespace-pre-wrap break-words"
    >
      <span class="shrink-0 font-medium">Was</span>
      <ConsistencyHighlightedText :segments="oldSegments" />
    </p>
  </div>
</template>
