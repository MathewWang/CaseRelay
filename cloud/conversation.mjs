// Only the visible task record and explicit messages belong in this log.
export function clean(value, limit = 800) {
  return String(value ?? "")
    .replace(
      /(?:Bearer\s+|(?:password|密码|验证码|密钥|secret|authorization|api[_-]?key|token|cookie)\s*[:：=]?\s*)[^\s，。]+/gi,
      "[已隐藏]",
    )
    .replace(/https?:\/\/[^\s]+/gi, "[链接]")
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]+/gi, "[邮箱]")
    .replace(/\b(?:\d[ -]?){11,19}\b/g, "[号码]")
    .replace(/\b(?:gh[pousr]_|sk-|AKIA|eyJ)[\w./+-]{10,}/g, "[已隐藏]")
    .trim()
    .slice(0, limit);
}
const stage = {
  queued: "正在等待设备生成用例",
  planning: "正在生成测试方案",
  review: "用例已生成，等待确认",
  confirmed: "已确认用例，等待手动开始",
  approved: "已请求开始测试",
  running: "开始执行",
  blocked: "需要处理",
  failed: "测试失败",
  passed: "测试通过",
  partial: "部分已测",
  completed: "已完成",
  cancelled: "已取消",
};
export function eventFor(t, old, parent) {
  if (t.status === old?.status && t.progress === old?.progress && !t.chatEvent)
    return;
  const item = parent?.report?.pending?.[t.itemIndex];
  const detail =
    t.chatEvent ||
    (!old && item
      ? item.note || "自动查找补测条件"
      : t.status === "review"
        ? t.report?.summary
        : !old
          ? t.goal
          : t.progress);
  return {
    role:
      t.chatEvent ||
      (!old && item) ||
      ["confirmed", "approved"].includes(t.status)
        ? "user"
        : "system",
    text: clean(
      [t.parentId ? t.title : "", t.chatEvent ? "" : stage[t.status], detail]
        .filter(Boolean)
        .join(" · "),
    ),
    taskId: t.id,
    index: t.itemIndex,
  };
}
export function brief(t) {
  return clean(
    [
      t.title,
      t.goal,
      t.status,
      t.progress,
      t.report?.summary,
      ...(t.report?.cases || []).map((c) =>
        [c.name, c.status, c.reason].join(" "),
      ),
      ...(t.report?.pending || []).map((i) =>
        [i.name, i.expected, i.result, i.note || i.needs].join(" "),
      ),
      t.report?.analysis,
      t.report?.error,
    ]
      .filter(Boolean)
      .join("\n"),
    4000,
  );
}
