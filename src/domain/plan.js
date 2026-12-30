import { assert as ensure } from "../domain/validation.js";
export const maxSteps = 48;
export const actions = {
  open: "打开站点",
  reload: "刷新页面",
  click: "点击",
  fill: "填写",
  see: "验证可见",
  absent: "验证消失",
  enter: "按回车",
};
export function validate(steps, sites) {
  const seen = new Set();
  ensure(Array.isArray(steps), "测试步骤格式无效");
  ensure(
    steps.length <= maxSteps,
    `含菜单导航共 ${steps.length} 步，超过单次 ${maxSteps} 步上限，请缩小测试范围`,
  );
  ensure(
    steps.some((c) => c.action === "see"),
    "方案缺少可见性验证，请补充预期出现的页面文字",
  );
  return steps.map((c) => {
    const { site, action } = c;
    ensure(
      sites.includes(site) &&
        (action === "menu" || Object.hasOwn(actions, action)),
      "站点或动作无效",
    );
    if (action === "open") seen.add(site);
    ensure(seen.has(site), "每个站点需先打开再操作");
    const target = ["open", "reload", "enter"].includes(action)
      ? ""
      : String(c.target || "").trim();
    const value = action === "fill" ? String(c.value || "") : "";
    ensure(
      (target || ["open", "reload", "enter"].includes(action)) &&
        target.length <= 180 &&
        value.length <= 180,
      "请检查步骤文字",
    );
    ensure(
      action !== "fill" || !/密码|password|验证码|token/i.test(target),
      "请使用手动登录",
    );
    return {
      caseName:
        String(c.caseName || "业务流程")
          .trim()
          .slice(0, 90) || "业务流程",
      site,
      action,
      target,
      value,
      label:
        (action === "menu" ? "进入菜单" : actions[action]) +
        (target ? "「" + target + "」" : "") +
        (value ? " → " + value : ""),
    };
  });
}
