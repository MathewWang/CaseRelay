import { waitForServer } from "../fixtures/ready.js";
import { records } from "../fixtures/records.js";
import { chromium } from "playwright-core";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
const dir = fs.mkdtempSync(os.tmpdir() + "/caserelay-blind-");
const site = http
  .createServer((req, res) => {
    res.setHeader("Content-Type", "text/html;charset=utf-8");
    res.end("<h1>商品目录</h1><button>删除</button>");
  })
  .listen(14912, "127.0.0.1");
const server = spawn(process.execPath, ["tests/fixtures/server.js"], {
  env: { ...process.env, PORT: 14911, DATA_DIR: dir },
});
let browser;
try {
  await waitForServer(server);
  browser = await chromium.launch({ channel: "chrome" });
  const p = await browser.newPage();
  p.setDefaultTimeout(12000);
  const click = (t) => p.getByText(t, { exact: true }).first().click();
  await p.goto("http://127.0.0.1:14911");
  await click("项目设置");
  await p.fill("#web", "http://127.0.0.1:14912");
  await click("保存配置");
  await p.locator("#web").waitFor({ state: "hidden" });
  await click("新建任务");
  await click("盲测回归");
  assert.equal(await p.locator("textarea").inputValue(), "");
  await click("生成测试用例");
  await p.getByText("刷新页面", { exact: true }).waitFor();
  await click("确认用例");
  await click("开始测试");
  await p.getByText("重新测试", { exact: true }).waitFor();
  const r = records(dir).runs[0];
  assert.ok(r.blind);
  assert.equal(r.status, "passed");
  assert.deepEqual(
    r.plan.map((x) => x.action),
    ["open", "see", "reload", "see"],
  );
  assert.equal(r.changes.length, 0);
  assert.equal(await p.locator("details img").count(), 4);
} finally {
  await browser?.close();
  server.kill();
  site.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
