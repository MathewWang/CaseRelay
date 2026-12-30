<script setup lang="ts">
import { nextTick, computed, ref, onMounted, onUnmounted, watch } from "vue";
import {
  Layers,
  Cloud,
  Monitor,
  Plus,
  LogOut,
  RefreshCw,
  ChevronRight,
  Check,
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
import { usePullDays, type Pull } from "./pr-days";
import RoutineShelf from "./RoutineShelf.vue";
import FollowUp from "./FollowUp.vue";
import RoutineManager from "./RoutineManager.vue";
import BatchReview from "./BatchReview.vue";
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
const drawer = ref<"" | "bind" | "task" | "detail" | "batch" | "routines">("");
const current = ref<Task>(),
  images = ref<Record<number, string>>({});
const selected = ref(""),
  screens = ref(false),
  pr = ref(""),
  goal = ref(""),
  blind = ref(false),
  sites = ref<string[]>([]);
const {
  date,
  by,
  days,
  chosen,
  chosenDay,
  refs,
  toggleDay,
  clearDay,
  reset,
  windowForQuery,
} = usePullDays();
const reviewable = computed(() =>
  board.value.tasks.filter(
    (t) =>
      t.owner === board.value.user &&
      t.status === "review" &&
      t.batch === batch.value,
  ),
);
const batch = ref(""),
  sending = ref("");
const selectedNumbers = computed(() => new Set(chosen.value));
const requestId = ref<{ key: string; nonce: string; created: number }>();
function choose(item: Pull, day: string) {
  if (chosenDay.value !== day) {
    clearDay();
    pr.value = "#" + item.number;
    return;
  }
  chosen.value = selectedNumbers.value.has(item.number)
    ? chosen.value.filter((n) => n !== item.number)
    : [...chosen.value, item.number];
  if (!chosen.value.length) clearDay();
}
async function filterBatch(id: string) {
  batch.value = id;
  drawer.value = "";
  await refresh();
}
const selectedPR = computed(() => "#" + pr.value.trim().replace(/^#/, ""));
const targets = computed(() =>
  mine.value.flatMap((d) =>
    (d.projects || [d]).map((p) => ({
      ...d,
      ...p,
      key: d.id + "/" + (p.projectId || ""),
    })),
  ),
);
const device = computed(() =>
  targets.value.find((t) => t.key === selected.value),
);
const linked = computed(() => !!local.value?.linked?.includes(local.value.id));
const limit = ref(2),
  creating = ref(false),
  newName = ref("");
watch(local, (p) => {
  if (p) {
    limit.value = p.limit || 2;
    screens.value = false;
  }
});
function projectStatus(d: Device, projectId?: string) {
  const tasks = board.value.tasks.filter(
    (t) => t.device === d.id && (t.projectId || d.projectId) === projectId,
  );
  const pending = tasks.filter((t) =>
    ["queued", "approved"].includes(t.status),
  ).length;
  const current = tasks.find((t) => ["planning", "running"].includes(t.status));
  return (
    [current ? labels[current.status] : "", pending ? pending + " 项排队" : ""]
      .filter(Boolean)
      .join(" · ") ||
    (tasks.some((t) => t.status === "review") ? "待确认" : "空闲")
  );
}
async function addProject() {
  if (!newName.value.trim()) throw Error("请填写项目名称");
  local.value = await localCall<Project>("team/create", {
    name: newName.value.trim(),
  });
  localStorage.setItem("relayProject", local.value.id);
  newName.value = "";
  creating.value = false;
}
async function setLimit() {
  await localCall("team/limit", { device: attached.value, limit: limit.value });
  local.value!.limit = limit.value;
  await refresh();
}

const labels: Record<string, string> = {
  queued: "等待设备",
  planning: "生成中",
  review: "待确认",
  approved: "等待执行",
  running: "执行中",
  passed: "已通过",
  failed: "有失败",
  completed: "已完成",
  partial: "待补充",
  cancelled: "已取消",
  blocked: "已阻塞",
};
const intervention = computed(() =>
  board.value.tasks.filter(
    (t) =>
      t.owner === board.value.user &&
      !t.parentId &&
      (t.remaining || t.status === "blocked"),
  ),
);
const ongoing = ["queued", "planning", "approved", "running"];
const stats = computed(() => [
  board.value.tasks.length,
  board.value.tasks.filter((t) => ongoing.includes(t.status)).length,
  board.value.tasks.filter((t) => t.status === "review").length,
  board.value.tasks.filter(
    (t) => t.hasIssues || ["blocked", "failed"].includes(t.status),
  ).length,
]);
const live = (d: Device) => Date.now() - d.seen < 100000;
watch(selected, () => {
  const d = device.value;
  sites.value = d?.sites.slice() || [];
  pr.value = "";
  blind.value = !d?.repo;
  reset();
  prMessage.value = "";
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
  const filter = batch.value;
  const next = await team<Board>("list", { batch: filter });
  if (filter !== batch.value) return;
  board.value = next;
  if (!device.value)
    selected.value =
      targets.value.find(
        (t) => t.id === attached.value && t.projectId === local.value?.id,
      )?.key ||
      targets.value[0]?.key ||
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
  const existing = attached.value;
  if (existing && !mine.value.some((d) => d.id === existing))
    throw Error("本机已关联其他账号，请先断开原连接");
  const result = existing
    ? null
    : await team<{ token: string; device: Device }>("register", {
        project: p.name,
        repo: p.env.repo,
        sites: keys,
        projectId: p.id,
      });
  const id = result?.device.id || existing;
  try {
    await localCall("team/connect", {
      projectId: p.id,
      device: id,
      token: result?.token,
      images: screens.value,
      limit: limit.value,
    });
  } catch (e) {
    if (result) await team("revoke", { device: id });
    throw e;
  }
  attached.value = id;
  await changeProject(p.id);
  await refresh();
  selected.value = id + "/" + p.id;
  drawer.value = "";
}
async function revoke(id: string) {
  if (!confirm("解除这台设备的全部项目关联？未执行任务需要重新创建。")) return;
  await team("revoke", { device: id });
  if (id === attached.value) {
    attached.value = "";
    await wake();
    local.value = undefined;
  }
  await refresh();
}
function openTask() {
  if (!mine.value.length) {
    drawer.value = "bind";
    return;
  }
  pr.value = "";
  date.value = "";
  requestId.value = undefined;
  goal.value = "";
  reset();
  prMessage.value = "";
  sites.value = device.value?.sites.slice() || [];
  blind.value = !device.value?.repo;
  drawer.value = "task";
}
async function triggerRoutine(id: string, refresh: boolean) {
  await routineCreated(await team<Task>("triggerRoutine", { id, refresh }));
}
async function replay(id: string) {
  await routineCreated(await team<Task>("replay", { id }));
}
async function routineCreated(t: Task) {
  batch.value = "";
  await show(t);
  await wake();
}
async function revise(t: Task) {
  if (t.routineId) {
    drawer.value = "routines";
    return;
  }
  const match = targets.value.find(
    (p) => p.id === t.device && (!t.projectId || p.projectId === t.projectId),
  );
  if (!match) throw Error("原设备已解除关联，请在新建任务中选择可用项目");
  selected.value = match.key;
  await nextTick();
  openTask();
  sites.value = t.sites.filter((s) => match.sites.includes(s));
  pr.value = t.pr ? String(t.pr) : "";
  blind.value = !t.pr;
  goal.value = t.goal;
}
function progressText(t: Task) {
  if (t.parentId && ["partial", "blocked", "cancelled"].includes(t.status))
    return (t.progress || "补测未完成") + "。请返回原任务补充条件或跳过。";
  if (t.status === "partial")
    return t.progress?.includes("待补充")
      ? t.progress
      : "已有用例已通过，请逐项补测或跳过。";
  const validation = t.report?.pending?.find((p) => p.name === "检查执行步骤");
  if (t.status === "blocked" && validation)
    return (
      "方案未通过步骤校验，尚未执行。" +
      validation.needs +
      "。可调整目标后重新生成。"
    );
  return t.progress || "已加入云端队列，等待本机领取。";
}
async function create() {
  if (!sites.value.length) throw Error("请至少选择一个站点");
  if (!blind.value && chosen.value.length) {
    const numbers = [...chosen.value].sort((a, b) => b - a);
    const data = {
      device: device.value!.id,
      projectId: device.value!.projectId,
      sites: sites.value,
      goal: goal.value,
      day: chosenDay.value,
      by: by.value,
      total: numbers.length,
    };
    const key = JSON.stringify([numbers, data]);
    if (requestId.value?.key !== key)
      requestId.value = {
        key,
        nonce: crypto.randomUUID(),
        created: Date.now(),
      };
    const { nonce, created } = requestId.value;
    let id = "";
    try {
      for (let offset = 0; offset < numbers.length; offset += 50) {
        sending.value = `正在提交 ${offset + 1}–${Math.min(offset + 50, numbers.length)} / ${numbers.length}`;
        const result = await team<{ batch: string }>("createDay", {
          ...data,
          nonce,
          created,
          offset,
          numbers: numbers.slice(offset, offset + 50),
        });
        id = result.batch;
      }
    } catch (e) {
      throw Error(
        (e as Error).message +
          "。保持选择不变并重试，已提交的任务不会重复创建。",
      );
    } finally {
      sending.value = "";
    }
    requestId.value = undefined;
    await wake();
    await filterBatch(id);
    return;
  }
  const number = blind.value ? 0 : Number(pr.value.replace(/^#/, ""));
  if (!blind.value && (!Number.isSafeInteger(number) || number < 1))
    throw Error("请输入 PR 编号或选择盲测回归");
  const task = await team<Task>("create", {
    device: device.value!.id,
    projectId: device.value!.projectId,
    pr: number,
    goal: goal.value,
    sites: sites.value,
  });
  await wake();
  batch.value = "";
  await show(task);
}
async function openRelated(id: string) {
  await show(await team<Task>("detail", { id }));
}
async function resolvePending(action: string, index: number, note: string) {
  const t = await team<Task>(action, { id: current.value!.id, index, note });
  await show(t);
  if (action === "supplement") await wake();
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
const prMessage = ref("");
const canReadPR = computed(
  () =>
    !!local.value && !!attached.value && attached.value === device.value?.id,
);
async function readPR() {
  const target = device.value;
  if (!target) return;
  prMessage.value = "";
  reset();
  try {
    if (!local.value) {
      await openRunner();
      if (terminal.value) return;
      if (setupError.value) throw Error(setupError.value);
    }
    if (!canReadPR.value)
      throw Error(
        "执行项目在另一台设备上。请在该设备上读取 PR，或直接输入编号。",
      );
    const fetchRefs = () =>
      localCall<Pull[]>("github", {
        ...windowForQuery(),
        projectId: target.projectId || local.value?.id,
      });
    let list;
    try {
      list = await fetchRefs();
    } catch (e) {
      if (local.value) throw e;
      // A runner restart can invalidate the session while the drawer is open.
      await openRunner();
      if (terminal.value) return;
      if (!canReadPR.value)
        throw Error(setupError.value || "请在项目绑定的电脑上读取 PR。");
      list = await fetchRefs();
    }
    if (selected.value !== target.key) return;
    if (list.some((p) => !p.at))
      throw Error("请更新并重启本机 Runner，当前版本不支持按日期读取。");
    refs.value = list;
    if (!list.length)
      prMessage.value = "所选日期没有 PR，请更换日期或直接输入编号。";
  } catch (e) {
    prMessage.value = (e as Error).message;
  }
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
          <h1>{{ batch ? "批次回归" : "团队测试任务" }}</h1>
          <div class="row">
            <button title="刷新" @click="run(refresh)">
              <RefreshCw :size="16" /></button
            ><button @click="drawer = 'routines'">固定任务</button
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
        <RoutineShelf
          v-if="!batch && board.routines?.length"
          :items="board.routines"
          :tasks="board.tasks"
          :labels="labels"
          :busy="busy"
          @trigger="(id, refresh) => run(() => triggerRoutine(id, refresh))"
          @show="(t) => run(() => show(t))"
          @manage="drawer = 'routines'"
        />
        <div
          v-if="intervention.length"
          class="hint row between"
          style="flex-wrap: wrap"
        >
          <b>需要你处理 · {{ intervention.length }} 个任务</b>
          <select
            aria-label="查看待处理任务"
            value=""
            @change="
              (event) => {
                const el = event.target as HTMLSelectElement;
                const id = el.value;
                el.value = '';
                if (id) run(() => openRelated(id));
              }
            "
          >
            <option value="">选择任务查看缺少的条件</option>
            <option v-for="t in intervention" :key="t.id" :value="t.id">
              {{ t.title }} · {{ stamp(t.created) }}
            </option>
          </select>
          <button @click="run(() => openRelated(intervention[0].id))">
            去处理
          </button>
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
          <div class="row bar between" style="flex-wrap: wrap">
            <template v-if="batch"
              ><b
                >{{ board.tasks[0]?.day }} · 回归批次 ·
                {{ board.tasks.length }} 个 PR</b
              ><button
                v-if="reviewable.length"
                class="primary"
                @click="drawer = 'batch'"
              >
                批量审阅（{{ reviewable.length }}）</button
              ><button @click="run(() => filterBatch(''))">
                返回全部任务
              </button></template
            ><template v-else
              ><b>最近 100 条任务</b><small>团队可见</small></template
            >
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
                    <strong>{{ t.title }}</strong><button
                      v-if="t.batch && !batch"
                      class="batch-link"
                      @click.stop="run(() => filterBatch(t.batch!))"
                    >
                      查看同批 {{ t.total }} 个 PR</button
                    ><small>{{ t.progress || t.sites.join(" / ") }}</small>
                  </td>
                  <td>
                    <span class="tag" :class="t.status">{{
                      t.parentId && t.status === "partial"
                        ? "返回原任务处理"
                        : labels[t.status]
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
                    : drawer === "batch"
                      ? "批量审阅"
                      : drawer === "routines"
                        ? "固定任务"
                        : "任务详情"
              }}
            </h2>
            <button class="ghost" @click="drawer = ''"><X :size="18" /></button>
          </div>
          <RoutineManager
            v-if="drawer === 'routines'"
            :targets="targets"
            :initial="selected"
            @changed="run(refresh)"
            @created="(t) => run(() => routineCreated(t))"
            @bind="drawer = 'bind'"
          />
          <BatchReview
            v-else-if="drawer === 'batch'"
            :tasks="reviewable"
            @close="drawer = ''"
            @done="
              drawer = '';
              run(refresh);
            "
          />
          <template v-else
            ><div class="body" :inert="busy">
              <template v-if="drawer === 'bind'">
                <h3 v-if="mine.length">我的设备</h3>
                <div v-for="d in mine" :key="d.id" class="item">
                  <div class="grow">
                    <b
                      >{{
                        d.id === attached
                          ? "这台电脑"
                          : d.name + " 的设备 · " + d.id.slice(0, 6)
                      }}
                      · {{ live(d) ? "在线" : "离线" }}</b
                    >
                    <p>
                      {{ (d.projects || [d]).length }} 个项目 ·
                      {{
                        live(d)
                          ? (d.used || 0) +
                            " / " +
                            (d.limit || 1) +
                            " 并发使用中"
                          : "等待设备上线"
                      }}
                    </p>
                    <p
                      v-for="t in targets.filter((t) => t.id === d.id)"
                      :key="t.key"
                      class="row"
                    >
                      <span class="grow">{{ t.project }}</span><small>{{
                        projectStatus(d, t.projectId)
                      }}</small>
                    </p>
                  </div>
                  <button @click="run(() => revoke(d.id))">解除设备</button>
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
                  ><h3>本机 Agent 已连接</h3>
                  <label
                    >并发任务数
                    <div class="row">
                      <select v-model.number="limit">
                        <option v-for="n in 4" :key="n" :value="n">
                          {{ n }} 个任务{{ n === 2 ? "（默认）" : "" }}
                        </option>
                      </select>
                      <button
                        v-if="attached"
                        :disabled="limit === local.limit"
                        @click="run(setLimit)"
                      >
                        保存并发设置
                      </button>
                    </div></label
                  >
                  <small
                    >不同项目可并行，同一项目依次执行。调低上限不会中断已开始的任务。</small
                  >
                  <h3 class="row">
                    <span class="grow">本机项目</span
                    ><button @click="creating = !creating">
                      {{ creating ? "取消" : "新建项目" }}
                    </button>
                  </h3>
                  <form v-if="creating" @submit.prevent="run(addProject)">
                    <label
                      >新项目名称<input
                        v-model="newName"
                        required
                        maxlength="48"
                        placeholder="例如，运营后台" /></label
                    ><button class="primary">创建并配置</button>
                  </form>
                  <template v-else>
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
                      <option
                        v-for="p in local.projects"
                        :key="p.id"
                        :value="p.id"
                      >
                        {{ p.name }}
                      </option>
                    </select>
                    <ProjectSetup
                      :key="local.id"
                      :editable="!linked"
                      @ready="canBind = $event"
                    />
                    <p v-if="linked" class="hint">
                      已关联 · 可在「新建任务」中选择此项目。
                    </p>
                    <template
                      v-else-if="canBind && (local.env.web || local.env.admin)"
                    >
                      <p>
                        工作区会保存项目名称、仓库、测试目标、步骤和文字报告。只同步新建的团队任务。添加项目会保留已有项目，登录会话和截图共享设置按项目隔离。
                      </p>
                      <label
                        ><input
                          v-model="screens"
                          type="checkbox"
                        />共享截图（最多 3 张，保存 7 天）</label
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
                </template>
                <h3>团队设备</h3>
                <p v-for="d in board.devices" :key="d.id">
                  {{ d.name }} · {{ (d.projects || [d]).length }} 个项目 ·
                  {{ live(d) ? "在线" : "离线" }}
                </p>
              </template>
              <template v-else-if="drawer === 'task'">
                <label
                  >执行项目<select v-model="selected">
                    <option v-for="d in targets" :key="d.key" :value="d.key">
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
                    }}<input
                      v-model="pr"
                      @input="clearDay"
                      placeholder="PR 编号"
                  /></label>
                  <div class="date-tools">
                    <select v-model="by" aria-label="日期类型">
                      <option value="merged">按合并日期</option>
                      <option value="created">按创建日期</option>
                    </select>
                    <input type="date" aria-label="选择日期" v-model="date" />
                    <button v-if="date" @click="date = ''">最近 7 天</button>
                  </div>
                  <small
                    >北京时间 · {{ date || "最近 7 天" }} ·
                    {{
                      by === "merged" ? "仅已合并 PR" : "包含未合并 PR"
                    }}</small
                  >
                  <label v-if="terminal"
                    >输入 Runner 终端显示的一次性配对码<input
                      v-model="code"
                      autocomplete="off"
                  /></label>
                  <button
                    :disabled="busy || (terminal && !code.trim())"
                    @click="run(readPR)"
                  >
                    {{ terminal ? "确认并读取 PR" : "读取 PR" }}
                  </button>
                  <p v-if="connecting" class="hint">
                    请在电脑上确认连接，授权后会自动读取 PR。
                  </p>
                  <p v-else-if="prMessage" class="hint" role="status">
                    {{ prMessage }}
                  </p>
                  <small v-else-if="!local && !terminal"
                    >读取列表需要连接本机 Agent。点击「读取
                    PR」即可授权，或直接填写编号。</small
                  >
                  <small v-else-if="local && !canReadPR"
                    >请在项目绑定的电脑上读取列表，或直接填写编号。</small
                  >
                  <div
                    v-if="days.length"
                    class="pr-list"
                    role="group"
                    aria-label="按日期选择 PR"
                  >
                    <div v-for="group in days" :key="group.day">
                      <div class="day-head">
                        <b>{{ group.day }}</b><small
                          >{{ group.items.length }} 个 PR</small
                        >
                        <button
                          @click="
                            pr = '';
                            toggleDay(group.day, group.items);
                          "
                        >
                          {{
                            chosenDay === group.day &&
                            chosen.length === group.items.length
                              ? "取消全选"
                              : "全选当天"
                          }}
                        </button>
                      </div>
                      <button
                        v-for="item in group.items"
                        :key="item.number"
                        class="pr-option"
                        :aria-pressed="
                          selectedNumbers.has(item.number) ||
                          selectedPR === '#' + item.number
                        "
                        @click="choose(item, group.day)"
                      >
                        <span class="pr-number">#{{ item.number }}</span>
                        <span class="pr-title">{{ item.title }}</span>
                        <Check
                          v-if="
                            selectedNumbers.has(item.number) ||
                            selectedPR === '#' + item.number
                          "
                          :size="16"
                          aria-hidden="true"
                        />
                      </button>
                    </div>
                  </div>
                  <div v-if="chosen.length" class="hint">
                    <b>{{ chosenDay }} · 已选 {{ chosen.length }} 个 PR</b>
                    <p>
                      每个 PR
                      单独生成方案并消耗本机模型额度，按项目排队。点击已选行可排除该
                      PR，执行前需本人确认。
                    </p>
                    <button @click="clearDay">清空选择</button>
                  </div>
                </template>
                <p v-else class="hint">
                  每站 1 条用例，检查主要文字及刷新后可见性，不点击或提交表单。
                </p>
                <label
                  >测试目标 · 可选<textarea
                    v-model="goal"
                    maxlength="180"
                    rows="3"
                  />
                </label>
                <small
                  ><span v-if="!blind"
                    >仅 P0 / P1，{{
                      chosen.length ? "批量每个 PR 最多 1 条" : "最多 2 条"
                    }}。</span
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
                  {{ progressText(current) }}
                </div>
                <p v-if="current.sourceId">复用原用例 · 保留原测试范围</p>
                <p v-else-if="current.refresh">
                  手动刷新用例 · 生成可执行方案后更新固定任务
                </p>
                <p>{{ current.goal }}</p>
                <p>{{ current.report?.summary }}</p>
                <p v-for="c in current.report?.changes" :key="c.number">
                  #{{ c.number }} {{ c.title }} · {{ c.sha.slice(0, 8) }} ·
                  部署版本未核实
                </p>
                <FollowUp
                  :key="current.id"
                  :task="current"
                  :owner="current.owner === board.user"
                  @open="(id) => run(() => openRelated(id))"
                  @resolve="
                    (action, index, note) =>
                      run(() => resolvePending(action, index, note))
                  "
                />
                <h3 v-if="current.status === 'review'">
                  可执行步骤（{{ current.report?.steps?.length }}）
                </h3>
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
                {{
                  sending ||
                  (!blind && chosen.length
                    ? "为 " + chosen.length + " 个 PR 生成用例"
                    : "生成测试用例")
                }}
              </button>
              <template v-if="drawer === 'detail' && current"
                ><button
                  v-if="
                    ![
                      'completed',
                      'partial',
                      'passed',
                      'failed',
                      'cancelled',
                      'blocked',
                    ].includes(current.status)
                  "
                  @click="run(refresh)"
                >
                  刷新结果
                </button>
                <template v-if="current.owner === board.user"
                  ><button
                    v-if="
                      !current.parentId &&
                      [
                        'completed',
                        'partial',
                        'passed',
                        'failed',
                        'blocked',
                        'cancelled',
                      ].includes(current.status) &&
                      current.report?.steps?.length
                    "
                    class="primary"
                    @click="run(() => replay(current!.id))"
                  >
                    重跑原用例</button
                  ><button
                    v-if="
                      !current.parentId &&
                      [
                        'completed',
                        'partial',
                        'passed',
                        'failed',
                        'blocked',
                        'cancelled',
                      ].includes(current.status)
                    "
                    @click="run(() => revise(current!))"
                  >
                    {{
                      current.routineId ? "管理固定任务" : "调整并重新生成"
                    }}</button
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
            </footer></template
          >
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
.date-tools,
.day-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.date-tools {
  margin: 12px 0 4px;
}
.body .date-tools input[type="date"] {
  width: auto;
  min-width: 0;
  margin: 0;
}
.day-head {
  position: sticky;
  top: 0;
  z-index: 1;
  background: #f6f7fc;
  padding: 8px 12px;
  border-bottom: 1px solid var(--l);
}
.day-head button,
.batch-link {
  margin-left: auto;
  padding: 4px 8px;
  font-size: 12px;
  color: var(--p);
}
.batch-link {
  margin: 3px 0;
}
.pr-list {
  margin-top: 10px;
  max-height: min(42vh, 360px);
  overflow-y: auto;
  border: 1px solid var(--l);
  border-radius: 10px;
}
.pr-option {
  width: 100%;
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr) 16px;
  align-items: start;
  text-align: left;
  padding: 11px 12px;
  border: 0;
  border-radius: 0;
  font-weight: 400;
}
.pr-option + .pr-option {
  border-top: 1px solid var(--l);
}
.pr-number {
  color: #5740c9;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.pr-title {
  white-space: normal;
  overflow-wrap: anywhere;
}
.pr-option[aria-pressed="true"] {
  background: #f1eeff;
  box-shadow: inset 3px 0 var(--p);
}
.pr-option svg {
  color: var(--p);
  margin-top: 3px;
}
.pr-option:focus-visible {
  outline: 2px solid var(--p);
  outline-offset: -2px;
}
@media (max-width: 480px) {
  .pr-option {
    grid-template-columns: minmax(0, 1fr) 16px;
    row-gap: 3px;
  }
  .pr-title {
    grid-row: 2;
    grid-column: 1/-1;
  }
}
</style>
