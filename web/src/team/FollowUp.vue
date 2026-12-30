<script setup lang="ts">
import { computed, ref } from "vue";
import SkipDialog from "./SkipDialog.vue";
import type { Task } from "./client";
const props = defineProps<{ task: Task; owner: boolean }>();
const emit = defineEmits<{
  open: [id: string];
  resolve: [action: string, index: number, note: string];
}>();
const notes = ref<Record<number, string>>({});
const selected = ref<number>();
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
const targets = computed(() =>
  items.value.filter(
    (item, i) =>
      !final(item.result) && (selected.value === -1 || selected.value === i),
  ),
);
function confirmSkip(note: string) {
  const index = selected.value;
  if (index === undefined) return;
  selected.value = undefined;
  emit("resolve", index === -1 ? "finish" : "skipPending", index, note);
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
      请先确认已有用例，再点击「开始测试」。执行结束后可逐项补测或跳过。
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
        {{ item.active ? "查看补测进度" : "查看补测详情" }}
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
          <button @click="selected = i">跳过此项</button>
        </div>
      </template>
    </article>
  </details>
  <button
    v-if="canAct && !items.some((i) => i.active)"
    class="finish"
    @click="selected = -1"
  >
    {{ left ? "跳过剩余项并完成" : "结束任务并保留结果" }}
  </button>
  <SkipDialog
    v-if="
      canAct &&
      selected !== undefined &&
      (selected === -1
        ? !items.some((i) => i.active)
        : targets.length && !targets[0].active)
    "
    :names="targets.map((i) => i.name)"
    :finish="selected === -1"
    :last="left === 1"
    @cancel="selected = undefined"
    @confirm="confirmSkip"
  />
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
