import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const origin = "https://console.example.test";
const base = {
  owner: "me",
  name: "me",
  routineId: "r",
  sites: ["web"],
  title: "只读回归",
  created: Date.now(),
};
const latest = {
  ...base,
  id: "latest",
  status: "blocked",
  followUp: "review",
  remaining: 1,
  report: {
    pending: [
      { name: "发现页", active: true, result: "review", childId: "review" },
    ],
  },
};
const old = {
  ...base,
  id: "old",
  created: base.created - 3600000,
  status: "completed",
  progress: "通过 3 条 · 跳过 1 项",
  report: {
    cases: [
      {
        name: "打开页面",
        status: "blocked",
        finalStatus: "passed",
        attempts: 1,
      },
      { name: "后台", status: "passed", attempts: 1 },
    ],
    pending: [
      { name: "角色", result: "skipped", note: "缺少数据" },
      { name: "其他页面", result: "passed" },
      { name: "打开页面", caseIndex: 0, result: "passed", childId: "child" },
    ],
  },
};
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage();
  p.setDefaultTimeout(5000);
  await p.addInitScript(() => sessionStorage.setItem("caserelay-id", "test"));
  const tasks = [latest, old];
  await p.route("**/*", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/config.json")
      return route.fulfill({ json: { api: origin } });
    if (path === "/team") {
      const { action, id, index } = route.request().postDataJSON();
      if (action === "list")
        return route.fulfill({
          json: {
            user: "me",
            devices: [],
            tasks,
            routines: [{ id: "r", title: base.title }],
          },
        });
      if (action === "history" && id === "r")
        return route.fulfill({ json: tasks });
      if (action === "caseHistory" && id === "old" && index === 2)
        return route.fulfill({
          json: [{ ...old, id: "child", status: "passed" }],
        });
      if (action === "detail")
        return route.fulfill({
          json: tasks.find((t) => t.id === id) || {
            ...base,
            id,
            status: "review",
            parentId: "latest",
            report: { steps: ["打开页面"] },
          },
        });
    }
    if (path === "/" || path.startsWith("/assets/"))
      return route.fulfill({
        path: "dist" + (path === "/" ? "/index.html" : path),
      });
    return route.abort();
  });
  await p.goto(origin);
  await p.locator(".shelf").getByText("执行历史").click();
  await p.locator("dialog .historyRow").last().click();
  const drawer = p.locator(".drawer");
  await drawer.locator(".caseHead").first().waitFor();
  assert.equal(await drawer.locator(".contents,details").count(), 0);
  await drawer.locator(".caseHead").filter({ hasText: "角色" }).click();
  await drawer.getByText("缺少数据", { exact: true }).first().waitFor();
  assert.equal(await drawer.locator("article").count(), 4);
  assert.equal(await drawer.getByText("补测通过", { exact: true }).count(), 2);
  await drawer
    .locator("article")
    .filter({ hasText: "打开页面" })
    .locator(".caseHead")
    .click();
  await drawer.getByRole("button", { name: /补测 · .*已通过/ }).waitFor();
  await drawer.getByText(/查看最新执行/).click();
  await drawer.locator(".caseHead").filter({ hasText: "发现页" }).click();
  await drawer.getByText("查看并确认补测用例").click();
  await drawer.getByText("返回原任务").waitFor();
} finally {
  await browser.close();
}
