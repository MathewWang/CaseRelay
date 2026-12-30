import { dangerous, readAction } from "../domain/test-data.js";
// Navigation only. Never use generic action buttons or guessed URLs.
const selector =
  "nav a[href],aside a[href],[role=navigation] a[href],[role=tab],nav [aria-expanded],aside [aria-expanded],[role=treeitem]";
const clean = (t) => t.replace(/\s+/g, " ").trim();
const unsafe =
  /删除|移除|清空|退出|登出|提交|重置|关闭|下载|导出|注销|支付|保存|新增|新建|发布|同步|封禁|授权|logout|sign.?out|delete|remove|reset|download|export|submit|publish|create|save/i;
export async function menus(page) {
  const rows = await page.locator(selector).evaluateAll((nodes) =>
    nodes
      .map((n, index) => {
        const a = n.closest("a");
        if (
          !n.getClientRects().length ||
          getComputedStyle(n).visibility !== "visible" ||
          n.closest(
            "[inert],[hidden],[aria-hidden=true],[aria-disabled=true],form",
          ) ||
          n.disabled ||
          n.hasAttribute("download")
        )
          return null;
        if (
          a &&
          (a.origin !== location.origin ||
            a.target === "_blank" ||
            /logout|delete|remove|signout|export|reset/i.test(a.href))
        )
          return null;
        const label = n.getAttribute("aria-label") || n.innerText || "";
        return {
          recordLink:
            !!a &&
            !!a.closest("nav,aside,[role=navigation]") &&
            a.pathname === location.pathname &&
            a.search === "?tab=paypal-recharges" &&
            !a.hash,
          label,
          index,
          active: n.matches(
            "[aria-current=page],[aria-selected=true],[data-state=active],[aria-expanded=true]",
          ),
          tab: n.matches("[role=tab]"),
        };
      })
      .filter(Boolean),
  );
  return rows
    .map((r) => ({ ...r, label: clean(r.label) }))
    .filter(
      (r) =>
        r.label &&
        r.label.length <= 48 &&
        (r.label === "支付记录" ? r.recordLink : !unsafe.test(r.label)) &&
        (!dangerous.test(r.label) ||
          readAction.test(r.label) ||
          /^(审核管理|审核列表|审核中心|支付记录)$/.test(r.label)),
    );
}
function score(label, goal) {
  const title = label.toLowerCase().split(/[（(]/)[0].trim(),
    text = goal.toLowerCase();
  if (title.length < 2) return 0;
  if (text.includes(title)) return 100 + title.length;
  let weight = 0;
  for (let i = 0; i < title.length - 1; i++) {
    const part = title.slice(i, i + 2);
    if (
      /^[\u4e00-\u9fff]{2}$/.test(part) &&
      text.includes(part) &&
      ![
        "管理",
        "页面",
        "功能",
        "测试",
        "用户",
        "系统",
        "中心",
        "数据",
        "支持",
        "选择",
      ].includes(part)
    )
      weight += i === 0 ? 4 : 2;
  }
  return weight;
}
export async function visitMenu(page, label) {
  let target = (await menus(page)).filter((x) => x.label === label);
  for (let i = 0; i < 16 && !target.length; i++) {
    await page.waitForTimeout(250);
    target = (await menus(page)).filter((x) => x.label === label);
  }
  if (target.length !== 1) throw Error("导航入口不可用或不唯一");
  if (target[0].active) return;
  await page.locator(selector).nth(target[0].index).click({ timeout: 3500 });
  await page.waitForTimeout(600);
}
export async function explore(page, goal, path = [], choose, visual = false) {
  const route = [];
  let reason = "";
  for (let i = 0; i < 4; i++) {
    const list = await menus(page);
    const choices = list.filter(
      (x) =>
        !route.includes(x.label) &&
        list.filter((y) => y.label === x.label).length === 1 &&
        (i === 0 || x.tab || path.length),
    );
    if (!choices.length) {
      if (path[i]) reason = "未找到「" + path[i] + "」";
      break;
    }
    let next;
    if (path.length) {
      if (!path[i]) break;
      next = choices.find((x) => x.label === path[i]);
      if (!next) {
        reason = "未找到「" + path[i] + "」";
        break;
      }
    } else {
      const ranked = choices
        .map((x) => ({ ...x, weight: score(x.label, goal) }))
        .sort((a, b) => b.weight - a.weight);
      next = ranked[0];
      if (visual && choose && i === 0) {
        const label = await choose(
          choices.map((x) => x.label),
          route,
        );
        const pick = choices.find((x) => x.label === label);
        if (pick) next = pick;
        else if (!next.weight || next.weight === ranked[1]?.weight) break;
      } else if (!next.weight || next.weight === ranked[1]?.weight) {
        if (!choose || i > 1) break;
        const label = await choose(
          choices.map((x) => x.label),
          route,
        );
        next = choices.find((x) => x.label === label);
        if (!next) break;
      }
    }
    try {
      await visitMenu(page, next.label);
      route.push(next.label);
    } catch {
      reason = "无法打开「" + next.label + "」";
      break;
    }
    if (next.tab && !path.length) break;
  }
  if (route.length) await page.waitForTimeout(550);
  return {
    route,
    reason,
    entries: (await menus(page)).map((x) => x.label).slice(0, 60),
  };
}
