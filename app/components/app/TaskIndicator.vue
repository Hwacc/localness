<script setup lang="ts">
import { useNow } from '@vueuse/core'

const taskStore = useTaskStore()
const { tasks } = storeToRefs(taskStore)
const open = ref(false)
const now = useNow({ interval: 1000 })

const running = computed(() => tasks.value.filter((t) => t.status === 'running'))
const finished = computed(() =>
  tasks.value.filter((t) => t.status !== 'running').toReversed()
)
const unseenFailures = computed(
  () => tasks.value.filter((t) => t.status === 'failed' && !t.seen).length
)

watch(open, (isOpen) => {
  if (!isOpen) taskStore.markSeen()
})

function duration(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000))
  return s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`
}

function elapsed(task: AppTask) {
  return duration(now.value.getTime() - task.startedAt)
}

function ago(task: AppTask) {
  return `${duration(now.value.getTime() - (task.finishedAt ?? task.startedAt))} ago`
}

function openTask(task: AppTask) {
  open.value = false
  taskStore.open(task)
}
</script>

<template>
  <UPopover v-if="tasks.length" v-model:open="open" :content="{ side: 'right' }">
    <UChip
      :text="running.length || unseenFailures"
      :show="Boolean(running.length || unseenFailures)"
      :color="running.length ? 'primary' : 'error'"
      size="3xl"
      inset
    >
      <UButton
        color="neutral"
        variant="ghost"
        size="md"
        :icon="running.length ? 'i-lucide:loader-circle' : 'i-lucide:list-checks'"
        :ui="{ leadingIcon: running.length ? 'animate-spin' : '' }"
        aria-label="Tasks"
      />
    </UChip>
    <template #content>
      <div class="w-80 text-sm">
        <div class="flex items-center justify-between px-3 py-2 border-b border-default">
          <span class="font-medium">Tasks</span>
          <UButton
            size="xs"
            color="neutral"
            variant="ghost"
            label="Clear"
            :disabled="!finished.length"
            @click="taskStore.clearFinished()"
          />
        </div>
        <ul class="max-h-80 overflow-y-auto divide-y divide-default">
          <li
            v-for="task in running"
            :key="task.id"
            class="flex items-center gap-2 px-3 py-2"
          >
            <UIcon name="i-lucide:loader-circle" class="size-4 animate-spin text-primary" />
            <div class="flex-1 min-w-0">
              <p class="truncate">
                {{ task.label }}<template v-if="task.projectName"> · {{ task.projectName }}</template>
              </p>
              <p v-if="task.detail" class="text-xs text-muted truncate">{{ task.detail }}</p>
            </div>
            <span class="text-xs text-muted tabular-nums">{{ elapsed(task) }}</span>
          </li>
          <li v-for="task in finished" :key="task.id" class="px-3 py-2">
            <div class="flex items-center gap-2">
              <UIcon
                :name="task.status === 'success' ? 'i-lucide:check' : 'i-lucide:x'"
                :class="task.status === 'success' ? 'text-success' : 'text-error'"
                class="size-4"
              />
              <div class="flex-1 min-w-0">
                <p class="truncate">
                  {{ task.label }}<template v-if="task.projectName"> · {{ task.projectName }}</template>
                </p>
                <p v-if="task.detail" class="text-xs text-muted truncate">{{ task.detail }}</p>
              </div>
              <span class="text-xs text-muted">{{ ago(task) }}</span>
            </div>
            <p v-if="task.error" class="mt-1 text-xs text-muted line-clamp-2">
              {{ task.error }}
            </p>
            <UButton
              size="xs"
              color="neutral"
              variant="link"
              class="px-0"
              label="Open"
              @click="openTask(task)"
            />
          </li>
          <li v-if="!running.length && !finished.length" class="px-3 py-4 text-muted">
            No tasks.
          </li>
        </ul>
      </div>
    </template>
  </UPopover>
</template>
