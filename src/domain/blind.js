import { validate } from "./plan.js";
import { assert } from "./validation.js";
import { groupCases } from "./cases.js";

export const blindGoal =
  "盲测回归 · 检查当前站点的主要入口、标题及刷新后可见性";
export function validateBlind(plan) {
  for (const { start, end } of groupCases(plan)) {
    const steps = plan.slice(start, end);
    assert(
      steps[0].action === "open" &&
        steps.every(
          (s) =>
            s.site === steps[0].site &&
            ["open", "see", "reload"].includes(s.action),
        ) &&
        steps.at(-1).action === "see",
      "盲测用例需从打开站点开始，只能刷新或验证可见文字，并以验证结束",
    );
  }
  return plan;
}
export async function blindPlan(outline, agent, config, focus, limit = 3) {
  const candidates = {};
  const pending = [];
  for (const [site, page] of Object.entries(outline)) {
    const strings = [...(page.landmarks || []), ...page.text.split("\n")].map(
      (t) => t.trim(),
    );
    const options = [
      ...new Set(
        strings.filter(
          (t) =>
            t.length >= 2 &&
            t.length <= 40 &&
            !/\d{3}|@|https?:|密码|验证码|token|loading|加载中|出错|error|登录后继续|暂无数据/i.test(
              t,
            ) &&
            page.text.includes(t),
        ),
      ),
    ].slice(0, 18);
    if (
      !options.length ||
      /登录后继续|使用飞书登录|权限不足|access denied|sign in to continue/i.test(
        page.text,
      )
    ) {
      pending.push({
        name: site + " · 盲测回归",
        expected: "可见的业务页面",
        needs: "请确认登录、权限和页面是否包含可验证文字",
      });
    } else candidates[site] = options;
  }
  let picks = [],
    fallback = false;
  if (Object.keys(candidates).length) {
    try {
      picks = await agent.pickLandmarks(config, candidates, focus, outline);
    } catch {
      fallback = true;
    }
  }
  const steps = [];
  for (const [site, options] of Object.entries(candidates)) {
    const chosen = Array.isArray(picks)
      ? picks
          .filter((x) => x?.site === site && options.includes(x.target))
          .map((x) => x.target)
      : [];
    const targets = [...new Set(chosen.length ? chosen : options)].slice(
      0,
      limit,
    );
    if (!chosen.length) fallback = true;
    for (const [i, target] of targets.entries()) {
      const caseName = site + " · " + target;
      const add = (action, target = "") =>
        steps.push({ site, action, target, caseName });
      add("open");
      add("see", target);
      if (i === 0) {
        add("reload");
        add("see", target);
      }
    }
  }
  return {
    summary:
      (fallback ? "部分检查使用本机规则选择文字。" : "") +
      `从当前页面提取可见文字作为本次基线，每站最多 ${limit} 项。只打开、刷新和验证，不覆盖提交、修改数据或历史版本差异。`,
    steps: steps.length
      ? validateBlind(validate(steps, Object.keys(outline)))
      : [],
    pending,
  };
}
