<script setup lang="ts">
import { confirmAction } from "../shared/confirmation";
import { projectKey } from "./projects";
import TestData from "../shared/TestData.vue";
import ScenarioEditor from "./ScenarioEditor.vue";
import RoutineActions from "./RoutineActions.vue";
import { computed, onMounted, ref } from "vue";
import {
  team,
  type Scenario,
  type Routine,
  type Device,
  type Task,
} from "./client";
const props = defineProps<{
  templates: Routine[];
  analyze: (r: Routine, note: string, image: string) => Promise<Scenario>;
  targets: (Device & { key: string })[];
  initial: string;
  create: boolean;
  tasks: Task[];
}>();
const emit = defineEmits<{
  trigger: [action: string, id: string];
  changed: [];
  saved: [task: Task];
  bind: [];
}>();
const adding = ref<Routine>();
const items = ref<Routine[]>([]),
  busy = ref(false),
  error = ref(""),
  editing = ref(false);
const key = ref(""),
  title = ref(""),
  goal = ref(""),
  dataPlan = ref(""),
  id = ref(""),
  sites = ref<string[]>([]);
const target = computed(() => props.targets.find((d) => d.key === key.value));
function selectSites() {
  sites.value = [...(target.value?.sites || [])];
}
function edit(r?: Routine) {
  error.value = "";
  id.value = r?.id || "";
  title.value = r?.title || "";
  goal.value = r?.goal || "";
  dataPlan.value = r?.dataPlan || "";
  key.value = r
    ? projectKey(r.device, r.projectId)
    : props.initial || props.targets[0]?.key || "";
  sites.value = r ? [...r.sites] : [];
  if (!r) selectSites();
  editing.value = true;
}
function sample() {
  title.value = "例行首页 Feed 回归";
  goal.value =
    "检查首页 Feed 首屏能展示内容，刷新后列表仍可见。打开第一条内容确认详情加载。仅浏览，不点赞、评论或发布。";
  if (target.value?.sites.includes("web")) sites.value = ["web"];
}
async function act(fn: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    await fn();
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
async function save() {
  const d = target.value;
  if (!d) return;
  const isNew = !id.value;
  const saved = await team<Routine>("saveRoutine", {
    id: id.value,
    device: d.id,
    projectId: d.projectId,
    sites: sites.value,
    title: title.value,
    goal: goal.value,
    dataPlan: dataPlan.value.trim(),
  });
  items.value = [saved, ...items.value.filter((r) => r.id !== saved.id)];
  emit("changed");
  editing.value = false;
  if (isNew) {
    const task = await team<Task>("triggerRoutine", { id: saved.id });
    emit("saved", task);
  }
}
async function remove(r: Routine) {
  if (
    !(await confirmAction({
      title: "删除固定任务？",
      subject: r.title,
      message: "已生成的团队任务和报告会保留。",
      action: "确认删除",
    }))
  )
    return;
  await team("deleteRoutine", { id: r.id });
  emit("changed");
  items.value = items.value.filter((x) => x.id !== r.id);
}
onMounted(() => {
  items.value = [...props.templates];
  if (props.create) edit();
});
</script>
<template>
  <div class="body routines" :inert="busy">
    <p class="hint">
      固定任务仅自己可见。新建后会自动生成用例，审阅确认后即可随时一键执行。
    </p>
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="!targets.length"
      >请先关联执行项目。<button @click="emit('bind')">
        执行设备
      </button></template
    >
    <ScenarioEditor
      v-else-if="adding"
      :routine="adding"
      :analyze="analyze"
      @cancel="adding = undefined"
      @saved="(t) => emit('saved', t)"
    />
    <form v-else-if="editing" @submit.prevent="act(save)">
      <div class="row between">
        <h3>{{ id ? "编辑" : "新建" }}固定任务</h3>
        <button v-if="!id" type="button" @click="sample">
          使用首页 Feed 示例
        </button>
      </div>
      <label
        >任务名称<input
          v-model.trim="title"
          required
          maxlength="60"
          placeholder="例行首页 Feed 回归"
      /></label>
      <label
        >执行项目<select v-model="key" @change="selectSites">
          <option v-for="t in targets" :key="t.key" :value="t.key">
            {{ t.project }} · {{ t.name }}
          </option>
        </select></label
      >
      <div v-if="target" class="row">
        <label v-for="s in target.sites" :key="s"
          ><input type="checkbox" v-model="sites" :value="s" />{{
            s === "admin" ? "运营后台" : "Web"
          }}</label
        >
      </div>
      <p v-else>原项目已解除关联，请重新选择。</p>
      <label
        >回归目标<textarea
          v-model.trim="goal"
          required
          rows="5"
          maxlength="180"
          placeholder="描述要检查的流程和预期结果"
        />
      </label>
      <TestData staged v-model="dataPlan" /><small
        >修改构造说明后需要重新生成并确认用例。触发后说明对团队可见。</small
      >
      <div class="row">
        <button
          type="button"
          @click="
            editing = false;
            error = '';
          "
        >
          取消</button
        ><button
          class="primary"
          :disabled="!target || !title || !goal || !sites.length"
        >
          {{ id ? "保存修改" : "保存并生成用例" }}
        </button>
      </div>
    </form>
    <template v-else>
      <button class="primary" @click="edit()">新建固定任务</button>
      <p v-if="!items.length && !busy && !error">
        还没有固定任务。新建时可以直接使用首页 Feed 示例。
      </p>
      <article v-for="r in items" :key="r.id">
        <h3>{{ r.title }}</h3>
        <small
          >{{ r.project }} ·
          {{
            r.sites.map((s) => (s === "admin" ? "运营后台" : "Web")).join(" + ")
          }}</small
        >
        <p v-if="r.pr">关联 PR #{{ r.pr }}</p>
        <p v-else-if="r.readOnlyBlind">只读盲测</p>
        <p>{{ r.goal }}</p>
        <p v-if="r.dataPlan">自建数据 · {{ r.dataPlan }}</p>
        <details v-for="(s, index) in r.scenarios" :key="index">
          <summary>{{ s.priority }} · {{ s.title }}</summary>
          <p>{{ s.symptom }}</p>
          <p>{{ s.precondition }}</p>
          <p>{{ s.steps }}</p>
          <p>预期 · {{ s.expected }}</p>
        </details>
        <div class="row">
          <RoutineActions
            :routine="r"
            :tasks="tasks"
            :busy="busy"
            @action="(action, id) => $emit('trigger', action, id)"
          /><button @click="adding = r">补充场景</button
          ><button @click="edit(r)">编辑</button
          ><button @click="act(() => remove(r))">删除</button>
        </div>
      </article>
      <small
        >触发后，测试目标、页面信息和已配置的源码会交给个人
        Agent。任务和报告团队可见，失败最多尝试 3 次。</small
      >
    </template>
  </div>
</template>
<style scoped>
.routines,
form {
  display: flex;
  flex-direction: column;
  gap: 16px;
  align-items: stretch;
}
.routines > * {
  flex-shrink: 0;
}
.row {
  flex-wrap: wrap;
}
article {
  border: 1px solid #dfe4f3;
  border-radius: 12px;
  padding: 16px;
  overflow-wrap: anywhere;
}
h3 {
  margin: 0 0 6px;
}
[role="alert"] {
  color: #bf2135;
}
</style>
