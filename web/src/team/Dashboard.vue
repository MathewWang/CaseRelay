<script setup lang="ts">
import { computed, ref } from "vue";
import {
  MessageSquare,
  Layers,
  Monitor,
  Plus,
  RefreshCw,
  Eye,
  ShieldAlert,
  Search,
} from "lucide-vue-next";
import type { Board, Task } from "./client";
import ProjectPicker from "./ProjectPicker.vue";
import type { ProjectOption } from "./projects";
import RoutineShelf from "./RoutineShelf.vue";
import { state } from "./execution";
import { stamp } from "../workspace";

const props = defineProps<{
  readonly: boolean;
  projects: ProjectOption[];
  scope: string;
  board: Board;
  labels: Record<string, string>;
  busy: boolean;
  batch: string;
  reviewCount: number;
  startCount: number;
  online: number;
  ongoing: string[];
}>();
defineEmits<{
  pick: [key: string];
  newProject: [];
  settings: [];
  refresh: [];
  bind: [];
  create: [];
  manage: [create: boolean];
  trigger: [action: string, id: string];
  chat: [task: Task];
  show: [task: Task];
  batch: [id: string];
  review: [start: boolean];
}>();
const query = ref("");
const filters = [
  { title: "全部任务", short: "全部", icon: Layers, test: (_: Task) => true },
  {
    title: "进行中",
    short: "进行中",
    icon: RefreshCw,
    test: (t: Task) =>
      props.ongoing.includes(t.status) ||
      props.ongoing.includes(t.followUp || ""),
  },
  {
    title: "待确认",
    short: "待确认",
    icon: Eye,
    test: (t: Task) => t.status === "review" || t.followUp === "review",
  },
  {
    title: "有失败",
    short: "有失败",
    icon: ShieldAlert,
    test: (t: Task) => t.hasFailure || t.status === "failed",
  },
  {
    short: "待我处理",
    test: (t: Task) =>
      t.owner === props.board.user &&
      !t.parentId &&
      (["review", "confirmed"].includes(t.followUp || t.status) ||
        (!t.followUp &&
          !t.finishNote &&
          (!!t.remaining ||
            ["blocked", "partial", "failed"].includes(t.status)))),
  },
  {
    short: "待执行",
    test: (t: Task) => t.status === "confirmed" || t.followUp === "confirmed",
  },
];
const selected = ref(0);
const counts = computed(() =>
  filters.map((f) => props.board.tasks.filter(f.test).length),
);
const tabs = computed(() => {
  const visible = [0, 2, 3];
  if (counts.value[5]) visible.splice(2, 0, 5);
  if (counts.value[4]) visible.push(4);
  if (!visible.includes(selected.value)) visible.push(selected.value);
  return visible;
});
const rows = computed(() => {
  const term = query.value.trim().toLowerCase();
  return props.board.tasks.filter(
    (t) =>
      filters[selected.value].test(t) &&
      (!term ||
        [t.title, t.project, t.goal, t.name, t.id, t.pr ? "#" + t.pr : ""]
          .join(" ")
          .toLowerCase()
          .includes(term)),
  );
});
function title(t: Task) {
  const prefix = t.project + " · ";
  return t.project && t.title.startsWith(prefix)
    ? t.title.slice(prefix.length)
    : t.title;
}
</script>
<template>
  <section class="dashboard">
    <div class="row between intro">
      <div>
        <div class="row heading">
          <h1>{{ batch ? "批次回归" : "团队测试任务" }}</h1>
          <span class="visibility">团队可见</span>
          <ProjectPicker
            :items="projects"
            :can-manage="!readonly"
            @settings="$emit('settings')"
            :selected="scope"
            :busy="busy"
            @pick="$emit('pick', $event)"
            @create="$emit('newProject')"
          />
        </div>
        <p>
          {{
            readonly
              ? "当前项目仅供查看。请切换至自己关联的项目发起测试。"
              : "成员共享任务与报告，测试使用发起人的电脑与订阅"
          }}
        </p>
      </div>
      <div class="row buttons">
        <button @click="$emit('bind')">
          <Monitor :size="17" /><i :class="{ online }" /><span>执行设备</span
          ><span class="onlineCount">· {{ online }} 台在线</span
          ><ChevronRight :size="15" />
        </button>
        <button
          title="刷新"
          aria-label="刷新"
          :disabled="busy"
          @click="$emit('refresh')"
        >
          <RefreshCw :size="17" />
        </button>
        <button
          class="primary"
          :disabled="busy || readonly"
          @click="$emit('create')"
        >
          <Plus :size="17" />新建任务
        </button>
      </div>
    </div>
    <div class="stats">
      <button
        v-for="(f, n) in filters.slice(0, 4)"
        :key="f.title"
        class="metric"
        :aria-pressed="selected === n"
        @click="selected = n"
      >
        <span class="row"
          ><component :is="f.icon" :size="18" />{{ f.title }}</span
        >
        <b>{{ counts[n] }}</b>
      </button>
    </div>
    <RoutineShelf
      v-if="!batch"
      :items="board.routines || []"
      :plans="board.routinePlans || []"
      :tasks="
        [...(board.routinePlans || []), ...(board.routineRuns || [])].sort(
          (a, b) => b.created - a.created,
        )
      "
      :labels="labels"
      :busy="busy"
      @manage="(create) => $emit('manage', create)"
      @show="(t) => $emit('show', t)"
      @trigger="(id, refresh) => $emit('trigger', id, refresh)"
    />
    <div class="panel">
      <div class="row toolbar">
        <template v-if="batch">
          <b
            >{{ board.tasks[0]?.day }} · 回归批次 · {{ board.tasks.length }} 个
            PR</b
          >
          <button
            v-if="reviewCount"
            class="primary"
            @click="$emit('review', false)"
          >
            批量确认（{{ reviewCount }}）
          </button>
          <button
            v-if="startCount"
            class="primary"
            @click="$emit('review', true)"
          >
            批量开始（{{ startCount }}）
          </button>
          <button @click="$emit('batch', '')">返回全部任务</button>
        </template>
        <template v-else><h2>临时测试任务</h2></template>
        <div class="row chips">
          <button
            v-for="n in tabs"
            :key="n"
            :aria-pressed="selected === n"
            @click="selected = n"
          >
            {{ filters[n].short }}{{ n ? " (" + counts[n] + ")" : "" }}
          </button>
        </div>
        <label class="search"
          ><Search :size="17" /><input
            type="search"
            aria-label="搜索任务、项目或目标"
            placeholder="搜索任务、项目或目标..."
            v-model="query"
        /></label>
      </div>
      <div v-if="!board.tasks.length" class="dashboard-empty">
        <Layers :size="30" />
        <h2>还没有临时测试任务</h2>
        <p>点击「新建任务」描述测试内容，AI 会自动分析并生成可编辑的测试用例。</p>
        <button v-if="!readonly" @click="$emit('create')">
          新建测试任务
        </button>
      </div>
      <div v-else-if="!rows.length" class="dashboard-empty">
        <p>没有符合条件的任务</p>
        <button
          @click="
            query = '';
            selected = 0;
          "
        >
          清除筛选
        </button>
      </div>
      <table v-else>
        <thead>
          <tr>
            <th>项目 / 任务</th>
            <th>状态</th>
            <th>发起人</th>
            <th>创建时间</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="t in rows"
            :key="t.id"
            tabindex="0"
            @keydown.enter.self="$emit('show', t)"
            @click="$emit('show', t)"
          >
            <td>
              <div class="row taskName">
                <span v-if="t.project" class="projectName">{{
                  t.project
                }}</span><strong>{{ title(t) }}</strong>
                <button
                  v-if="t.batch && !batch"
                  class="batchLink"
                  @click.stop="$emit('batch', t.batch)"
                >
                  查看同批 {{ t.total }} 个 PR
                </button>
              </div>
              <small>{{
                t.status === "review"
                  ? "查看用例，修改后确认保存"
                  : t.progress || t.sites.join(" / ")
              }}</small>
            </td>
            <td>
              <span class="pill" :class="t.followUp || t.status">{{
                state(t, labels)
              }}</span>
            </td>
            <td>
              <div class="row person">
                <span class="av">{{
                  t.name?.slice(0, 1).toUpperCase()
                }}</span>{{ t.name }}
              </div>
            </td>
            <td>{{ stamp(t.created) }}</td>
            <td>
              <button
                class="ghost chat-link"
                title="Agent 对话"
                :aria-label="'Agent 对话 · ' + t.title"
                @click.stop="$emit('chat', t)"
              >
                <MessageSquare :size="16" />
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
<style scoped>
.dashboard {
  max-width: 1492px;
  width: 92%;
  margin: 34px auto 60px;
  --l: #e4e5ec;
  --p: #6048ec;
  color: #171b2e;
}
.intro > div {
  min-width: 0;
  max-width: 100%;
}
.heading,
.intro,
.toolbar,
.chips,
.taskName {
  flex-wrap: wrap;
}
.intro {
  gap: 16px;
}
h1 {
  font-size: 28px;
  letter-spacing: 0;
}
h2 {
  font-size: 17px;
}
.visibility,
.chips button {
  background: #eff0f5;
  color: #50576b;
  font-size: 13px;
  border: 0;
  border-radius: 24px;
  padding: 3px 10px;
  font-weight: 550;
}
.intro p {
  font-size: 15px;
  color: #707687;
  margin-top: 4px;
}
.buttons {
  gap: 14px;
}
.buttons button {
  height: 41px;
  font-weight: 550;
  padding-inline: 14px;
  box-shadow: 0 1px 2px #1d244309;
}
.buttons i {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #a0a5b4;
}
.buttons i.online {
  background: #20ac7c;
}
.onlineCount {
  margin-left: -5px;
}
.stats {
  gap: 19px;
  margin: 27px 0 28px;
}
.panel,
.metric {
  border: 1px solid var(--l);
  border-radius: 11px;
  box-shadow: 0 1px 3px #181a3109;
}
.metric {
  display: grid;
  justify-content: start;
  text-align: left;
  gap: 6px;
  padding: 21px 22px;
  min-height: 116px;
}
.metric[aria-pressed="true"] {
  border-color: var(--p);
  background: #f5f3ff;
  box-shadow: inset 0 0 0 0.5px var(--p);
}
.metric .row {
  font-size: 15px;
  color: #52596a;
}
.metric b {
  font:
    700 36px/1.12 Arial,
    sans-serif;
}
.metric:nth-child(2) svg {
  color: #427ccc;
}
.metric:nth-child(3) svg,
.metric:nth-child(3) b {
  color: #df850d;
}
.metric:nth-child(4) svg,
.metric:nth-child(4) b {
  color: #e64357;
}
.toolbar {
  padding: 18px 23px;
  gap: 16px;
}
.chips {
  gap: 9px;
}
.chips button {
  padding: 6px 13px;
}
.chips button:hover {
  background: #e3e5ee;
}
.chips button[aria-pressed="true"] {
  color: white;
  background: #181d30;
}
.search {
  margin-left: auto;
  width: min(340px, 100%);
}
.search input {
  width: 100%;
  height: 41px;
  font-size: 14px;
  padding-left: 41px;
}
.search svg {
  top: 12px;
  left: 13px;
}
table {
  table-layout: fixed;
  font-size: 15px;
}
th,
td {
  padding: 13px 10px;
  border-color: var(--l);
}
th {
  font-size: 13px;
  background: #fafafb;
  color: #565e70;
  padding-block: 10px;
}
th:first-child,
td:first-child {
  width: 48%;
  padding-left: 23px;
}
th:nth-child(2) {
  width: 19%;
}
th:nth-child(3) {
  width: 15%;
}
th:last-child {
  width: 51px;
}
td:last-child {
  width: auto;
}
tbody tr {
  cursor: pointer;
}
td:first-child {
  white-space: normal;
  overflow-wrap: anywhere;
}
.taskName {
  gap: 9px;
}
td strong {
  font-size: 15px;
  max-width: none;
  margin: 0;
}
.projectName {
  font-size: 14px;
  padding: 0 9px;
  background: #f4f5f8;
  color: #373f52;
  border-radius: 5px;
}
td small {
  font-size: 13px;
  color: #676e81;
  display: block;
  margin-top: 3px;
}
.av {
  font-size: 13px;
  width: 28px;
  height: 28px;
  background: #eeeaff;
  color: #6551da;
}
.person {
  white-space: normal;
  overflow-wrap: anywhere;
}
.batchLink {
  font-size: 12px;
  color: var(--p);
  padding: 2px 7px;
}
.pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 3px 10px;
  font-size: 13px;
  border-radius: 24px;
  font-weight: 550;
}
.pill:before {
  content: "";
  height: 8px;
  width: 8px;
  background: currentColor;
  border-radius: 50%;
  opacity: 0.8;
}
@media (max-width: 1080px) {
  .dashboard {
    width: 94%;
  }
  .toolbar {
    padding: 15px;
  }
  .search {
    width: 100%;
  }
  th:first-child,
  td:first-child {
    width: 40%;
  }
  th:nth-child(2) {
    width: 23%;
  }
  .stats {
    gap: 10px;
  }
  .metric {
    padding: 16px;
  }
}
@media (max-width: 650px) {
  .heading .picker {
    flex-basis: 100%;
  }
}
@media (max-width: 820px) {
  .dashboard {
    margin-top: 20px;
  }
  .stats {
    grid-template-columns: repeat(2, 1fr);
    margin: 20px 0;
  }
  .metric {
    min-height: 88px;
    padding: 12px 14px;
  }
  .metric b {
    font-size: 28px;
  }
  .metric .row {
    font-size: 14px;
  }
  h1 {
    font-size: 23px;
  }
  .intro p {
    font-size: 13px;
  }
  .buttons {
    gap: 7px;
  }
  .buttons button {
    padding: 7px 9px;
    gap: 6px;
  }
  .toolbar {
    gap: 11px;
  }
  .chips {
    gap: 6px;
  }
  .chips button {
    padding: 5px 10px;
  }
  thead {
    display: none;
  }
  table,
  tbody {
    display: block;
  }
  tbody tr {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 9px;
    padding: 16px;
    border-top: 1px solid var(--l);
    align-items: center;
  }
  td,
  td:first-child {
    padding: 0;
    width: auto;
    border: 0;
    min-width: 0;
    font-size: 13px;
  }
  td:first-child {
    grid-column: 1/-1;
  }
  td:nth-child(2) {
    grid-row: 2;
    grid-column: 2;
  }
  td:last-child {
    display: none;
  }
  .av {
    width: 22px;
    height: 22px;
  }
  .person {
    gap: 5px;
  }
  td:nth-child(4) {
    color: var(--m);
  }
}
@media (max-width: 435px) {
  .onlineCount {
    display: none;
  }
  .buttons {
    flex-wrap: wrap;
  }
  .buttons button {
    font-size: 13px;
  }
}
.dashboard-empty {
  display: grid;
  justify-items: center;
  gap: 12px;
  padding: 48px 16px;
  text-align: center;
  color: #636a80;
}
.dashboard-empty svg {
  color: var(--p);
}
</style>
