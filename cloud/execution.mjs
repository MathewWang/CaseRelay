import { appSites } from "../src/domain/validation.js";
import { definition, saveDefinition } from "./case-set.mjs";
import { PutItemCommand } from "@aws-sdk/client-dynamodb";
import { db, record } from "./store.mjs";
import { confirmPlan, matchesRoutine } from "./review.mjs";
import { detail, isRoutinePlan, present } from "./followup.mjs";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";
import { check, statuses } from "./rules.mjs";
import { get, list, projectKey } from "./store.mjs";
import { put } from "./task-write.mjs";
import { s3, Bucket, evidenceKey } from "./evidence.mjs";
async function history(user, name, b) {
  const routines = "routines/" + user;

  const routine = b.action === "history";
  const ref = await get(routine ? routines : "tasks", b.id);
  check(
    ref &&
      (routine
        ? ref.id === b.id
        : !ref.parentId &&
          Number.isInteger(b.index) &&
          present(ref).report?.pending?.[b.index]),
    "记录不存在",
  );
  const rows = await list(
    "tasks",
    100,
    false,
    "",
    projectKey(ref),
    (t) =>
      t.owner === (routine ? user : ref.owner) &&
      (routine
        ? t.routineId === ref.id && !t.parentId && !isRoutinePlan(t)
        : t.parentId === ref.id && t.itemIndex === b.index),
  );
  return rows
    .map(present)
    .map(
      ({
        id,
        title,
        created,
        status,
        progress,
        actionHint,
        followUp,
        remaining,
        owner,
        name,
        sites,
        routineId,
      }) => ({
        id,
        title,
        created,
        status,
        progress,
        actionHint,
        followUp,
        remaining,
        owner,
        name,
        sites,
        routineId,
      }),
    );
}
async function getDetail(user, name, b) {
  const task = await get("tasks", b.id);
  check(task, "任务不存在");
  return detail(task);
}
async function confirm(user, name, b) {
  const routines = "routines/" + user;

  const task = await get("tasks", b.id);
  check(
    !task?.instruction || task.instruction === b.instruction,
    "用例已更新，请重新查看",
  );
  check(task?.owner === user);
  let next;
  try {
    next = confirmPlan(task, b.inputs);
  } catch (e) {
    check(false, e.message);
  }
  let change;
  if (task.routineId && !task.sourceId) {
    const r = await get(routines, task.routineId);
    check(
      matchesRoutine(task, r) &&
        JSON.stringify(task.scenarios || []) ===
          JSON.stringify(r.scenarios || []) &&
        (!r.draftId || r.draftId === task.id) &&
        (!r.confirmedId ||
          r.confirmedId < task.id ||
          (task.reconfirm && r.confirmedId === task.id)),
      "方案已更新，请打开固定任务的最新用例",
    );
    change = {
      old: r,
      next: {
        ...r,
        confirmedId: task.id,
        draftId: undefined,
        sourceId: undefined,
        reuseId: undefined,
        generated: next.confirmedAt,
      },
    };
  }
  let rootChange;
  if (task.reconfirm && task.suiteId && task.suiteId !== task.id) {
    const root = await getRoot(user, task.id);
    check(
      root.id === task.suiteId &&
        root.lastExecution === task.id &&
        definition(root).version === task.suiteVersion,
      "用例已变化，请打开最新用例",
    );
    rootChange = {
      old: root,
      next: {
        ...root,
        savedContext: task.planContext,
        savedCases: { version: randomUUID(), inputs: next.report.inputs },
      },
    };
  }
  await put(
    "tasks",
    task.id,
    next,
    task,
    undefined,
    change,
    undefined,
    rootChange,
  );
  return next;
}
async function getRoot(user, id) {
  const t = await get("tasks", id);
  check(t?.owner === user && !t.parentId);
  let rootId = t.suiteId || t.id;
  if (t.routineId) {
    const routine = await get("routines/" + user, t.routineId);
    check(
      routine?.confirmedId &&
        routine.device === t.device &&
        routine.projectId === t.projectId,
      "请先确认该固定任务的用例",
    );
    rootId = routine.confirmedId;
  }
  const root = rootId === id ? t : await get("tasks", rootId);
  check(
    root?.owner === user &&
      root.device === t.device &&
      root.projectId === t.projectId &&
      root.routineId === t.routineId,
  );
  return root;
}
async function cases(user, name, b) {
  const root = await getRoot(user, b.id);
  if (b.action === "caseSet") return definition(root);
  let next;
  try {
    next = saveDefinition(root, b, randomUUID());
  } catch (e) {
    check(false, e.message);
  }
  // Older templates predate session proofs. An explicitly saved edit may
  // reuse the last confirmed run of this exact template. The runner still
  // verifies both the site digest and session proof before navigation.
  if (root.routineId && !root.planContext && !root.savedContext) {
    const r = await get("routines/" + user, root.routineId);
    const last = r?.lastRun && (await get("tasks", r.lastRun));
    if (
      last?.confirmedAt &&
      last.owner === user &&
      last.sourceId === root.id &&
      matchesRoutine(last, r) &&
      last.planContext &&
      last.planContext.blind === definition(root).blind
    )
      next.savedContext = last.planContext;
  }
  await db.send(new PutItemCommand(record("tasks", root.id, next, root)));
  return definition(next);
}
function canStart(last) {
  return (
    !last ||
    (!statuses[last.status] &&
      !(last.reconfirm && last.status === "review") &&
      !(last.sourceId && last.status === "confirmed"))
  );
}
async function start(user, name, b) {
  const routines = "routines/" + user;

  const repeat = ["startRoutine", "runCases"].includes(b.action);
  const task =
    b.action === "runCases"
      ? await getRoot(user, b.id)
      : await get("tasks", b.id);
  if (b.action === "runCases") {
    const saved = definition(task);
    check(!b.version || saved.version === b.version, "用例已变化，请重新查看");
  }
  check(task?.owner === user);
  const d = await get("devices", task.device);
  check(
    d?.owner === user &&
      (d.projects || [d]).some(
        (p) =>
          p.projectId === task.projectId &&
          task.sites.every((k) => p.sites.includes(k)),
      ),
    "原设备或项目已失效，请重新关联",
  );
  let change;
  const first = task.status === "confirmed";
  const id = first ? task.id : Date.now() + "-" + randomUUID();
  if (task.routineId && !task.sourceId) {
    const r = await get(routines, task.routineId);
    check(
      matchesRoutine(task, r) && r.confirmedId === task.id,
      "已确认版本已变更，请刷新后重试",
    );
    const last = r.lastRun && (await get("tasks", r.lastRun));
    check(canStart(last), "此固定任务正在执行，请查看进度");
    change = { old: r, next: { ...r, lastRun: id } };
  } else {
    check(
      !repeat || (b.action === "runCases" && !task.parentId && !task.routineId),
    );
    if (task.lastExecution) {
      const last = await get("tasks", task.lastExecution);
      check(canStart(last), "正在执行，请查看进度");
    }
  }
  check(
    first ||
      (repeat &&
        (change || b.action === "runCases") &&
        ["passed", "partial", "completed", "blocked", "failed"].includes(
          task.status,
        )),
    "请先确认用例，已开始的任务不能重复启动",
  );
  const next = {
    ...(first
      ? task
      : {
          id,
          owner: user,
          name,
          created: Date.now(),
          device: task.device,
          projectId: task.projectId,
          project: task.project,
          sites: task.sites,
          scenarios: task.scenarios,
          title: change
            ? change.next.project + " · " + change.next.title
            : task.title,
          dataPlan: task.dataPlan,
          goal: task.goal,
          pr: task.pr || 0,
          readOnlyBlind: task.readOnlyBlind,
          routineId: task.routineId,
          routineTitle: change?.next.title,
          revision: task.revision,
          sourceId: task.id,
          confirmedAt: task.confirmedAt,
        }),
    stable: true,
    suiteId: task.suiteId || task.id,
    reconfirm: undefined,
    planRef: task.id,
    suiteVersion: task.savedCases?.version || String(task.confirmedAt),
    planContext: task.savedContext || task.planContext,
    planInputs:
      task.savedCases?.inputs || task.planInputs || task.report?.inputs,
    legacySteps:
      task.legacySteps ||
      (!task.planInputs && !task.report?.inputs
        ? task.report?.steps
        : undefined),
    status: "approved",
    progress: "已开始测试，等待执行设备",
    updated: Date.now(),
  };
  // Use only confirmed steps, including edits to a fixed suite. No queue
  // entry or status change while the owner is choosing a device.
  const sites = appSites(next.planInputs);
  if (sites.length) {
    if (!b.mobileTicket)
      return {
        mobileCheck: {
          sites,
          device: task.device,
          projectId: task.projectId,
          source: task.id,
          version: next.suiteVersion,
        },
      };
    check(
      b.mobileVersion === next.suiteVersion &&
        b.mobileSource === task.id &&
        typeof b.mobileTicket === "string" &&
        /^[a-f0-9-]{36}$/.test(b.mobileTicket),
      "用例已变化，请重新开始",
    );
    next.mobileTicket = b.mobileTicket;
  } else delete next.mobileTicket;
  await put(
    "tasks",
    id,
    next,
    first ? task : undefined,
    undefined,
    change,
    undefined,
    first ? undefined : { old: task, next: { ...task, lastExecution: id } },
  );
  return next;
}
async function cancel(user, name, b) {
  const task = await get("tasks", b.id);
  check(
    task?.owner === user &&
      (["queued", "planning", "review"].includes(task.status) ||
        (task.status === "confirmed" && (!task.routineId || task.sourceId))),
    "无法取消该任务",
  );
  await put(
    "tasks",
    task.id,
    { ...task, status: "cancelled", progress: "已取消" },
    task,
  );
  return {};
}
async function image(user, name, b) {
  const task = await get("tasks", b.id);
  check(task && task.report?.images?.includes(b.index));
  const file = await s3.send(
    new GetObjectCommand({ Bucket, Key: evidenceKey(task.id, b.index) }),
  );
  return { png: await file.Body.transformToString("base64") };
}
export const execution = {
  caseSet: cases,
  saveCaseSet: cases,
  runCases: start,
  history: history,
  caseHistory: history,
  detail: getDetail,
  confirm: confirm,
  approve: confirm,
  start: start,
  startRoutine: start,
  cancel: cancel,
  image: image,
};
