// Opt-in smoke test on an idle workstation. No real project or cloud binding is created.
import { chromium } from "playwright-core";
import { startRunner } from "../../src/sdk.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const root = process.env.DATA_DIR || ".data";
const member = process.env.CASE_MEMBER;
assert.ok(member && /^[\w.-]+$/.test(member));
const { origin } = JSON.parse(fs.readFileSync(path.join(root, "console.json")));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "case-setup-"));
const browser = await chromium.launch({ channel: "chrome" });
let runner;
try {
  for (const name of ["console.json", "team.json"])
    fs.copyFileSync(path.join(root, name), path.join(dir, name));
  const p = await browser.newPage();
  p.setDefaultTimeout(12000);
  const click = (t) => p.getByText(t, { exact: true }).first().click();
  await p.context().grantPermissions(["local-network-access"], { origin });
  await p.goto(origin);
  assert.equal(new URL(p.url()).origin, origin);
  const [user, pw] = fs
    .readFileSync(path.join(root, "member-" + member + ".txt"), "utf8")
    .trim()
    .split("\n");
  await p.locator("input[autocomplete=username]").fill(user);
  await p.locator("input[type=password]").fill(pw);
  await click("登录");
  await click("执行设备");
  await click("打开本机配置");
  await p.getByText("重新检测", { exact: true }).waitFor();
  console.log("Offline recovery visible");
  runner = await startRunner({ dir, port: 4317 });
  await click("重新检测");
  await p.getByPlaceholder("默认项目").fill("Onboarding");
  await p.fill("#web", "https://example.org");
  await click("保存并继续");
  await click("关联并打开云端工作区");
  await p.getByText("确认关联项目", { exact: true }).waitFor();
  assert.equal(new URL(p.url()).origin, origin);
  assert.equal(
    await p.locator(".body option:checked").innerText(),
    "Onboarding",
  );
  assert.equal(fs.existsSync(path.join(dir, "binding.json")), false);
  console.log(
    "Blank project, local setup and return to team confirmation passed",
  );
} finally {
  await browser.close();
  await runner?.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
