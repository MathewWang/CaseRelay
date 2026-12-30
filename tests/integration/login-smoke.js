import http from "node:http";
import { chromium } from "playwright-core";
import { createSessions, loginGate } from "../../src/browser/sessions.js";
import assert from "node:assert/strict";
import { once } from "node:events";
const host = http
  .createServer((req, res) => {
    res.setHeader("Content-Type", "text/html;charset=utf-8");
    if (req.url === "/report" && req.headers.cookie === "test=ok")
      return res.end("<main>订单统计</main>");
    res.setHeader("Set-Cookie", "test=ok; Path=/");
    res.end(
      '<main>登录后继续 使用飞书登录</main><script>setTimeout(()=>location.href="/report",1500)</script>',
    );
  })
  .listen(0, "127.0.0.1");
await once(host, "listening");
const url = "http://127.0.0.1:" + host.address().port;
const s = createSessions();
try {
  assert.ok(loginGate("登录后继续 使用飞书登录"));
  await s.login("admin", url);
  await assert.rejects(s.capture("admin", url, true), /仍在飞书登录页/);
  await new Promise((r) => setTimeout(r, 2100));
  await s.capture("admin", url, true);
  const outline = await s.inspect({ admin: url }, false, ["admin"]);
  assert.equal(outline.admin.text, "订单统计");
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const urls = { admin: url };
    const pages = await s.openPages(browser, urls, false, ["admin"]);
    await pages.admin.goto(urls.admin);
    assert.equal(await pages.admin.locator("main").innerText(), "订单统计");
  } finally {
    await browser.close();
  }
  console.log(
    "Login gate, premature capture, session reuse and selected route passed",
  );
} finally {
  s.clearSessions();
  host.close();
}
