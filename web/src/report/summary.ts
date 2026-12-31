import type { Run, Group } from "../types";
import { stamp, note } from "../workspace";
export async function copyReport(r: Run) {
  const id = r.id;
  await navigator.clipboard.writeText(
    [
      r.title,
      stamp(id),
      r.scope,
      r.demo ? "本地示例" : "部署版本未核实",
      r.analysis || "",
      ...(r.pending || []).map((c) => "未执行 · " + c.name + " / " + c.needs),
      ...(r.cases || []).map((g) => g.name + " · " + caseStatus(g)),
      ...r.results.map((c) => {
        const diag = [
          ...(c.diagnostics?.networkErrors || []).slice(0, 2),
          ...(c.diagnostics?.consoleErrors || []).slice(0, 1),
        ];
        return (
          (c.skipped ? "跳过 " : c.ok ? "✓ " : "✗ ") +
          c.label +
          " " +
          (c.error || "") +
          (diag.length ? " [" + diag.join("; ") + "]" : "")
        );
      }),
    ].join("\n"),
  );
  note("已复制，可粘贴到飞书");
}
export function caseStatus(g: Group) {
  const n = g.attempts?.length || 0;
  return {
    passed: n > 1 ? "重试通过 · 第 " + n + " 次" : "通过",
    failed: n ? "失败 · " + n + "/3" : "失败 · 历史记录",
    blocked: "阻塞",
    running: "执行中 · " + n + "/3",
    skipped: "已跳过",
    idle: "未执行",
  }[g.status];
}
