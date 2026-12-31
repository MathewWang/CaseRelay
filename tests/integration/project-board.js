import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const origin = "https://board.example.test";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1500, height: 900 },
  });
  page.setDefaultTimeout(5000);
  await page.context().grantPermissions(["local-network-access"], { origin });
  await page.addInitScript(() => {
    sessionStorage.setItem("caserelay-id", "test");
    sessionStorage.setItem("caserelay-session", "test");
  });
  const projects = [
    { projectId: "default", project: "First", sites: ["web"] },
    { projectId: "second", project: "Second", sites: ["admin"] },
  ];
  const device = {
    id: "runner",
    owner: "me",
    name: "Tester",
    projects,
    seen: Date.now(),
  };
  let pending;
  const siteCalls = [];
  const second = {
    id: "second",
    name: "Second",
    env: {
      web: "https://web.example.test",
      admin: "https://admin.example.test",
      repo: "org/second",
    },
    sessions: ["web", "admin"],
    agentKind: "codex",
    canSwitchAgent: true,
    linked: ["default", "second"],
  };
  const calls = [],
    switches = [];
  let agyReady = false;
  await page.route("**/*", async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname;
    if (path === "/" || path.startsWith("/assets/"))
      return route.fulfill({
        path: "dist" + (path === "/" ? "/index.html" : path),
      });
    const body = request.postDataJSON() || {};
    function ok(json) {
      return route.fulfill({
        json,
        headers: {
          "access-control-allow-origin": origin,
          "access-control-allow-headers": "authorization, content-type",
        },
      });
    }
    if (request.method() === "OPTIONS") return ok({});
    if (path === "/config.json") return ok({ api: origin });
    if (path === "/team/wake") return ok({ device: device.id });
    if (path === "/team/create") {
      pending = {
        id: "third",
        name: body.name,
        linked: projects.map((p) => p.projectId),
        projects: [
          ...projects.map((p) => ({ id: p.projectId, name: p.project })),
          { id: "third", name: body.name },
        ],
        env: { web: "", admin: "", repo: "" },
      };
      return ok(pending);
    }
    if (path === "/team/site") {
      siteCalls.push(body);
      return ok(second);
    }
    if (path === "/agent-status") {
      assert.equal(body.projectId, "second");
      if (body.kind === "codex") return ok({ ok: true, version: "Codex test" });
      if (!agyReady) return ok({ ok: false, version: "请登录 agy" });
      assert.equal(body.kind, "antigravity");
      return ok({ ok: true, version: "Antigravity test" });
    }
    if (path === "/team/setup" && body.agentOnly) {
      switches.push(body);
      second.agentKind = body.kind;
      return ok(second);
    }
    if (path === "/team/setup") {
      if (body.projectId === "second") {
        second.agentKind = body.kind;
        second.name = projects[1].project = body.name;
        return ok(second);
      }
      pending.env.web = body.web;
      return ok(pending);
    }
    if (path === "/team/connect") {
      projects.push({
        projectId: body.projectId,
        project: pending.name,
        sites: ["web"],
      });
      return ok({});
    }
    if (path === "/team/project" && body.projectId === "second")
      return ok(second);
    if (path === "/team/project")
      return ok({
        ...pending,
        id: body.projectId,
        linked: projects.map((p) => p.projectId),
      });
    if (path === "/team" && body.action === "list") {
      calls.push(body.scope);
      const p =
        projects.find((x) => "runner/" + x.projectId === body.scope) ||
        projects[0];
      const first = p === projects[0];
      const base = {
        ...p,
        device: device.id,
        owner: "me",
        name: "Tester",
        created: Date.now(),
      };
      return ok({
        devices: [device],
        user: "me",
        tasks:
          p === projects[2]
            ? []
            : [
                {
                  ...base,
                  id: p.projectId,
                  status: first ? "review" : "passed",
                  title: p.project + " test",
                },
              ],
        routines: Array.from({ length: first ? 6 : 0 }, (_, i) => ({
          ...base,
          id: String(i),
          title: "Routine " + i,
          confirmedId: "case",
        })),
      });
    }
    return route.abort();
  });
  await page.goto(origin);
  const picker = page.getByRole("button", { name: "切换项目" });
  await page.getByLabel("下一个固定任务").click();
  await page.waitForFunction(
    () => document.querySelector(".shelf .list").scrollLeft > 10,
  );
  await page.locator(".toolbar input").fill("First");
  await picker.click();
  await page.getByText("Second", { exact: true }).click();
  await page.getByText("Second test").waitFor();
  assert.equal(await page.locator(".shelf .entry").count(), 0);
  assert.equal(await page.locator(".toolbar input").inputValue(), "");
  assert.equal(calls.at(-1), "runner/second");
  // Local runner still defaults to First. Only the selected project may be changed.
  await page.getByText("执行设备", { exact: true }).click();
  const agents = page.getByRole("group", { name: "本机 Agent" });
  await agents.getByText("Second", { exact: true }).waitFor();
  await agents.getByText("请登录 agy").waitFor();
  assert.equal(
    await agents.getByRole("button", { name: "切换到 Antigravity" }).count(),
    0,
  );
  agyReady = true;
  await agents.getByRole("button", { name: "重新检测 Antigravity" }).click();
  await agents.getByRole("button", { name: "切换到 Antigravity" }).click();
  await agents.getByText(/已切换到 Antigravity/).waitFor();
  await page.getByRole("button", { name: "关闭窗口" }).click();
  await page.getByText("执行设备", { exact: true }).click();
  await agents.locator(".chosen").getByText("Antigravity").waitFor();
  await agents.getByRole("button", { name: "切换到 Codex" }).click();
  await agents.getByText(/已切换到 Codex/).waitFor();
  assert.deepEqual(
    switches,
    ["antigravity", "codex"].map((kind) => ({
      projectId: "second",
      device: "runner",
      agentOnly: true,
      kind,
    })),
  );
  assert.deepEqual(siteCalls, []);
  await page.getByRole("button", { name: "关闭窗口" }).click();
  await page.reload();
  await page.getByText("Second test").waitFor();
  await picker.click();
  await page.getByText("项目设置与登录", { exact: true }).click();
  const panel = page.locator(".drawer");
  await panel.getByText("修改项目配置").click();
  assert.equal(await panel.locator("#repo").inputValue(), "org/second");
  await panel.locator("#web").fill("https://different.example.test");
  assert.ok(await panel.getByText("保存修改").isDisabled());
  await panel.getByText("取消", { exact: true }).click();
  await panel.getByRole("group", { name: "Web" }).getByText("重新登录").click();
  await panel.getByText("取消登录").click();
  await panel
    .getByRole("group", { name: "运营后台" })
    .getByText("重新登录")
    .click();
  await panel.getByText("使用会话", { exact: true }).click();
  await panel.getByText("运营后台 登录会话已更新").waitFor();
  assert.deepEqual(
    siteCalls.map((x) => [x.projectId, x.device, x.site, x.action]),
    ["web/login", "web/cancel", "admin/login", "admin/capture"].map((s) => [
      "second",
      "runner",
      ...s.split("/"),
    ]),
  );
  await panel.getByText("修改项目配置").click();
  await panel.getByLabel("本机 Agent").selectOption("antigravity");
  await panel.getByText("测试连接", { exact: true }).click();
  await panel.getByText("Antigravity test · 可用").waitFor();
  await panel.getByLabel("项目名称").fill("Renamed");
  await panel.getByText("保存修改").click();
  await panel.getByText("项目配置已保存").waitFor();
  assert.equal(second.agentKind, "antigravity");
  await page.locator(".drawer .head button").click();
  await page.getByText("Renamed test").waitFor();
  await page.getByText("新建任务", { exact: true }).click();
  assert.equal(
    await page.locator(".drawer select").first().inputValue(),
    "runner/second",
  );
  await page.locator(".drawer .head button").click();
  await picker.click();
  await page.getByText("创建项目", { exact: true }).click();
  await page.getByLabel("新项目名称").fill("Third");
  await page.getByText("创建并配置").click();
  await page.getByLabel("选择本机项目").waitFor();
  assert.equal(await page.getByLabel("选择本机项目").inputValue(), "third");
  await page.locator("#web").fill("https://example.test");
  await page.getByText("保存并继续").click();
  await page.getByText("确认关联项目", { exact: true }).click();
  await page.getByText("还没有临时测试任务").waitFor();
  assert.equal(calls.at(-1), "runner/third");
  assert.equal((await picker.innerText()).trim(), "Third");
  await picker.click();
  await page.getByText("First", { exact: true }).click();
  await page.getByText("First test").waitFor();
  assert.equal(await page.locator(".shelf .entry").count(), 6);
} finally {
  await browser.close();
}
