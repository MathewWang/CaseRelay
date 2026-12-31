import { appendScenario, matchesRoutine, pinRoutine } from "./review.mjs";
import {
  TransactWriteItemsCommand,
  PutItemCommand,
} from "@aws-sdk/client-dynamodb";
import { randomUUID } from "node:crypto";
import { check, hash, short } from "./rules.mjs";
import { db, TableName, key, get, record } from "./store.mjs";
import { put } from "./task-write.mjs";
async function replay(user, name, b) {
  const old = await get("tasks", b.id);
  check(
    old &&
      old.owner === user &&
      !old.parentId &&
      [
        "passed",
        "partial",
        "failed",
        "blocked",
        "cancelled",
        "completed",
      ].includes(old.status) &&
      old.report?.steps?.length,
    "原任务没有可重跑的步骤",
  );
  const d = await get("devices", old.device);
  const target = (d?.projects || [d]).find(
    (p) => p && p.projectId === old.projectId,
  );
  check(
    d?.owner === user &&
      target &&
      old.sites.every((s) => target.sites.includes(s)),
    "原执行项目或站点已变更，请调整并重新生成",
  );
  const {
    device,
    project,
    projectId,
    sites,
    pr,
    goal,
    title,
    routineId,
    routineTitle,
  } = old;
  const task = {
    id: Date.now() + "-" + randomUUID(),
    created: Date.now(),
    owner: user,
    name,
    device,
    project,
    projectId,
    sites,
    pr,
    goal,
    title,
    routineId,
    routineTitle,
    dataPlan: old.dataPlan,
    readOnlyBlind: old.readOnlyBlind,
    scenarios: old.scenarios,
    scenarioOffset: old.scenarios?.length,
    sourceId: old.id,
    status: "queued",
  };
  await put("tasks", task.id, task);
  return task;
}
async function savePin(user, name, b) {
  const routines = "routines/" + user;

  const source = await get("tasks", b.id);
  check(source?.owner === user && !source.parentId && !source.routineId);
  const existing = await get(routines, "pin-" + source.id);
  if (existing) return existing;
  const device = await get("devices", source.device);
  let item;
  try {
    item = pinRoutine(source, user, device, randomUUID());
  } catch (e) {
    check(false, e.message);
  }
  const inputs =
    source.savedCases?.inputs || source.planInputs || source.report?.inputs;
  const canFreeze =
    !!source.confirmedAt &&
    Array.isArray(inputs) &&
    inputs.length > 0 &&
    source.status !== "cancelled";
  if (canFreeze) {
    const now = Date.now();
    const suiteId = now + "-" + randomUUID();
    const blind =
      source.planContext?.blind ?? source.report?.blind ?? !!item.readOnlyBlind;
    const context = source.savedContext || source.planContext;
    const suiteTask = {
      id: suiteId,
      created: now,
      updated: now,
      owner: user,
      name,
      device: item.device,
      project: item.project,
      projectId: item.projectId,
      sites: item.sites,
      pr: item.pr || 0,
      dataPlan: item.dataPlan,
      goal: item.goal,
      readOnlyBlind: blind,
      routineId: item.id,
      routineTitle: item.title,
      revision: item.revision,
      title: item.project + " · " + item.title,
      status: "confirmed",
      stable: true,
      confirmedAt: now,
      ...(context ? { planContext: context, savedContext: context } : {}),
      planInputs: inputs,
      savedCases: { version: randomUUID(), inputs },
      report: {
        inputs,
        steps: inputs.map((s) => s.site + " · " + s.caseName + " · " + s.label),
        blind,
        summary: source.report?.summary,
        changes: source.report?.changes,
        pending: [],
      },
      progress: "用例已固定，随时可开始测试",
    };
    item = {
      ...item,
      confirmedId: suiteId,
      generated: now,
      reuseId: undefined,
    };
    const putRoutine = record(routines, item.id, item);
    putRoutine.ConditionExpression = "attribute_not_exists(pk)";
    const putSuite = record("tasks", suiteId, suiteTask);
    putSuite.ConditionExpression = "attribute_not_exists(sk)";
    try {
      await db.send(
        new TransactWriteItemsCommand({
          TransactItems: [{ Put: putRoutine }, { Put: putSuite }],
        }),
      );
    } catch (e) {
      if (e.name !== "TransactionCanceledException") throw e;
      return get(routines, item.id);
    }
    return item;
  }
  const putItem = record(routines, item.id, item);
  putItem.ConditionExpression = "attribute_not_exists(pk)";
  try {
    await db.send(new PutItemCommand(putItem));
  } catch (e) {
    if (e.name !== "ConditionalCheckFailedException") throw e;
    return get(routines, item.id);
  }
  return item;
}
async function createTask(user, name, b) {
  const routines = "routines/" + user;

  const trigger = b.action === "triggerRoutine";
  const save = b.action === "saveRoutine";
  const routine =
    trigger || (save && b.id) ? await get(routines, b.id) : undefined;
  if (trigger || (save && b.id)) check(routine, "固定任务不存在，请刷新");
  const append = trigger && !!b.scenario;
  let scenarios = routine?.scenarios;
  let basePlan;
  if (append) {
    check(routine.revision === b.revision, "固定任务已修改，请重新打开");
    try {
      scenarios = appendScenario(routine, b.scenario);
    } catch (e) {
      check(false, e.message);
    }
    const previous = routine.draftId || routine.confirmedId;
    if (previous) {
      const t = await get("tasks", previous);
      if (
        t &&
        matchesRoutine(t, routine) &&
        t.owner === user &&
        t.status !== "cancelled"
      )
        basePlan = t;
    }
  }
  const refresh = trigger && (b.refresh === true || append);
  if (trigger) b = { ...routine, action: "triggerRoutine" };
  const d = await get("devices", b.device);
  check(d && d.owner === user);
  const target = b.projectId
    ? (d.projects || [d]).find((p) => p.projectId === b.projectId)
    : d;
  check(target, "该设备未关联此项目");
  if (routine?.pr)
    check(
      target.repo === routine.repo &&
        target.projectId === routine.projectId &&
        d.id === routine.device,
      "固定 PR 的仓库或项目已变更，请重新创建",
    );
  const pr = Number(b.pr || 0);
  check(
    Number.isSafeInteger(pr) && pr >= 0 && (!pr || target.repo),
    "请输入有效 PR 编号",
  );
  const sites = target.sites.filter((k) => b.sites?.includes(k));
  check(sites.length, "请选择站点");
  if (trigger)
    check(sites.length === routine.sites.length, "站点已变更，请编辑固定任务");
  const dataPlan = String(b.dataPlan ?? "").trim();
  check(
    !dataPlan || !sites.some((k) => k === "ios" || k === "android"),
    "App 仅支持只读回归，请单独运行自建数据任务",
  );
  check(dataPlan.length <= 1000, "测试数据构造说明最多 1000 字");
  if (save) {
    const title = short(b.title),
      goal = short(b.goal);
    check(
      title && goal && title.length <= 60 && b.goal.length <= 180,
      "请填写名称（最多 60 字）和目标（最多 180 字）",
    );
    const id = routine?.id || Date.now() + "-" + randomUUID();
    const same =
      routine &&
      routine.device === d.id &&
      routine.projectId === target.projectId &&
      routine.goal === goal &&
      (routine.dataPlan || "") === dataPlan &&
      JSON.stringify(sites) === JSON.stringify(routine.sites);
    const item = {
      scenarios,
      ...(same
        ? routine
        : {
            revision: randomUUID(),
            originId: routine?.originId,
            pr: routine?.pr,
            repo: routine?.repo,
            readOnlyBlind: !!routine?.originId && !routine.pr && !dataPlan,
          }),
      id,
      title,
      dataPlan,
      goal,
      device: d.id,
      projectId: target.projectId,
      project: target.project,
      sites,
    };
    await put(routines, id, item, routine);
    return item;
  }
  if (trigger && routine.draftId && !refresh) {
    const draft = await get("tasks", routine.draftId);
    if (draft?.status === "review") return draft;
  }
  if (trigger && !refresh && routine.confirmedId)
    return get("tasks", routine.confirmedId);
  const presetId =
    typeof b.presetId === "string" && /^[a-f0-9-]{36}$/.test(b.presetId)
      ? b.presetId
      : undefined;
  const presetName = presetId ? short(b.presetName).slice(0, 40) : undefined;
  const makeTask = (pr, id, created) => ({
    id,
    created,
    owner: user,
    name,
    device: d.id,
    project: target.project,
    projectId: target.projectId,
    sites,
    pr,
    dataPlan,
    ...(presetId ? { presetId, presetName } : {}),
    goal: short(b.goal),
    ...(trigger
      ? {
          readOnlyBlind: routine.readOnlyBlind,
          scenarios,
          scenarioOffset: basePlan?.scenarios?.length || 0,
          baseInputs:
            basePlan?.savedCases?.inputs ||
            basePlan?.planInputs ||
            basePlan?.report?.inputs,
          reuseId:
            basePlan?.id || (refresh && !append ? undefined : routine.reuseId),
          routineId: routine.id,
          routineTitle: routine.title,
          revision: routine.revision,
          refresh,
        }
      : {}),
    title:
      target.project +
      " · " +
      (trigger
        ? routine.title
        : pr
          ? "PR #" + pr
          : dataPlan
            ? "自建数据回归"
            : short(b.goal)
              ? Array.from(short(b.goal)).slice(0, 32).join("")
              : "盲测回归"),
    status: "queued",
  });
  if (b.action === "createDay") {
    const { day, by, numbers, created, nonce, offset, total } = b;
    check(
      target.repo &&
        /^\d{4}-\d{2}-\d{2}$/.test(day) &&
        ["created", "merged"].includes(by),
      "请选择 PR 日期",
    );
    check(
      Number.isSafeInteger(created) &&
        Math.abs(Date.now() - created) < 86400000 &&
        /^[a-f0-9-]{36}$/.test(nonce),
    );
    check(
      Array.isArray(numbers) &&
        numbers.length > 0 &&
        numbers.length <= 50 &&
        new Set(numbers).size === numbers.length &&
        numbers.every((n) => Number.isSafeInteger(n) && n > 0),
    );
    check(
      Number.isInteger(offset) &&
        offset >= 0 &&
        Number.isInteger(total) &&
        total <= 10000 &&
        offset + numbers.length <= total,
    );
    const batch =
      created +
      "-" +
      hash(
        JSON.stringify([user, d.id, target.projectId, day, by, nonce]),
      ).slice(0, 24);
    const items = numbers.map((number, i) => {
      const id = batch + String(offset + i).padStart(12, "0");
      return {
        ...makeTask(number, id, created),
        batch,
        day,
        by,
        total,
        title: target.project + " · " + day + " · PR #" + number,
      };
    });
    const writes = items.flatMap((t) =>
      [
        ["tasks", t],
        [
          "queue/" + d.id,
          { id: t.id, projectId: t.projectId, status: t.status },
        ],
      ].map(([pk, data]) => ({
        Put: {
          TableName,
          Item: { ...key(pk, t.id), data: { S: JSON.stringify(data) } },
          ConditionExpression: "attribute_not_exists(sk)",
        },
      })),
    );
    try {
      await db.send(
        new TransactWriteItemsCommand({
          TransactItems: writes,
          ClientRequestToken: hash(JSON.stringify(items)).slice(0, 36),
        }),
      );
    } catch (e) {
      // A lost response may have committed the entire chunk. Never overwrite a running task.
      const saved = await get("tasks", items[0].id);
      if (!saved || saved.batch !== batch || saved.pr !== items[0].pr) throw e;
    }
    return { batch };
  }
  const id = Date.now() + "-" + randomUUID();
  const task = makeTask(pr, id, Date.now());
  await put(
    "tasks",
    id,
    task,
    undefined,
    undefined,
    append ? { old: routine, next: { ...routine, scenarios } } : undefined,
  );
  return task;
}
export const creation = {
  replay: replay,
  pinRoutine: savePin,
  triggerRoutine: createTask,
  saveRoutine: createTask,
  createDay: createTask,
  create: createTask,
};
