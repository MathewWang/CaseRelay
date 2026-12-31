import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage();
  p.setDefaultTimeout(6000);
  const origin = "https://console.example.test",
    task = {
      id: "test",
      title: "安全回归",
      status: "blocked",
      remaining: 1,
      owner: "me",
      sites: ["web"],
      created: Date.now(),
      report: {
        pending: [
          {
            name: "发现页",
            original: "blocked",
            caseIndex: 0,
            needs: "未识别入口",
          },
        ],
      },
    };
  let sent = [],
    messages = [];
  await p.addInitScript(() => sessionStorage.setItem("caserelay-id", "test"));
  await p.route("**/*", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/config.json")
      return route.fulfill({ json: { api: origin } });
    if (path === "/team") {
      const b = route.request().postDataJSON();
      if (b.action === "list")
        return route.fulfill({
          json: { user: "me", tasks: [task], devices: [] },
        });
      if (b.action === "messages") return route.fulfill({ json: messages });
      if (b.action === "ask") {
        sent.push(b);
        messages.push({
          id: "m",
          at: Date.now(),
          text: "原用例未执行",
          role: "agent",
          agent: "Codex",
        });
      }
      if (b.action === "supplement") sent.push(b);
      return route.fulfill({ json: task });
    }
    if (path === "/" || path.startsWith("/assets/"))
      return route.fulfill({
        path: "dist" + (path === "/" ? "/index.html" : path),
      });
    return route.abort();
  });
  await p.goto(origin);
  await p.getByTitle("Agent 对话").click();
  const chat = p.getByRole("complementary", { name: "Agent 对话" });
  await chat.waitFor();
  const left = await p.locator(".drawer").boundingBox(),
    right = await chat.boundingBox();
  assert(left.x + left.width <= right.x);
  await chat.locator("textarea").fill("哪里出错了");
  await chat.getByText("发送", { exact: true }).click();
  await chat.getByText("原用例未执行").waitFor();
  assert.equal(sent[0].action, "ask");
  await chat.getByTitle("关闭对话").click();
  await p.locator(".caseHead").click();
  await p.getByText("与 Agent 沟通").click();
  await chat.locator("textarea").fill("页面正常加载就行");
  await p.setViewportSize({ width: 375, height: 700 });
  assert(await chat.evaluate((e) => e.scrollWidth <= e.clientWidth));
  await chat.getByText("生成补测用例").click();
  await chat.getByText(/补测已提交/).waitFor();
  assert.equal(sent[1].index, 0);
  assert.equal(sent[1].action, "supplement");
} finally {
  await browser.close();
}
