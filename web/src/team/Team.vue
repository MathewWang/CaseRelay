<script setup lang="ts">
import MobilePrompt from "./MobilePrompt.vue";
import { mobileSites, platformName, promptDevice, isMobile } from "./mobile";
import { confirmAction } from "../shared/confirmation";
import { nextTick, computed, ref, onMounted, onUnmounted, watch } from "vue";
import {
  Info,
  MessageSquare,
  Layers,
  Pin,
  LogOut,
  Check,
  Users,
  GitPullRequest,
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
  type Routine,
  type Scenario,
  type CaseStep,
  type Device,
  type Task,
} from "./client";
import { usePullDays, type Pull } from "./pr-days";
import { catalog, projectKey, type ProjectOption } from "./projects";
import TestData from "../shared/TestData.vue";
import Dashboard from "./Dashboard.vue";
import AgentChat from "./AgentChat.vue";
import FollowUp from "./FollowUp.vue";
import RoutineManager from "./RoutineManager.vue";
import CaseLibrary from "./CaseLibrary.vue";
import PlanEditor from "./PlanEditor.vue";
import BatchReview from "./BatchReview.vue";
import AgentSwitcher from "./AgentSwitcher.vue";
import DeviceRecovery from "./DeviceRecovery.vue";
import ProjectSetup from "./ProjectSetup.vue";
import { runner, redeem } from "../connection";
import type { Project } from "./client";
import { state } from "./execution";
import { stamp } from "../workspace";
const user = ref(""),
  password = ref(""),
  error = ref(""),
  ready = ref(false),
  busy = ref(false);
const board = ref<Board>({ name: "", user: "", devices: [], tasks: [] });
const activity = computed(() => [
  ...(board.value.routinePlans || []),
  ...(board.value.routineRuns || []),
  ...board.value.tasks,
]);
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
  dataPlan = ref(""),
  prDataPlan = ref(""),
  custom = ref(false),
  regression = ref(false),
  presetId = ref(""),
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
const info = ref(false);
const libraryId = ref("");
const edited = ref<CaseStep[]>();
const startingBatch = ref(false);
const startable = computed(() =>
  board.value.tasks.filter(
    (t) =>
      t.owner === board.value.user &&
      t.status === "confirmed" &&
      t.batch === batch.value,
  ),
);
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
const projects = ref<ProjectOption[]>([]);
const allTargets = computed(() =>
  mine.value.flatMap((d) =>
    (d.projects || [d]).map((p) => ({
      ...d,
      ...p,
      key: projectKey(d.id, p.projectId),
    })),
  ),
);
const targets = computed(() =>
  allTargets.value.filter((t) => t.key === selected.value),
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
  if (projectKey(d.id, projectId) !== selected.value) return "已关联";
  const tasks = activity.value.filter(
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
  queued: "生成中",
  planning: "生成中",
  review: "待确认",
  confirmed: "待执行",
  archived: "已存档",
  approved: "测试中",
  running: "测试中",
  passed: "已通过",
  failed: "有失败",
  skipped: "已跳过",
  completed: "已通过",
  partial: "部分完成",
  cancelled: "已取消",
  blocked: "已阻塞",
};
const ongoing = ["queued", "planning", "approved", "running"];
const newRoutine = ref(false);
function manageRoutines(create = false) {
  newRoutine.value = create;
  drawer.value = "routines";
}
const live = (d: Device) => Date.now() - d.seen < 100000;
watch(selected, () => {
  const d = device.value;
  sites.value = d?.sites.slice() || [];
  pr.value = "";
  regression.value = !d?.repo;
  custom.value = false;
  presetId.value = "";
  dataPlan.value = prDataPlan.value = "";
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
let loadVersion = 0;
async function refresh(scope = selected.value) {
  const version = ++loadVersion;
  const filter = batch.value;
  let next = await team<Board>("list", { batch: filter, scope });
  if (version !== loadVersion || filter !== batch.value) return;
  const storage = "caseRelay.scope." + next.user;
  const options = catalog(next);
  const preferred = [
    scope,
    localStorage.getItem(storage),
    projectKey(attached.value, local.value?.id),
    ...options
      .filter((p) =>
        next.devices.some(
          (d) => d.owner === next.user && p.key.startsWith(d.id + "/"),
        ),
      )
      .map((p) => p.key),
  ];
  const key =
    preferred.find((k) => options.some((p) => p.key === k)) ||
    options[0]?.key ||
    "";
  if (key !== scope) {
    next = await team<Board>("list", { batch: filter, scope: key });
    if (version !== loadVersion || filter !== batch.value) return;
  }
  projects.value = options;
  selected.value = key;
  if (key) localStorage.setItem(storage, key);
  board.value = next;
  const id = current.value?.id;
  if (drawer.value === "detail" && id) {
    const detail = await team<Task>("detail", { id });
    if (id === current.value?.id) {
      if (current.value?.instruction !== detail.instruction)
        edited.value = undefined;
      current.value = detail;
    }
  }
}
async function switchProject(key: string) {
  const old = batch.value;
  batch.value = "";
  try {
    await refresh(key);
  } catch (e) {
    batch.value = old;
    throw e;
  }
}
const switchingAgent = ref(false);
const onboarding = ref(false);
const managing = ref(false);
const targetLocal = computed(() => device.value?.projectId || "default");
const ownRunner = computed(() =>
  mine.value.some((d) => d.id === attached.value),
);
const settingsReady = computed(
  () =>
    !!device.value &&
    attached.value === device.value.id &&
    local.value?.id === targetLocal.value &&
    linked.value,
);
async function openSettings() {
  if (!device.value) return;
  managing.value = true;
  drawer.value = "bind";
  if (local.value && attached.value === device.value.id)
    await changeProject(targetLocal.value);
}

watch(drawer, (v) => {
  if (v !== "bind") {
    managing.value = false;
    onboarding.value = false;
    creating.value = false;
    newName.value = "";
  }
});
function startProject() {
  onboarding.value = true;
  creating.value = true;
  drawer.value = "bind";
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
  await changeProject(
    managing.value
      ? targetLocal.value
      : localStorage.getItem("relayProject") || "default",
  );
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
    const active =
      activity.value.some((t) => ongoing.includes(t.status) || !!t.followUp) ||
      (drawer.value === "detail" &&
        !!current.value &&
        (ongoing.includes(current.value.status) ||
          current.value.report?.pending?.some((i) => i.active)));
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
async function restored(d: Device, id?: string) {
  if (!id) return refresh();
  attached.value = d.id;
  await changeProject(id);
  await switchProject(projectKey(d.id, id));
  await openSettings();
}
async function bind() {
  const p = local.value!;
  const keys = [
    ...(["web", "admin"] as const).filter((k) => p.env[k]),
    ...mobileSites.filter((k) => p.mobile?.[k]),
  ];
  if (!keys.length) throw Error("请先在项目设置中配置网站或 App");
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
  await switchProject(projectKey(id, p.id));
  drawer.value = "";
}
const revokedHere = ref("");
async function revoke(d: Device) {
  const here = d.id === attached.value;
  const projects = (d.projects || [d]).map((p) => p.project);
  const title =
    (here ? "这台电脑" : d.name + " 的设备") + " · " + d.id.slice(0, 6);
  const accepted = await confirmAction({
    title: "解除设备关联？",
    subject: title + " · " + projects.length + " 个项目",
    items: projects,
    message:
      "解除后，这台设备将断开以上所有项目。历史报告会保留，未执行的任务需要重新创建。" +
      (d.backupAt ? "此设备的云端配置备份将被删除。" : ""),
    hint:
      d.used && live(d)
        ? "设备正在执行任务，解除后可能无法回传结果。建议等任务结束后再操作。"
        : "只想换 Agent？请取消，在项目关联电脑的「执行设备 → 本机 Agent」中切换。",
    action: "确认解除",
  });
  if (!accepted) return;
  await run(async () => {
    await team("revoke", { device: d.id });
    if (d.id === attached.value) {
      revokedHere.value = d.id;
      attached.value = "";
      await wake();
      local.value = undefined;
      setupError.value = pairingError.value = "";
    }
    await refresh();
  });
}
async function connectDevice() {
  await openRunner();
  if (!local.value || managing.value || !revokedHere.value) return;
  if (attached.value === revokedHere.value) {
    local.value = undefined;
    attached.value = "";
    setupError.value = "本机仍在同步解除状态，请稍后重新检测。";
    return;
  }
  revokedHere.value = "";
  if (!attached.value && !creating.value) onboarding.value = true;
}
function openTask() {
  if (!device.value) {
    drawer.value = "bind";
    return;
  }
  pr.value = "";
  date.value = "";
  requestId.value = undefined;
  goal.value = "";
  dataPlan.value = prDataPlan.value = "";
  custom.value = false;
  reset();
  prMessage.value = "";
  sites.value = device.value?.sites.slice() || [];
  regression.value = !device.value?.repo;
  drawer.value = "task";
}
const pinned = computed(() =>
  board.value.routines?.find(
    (r) => r.originId === current.value?.id && r.originId,
  ),
);
async function pinTask(task: Task) {
  const item = await team<Routine>("pinRoutine", { id: task.id });
  board.value.routines = [
    item,
    ...(board.value.routines || []).filter((r) => r.id !== item.id),
  ];
  await refresh();
}
async function analyzeScenario(r: Routine, note: string, image: string) {
  if (!local.value) await openRunner();
  if (!local.value || terminal.value || setupError.value)
    throw Error(setupError.value || "请在执行设备中完成本机授权后再试");
  if (attached.value !== r.device)
    throw Error("请在固定任务绑定的电脑上提取场景");
  return localCall<Scenario>("feedback", {
    projectId: r.projectId || "default",
    note,
    image,
  });
}
async function triggerRoutine(action: string, id: string) {
  if (action === "cases") {
    libraryId.value = id;
    return;
  }
  if (action === "detail") return openRelated(id);
  const t =
    action === "startRoutine"
      ? await team<Task>("startRoutine", { id })
      : await team<Task>("triggerRoutine", {
          id,
          refresh: action === "refresh",
        });
  await routineCreated(t);
}
async function replay(id: string) {
  await routineCreated(await team<Task>("runCases", { id }));
}
async function routineCreated(t: Task) {
  batch.value = "";
  const w = wake();
  await show(t);
  await w;
}
async function revise(t: Task) {
  if (t.routineId) {
    manageRoutines();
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
  regression.value = !t.pr;
  goal.value = t.goal;
  if (t.pr) prDataPlan.value = t.dataPlan || "";
  else dataPlan.value = t.dataPlan || "";
  custom.value = !t.pr && !!t.dataPlan;
}
const newer = computed(() => {
  const t = current.value;
  if (!t?.routineId || board.value.routinePlans?.some((p) => p.id === t.id))
    return;
  return board.value.tasks.find(
    (x) => x.routineId === t.routineId && x.created > t.created,
  );
});
const result = computed(
  () =>
    !!current.value &&
    [
      "passed",
      "failed",
      "blocked",
      "partial",
      "completed",
      "cancelled",
    ].includes(current.value.status),
);
function stepProgress(t: Task) {
  const m = (t.progress || "").match(/第\s*(\d+)\s*\/\s*(\d+)\s*步/);
  if (!m) return null;
  const done = Number(m[1]),
    total = Number(m[2]);
  if (!total || done > total) return null;
  return { done, total, pct: Math.round((done / total) * 100) };
}
function progressText(t: Task) {
  if (t.status === "review") return "请核对下方用例，确认后仍需手动开始测试。";
  if (t.parentId && ["partial", "blocked", "cancelled"].includes(t.status))
    return (t.progress || "补测未完成") + "。请返回原任务补充条件或跳过。";
  if (t.status === "partial" && t.remaining)
    return t.progress || "请处理未完成的用例";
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
  const instructions = regression.value
    ? custom.value
      ? dataPlan.value.trim()
      : ""
    : prDataPlan.value.trim();
  if (regression.value && custom.value && !instructions)
    throw Error("请填写测试数据构造说明");
  if (instructions && sites.value.some(isMobile))
    throw Error("App 暂支持只读回归，请单独运行自建数据任务");
  if (!sites.value.length) throw Error("请至少选择一个测试平台");
  if (!regression.value && chosen.value.length) {
    const numbers = [...chosen.value].sort((a, b) => b - a);
    const data = {
      device: device.value!.id,
      projectId: device.value!.projectId,
      sites: sites.value,
      goal: goal.value,
      dataPlan: instructions,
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
  const number = regression.value ? 0 : Number(pr.value.replace(/^#/, ""));
  if (!regression.value && (!Number.isSafeInteger(number) || number < 1))
    throw Error("请输入 PR 编号或选择回归测试");
  const chosenPreset = (local.value?.presets || []).find(
    (p) => p.id === presetId.value && sites.value.includes(p.site),
  );
  const task = await team<Task>("create", {
    device: device.value!.id,
    projectId: device.value!.projectId,
    pr: number,
    goal: goal.value,
    dataPlan: instructions,
    sites: sites.value,
    ...(chosenPreset
      ? { presetId: chosenPreset.id, presetName: chosenPreset.name }
      : {}),
  });
  await wake();
  batch.value = "";
  await show(task);
}
const chatting = ref(false),
  chatIndex = ref<number>();
function openChat(i?: number) {
  chatIndex.value = i;
  chatting.value = true;
}
watch(drawer, (v) => {
  if (v !== "detail") chatting.value = false;
});
async function openRelated(id: string) {
  chatting.value = false;
  await show(await team<Task>("detail", { id }));
}
async function resolvePending(action: string, index: number, note: string) {
  const t = await team<Task>(action, { id: current.value!.id, index, note });
  if (action === "supplement") {
    await wake();
    if (t.parentId && t.dataPlan && current.value?.id === t.parentId) {
      await show(t);
      return;
    }
    await refresh();
    return;
  }
  await show(t);
}
async function show(t: Task) {
  info.value = false;
  edited.value = undefined;
  chatting.value = false;
  current.value = t;
  Object.values(images.value).forEach((url) => URL.revokeObjectURL(url));
  images.value = {};
  drawer.value = "detail";
  document.querySelector(".drawer .body")?.scrollTo(0, 0);
  await refresh();
}
async function decide(action: string) {
  const t = await team<Task>(action, {
    id: current.value?.id,
    instruction: current.value?.instruction,
    inputs: action === "confirm" ? edited.value : undefined,
  });
  if (action === "confirm") {
    edited.value = undefined;
    current.value = t;
  }
  if (action === "start") await wake();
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
  <MobilePrompt v-if="promptDevice" />
  <CaseLibrary
    v-if="libraryId"
    :id="libraryId"
    @close="libraryId = ''"
    @saved="run(refresh)"
    @started="(t) => run(() => routineCreated(t))"
  />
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
      <p v-if="device?.upgradeRequired" class="hint err">
        请更新并重启本机
        Runner。为保护线上用户数据，旧版设备已暂停领取测试任务。
      </p>
      <Dashboard
        :key="batch + selected"
        :projects="projects"
        :scope="selected"
        @pick="(key) => run(() => switchProject(key))"
        @new-project="startProject"
        @settings="run(openSettings)"
        :board="board"
        :readonly="!!selected && !device"
        :labels="labels"
        :busy="busy"
        :batch="batch"
        :review-count="reviewable.length"
        :start-count="startable.length"
        :online="targets.filter(live).length"
        :ongoing="ongoing"
        @refresh="run(refresh)"
        @bind="drawer = 'bind'"
        @create="openTask"
        @review="
          (start) => {
            startingBatch = start;
            drawer = 'batch';
          }
        "
        @manage="manageRoutines"
        @trigger="(action, id) => run(() => triggerRoutine(action, id))"
        @chat="
          (t) =>
            run(async () => {
              await show(t);
              openChat();
            })
        "
        @show="(t) => run(() => show(t))"
        @batch="(id) => run(() => filterBatch(id))"
      />
      <div v-if="drawer" class="shade" @click.self="drawer = ''">
        <AgentChat
          v-if="drawer === 'detail' && current && chatting"
          :key="current.id"
          :focus="chatIndex"
          :task="current"
          :owner="current.owner === board.user"
          @close="chatting = false"
          @changed="run(refresh)"
          @open="(id) => run(() => openRelated(id))"
        />
        <div
          class="drawer"
          :class="{ alongside: chatting && drawer === 'detail' }"
          role="dialog"
        >
          <div class="head row between">
            <h2>
              {{
                drawer === "bind"
                  ? managing
                    ? "项目设置与登录"
                    : onboarding
                      ? creating
                        ? "创建项目"
                        : "关联本机项目"
                      : "执行设备"
                  : drawer === "task"
                    ? "新建团队任务"
                    : drawer === "batch"
                      ? startingBatch
                        ? "批量开始"
                        : "批量确认"
                      : drawer === "routines"
                        ? "固定任务"
                        : current?.parentId
                          ? "补测详情"
                          : "任务详情"
              }}
            </h2>
            <button
              v-if="drawer === 'detail'"
              class="ghost agentLink"
              @click="chatting ? (chatting = false) : openChat()"
            >
              <MessageSquare :size="15" /> Agent 对话
            </button>
            <button
              v-if="drawer === 'detail'"
              class="ghost infoLink"
              :aria-pressed="info"
              :aria-label="info ? '返回用例' : '任务信息'"
              :title="info ? '返回用例' : '任务信息'"
              @click="info = !info"
            >
              <Info :size="17" /><span v-if="info">返回用例</span>
            </button>
            <button class="ghost" aria-label="关闭窗口" @click="drawer = ''">
              <X :size="18" />
            </button>
          </div>
          <RoutineManager
            v-if="drawer === 'routines'"
            :templates="board.routines || []"
            :analyze="analyzeScenario"
            @saved="(t) => run(() => routineCreated(t))"
            :targets="targets"
            :initial="selected"
            :create="newRoutine"
            @changed="run(refresh)"
            :tasks="activity"
            @trigger="(action, id) => run(() => triggerRoutine(action, id))"
            @bind="drawer = 'bind'"
          />
          <BatchReview
            v-else-if="drawer === 'batch'"
            :start="startingBatch"
            :tasks="startingBatch ? startable : reviewable"
            @close="drawer = ''"
            @done="
              drawer = '';
              run(refresh);
            "
          />
          <template v-else
            ><div class="body" :inert="busy">
              <template v-if="drawer === 'bind'">
                <h3 v-if="managing">{{ device?.project }}</h3>
                <div v-if="!local">
                  <p v-if="revokedHere" class="hint" role="status">
                    已解除本机设备。重新连接后，可在「修改项目配置」中选择新的
                    Agent。
                  </p>
                  <h3>第 1 步 · 连接本机 Agent</h3>
                  <p>
                    测试使用本机 Agent（Codex 或 Antigravity） 和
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
                      @click="run(connectDevice)"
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
                      测试还需要登录 Agent（Codex 或 Antigravity） 和 GitHub
                      CLI。
                    </p>
                  </details>
                </div>
                <template v-else-if="managing">
                  <ProjectSetup
                    v-if="settingsReady"
                    :key="local.id"
                    linked
                    @saved="run(refresh)"
                  />
                  <p v-else class="hint err">
                    当前项目未关联到这台电脑。请在项目所属的执行设备上打开设置。
                  </p>
                </template>
                <template v-else-if="onboarding">
                  <p v-if="creating">
                    填写项目名称，配置网站或 App
                    并确认关联后，将自动切换到新项目。
                  </p>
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
                    <label v-if="local.projects.length > 1"
                      >选择本机项目<select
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
                      </select></label
                    >
                    <ProjectSetup
                      :key="local.id"
                      :linked="linked"
                      :readonly="linked && !ownRunner"
                      @saved="run(refresh)"
                      @ready="canBind = $event"
                    />
                    <template
                      v-if="
                        !linked &&
                        canBind &&
                        (local.env.web ||
                          local.env.admin ||
                          local.mobile?.ios ||
                          local.mobile?.android)
                      "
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
                          :disabled="
                            !local.env.web &&
                            !local.env.admin &&
                            !local.mobile?.ios &&
                            !local.mobile?.android
                          "
                          @click="run(bind)"
                        >
                          确认关联项目
                        </button>
                      </p></template
                    ></template
                  >
                </template>
                <template v-else>
                  <AgentSwitcher
                    v-if="device && device.id === attached"
                    :key="selected"
                    :project-id="targetLocal"
                    :device="device.id"
                    :name="device.project"
                    @switching="switchingAgent = $event"
                  />
                  <p v-else-if="attached" class="hint">
                    请在当前项目关联的电脑上切换
                    Agent，或从项目菜单选择这台电脑已关联的项目。
                  </p>
                  <h3 v-else>本机已连接</h3>
                  <div class="row between localLinks" :inert="switchingAgent">
                    <button
                      v-if="device && device.id === attached"
                      @click="run(openSettings)"
                    >
                      项目设置与登录
                    </button>
                    <button
                      v-if="
                        local.projects?.some(
                          (p) => !local!.linked.includes(p.id),
                        )
                      "
                      @click="
                        onboarding = true;
                        creating = false;
                      "
                    >
                      关联本机项目
                    </button>
                  </div>
                </template>
                <details
                  v-if="!onboarding && !managing"
                  :inert="switchingAgent"
                  class="deviceAdmin"
                >
                  <summary>
                    设备管理<span>并发设置、备份与解除关联</span>
                  </summary>
                  <template v-if="local && ownRunner">
                    <h3>本机执行设置</h3>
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
                  </template>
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
                        v-for="t in allTargets.filter((t) => t.id === d.id)"
                        :key="t.key"
                        class="row"
                      >
                        <span class="grow">{{ t.project }}</span><small>{{
                          projectStatus(d, t.projectId)
                        }}</small>
                      </p>
                      <DeviceRecovery
                        v-if="local"
                        :key="d.id + attached"
                        :device="d"
                        :attached="attached"
                        @done="(id) => run(() => restored(d, id))"
                      />
                    </div>
                    <button class="unlink" @click="revoke(d)">解除设备</button>
                  </div>

                  <h3 v-if="board.devices.length">团队设备</h3>
                  <p v-for="d in board.devices" :key="d.id">
                    {{ d.name }} · {{ (d.projects || [d]).length }} 个项目 ·
                    {{ live(d) ? "在线" : "离线" }}
                  </p>
                </details>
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
                      platformName(s)
                    }}</label
                  >
                </div>
                <small v-if="sites.some(isMobile)"
                  >App
                  仅做只读回归。生成用例时会打开测试应用，开始执行前只检查已确认用例涉及的设备。</small
                >
                <div class="tabs">
                  <button
                    :class="{ on: !regression }"
                    :disabled="!device?.repo"
                    @click="regression = false"
                  >
                    <GitPullRequest :size="15" />PR 测试
                  </button>
                  <button
                    :class="{ on: regression }"
                    @click="regression = true"
                  >
                    回归测试
                  </button>
                </div>
                <template v-if="!regression"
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
                <label
                  >测试目标 · 可选<textarea
                    v-model="goal"
                    maxlength="180"
                    rows="3"
                  />
                </label>
                <label
                  v-if="
                    local &&
                    attached === device?.id &&
                    local.id === (device?.projectId || 'default') &&
                    (local.presets || []).some((p) => sites.includes(p.site))
                  "
                  >登录流程测试 · 测试账号预设（可选）
                  <select v-model="presetId">
                    <option value="">不使用（复用已保存登录会话）</option>
                    <option
                      v-for="p in (local.presets || []).filter((x) =>
                        sites.includes(x.site),
                      )"
                      :key="p.id"
                      :value="p.id"
                    >
                      {{ p.name }} ·
                      {{ p.site === "admin" ? "运营后台" : "Web" }}（{{
                        p.accountHint
                      }}）
                    </option>
                  </select>
                </label>
                <small v-if="presetId">
                  所选站点将以未登录态打开，由本机安全注入账号密码测试登录流程，不上传明文凭据。
                </small>
                <template v-if="regression">
                  <section class="regression-mode">
                    <label
                      ><input
                        type="checkbox"
                        v-model="custom"
                      />创建测试数据</label
                    >
                    <small>{{
                      custom
                        ? "仅操作本次创建的记录。请说明如何创建、验证和清理。"
                        : goal.trim()
                          ? "只读验证 · Agent 将根据你的测试目标分析并生成可执行用例，不修改业务数据。"
                          : "只读盲测 · 留空目标时，每站生成 1 条页面文字与刷新检查。"
                    }}</small>
                  </section>
                  <TestData v-if="custom" v-model="dataPlan" required staged />
                </template>
                <TestData v-else v-model="prDataPlan" />
                <small v-if="!regression || custom"
                  >说明团队可见。每条用例使用独立标识，写入后出现异常将停止并提示核对。</small
                >
                <small
                  ><span v-if="!regression || custom"
                    >仅 P0 / P1，{{
                      !regression && chosen.length
                        ? "批量每个 PR 最多 1 条"
                        : "最多 2 条"
                    }}。</span
                  >候选文字、选中的 PR 补丁及已配置的源码会交给个人
                  Agent。确认用例后需手动开始测试，分阶段审核仅执行一次，其他用例失败最多尝试
                  3 次。</small
                >
              </template>
              <template v-else-if="current"
                ><h2>{{ current.title }}</h2>
                <div class="runTime">
                  {{ newer ? "历史记录 · " : "" }}{{ stamp(current.created) }} ·
                  {{ state(current, labels) }}
                  <span v-if="info"> · {{ current.name }}</span>
                </div>
                <div v-show="!info">
                  <button v-if="newer" @click="run(() => show(newer!))">
                    查看最新执行 · {{ stamp(newer.created) }} ·
                    {{ state(newer, labels) }}
                  </button>
                  <small v-for="m in current.report?.mobile" :key="m.site"
                    >{{ platformName(m.site) }} ·
                    {{ m.kind === "device" ? "真机" : "模拟器" }} ·
                    {{ m.app }}</small
                  >
                  <div
                    v-if="ongoing.includes(current.status)"
                    class="hint liveProgress"
                  >
                    <div class="row between">
                      <span class="row liveHead">
                        <i class="pulseDot" />
                        <b>{{
                          current.status === "queued" ||
                          current.status === "planning"
                            ? "正在生成测试用例"
                            : "正在执行测试"
                        }}</b>
                      </span>
                      <small v-if="stepProgress(current)">
                        {{ stepProgress(current)!.done }} /
                        {{ stepProgress(current)!.total }} 步
                      </small>
                    </div>
                    <p class="liveStep">{{ progressText(current) }}</p>
                    <div class="liveBar">
                      <div
                        class="liveFill"
                        :class="{ indeterminate: !stepProgress(current) }"
                        :style="
                          stepProgress(current)
                            ? { width: stepProgress(current)!.pct + '%' }
                            : undefined
                        "
                      />
                    </div>
                  </div>
                  <div
                    v-else-if="
                      !current.report?.cases?.length &&
                      ((!current.report?.inputs?.length &&
                        !current.planInputs?.length) ||
                        current.status === 'blocked')
                    "
                    class="hint"
                  >
                    {{ progressText(current) }}
                  </div>
                  <button
                    v-if="
                      current.actionHint === '待重新登录' &&
                      device &&
                      current.owner === board.user
                    "
                    @click="run(openSettings)"
                  >
                    打开项目设置并重新登录
                  </button>
                  <button
                    v-if="current.actionHint === 'Agent 执行异常'"
                    @click="drawer = 'bind'"
                  >
                    检查执行设备
                  </button>
                  <PlanEditor
                    v-if="
                      current.status === 'review' &&
                      current.owner === board.user &&
                      current.report?.inputs?.length
                    "
                    :key="current.id + 'plan'"
                    :inputs="current.report.inputs"
                    :sites="current.sites"
                    :blind="current.report.blind"
                    v-model="edited"
                  />
                  <details
                    v-if="
                      current.status === 'review' &&
                      current.report?.inputs?.length &&
                      current.report.pending?.length
                    "
                  >
                    <summary>
                      未生成可执行步骤的建议（{{
                        current.report.pending.length
                      }}）· 不计入测试
                    </summary>
                    <p v-for="(s, i) in current.report.pending" :key="i">
                      {{ s.name }} · {{ s.needs }}
                    </p>
                  </details>
                  <FollowUp
                    v-if="
                      current.status !== 'review' ||
                      !current.report?.inputs?.length ||
                      current.owner !== board.user
                    "
                    :labels="labels"
                    :images="images"
                    @image="(i) => run(() => image(i))"
                    @chat="openChat"
                    :key="current.id"
                    :task="current"
                    :owner="current.owner === board.user"
                    @open="(id) => run(() => openRelated(id))"
                    @resolve="
                      (action, index, note) =>
                        run(() => resolvePending(action, index, note))
                    "
                  />
                  <small
                    v-if="
                      current.status === 'review' &&
                      current.owner === board.user
                    "
                    >{{
                      current.routineId && !current.sourceId
                        ? "确认后将保存为固定任务的新版用例。"
                        : ""
                    }}确认后仍需手动开始测试。</small
                  >
                </div>
                <div v-if="info" :key="current.id + 'info'">
                  <button class="ghost" @click="info = false">
                    返回用例列表
                  </button>
                  <p v-if="current.finishNote">
                    结束原因 · {{ current.finishNote }}
                  </p>
                  <div
                    class="pin-task"
                    v-if="
                      current.owner === board.user &&
                      !current.parentId &&
                      !current.routineId
                    "
                  >
                    <template v-if="pinned">
                      <span
                        ><Check :size="15" /> 已固定 · {{ pinned.title }}</span
                      >
                      <button @click="manageRoutines()">管理固定任务</button>
                    </template>
                    <template v-else>
                      <button
                        @click="run(() => pinTask(current!))"
                        :disabled="busy"
                      >
                        <Pin :size="15" />转为固定任务
                      </button>
                      <small>保存到「我的固定任务」，不会立即执行。</small>
                    </template>
                  </div>
                  <details :key="current.id + 'goal'" open>
                    <summary>测试目标与方案说明</summary>
                    <p v-if="current.sourceId">复用原用例 · 保留原测试范围</p>
                    <p v-else-if="current.refresh">
                      手动刷新用例 · 确认新版后更新固定任务
                    </p>
                    <p>{{ current.goal }}</p>
                    <p v-if="current.instruction">
                      追加要求 · {{ current.instruction }}
                    </p>
                    <details
                      v-for="(s, index) in current.scenarios"
                      :key="index"
                      class="hint"
                    >
                      <summary>
                        补充场景 · {{ s.priority }} · {{ s.title }}
                      </summary>
                      <p>反馈 · {{ s.symptom }}</p>
                      <p>前置 · {{ s.precondition }}</p>
                      <p>路径 · {{ s.steps }}</p>
                      <p>预期 · {{ s.expected }}</p>
                    </details>
                    <div class="hint" v-if="current.dataPlan">
                      <b>仅操作本次自建数据</b>
                      <p style="white-space: pre-wrap; overflow-wrap: anywhere">
                        {{ current.dataPlan }}
                      </p>
                      执行时自动替换唯一标识。请核对创建、验证和清理步骤。
                    </div>
                    <p>{{ current.report?.summary }}</p>
                    <p v-for="c in current.report?.changes" :key="c.number">
                      #{{ c.number }} {{ c.title }} · {{ c.sha.slice(0, 8) }} ·
                      部署版本未核实
                    </p>
                  </details>
                  <details
                    v-if="
                      (current.planInputs || current.legacySteps) &&
                      current.status !== 'approved'
                    "
                  >
                    <summary>查看已确认用例</summary>
                    <p v-for="(s, i) in current.legacySteps" :key="i">
                      {{ i + 1 }}. {{ s }}
                    </p>
                    <p v-for="(s, i) in current.planInputs" :key="i">
                      {{ i + 1 }}. {{ s.site }} · {{ s.caseName }} ·
                      {{ s.label }}
                    </p>
                  </details>
                  <details
                    v-if="
                      current.report?.steps?.length ||
                      current.report?.analysis ||
                      current.report?.error ||
                      current.report?.images?.length
                    "
                    :key="current.id + 'evidence'"
                    :open="!result || !current.report?.cases?.length"
                  >
                    <summary>
                      {{ result ? "原始执行记录" : "查看步骤" }}
                    </summary>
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
                  </details>
                </div>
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
                  (!regression && chosen.length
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
                      (current.status === 'confirmed' || result) &&
                      (current.confirmedAt || current.routineId) &&
                      current.status !== 'cancelled'
                    "
                    @click="libraryId = current.id"
                  >
                    编辑用例</button
                  ><button
                    v-if="
                      !current.parentId &&
                      !current.routineId &&
                      !pinned &&
                      current.confirmedAt &&
                      current.status !== 'cancelled'
                    "
                    @click="run(() => pinTask(current!))"
                  >
                    转为固定任务</button
                  ><button
                    v-if="
                      !current.parentId &&
                      [
                        'completed',
                        'partial',
                        'passed',
                        'failed',
                        'blocked',
                      ].includes(current.status) &&
                      current.confirmedAt
                    "
                    class="primary"
                    @click="run(() => replay(current!.id))"
                  >
                    {{
                      current.dataPlan?.startsWith("【分阶段剧本审核】")
                        ? "重新执行 · 生成 1 张头像"
                        : "重新执行"
                    }}</button
                  ><button
                    v-if="!current.parentId && current.status === 'cancelled'"
                    @click="run(() => revise(current!))"
                  >
                    {{
                      current.routineId ? "管理固定任务" : "重新生成"
                    }}</button
                  ><button
                    v-if="
                      ['queued', 'planning', 'review'].includes(
                        current.status,
                      ) ||
                      (current.status === 'confirmed' &&
                        (!current.routineId || current.sourceId))
                    "
                    @click="run(() => decide('cancel'))"
                  >
                    取消任务</button
                  ><button
                    v-if="current.status === 'review'"
                    :disabled="edited?.length === 0 || info"
                    class="primary"
                    @click="run(() => decide('confirm'))"
                  >
                    确认用例</button
                  ><button
                    v-if="current.status === 'confirmed'"
                    class="primary"
                    @click="run(() => decide('start'))"
                  >
                    {{
                      current.report?.inputs?.some((s) => s.action === "stage")
                        ? "开始测试 · 生成 1 张头像"
                        : "开始测试"
                    }}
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
.localLinks {
  margin: 14px 0 22px;
}
.localLinks button {
  font-size: 13px;
}
.body .deviceAdmin {
  border-top: 1px solid var(--l);
  margin-top: 20px;
  padding: 18px 0;
}
.deviceAdmin summary {
  font-weight: 600;
}
.deviceAdmin summary span {
  display: inline-block;
  font-size: 12px;
  color: #69748b;
  font-weight: 400;
  margin-left: 10px;
}
.unlink {
  color: #b6384b;
  font-size: 13px;
}

.runTime {
  font-size: 13px;
  margin: 5px 0 14px;
  color: var(--m);
}
.liveProgress {
  background: #f5f3ff;
  border: 1px solid #dfd8ff;
  margin-bottom: 14px;
}
.liveHead {
  gap: 8px;
  color: var(--p);
}
.pulseDot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--p);
  animation: pulse 1.2s ease-in-out infinite;
}
.liveStep {
  margin: 6px 0 8px;
  font-size: 13px;
  color: #363d52;
  overflow-wrap: anywhere;
}
.liveBar {
  height: 6px;
  border-radius: 999px;
  background: #e4defc;
  overflow: hidden;
}
.liveFill {
  height: 100%;
  background: var(--p);
  border-radius: 999px;
  transition: width 0.25s ease;
}
.liveFill.indeterminate {
  width: 35%;
  animation: slide 1.3s ease-in-out infinite;
}
@keyframes pulse {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.45;
    transform: scale(0.85);
  }
}
@keyframes slide {
  0% {
    transform: translateX(-100%);
  }
  100% {
    transform: translateX(300%);
  }
}
.head .agentLink {
  margin-left: auto;
  color: var(--p);
  padding: 5px;
}
.infoLink {
  padding: 5px;
  color: var(--m);
}
.infoLink[aria-pressed="true"] {
  color: var(--p);
}
@media (max-width: 460px) {
  .head {
    padding-inline: 12px;
    gap: 5px;
  }
  .infoLink span {
    display: none;
  }
  .head h2 {
    font-size: 16px;
  }
}

@media (min-width: 901px) {
  .drawer.alongside {
    right: 415px;
    width: min(585px, calc(100% - 415px));
  }
}
@media (max-width: 900px) {
  .shade :deep(.chat) {
    width: 100%;
  }
  .drawer.alongside {
    visibility: hidden;
  }
}
.team {
  background: #fafafb;
  min-height: 100vh;
}
.team header {
  height: 55px;
  padding-inline: max(4%, calc((100% - 1492px) / 2));
}
.dashboard :deep(.pill) {
  color: #495ac6;
  background: #eff1ff;
}
.dashboard :deep(.pill.review) {
  color: #ad6109;
  background: #fff2ce;
}
.dashboard :deep(.pill.cancelled) {
  color: #676f7e;
  background: #f3f4f7;
}
.dashboard :deep(.pill.passed),
.dashboard :deep(.pill.completed) {
  color: #14825f;
  background: #e5f8ef;
}
.dashboard :deep(.pill.blocked) {
  background: #fff2ce;
  color: #96620b;
}
.dashboard :deep(.pill.failed) {
  color: #d43845;
  background: #ffebee;
}
.word {
  font: bold 22px Arial;
  color: #2a2354;
  display: flex;
  gap: 10px;
  align-items: center;
}
.word svg {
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
.signin p {
  color: var(--m);
  margin-bottom: 24px;
}
.signin button {
  margin: 23px 0;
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
.day-head button {
  margin-left: auto;
  padding: 4px 8px;
  font-size: 12px;
  color: var(--p);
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
.pin-task {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin: 12px 0;
  color: var(--p);
  overflow-wrap: anywhere;
}
.pin-task button {
  color: var(--p);
}
.pin-task small {
  color: #606b83;
}
.regression-mode {
  padding: 14px;
  border-radius: 10px;
  background: #f7f8fc;
  margin: 14px 0;
}
.regression-mode label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  margin: 0;
}
.regression-mode small {
  display: block;
  margin-top: 6px;
  line-height: 1.6;
}
</style>
