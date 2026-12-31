import type { Task } from "./client";
export function state(t: Task, labels: Record<string, string>) {
  if (t.followUp === "review") return "待确认补测用例";
  if (t.followUp === "confirmed") return "待开始补测";
  if (t.followUp) return "补测" + (labels[t.followUp] || "进行中");
  return (
    t.actionHint ||
    (t.status === "partial" ? "待补充测试条件" : labels[t.status] || t.status)
  );
}
