import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { visualFrame } from "../../src/browser/visual.js";
import { explore } from "../../src/browser/navigation.js";
import { createPlanner } from "../../src/agents/planner.js";
test("masked views hide text and images, reject login prompts and guide only safe navigation", async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const p = await browser.newPage();
    await p.route("**/*", (r) =>
      r.fulfill({
        contentType: "text/html",
        body: '<nav><a href="/other">Other</a><a href="/feed">Feed</a><a href="/delete">Delete</a></nav><p>Private A</p><input value="secret"><canvas style="background:red"></canvas>',
      }),
    );
    await p.goto("https://test.invalid/");
    const labels = ["Feed", "Other"];
    const first = await visualFrame(p, "web", labels);
    assert.ok(first.length > 500);
    await p.evaluate(() => {
      document.querySelector("p").textContent = "Private B";
      document.querySelector("canvas").style.background = "blue";
      document.querySelector("input").value = "changed";
    });
    assert.ok(first.equals(await visualFrame(p, "web", labels)));
    const admin = await visualFrame(p, "admin", labels);
    const planner = createPlanner({
      invoke: async (a, prompt, schema, images) => {
        assert.deepEqual(images, [first, admin]);
        assert.ok(!prompt.includes("secret"));
        return { picks: [] };
      },
    });
    await planner.pickLandmarks({}, { web: labels, admin: labels }, "", {
      web: { visual: first, landmarks: labels },
      admin: { visual: admin, landmarks: labels },
    });
    await p.locator("input").evaluate((i) => (i.type = "password"));
    assert.equal(await visualFrame(p, "web", labels), undefined);
    const nav = await explore(
      p,
      "Other",
      [],
      async (choices) => {
        assert.ok(!choices.includes("Delete"));
        return "Feed";
      },
      true,
    );
    assert.deepEqual(nav.route, ["Feed"]);
  } finally {
    await browser.close();
  }
});
