<script setup lang="ts">
import { onMounted, ref } from "vue";
import { X, ChevronRight } from "lucide-vue-next";
import { team, type Task, type Routine } from "./client";
import { stamp } from "../workspace";
import { state } from "./execution";
const props = defineProps<{
  routine: Routine;
  labels: Record<string, string>;
}>();
defineEmits<{ close: []; show: [task: Task] }>();
const modal = ref<HTMLDialogElement>(),
  rows = ref<Task[]>(),
  error = ref("");
onMounted(async () => {
  modal.value?.showModal();
  try {
    rows.value = await team<Task[]>("history", { id: props.routine.id });
  } catch (e) {
    error.value = (e as Error).message;
  }
});
</script>
<template>
  <dialog ref="modal" @cancel.prevent="$emit('close')" aria-label="执行历史">
    <div class="row">
      <h2 class="grow">执行历史</h2>
      <button class="ghost" aria-label="关闭历史" @click="$emit('close')">
        <X :size="18" />
      </button>
    </div>
    <p>{{ routine.title }} · 最近 100 次，补测归入对应执行</p>
    <p v-if="error">{{ error }}</p>
    <p v-else-if="!rows">正在读取…</p>
    <p v-else-if="!rows.length">还没有执行记录</p>
    <button
      v-for="(t, i) in rows"
      :key="t.id"
      class="historyRow"
      @click="$emit('show', t)"
    >
      <span class="grow"
        ><b>{{ i === 0 ? "最近一次 · " : "" }}{{ stamp(t.created) }}</b
        ><small>{{ t.progress }}</small></span
      >
      <span class="pill" :class="t.followUp || t.status">{{
        state(t, labels)
      }}</span><ChevronRight :size="16" />
    </button>
  </dialog>
</template>
<style scoped>
dialog {
  width: min(540px, 94vw);
  max-height: 80vh;
  border: 0;
  border-radius: 16px;
  padding: 22px;
  color: inherit;
  margin: auto;
  box-shadow: 0 12px 60px #18204222;
}
dialog::backdrop {
  background: #10152a55;
}
p,
small {
  color: var(--m);
  overflow-wrap: anywhere;
}
.historyRow {
  padding: 16px 6px;
  border: 0;
  border-top: 1px solid var(--l);
  border-radius: 0;
  width: 100%;
  height: auto;
  white-space: normal;
  text-align: left;
}
small {
  display: block;
  margin-top: 6px;
  font-weight: 400;
}
</style>
