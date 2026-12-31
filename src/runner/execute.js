import { scriptRecipe } from "../domain/script-recipe.js";
import { executeScriptReview } from "./script-review.js";
import { chromium } from "playwright-core";
import { createSteps } from "../runner/steps.js";
import { executeCases } from "../runner/cases.js";
export async function executeRun(
  r,
  { base, dir, save, sessions, presets, agent },
) {
  let browser;
  Object.defineProperty(r, "_abort", {
    value: () => browser?.close().catch(() => {}),
    configurable: true,
  });
  try {
    browser = await chromium.launch({
      channel: "chrome",
      headless: !r.visible,
    });
    if (r.abortRequested) throw Error("发起人已中止任务");
    if (r.dataPlan === scriptRecipe)
      return await executeScriptReview(r, {
        browser,
        base,
        dir,
        sessions,
        save,
      });
    await executeCases(
      r,
      createSteps(r, { browser, base, dir, save, sessions, presets }),
    );
    if (r.goal && r.status === "failed" && !r.abortRequested) {
      r.analyzing = true;
      save();
      agent
        .analyze({ model: r.model }, r)
        .then((text) => (r.analysis = text))
        .catch(() => (r.analysis = "Agent 分析未完成，请核对截图"))
        .finally(() => {
          r.analyzing = false;
          save();
        });
    }
  } catch (e) {
    r.status = "blocked";
    const aborted = !!r.abortRequested;
    for (const g of r.cases || [])
      if (g.status === "running") {
        g.status = "blocked";
        g.reason = aborted
          ? "发起人已中止任务"
          : e.message.includes("登录会话")
            ? e.message
            : "执行中断";
        if (g.attempts.length) g.attempts.at(-1).status = "blocked";
      }
    r.error = aborted
      ? "发起人已中止任务"
      : e.cause === "data-policy" || e.message.includes("登录会话")
        ? e.message
        : "浏览器启动或运行中断，请检查 Chrome 后重新运行";
  } finally {
    delete r._abort;
    delete r.abortRequested;
    await browser?.close().catch(() => {});
    r.end = Date.now();
    save();
  }
}
