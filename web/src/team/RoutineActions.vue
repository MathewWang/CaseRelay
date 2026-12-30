<script setup lang="ts">
import { scriptRecipe } from "../../../src/domain/script-recipe.js";
import { computed } from "vue";
import { Play, RefreshCw, Eye, ListChecks, Sparkles } from "lucide-vue-next";
import type { Routine, Task } from "./client";
const props = defineProps<{
  compact?: boolean;
  routine: Routine;
  tasks: Task[];
  busy: boolean;
}>();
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
  <div class="routine-actions" :class="{ compact }">
    <button
      v-if="!compact && routine.confirmedId"
      :disabled="busy"
      @click="$emit('action', 'detail', routine.confirmedId)"
    >
      查看用例
    </button>
    <button
      v-if="!active && (draft || routine.confirmedId || routine.reuseId)"
      :disabled="busy"
      @click="$emit('action', 'refresh', routine.id)"
      title="刷新用例"
      aria-label="刷新用例"
    >
      <RefreshCw :size="16" /><span v-if="!compact">刷新用例</span>
    </button>
    <button
      v-if="draft && (!compact || !active)"
      :title="routine.confirmedId ? '确认新版' : '去确认'"
      :disabled="busy"
      class="review"
      @click="$emit('action', 'detail', draft)"
    >
      <ListChecks v-if="compact" :size="18" /><span v-else>{{
        routine.confirmedId ? "确认新版" : "去确认"
      }}</span>
    </button>
    <button
      v-if="active"
      title="查看进度"
      :disabled="busy"
      class="start"
      @click="$emit('action', 'detail', active.id)"
    >
      <Eye v-if="compact" :size="18" /><span v-else>查看进度</span>
    </button>
    <button
      v-else-if="routine.confirmedId"
      :title="
        routine.dataPlan === scriptRecipe
          ? '开始测试 · 生成 1 张头像并短暂公开'
          : draft
            ? '执行已确认版'
            : '开始测试'
      "
      class="start"
      :disabled="busy"
      @click="$emit('action', 'startRoutine', routine.confirmedId)"
    >
      <Play :size="15" fill="currentColor" /><span v-if="!compact">{{
        draft ? "执行已确认版" : "开始测试"
      }}</span>
    </button>
    <button
      v-else-if="!draft"
      :title="routine.reuseId ? '复用原用例' : '生成用例'"
      class="start"
      :disabled="busy"
      @click="$emit('action', 'generate', routine.id)"
    >
      <Sparkles v-if="compact" :size="17" /><span v-else>{{
        routine.reuseId ? "复用原用例" : "生成用例"
      }}</span>
    </button>
  </div>
</template>
<style scoped>
.routine-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.compact {
  flex-wrap: nowrap;
}
.compact button {
  padding: 0;
  width: 40px;
  height: 40px;
}
@media (max-width: 540px) {
  .compact {
    gap: 5px;
  }
  .compact button {
    width: 32px;
    height: 36px;
  }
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
