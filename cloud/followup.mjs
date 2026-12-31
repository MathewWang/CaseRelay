import { editScene } from "../src/domain/script-recipe.js";
// Keep the original evidence and pending indices stable across follow-up attempts.
export const finalItem = (item) =>
  ["passed", "failed", "skipped"].includes(item.result);
export function unresolved(task) {
  return (task.report?.pending || []).filter((item) => !finalItem(item)).length;
}

// Project historical results without rewriting their evidence. Existing indices stay stable.
export function actionable(task) {
  if (
    task.parentId ||
    task.dataPlan ||
    !["failed", "blocked", "completed", "partial"].includes(task.status) ||
    !task.report?.cases?.length
  )
    return task;
  const next = structuredClone(task),
    pending = (next.report.pending ??= []);
  next.report.cases.forEach((c, index) => {
    if (
      !["blocked", "failed"].includes(c.status) ||
      pending.some((i) => i.caseIndex === index)
    )
      return;
    pending.push({
      caseIndex: index,
      name: c.name,
      expected: c.name,
      needs: c.reason || "重新检查该用例",
      original: c.status,
    });
  });
  return next;
}
function hint(t) {
  if (t.finishNote || (t.status === "completed" && !unresolved(t))) return;
  const reasons = [
    t.progress,
    t.report?.error,
    ...(t.report?.cases || []).map((c, n) =>
      effective(c, n, t.report.pending || []) === "blocked" ? c.reason : "",
    ),
  ].join(" ");
  if (/会话已过期|请重新登录|登录失效|未登录|登录已过期/.test(reasons))
    return "待重新登录";
  if (/Agent.*(异常|超时|离线)|设备离线|Runner.*离线/i.test(reasons))
    return "Agent 执行异常";
  if (t.report?.pending?.some((i) => !finalItem(i) && i.original))
    return "待重测";
  if (
    t.report?.pending?.some(
      (i) => !finalItem(i) && !i.active && editScene(t, i),
    )
  )
    return "可自动补测";
  if (unresolved(t)) return "待补充测试条件";
}
export function present(task) {
  const next = actionable(task);
  if (
    next.parentId ||
    !["failed", "blocked", "partial", "completed"].includes(next.status)
  )
    return next;
  const view = summarize(next);
  const remaining = unresolved(next);
  const status = view.hasFailure
    ? "failed"
    : remaining
      ? view.hasBlock
        ? "blocked"
        : "partial"
      : next.status;
  return {
    ...next,
    remaining,
    actionHint: next.stable && view.hasFailure ? undefined : hint(next),
    followUp: followUpStatus(next.report),
    hasFailure: view.hasFailure,
    hasBlock: view.hasBlock,
    status,
    progress: next.report?.cases?.length ? view.progress : next.progress,
  };
}
export function summarize(task) {
  const cases = task.report?.cases || [],
    items = task.report?.pending || [];
  const results = cases.map((c, n) => effective(c, n, items));
  results.push(
    ...items
      .filter((i) => i.caseIndex === undefined && finalItem(i))
      .map((i) => i.result),
  );
  const count = (status) => results.filter((s) => s === status).length;
  const left = unresolved(task);
  const failed =
    count("failed") || (!cases.length && task.status === "failed" ? 1 : 0);
  const blocked =
    count("blocked") || (!cases.length && task.status === "blocked" ? 1 : 0);
  const skipped = count("skipped");
  const progress = [
    `通过 ${count("passed")} 条`,
    failed && `失败 ${failed} 条`,
    blocked && `阻塞 ${blocked} 条`,
    skipped && `跳过 ${skipped} 项`,
    !task.stable && left && `待处理 ${left} 项`,
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    ...task,
    updated: Date.now(),
    progress,
    hasIssues: !!(failed || blocked),
    hasFailure: !!failed,
    hasBlock: !!blocked,
    status: left ? task.status : "completed",
  };
}
export function settle(parent, child) {
  const next = structuredClone(parent);
  const item = next.report.pending[child.itemIndex];
  if (item?.childId !== child.id || !item.active) throw Error("补测记录已变更");
  item.active = false;
  item.limited = !!child.loadScope;
  item.result = child.status;
  item.note =
    child.status === "partial"
      ? child.report?.pending?.[0]?.needs
      : child.progress;
  if (child.loadScope)
    item.note =
      "仅检查页面加载，不核对数据准确性" + (item.note ? " · " + item.note : "");
  return summarize(next);
}

// Keep authoring work on the routine card. Older executed tasks can lack planRef.
export function isRoutinePlan(t) {
  return !!(
    t.routineId &&
    !t.sourceId &&
    !t.planRef &&
    ([
      "queued",
      "planning",
      "review",
      "confirmed",
      "cancelled",
      "archived",
    ].includes(t.status) ||
      (t.status === "blocked" && !t.report?.cases?.length))
  );
}
export function taskFilter(user, plans, runs) {
  const seen = new Set();
  const seenRuns = new Set();
  return (t) => {
    if (t.parentId) return false;
    if (t.routineId) {
      if (isRoutinePlan(t)) {
        if (
          t.owner === user &&
          !seen.has(t.routineId) &&
          !["archived", "cancelled"].includes(t.status)
        ) {
          seen.add(t.routineId);
          const {
            id,
            routineId,
            revision,
            device,
            projectId,
            sites,
            status,
            title,
            created,
            owner,
          } = t;
          plans.push({
            id,
            routineId,
            revision,
            device,
            projectId,
            sites,
            status,
            title,
            created,
            owner,
          });
        }
      } else if (runs && t.owner === user && !seenRuns.has(t.routineId)) {
        seenRuns.add(t.routineId);
        runs.push(t);
      }
      return false;
    }
    return true;
  };
}
export function followUpStatus(report) {
  const active = (report?.pending || []).filter((i) => i.active);
  return [
    "review",
    "confirmed",
    "running",
    "approved",
    "planning",
    "queued",
  ].find((status) => active.some((i) => i.result === status));
}

export function loadScope(task, item, note) {
  const simple =
    /^(?:我只想|只需|仅需|只要|只|仅)?(?:检查|验证|确认|看)?(?:各个|每个|这些|所有|各)?页面(?:能|可以|是否|可)?正常(?:加载|打开|显示)(?:就行了?|即可|就好|就可以了?)?[啊吧。！!]*$/.test(
      note.replace(/\s/g, ""),
    );
  return !task.dataPlan && simple
    ? [item.name, item.expected]
        .map((t) =>
          String(t || "")
            .trim()
            .slice(0, 160),
        )
        .join("。")
    : undefined;
}

function effective(c, n, items) {
  const i = items.find((i) => i.caseIndex === n);
  if (i?.result === "passed" && !(c.status === "failed" && i.limited))
    return "passed";
  if (i?.result === "failed") return "failed";
  if (i?.result === "skipped" && c.status === "blocked") return "skipped";
  return c.status;
}

export function detail(task) {
  const t = present(task);
  if (!t.report?.cases) return t;
  return {
    ...t,
    report: {
      ...t.report,
      cases: t.report.cases.map((c, n) => ({
        ...c,
        finalStatus: effective(c, n, t.report.pending || []),
      })),
    },
  };
}
