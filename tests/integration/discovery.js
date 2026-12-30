import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import {
  discoveryPlan,
  isDiscoveryCheck,
} from "../../src/browser/discovery.js";
import { discoveryItem } from "../../src/domain/discovery.js";
import { perform } from "../../src/browser/actions.js";
test("automatic discovery supplement waits for a card, opens its details and rejects external links", async () => {
  const t = { routineId: "r", sites: ["web"] },
    item = { name: "[P0] Web 发现页角色内容加载", expected: "可见详情" };
  const d = { ...t, supplement: true, discovery: discoveryItem(t, item) };
  assert.ok(isDiscoveryCheck(d));
  assert.ok(!isDiscoveryCheck({ ...d, blind: true }));
  assert.ok(!discoveryItem({ ...t, pr: 42 }, item));
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const p = await browser.newPage(),
      url = "https://test.invalid/",
      state = {},
      path = "/characters/11111111-1111-1111-1111-111111111111",
      intro = "A very long example description for testing.";
    await p.route("**/*", (r) =>
      r.fulfill({
        contentType: "text/html",
        body:
          r.request().url() === url
            ? `<main hidden><a href="${path}"><h2>Example</h2><p>${intro}</p></a></main><script>setTimeout(()=>document.querySelector('main').hidden=false,800)</script>`
            : `<h1>Example</h1><button data-story-details aria-expanded="false" onclick="document.querySelector('section').hidden=false">Details</button><section hidden aria-label="Character details">${intro}</section>`,
      }),
    );
    const steps = discoveryPlan();
    for (const c of steps) await perform(p, c, url, state);
    await p.goto(url);
    await perform(p, steps[1], url, state);
    await p
      .locator("a")
      .evaluate((a) => (a.href = "https://other.invalid" + a.pathname));
    await assert.rejects(perform(p, steps[2], url, state), /未找到/);
  } finally {
    await browser.close();
  }
});
