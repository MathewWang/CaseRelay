<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted, watch } from "vue";
import {
  Layers,
  Cloud,
  Monitor,
  Plus,
  LogOut,
  RefreshCw,
  ChevronRight,
  Users,
  GitPullRequest,
  Eye,
  ShieldCheck,
  X,
} from "lucide-vue-next";
import {
  init,
  signedIn,
  login,
  logout,
  local,
  localCall,
  pairingError,
  team,
  wake,
  attached,
  type Board,
  type Device,
  type Task,
} from "./client";
import ProjectSetup from "./ProjectSetup.vue";
import { runner, redeem } from "../connection";
import type { Project } from "./client";
import { stamp } from "../workspace";
const user = ref(""),
  password = ref(""),
  error = ref(""),
  ready = ref(false),
  busy = ref(false);
const board = ref<Board>({ name: "", user: "", devices: [], tasks: [] });
const mine = computed(() =>
  board.value.devices.filter((d) => d.owner === board.value.user),
);
const drawer = ref<"" | "bind" | "task" | "detail">("");
const current = ref<Task>(),
  images = ref<Record<number, string>>({});
const selected = ref(""),
  screens = ref(false),
  pr = ref(""),
  goal = ref(""),
  blind = ref(false),
  sites = ref<string[]>([]),
  refs = ref<string[]>([]);
const device = computed(() => mine.value.find((d) => d.id === selected.value));
const labels: Record<string, string> = {
  queued: "等待设备",
  planning: "生成中",
  review: "待确认",
  approved: "等待执行",
  running: "执行中",
  passed: "已通过",
  failed: "有失败",
  partial: "部分已测",
  cancelled: "已取消",
  blocked: "已阻塞",
};
const ongoing = ["queued", "planning", "approved", "running"];
const stats = computed(() => [
  board.value.tasks.length,
  board.value.tasks.filter((t) => ongoing.includes(t.status)).length,
  board.value.tasks.filter((t) => t.status === "review").length,
  board.value.tasks.filter((t) => ["blocked", "failed"].includes(t.status))
    .length,
]);
const live = (d: Device) => Date.now() - d.seen < 100000;
watch(selected, () => {
  const d = device.value;
  sites.value = d?.sites.slice() || [];
  pr.value = "";
  blind.value = !d?.repo;
  refs.value = [];
});
async function run(fn: () => Promise<void>) {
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
async function refresh() {
  board.value = await team<Board>("list");
  if (!device.value)
    selected.value =
      mine.value.find((d) => d.id === attached.value)?.id ||
      mine.value[0]?.id ||
      "";
  const id = current.value?.id;
  if (drawer.value === "detail" && id) {
    const detail = await team<Task>("detail", { id });
    if (id === current.value?.id) current.value = detail;
  }
}
const canBind = ref(false);
const returning = location.hash.startsWith("#pair=");
const setupError = ref("");
const workspaceOrigin = location.origin;
const terminal = ref(false),
  code = ref(""),
  connecting = ref(false);
async function openRunner() {
  connecting.value = true;
  pairingError.value = "";
  try {
    await authorize();
  } catch (e) {
    setupError.value = (e as Error).message;
    terminal.value = false;
  } finally {
    connecting.value = false;
    code.value = "";
  }
}
async function authorize() {
  setupError.value = "";
  try {
    const result = await fetch(runner + "/pair/ready", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(4500),
    });
    if (!result.ok || !(await result.json()).ready) throw Error();
  } catch {
    throw Error(
      "没有连接到本机 Runner。请确认它已启动，且 Chrome 允许此网站访问本地网络。",
    );
  }
  let ticket = code.value.trim();
  if (!terminal.value) {
    const answer = await localCall<{ code?: string; terminal?: boolean }>(
      "pair/authorize",
    );
    if (answer.terminal) {
      terminal.value = true;
      return;
    }
    ticket = answer.code!;
  }
  await redeem(ticket);
  terminal.value = false;
  await changeProject(localStorage.getItem("relayProject") || "default");
  attached.value =
    (await localCall<{ device?: string }>("team/wake")).device || "";
}
let timer: number;
onMounted(async () => {
  await run(async () => {
    await init();
    ready.value = true;
    if (returning) drawer.value = "bind";
    if (signedIn.value) await refresh();
  });
  timer = window.setInterval(async () => {
    if (!signedIn.value || document.hidden || busy.value || polling) return;
    const active = board.value.tasks.some((t) => ongoing.includes(t.status));
    if (!active && Date.now() - lastPoll < 45000) return;
    lastPoll = Date.now();
    polling = true;
    try {
      await refresh();
    } catch (e) {
      error.value = (e as Error).message;
    } finally {
      polling = false;
    }
  }, 4000);
});
let lastPoll = Date.now(),
  polling = false;
onUnmounted(() => clearInterval(timer));
async function signin() {
  await login(user.value, password.value);
  password.value = "";
  await refresh();
}
async function changeProject(id: string) {
  local.value = await localCall<Project>("team/project", { projectId: id });
  localStorage.setItem("relayProject", local.value.id);
}
async function bind() {
  const p = local.value!;
  const keys = (["web", "admin"] as const).filter((k) => p.env[k]);
  if (!keys.length)
    throw Error("请在本机项目设置中保存网站地址并重新打开设备页");
  const result = await team<{ token: string; device: Device }>("register", {
    project: p.name,
    repo: p.env.repo,
    sites: keys,
  });
  try {
    await localCall("team/connect", {
      projectId: p.id,
      device: result.device.id,
      token: result.token,
      images: screens.value,
    });
  } catch (e) {
    await team("revoke", { device: result.device.id });
    throw e;
  }
  if (mine.value.some((d) => d.id === attached.value))
    await team("revoke", { device: attached.value });
  board.value.devices.unshift(result.device);
  selected.value = attached.value = result.device.id;
  await refresh();
  drawer.value = "";
}
async function revoke(id: string) {
  if (!confirm("解除这台设备的绑定？未执行任务需要重新创建。")) return;
  await team("revoke", { device: id });
  if (id === attached.value) attached.value = "";
  await refresh();
}
function openTask() {
  if (!mine.value.length) {
    drawer.value = "bind";
    return;
  }
  pr.value = "";
  goal.value = "";
  refs.value = [];
  sites.value = device.value?.sites.slice() || [];
  blind.value = !device.value?.repo;
  drawer.value = "task";
}
async function create() {
  if (!sites.value.length) throw Error("请至少选择一个站点");
  const number = blind.value ? 0 : Number(pr.value.replace(/^#/, ""));
  if (!blind.value && (!Number.isSafeInteger(number) || number < 1))
    throw Error("请输入 PR 编号或选择盲测回归");
  const task = await team<Task>("create", {
    device: selected.value,
    pr: number,
    goal: goal.value,
    sites: sites.value,
  });
  await wake();
  await show(task);
}
async function show(t: Task) {
  current.value = t;
  Object.values(images.value).forEach((url) => URL.revokeObjectURL(url));
  images.value = {};
  drawer.value = "detail";
  await refresh();
}
async function decide(action: string) {
  await team(action, { id: current.value?.id });
  await wake();
  await refresh();
}
async function image(index: number) {
  const id = current.value?.id;
  const data = await team<{ png: string }>("image", { id, index });
  if (id === current.value?.id)
    images.value[index] = URL.createObjectURL(
      new Blob([Uint8Array.from(atob(data.png), (ch) => ch.charCodeAt(0))], {
        type: "image/png",
      }),
    );
}
async function readPR() {
  refs.value = await localCall<string[]>("github", { mode: "pr" });
}
</script>
<template>
  <div class="team">
    <div v-if="!signedIn" class="signin">
      <div class="word"><Layers /> CaseRelay</div>
      <h1>登录团队工作区</h1>
      <p>查看项目回归进度、审批测试方案和检查执行证据。</p>
      <form @submit.prevent="run(signin)">
        <label
          >成员账号<input
            v-model.trim="user"
            autocomplete="username"
            required /></label
        ><label
          >密码<input
            v-model="password"
            type="password"
            required
            autocomplete="current-password" /></label
        ><button :disabled="busy || !ready" class="primary">登录</button>
      </form>
      <small>仅邀请成员可登录。查看团队报告无需启动本机 Agent。</small>
    </div>
    <template v-else>
      <header class="row">
        <div class="word"><Layers /> CaseRelay</div>
        <span class="grow" /><Users :size="16" /> {{ board.name
        }}<button class="ghost" title="退出登录" @click="logout">
          <LogOut :size="17" />
        </button>
      </header>
      <section>
        <div class="row between">
          <h1>团队测试任务</h1>
          <div class="row">
            <button title="刷新" @click="run(refresh)">
              <RefreshCw :size="16" /></button
            ><button class="primary" :disabled="busy" @click="openTask">
              <Plus :size="18" />新建任务
            </button>
          </div>
        </div>
        <div class="launch row">
          <div class="robot"><Monitor /></div>
          <div class="grow">
            <b>{{
              mine.length ? "我的执行设备 · " + mine.length : "关联本机 Agent"
            }}</b>
            <p>
              {{
                local
                  ? "已连接本机 · " + local.name
                  : "成员共享任务和报告，测试使用发起人的电脑与订阅。"
              }}
            </p>
          </div>
          <button @click="drawer = 'bind'">执行设备</button>
        </div>
        <div class="stats">
          <div
            v-for="(title, n) in ['全部任务', '处理中', '待确认', '失败或阻塞']"
            :key="title"
            class="card"
          >
            <div class="row">
              <component
                :is="[Cloud, RefreshCw, Eye, ShieldCheck][n]"
                :size="18"
              />{{ title }}
            </div>
            <span class="num">{{ stats[n] }}</span>
          </div>
        </div>
        <div class="panel">
          <div class="row bar between">
            <b>最近 100 条任务</b><small>团队可见</small>
          </div>
          <div v-if="!board.tasks.length" class="emptyTeam">
            <Layers :size="32" />
            <h2>还没有共享任务</h2>
            <p>关联项目后，选择 PR 或直接发起盲测回归。</p>
            <button :disabled="busy" @click="openTask">开始第一次回归</button>
          </div>
          <div v-else class="scroll">
            <table>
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
                  v-for="t in board.tasks"
                  :key="t.id"
                  @click="run(() => show(t))"
                >
                  <td>
                    <strong>{{ t.title }}</strong><small>{{
                      t.progress || t.sites.join(" / ")
                    }}</small>
                  </td>
                  <td>
                    <span class="tag" :class="t.status">{{
                      labels[t.status]
                    }}</span>
                  </td>
                  <td>{{ t.name }}</td>
                  <td>{{ stamp(t.created) }}</td>
                  <td><ChevronRight :size="16" /></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>
      <div v-if="drawer" class="shade" @click.self="drawer = ''">
        <div class="drawer" role="dialog">
          <div class="head row between">
            <h2>
              {{
                drawer === "bind"
                  ? "执行设备"
                  : drawer === "task"
                    ? "新建团队任务"
                    : "任务详情"
              }}
            </h2>
            <button class="ghost" @click="drawer = ''"><X :size="18" /></button>
          </div>
          <div class="body" :inert="busy">
            <template v-if="drawer === 'bind'">
              <h3 v-if="mine.length">我的设备</h3>
              <div v-for="d in mine" :key="d.id" class="item">
                <div class="grow">
                  <b>{{ d.project }} · {{ live(d) ? "在线" : "离线" }}</b
                  ><br /><small
                    >{{ d.repo || d.sites.join(" / ") }} ·
                    {{ d.seen ? stamp(d.seen) : "等待连接" }}</small
                  >
                </div>
                <button @click="run(() => revoke(d.id))">解除绑定</button>
              </div>
              <div v-if="!local">
                <h3>第 1 步 · 连接本机 Agent</h3>
                <p>
                  测试使用本机 Codex 和
                  Chrome。允许浏览器访问本地网络，再在电脑上确认连接，随后在这里填写项目和站点。
                </p>
                <p v-if="setupError || pairingError" class="hint err">
                  {{ setupError || pairingError }}
                </p>
                <label v-if="terminal"
                  >输入 Runner 终端显示的一次性配对码<input
                    v-model="code"
                    autocomplete="off"
                /></label>
                <p v-if="connecting" class="hint">
                  等待授权，请查看浏览器或系统确认框…
                </p>
                <p>
                  <button
                    class="primary"
                    :disabled="busy || (terminal && !code.trim())"
                    @click="run(openRunner)"
                  >
                    {{
                      terminal
                        ? "确认配对"
                        : setupError
                          ? "重新检测"
                          : "连接本机 Agent"
                    }}
                  </button>
                </p>
                <details :open="!!setupError">
                  <summary>首次安装或启动 Runner</summary>
                  <p>
                    安装 Node.js 22.13+、Git 和
                    Chrome。首次在终端运行以下命令，保持窗口打开，再回到这里重试。
                  </p>
                  <pre style="white-space: pre-wrap; overflow-wrap: anywhere">
git clone https://github.com/MathewWang/CaseRelay.git
cd CaseRelay
npm ci
npm run connect -- {{ workspaceOrigin }}
npm start</pre>
                  <p>
                    已安装并配置过工作区时，只需在项目目录运行 npm start。PR
                    测试还需要登录 Codex 和 GitHub CLI。
                  </p>
                </details>
              </div>
              <template v-else
                ><small>已连接本机 Agent</small>
                <select
                  :value="local.id"
                  @change="
                    (event) =>
                      run(() =>
                        changeProject(
                          (event.target as HTMLSelectElement).value,
                        ),
                      )
                  "
                >
                  <option v-for="p in local.projects" :key="p.id" :value="p.id">
                    {{ p.name }}
                  </option>
                </select>
                <ProjectSetup
                  :key="local.id"
                  :editable="!attached"
                  @ready="canBind = $event"
                />
                <template v-if="canBind && (local.env.web || local.env.admin)">
                  <p>
                    工作区会保存项目名称、仓库、测试目标、步骤和文字报告。只同步新建的团队任务。每台
                    Runner 同时绑定一个项目，重新绑定会替换旧连接。
                  </p>
                  <label
                    ><input v-model="screens" type="checkbox" />共享截图（最多 3
                    张，保存 7 天）</label
                  >
                  <small
                    >截图可能包含业务数据。请确认团队成员均有权查看。</small
                  >
                  <p>
                    <button
                      class="primary"
                      :disabled="!local.env.web && !local.env.admin"
                      @click="run(bind)"
                    >
                      确认关联项目
                    </button>
                  </p></template
                ></template
              >
              <h3>团队设备</h3>
              <p v-for="d in board.devices" :key="d.id">
                {{ d.name }} · {{ d.project }} · {{ live(d) ? "在线" : "离线" }}
              </p>
            </template>
            <template v-else-if="drawer === 'task'">
              <label
                >执行项目<select v-model="selected">
                  <option v-for="d in mine" :key="d.id" :value="d.id">
                    {{ d.project }} ·
                    {{ live(d) ? "在线" : "离线，等待设备上线" }}
                  </option>
                </select></label
              >
              <div class="row">
                <label v-for="s in device?.sites" :key="s"
                  ><input type="checkbox" v-model="sites" :value="s" />{{
                    s === "admin" ? "运营后台" : "Web"
                  }}</label
                >
              </div>
              <div class="tabs">
                <button
                  :class="{ on: !blind }"
                  :disabled="!device?.repo"
                  @click="blind = false"
                >
                  <GitPullRequest :size="15" />PR 测试</button
                ><button :class="{ on: blind }" @click="blind = true">
                  盲测回归
                </button>
              </div>
              <template v-if="!blind"
                ><label
                  >{{ device?.repo
                  }}<input v-model="pr" placeholder="PR 编号" /></label
                ><button
                  v-if="local && attached === selected"
                  @click="run(readPR)"
                >
                  读取 PR
                </button>
                <button
                  class="item"
                  v-for="r in refs"
                  :key="r"
                  @click="pr = r.split(' ')[0]"
                >
                  {{ r }}
                </button></template
              >
              <p v-else class="hint">
                无需目标。对当前页面生成可见文字和刷新检查，不点击或提交表单。
              </p>
              <label
                >测试目标 · 可选<textarea
                  v-model="goal"
                  maxlength="180"
                  rows="3"
                />
              </label>
              <small
                >候选文字、选中的 PR 补丁及已配置的源码会交给个人
                Agent。执行前需本人确认，确认后失败最多尝试 3
                次。请使用可重复操作的测试数据。</small
              >
            </template>
            <template v-else-if="current"
              ><h2>{{ current.title }}</h2>
              <p>
                {{ current.name }} · {{ stamp(current.created) }} ·
                {{ labels[current.status] }}
              </p>
              <div class="hint">
                {{ current.progress || "已加入云端队列，等待本机领取。" }}
              </div>
              <p>{{ current.goal }}</p>
              <p>{{ current.report?.summary }}</p>
              <p v-for="c in current.report?.changes" :key="c.number">
                #{{ c.number }} {{ c.title }} · {{ c.sha.slice(0, 8) }} ·
                部署版本未核实
              </p>
              <p v-for="c in current.report?.pending" :key="c.name">
                {{ c.name }} · 待补充 · {{ c.needs }}
              </p>
              <div
                class="item"
                v-for="(c, i) in current.report?.cases"
                :key="i"
              >
                <b class="grow">{{ c.name }}</b>{{
                  labels[c.status] || c.status
                }}
                · {{ c.attempts }} 次
                {{ c.reason }}
              </div>
              <p v-for="(s, i) in current.report?.steps" :key="i">
                {{ i + 1 }}. {{ s }}
              </p>
              <p v-if="current.report?.analysis">
                {{ current.report.analysis }}
              </p>
              <p v-if="current.report?.error" class="hint err">
                {{ current.report.error }}
              </p>
              <template v-for="i in current.report?.images" :key="i"
                ><button v-if="!images[i]" @click="run(() => image(i))">
                  查看截图 {{ i + 1 }}</button
                ><img v-else :src="images[i]" alt="测试步骤截图"
              /></template>
              <small v-if="current.report?.imageError"
                >部分截图未能上传，请在本机查看。</small
              >
            </template>
          </div>
          <footer class="row" :inert="busy">
            <button
              v-if="drawer === 'task'"
              class="primary"
              @click="run(create)"
            >
              生成测试用例
            </button>
            <template v-if="drawer === 'detail' && current"
              ><button @click="run(refresh)">刷新结果</button>
              <template v-if="current.owner === board.user"
                ><button
                  v-if="
                    ['queued', 'planning', 'review'].includes(current.status)
                  "
                  @click="run(() => decide('cancel'))"
                >
                  取消任务</button
                ><button
                  v-if="current.status === 'review'"
                  class="primary"
                  @click="run(() => decide('approve'))"
                >
                  本人确认并执行
                </button></template
              ></template
            >
          </footer>
        </div>
      </div>
    </template>
    <button id="toast" v-if="error" @click="error = ''">{{ error }} ×</button>
  </div>
</template>
<style scoped>
.word {
  font: bold 22px Arial;
  color: #2a2354;
  display: flex;
  gap: 10px;
  align-items: center;
}
.word svg,
.card svg,
.emptyTeam > svg {
  color: var(--p);
}
.signin {
  max-width: 440px;
  margin: 12vh auto;
  padding: 36px;
  background: white;
  border: 1px solid var(--l);
  border-radius: 20px;
  box-shadow: 0 18px 65px #3225750b;
}
.signin h1 {
  margin: 28px 0 8px;
}
.signin label,
.signin input,
.signin button {
  display: block;
  width: 100%;
  margin: 12px 0;
}
.signin p,
.emptyTeam p {
  color: var(--m);
  margin-bottom: 24px;
}
.signin button {
  margin: 23px 0;
}
.emptyTeam {
  text-align: center;
  padding: 54px 15px;
}
.emptyTeam h2 {
  margin: 12px 0;
}
.tag {
  background: #f2efff;
  color: var(--p);
}
.passed {
  color: #087457;
  background: #e9faf6;
}
.failed,
.blocked {
  color: #b62a49;
  background: #feecef;
}
.body img {
  max-width: 100%;
}
.body button.item {
  width: 100%;
  text-align: left;
}
</style>
