import { createHash } from "node:crypto";
export function check(ok, msg = "操作未授权") {
  if (!ok) throw new Error(msg, { cause: "public" });
}
export const hash = (s) => createHash("sha256").update(s).digest("hex");
export const short = (s) =>
  String(s || "")
    .trim()
    .slice(0, 180);
export const statuses = {
  queued: ["planning", "blocked"],
  planning: ["review", "blocked"],
  approved: ["running", "blocked", "review"],
  running: ["running", "passed", "failed", "blocked", "partial", "completed"],
};
