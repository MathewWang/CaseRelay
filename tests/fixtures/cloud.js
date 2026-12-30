import fs from "node:fs";
import assert from "node:assert/strict";
import { records } from "./records.js";
const root = process.env.DATA_DIR || ".data";
async function signIn(p, name) {
  const [user, password] = fs
    .readFileSync(root + "/member-" + name + ".txt", "utf8")
    .trim()
    .split("\n");
  await p.locator("input[autocomplete=username]").fill(user);
  await p.locator("input[type=password]").fill(password);
  await p.getByText("登录", { exact: true }).click();
  await p
    .getByText("团队测试任务", { exact: true })
    .waitFor({ timeout: 20000 });
}
export async function cloudSmoke(p, b, dir) {
  const { origin } = JSON.parse(fs.readFileSync(root + "/console.json"));
  const click = (t) => p.getByText(t, { exact: true }).first().click();
  p.setDefaultTimeout(15000);
  await p.context().grantPermissions(["local-network-access"], { origin });
  await click("执行设备");
  await click("关联并打开云端工作区");
  try {
    await signIn(p, process.env.CASE_MEMBER);
    assert.equal(new URL(p.url()).origin, origin);
    assert.equal(new URL(p.url()).hash, "");
    await click("执行设备");
    await p.locator(".body input[type=checkbox]").check();
    await click("确认关联项目");
    await p.locator(".drawer").waitFor({ state: "hidden" });
    console.log("Cloud login and local binding passed");
    for (const blind of [false, true]) {
      await click("新建任务");
      if (blind) await click("盲测回归");
      else await p.getByPlaceholder("PR 编号").fill("42");
      await click("生成测试用例");
      await p
        .getByText("本人确认并执行", { exact: true })
        .waitFor({ timeout: 165000 });
      await click("本人确认并执行");
      await p
        .getByText("查看截图 1", { exact: true })
        .waitFor({ timeout: 80000 });
      await click("查看截图 1");
      await p.waitForFunction(
        () => document.querySelector(".body img")?.naturalWidth > 0,
      );
      const task = records(dir).runs[0];
      assert.equal(task.status, "passed");
      assert.equal(task.blind, blind);
      assert.equal(task.changes.length, blind ? 0 : 1);
      assert.ok(task.teamId);
      console.log(blind ? "Blind cloud pass" : "PR cloud pass");
      await p.getByRole("dialog").locator("button.ghost").first().click();
    }
    const second = await b.newPage();
    await second.goto(origin);
    await signIn(second, process.env.CASE_OBSERVER);
    await second.locator("tbody tr").first().click();
    await second.getByText("查看截图 1", { exact: true }).click();
    await second.waitForFunction(
      () => document.querySelector(".body img")?.naturalWidth > 0,
    );
    assert.equal(await second.getByText("本人确认并执行").count(), 0);
    console.log("Second user read report and screenshot without pairing");
  } catch (e) {
    console.error(
      "Page status",
      await p.locator("#toast").allTextContents(),
      (await p.locator("body").innerText()).slice(-300),
    );
    throw e;
  }
}
