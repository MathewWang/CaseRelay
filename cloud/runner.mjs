import { recoveryWork } from "./recovery.mjs";
import { publicDevice } from "./devices.mjs";
import { clean, brief } from "./conversation.mjs";
import { runnerWork } from "./review.mjs";
import { present } from "./followup.mjs";
import { TransactWriteItemsCommand } from "@aws-sdk/client-dynamodb";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";
import { check, hash, short, statuses } from "./rules.mjs";
import { db, TableName, key, get, record, list } from "./store.mjs";
import { put } from "./task-write.mjs";
import { s3, Bucket, evidenceKey } from "./evidence.mjs";
export async function runner(token, b) {
  const d = await get("devices", b.device);
  check(d && typeof token === "string" && hash(token) === d.digest);
  if (b.action === "configure") {
    check(Number.isInteger(b.limit) && b.limit >= 1 && b.limit <= 4);
    check(Array.isArray(b.projects) && b.projects.length);
    const projects = b.projects.map((p) => {
      check(/^(default|[a-f0-9-]{36})$/.test(p.projectId) && short(p.project));
      const sites = ["web", "admin", "ios", "android"].filter((k) =>
        p.sites?.includes(k),
      );
      check(sites.length);
      return {
        projectId: p.projectId,
        project: short(p.project),
        sites,
        repo: short(p.repo),
      };
    });
    check(new Set(projects.map((p) => p.projectId)).size === projects.length);
    check(
      (d.projects || []).every((p) =>
        projects.some((q) => q.projectId === p.projectId),
      ),
    );
    const updated = {
      ...d,
      ...projects[0],
      projects,
      ...(JSON.stringify(projects) !== JSON.stringify(d.projects)
        ? { backup: undefined, backupAt: undefined }
        : {}),
      limit: b.limit,
      seen: Date.now(),
    };
    await put("devices", d.id, updated, d);
    return { device: publicDevice(updated) };
  }
  if (b.action === "poll") {
    // Never dispatch work to a runner that lacks the execution guard.
    if (b.dataPolicy !== 1) {
      if (!d.upgradeRequired)
        await put("devices", d.id, { ...d, upgradeRequired: true, seen: 0 }, d);
      return { tasks: [], upgradeRequired: true };
    }
    if (b.multi) {
      const used =
        Number.isInteger(b.used) && b.used >= 0 && b.used <= 4 ? b.used : 0;
      if (d.upgradeRequired || Date.now() - d.seen > 45000 || d.used !== used)
        await put(
          "devices",
          d.id,
          { ...d, upgradeRequired: false, used, seen: Date.now() },
          d,
        );
      const tasks = await list("queue/" + d.id, 10000, true);
      const rank = { running: 0, planning: 1, approved: 2, queued: 3 };
      const picked = new Map();
      for (const t of tasks.sort((a, b) => rank[a.status] - rank[b.status])) {
        const pid = t.projectId || d.projectId || "default";
        if (!picked.has(pid)) picked.set(pid, t);
        if (picked.size === 4) break;
      }
      const work = await Promise.all(
        [...picked.values()].map(async (t) => {
          const task = await get("tasks", t.id);
          if (
            !task ||
            task.owner !== d.owner ||
            task.device !== d.id ||
            !statuses[task.status] ||
            (task.sites?.some((s) => s === "ios" || s === "android") &&
              !b.mobile) ||
            (task.scenarios?.length && !b.scenarios) ||
            (task.planRef && !b.separateStart)
          )
            return null;
          return b.cloudPlans
            ? recoveryWork(task, (id) => get("tasks", id))
            : runnerWork(task);
        }),
      );
      let question;
      if (b.chat) {
        const [q] = await list("questions/" + d.id, 1, true);
        if (q) {
          const t = await get("tasks", q.taskId);
          if (t?.owner === d.owner && t.device === d.id) {
            const history = (await list("chat/" + q.root, 12))
              .reverse()
              .filter((m) => m.at < q.at)
              .map((m) => [m.role, m.text]);
            question = { ...q, history, context: brief(present(t)) };
          }
        }
      }
      return { tasks: work.filter(Boolean), question };
    }
    if (Date.now() - d.seen > 45000)
      await put("devices", d.id, { ...d, seen: Date.now() }, d);
    const tasks = (await list("queue/" + d.id)).reverse();
    const task = tasks.find((t) => t.status !== "queued") || tasks[0];
    if (!task) return {};
    const saved = await get("tasks", task.id);
    if (!saved || saved.planRef || saved.scenarios?.length) return {};
    return { task: runnerWork(saved) };
  }
  const task = await get("tasks", b.id);
  check(task && task.device === d.id && task.owner === d.owner);
  if (b.action === "answer") {
    const inbox = "questions/" + d.id,
      q = await get(inbox, b.questionId);
    check(q && q.taskId === task.id && task.owner === d.owner);
    const pk = "chat/" + q.root,
      old = await get(pk, q.id);
    check(old?.pending);
    const at = Date.now(),
      id = at + "-" + randomUUID();
    await db.send(
      new TransactWriteItemsCommand({
        TransactItems: [
          { Delete: { TableName, Key: key(inbox, q.id) } },
          { Put: record(pk, q.id, { ...old, pending: false }, old) },
          {
            Put: record(pk, id, {
              id,
              at,
              role: "agent",
              text: clean(b.text, 1400),
              agent: clean(b.agent, 40),
              taskId: task.id,
              replyTo: q.id,
              index: q.index,
            }),
          },
        ],
      }),
    );
    return {};
  }
  if (b.action === "image") {
    check(
      task.status === "running" &&
        Number.isInteger(b.index) &&
        b.index >= 0 &&
        b.index < 3,
    );
    const Body = Buffer.from(b.png, "base64");
    check(
      Body.length <= 1500000 &&
        Body.subarray(0, 8).toString("hex") === "89504e470d0a1a0a",
    );
    await s3.send(
      new PutObjectCommand({
        Bucket,
        Key: evidenceKey(task.id, b.index),
        ContentType: "image/png",
        Body,
      }),
    );
    return {};
  }
  check(
    b.action === "update" && statuses[task.status]?.includes(b.status),
    "任务已更新",
  );
  check(
    (task.instruction || "") === (b.instruction || ""),
    "要求已变更，请重新领取",
  );
  if (task.scriptCheck && b.status === "review")
    check(
      b.report?.inputs?.some(
        (s) => s.action === "stage" && s.target === "revision",
      ),
      "请先更新本机 Runner",
    );
  const ctx = b.report?.context;
  if (b.status === "review" && ctx)
    check(
      [ctx.sites, ctx.session].every(
        (v) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v),
      ),
    );
  const reconfirm = task.status === "approved" && b.status === "review";
  if (reconfirm)
    check(
      ctx && task.planInputs?.length && b.report?.inputs?.length,
      "缺少可确认方案",
    );
  const updated = {
    ...task,
    ...(reconfirm
      ? {
          reconfirm: true,
          confirmedAt: undefined,
          planInputs: undefined,
          planRef: undefined,
        }
      : {}),
    ...(b.status === "review"
      ? {
          planContext: ctx
            ? {
                sites: ctx.sites,
                session: ctx.session,
                blind: !!b.report.blind,
              }
            : undefined,
        }
      : {}),
    liveCase: b.status === "running" ? short(b.liveCase) : undefined,
    skipCase:
      b.liveCase && task.skipCase === b.liveCase ? task.skipCase : undefined,
    status: b.status,
    updated: Date.now(),
    progress: short(b.progress),
    report: b.report || task.report || {},
  };
  await put("tasks", task.id, updated, task);
  return {
    storedResult: !!(
      task.status === "running" &&
      b.status !== "running" &&
      task.planInputs?.length &&
      b.report?.cases?.length
    ),
    storedPlan: !!(
      b.status === "review" &&
      updated.planContext &&
      updated.report?.inputs?.length
    ),
  };
}
