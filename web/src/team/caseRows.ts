import type { Task } from "./client";
import { editScene } from "../../../src/domain/script-recipe.js";
type Report = NonNullable<Task["report"]>;
type Outcome = NonNullable<Report["cases"]>[number];
type Pending = NonNullable<Report["pending"]>[number];

export type CaseRow = {
  i: number;
  name: string;
  item?: Pending;
  c?: Outcome;
  steps?: string[];
  status: string;
  text: string;
};

const activity: Record<string, string> = {
  queued: "补测排队中",
  planning: "生成补测中",
  review: "待确认补测",
  confirmed: "待开始补测",
  approved: "等待补测",
  running: "补测中",
};
const outcomes: Record<string, string> = {
  passed: "补测通过",
  failed: "补测失败",
  skipped: "已跳过",
  blocked: "补测受阻",
  cancelled: "补测已取消",
  partial: "补测未完成",
};
export const final = (result?: string) =>
  ["passed", "failed", "skipped"].includes(result || "");

function planned(t: Task) {
  const groups: { name: string; steps: string[]; start: number }[] = [];
  for (const [start, s] of (t.planInputs || t.report?.inputs || []).entries()) {
    const name = s.caseName || "基础检查";
    if (groups.at(-1)?.name !== name) groups.push({ name, steps: [], start });
    groups
      .at(-1)!
      .steps.push([s.site, s.label || s.target || s.action].join(" · "));
  }
  return groups;
}

export function caseRows(t: Task, labels: Record<string, string>) {
  const pending = t.report?.pending || [];
  const cases = t.report?.cases || [];
  const plan = planned(t);
  const rows: CaseRow[] = [];
  function addPending(item: Pending, i: number, c?: Outcome) {
    const result = item.result || "";
    const retained = c?.finalStatus === "failed" && final(result);
    const text = retained
      ? "验证失败"
      : item.manual
        ? result === "passed"
          ? "人工通过"
          : "人工失败"
        : item.active
          ? activity[result] || "补测中"
          : outcomes[result] ||
            (item.original
              ? item.original === "failed"
                ? "失败 · 待重测"
                : "受阻 · 待重测"
              : editScene(t, item)
                ? "可自动补测"
                : "待补充");
    rows.push({
      item,
      i,
      c,
      name: c?.name || item.name,
      text:
        t.stable && item.original && !item.active && !item.manual
          ? (
              {
                passed: "通过",
                failed: "失败",
                blocked: "受阻",
                skipped: "已跳过",
              } as Record<string, string>
            )[c?.finalStatus || result || item.original] || text
          : text,
      status: retained ? "failed" : result || item.original || "review",
    });
  }
  cases.forEach((entry, n) => {
    const g = plan[n];
    // Infer old step ranges only if the entire original plan matches the report.
    const c =
      entry.start === undefined &&
      g &&
      plan.length === cases.length &&
      plan.every((p, j) => p.name === cases[j].name) &&
      t.report?.steps?.length === t.planInputs?.length
        ? { ...entry, start: g.start, end: g.start + g.steps.length }
        : entry;
    const i = pending.findIndex((p) => p.caseIndex === n);
    if (i >= 0) addPending(pending[i], i, c);
    else
      rows.push({
        i: -n - 1,
        c,
        name: c.name,
        status: c.status,
        text:
          c.status === "passed"
            ? c.attempts > 1
              ? "重试通过"
              : "通过"
            : labels[c.status] || "未执行",
      });
  });
  if (!cases.length) {
    if (
      !plan.length &&
      ["review", "confirmed", "approved", "running"].includes(t.status)
    ) {
      const steps = t.legacySteps || t.report?.steps;
      if (steps?.length) plan.push({ name: "测试步骤", steps, start: 0 });
    }
    const live = Number(t.liveCase?.split(" · ")[0]);
    plan.forEach(({ name, steps }, n) => {
      let text = labels[t.status] || "未执行";
      if (t.status === "running")
        text =
          live === n + 1 || plan.length === 1
            ? "执行中"
            : live > n + 1
              ? "等待结果"
              : live
                ? "待执行"
                : "等待进度";
      if (t.status === "confirmed") text = "待开始";
      if (
        ["failed", "blocked", "partial", "completed", "passed"].includes(
          t.status,
        )
      )
        text = "暂无结果";
      rows.push({ i: -n - 1, name, steps, status: t.status, text });
    });
  }
  pending.forEach((item, i) => {
    if (item.caseIndex === undefined || !cases[item.caseIndex])
      addPending(item, i);
  });
  return rows;
}
