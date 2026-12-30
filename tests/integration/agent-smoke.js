import { records } from "../fixtures/records.js";
import { waitForServer } from "../fixtures/ready.js";
// Pass --live to use the logged-in Codex CLI with a disposable local site.
import http from "node:http";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import assert from "node:assert/strict";

const tmp = fs.mkdtempSync(os.tmpdir() + "/relay-agent-test-");
const site = http
  .createServer((req, res) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    if (req.headers.cookie !== "relayExample=trial") {
      res.setHeader("Set-Cookie", "relayExample=trial; Path=/; HttpOnly");
      return res.end("登录成功");
    }
    res.end(
      "<main>会员中心<button onclick=\"this.innerText='已展开'\">查看详情</button></main>",
    );
  })
  .listen(14328, "127.0.0.1");
const server = spawn(
  process.execPath,
  [process.argv.includes("--live") ? "server.js" : "tests/fixtures/server.js"],
  {
    env: { ...process.env, PORT: 14327, DATA_DIR: tmp },
  },
);
const origin = "http://127.0.0.1:14327";
const request = async (path, data = {}) => {
  const res = await fetch(origin + "/" + path, {
    method: "POST",
    headers: { origin, "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const result = await res.json();
  assert.ok(res.ok, result.error);
  return result;
};
try {
  await waitForServer(server);
  await request("settings", { web: "http://127.0.0.1:14328" });
  await request("login", { site: "web" });
  await request("capture", { site: "web" });
  const goal = "验证会员中心有查看详情按钮，点击后应显示「已展开」。";
  const proposal = await request("generate", { goal });
  assert.equal(proposal.use[0], "web");
  assert.ok(
    proposal.steps.some((c) => c.action === "click" && c.target === "查看详情"),
  );
  console.log(proposal.steps.map((x) => x.label));
  for (const negative of [false, true]) {
    const steps = [...proposal.steps];
    if (negative)
      steps.push({ site: "web", action: "see", target: "这是不存在的文字" });
    let r = (await request("run", { title: "自检", ...proposal, steps, goal }))
      .runs[0];
    await request("approve", { id: r.id });
    await request("start", { id: r.id });
    for (let i = 0; i < 180; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      r = (await request("state")).runs[0];
      if (r.end && !r.analyzing) break;
    }
    console.log(r.status, r.analysis);
    assert.equal(r.status, negative ? "failed" : "passed");
    if (negative) assert.ok(r.analysis && !r.analysis.includes("分析未完成"));
  }
  assert.ok(!JSON.stringify(records(tmp)).includes("relayExample"));
  await request("logout");
} finally {
  site.close();
  server.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
