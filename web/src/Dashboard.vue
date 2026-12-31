<script setup lang="ts">
import { computed, watch } from "vue";
import {
  Plus,
  Bot,
  Search,
  ChevronRight,
  GitPullRequest,
  Tag,
  Layers,
  CirclePlay,
  Clock3,
  Bug,
} from "lucide-vue-next";
import {
  state,
  panel,
  filters as f,
  hasReview,
  start,
  codes,
  detail,
  stamp,
  color,
} from "./workspace";
import Badge from "./shared/Badge.vue";
const sites = ["Web + 运营平台", "Web", "运营平台"];
const rows = computed(() =>
  state.value.runs.map((r) => ({
    r,
    site:
      r.demo || (r.env.web && r.env.admin)
        ? sites[0]
        : r.env.web
          ? sites[1]
          : sites[2],
    done: r.cases.filter((c) =>
      ["passed", "failed", "blocked"].includes(c.status),
    ).length,
    total: r.cases.length,
  })),
);
const data = computed(() =>
  rows.value.filter(
    ({ r, site }) =>
      (!f.value.tab || codes[r.status] === [0, 1, 2, 3, 0, 4][f.value.tab]) &&
      (!f.value.site || site === f.value.site) &&
      (r.title + " #" + r.id)
        .toLowerCase()
        .includes(f.value.q.trim().toLowerCase()),
  ),
);
watch(
  () => [f.value.tab, f.value.q, f.value.site],
  () => (f.value.page = 1),
);
watch(
  () => data.value.length,
  (n) => (f.value.page = Math.min(f.value.page, Math.max(1, Math.ceil(n / 8)))),
);
const cards = ["全部任务", "执行中", "待确认", "异常任务"];
const icons = [Layers, CirclePlay, Clock3, Bug];
const shades = ["#7357ed", "#3884ee", "#e89a29", "#ed6070"];
const paths = computed(() => {
  const days = 7;
  const dayMs = 86400000;
  const end = new Date();
  end.setHours(23, 59, 59, 999);
  const start = end.getTime() - days * dayMs + 1;
  return cards.map((_, n) => {
    const counts = Array(days).fill(0);
    for (const { r } of rows.value) {
      if (n && codes[r.status] !== n) continue;
      const idx = Math.floor((r.id - start) / dayMs);
      if (idx >= 0 && idx < days) counts[idx]++;
    }
    const max = Math.max(...counts, 1);
    const hasData = counts.some((c) => c > 0);
    return counts
      .map((c, i) => {
        const x = Math.round((i * 110) / (days - 1));
        const y = hasData ? Math.round(40 - (c / max) * 32) : 40;
        return (i === 0 ? "M" : "L") + x + " " + y;
      })
      .join(" ");
  });
});
</script>
<template>
  <div class="row between">
    <h1>测试任务</h1>
    <button class="primary" @click="start()">
      <Plus :size="18" />新建任务
    </button>
  </div>
  <div class="launch row">
    <div class="robot"><Bot :size="25" /></div>
    <div class="grow">
      <h3>{{ state.agent.name }} <small>/ 本地 Agent</small></h3>
      <p>新建任务，选择 PR 或描述目标，审阅 AI 用例后在 Chrome 中执行。</p>
    </div>
    <button @click="panel = 'agent'">配置 Agent</button>
  </div>
  <button v-if="hasReview" @click="start({ restore: true })">
    继续上次待补充方案
  </button>
  <div class="stats">
    <div
      v-for="(label, n) in cards"
      :key="label"
      class="card"
      @click="n === 3 ? (panel = 'issues') : (f.tab = n)"
    >
      <div class="row">
        <span
          class="icon"
          :style="{ background: shades[n] + '14', color: shades[n] }"
          ><component :is="icons[n]" :size="18" /></span
        >{{ label }}
      </div>
      <span class="num">{{
        rows.filter(({ r }) => !n || codes[r.status] === n).length
      }}</span>
      <svg class="chart" viewBox="0 0 110 46" preserveAspectRatio="none">
        <defs>
          <linearGradient :id="'g' + n" x2="0" y2="1">
            <stop :stop-color="shades[n]" stop-opacity=".23" />
            <stop offset="1" :stop-color="shades[n]" stop-opacity="0" />
          </linearGradient>
        </defs>
        <path :d="paths[n] + 'V46H0Z'" :fill="'url(#g' + n + ')'" />
        <path
          :d="paths[n]"
          :stroke="shades[n]"
          fill="none"
          stroke-linejoin="round"
          stroke-width="2"
        />
      </svg>
    </div>
  </div>
  <div class="panel">
    <div class="row bar between">
      <div class="tabs">
        <button
          v-for="(t, n) in [
            '全部',
            '执行中',
            '待确认',
            '有失败',
            '已通过',
            '部分已测',
          ]"
          :key="t"
          :class="{ on: f.tab === n }"
          @click="f.tab = n"
        >
          {{ t }}
        </button>
      </div>
      <div class="row">
        <div class="search">
          <Search :size="16" /><input
            v-model="f.q"
            placeholder="搜索任务名或编号"
          />
        </div>
        <select v-model="f.site" aria-label="测试范围">
          <option value="">全部站点</option>
          <option v-for="s in sites" :key="s">{{ s }}</option>
        </select>
      </div>
    </div>
    <center v-if="!rows.length" style="padding: 60px">
      <h2>运行第一次浏览器测试</h2>
      <p style="margin: 12px 0 20px">内置 Web 与运营后台，无需账号。</p>
      <button class="primary" @click="start({ demo: true })">
        试跑 Banner 流程
      </button>
    </center>
    <template v-else
      ><div class="scroll">
        <table>
          <thead>
            <tr>
              <th
                v-for="h in [
                  '任务名称',
                  '测试范围',
                  '状态',
                  '用例进度',
                  '发起人',
                  '创建时间',
                  '',
                ]"
                :key="h"
              >
                {{ h }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="{ r, site, done, total } in data.slice(
                (f.page - 1) * 8,
                f.page * 8,
              )"
              :key="r.id"
              @click="detail(r.id)"
            >
              <td>
                <strong>{{ r.title }}</strong><small
                  >#{{ r.id }}　{{ site }}</small
                >
              </td>
              <td>
                <span class="row"
                  ><component
                    :is="r.scope.startsWith('v') ? Tag : GitPullRequest"
                    :size="15"
                  />{{ r.scope.slice(0, 20) || "固定站点" }}</span
                >
              </td>
              <td><Badge :run="r" /></td>
              <td>
                <div class="row">
                  <div class="meter">
                    <div
                      :style="{
                        width: (done * 100) / (total || 1) + '%',
                        background: color(r),
                      }"
                    />
                  </div>
                  <small>{{ done }} / {{ total }}</small>
                </div>
              </td>
              <td>本机用户</td>
              <td class="muted">{{ stamp(r.id) }}</td>
              <td><ChevronRight :size="16" /></td>
            </tr>
          </tbody>
        </table>
      </div>
      <center v-if="!data.length">没有匹配的任务</center>
      <div class="foot row">
        <small class="grow">共 {{ data.length }} 个任务</small
        ><button
          v-for="n in Math.ceil(data.length / 8)"
          :key="n"
          :class="{ active: f.page === n }"
          @click="f.page = n"
        >
          {{ n }}
        </button>
      </div></template
    >
  </div>
</template>
