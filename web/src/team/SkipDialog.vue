<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { SkipForward, CheckCircle2, X } from "lucide-vue-next";
const props = defineProps<{
  names: string[];
  finish: boolean;
  last: boolean;
}>();
const emit = defineEmits<{ cancel: []; confirm: [reason: string] }>();
const modal = ref<HTMLDialogElement>();
const reason = ref("");
const skipping = computed(() => props.names.length > 0);
const heading = computed(() =>
  !skipping.value
    ? "结束任务"
    : props.finish
      ? `跳过剩余 ${props.names.length} 项并完成`
      : "跳过此项",
);
const presets = computed(() =>
  skipping.value
    ? ["缺少测试数据", "暂无权限", "本次无需验证"]
    : ["已人工核实", "环境暂不可用"],
);
onMounted(() => modal.value?.showModal());
function submit() {
  if (!reason.value.trim() || !modal.value?.open) return;
  modal.value.close();
  emit("confirm", reason.value.trim());
}
</script>
<template>
  <dialog
    ref="modal"
    aria-labelledby="skip-title"
    aria-describedby="skip-info"
    @close="emit('cancel')"
  >
    <form @submit.prevent="submit">
      <div class="row">
        <span class="icon"
          ><component :is="skipping ? SkipForward : CheckCircle2" :size="19"
        /></span>
        <h2 id="skip-title">{{ heading }}</h2>
        <button
          type="button"
          class="ghost"
          aria-label="关闭"
          @click="modal?.close()"
        >
          <X :size="18" />
        </button>
      </div>
      <ul v-if="skipping">
        <li v-for="(name, i) in names" :key="i">{{ name }}</li>
      </ul>
      <p id="skip-info">
        {{
          skipping
            ? "跳过的用例不会计入通过数。"
            : "已执行的结果和阻塞记录将保留。"
        }}{{ last || finish ? "确认后任务将结束。" : "" }}
      </p>
      <div class="row between">
        <label for="skip-reason">{{ skipping ? "跳过" : "结束" }}原因</label
        ><small>{{ reason.length }} / 180</small>
      </div>
      <div class="row presets">
        <button
          v-for="choice in presets"
          :key="choice"
          type="button"
          :aria-pressed="reason === choice"
          @click="reason = choice"
        >
          {{ choice }}
        </button>
      </div>
      <textarea
        id="skip-reason"
        v-model="reason"
        autofocus
        rows="3"
        maxlength="180"
        placeholder="选择上方原因，或填写具体情况"
      ></textarea>
      <small>原因会记录在团队报告中。</small>
      <div class="row actions">
        <button type="button" @click="modal?.close()">取消</button
        ><button class="primary" :disabled="!reason.trim()">
          {{
            !skipping ? "确认完成" : finish || last ? "跳过并完成" : "确认跳过"
          }}
        </button>
      </div>
    </form>
  </dialog>
</template>
<style scoped>
dialog {
  width: min(460px, calc(100vw - 28px));
  max-height: calc(100dvh - 36px);
  padding: 0;
  border: 0;
  border-radius: 18px;
  color: inherit;
  box-shadow: 0 20px 72px #16172e35;
}
dialog::backdrop {
  background: rgba(20, 24, 46, 0.32);
  backdrop-filter: blur(2px);
}
form {
  padding: clamp(16px, 5vw, 24px);
}
h2 {
  margin: 0;
  flex: 1;
  font-size: 18px;
  line-height: 1.4;
}
.icon {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 11px;
  color: var(--p);
  background: #f0edff;
  flex: none;
}
.ghost {
  padding: 6px;
  color: var(--m);
}
ul {
  margin: 18px 0 0;
  padding: 10px 14px;
  background: #f7f8fc;
  border-radius: 10px;
  list-style: none;
  max-height: 125px;
  overflow: auto;
  font-weight: 500;
  overflow-wrap: anywhere;
}
li + li {
  border-top: 1px solid var(--l);
  padding-top: 8px;
  margin-top: 8px;
}
p {
  color: #636b80;
  font-size: 13px;
  margin: 10px 0 20px;
}
label {
  font-weight: 600;
}
.presets {
  flex-wrap: wrap;
  gap: 6px;
  margin: 10px 0;
}
.presets button {
  font-size: 13px;
  border-radius: 20px;
  padding: 5px 10px;
  color: #545d72;
}
.presets button[aria-pressed="true"] {
  background: #f3f0ff;
  color: var(--p);
  border-color: #b9aaff;
}
form textarea {
  display: block;
  width: 100%;
  margin: 0 0 6px;
  padding: 10px 12px;
  font: inherit;
  resize: vertical;
  border: 1px solid #dfe2ec;
  border-radius: 9px;
  outline: none;
}
textarea:focus {
  border-color: var(--p);
  box-shadow: 0 0 0 3px #6549e918;
}
.actions {
  justify-content: flex-end;
  margin-top: 22px;
}
.actions button {
  min-width: 80px;
}
</style>
