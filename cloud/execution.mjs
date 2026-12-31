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
  await put("tasks", task.id, next, task, undefined, change);
  return next;
}
async function start(user, name, b) {
  const routines = "routines/" + user;

  const repeat = b.action === "startRoutine";
  const task = await get("tasks", b.id);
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
    check(!last || !statuses[last.status], "此固定任务正在执行，请查看进度");
    change = { old: r, next: { ...r, lastRun: id } };
  } else check(!repeat);
  check(
    first ||
      (repeat &&
        change &&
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
          title: change.next.project + " · " + change.next.title,
          dataPlan: task.dataPlan,
          goal: task.goal,
          pr: task.pr || 0,
          readOnlyBlind: task.readOnlyBlind,
          routineId: task.routineId,
          routineTitle: change.next.title,
          revision: task.revision,
          sourceId: task.id,
          confirmedAt: task.confirmedAt,
        }),
    reconfirm: undefined,
    planRef: task.id,
    planContext: task.planContext,
    planInputs: task.planInputs || task.report?.inputs,
    legacySteps:
      task.legacySteps ||
      (!task.planInputs && !task.report?.inputs
        ? task.report?.steps
        : undefined),
    status: "approved",
    progress: "已开始测试，等待执行设备",
    updated: Date.now(),
  };
  await put("tasks", id, next, first ? task : undefined, undefined, change);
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
