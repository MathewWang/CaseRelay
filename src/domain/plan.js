import { mobileSites, assert as ensure } from "../domain/validation.js";
export const mobileNavigation =
  /^(首页|主页|发现|探索|推荐|分类|更多分类|热门|榜单|详情|查看详情|搜索|返回|Home|Discover|Explore|Feed|Categories|Details|View details|Search|Back)$/i;
export const maxSteps = 48;
export const accountMarkers = {
  username: "{{account.username}}",
  password: "{{account.password}}",
};
export const actions = {
  open: "打开站点",
  scroll: "滚动",
  reload: "刷新页面",
  click: "点击",
  hover: "悬浮",
  fill: "填写",
  select: "选择",
  clear: "清空",
  see: "验证可见",
  absent: "验证消失",
  url: "验证地址",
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
    const mobile = mobileSites.includes(site);
    if (mobile)
      ensure(
        ["open", "reload", "click", "see", "absent", "scroll"].includes(action),
        "App 仅支持打开、重新打开、只读导航、滚动与验证",
      );
    if (action === "scroll")
      ensure(
        mobile && ["up", "down"].includes(c.target),
        "App 滚动方向应为 up 或 down",
      );
    if (action === "open") seen.add(site);
    ensure(seen.has(site), "每个站点需先打开再操作");
    const target = ["open", "reload", "enter"].includes(action)
      ? ""
      : String(c.target || "").trim();
    const value =
      action === "fill"
        ? String(c.value ?? "")
        : action === "select"
          ? String(c.value ?? "").trim()
          : "";
    const scope = action === "click" && c.scope ? String(c.scope).trim() : "";
    ensure(
      (target || ["open", "reload", "enter"].includes(action)) &&
        target.length <= 180 &&
        value.length <= 180 &&
        scope.length <= 120 &&
        (action !== "select" || value.length > 0),
      "请检查步骤文字",
    );
    ensure(
      !["fill", "clear", "select"].includes(action) ||
        !/密码|password|验证码|token/i.test(target) ||
        (action === "fill" && value === accountMarkers.password),
      "请使用手动登录",
    );
    if (mobile && action === "click")
      ensure(
        !scope && mobileNavigation.test(target),
        "App 仅允许点击只读导航入口",
      );
    const label =
      (scope ? "在「" + scope + "」内" : "") +
      (mobile && action === "open"
        ? "打开应用"
        : mobile && action === "reload"
          ? "重新打开应用"
          : action === "menu"
            ? "进入菜单"
            : actions[action]) +
      (target ? "「" + target + "」" : "") +
      (value ? " → " + value : "");
    return {
      caseName:
        String(c.caseName || "业务流程")
          .trim()
          .slice(0, 90) || "业务流程",
      site,
      action,
      target,
      value,
      ...(scope ? { scope } : {}),
      label,
    };
  });
}
