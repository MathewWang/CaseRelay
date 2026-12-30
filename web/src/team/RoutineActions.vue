<script setup lang="ts">
import { computed } from "vue";
import { Play, RefreshCw } from "lucide-vue-next";
import type { Routine, Task } from "./client";
const props = defineProps<{ routine: Routine; tasks: Task[]; busy: boolean }>();
defineEmits<{ action: [action: string, id: string] }>();
const related = computed(() =>
  props.tasks.filter(
    (t) =>
      t.routineId === props.routine.id && t.revision === props.routine.revision,
  ),
);
const draft = computed(
  () =>
    props.routine.draftId ||
    related.value.find(
      (t) =>
        !t.sourceId &&
        t.status === "review" &&
        (!props.routine.confirmedId || t.id > props.routine.confirmedId),
    )?.id,
);
const active = computed(() =>
  related.value.find((t) =>
    ["approved", "running", "queued", "planning"].includes(t.status),
  ),
);
</script>
<template>
  <div class="routine-actions">
    <button
      v-if="routine.confirmedId"
      :disabled="busy"
      @click="$emit('action', 'detail', routine.confirmedId)"
    >
      查看用例
    </button>
    <button
      v-if="!active && (draft || routine.confirmedId)"
      :disabled="busy"
      @click="$emit('action', 'refresh', routine.id)"
      title="新方案确认前仍可使用已确认版本"
    >
      <RefreshCw :size="15" />刷新用例
    </button>
    <button
      v-if="draft"
      :disabled="busy"
      class="review"
      @click="$emit('action', 'detail', draft)"
    >
      {{ routine.confirmedId ? "确认新版" : "去确认" }}
    </button>
    <button
      v-if="active"
      :disabled="busy"
      class="start"
      @click="$emit('action', 'detail', active.id)"
    >
      查看进度
    </button>
    <button
      v-else-if="routine.confirmedId"
      class="start"
      :disabled="busy"
      @click="$emit('action', 'startRoutine', routine.confirmedId)"
    >
      <Play :size="15" fill="currentColor" />{{
        draft ? "执行已确认版" : "开始测试"
      }}
    </button>
    <button
      v-else-if="!draft"
      class="start"
      :disabled="busy"
      @click="$emit('action', 'generate', routine.id)"
    >
      生成用例
    </button>
  </div>
</template>
<style scoped>
.routine-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
button {
  font-weight: 550;
}
.start {
  background: #f1efff;
  color: var(--p);
  border-color: transparent;
}
.start:hover {
  background: #e6e1ff;
}
.review {
  color: #8e5200;
  background: #fff5dd;
  border-color: #f6dc9c;
}
</style>
