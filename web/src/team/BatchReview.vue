<script setup lang="ts">
import { onMounted, ref } from "vue";
import PlanEditor from "./PlanEditor.vue";
import { team, wake, type Task, type CaseStep } from "./client";

const props = defineProps<{ tasks: Task[]; start: boolean }>();
const emit = defineEmits<{ done: []; close: [] }>();
const edits = ref<Record<string, CaseStep[] | undefined>>({});
const plans = ref<Task[]>([]),
  selected = ref<string[]>([]),
  loading = ref(true),
  saving = ref(false),
  error = ref("");
// Snapshot only ready plans. A task generated during review requires its own approval.
const ids = props.tasks.map((t) => t.id);
onMounted(async () => {
  try {
    for (let i = 0; i < ids.length; i += 4) {
      const data = await Promise.all(
        ids.slice(i, i + 4).map((id) => team<Task>("detail", { id })),
      );
      plans.value.push(
        ...data.filter(
          (t) =>
            t.status === (props.start ? "confirmed" : "review") &&
            t.report?.steps?.length,
        ),
      );
    }
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    loading.value = false;
  }
});
async function approve() {
  if (!selected.value.length || saving.value) return;
  saving.value = true;
  try {
    for (const id of [...selected.value]) {
      await team(props.start ? "start" : "confirm", {
        id,
        inputs: props.start ? undefined : edits.value[id],
        instruction: plans.value.find((p) => p.id === id)?.instruction,
      });
      selected.value = selected.value.filter((k) => k !== id);
      plans.value = plans.value.filter((t) => t.id !== id);
    }
    emit("done");
  } catch (e) {
    error.value =
      "已处理的任务已移出列表。请刷新批次后核对剩余任务。" +
      (e as Error).message;
  } finally {
    saving.value = false;
    if (props.start) await wake();
  }
}
</script>
<template>
  <div class="body" :inert="saving">
    <p class="hint">
      {{
        start
          ? "仅启动勾选的已确认方案。同一项目依次执行，失败最多尝试 3 次。"
          : "仅保存勾选的用例，不执行测试。确认后请返回批次点击「批量开始」。"
      }}
    </p>
    <p v-if="error" class="hint err">{{ error }}</p>
    <p v-if="loading">正在读取方案…</p>
    <label v-else-if="plans.length"
      ><input
        type="checkbox"
        :checked="selected.length === plans.length"
        @change="
          selected =
            selected.length === plans.length ? [] : plans.map((t) => t.id)
        "
      />全选本页 {{ plans.length }} 个方案</label
    >
    <p v-else>暂无可选方案</p>
    <div v-for="t in plans" :key="t.id">
      <label
        ><input type="checkbox" :value="t.id" v-model="selected" />
        <b>#{{ t.pr }} {{ t.report?.changes?.[0]?.title }}</b></label
      >
      <p>{{ t.report?.summary }}</p>
      <PlanEditor
        v-if="!start && t.report?.inputs?.length"
        v-model="edits[t.id]"
        :inputs="t.report.inputs"
        :sites="t.sites"
        :blind="t.report.blind"
      />
      <details v-else open>
        <summary>
          {{ t.report?.steps?.length }} 步 ·
          {{ t.report?.pending?.length || 0 }} 项建议未纳入
        </summary>
        <p v-for="(step, i) in t.report?.steps" :key="i">
          {{ i + 1 }}. {{ step }}
        </p>
      </details>
      <p v-for="(c, i) in t.report?.pending" :key="'p' + i">
        {{ c.name }} · 不计入测试 · {{ c.needs }}
      </p>
    </div>
  </div>
  <footer class="row">
    <button :disabled="saving" @click="emit('close')">返回批次</button
    ><button
      class="primary"
      :disabled="
        loading ||
        saving ||
        !selected.length ||
        selected.some((id) => edits[id]?.length === 0)
      "
      @click="approve"
    >
      {{ start ? "开始测试" : "确认用例" }}（{{ selected.length }}）
    </button>
  </footer>
</template>
