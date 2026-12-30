import { assert } from "../domain/validation.js";
import { validate } from "../domain/plan.js";

const list = "发现页已加载可打开的角色卡片";
const open = "发现页中带简介的角色卡片";
const detail = "角色详情地址、标题和简介与卡片一致";
export function discoveryPlan(name = "[P0] Web 发现页角色内容加载") {
  return validate(
    [
      ["open", ""],
      ["see", list],
      ["click", open],
      ["see", detail],
    ].map(([action, target]) => ({
      site: "web",
      action,
      target,
      caseName: name,
    })),
    ["web"],
  );
}
export function isDiscoveryCheck(d) {
  return (
    d.supplement &&
    !d.blind &&
    !d.demo &&
    !d.dataPlan &&
    !d.prs?.length &&
    d.sites?.includes("web") &&
    d.discovery === true
  );
}
const cards = 'main a[href^="/characters/"]:visible';
export async function waitForCards(page) {
  await page
    .locator(cards)
    .filter({ has: page.locator("h2") })
    .first()
    .waitFor({ timeout: 20000 });
}
export async function discoveryStep(p, c, state) {
  if (!state || c.site !== "web") return false;
  if (c.action === "see" && c.target === list) {
    await waitForCards(p).catch(() => {
      throw Error("等待 20 秒仍未看到角色卡片，请检查发现页是否有可见内容");
    });
    state.discoveryReady = true;
    return true;
  }
  if (c.action === "click" && c.target === open) {
    assert(state.discoveryReady, "请先验证发现页角色列表");
    for (const link of (await p.locator(cards).all()).slice(0, 12)) {
      const card = await link.evaluate((a) => {
        if (
          a.origin !== location.origin ||
          a.target ||
          a.hasAttribute("download") ||
          !/^\/characters\/[a-f0-9-]{36}$/i.test(a.pathname) ||
          a.hash ||
          a.search
        )
          return;
        const title = a.querySelector("h2")?.innerText.trim();
        const excerpt = a.innerText
          .split("\n")
          .map((t) => t.trim())
          .find((t) => t.length >= 20 && t !== title)
          ?.slice(0, 20);
        if (title && excerpt) return { title, excerpt, url: a.href };
      });
      if (!card) continue;
      const heading = p
        .locator(cards)
        .filter({
          has: p.getByRole("heading", { name: card.title, exact: true }),
        })
        .filter({ hasText: card.excerpt });
      if (
        (await heading.count()) !== 1 ||
        (await heading.evaluate((a) => a.href)) !== card.url
      )
        continue;
      state.discovery = card;
      await heading.locator("h2").click();
      return true;
    }
    throw Error("列表已加载，未找到带独立详情链接、标题和简介的角色卡片");
  }
  if (c.action === "see" && c.target === detail) {
    const card = state.discovery;
    assert(card, "尚未打开角色卡片");
    await p
      .waitForURL((u) => u.origin + u.pathname === card.url, { timeout: 15000 })
      .catch(() => {
        throw Error("未进入所选角色的详情页");
      });
    await p
      .getByRole("heading", { name: card.title, exact: true, level: 1 })
      .waitFor({ timeout: 15000 })
      .catch(() => {
        throw Error("角色详情标题与卡片不一致或未加载");
      });
    const toggle = p.locator(
      'button[data-story-details][aria-expanded="false"]:visible',
    );
    if ((await toggle.count()) === 1) await toggle.click();
    await p
      .locator(
        'section[aria-label="Character details"]:visible,section[aria-label="角色详情"]:visible',
      )
      .filter({ hasText: card.excerpt })
      .first()
      .waitFor({ timeout: 15000 })
      .catch(() => {
        throw Error("详情页未显示卡片中的角色简介");
      });
    return true;
  }
  return false;
}
