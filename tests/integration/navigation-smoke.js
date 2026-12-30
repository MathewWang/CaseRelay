import { waitForServer } from "../fixtures/ready.js";
import { chromium } from "playwright-core";

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import http from "node:http";
import assert from "node:assert/strict";
const dir = fs.mkdtempSync(os.tmpdir() + "/relay-nav-");
const origin = "http://127.0.0.1:14417";
const admin = "http://127.0.0.1:14418";
let danger = false;
let blocked = false;
const site = http
  .createServer((req, res) => {
    if (req.url === "/delete") danger = true;
    res.setHeader("Content-Type", "text/html;charset=utf-8");
    res.end(
      blocked
        ? "<main>权限不足：仅可查看首页</main>"
        : `<nav><a href="/delete">删除订单统计</a><a href="/dashboard" aria-label="订单看板">订单看板</a></nav><main>${req.url === "/dashboard" ? "<button role=\"tab\" onclick=\"document.querySelector('p').textContent='订单状态筛选'\">订单统计（月报）</button><p>表现</p>" : "首页"}</main>`,
    );
  })
  .listen(14418, "127.0.0.1");
const server = spawn(
  process.execPath,
  [process.argv.includes("--live") ? "server.js" : "tests/fixtures/server.js"],
  {
    env: { ...process.env, PORT: 14417, DATA_DIR: dir },
  },
);

const post = async (route, d = {}) => {
  const res = await fetch(origin + "/" + route, {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify(d),
  });
  const out = await res.json();
  assert.ok(res.ok, out.error);
  return out;
};
let browser;
try {
  await waitForServer(server);
  await post("settings", { admin });
  const goal = "检查订单统计页是否能看到订单状态筛选文字，不要修改数据。";
  const plan = await post("generate", { goal });
  console.log(
    plan.navigation,
    plan.steps.map((s) => s.label),
    plan.pending,
  );
  assert.deepEqual(plan.navigation.route, ["订单看板", "订单统计（月报）"]);
  assert.equal(plan.steps.filter((x) => x.action === "menu").length, 2);
  const task = (await post("run", { ...plan, title: "订单统计", goal }))
    .runs[0];
  await post("approve", { id: task.id });
  await post("start", { id: task.id });
  for (let n = 0; n < 30; n++) {
    const r = (await post("state")).runs[0];
    if (r.end) {
      assert.equal(r.status, "passed");
      break;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  assert.equal((await post("state")).runs[0].status, "passed");
  assert.ok(!danger);
  blocked = true;
  browser = await chromium.launch({ channel: "chrome" });
  const p = await browser.newPage();
  p.on("pageerror", console.error);
  await p.goto(origin);
  const click = (t) => p.getByText(t, { exact: true }).first().click();
  await click("新建任务");
  await p.fill("textarea", goal);
  await click("生成测试用例");
  await p
    .getByText("待补充 · 未执行", { exact: true })
    .waitFor({ timeout: 150000 });
  assert.equal(
    await p.getByRole("button", { name: "确认用例", exact: true }).count(),
    0,
  );
  console.log(await p.locator(".body").innerText());
  await p.reload();
  await click("继续上次待补充方案");
  await click("补充条件 / 引导路径");
  await p.locator("#guide").waitFor();
  assert.equal(await p.locator("textarea").inputValue(), goal);
  console.log("Navigation, replay, pending cases, restore and guidance passed");
} finally {
  await browser?.close();
  site.close();
  server.kill();
  fs.rmSync(dir, { recursive: true, force: true });
}
