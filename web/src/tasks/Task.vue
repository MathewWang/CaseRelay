<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref } from "vue";
import { api } from "../api";
import {
  panel,
  createRun,
  state,
  note,
  reviewKey,
  hasReview,
  update,
} from "../workspace";
import Drawer from "../shared/Drawer.vue";
import Accounts from "../settings/Accounts.vue";
import GithubPicker from "./GithubPicker.vue";
import Review from "./Review.vue";
import { defaults, initial, scope, sites } from "./draft";
import type { Site } from "../types";
const saved = initial(),
  d = ref(saved.draft),
  p = ref(saved.proposal);
const step = ref<"scope" | "basic" | "review">(p.value ? "review" : "scope");
const titles = {
  scope: "新建测试任务",
  basic: "测试方案",
  review: "审阅测试用例",
};
const keys = computed(() =>
  sites.filter((k) => d.value.demo || d.value.sites.includes(k)).reverse(),
);
const which = ref<Site>("web"),
  expected = ref(""),
  busy = ref(false),
  error = ref("");
const guide = ref<HTMLInputElement>();
let alive = true;
onUnmounted(() => (alive = false));
function basic() {
  if (!d.value.title.trim() || !keys.value.length)
    return note("请填写任务名称并配置地址");
  which.value = keys.value[0];
  step.value = "basic";
}
function add() {
  if (!expected.value.trim() || d.value.checks.length >= 12)
    return note("请填写文字，最多 12 条");
  d.value.checks.push({ site: which.value, text: expected.value.trim() });
  expected.value = "";
}
async function back() {
  step.value = "scope";
  await nextTick();
  if (guide.value) {
    guide.value.closest("details")!.open = true;
    guide.value.focus();
  }
}
function switchMode(blind: boolean) {
  const draft = d.value;
  if (draft.blind === blind) return;
  draft.blind = blind;
  draft.selected = [];
  draft.route = "";
  draft.mode = "pr";
  error.value = "";
  if (!draft.customTitle) draft.title = blind ? "盲测回归" : "固定站点回归";
}
async function generate() {
  const draft = d.value;
  const prs =
    draft.mode === "pr"
      ? draft.selected.map((t) => Number(t.match(/^#(\d+)/)?.[1]))
      : [];
  const goal =
    draft.goal.trim() ||
    (draft.blind
      ? "检查主要标题、导航和刷新后可见性"
      : prs.length
        ? "依据所选 PR 的代码差异验证相关用户流程、联动与异常边界。"
        : "");
  if (!draft.title.trim() || !goal) return note("请填写任务名称和测试目标");
  if (!draft.demo && !draft.sites.length) return note("请至少选择一个站点");
  busy.value = true;
  error.value = "";
  try {
    const { demo, sites, route, rediscover } = draft;
    const result = await api("generate", {
      demo,
      sites,
      goal,
      route,
      rediscover,
      blind: !!draft.blind,
      scope: scope(draft),
      prs,
    });
    if (!alive) return;
    draft.effectiveGoal = goal;
    p.value = result;
    hasReview.value = !!result.pending?.length || !result.steps.length;
    if (hasReview.value)
      sessionStorage.setItem(
        reviewKey.value,
        JSON.stringify({
          ...draft,
          ...result,
          data: { [draft.mode]: draft.selected },
        }),
      );
    else sessionStorage.removeItem(reviewKey.value);
    step.value = "review";
  } catch (e) {
    error.value = (e as Error).message;
    if (error.value.includes("登录会话")) update(await api("state"));
    await nextTick();
    document.getElementById("generateError")?.scrollIntoView();
  } finally {
    busy.value = false;
  }
}
async function submit(now = false) {
  const { title, sites, demo, bug, visible, minutes, checks, effectiveGoal } =
    d.value;
  if (step.value === "basic" && expected.value.trim())
    return note("请先添加或清空未保存的断言");
  busy.value = true;
  try {
    const payload = {
      title,
      sites,
      demo,
      bug,
      visible,
      minutes,
      scope: scope(d.value),
    };
    if (step.value === "review" && p.value) {
      const { changes, pending, summary, env, steps, use, versions } = p.value;
      await createRun(
        {
          ...payload,
          blind: !!d.value.blind,
          goal: effectiveGoal,
          changes,
          pending,
          summary,
          env,
          steps,
          use,
          versions,
        },
        now,
      );
    } else await createRun({ ...payload, checks });
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <Drawer :key="step" :title="titles[step]" :busy="busy">
    <template v-if="step === 'scope'">
      <small>步骤 1 / 2　选择测试范围</small>
      <div class="tabs">
        <button
          v-for="demo in [true, false]"
          :key="String(demo)"
          :class="{ on: d.demo === demo }"
          @click="Object.assign(d, defaults(demo))"
        >
          {{ demo ? "内置示例" : "固定站点" }}
        </button>
      </div>
      <label
        >任务名称<input
          id="taskName"
          v-model="d.title"
          @input="d.customTitle = true"
      /></label>
      <template v-if="d.demo"
        ><div class="hint">
          真实 Chrome 将打开本地运营后台发布活动，再到 Web
          首页验证展示和下架。数据保存在独立会话中。
        </div>
        <label
          ><input v-model="d.bug" type="checkbox" />启用示例缺陷 ·
          下架后首页仍展示活动</label
        ></template
      >
      <template v-else>
        <button
          v-if="!state.env.web && !state.env.admin"
          @click="panel = 'settings'"
        >
          配置固定网址
        </button>
        <Accounts
          v-for="k in sites.filter((k) => state.env[k])"
          :key="k"
          v-model="d.sites"
          :site="k"
          task
        />
        <div class="tabs">
          <button :class="{ on: !d.blind }" @click="switchMode(false)">
            PR / 指定目标</button
          ><button :class="{ on: d.blind }" @click="switchMode(true)">
            盲测回归
          </button>
        </div>
        <div v-if="d.blind" class="hint">
          无需 PR
          或测试目标。按所选站点的当前页面生成文字和刷新检查，可在执行前编辑。不会点击、填写或提交。
        </div>
        <GithubPicker v-if="!d.blind && state.env.repo" v-model="d" />
        <details v-if="!d.blind && state.env.admin" :open="!!d.route">
          <summary>后台导航 · 自动探索或手动引导</summary>
          <label
            >菜单路径（选填）<input
              id="guide"
              ref="guide"
              v-model="d.route"
              placeholder="订单看板 → 订单统计（月报）" /></label
          ><small
            >按页面上的名称输入，使用 → 或 &gt;
            分隔。成功打开后记住路径，不保存账号或 URL 参数。</small
          ><label
            ><input
              v-model="d.rediscover"
              type="checkbox"
            />忽略旧路径，重新探索</label
          >
        </details>
      </template>
      <label
        >测试目标{{
          d.blind || (d.mode === "pr" && d.selected.length) ? " · 可选" : ""
        }}<textarea
          v-model="d.goal"
          rows="3"
          maxlength="1500"
          :placeholder="
            d.blind
              ? '可选，例如关注订单列表和导航入口'
              : '选择 PR 后可留空，或补充操作路径、测试数据和预期结果。'
          "
        />
      </label>
      <label
        ><input v-model="d.visible" type="checkbox" />显示 Chrome
        窗口，观察执行过程</label
      >
      <small v-if="d.blind"
        >候选页面文字和关注点将提交给本机
        Agent，失败时提交执行结果。盲测不读取源码和 PR。若 Agent
        不可用，将使用本机规则。</small
      >
      <small v-else
        >生成用例时会探索后台导航，并向 Codex 提交测试目标、选中的 PR
        代码补丁、页面文字和控件{{
          !d.demo && state.agent.files ? "、指定源码" : ""
        }}。请只使用允许共享的内容。失败时会提交步骤结果用于分析。</small
      >
      <p v-if="error" id="generateError" class="hint err">{{ error }}</p>
    </template>
    <template v-else-if="step === 'basic'">
      <small>步骤 2 / 2　确认执行内容</small>
      <h3>{{ d.title }}</h3>
      <small>{{ scope(d) }}</small>
      <div class="hint">
        {{
          d.demo
            ? "发布活动 → 验证首页 → 检查补充文字 → 下架并刷新 → 清理。示例页面包含「首页推荐」和「已发布」。"
            : "检查每个站点的页面响应和正文。使用未登录的新会话，建议补充页面特有文字。"
        }}
      </div>
      <h3>补充可见文字断言</h3>
      <div v-for="(c, n) in d.checks" :key="n" class="item">
        {{ c.site }} · {{ c.text
        }}<button @click="d.checks.splice(n, 1)">移除</button>
      </div>
      <select id="which" v-model="which">
        <option v-for="k in keys" :key="k">{{ k }}</option></select
      ><input
        id="expected"
        v-model="expected"
        placeholder="页面上应出现的文字"
      /><button @click="add">添加</button>
    </template>
    <Review v-else-if="p" v-model="p" :draft="d" @back="step = 'scope'" />
    <template v-if="step === 'basic' || (step === 'review' && p?.steps.length)"
      ><h3>本人确认超时后自动执行</h3>
      <select v-model="d.minutes">
        <option v-for="n in [1, 5, 15, 30]" :key="n" :value="n">
          {{ n }} 分钟
        </option>
      </select></template
    >
    <template #footer>
      <template v-if="step === 'scope'"
        ><button v-if="!d.blind && !d.selected.length" @click="basic">
          仅做基础检查</button
        ><button id="generateBtn" class="primary" @click="generate">
          {{ busy ? "探索菜单并生成用例…" : "生成测试用例" }}
        </button></template
      >
      <template v-else-if="step === 'basic'"
        ><button @click="step = 'scope'">上一步</button
        ><button class="primary" @click="submit()">
          创建并等待确认
        </button></template
      >
      <template v-else
        ><button @click="back">补充条件 / 引导路径</button
        ><template v-if="p?.steps.length"
          ><button class="primary" @click="submit(true)">确认并立即执行</button
          ><button @click="submit()">创建待确认</button></template
        ><small v-else>待补充 · 未执行</small></template
      >
    </template></Drawer
  >
</template>
