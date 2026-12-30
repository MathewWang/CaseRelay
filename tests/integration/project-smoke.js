import { waitForServer } from "../fixtures/ready.js";
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import http from "node:http";

import os from "node:os";
import fs from "node:fs";
import assert from "node:assert/strict";
const tmp = fs.mkdtempSync(os.tmpdir() + "/relay-project-");
const url = "http://127.0.0.1:14337";
const web = "http://127.0.0.1:14338";
const fixture = http
  .createServer((req, res) => {
    res.setHeader("Set-Cookie", "demo=ok; Path=/");
    res.end("ok");
  })
  .listen(14338, "127.0.0.1");
const original = {
  agent: { name: "Original", root: process.cwd(), files: "", model: "" },
  env: { web, admin: "", repo: "owner/one" },
  runs: [
    {
      id: 123,
      title: "旧任务",
      status: "passed",
      end: 123,
      results: [],
      plan: [{}],
      env: { web },
      scope: "test",
    },
  ],
};
fs.writeFileSync(tmp + "/state.json", JSON.stringify(original));
const server = spawn(process.execPath, ["server.js"], {
  env: { ...process.env, PORT: 14337, DATA_DIR: tmp },
});

let browser;
const post = async (route, projectId = "default", data = {}) => {
  const r = await fetch(url + "/" + route, {
    method: "POST",
    headers: { origin: url, "content-type": "application/json" },
    body: JSON.stringify({ projectId, ...data }),
  });
  const out = await r.json();
  assert.ok(r.ok, out.error);
  return out;
};
try {
  await waitForServer(server);
  browser = await chromium.launch({ channel: "chrome" });
  const p = await browser.newPage();
  p.setDefaultTimeout(5000);
  p.on("pageerror", console.error);
  const click = (t) => p.getByText(t, { exact: true }).first().click();
  await p.goto(url);
  await click("默认项目");
  await click("重命名");
  await p.fill("#projectName", "第一组");
  await click("保存名称");
  await click("第一组");
  await click("新建项目");
  await p.fill("#projectName", "第一组");
  await click("创建项目");
  await p.getByText(/已有同名项目/).waitFor();
  await p.fill("#projectName", "第二组");
  await click("创建项目");
  await p.locator("#repo").waitFor();
  const id = new URL(p.url()).searchParams.get("project");
  assert.notEqual(id, "default");
  assert.equal(await p.inputValue("#web"), "");
  await p.fill("#web", web);
  await p.fill("#repo", "https://github.com/owner/two.git");
  await click("保存配置");
  await p.locator("#repo").waitFor({ state: "hidden" });
  await post("agent", id, { name: "Agent 2" });
  await post("login", id, { site: "web" });
  await post("capture", id, { site: "web" });
  await post("logout");
  const second = await post("state", id);
  assert.equal(second.env.repo, "owner/two");
  assert.deepEqual(second.sessions, ["web"]);
  assert.equal(second.agent.name, "Agent 2");
  assert.equal(second.runs.length, 0);
  const run = (
    await post("run", id, { title: "新测试", demo: true, checks: [] })
  ).runs[0];
  await post("approve", id, { id: run.id });
  await post("start", id, { id: run.id });
  await p.reload();
  await p.getByText("新测试").waitFor();
  await click("第二组");
  await p.locator(".projectChoice").filter({ hasText: "第一组" }).click();
  await p.getByText("旧任务").waitFor();
  const first = await post("state");
  assert.deepEqual(first.sessions, []);
  assert.deepEqual(first.env, original.env);
  assert.deepEqual(first.agent, original.agent);
  assert.equal(first.runs.length, 1);
  for (let n = 0; n < 25; n++) {
    const r = (await post("state", id)).runs[0];
    if (r.end) {
      assert.equal(r.status, "passed");
      const file = url + "/" + r.results[0].shot;
      assert.ok(!(await fetch(file)).ok);
      assert.ok((await fetch(file + "?project=" + id)).ok);
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assert.equal((await post("state", id)).runs[0].status, "passed");
  assert.deepEqual(
    JSON.parse(fs.readFileSync(tmp + "/state.json.pre-projects")),
    original,
  );
  console.log(
    "Migration, rename, duplicate validation, creation, switch, background execution, login, agent and screenshot isolation passed.",
  );
} finally {
  await browser?.close();
  server.kill();
  fixture.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
