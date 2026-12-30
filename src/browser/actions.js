import { loaded, verifyLoaded } from "./page-load.js";
import { discoveryStep } from "./discovery.js";
import {
  dataContext,
  guardedClick,
  guardedFill,
  verifyRecord,
  readClick,
} from "./test-data.js";
import { marker, protect } from "../domain/test-data.js";
import { assert as ensure } from "../domain/validation.js";
import { visitMenu } from "../browser/navigation.js";
export async function perform(page, c, url, state = dataContext()) {
  if (state)
    c = {
      ...c,
      value: c.value?.replaceAll(marker, state.key),
      target: c.target?.replaceAll(marker, state.key),
    };

  const { action, target, value } = c;
  await page.bringToFront();
  if (action === "open" || action === "reload") {
    const res =
      action === "open"
        ? await page.goto(url, { waitUntil: "domcontentloaded" })
        : await page.reload({ waitUntil: "domcontentloaded" });
    if (page.relaySession) {
      await page.waitForTimeout(550);
      await page.relaySession.check(page, res);
    }
    ensure(res?.ok(), "页面响应异常 HTTP " + res?.status());
    return;
  }
  ensure(
    new URL(page.url()).origin === new URL(url).origin,
    "页面已离开测试站点",
  );
  if (
    action === "see" &&
    (target === loaded || target.startsWith(loaded + " · "))
  )
    return verifyLoaded(page, target, url);
  if (await discoveryStep(page, c, state)) return;
  if (action === "menu") return visitMenu(page, target);
  if (action === "click") {
    if (state && (await guardedClick(page, c, state))) return;
    const opts = { name: target, exact: true };
    const tab = page.getByRole("tab", opts).filter({ visible: true });
    if ((await tab.count()) === 1) {
      if ((await tab.getAttribute("aria-selected")) === "true") return;
      if (state) await readClick(tab, target);
      return tab.click();
    }
    const interactive = page
      .getByRole("button", opts)
      .or(page.getByRole("link", opts))
      .or(page.getByRole("tab", opts))
      .filter({ visible: true });
    const text = page
      .getByText(target, { exact: true })
      .filter({ visible: true });
    await interactive.or(text).first().waitFor();
    const locator = (await interactive.count()) ? interactive : text;
    const count = await locator.count();
    if (count > 1)
      throw Error(
        "匹配到 " + count + " 个可见目标「" + target + "」，需补充定位范围",
      );
    if (state) await readClick(locator, target);
    await locator.click();
  } else if (action === "fill") {
    const opts = { exact: true };
    const el = page
      .getByPlaceholder(target, opts)
      .or(page.getByLabel(target, opts))
      .or(page.getByRole("textbox", { name: target, exact: true }))
      .filter({ visible: true });
    await el.waitFor();
    ensure((await el.getAttribute("type")) !== "password", "密码需手动输入");
    if (state) return guardedFill(page, c, state, el);
    await el.fill(value);
  } else if (action === "enter") {
    protect(!state, "禁止回车隐式提交");
    await page.keyboard.press("Enter");
  } else {
    if (state && target === state.key && action === "see")
      return verifyRecord(page, c.site, state);
    if (state && target === state.key && action === "absent" && state.cleaned) {
      protect(c.site === "web", "请回到原站点确认清理结果");
      await page
        .getByText(state.key, { exact: true })
        .waitFor({ state: "hidden" });
      return;
    }
    const loc = page
      .getByText(target, { exact: false })
      .filter({ visible: true })
      .first();
    if (action === "absent")
      await page.locator("body").filter({ hasText: /\S/ }).waitFor();
    await loc.waitFor({ state: action === "see" ? "visible" : "hidden" });
  }
}
