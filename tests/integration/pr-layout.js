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
  let authorizations = 0,
    expired = false;
  await page.route("**/*", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/pair/authorize") authorizations++;
    if (path === "/github" && expired) {
      expired = false;
      return route.fulfill({
        status: 401,
        json: { error: "expired" },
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
          ? blocked
          : { user: "member", devices: [device], tasks: [blocked] },
      "/team/project": { id: "default", name: "Sample" },
      "/team/wake": { device: "test" },
      "/github": refs,
    };
    if (Object.hasOwn(responses, path))
      return route.fulfill({
        json: responses[path],
        headers: { "access-control-allow-origin": origin },
      });
    if (path === "/" || /^\/assets\/[\w.-]+$/.test(path))
      return route.fulfill({
        path: "dist" + (path === "/" ? "/index.html" : path),
      });
    return route.abort();
  });
  await page.goto(origin);
  await page.getByText(blocked.title, { exact: true }).click();
  await page.getByText(/方案未通过步骤校验/).waitFor();
  await page.getByText("调整并重新生成", { exact: true }).click();
  assert.equal(await page.getByPlaceholder("PR 编号").inputValue(), "42");
  assert.equal(await page.locator(".body textarea").inputValue(), blocked.goal);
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
  assert.equal(await page.locator(".body textarea").inputValue(), blocked.goal);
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
  console.log(
    "PR layout and selection passed at 1280, 585, 390 and 320 pixels",
  );
} finally {
  await browser.close();
}
