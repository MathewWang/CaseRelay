<script setup lang="ts">
import { onMounted, onUnmounted, nextTick } from "vue";
import {
  Bell,
  ChevronRight,
  ChevronsUpDown,
  Layers,
  ListChecks,
  Bug,
  Settings2,
  Bot,
  Monitor,
  Laptop,
  PanelsTopLeft,
} from "lucide-vue-next";
import {
  active,
  close,
  codes,
  detail,
  hasReview,
  note,
  panel,
  project,
  reset,
  reviewKey,
  start,
  state,
  sync,
} from "./workspace";
import Device from "./settings/Device.vue";
import Dashboard from "./Dashboard.vue";
import Settings from "./settings/Settings.vue";
import Task from "./tasks/Task.vue";
import Report from "./report/Report.vue";
import Drawer from "./shared/Drawer.vue";
const nav = [
  ["测试任务", Layers, ""],
  ["测试用例", ListChecks, "cases"],
  ["问题跟踪", Bug, "issues"],
  ["项目设置", Settings2, "settings"],
  ["本地 Agent", Bot, "agent"],
  ["执行设备", Monitor, "device"],
] as const;
import { toast } from "./workspace";
function escape(e: KeyboardEvent) {
  if (e.key === "Escape") close();
}
let poll: number;
onMounted(async () => {
  window.addEventListener("keydown", escape);
  await sync();
  if (location.hash === "#device")
    panel.value =
      state.value.env.web || state.value.env.admin ? "device" : "settings";
  hasReview.value = !!sessionStorage.getItem(reviewKey.value);
  const params = new URLSearchParams(location.hash.slice(1));
  if (params.get("pr") && state.value.env.repo && state.value.env.admin)
    start({ pr: Number(params.get("pr")) });
  const task = state.value.runs.find(
    (x) => x.id === Number(params.get("task")),
  );
  if (task) {
    detail(task.id);
    await nextTick();
    if (params.has("case")) {
      const el = document.getElementById("case-" + Number(params.get("case")));
      if (el) {
        el.scrollIntoView();
        el.style.background = "#f7f6ff";
      }
    }
  }
  if (location.hash === "#settings") {
    history.replaceState(null, "", location.search);
    panel.value = "settings";
  }
  poll = window.setInterval(() => {
    if (state.value.runs.some((r) => !r.end || r.analyzing))
      sync().catch((e) => note(e.message));
  }, 1000);
});
onUnmounted(() => {
  clearInterval(poll);
  window.removeEventListener("keydown", escape);
});
</script>
<template>
  <template v-if="project"
    ><aside id="side">
      <div class="brand">
        <svg width="32" height="32" viewBox="0 0 32 32">
          <rect width="32" height="32" rx="9" fill="#6549eb" />
          <path d="M6 21L13 10H19L12 21Z" fill="#fff" />
          <path d="M14 21L21 10H27L20 21Z" fill="#cfc6ff" /></svg
        ><span class="hide">CaseRelay</span>
      </div>
      <button class="project" title="切换项目" @click="panel = 'projects'">
        <span class="cat"><Layers :size="19" /></span
        ><span class="row grow between"
          ><span class="projectTitle">{{ state.name }}</span
          ><ChevronsUpDown :size="15"
        /></span>
      </button>
      <nav>
        <template v-for="[label, icon, key] in nav" :key="label"
          ><small v-if="key === 'settings'">项目管理</small
          ><button
            :title="label"
            :class="{ active: !key }"
            @click="key ? (panel = key) : reset()"
          >
            <component :is="icon" :size="18" /><span class="hide">{{
              label
            }}</span
            ><template v-if="key === 'issues'"
              ><span class="grow" /><span class="count">{{
                state.runs.filter((r) => codes[r.status] === 3).length
              }}</span></template
            >
          </button></template
        >
      </nav>
      <div class="grow" />
      <div class="device" @click="panel = 'device'">
        <div class="row">
          <Laptop :size="17" /> 本地客户端 <span class="grow" /><span
            class="dot"
          />
        </div>
        <small>Playwright · Chrome</small>
      </div>
      <div class="row profile">
        <span class="av">我</span>
        <div class="hide grow">本机用户<br /><small>项目管理员</small></div>
      </div>
    </aside>
    <main>
      <header class="row" id="top">
        <PanelsTopLeft :size="17" /><span class="muted projectTitle">{{
          state.name
        }}</span
        ><ChevronRight :size="14" />测试任务<span class="grow" /><small
          class="row"
          ><span class="dot" />本机工作区</small
        ><button class="ghost" @click="panel = 'waiting'">
          <Bell :size="18" />
        </button>
      </header>
      <section id="home"><Dashboard /></section>
    </main>
    <div id="modal">
      <Task v-if="panel === 'task'" />
      <Report
        v-else-if="panel === 'report' && active"
        :key="active.id"
        :run="active"
      />
      <Device v-else-if="panel === 'device'" />
      <Drawer v-else-if="panel === 'cases'" title="测试用例"
        ><p
          v-for="t in [
            '发布首页活动',
            '检查 Web 首页展示',
            '下架并检查首页',
            '删除并核对清理结果',
            '自定义可见文字断言',
          ]"
          :key="t"
        >
          {{ t }}
        </p>
        <template #footer
          ><button class="primary" @click="start({ demo: true })">
            使用此流程
          </button></template
        ></Drawer
      >
      <Drawer
        v-else-if="panel === 'issues' || panel === 'waiting'"
        :title="panel === 'issues' ? '问题跟踪' : '待确认任务'"
        ><div
          v-for="r in state.runs.filter(
            (x) => codes[x.status] === (panel === 'issues' ? 3 : 2),
          )"
          :key="r.id"
          class="item"
        >
          <b class="grow">{{ r.title }}</b><button @click="detail(r.id)">
            查看
          </button>
        </div>
        <p class="empty">暂无记录</p></Drawer
      >
      <Settings v-else-if="panel" :key="panel" /></div
  ></template>
  <div id="toast" role="status">{{ toast }}</div>
</template>
<style>
.empty:not(:only-child) {
  display: none;
}
.av {
  color: var(--p);
  background: #6648e91c;
}
</style>
