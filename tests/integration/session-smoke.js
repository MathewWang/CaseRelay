import { records } from "../fixtures/records.js";
import { waitForServer } from "../fixtures/ready.js";
import http from "node:http";
import { once } from "node:events";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const dir = fs.mkdtempSync(os.tmpdir() + "/relay-profile-");
const origin = "http://127.0.0.1:14617";
const admin = "http://127.0.0.1:14618";
let actor = "A",
  expired = false,
  last;
const fixture = http
  .createServer((req, res) => {
    res.setHeader("Content-Type", "text/html;charset=utf-8");
    if (expired) {
      res.end("登录后继续 使用飞书登录");
      return;
    }
    if (!req.headers.cookie) {
      res.setHeader(
        "Set-Cookie",
        "mock=onlyFixture" + actor + "; HttpOnly; Path=/",
      );
      res.end(
        '<script>localStorage.setItem("identity","onlyFixture' +
          actor +
          '")</script><body>Logged in</body>',
      );
    } else {
      last = req.headers.cookie;
      res.end(
        '<main></main><script>document.querySelector("main").textContent=localStorage.getItem("identity")</script>',
      );
    }
  })
  .listen(14618, "127.0.0.1");
let server;
const boot = async () => {
  if (server) {
    server.kill();
    await once(server, "exit");
  }
  server = spawn(process.execPath, ["server.js"], {
    env: { ...process.env, PORT: 14617, DATA_DIR: dir },
  });

  await waitForServer(server);
};
async function post(route, data = {}, ok = true) {
  const res = await fetch(origin + "/" + route, {
    method: "POST",
    headers: { origin, "Content-Type": "application/json" },
    body: JSON.stringify({ site: "admin", ...data }),
  });
  const out = await res.json();
  assert.equal(res.ok, ok, out.error);
  return out;
}
const browser = await chromium.launch({ channel: "chrome" });
try {
  await boot();
  await post("settings", { admin });
  for (actor of ["A", "B"]) {
    await post("login", { name: actor });
    await post("capture");
  }
  const profile = dir + "/sessions/default.bin";
  assert.ok(!fs.readFileSync(profile).includes("onlyFixture"));
  assert.ok(!JSON.stringify(records(dir)).includes("onlyFixture"));
  await boot();
  let state = await post("state");
  assert.ok(!JSON.stringify(state).includes("onlyFixture"));
  assert.equal(state.accounts.length, 2);
  assert.equal(state.accounts.find((x) => x.active).name, "B");
  await post("accounts", { action: "check" });
  assert.equal(last, "mock=onlyFixtureB");
  const p = await browser.newPage();
  p.setDefaultTimeout(8000);
  await p.goto(origin);
  await p.getByText("项目设置", { exact: true }).first().click();
  const id = state.accounts.find((x) => x.name === "A").id;
  await p.getByLabel("admin 测试账号").selectOption(id);
  await p.getByText("运营后台 · A · 已保存", { exact: true }).waitFor();
  await boot();
  await post("accounts", { action: "check" });
  assert.equal(last, "mock=onlyFixtureA");
  expired = true;
  const error = await post("accounts", { action: "check" }, false);
  assert.match(error.error, /过期/);
  await boot();
  state = await post("state");
  assert.equal(state.sessions.length, 0);
  assert.equal(state.accounts.find((x) => x.active).status, "expired");
  await post("accounts", { action: "forget", id });
  assert.equal((await post("state")).accounts.length, 1);
  await post("logout");
  await boot();
  assert.equal((await post("state")).accounts.length, 0);
  assert.ok(!fs.existsSync(profile));
  console.log(
    "Encrypted restart, identity switch, expiration, removal and logout passed",
  );
} finally {
  server?.kill();
  fixture.close();
  await browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
