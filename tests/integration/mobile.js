import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const origin = "https://board.example.test";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1380, height: 860 },
  });
  await page.context().grantPermissions(["local-network-access"], { origin });
  page.setDefaultTimeout(6500);
  await page.addInitScript(() => {
    sessionStorage.setItem("caserelay-id", "test");
    sessionStorage.setItem("caserelay-session", "test");
  });
  const project = {
    projectId: "default",
    project: "Mobile QA",
    sites: ["web", "ios", "android"],
  };
  const runner = {
    ...project,
    id: "runner",
    owner: "me",
    seen: Date.now(),
    name: "Runner",
    projects: [project],
  };
  const local = {
    id: "default",
    name: "Mobile QA",
    env: { web: "https://example.test", admin: "", repo: "" },
    linked: ["default"],
    sessions: [],
    mobile: {},
    agentKind: "codex",
  };
  const task = {
    ...project,
    id: "test",
    title: "Feed smoke",
    device: "runner",
    name: "Tester",
    owner: "me",
    status: "confirmed",
    created: Date.now(),
    confirmedAt: Date.now(),
    report: { steps: ["Open"] },
  };
  const checks = [],
    starts = [],
    calls = [];
  let mode = "missing";
  const phone = { id: "phone", kind: "device", name: "QA Phone", ready: true };
  const sim = {
    id: "sim",
    kind: "simulator",
    name: "QA Simulator",
    ready: false,
  };
  await page.route("**/*", async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    if (path === "/" || path.startsWith("/assets/"))
      return route.fulfill({
        path: "dist" + (path === "/" ? "/index.html" : path),
      });
    const b = req.postDataJSON() || {};
    const ok = (json) =>
      route.fulfill({
        json,
        headers: {
          "access-control-allow-origin": origin,
          "access-control-allow-headers": "authorization, content-type",
        },
      });
    if (req.method() === "OPTIONS") return ok({});
    if (path === "/config.json") return ok({ api: origin });
    if (path === "/team/wake") return ok({ device: "runner" });
    if (path === "/team/project") return ok(local);
    if (path === "/team/setup") {
      local.mobile = b.mobile;
      local.env.web = b.web;
      return ok(local);
    }
    if (path === "/team/mobile") {
      calls.push(b);
      if (b.action === "list") return ok([phone, sim]);
      if (b.action === "apps") return ok([{ name: "Demo", app: "test.demo" }]);
      checks.push(b);
      if (b.choices.ios === "sim" || mode === "connected")
        return ok({ ticket: "one-use" });
      return ok({
        missing: {
          site: "ios",
          name: "QA Phone",
          physical: true,
          alternatives: [sim],
        },
      });
    }
    if (path === "/team") {
      if (b.action === "list")
        return ok({ user: "me", devices: [runner], tasks: [task] });
      if (b.action === "detail") return ok(task);
      if (b.action === "start") {
        if (mode !== "web" && !b.mobileTicket)
          return ok({
            mobileCheck: {
              device: "runner",
              projectId: "default",
              source: "test",
              version: "1",
              sites: ["ios"],
            },
          });
        starts.push(b);
        return ok(task);
      }
    }
    return route.abort();
  });
  await page.goto(origin);
  await page.getByRole("button", { name: "切换项目" }).click();
  await page.getByText("项目设置与登录", { exact: true }).click();
  const drawer = page.locator(".drawer");
  await drawer.getByText("修改项目配置").click();
  assert.equal(calls.length, 0);
  await drawer.locator("#web").fill("");
  await drawer.getByLabel("iOS App").check();
  await drawer.getByLabel("测试设备").selectOption("device/phone");
  await drawer.getByLabel("测试应用").selectOption("test.demo");
  await drawer.getByRole("checkbox", { name: /确认更改/ }).check();
  await drawer.getByText("保存修改").click();
  await drawer.getByText("项目配置已保存").waitFor();
  assert.equal(local.mobile.ios.id, "phone");
  assert.equal(local.env.web, "");
  assert.deepEqual(
    calls.map((b) => b.site),
    ["ios", "ios"],
  );
  await page.getByRole("button", { name: "关闭窗口" }).click();
  await page
    .getByText(/Feed smoke/)
    .first()
    .click();
  const start = drawer.getByRole("button", { name: "开始测试", exact: true });
  await start.click();
  const dialog = page.getByRole("dialog", { name: "未连接测试手机" });
  await dialog.waitFor();
  await dialog.getByText("取消").click();
  assert.equal(starts.length, 0);
  await start.click();
  await dialog.getByText("本次使用模拟器").click();
  await dialog.waitFor({ state: "hidden" });
  await start.click();
  assert.equal(starts.length, 1);
  assert.equal(starts[0].mobileTicket, "one-use");
  assert.equal(checks[1].choices.ios, undefined);
  assert.equal(checks[2].choices.ios, "sim");
  await dialog.waitFor();
  assert.equal(checks[3].choices.ios, undefined);
  mode = "connected";
  await dialog.getByText("等待真机连接").click();
  await dialog.waitFor({ state: "hidden" });
  mode = "web";
  await Promise.all([
    page.waitForResponse(
      (r) =>
        r.url() === origin + "/team" &&
        r.request().postDataJSON()?.action === "start",
    ),
    start.click(),
  ]);
  assert.equal(starts.length, 3);
  assert.equal(checks.length, 5);
  assert(checks.every((c) => c.sites.join() === "ios"));
  assert.equal(local.mobile.ios.id, "phone");
} finally {
  await browser.close();
}
