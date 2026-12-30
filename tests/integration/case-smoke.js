import { waitForServer } from "../fixtures/ready.js";
import { chromium } from "playwright-core";
import http from "node:http";

import fs from "node:fs";
import os from "node:os";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
const dir = fs.mkdtempSync(os.tmpdir() + "/relay-case-");
const origin = "http://127.0.0.1:14447",
  admin = "http://127.0.0.1:14448";
let load = 0;
const site = http
  .createServer((req, res) => {
    res.setHeader("Content-Type", "text/html;charset=utf-8");
    if (req.url !== "/") return res.end("");
    load++;
    res.end(
      `<input placeholder="搜索"><button onclick="document.querySelector('p').textContent='已清空'"><span>清空筛选</span></button><p>初始</p><button>同名</button><button>同名</button>${load < 3 ? "<button>清空筛选</button>" : ""}`,
    );
  })
  .listen(14448, "127.0.0.1");
fs.writeFileSync(dir + "/codex", "#!/bin/sh\nexit 1\n", { mode: 0o700 });
const server = spawn(process.execPath, ["server.js"], {
  env: {
    ...process.env,
    PORT: 14447,
    DATA_DIR: dir,
    PATH: dir + ":" + process.env.PATH,
  },
});
const post = async (route, d = {}) => {
  const r = await fetch(origin + "/" + route, {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify(d),
  });
  const result = await r.json();
  assert.ok(r.ok, result.error);
  return result;
};
let browser;
try {
  await waitForServer(server);
  const { env } = await post("settings", { admin });
  const steps = [
    ["A", "open"],
    ["A", "click", "清空筛选"],
    ["A", "see", "已清空"],
    ["B", "open"],
    ["B", "click", "同名"],
    ["B", "see", "已清空"],
    ["C", "see", "初始"],
    ["D", "open"],
    ["D", "see", "初始"],
    ["E", "fill", "搜索", "未提交"],
    ["E", "click", "清空筛选"],
    ["E", "see", "已清空"],
  ].map(([caseName, action, target = "", value = ""]) => ({
    site: "admin",
    caseName,
    action,
    target,
    value,
  }));
  let run = (
    await post("run", {
      title: "重试自检",
      goal: "点击清空筛选",
      steps,
      versions: {},
      env,
    })
  ).runs[0];
  await post("approve", { id: run.id });
  await post("start", { id: run.id });
  for (let n = 0; n < 60; n++) {
    run = (await post("state")).runs[0];
    if (run.end) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  console.log(run.cases.map((g) => [g.name, g.status, g.attempts.length]));
  assert.deepEqual(
    run.cases.map((g) => g.status),
    ["passed", "blocked", "blocked", "passed", "passed"],
  );
  assert.deepEqual(
    run.cases.map((g) => g.attempts.length),
    [3, 3, 0, 1, 1],
  );
  assert.ok(
    (await fetch(origin + "/" + run.cases[0].attempts[0].results[1].shot)).ok,
  );
  const before = load;
  browser = await chromium.launch({ channel: "chrome" });
  const p = await browser.newPage();
  p.setDefaultTimeout(12000);
  p.on("pageerror", console.error);
  await p.goto(origin);
  await p.getByText("重试自检", { exact: true }).click();
  await p.getByText("重测", { exact: true }).last().click();
  await p.getByText("确认用例", { exact: true }).click();
  await p.getByText("开始测试", { exact: true }).click();
  await p.getByText("重新测试", { exact: true }).waitFor();
  const [retry, old] = (await post("state")).runs;
  assert.equal(retry.status, "passed");
  assert.equal(retry.cases.length, 1);
  assert.equal(retry.cases[0].name, "E");
  assert.equal(retry.parentId, run.id);
  assert.equal(old.status, "blocked");
  assert.match(old.cases[1].reason, /匹配到/);
  assert.equal(load, before + 1);
  console.log("Single-case retest and isolated evidence passed");
} finally {
  await browser?.close();
  site.close();
  server.kill();
  fs.rmSync(dir, { recursive: true, force: true });
}
