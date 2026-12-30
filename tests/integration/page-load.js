import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { loadPlan, verifyLoaded, loaded } from "../../src/browser/page-load.js";
import { menus } from "../../src/browser/navigation.js";
import { loadScope, settle } from "../../cloud/followup.mjs";
import { confirmPlan } from "../../cloud/review.mjs";
test("one sentence becomes independent read-only page checks with limited coverage", async () => {
  const item = {
    name: "Opr 业务回归",
    expected: "用户管理、数据分析、支付记录等页面可正常打开。",
  };
  const scope = loadScope({}, item, "页面正常加载就行啊");
  assert.ok(scope);
  assert.equal(loadScope({}, item, "页面正常加载后还要核对合计"), undefined);
  assert.equal(
    loadScope({ dataPlan: "write" }, item, "页面正常加载就行"),
    undefined,
  );
  const steps = loadPlan(
    scope,
    { admin: { entries: ["用户管理", "数据分析", "支付记录"] } },
    false,
  );
  assert.deepEqual(
    steps.filter((s) => s.action === "menu").map((s) => s.target),
    ["用户管理", "数据分析", "支付记录"],
  );
  assert.equal(
    confirmPlan(
      {
        status: "review",
        sites: ["admin"],
        report: { inputs: steps, steps: steps.map((s) => s.label) },
      },
      steps,
    ).status,
    "confirmed",
  );
  assert.match(
    settle(
      { report: { pending: [{ childId: "test", active: true }] } },
      { id: "test", loadScope: scope, itemIndex: 0, status: "passed" },
    ).report.pending[0].note,
    /仅检查页面加载/,
  );
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    const url = "https://app.invalid/management";
    await page.route("**/*", (r) =>
      r.fulfill({
        contentType: "text/html;charset=utf-8",
        body: '<nav><a href="?tab=paypal-recharges">支付记录</a><a href="/charge">支付记录</a><a href="/pay">支付</a></nav><main><h1>用户管理</h1></main>',
      }),
    );
    await page.goto(url);
    assert.deepEqual(
      (await menus(page)).map((m) => m.label),
      ["支付记录"],
    );
    for (const html of [
      "",
      "<p>加载中...</p>",
      "<div role=alert>权限不足</div><p>其他内容</p>",
    ]) {
      await page
        .locator("main")
        .evaluate(
          (el, html) => (el.innerHTML = "<h1>用户管理</h1>" + html),
          html,
        );
      await assert.rejects(
        verifyLoaded(page, loaded + " · 用户管理", url, 400),
        /未正常加载/,
      );
    }
    await page
      .locator("main")
      .evaluate(
        (el) =>
          (el.innerHTML =
            "<h1>用户管理</h1><table><tr><td>500</td></tr></table>"),
      );
    await verifyLoaded(page, loaded + " · 用户管理", url, 2500);
  } finally {
    await browser.close();
  }
});
