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
