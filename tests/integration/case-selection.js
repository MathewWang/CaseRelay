import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { confirmPlan } from "../../cloud/review.mjs";
import { validate } from "../../src/domain/plan.js";
const origin = "https://console.example.test";
const sites = ["web", "admin"];
const inputs = validate(
  sites.flatMap((site, i) =>
    ["open", "see"].map((action) => ({
      caseName: i ? "[P1] 运营审核" : "[P0] 首页",
      action,
      site,
      target: "原断言",
    })),
  ),
  sites,
);
let task = {
  id: "review",
  owner: "me",
  created: Date.now(),
  status: "review",
  title: "双端回归",
  sites,
  report: { inputs, steps: inputs.map((s) => s.label) },
};
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage();
  const sent = [],
    errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(4000);
  await p.addInitScript(() => sessionStorage.setItem("caserelay-id", "test"));
  await p.route("**/*", (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === "/config.json") return r.fulfill({ json: { api: origin } });
    if (path === "/team") {
      const body = r.request().postDataJSON();
      if (body.action === "list")
        return r.fulfill({ json: { user: "me", devices: [], tasks: [task] } });
      if (body.action !== "detail") sent.push(body.action);
      if (body.action === "confirm") task = confirmPlan(task, body.inputs);
      return r.fulfill({ json: task });
    }
    if (path === "/" || path.startsWith("/assets/"))
      return r.fulfill({
        path: "dist" + (path === "/" ? "/index.html" : path),
      });
    return r.abort();
  });
  await p.goto(origin);
  await p.getByText(task.title, { exact: true }).click();
  const drawer = p.locator(".drawer");
  await drawer.getByText("已选 2 / 2").waitFor();
  const confirm = drawer.getByRole("button", { name: "确认用例", exact: true });
  await drawer.getByLabel("全选", { exact: true }).uncheck();
  assert(await confirm.isDisabled());
  await drawer.getByLabel(/选择 .*运营审核/).check();
  await drawer.getByText("已选 1 / 2").waitFor();
  const group = drawer.locator(".group").last();
  await group.locator(".toggle").click();
  assert.equal(await group.locator("li").count(), 2);
  await group.getByText("编辑", { exact: true }).click();
  await group.getByPlaceholder("页面上的精确文字").fill("待审核");
  await drawer.getByText("刷新结果", { exact: true }).click();
  await drawer.getByText("已选 1 / 2").waitFor();
  await p.setViewportSize({ width: 375, height: 760 });
  assert(
    await drawer
      .locator(".body")
      .evaluate((e) => e.scrollWidth <= e.clientWidth),
  );
  await confirm.click();
  await drawer.getByText("开始测试", { exact: true }).waitFor();
  assert.deepEqual(sent, ["confirm"]);
  assert.deepEqual(
    task.report.inputs.map((s) => s.site),
    ["admin", "admin"],
  );
  assert.equal(task.report.inputs[1].target, "待审核");
  assert.equal(await drawer.locator(".caseHead").count(), 1);
  await drawer.locator(".caseHead").click();
  await drawer.getByText(/验证可见「待审核」/).waitFor();
  task = {
    ...task,
    status: "review",
    pr: 42,
    batch: "example",
    total: 1,
    report: { inputs, steps: inputs.map((s) => s.label) },
  };
  await p.reload();
  await p.getByText(/查看同批/).click();
  await p.getByText(/批量确认（/).click();
  await drawer.getByLabel(/全选本页/).check();
  await drawer.getByLabel(/选择 .*运营审核/).uncheck();
  await drawer.getByRole("button", { name: /确认用例（1/ }).click();
  await p.getByText(/批量开始（/).waitFor();
  assert.deepEqual(
    task.report.inputs.map((s) => s.site),
    ["web", "web"],
  );
  assert.deepEqual(sent, ["confirm", "confirm"]);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
