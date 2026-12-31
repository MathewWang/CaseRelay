import type { Task } from "./client";
export function state(t: Task, labels: Record<string, string>) {
  if (t.followUp === "review") return "补测待确认";
  if (t.followUp === "confirmed") return "补测待执行";
  if (t.followUp) return "补测中";
  if (t.actionHint === "待重新登录" || t.actionHint === "Agent 执行异常")
    return t.actionHint;
  return labels[t.status] || t.status;
}
