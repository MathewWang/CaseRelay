import { assert as ensure } from "../domain/validation.js";
import { visitMenu } from "../browser/navigation.js";
export async function perform(page, c, url) {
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
  if (action === "menu") return visitMenu(page, target);
  if (action === "click") {
    const opts = { name: target, exact: true };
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
    await el.fill(value);
  } else if (action === "enter") await page.keyboard.press("Enter");
  else {
    const loc = page
      .getByText(target, { exact: false })
      .filter({ visible: true })
      .first();
    if (action === "absent")
      await page.locator("body").filter({ hasText: /\S/ }).waitFor();
    await loc.waitFor({ state: action === "see" ? "visible" : "hidden" });
  }
}
