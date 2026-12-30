import { waitForServer } from "../fixtures/ready.js";
import { chromium } from "playwright-core";
import http from "node:http";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import assert from "node:assert/strict";
const seed = process.argv.includes("--demo");
const dir = fs.mkdtempSync(os.tmpdir() + "/relay-test-");
const server = seed
  ? null
  : spawn(process.execPath, ["server.js"], {
      env: { ...process.env, PORT: 14317, DATA_DIR: dir },
    });
try {
  if (server) await waitForServer(server);
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const p = await browser.newPage();
    p.setDefaultTimeout(15000);
    let errors = [];
    p.on("pageerror", (e) => {
      errors.push(e);
      console.log(e);
    });
    await p.goto("http://127.0.0.1:" + (seed ? 4317 : 14317));
    const click = (t) => p.getByText(t, { exact: true }).first().click();
    for (let fail of [true, false]) {
      await click("新建任务");
      if (fail) await p.getByText(/启用示例缺陷/).click();
      await click("仅做基础检查");
      await click("创建并等待确认");
      await click("确认用例");
      await click("开始测试");
      await p.getByText("重新测试", { exact: true }).waitFor();
      console.log(await p.locator(".body").innerText());
      assert.equal(await p.locator("details img").count(), fail ? 12 : 4);
      assert.equal(
        await p.locator(".caseBlock > details[open]").count(),
        Number(fail),
      );
      await p.reload();
    }
    await p.locator("tbody tr").first().waitFor();
    await p.screenshot({
      path: seed ? "docs/design/demo.png" : dir + "/demo.png",
    });
    if (!seed) {
      const web = http
        .createServer((req, res) => res.end("<body><h1>Welcome</h1></body>"))
        .listen(14318, "127.0.0.1");
      try {
        await click("项目设置");
        await p.fill("#web", "http://127.0.0.1:14318");
        await click("保存配置");
        await p.locator("#web").waitFor({ state: "hidden" });
        await click("新建任务");
        await click("固定站点");
        await click("仅做基础检查");
        await p.fill("#expected", "Welcome");
        await click("添加");
        await click("创建并等待确认");
        await click("确认用例");
        await click("开始测试");
        await clickWait();
        async function clickWait() {
          await p.getByText("重新测试", { exact: true }).waitFor();
        }
        assert.equal(await p.locator("details img").count(), 2);
        assert.equal(await p.locator("details[open]").count(), 0);
        await click("重新测试");
        await click("取消任务");
        await p.locator(".drawer").waitFor({ state: "hidden" });
        console.log("Fixed URL, text assertion, retry and cancellation passed");
      } finally {
        web.close();
      }
    }
    assert.equal(errors.length, 0);
  } finally {
    await browser.close();
  }
} finally {
  server?.kill();
  fs.rmSync(dir, { recursive: true, force: true });
}
