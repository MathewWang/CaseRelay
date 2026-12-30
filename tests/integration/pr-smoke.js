import { records } from "../fixtures/records.js";
import { waitForServer } from "../fixtures/ready.js";
import { chromium } from "playwright-core";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import { spawn } from "node:child_process";

import assert from "node:assert/strict";
const dir = fs.mkdtempSync(os.tmpdir() + "/relay-pr-");
const cloud = process.argv.includes("--cloud");
const port = cloud ? 4317 : 14347;
const config = (process.env.DATA_DIR || ".data") + "/console.json";
if (cloud) {
  fs.copyFileSync(config, dir + "/console.json");
  fs.copyFileSync(
    (process.env.DATA_DIR || ".data") + "/team.json",
    dir + "/team.json",
  );
}
const url = "http://127.0.0.1:14348";
const site = http
  .createServer((req, res) => {
    res.setHeader("Content-Type", "text/html;charset=utf-8");
    res.end(
      "<main><h1>商品目录</h1><button onclick=\"document.querySelector('p').textContent='本月已归档'\">查看详情</button><p>待处理</p></main>",
    );
  })
  .listen(14348, "127.0.0.1");
const pr = {
  number: 42,
  title: "调整列表操作",
  changed_files: 1,
  head: { sha: "abcde12345" },
  base: { sha: "f123" },
};
const files = [
  {
    filename: "List.tsx",
    patch:
      '@@ -1 +1 @@\n-<button>查看详情</button>\n+<button onClick={()=>setMessage("本月已归档")}>查看详情</button>',
  },
];
fs.writeFileSync(
  dir + "/gh",
  '#!/usr/bin/env node\nconsole.log(JSON.stringify(process.argv[3].includes("/files")?' +
    JSON.stringify(files) +
    ":" +
    JSON.stringify(pr) +
    "))",
  { mode: 0o700 },
);
const server = spawn(
  process.execPath,
  [process.argv.includes("--live") ? "server.js" : "tests/fixtures/server.js"],
  {
    env: {
      ...process.env,
      PATH: dir + ":" + process.env.PATH,
      PORT: port,
      DATA_DIR: dir,
    },
  },
);
let b;
try {
  await waitForServer(server);
  b = await chromium.launch({ channel: "chrome" });
  const p = await b.newPage();
  p.setDefaultTimeout(6000);
  p.on("pageerror", console.error);
  const click = (t) => p.getByText(t, { exact: true }).first().click();
  await p.goto("http://127.0.0.1:" + port);
  await click("项目设置");
  await p.fill("#web", url);
  await p.fill("#repo", "demo/example");
  await click("保存配置");
  await p.locator("#web").waitFor({ state: "hidden" });
  if (cloud) {
    const { cloudSmoke } = await import("../fixtures/cloud.js");
    await cloudSmoke(p, b, dir);
  } else {
    await click("新建任务");
    await p.fill("#prNumber", "42");
    await click("添加 PR");
    await p.locator("#ghArea input:checked").waitFor();
    assert.equal(await p.getByLabel(/测试目标/).inputValue(), "");
    await click("生成测试用例");
    await p.locator(".step,.body .err").first().waitFor({ timeout: 148000 });
    console.log(await p.locator(".body").innerText());
    await p.getByText(/已读取 1\/1/).waitFor();
    await click("确认用例");
    await click("开始测试");
    await p.getByText("重新测试", { exact: true }).waitFor({ timeout: 30000 });
    const r = records(dir).runs[0];
    assert.equal(r.status, "passed");
    assert.equal(r.changes[0].number, 42);
    assert.ok(
      r.plan.some((s) => s.target === "本月已归档" && s.action === "see"),
    );
    assert.ok(!JSON.stringify(r).includes("onClick"));
    console.log("PR → Agent → review → Chrome passed");
  }
} finally {
  await b?.close();
  server.kill();
  site.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
