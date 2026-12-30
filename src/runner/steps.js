import { dataContext } from "../browser/test-data.js";
import { perform } from "../browser/actions.js";
import { addresses } from "../domain/validation.js";
export function createSteps(r, { browser, sessions, base, dir, save }) {
  async function prepare() {
    const urls = addresses(r, base);
    const pages = r.goal
      ? await sessions.openPages(
          browser,
          urls,
          r.demo,
          r.use || [],
          r.versions || {},
        )
      : {};
    if (!r.goal) {
      const ctx = await browser.newContext({
        viewport: { width: 1180, height: 760 },
        acceptDownloads: false,
      });

      for (const site of ["admin", "web"]) {
        const p = (pages[site] = await ctx.newPage());
        p.setDefaultTimeout(6000);
        p.setDefaultNavigationTimeout(18000);
      }
    }

    const name = "夏日活动 " + r.id;

    return { urls, pages, name };
  }
  async function closePages(runtime) {
    if (runtime)
      for (const ctx of new Set(
        Object.values(runtime.pages).map((p) => p.context()),
      ))
        await ctx.close().catch(() => {});
  }
  let serial = 0;
  async function step(runtime, c, phase) {
    const { urls, pages, name } = runtime,
      { admin, web } = pages,
      p = pages[c.site];
    r.step = phase + " · " + c.label;
    save();
    const res = { label: c.label, ok: true };
    if (!r.demo && r.goal) {
      if (!runtime.data || runtime.lastCase !== c.caseName) {
        runtime.data = dataContext(r.dataPlan);
        runtime.lastCase = c.caseName;
      }
      res.label = c.label.replaceAll("{{testData}}", runtime.data.key);
    }
    try {
      if (r.goal) await perform(p, c, urls[c.site], runtime.data || null);
      else if (c.kind === "post") {
        await admin.goto(base + "/admin?id=" + r.id + (r.bug ? "&bug" : ""));
        await admin.getByPlaceholder("活动标题").fill(name);
        await admin.getByText("发布", { exact: true }).click();
        await admin.getByText("已发布", { exact: true }).waitFor();
      } else if (c.kind === "view") {
        await web.goto(base + "/web?id=" + r.id);
        await web.getByText(name, { exact: true }).waitFor();
      } else if (c.kind === "hide") {
        await admin.getByText("下架", { exact: true }).click();
        await admin.getByText("已下架", { exact: true }).waitFor();
        await web.reload();
        if (await web.getByText(name, { exact: true }).isVisible())
          throw Error("运营后台提示已下架，刷新首页后仍显示「" + name + "」");
        await web.getByText("暂无活动", { exact: true }).waitFor();
      } else if (c.kind === "clean") {
        await admin.getByText("删除", { exact: true }).click();
        await web.reload();
        await web.getByText("暂无活动", { exact: true }).waitFor();
      } else {
        if (!r.demo || p.url() === "about:blank") {
          const response = await p.goto(
            r.demo ? base + "/" + c.site + "?id=" + r.id : r.env[c.site],
            { waitUntil: "domcontentloaded" },
          );
          if (!response?.ok())
            throw Error("页面响应异常 HTTP " + response?.status());
        }
        if (c.text)
          await p
            .getByText(c.text, { exact: false })
            .first()
            .waitFor({ state: "visible" });
        else await p.locator("body").filter({ hasText: /\S/ }).waitFor();
      }
    } catch (e) {
      if (
        !runtime.data?.wrote &&
        p.relaySession &&
        !e.message.includes("登录会话")
      )
        await p.relaySession.check(p);
      if (!runtime.data?.wrote && e.message.includes("登录会话")) throw e;
      res.ok = false;
      const msg = String(e.message)
        .split("\n")[0]
        .replace(/https?:\/\/[^\s]+/g, "[站点]")
        .slice(0, 200);
      res.error =
        e.name === "TimeoutError" ? "等待目标或页面超时 · " + c.label : msg;
      res.category =
        ["see", "absent", "open", "reload"].includes(c.action) &&
        e.cause !== "data-policy"
          ? "页面验证未通过"
          : "浏览器操作失败";
      if (e.cause === "data-policy" || runtime.data?.wrote) {
        res.protected = true;
        res.category = "测试数据保护";
        if (runtime.data?.wrote)
          res.error += " · 请核对并清理 " + runtime.data.key + "，未自动重试";
      }
    }
    await p.waitForTimeout(250).catch(() => {});
    try {
      const f = r.id + "-" + serial++ + ".png";
      await p.screenshot({
        mask: [p.locator("input[type=password]")],
        path: dir + "/" + f,
        timeout: 4000,
      });
      res.shot = f;
    } catch {}
    return res;
  }
  return { prepare, closePages, step, save };
}
