import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { scriptRecipe } from "../../src/domain/script-recipe.js";
const origin = "https://console.example.test";
const title = "运营后台编辑剧本并提交审核";
const task = {
  id: "trial",
  owner: "me",
  title: "审核回归",
  created: Date.now(),
  sites: ["web", "admin"],
  status: "partial",
  dataPlan: scriptRecipe,
  scenarios: [{ title, steps: "进入编辑 → 确认提交审核" }],
  report: {
    cases: [{ name: "原流程", status: "passed" }],
    pending: [{ name: "[P0] 补充 1 · " + title, needs: "旧版仅能人工验证" }],
  },
};
const child = {
  ...task,
  id: "child",
  parentId: "trial",
  report: { steps: ["生成头像"] },
  status: "review",
};
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage();
  p.setDefaultTimeout(5000);
  const sent = [];
  await p.addInitScript(() => sessionStorage.setItem("caserelay-id", "test"));
  await p.route("**/*", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/config.json")
      return route.fulfill({ json: { api: origin } });
    if (path === "/team") {
      const body = route.request().postDataJSON();
      if (body.action === "list")
        return route.fulfill({
          json: { user: "me", devices: [], tasks: [task] },
        });
      if (body.action !== "detail") sent.push(body);
      return route.fulfill({
        json:
          body.action === "supplement" || body.id === "child" ? child : task,
      });
    }
    if (path === "/" || path.startsWith("/assets/"))
      return route.fulfill({
        path: "dist" + (path === "/" ? "/index.html" : path),
      });
    return route.abort();
  });
  await p.goto(origin);
  await p.getByText(task.title, { exact: true }).click();
  await p.locator(".caseHead").filter({ hasText: title }).click();
  await p.getByText("人工核验", { exact: true }).click();
  const pass = p.getByText("记录为通过");
  assert.ok(await pass.isDisabled());
  await p.getByLabel("核验依据").fill("人工核验显示一条记录");
  await pass.click();
  await p.getByText("生成自动补测用例").click();
  await p.getByText("返回原任务").waitFor();
  assert.deepEqual(sent, [
    {
      action: "manualPass",
      id: "trial",
      index: 0,
      note: "人工核验显示一条记录",
    },
    { action: "supplement", id: "trial", index: 0, note: "" },
  ]);
} finally {
  await browser.close();
}
