// Keep the original evidence and pending indices stable across follow-up attempts.
export const finalItem = (item) =>
  ["passed", "failed", "skipped"].includes(item.result);
export function unresolved(task) {
  return (task.report?.pending || []).filter((item) => !finalItem(item)).length;
}
export function summarize(task) {
  const cases = task.report?.cases || [];
  const items = task.report?.pending || [];
  const count = (status) =>
    cases.filter((c) => c.status === status).length +
    items.filter((i) => i.result === status).length;
  const left = unresolved(task);
  const failed = count("failed") || (task.status === "failed" ? 1 : 0);
  const blocked = count("blocked") || (task.status === "blocked" ? 1 : 0);
  const skipped = count("skipped");
  const progress = [
    `通过 ${count("passed")} 条`,
    failed && `失败 ${failed} 条`,
    blocked && `阻塞 ${blocked} 条`,
    skipped && `跳过 ${skipped} 项`,
    left && `待补充 ${left} 项`,
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    ...task,
    updated: Date.now(),
    progress,
    hasIssues: !!(failed || blocked),
    status: left ? task.status : "completed",
  };
}
export function settle(parent, child) {
  const next = structuredClone(parent);
  const item = next.report.pending[child.itemIndex];
  if (item?.childId !== child.id || !item.active) throw Error("补测记录已变更");
  item.active = false;
  item.result = child.status;
  item.note =
    child.status === "partial"
      ? child.report?.pending?.[0]?.needs
      : child.progress;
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
export function taskFilter(user, plans) {
  const seen = new Set();
  return (t) => {
    if (t.parentId) return false;
    if (!isRoutinePlan(t)) return true;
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
    return false;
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
