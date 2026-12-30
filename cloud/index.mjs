import { discoveryItem } from "../src/domain/discovery.js";
import {
  appendScenario,
  confirmPlan,
  matchesRoutine,
  pinRoutine,
  runnerWork,
} from "./review.mjs";
import {
  taskFilter,
  loadScope,
  followUpStatus,
  finalItem,
  unresolved,
  summarize,
  settle,
} from "./followup.mjs";
import {
  DynamoDBClient,
  TransactWriteItemsCommand,
  GetItemCommand,
  PutItemCommand,
  QueryCommand,
  DeleteItemCommand,
} from "@aws-sdk/client-dynamodb";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
import { randomBytes, randomUUID, createHash } from "node:crypto";
const db = new DynamoDBClient({}),
  s3 = new S3Client({});
const TableName = process.env.TABLE,
  Bucket = process.env.BUCKET;
const key = (pk, sk) => ({ pk: { S: pk }, sk: { S: sk } });
const decode = (item) => item && JSON.parse(item.data.S);
async function get(pk, sk) {
  return decode(
    (
      await db.send(
        new GetItemCommand({
          TableName,
          Key: key(pk, sk),
          ConsistentRead: true,
        }),
      )
    ).Item,
  );
}
function record(pk, sk, value, previous) {
  const data = JSON.stringify(value);
  check(Buffer.byteLength(data) < 350000, "任务内容过大");
  const item = { TableName, Item: { ...key(pk, sk), data: { S: data } } };
  if (previous) {
    item.ConditionExpression = "#d=:prev";
    item.ExpressionAttributeNames = { "#d": "data" };
    item.ExpressionAttributeValues = {
      ":prev": { S: JSON.stringify(previous) },
    };
  }
  return item;
}
async function put(pk, sk, value, previous, parentChange, routineChange) {
  const item = record(pk, sk, value, previous);
  if (pk === "tasks") {
    const Key = key("queue/" + value.device, sk);
    const queue = statuses[value.status]
      ? {
          Put: {
            TableName,
            Item: {
              ...Key,
              data: {
                S: JSON.stringify({
                  id: sk,
                  status: value.status,
                  projectId: value.projectId,
                }),
              },
            },
          },
        }
      : { Delete: { TableName, Key } };
    const TransactItems = [{ Put: item }, queue];
    if (
      value.parentId &&
      ["cancelled", "blocked", "partial", "passed", "failed"].includes(
        value.status,
      )
    ) {
      const parent = await get("tasks", value.parentId);
      parentChange = { old: parent, next: settle(parent, value) };
    }
    if (value.parentId && !parentChange && previous?.status !== value.status) {
      const parent = await get("tasks", value.parentId);
      const next = structuredClone(parent);
      const item = next.report.pending[value.itemIndex];
      check(item?.active && item.childId === value.id, "补测记录已变更");
      item.result = value.status;
      parentChange = { old: parent, next };
    }
    if (parentChange)
      TransactItems.push({
        Put: record(
          "tasks",
          parentChange.old.id,
          parentChange.next,
          parentChange.old,
        ),
      });
    const partition = "routines/" + value.owner;
    if (
      value.routineId &&
      !value.sourceId &&
      ["review", "cancelled"].includes(value.status)
    ) {
      const r = await get(partition, value.routineId);
      if (matchesRoutine(value, r)) {
        if (
          value.status === "review" &&
          JSON.stringify(value.scenarios || []) ===
            JSON.stringify(r.scenarios || [])
        )
          routineChange = { old: r, next: { ...r, draftId: sk } };
        else if (r.draftId === sk)
          routineChange = { old: r, next: { ...r, draftId: undefined } };
      }
    }
    if (routineChange) {
      const { old, next } = routineChange;
      const priorId =
        value.status === "confirmed"
          ? old.confirmedId
          : value.status === "review"
            ? old.draftId
            : null;
      if (priorId && priorId !== sk) {
        const prior = await get("tasks", priorId);
        if (
          prior &&
          prior.status === value.status &&
          prior.owner === value.owner &&
          matchesRoutine(prior, old)
        ) {
          TransactItems.push({
            Put: record(
              "tasks",
              priorId,
              {
                ...prior,
                status: "archived",
                progress: "已有新版用例，原方案已存档",
              },
              prior,
            ),
          });
        }
      }
      TransactItems.push({
        Put: record(partition, old.id, next, old),
      });
    }
    await db.send(new TransactWriteItemsCommand({ TransactItems }));
  } else await db.send(new PutItemCommand(item));
}
const projectKey = (t) => t.device + "/" + (t.projectId || "default");
async function list(
  pk,
  limit = 100,
  oldest = false,
  prefix = "",
  scope = "",
  include = () => true,
) {
  const result = [];
  let cursor;
  do {
    const page = await db.send(
      new QueryCommand({
        TableName,
        KeyConditionExpression: prefix
          ? "pk=:pk AND begins_with(sk,:prefix)"
          : "pk=:pk",
        ExpressionAttributeValues: {
          ":pk": { S: pk },
          ...(prefix ? { ":prefix": { S: prefix } } : {}),
        },
        Limit: scope ? Math.min(limit, 100) : limit - result.length,
        ScanIndexForward: oldest,
        ExclusiveStartKey: cursor,
        ConsistentRead: true,
      }),
    );
    for (const item of page.Items) {
      const row = decode(item);
      if ((!scope || projectKey(row) === scope) && include(row))
        result.push(row);
      if (result.length === limit) break;
    }
    cursor = page.LastEvaluatedKey;
  } while (cursor && result.length < limit);
  return result;
}
function check(ok, msg = "操作未授权") {
  if (!ok) throw new Error(msg, { cause: "public" });
}
const hash = (s) => createHash("sha256").update(s).digest("hex");
const short = (s) =>
  String(s || "")
    .trim()
    .slice(0, 180);
const statuses = {
  queued: ["planning", "blocked"],
  planning: ["review", "blocked"],
  approved: ["running", "blocked"],
  running: ["running", "passed", "failed", "blocked", "partial"],
};
const publicDevice = ({ digest, ...d }) => d;
const evidenceKey = (id, n) => "evidence/" + id + "/" + n + ".png";
async function team(user, name, b) {
  const routines = "routines/" + user;
  switch (b.action) {
    case "list": {
      check(!b.batch || /^\d{13}-[a-f0-9]{24}$/.test(b.batch));
      const scope = b.scope || "";
      check(typeof scope === "string" && scope.length <= 200);
      const routinePlans = [];
      const [templates, devices, archived, tasks] = await Promise.all([
        list(routines, 10000),
        list("devices", 10000),
        list("archivedProjects", 10000),
        list(
          "tasks",
          b.batch ? 10000 : 100,
          false,
          b.batch,
          scope,
          taskFilter(user, routinePlans),
        ),
      ]);
      return {
        archived,
        user,
        name,
        routines: templates.filter((r) => !scope || projectKey(r) === scope),
        devices: devices.map(publicDevice),
        routinePlans,
        tasks: tasks.map(
          ({
            report,
            planInputs,
            legacySteps,
            baseInputs,
            scenarios,
            ...task
          }) => ({
            ...task,
            followUp: followUpStatus(report),
            ...(!task.parentId &&
            ["partial", "failed", "blocked"].includes(task.status)
              ? {
                  remaining: unresolved({ report }),
                  ...(task.status === "partial"
                    ? { progress: summarize({ ...task, report }).progress }
                    : {}),
                }
              : {}),
          }),
        ),
      };
    }
    case "register": {
      const token = randomBytes(32).toString("hex");
      const d = {
        id: randomUUID(),
        owner: user,
        name,
        project: short(b.project),
        repo: short(b.repo),
        sites: b.sites.filter((s) => ["admin", "web"].includes(s)),
        ...(b.projectId ? { projectId: short(b.projectId) } : {}),
        digest: hash(token),
        seen: 0,
      };
      check(d.project && d.sites.length, "请先配置测试站点");
      await put("devices", d.id, d);
      return { device: publicDevice(d), token };
    }
    case "revoke": {
      const d = await get("devices", b.device);
      check(d && d.owner === user);
      // Keep project history discoverable after the execution device is removed.
      for (const p of d.projects || [d]) {
        const ref = {
          device: d.id,
          projectId: p.projectId,
          project: p.project,
        };
        await put("archivedProjects", projectKey(ref), ref);
      }
      await db.send(
        new DeleteItemCommand({ TableName, Key: key("devices", d.id) }),
      );
      return {};
    }
    case "routines":
      return { routines: await list(routines, 10000) };
    case "deleteRoutine": {
      check(typeof b.id === "string" && b.id);
      await db.send(
        new DeleteItemCommand({ TableName, Key: key(routines, b.id) }),
      );
      return {};
    }
    case "supplement":
    case "skipPending":
    case "finish": {
      const old = await get("tasks", b.id);
      check(
        old &&
          old.owner === user &&
          !old.parentId &&
          ["partial", "failed", "blocked"].includes(old.status),
        "当前任务不可补测",
      );
      const next = structuredClone(old);
      next.report ??= {};
      const items = (next.report.pending ??= []);
      const item = items[b.index];
      const note = short(b.note);
      if (b.action === "finish") {
        check(!items.some((i) => i.active), "请先完成或取消正在进行的补测");
        check(note, "请填写结束原因");
        for (const i of items)
          if (!finalItem(i)) Object.assign(i, { result: "skipped", note });
        next.finishNote = note;
      } else {
        check(
          Number.isInteger(b.index) && item && !item.active && !finalItem(item),
          "此项已处理，请刷新",
        );
        if (b.action === "supplement") {
          const d = await get("devices", old.device);
          const target = (d?.projects || [d]).find(
            (p) => p && p.projectId === old.projectId,
          );
          check(
            d?.owner === user &&
              target &&
              old.sites.every((s) => target.sites.includes(s)),
            "原设备已解绑，请重新关联或跳过该项",
          );
          const { device, project, projectId, pr, sites } = old;
          const id = Date.now() + "-" + randomUUID();
          const task = {
            id,
            parentId: old.id,
            loadScope: loadScope(old, item, note),
            discovery: !note && discoveryItem(old, item),
            dataPlan: old.dataPlan,
            readOnlyBlind:
              old.readOnlyBlind || (!old.pr && !old.routineId && !old.dataPlan),
            itemIndex: b.index,
            created: Date.now(),
            owner: user,
            name,
            device,
            project,
            projectId,
            pr,
            sites:
              !old.pr &&
              !old.routineId &&
              !old.dataPlan &&
              old.sites.includes(item.name?.split(" · ")[0])
                ? [item.name.split(" · ")[0]]
                : sites,
            title: "补测 · " + short(item.name),
            goal:
              short(item.name) +
              "。预期 " +
              short(item.expected) +
              "。缺少 " +
              short(item.needs) +
              "。补充 " +
              (note || "从当前页面查找可用条件"),
            originalSha: old.report?.changes?.[0]?.sha,
            status: "queued",
          };
          Object.assign(item, {
            childId: id,
            active: true,
            result: "queued",
            note,
          });
          await put("tasks", id, task, undefined, { old, next });
          return task;
        }
        check(note, "请填写跳过原因");
        Object.assign(item, { result: "skipped", note });
      }
      const updated = summarize(next);
      await put("tasks", old.id, updated, old);
      return updated;
    }
    case "replay": {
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
    case "pinRoutine": {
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
    case "triggerRoutine":
    case "saveRoutine":
    case "createDay":
    case "create": {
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
        check(
          sites.length === routine.sites.length,
          "站点已变更，请编辑固定任务",
        );
      const dataPlan = String(b.dataPlan ?? "").trim();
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
        goal: short(b.goal),
        ...(trigger
          ? {
              readOnlyBlind: routine.readOnlyBlind,
              scenarios,
              scenarioOffset: basePlan?.scenarios?.length || 0,
              baseInputs: basePlan?.planInputs || basePlan?.report?.inputs,
              reuseId:
                basePlan?.id ||
                (refresh && !append ? undefined : routine.reuseId),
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
          if (!saved || saved.batch !== batch || saved.pr !== items[0].pr)
            throw e;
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
    case "detail": {
      const task = await get("tasks", b.id);
      check(task, "任务不存在");
      return task;
    }
    case "confirm":
    case "approve": {
      const task = await get("tasks", b.id);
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
            (!r.confirmedId || r.confirmedId < task.id),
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
    case "start":
    case "startRoutine": {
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
        check(
          !last || !statuses[last.status],
          "此固定任务正在执行，请查看进度",
        );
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
        planRef: task.id,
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
    case "cancel": {
      const task = await get("tasks", b.id);
      check(
        task?.owner === user &&
          (["queued", "planning", "review"].includes(task.status) ||
            (task.status === "confirmed" &&
              (!task.routineId || task.sourceId))),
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
    case "image": {
      const task = await get("tasks", b.id);
      check(task && task.report?.images?.includes(b.index));
      const file = await s3.send(
        new GetObjectCommand({ Bucket, Key: evidenceKey(task.id, b.index) }),
      );
      return { png: await file.Body.transformToString("base64") };
    }
  }
  check(false);
}
async function runner(token, b) {
  const d = await get("devices", b.device);
  check(d && typeof token === "string" && hash(token) === d.digest);
  if (b.action === "configure") {
    check(Number.isInteger(b.limit) && b.limit >= 1 && b.limit <= 4);
    check(Array.isArray(b.projects) && b.projects.length);
    const projects = b.projects.map((p) => {
      check(/^(default|[a-f0-9-]{36})$/.test(p.projectId) && short(p.project));
      const sites = ["web", "admin"].filter((k) => p.sites?.includes(k));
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
            !statuses[task.status] ||
            (task.scenarios?.length && !b.scenarios) ||
            (task.planRef && !b.separateStart)
          )
            return null;
          return runnerWork(task);
        }),
      );
      return { tasks: work.filter(Boolean) };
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
  check(task && task.device === d.id);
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
  const updated = {
    ...task,
    status: b.status,
    updated: Date.now(),
    progress: short(b.progress),
    report: b.report || task.report || {},
  };
  await put("tasks", task.id, updated, task);
  return {};
}
export async function handler(event) {
  try {
    const body = JSON.parse(event.body);
    const claims = event.requestContext.authorizer?.jwt?.claims;
    let data;
    if (event.routeKey === "POST /team") {
      check(claims?.sub && claims.token_use === "id");
      data = await team(claims.sub, claims["cognito:username"], body);
    } else {
      check(event.routeKey === "POST /runner");
      data = await runner(event.headers.authorization?.split(" ")[1], body);
    }
    return {
      statusCode: 200,
      headers: {
        "cache-control": "no-store",
        "content-type": "application/json",
      },
      body: JSON.stringify(data),
    };
  } catch (e) {
    return {
      statusCode: e.cause === "public" ? 403 : 400,
      body: JSON.stringify({
        error: e.cause === "public" ? e.message : "处理失败，请刷新后重试",
      }),
    };
  }
}
