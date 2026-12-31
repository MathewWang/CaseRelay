import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const origin = "https://console.example.test";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(4500);
  await page.context().grantPermissions(["local-network-access"], { origin });
  await page.addInitScript(() => {
    sessionStorage.setItem("caserelay-id", "test");
    sessionStorage.setItem("caserelay-session", "paired");
  });
  const errors = [],
    mutations = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", async (d) => {
    errors.push(d.type());
    await d.dismiss();
  });
  const projects = [
    { projectId: "default", project: "Web 示例", sites: ["web"] },
    { projectId: "ops", project: "运营回归", sites: ["admin"] },
  ];
  const device = {
    id: "old-device",
    owner: "me",
    name: "Tester",
    projects,
    seen: Date.now(),
    backupAt: Date.now(),
  };
  let registered = device,
    binding = device.id,
    fail = true;
  const local = {
    id: "default",
    name: "Web 示例",
    agentKind: "codex",
    sessions: ["web"],
    projects: projects.map((p) => ({ id: p.projectId, name: p.project })),
    env: { web: "https://web.example.test", admin: "", repo: "" },
    linked: ["default", "ops"],
    limit: 2,
  };
  await page.route("**/*", (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    const reply = (json, status = 200) =>
      route.fulfill({
        status,
        json,
        headers: {
          "access-control-allow-origin": origin,
          "access-control-allow-headers": "authorization, content-type",
          "access-control-allow-methods": "POST, OPTIONS",
          "access-control-allow-private-network": "true",
        },
      });
    if (req.method() === "OPTIONS") return reply({});
    if (path === "/" || path.startsWith("/assets/"))
      return route.fulfill({
        path: "dist" + (path === "/" ? "/index.html" : path),
      });
    if (path === "/config.json") return reply({ api: origin });
    const body = req.postDataJSON() || {};
    if (path === "/team") {
      if (body.action === "list")
        return reply({
          user: "me",
          tasks: [],
          devices: registered ? [registered] : [],
        });
      mutations.push([body.action, body.device]);
      if (body.action === "revoke") {
        if (fail) return reply({ error: "模拟解除失败" }, 403);
        registered = undefined;
        return reply({});
      }
      if (body.action === "register") {
        registered = { ...device, id: "new-device", projects: [projects[0]] };
        return reply({ device: registered, token: "new-token" });
      }
    }
    if (path === "/team/project") return reply(local);
    if (path === "/team/wake") {
      if (!registered) {
        binding = undefined;
        local.linked = [];
      }
      return reply({ device: binding });
    }
    if (path === "/pair/ready") return reply({ ready: true });
    if (path === "/pair/authorize") return reply({ code: "one-time" });
    if (path === "/pair/redeem") return reply({ key: "new-key" });
    if (path === "/team/setup") {
      local.agentKind = body.kind;
      return reply(local);
    }
    if (path === "/team/connect") {
      binding = body.device;
      local.linked = [body.projectId];
      mutations.push(["connect", binding, body.projectId]);
      return reply({ device: binding });
    }
    return route.abort();
  });
  await page.goto(origin);
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.getByText("执行设备", { exact: true }).click();
  const unlink = button("解除设备");
  const modal = page.getByRole("dialog", { name: "解除设备关联？" });
  assert(!(await unlink.isVisible()));
  await page.locator("summary").filter({ hasText: "设备管理" }).click();
  await unlink.click();
  await modal.waitFor();
  assert.equal(
    await page.evaluate(() => document.activeElement.textContent.trim()),
    "取消",
  );
  await modal.getByText("Web 示例", { exact: true }).waitFor();
  await modal.getByText("运营回归", { exact: true }).waitFor();
  await modal.getByText(/云端配置备份/).waitFor();
  await page.keyboard.press("Escape");
  await modal.waitFor({ state: "hidden" });
  assert(await unlink.evaluate((el) => document.activeElement === el));
  await page.setViewportSize({ width: 360, height: 720 });
  for (const label of ["取消", "关闭确认框"]) {
    await unlink.click();
    assert(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth));
    await button(label).click();
  }
  assert.deepEqual(mutations, []);
  await unlink.click();
  await button("确认解除").click();
  await page.getByText(/模拟解除失败/).click();
  assert.equal(binding, "old-device");
  fail = false;
  await unlink.click();
  await button("确认解除").click();
  await page.getByText(/已解除本机设备/).waitFor();
  assert.equal(binding, undefined);
  await button("连接本机 Agent").click();
  await button("修改项目配置").click();
  await page
    .getByLabel("本机 Agent", { exact: true })
    .selectOption("antigravity");
  await button("保存并继续").click();
  await page.getByText(/本机 Agent · Antigravity/).waitFor();
  await button("确认关联项目").click();
  await page.locator(".drawer").waitFor({ state: "hidden" });
  assert.equal(local.agentKind, "antigravity");
  assert.deepEqual(mutations, [
    ["revoke", "old-device"],
    ["revoke", "old-device"],
    ["register", undefined],
    ["connect", "new-device", "default"],
  ]);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
