<script setup lang="ts">
import { onMounted, ref } from "vue";
import { team, wake, type Task } from "./client";

const props = defineProps<{ tasks: Task[] }>();
const emit = defineEmits<{ done: []; close: [] }>();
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
        ...data.filter((t) => t.status === "review" && t.report?.steps?.length),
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
      await team("approve", { id });
      selected.value = selected.value.filter((k) => k !== id);
      plans.value = plans.value.filter((t) => t.id !== id);
    }
    emit("done");
  } catch (e) {
    error.value =
      "已确认的任务已移出列表。请刷新批次后核对剩余任务。" +
      (e as Error).message;
  } finally {
    saving.value = false;
    await wake();
  }
}
</script>
<template>
  <div class="body" :inert="saving">
    <p class="hint">
      仅列出本次打开时已生成的方案。确认后同一项目依次执行，单个用例最多尝试 3
      次，请核对写入操作。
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
    <p v-else>暂无可确认方案</p>
    <div v-for="t in plans" :key="t.id">
      <label
        ><input type="checkbox" :value="t.id" v-model="selected" />
        <b>#{{ t.pr }} {{ t.report?.changes?.[0]?.title }}</b></label
      >
      <p>{{ t.report?.summary }}</p>
      <details open>
        <summary>
          {{ t.report?.steps?.length }} 步 ·
          {{ t.report?.pending?.length || 0 }} 项待补充
        </summary>
        <p v-for="(step, i) in t.report?.steps" :key="i">
          {{ i + 1 }}. {{ step }}
        </p>
        <p v-for="(c, i) in t.report?.pending" :key="'p' + i">
          {{ c.name }} · 待补充 · {{ c.needs }}
        </p>
      </details>
    </div>
  </div>
  <footer class="row">
    <button :disabled="saving" @click="emit('close')">返回批次</button
    ><button
      class="primary"
      :disabled="loading || saving || !selected.length"
      @click="approve"
    >
      确认执行 {{ selected.length }} 个方案
    </button>
  </footer>
</template>
