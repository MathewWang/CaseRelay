import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const origin = "https://console.example.test";
const task = {
  id: "trial",
  owner: "member",
  title: "投放回收回归",
  sites: ["admin"],
  status: "partial",
  created: Date.now(),
  report: {
    pending: [
      {
        name: "[P0] 四级多选联动及跨日期回收指标重算",
        needs: "请提供可用账号选项",
        expected: "筛选后指标更新",
        result: "blocked",
        childId: "old",
      },
      { name: "[P1] 取消父级选择与平台切换重置" },
    ],
  },
};
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.addInitScript(() =>
    sessionStorage.setItem("caserelay-id", "test"),
  );
  const sent = [];
  await page.route("**/*", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/config.json")
      return route.fulfill({ json: { api: origin } });
    if (path === "/team") {
      const body = route.request().postDataJSON();
      if (body.action === "list")
        return route.fulfill({
          json: { user: "member", devices: [], tasks: [task] },
        });
      if (body.action === "caseHistory") return route.fulfill({ json: [] });
      if (body.action === "caseBrief")
        return route.fulfill({ json: { text: "预览", version: "1" } });
      if (body.action !== "detail") sent.push(body);
      return route.fulfill({ json: task });
    }
    if (path === "/" || path.startsWith("/assets/"))
      return route.fulfill({
        path: "dist" + (path === "/" ? "/index.html" : path),
      });
    return route.abort();
  });
  await page.goto(origin);
  await page.getByText(task.title, { exact: true }).click();
  await page.locator(".caseHead").first().click();
  await page.getByText("查看原来缺少的条件").waitFor();
  await page.getByText("补测受阻").waitFor();
  const editor = page.getByLabel("这次想怎么测？").first();
  await page.getByText("只检查页面正常加载", { exact: true }).first().click();
  assert.equal(await editor.inputValue(), "页面正常加载就行");
  await editor.fill("  页面正常加载就行啊  ");
  const responseLoad = page.waitForResponse(
    (r) =>
      r.url() === origin + "/team" &&
      r.request().postDataJSON().action === "supplement",
  );
  await page.getByText("生成补测用例", { exact: true }).click();
  await responseLoad;
  assert.deepEqual(sent.pop(), {
    action: "supplement",
    id: "trial",
    index: 0,
    note: "页面正常加载就行啊",
  });
  await page.locator(".caseHead").last().click();
  await page.getByText("让 Agent 自动查找", { exact: true }).click();

  await page.waitForFunction(
    () => !document.querySelector(".drawer .body")?.inert,
  );
  assert.deepEqual(sent.pop(), {
    action: "supplement",
    id: "trial",
    index: 1,
    note: "",
  });
  await page.locator(".caseHead").first().click();
  const modal = page.locator("dialog[aria-labelledby=skip-title]");
  const open = () =>
    page.getByText("跳过此项", { exact: true }).first().click();
  await open();
  assert.equal(await modal.locator("li").count(), 1);
  assert.ok(await modal.getByText("确认跳过").isDisabled());
  await page.keyboard.press("Escape");
  await modal.waitFor({ state: "hidden" });
  assert.equal(sent.length, 0);
  await page.setViewportSize({ width: 320, height: 640 });
  await open();
  assert.ok(await modal.evaluate((d) => d.scrollWidth <= d.clientWidth));
  await modal.getByText("暂无权限").click();
  await modal.getByText("确认跳过").click();
  await page.getByText("跳过剩余项并完成").click();
  assert.equal(await modal.locator("li").count(), 2);
  await modal.locator("textarea").fill("  测试环境无数据  ");
  const response = page.waitForResponse(
    (r) =>
      r.url() === origin + "/team" &&
      r.request().postDataJSON().action === "finish",
  );
  await modal.getByText("跳过并完成").click();
  await response;
  assert.deepEqual(
    sent.map(({ action, index, note }) => [action, index, note]),
    [
      ["skipPending", 0, "暂无权限"],
      ["finish", -1, "测试环境无数据"],
    ],
  );
} finally {
  await browser.close();
}
