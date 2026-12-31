import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { createShares } from "../../cloud/shares.mjs";
const origin = "https://console.example.test";
const task = {
  id: "case",
  owner: "me",
  title: "模拟审核",
  sites: ["admin"],
  status: "failed",
  created: Date.now(),
  project: "demo",
  planInputs: [
    { caseName: "提交审核", site: "admin", action: "click", target: "提交" },
    { caseName: "提交审核", site: "admin", action: "see", target: "审核成功" },
  ],
  report: {
    cases: [{ name: "提交审核", status: "failed", attempts: 3 }],
    steps: ["通过 · 提交", "失败 · 断言 · Conflict"],
  },
};
const data = new Map();
const { actions, read } = createShares({
  task: () => task,
  find: (id) => data.get(id),
  save: (id, v) => data.set(id, v),
  remove: (id) => data.delete(id),
});
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(4000);
  await p.addInitScript(() => sessionStorage.setItem("caserelay-id", "test"));
  await p.route("**/*", async (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === "/config.json") return r.fulfill({ json: { api: origin } });
    if (path === "/team") {
      const body = r.request().postDataJSON();
      if (body.action === "list")
        return r.fulfill({ json: { user: "me", devices: [], tasks: [task] } });
      if (Object.hasOwn(actions, body.action))
        return r.fulfill({ json: await actions[body.action]("me", "", body) });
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
  await drawer.locator(".caseHead").first().click();
  await drawer.getByText("Conflict", { exact: true }).waitFor();
  await drawer.getByText("分享给 AI", { exact: true }).click();
  const dialog = p.locator("dialog[open]");
  await dialog.getByText("确认生成链接").waitFor();
  const preview = await dialog.locator("pre").innerText();
  assert.match(preview, /第 2 步/);
  assert.match(preview, /应显示 审核成功/);
  assert.equal(data.size, 0);
  await dialog.getByText("确认生成链接").click();
  const url = new URL(await dialog.getByLabel("分享链接").inputValue());
  const token = url.pathname.split("/").at(-1);
  assert.equal((await read(token)).body, preview);
  await dialog.getByText("撤销链接").click();
  await dialog.getByText("链接已撤销").waitFor();
  assert.equal((await read(token)).statusCode, 404);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
