<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { team, type Task } from "./client";
import { stamp } from "../workspace";
type Report = NonNullable<Task["report"]>;
const props = defineProps<{
  task: Task;
  c?: NonNullable<Report["cases"]>[number];
  index: number;
  labels: Record<string, string>;
  images: Record<number, string>;
}>();
defineEmits<{ open: [id: string]; image: [index: number] }>();
const item = computed(() => props.task.report?.pending?.[props.index]);
const history = ref<Task[]>(),
  error = ref("");
const shots = computed(() =>
  props.task.report?.images?.filter((i) => {
    const step = props.task.report?.imageSteps?.[i];
    return (
      step !== undefined &&
      props.c?.start !== undefined &&
      step >= props.c.start &&
      step < props.c.end!
    );
  }),
);
watch(
  () => [item.value?.childId, item.value?.result].join(":"),
  async (_, __, onCleanup) => {
    if (!item.value?.childId) return;
    let valid = true;
    onCleanup(() => (valid = false));
    error.value = "";
    try {
      const data = await team<Task[]>("caseHistory", {
        id: props.task.id,
        index: props.index,
      });
      if (valid) history.value = data;
    } catch (e) {
      if (valid) error.value = (e as Error).message;
    }
  },
  { immediate: true },
);
</script>
<template>
  <div class="record">
    <p v-if="item?.expected && item.result && !item.original">
      预期 · {{ item.expected }}
    </p>
    <p
      v-if="
        item?.needs &&
        !item.original &&
        item.result &&
        !item.active &&
        !item.childId
      "
    >
      初始条件 · {{ item.needs }}
    </p>
    <template v-if="c">
      <p>
        首次执行 · {{ labels[c.status] || c.status }}
        {{ c.attempts ? " · 尝试 " + c.attempts + " 次" : "" }} {{ c.reason }}
      </p>
      <p v-for="(a, n) in c.trace" :key="n">
        第 {{ n + 1 }} 次 · {{ labels[a.status] || a.status }}
        {{ a.setup ? " · 前置操作" : a.step ? " · 第 " + a.step + " 步" : "" }}
        {{ a.category }} {{ a.reason }}
      </p>
      <template v-if="c.start !== undefined">
        <p v-for="(s, n) in task.report?.steps?.slice(c.start, c.end)" :key="n">
          {{ n + 1 }}. {{ s }}
        </p>
        <template v-for="i in shots" :key="i"
          ><img v-if="images[i]" :src="images[i]" alt="测试步骤截图" /><button
            v-else
            @click="$emit('image', i)"
          >
            查看截图 {{ i + 1 }}
          </button></template
        >
      </template>
      <p v-else>旧版步骤和截图可在「任务信息」中查看。</p>
    </template>
    <template v-if="item?.childId">
      <p v-if="error">{{ error }}</p>
      <p v-else-if="!history">正在读取补测记录…</p>
      <button v-for="t in history" :key="t.id" @click="$emit('open', t.id)">
        补测 · {{ stamp(t.created) }} · {{ labels[t.status] || t.status }} ›
      </button>
      <button
        v-if="error || history?.length === 0"
        @click="$emit('open', item.childId)"
      >
        查看上次补测
      </button>
    </template>
    <p v-if="item?.manual && item.verifiedAt">
      人工核验 · {{ item.verifiedBy }} · {{ stamp(item.verifiedAt) }}
    </p>
    <p v-if="item?.note && !item.active">{{ item.note }}</p>
  </div>
</template>
<style scoped>
.record {
  font-size: 13px;
  color: var(--m);
  margin-top: 8px;
  line-height: 1.5;
}
summary {
  cursor: pointer;
  color: var(--p);
}
button {
  display: block;
  margin: 6px 0;
  max-width: 100%;
  height: auto;
  white-space: normal;
}
img {
  max-width: 100%;
}
</style>
