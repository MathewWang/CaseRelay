import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const origin = "https://console.example.test";
const device = {
  id: "test",
  owner: "member",
  project: "Sample",
  repo: "demo/repo",
  sites: ["web"],
  seen: Date.now(),
};
const blocked = {
  id: "trial",
  owner: "member",
  device: device.id,
  title: "Sample PR #42",
  pr: 42,
  sites: ["web"],
  created: Date.now(),
  goal: "检查筛选",
  status: "blocked",
  report: { pending: [{ name: "检查执行步骤", needs: "缺少可见性验证" }] },
};
const cancelled = {
  ...blocked,
  id: "cancelled",
  title: "Cancelled PR #42",
  status: "cancelled",
  report: {},
};
const refs = [
  "#10079 Short title",
  "#10078 feat(web): " +
    "split utterances into ordered streaming speech segments ".repeat(3).trim(),
  "#10077 修复运营后台" + "long_identifier_".repeat(10),
  ...Array.from({ length: 20 }, (_, i) => "#" + (10076 - i) + " 测试标题"),
];
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  await page.context().grantPermissions(["local-network-access"], { origin });
  await page.addInitScript(() => {
    sessionStorage.setItem("caserelay-id", "test");
  });
  let submission, routine;
  const regressions = [];
  let pin;
  const triggers = [];
  let authorizations = 0,
    expired = false;
  await page.route("**/*", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/team") {
      const body = route.request().postDataJSON();
      if (body.action === "pinRoutine") {
        assert.equal(body.id, blocked.id);
        pin = {
          id: "feed",
          originId: body.id,
          title: "PR #42 回归",
          sites: ["web"],
          device: "test",
          project: "Sample",
        };
        return route.fulfill({ json: pin });
      }
      if (body.action === "create") {
        regressions.push(body);
        return route.fulfill({ json: blocked });
      }
      if (body.action === "triggerRoutine") {
        triggers.push(body);
        return route.fulfill({ json: blocked });
      }
      if (body.action === "routines")
        return route.fulfill({ json: { routines: [] } });
      if (body.action === "saveRoutine") {
        routine = body;
        return route.fulfill({ json: { ...body, id: "feed" } });
      }
    }
    if (path === "/pair/authorize") authorizations++;
    if (path === "/github" && expired) {
      expired = false;
      return route.fulfill({
        status: 401,
        json: { error: "expired" },
        headers: { "access-control-allow-origin": origin },
      });
    }
    if (
      path === "/team" &&
      route.request().postDataJSON().action === "createDay"
    ) {
      submission = route.request().postDataJSON();
      return route.fulfill({ json: { batch: "trial" } });
    }
    if (path === "/feedback") {
      assert.match(
        route.request().postDataJSON().image,
        /^data:image\/jpeg;base64,/,
      );
      return route.fulfill({
        json: {
          priority: "P0",
          title: "编辑冲突",
          symptom: "Conflict",
          steps: "编辑 → 提交",
          precondition: "私有测试剧本",
          expected: "返回明确结果",
        },
        headers: { "access-control-allow-origin": origin },
      });
    }
    const responses = {
      "/pair/ready": { ready: true },
      "/pair/authorize": { code: "test" },
      "/pair/redeem": { key: "test" },
      "/config.json": { api: origin },
      "/team":
        path === "/team" && route.request().postDataJSON().action === "detail"
          ? route.request().postDataJSON().id === cancelled.id
            ? cancelled
            : blocked
          : {
              user: "member",
              devices: [device],
              tasks: [blocked, cancelled],
              routines: pin
                ? [pin]
                : routine
                  ? [{ ...routine, id: "feed", project: "Sample" }]
                  : [],
            },
      "/team/project": { id: "default", name: "Sample" },
      "/team/wake": { device: "test" },
      "/github": refs.map((r, i) => ({
        number: Number(r.split(" ")[0].slice(1)),
        title: r.slice(7),
        at: i < 3 ? "2026-12-29T16:00:00Z" : "2026-12-29T15:59:59Z",
      })),
    };
    if (Object.hasOwn(responses, path))
      return route.fulfill({
        json: responses[path],
        headers: { "access-control-allow-origin": origin },
      });
    if (path === "/" || /^\/assets\/[\w.-]+$/.test(path))
      return route.fulfill({
        path: "dist" + (path === "/" ? "/index.html" : path),
        headers: { "Content-Security-Policy": "img-src 'self' blob:" },
      });
    return route.abort();
  });
  await page.goto(origin);
  await page.getByRole("button", { name: /待确认 0/ }).click();
  await page.getByText("没有符合条件的任务").waitFor();
  await page.getByText("清除筛选").click();
  const search = page.locator(".toolbar input");
  await search.fill("不存在的目标");
  assert.equal(await page.locator("tbody tr").count(), 0);
  await search.fill(blocked.goal);
  await page.locator("tbody tr").first().waitFor();
  await search.clear();
  await page.getByText("新建任务", { exact: true }).click();
  const regression = page.getByRole("button", {
    name: "回归测试",
    exact: true,
  });
  const toggle = page.getByLabel("创建测试数据", { exact: true });
  await regression.click();
  assert.equal(await toggle.isChecked(), false);
  await toggle.check();
  await page.getByText("生成测试用例", { exact: true }).click();
  await page.getByText(/请填写测试数据构造说明/).waitFor();
  await page.getByText("填入剧本审核示例").click();
  assert.match(
    await page.getByLabel(/测试数据构造说明/).inputValue(),
    /\{\{testData\}\}/,
  );
  await page.getByRole("button", { name: "PR 测试", exact: true }).click();
  assert.equal(await page.getByLabel(/测试数据构造说明/).inputValue(), "");
  await regression.click();
  assert.match(
    await page.getByLabel(/测试数据构造说明/).inputValue(),
    /testData/,
  );
  await toggle.uncheck();
  assert.equal(await page.getByLabel(/测试数据构造说明/).count(), 0);
  await page.locator(".drawer .head button[aria-label='关闭窗口']").click();
  for (const write of [true, false]) {
    await page.getByText("新建任务", { exact: true }).click();
    await regression.click();
    await toggle.check();
    await page.getByText("填入剧本审核示例").click();
    if (!write) await toggle.uncheck();
    await page.getByText("生成测试用例", { exact: true }).click();
    await page.getByText(/方案未通过步骤校验/).waitFor();
    assert.equal(regressions.at(-1).pr, 0);
    assert.equal(!!regressions.at(-1).dataPlan, write);
    await page.locator(".drawer .head button[aria-label='关闭窗口']").click();
  }
  await page.getByText("固定常用测试任务").click();
  await page.getByText("使用首页 Feed 示例").waitFor();
  await page.locator(".drawer .head button[aria-label='关闭窗口']").click();

  await page.getByRole("button", { name: "管理固定任务" }).click();
  for (const text of ["新建固定任务", "使用首页 Feed 示例", "保存并生成用例"])
    await page.getByText(text, { exact: true }).click();
  await page.getByText(/方案未通过步骤校验/).waitFor();
  assert.deepEqual(triggers.splice(0), [
    { action: "triggerRoutine", id: "feed" },
  ]);
  assert.equal(routine.title, "例行首页 Feed 回归");
  assert.equal(routine.device, "test");
  assert.deepEqual(routine.sites, ["web"]);
  await page.locator(".drawer .head button[aria-label='关闭窗口']").click();

  await page.getByRole("button", { name: "管理固定任务" }).click();
  await page.getByText("补充场景", { exact: true }).click();
  await page.locator("input[type=file]").setInputFiles({
    name: "case.png",
    mimeType: "image/png",
    buffer: await page.screenshot(),
  });
  const preview = page.getByAltText("反馈截图预览");
  await preview.waitFor();
  assert.ok(
    await preview.evaluate(async (img) => {
      await img.decode();
      return img.naturalWidth > 0;
    }),
  );
  await page.getByLabel("移除截图").click();
  await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 456;
    canvas.height = 123;
    const transfer = new DataTransfer();
    transfer.items.add(
      new File(
        [await new Promise((resolve) => canvas.toBlob(resolve))],
        "paste.png",
        { type: "image/png" },
      ),
    );
    window.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: transfer }),
    );
  });
  await preview.waitFor();
  assert.deepEqual(
    await preview.evaluate(async (img) => {
      await img.decode();
      return [img.naturalWidth, img.naturalHeight];
    }),
    [456, 123],
  );
  await page.getByText("AI 提取场景", { exact: true }).click();
  assert.equal(await page.getByLabel("场景名称").inputValue(), "编辑冲突");
  await page.getByLabel("场景名称").fill("修改后的场景");
  await page.getByText("追加并生成新版用例", { exact: true }).click();
  await page.getByText(/方案未通过步骤校验/).waitFor();
  const append = triggers.pop();
  assert.equal(append.scenario.title, "修改后的场景");
  assert.equal(append.id, "feed");
  assert.ok(!JSON.stringify(append).includes("data:image"));
  await page.locator(".drawer .head button[aria-label='关闭窗口']").click();
  const shelf = page.locator(".shelf");
  await shelf.getByTitle("搜索固定任务").click();
  await shelf.locator("input").fill("unmatched");
  await shelf.getByText("没有匹配的固定任务").waitFor();
  await shelf.locator("input").fill("feed");
  for (const label of ["生成用例"]) {
    await shelf.getByTitle(label, { exact: true }).click();
    await page.locator(".drawer .head button[aria-label='关闭窗口']").click();
  }
  assert.deepEqual(
    triggers.map((t) => [t.id, t.refresh]),
    [["feed", false]],
  );
  await page.getByText(blocked.title, { exact: true }).click();
  await page.getByText(/方案未通过步骤校验/).waitFor();
  await page.getByRole("button", { name: "任务信息", exact: true }).click();
  await page.getByText("转为固定任务", { exact: true }).click();
  await page.getByText(/已固定 · PR #42 回归/).waitFor();
  assert.equal(
    await page.getByText("转为固定任务", { exact: true }).count(),
    0,
  );
  assert.equal(triggers.length, 1);
  await page.locator(".drawer .head button[aria-label='关闭窗口']").click();
  await page.getByText(cancelled.title, { exact: true }).click();
  await page.getByText("重新生成", { exact: true }).click();
  assert.equal(await page.getByPlaceholder("PR 编号").inputValue(), "42");
  assert.equal(await page.getByLabel(/测试目标/).inputValue(), blocked.goal);
  await page.getByText("读取 PR", { exact: true }).click();
  const rows = page.locator(".pr-option");
  await rows.first().waitFor();
  assert.equal(await rows.count(), refs.length);
  assert.equal(authorizations, 1);
  assert.equal(await page.getByPlaceholder("PR 编号").inputValue(), "42");
  expired = true;
  await page.getByText("读取 PR", { exact: true }).click();
  await rows.first().waitFor();
  assert.equal(authorizations, 2);
  assert.equal(await page.getByLabel(/测试目标/).inputValue(), blocked.goal);
  assert.equal(await page.getByPlaceholder("PR 编号").inputValue(), "42");
  for (const width of [1280, 585, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    assert.equal(
      await page
        .locator(".pr-list,.pr-option,.pr-title,.pr-number")
        .evaluateAll((elements) =>
          elements.every(
            (e) =>
              e.scrollWidth <= e.clientWidth &&
              (e.classList.contains("pr-list") ||
                e.scrollHeight <= e.clientHeight),
          ),
        ),
      true,
      "overflow at " + width,
    );
    await rows.nth(1).click();
    assert.equal(await page.getByPlaceholder("PR 编号").inputValue(), "#10078");
    assert.equal(await rows.nth(1).getAttribute("aria-pressed"), "true");
    await page.getByPlaceholder("PR 编号").fill("10077");
    assert.equal(await rows.nth(2).getAttribute("aria-pressed"), "true");
    assert.equal(
      await page.locator('.pr-option[aria-pressed="true"]').count(),
      1,
    );
  }
  const all = page.getByText("全选当天", { exact: true });
  assert.equal(await all.count(), 2);
  await all.first().click();
  assert.equal(
    await page.locator('.pr-option[aria-pressed="true"]').count(),
    3,
  );
  await rows.nth(1).click();
  await page.getByLabel(/测试数据构造说明/).fill("仅新建测试剧本并清理");
  await page.getByText("为 2 个 PR 生成用例", { exact: true }).click();
  await page.getByText("返回全部任务", { exact: true }).waitFor();
  assert.equal(submission.dataPlan, "仅新建测试剧本并清理");
  assert.deepEqual(submission.numbers, [10079, 10077]);
  assert.equal(submission.day, "2026-12-30");
  assert.equal(submission.by, "merged");
  console.log(
    "PR layout and selection passed at 1280, 585, 390 and 320 pixels",
  );
} finally {
  await browser.close();
}
