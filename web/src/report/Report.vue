<script setup lang="ts">
import { confirmAction } from "../shared/confirmation";
import { computed, ref } from "vue";
import { api } from "../api";
import {
  detail,
  close,
  update,
  createRun,
  state,
  panel,
  stamp,
  note,
} from "../workspace";
import type { Run, Site } from "../types";
import Notes from "../shared/Notes.vue";
import Drawer from "../shared/Drawer.vue";
import Badge from "../shared/Badge.vue";
import CaseBlock from "./CaseBlock.vue";
import { copyReport } from "./summary";
const props = defineProps<{ run: Run }>();
const busy = ref(false),
  missing = ref<Site>(),
  start = ref<number>();
const baseline = computed(() => {
  if (!props.run.end) return undefined;
  if (props.run.parentId)
    return state.value.runs.find((x) => x.id === props.run.parentId && x.end);
  const key = props.run.scope || props.run.title;
  return state.value.runs.find(
    (x) =>
      x.id < props.run.id &&
      x.end &&
      (x.scope || x.title) === key &&
      x.cases.length > 0,
  );
});
const diff = computed(() => {
  const prev = baseline.value;
  if (!prev) return null;
  const prevMap = new Map(prev.cases.map((c) => [c.name, c.status]));
  const regressed: string[] = [];
  const fixed: string[] = [];
  let matched = 0;
  for (const c of props.run.cases) {
    const before = prevMap.get(c.name);
    if (!before) continue;
    matched++;
    if (before === "passed" && c.status !== "passed") regressed.push(c.name);
    else if (before !== "passed" && c.status === "passed") fixed.push(c.name);
  }
  if (!matched) return null;
  return { prev, matched, regressed, fixed };
});
async function retry(caseStart?: number, capture = false) {
  busy.value = true;
  try {
    if (capture) await api("capture", { site: missing.value });
    start.value = caseStart;
    missing.value = await createRun({ retry: props.run.id, caseStart });
  } finally {
    busy.value = false;
  }
}
async function login() {
  await api("login", { site: missing.value });
  note("登录后回到这里点击「使用会话并继续」");
}
async function action(
  route: "approve" | "start" | "cancel" | "abort" | "delete-run",
) {
  if (
    route === "delete-run" &&
    !(await confirmAction({
      title: "删除任务记录？",
      subject: props.run.title,
      message: "将同时删除关联截图，此操作无法撤销。",
      action: "确认删除",
    }))
  )
    return;
  busy.value = true;
  try {
    update(await api(route, { id: props.run.id }));
    if (
      route === "cancel" ||
      route === "delete-run" ||
      (route === "abort" && props.run.status === "queued")
    )
      close();
    else if (route === "abort") note("已请求中止任务");
  } finally {
    busy.value = false;
  }
}
function count(status: string) {
  return props.run.cases.filter((c) => c.status === status).length;
}
</script>
<template>
  <Drawer v-if="missing" title="重测前登录" :busy="busy"
    ><h3>{{ missing === "admin" ? "运营后台" : "Web" }} · 会话已失效</h3>
    <p>
      打开登录窗口，完成授权后回到此处。使用会话后可以核对前置操作和执行步骤。
    </p>
    <small>{{ state.env[missing] }}</small>
    <template #footer
      ><button @click="missing = undefined">返回</button
      ><button @click="login">打开登录</button
      ><button class="primary" @click="retry(start, true)">
        使用会话并继续
      </button></template
    ></Drawer
  >
  <Drawer v-else title="任务详情" :busy="busy">
    <div class="row between">
      <h2>{{ run.title }}</h2>
      <Badge :run="run" />
    </div>
    <p class="muted">{{ run.scope }} · {{ stamp(run.id) }}</p>
    <small>{{
      run.demo
        ? "本机示例 · 独立浏览器会话"
        : [run.env.web, run.env.admin].filter(Boolean).join(" / ") +
          " · 部署版本未核实"
    }}</small>
    <p v-if="run.accountNames?.length">
      测试账号　{{ run.accountNames.join(" / ") }}
    </p>
    <button v-if="run.parentId" class="ghost" @click="detail(run.parentId)">
      查看原任务
    </button>
    <template v-if="run.setup?.length && run.status === 'waiting'"
      ><h3>将恢复前置状态</h3>
      <p v-for="(c, i) in run.setup" :key="i">
        {{ c.site }} · {{ c.label }}
      </p></template
    >
    <div v-if="run.goal" class="hint">{{ run.agentName }} · {{ run.goal }}</div>
    <Notes :data="run" />
    <template v-if="run.analyzing || run.analysis"
      ><h3>Agent 失败分析</h3>
      <p>{{ run.analysis || "分析中…" }}</p></template
    >
    <div v-if="run.status === 'waiting'" class="hint">
      请核对用例。确认只保存方案，不会自动执行。
    </div>
    <div v-else-if="run.status === 'confirmed'" class="hint">
      用例已确认，点击「开始测试」后才会进入执行队列。
    </div>
    <div v-else class="hint">
      {{ run.approval }} · {{ run.cases.length }} 个用例　{{
        count("passed")
      }}
      通过　{{ count("failed") }} 失败　{{ count("blocked") }} 阻塞<br />{{
        run.status === "running"
          ? run.step || "启动 Chrome…"
          : run.status === "queued"
            ? "等待浏览器"
            : "已执行 " +
              run.results.filter((c) => !c.skipped).length +
              " / " +
              run.plan.length +
              " 步"
      }}
    </div>
    <button v-if="run.error?.includes('登录会话')" @click="panel = 'settings'">
      管理登录会话
    </button>
    <p v-if="run.error" class="hint err">{{ run.error }}</p>
    <div v-if="diff" class="hint">
      <div class="row between">
        <b>对比上次执行（#{{ diff.prev.id }} · {{ stamp(diff.prev.id) }}）</b>
        <button class="ghost" @click="detail(diff.prev.id)">查看基线</button>
      </div>
      <small>
        匹配 {{ diff.matched }} 条用例 ·
        <span v-if="diff.regressed.length" style="color: #bf3652">
          新增异常 {{ diff.regressed.length }} 条（{{
            diff.regressed.join("、")
          }}）
        </span>
        <span v-if="diff.fixed.length" style="color: #09805a">
          恢复通过 {{ diff.fixed.length }} 条（{{ diff.fixed.join("、") }}）
        </span>
        <span v-if="!diff.regressed.length && !diff.fixed.length">
          结果无变化
        </span>
      </small>
    </div>
    <h3>用例与执行证据</h3>
    <small v-if="run.status === 'waiting'"
      >每个用例最多执行 3 次，成功即停止。请确认测试数据允许重复操作。</small
    >
    <CaseBlock
      v-for="(g, i) in run.cases"
      :key="g.start"
      :run="run"
      :group="g"
      :index="i"
      @retry="retry(g.start)"
    />
    <template #footer
      ><template v-if="run.status === 'waiting'"
        ><button @click="action('cancel')">取消任务</button
        ><button class="primary" @click="action('approve')">
          确认用例
        </button></template
      ><template v-else-if="run.status === 'confirmed'"
        ><button @click="action('cancel')">取消任务</button
        ><button class="primary" @click="action('start')">
          开始测试
        </button></template
      ><template v-else-if="run.status === 'queued' || run.status === 'running'"
        ><button @click="action('abort')">
          {{ run.status === "queued" ? "取消排队" : "中止任务" }}
        </button></template
      ><template v-else-if="run.end"
        ><button @click="action('delete-run')">删除记录</button
        ><button @click="copyReport(run)">复制飞书摘要</button
        ><button class="primary" @click="retry()">重新测试</button></template
      ></template
    >
  </Drawer>
</template>
