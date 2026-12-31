<script setup lang="ts">
import { state } from "../workspace";
import Notes from "../shared/Notes.vue";
import type { Proposal } from "../types";
import type { Draft } from "./draft";
const p = defineModel<Proposal>({ required: true });
defineProps<{ draft: Draft }>();
defineEmits(["back"]);
const labels = {
  menu: "进入菜单",
  open: "打开站点",
  reload: "刷新页面",
  click: "点击",
  hover: "悬浮",
  fill: "填写",
  select: "选择",
  clear: "清空",
  enter: "按回车",
  see: "验证可见",
  absent: "验证消失",
  url: "验证地址",
};
</script>
<template>
  <small
    >步骤 2 / 2　{{ state.agent.name }} · 可执行
    {{ new Set(p.steps.map((s) => s.caseName)).size }} 项 · 待补充
    {{ p.pending?.length || 0 }} 项</small
  >
  <div v-if="p.navigation" class="hint">
    {{ p.navigation.source }} · {{ p.navigation.route.join(" → ") || "当前页" }}
    {{ p.navigation.reason }}
    <details>
      <summary>可见入口</summary>
      {{ p.navigation.entries.join(" / ") || "未识别到导航菜单" }}
    </details>
  </div>
  <div v-if="p.needsLogin?.length" class="hint">
    当前需要登录。已保留用例，登录后请重新生成。<button @click="$emit('back')">
      前往登录
    </button>
  </div>
  <Notes :data="p" />
  <p>{{ draft.effectiveGoal }}</p>
  <small
    >{{
      draft.demo
        ? "本机示例"
        : [p.env.web, p.env.admin].filter(Boolean).join(" / ")
    }}
    ·
    {{
      p.use.length ? "使用 " + p.use.join("、") + " 登录会话" : "全新会话"
    }}。核对后可修改文字或移除步骤。每个用例最多执行 3
    次。请确认操作可重复，失败后继续独立用例。</small
  >
  <template v-for="(s, n) in p.steps" :key="n"
    ><h3 v-if="s.caseName !== p.steps[n - 1]?.caseName">{{ s.caseName }}</h3>
    <div class="step">
      <div class="row">
        <small>{{ n + 1 }} · {{ s.site }}</small
        ><b class="grow">{{ labels[s.action] }}</b
        ><button class="ghost" @click="p.steps.splice(n, 1)">移除</button>
      </div>
      <input
        v-if="!['open', 'reload', 'enter'].includes(s.action)"
        v-model="s.target"
        aria-label="目标"
      /><input
        v-if="s.action === 'click'"
        v-model="s.scope"
        placeholder="限定行/区域文字 · 可选"
        aria-label="定位范围"
      /><input
        v-if="s.action === 'fill' || s.action === 'select'"
        v-model="s.value"
        :placeholder="s.action === 'select' ? '选项文字' : '输入内容'"
        aria-label="输入内容"
      /></div
  ></template>
</template>
