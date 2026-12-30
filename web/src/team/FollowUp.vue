<script setup lang="ts">
import { computed, ref } from "vue";
import type { Task } from "./client";
const props = defineProps<{ task: Task; owner: boolean }>();
const emit = defineEmits<{
  open: [id: string];
  resolve: [action: string, index: number, note: string];
}>();
const notes = ref<Record<number, string>>({});
const finishNote = ref("");
const items = computed(() => props.task.report?.pending || []);
const canAct = computed(
  () =>
    props.owner &&
    !props.task.parentId &&
    ["partial", "blocked", "failed"].includes(props.task.status),
);
const outcomes: Record<string, string> = {
  passed: "补测通过",
  failed: "补测失败",
  skipped: "已跳过",
  blocked: "仍需协助",
  cancelled: "补测已取消",
  partial: "仍缺条件",
};
const final = (result?: string) =>
  ["passed", "failed", "skipped"].includes(result || "");
const left = computed(() => items.value.filter((i) => !final(i.result)).length);
function skip(index: number) {
  const reason = window.prompt("请填写跳过原因，报告会标为未执行。")?.trim();
  if (reason) emit("resolve", "skipPending", index, reason.slice(0, 180));
}
function finish() {
  if (
    !finishNote.value.trim() ||
    !confirm("确认结束？所有未处理项将记为跳过，已执行结果不变。")
  )
    return;
  emit("resolve", "finish", -1, finishNote.value);
}
</script>
<template>
  <button v-if="task.parentId" @click="emit('open', task.parentId)">
    返回原任务
  </button>
  <details
    v-if="items.length"
    :open="canAct || task.status === 'completed' || !!task.parentId"
  >
    <summary>
      {{
        task.status === "completed"
          ? "补测与跳过记录"
          : "待补充 " + left + " 项"
      }}
    </summary>
    <p v-if="task.status === 'review'">
      先确认执行已有用例。执行结束后可逐项补测或跳过。
    </p>
    <p v-else-if="canAct">
      只补测选中的一项，保留原结果。补充说明对团队可见并交给本机
      Agent，请勿填写密码、验证码或密钥。
    </p>
    <article v-for="(item, i) in items" :key="i">
      <b>{{ item.name }}</b>
      <p v-if="item.expected">预期 · {{ item.expected }}</p>
      <p>{{ item.needs }}</p>
      <strong v-if="item.result">{{
        item.active ? "补测进行中" : outcomes[item.result]
      }}</strong>
      <p v-if="item.note">{{ item.note }}</p>
      <button v-if="item.childId" @click="emit('open', item.childId)">
        {{ item.active ? "查看并确认补测" : "查看补测详情" }}
      </button>
      <template v-if="canAct && !item.active && !final(item.result)">
        <textarea
          rows="2"
          maxlength="180"
          v-model.trim="notes[i]"
          placeholder="补充操作路径、可用数据或预期结果，也可留空让 Agent 查找"
        ></textarea>
        <div class="row">
          <button
            class="primary"
            @click="emit('resolve', 'supplement', i, notes[i] || '')"
          >
            {{ notes[i] ? "生成补测方案" : "让 Agent 再找一次" }}
          </button>
          <button @click="skip(i)">跳过此项</button>
        </div>
      </template>
    </article>
  </details>
  <details v-if="canAct && !items.some((i) => i.active)" class="finish">
    <summary>{{ left ? "跳过剩余项并完成" : "结束任务并保留结果" }}</summary>
    <textarea
      rows="2"
      v-model.trim="finishNote"
      placeholder="请填写结束原因，保留原有失败和阻塞记录"
      maxlength="180"
    ></textarea>
    <button :disabled="!finishNote" @click="finish">确认完成</button>
  </details>
  <p v-if="task.finishNote">结束原因 · {{ task.finishNote }}</p>
</template>
<style scoped>
summary {
  cursor: pointer;
  font-weight: 600;
}
article {
  padding: 14px;
  border: 1px solid var(--l);
  border-radius: 10px;
  margin: 12px 0;
  overflow-wrap: anywhere;
}
article p {
  margin: 8px 0;
}
article strong {
  display: block;
  color: var(--p);
  margin: 8px 0;
}
textarea {
  width: 100%;
  margin: 10px 0;
}
.finish {
  margin: 14px 0;
  color: var(--m);
}
</style>
