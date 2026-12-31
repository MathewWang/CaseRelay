import { clean } from "./conversation.mjs";
import { present } from "./followup.mjs";
import { TransactWriteItemsCommand } from "@aws-sdk/client-dynamodb";
import { randomUUID } from "node:crypto";
import { check } from "./rules.mjs";
import { db, get, record, list } from "./store.mjs";
import { put } from "./task-write.mjs";
async function conversation(user, name, b) {
  const routines = "routines/" + user;

  const t = await get("tasks", b.id);
  check(t, "任务不存在");
  const root = t.parentId || t.id,
    pk = "chat/" + root;
  if (b.action === "messages") return (await list(pk, 100)).reverse();
  check(t.owner === user, "只有发起人可以操作");
  const text = clean(b.text, 600);
  check(text, "请输入内容");
  const at = Date.now(),
    id = at + "-" + randomUUID(),
    msg = { role: "user", id, at, text, taskId: t.id };
  if (b.action === "ask") {
    const device = await get("devices", t.device);
    check(device?.owner === user, "设备已断开");
    if (Number.isInteger(b.focus)) {
      const item = present(t).report?.pending?.[b.focus];
      if (item) {
        msg.index = b.focus;
        msg.text = clean(item.name, 100) + " · " + text;
      }
    }
    const queued = {
      ...msg,
      root,
      device: t.device,
      projectId: t.projectId,
    };
    await db.send(
      new TransactWriteItemsCommand({
        TransactItems: [
          { Put: record(pk, id, { ...msg, pending: true }) },
          { Put: record("questions/" + t.device, id, queued) },
        ],
      }),
    );
    return { id };
  }
  check(text.length <= 180, "操作说明最多 180 字");
  if (b.action === "remember") {
    const routine = t.routineId && (await get(routines, t.routineId));
    check(
      routine && routine.revision === t.revision,
      "请从最新固定任务中保存规则",
    );
    const goal = routine.goal + "。" + text;
    check(goal.length <= 180, "合并后超过 180 字，请在固定任务中精简目标");
    const next = {
      ...routine,
      revision: randomUUID(),
      goal,
      confirmedId: undefined,
      draftId: undefined,
      sourceId: undefined,
      reuseId: undefined,
      generated: undefined,
    };
    await db.send(
      new TransactWriteItemsCommand({
        TransactItems: [
          { Put: record(routines, routine.id, next, routine) },
          {
            Put: record(pk, id, {
              ...msg,
              text: "已保存到固定任务，下一次重新生成用例 · " + text,
            }),
          },
        ],
      }),
    );
    return {};
  }
  if (b.action === "skipLive") {
    check(
      !t.parentId &&
        !t.dataPlan &&
        t.status === "running" &&
        t.liveCase &&
        t.liveCase === b.liveCase &&
        !t.skipCase,
      "用例已切换或无法跳过，请刷新",
    );
    await put(
      "tasks",
      t.id,
      { ...t, skipCase: t.liveCase },
      t,
      undefined,
      undefined,
      { ...msg, text: "请求在安全步骤间跳过当前用例 · " + text },
    );
    return {};
  }
  check(
    ["planning", "queued", "review"].includes(t.status) &&
      !t.sourceId &&
      !t.reuseId &&
      !t.dataPlan &&
      !t.scenarios?.length,
    "当前方案无法直接修改",
  );
  const instruction = [t.instruction, text].filter(Boolean).join("；");
  check(instruction.length <= 600, "补充要求过长");
  await put(
    "tasks",
    t.id,
    {
      ...t,
      status: "queued",
      report: undefined,
      loadScope: undefined,
      discovery: false,
      instruction,
      updated: at,
      progress: "已补充要求，等待重新生成",
    },
    t,
    undefined,
    undefined,
    { ...msg, text: "调整用例 · " + text },
  );
  return {};
}
export const chat_actions = {
  messages: conversation,
  ask: conversation,
  revisePlan: conversation,
  skipLive: conversation,
  remember: conversation,
};
