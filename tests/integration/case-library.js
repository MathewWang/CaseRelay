import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { definition, saveDefinition } from "../../cloud/case-set.mjs";
import { scriptRecipe, scriptPlan } from "../../src/domain/script-recipe.js";
const origin = "https://console.example.test";
let task = {
  id: "root",
  owner: "me",
  created: Date.now(),
  status: "completed",
  title: "审核",
  sites: ["web", "admin"],
  dataPlan: scriptRecipe,
  confirmedAt: 1,
  planInputs: scriptPlan(),
  report: { steps: scriptPlan().map((s) => s.label) },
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
      if (body.action === "saveCaseSet")
        task = saveDefinition(task, body, "two");
      if (["caseSet", "saveCaseSet"].includes(body.action))
        return r.fulfill({ json: definition(task) });
      if (body.action === "runCases")
        return r.fulfill({ json: { ...task, id: "run", status: "approved" } });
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
  await drawer.getByText("维护用例").click();
  const modal = p.getByRole("dialog", { name: "维护用例" });
  await modal.getByLabel("审核范围").selectOption("description");
  await modal.getByText("10 步").waitFor();
  await modal.getByText("确认保存用例").click();
  await modal.getByText("已保存，尚未执行。").waitFor();
  assert.deepEqual(sent, ["caseSet", "saveCaseSet"]);
  assert.equal(task.planInputs.length, 8);
  assert.equal(task.savedCases.inputs.length, 10);
  await modal.getByText(/开始测试/).click();
  await modal.waitFor({ state: "hidden" });
  assert.deepEqual(sent, ["caseSet", "saveCaseSet", "runCases"]);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
