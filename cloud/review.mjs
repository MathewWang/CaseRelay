import { checkDataPlan } from "../src/domain/test-data.js";
import { validate } from "../src/domain/plan.js";
import { validateBlind } from "../src/domain/blind.js";
import { groupCases } from "../src/domain/cases.js";

export function confirmPlan(task, edits) {
  if (task.status !== "review" || !task.report?.steps?.length)
    throw Error("仅待确认的用例可以确认");
  let report = task.report;
  if (edits !== undefined) {
    if (!task.report.inputs) throw Error("旧版方案请刷新后再编辑");
    const steps = validate(edits, task.sites);
    if (task.report.blind) validateBlind(steps);
    for (const { start, end } of groupCases(steps)) {
      const part = steps.slice(start, end);
      if (part[0].action !== "open" || !part.some((s) => s.action === "see"))
        throw Error("每条用例需从打开站点开始，并包含可见文字验证");
    }
    report = {
      ...report,
      inputs: steps,
      steps: steps.map((s) => s.site + " · " + s.caseName + " · " + s.label),
    };
  }
  if (report.inputs) checkDataPlan(report.inputs, task.dataPlan);
  return {
    ...task,
    report,
    confirmedAt: Date.now(),
    status: "confirmed",
    progress: "用例已确认，等待手动开始测试",
  };
}
export function matchesRoutine(task, r) {
  return (
    r &&
    task.routineId === r.id &&
    task.revision === r.revision &&
    task.device === r.device &&
    task.projectId === r.projectId &&
    task.goal === r.goal &&
    (task.dataPlan || "") === (r.dataPlan || "") &&
    JSON.stringify(task.sites) === JSON.stringify(r.sites)
  );
}

// Pinning only copies configuration. A new draft must be reviewed before it can run.
export function pinRoutine(task, user, device, revision) {
  const target = (device?.projects || [device]).find(
    (p) => p && p.projectId === task?.projectId,
  );
  if (
    !task ||
    task.owner !== user ||
    task.routineId ||
    task.parentId ||
    device?.owner !== user ||
    device.id !== task.device ||
    !target ||
    !task.sites.length ||
    !task.sites.every((k) => target.sites.includes(k)) ||
    (task.pr && !target.repo)
  )
    throw Error("只能固定本人已关联项目中的常规任务，请检查设备和站点");
  const pr = task.pr || 0;
  const blind = !pr && !task.dataPlan;
  const fallback = pr
    ? "PR #" + pr + " 变更回归"
    : blind
      ? "检查主要标题和刷新后可见性"
      : "按构造说明验证完整业务流程并清理测试数据";
  const title =
    (pr ? "PR #" + pr + " · " : "") +
    (task.goal ||
      task.report?.inputs?.[0]?.caseName ||
      task.report?.changes?.[0]?.title ||
      (pr ? "变更回归" : task.dataPlan ? "自建数据回归" : "只读回归"));
  return {
    id: "pin-" + task.id,
    originId: task.id,
    revision,
    device: task.device,
    projectId: target.projectId,
    project: target.project,
    sites: task.sites,
    pr,
    repo: pr ? target.repo : undefined,
    readOnlyBlind: blind,
    title: Array.from(title).slice(0, 60).join(""),
    goal: task.goal || fallback,
    dataPlan: task.dataPlan || "",
    reuseId:
      task.report?.steps?.length && task.status !== "cancelled"
        ? task.id
        : undefined,
  };
}

// Planning uses the original task's runner mode. Keep the routine identity
// on the stored task and on execution, so its confirmed proposal is retained.
export function runnerWork({ report, ...task }) {
  if (task.status === "queued" || task.status === "planning") {
    if (task.reuseId) task.sourceId = task.reuseId;
    if (task.readOnlyBlind) delete task.routineId;
  }
  return task;
}
