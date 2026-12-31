import { loaded, verifyLoaded } from "./page-load.js";
import { discoveryStep } from "./discovery.js";
import {
  dataContext,
  guardedClick,
  guardedFill,
  verifyRecord,
  readClick,
} from "./test-data.js";
import {
  marker,
  protect,
  filterField,
  loginAction,
  dangerous,
} from "../domain/test-data.js";
import { accountMarkers } from "../domain/plan.js";
import { assert as ensure } from "../domain/validation.js";
import { visitMenu } from "../browser/navigation.js";
export async function perform(
  page,
  c,
  url,
  state = dataContext(),
  preset = null,
) {
  if (state)
    c = {
      ...c,
      scope: c.scope?.replaceAll(marker, state.key),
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
    let root = page;
    if (c.scope) {
      const container = page
        .locator(
          "tr,li,article,[role=row],[role=listitem],[role=dialog],section,div",
        )
        .filter({ hasText: c.scope })
        .filter({
          has: page
            .getByRole("button", opts)
            .or(page.getByRole("link", opts))
            .or(page.getByRole("tab", opts))
            .or(page.getByText(target, { exact: true })),
        })
        .filter({ visible: true });
      await container.last().waitFor();
      const inner = await container.evaluateAll((nodes) =>
        nodes.flatMap((node, i) =>
          nodes.some((other) => other !== node && node.contains(other))
            ? []
            : [i],
        ),
      );
      ensure(inner.length === 1, "所在行或区域不唯一");
      root = container.nth(inner[0]);
    }
    const tab = root.getByRole("tab", opts).filter({ visible: true });
    if ((await tab.count()) === 1) {
      if ((await tab.getAttribute("aria-selected")) === "true") return;
      if (state) await readClick(tab, target);
      return tab.click();
    }
    const interactive = root
      .getByRole("button", opts)
      .or(root.getByRole("link", opts))
      .or(root.getByRole("tab", opts))
      .filter({ visible: true });
    const text = root
      .getByText(target, { exact: true })
      .filter({ visible: true });
    await interactive.or(text).first().waitFor();
    const locator = (await interactive.count()) ? interactive : text;
    const count = await locator.count();
    if (count > 1)
      throw Error(
        "匹配到 " + count + " 个可见目标「" + target + "」，需补充定位范围",
      );
    if (
      state?.loginField &&
      preset?.site === c.site &&
      loginAction.test(target)
    ) {
      const button = await locator.elementHandle();
      protect(
        await button.evaluate(
          (el, field) =>
            el.matches("button,[role=button],input[type=submit]") &&
            !el.closest("a,[role=link]") &&
            field.isConnected &&
            field.ownerDocument === el.ownerDocument &&
            (el.form || el.closest("form")) === field.form &&
            (!field.form ||
              new URL(field.form.action).origin === location.origin) &&
            (!el.hasAttribute("formaction") ||
              new URL(el.formAction).origin === location.origin),
          state.loginField,
        ),
        "请核对登录按钮和登录表单",
      );
      delete state.loginField;
      return button.click();
    }
    if (state) await readClick(locator, target);
    await locator.click();
  } else if (action === "hover") {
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
    await locator.first().hover();
  } else if (action === "select") {
    const opts = { exact: true };
    const native = page
      .getByLabel(target, opts)
      .or(page.getByRole("combobox", { name: target, exact: true }))
      .filter({ visible: true });
    await native.waitFor();
    if (state)
      protect(
        filterField.test(target) &&
          !dangerous.test(target) &&
          !dangerous.test(value) &&
          (await native.evaluate(
            (el) =>
              el.matches("select,[role=combobox]") &&
              !el.closest(
                "tr,[role=row],article,form:not([role=search]),[contenteditable=true],a,[type=submit]",
              ) &&
              !el.form?.matches("form:not([role=search])"),
          )),
        "仅允许独立的只读筛选控件",
      );
    const tag = await native.evaluate((el) => el.tagName).catch(() => "");
    if (tag === "SELECT") {
      await native.selectOption({ label: value });
    } else {
      await native.click();
      const option = page
        .getByRole("option", { name: value, exact: true })
        .filter({ visible: true });
      await option.waitFor();
      if (state) await readClick(option, value);
      await option.click();
    }
  } else if (action === "clear") {
    const opts = { exact: true };
    const el = page
      .getByPlaceholder(target, opts)
      .or(page.getByLabel(target, opts))
      .or(page.getByRole("textbox", { name: target, exact: true }))
      .filter({ visible: true });
    await el.waitFor();
    ensure((await el.getAttribute("type")) !== "password", "密码需手动输入");
    if (state) return guardedFill(page, { ...c, value: "" }, state, el);
    await el.clear();
  } else if (action === "url") {
    const deadline = Date.now() + 7000;
    let current = "";
    while (Date.now() < deadline) {
      const u = new URL(page.url());
      current = u.pathname + u.search + u.hash;
      ensure(u.origin === new URL(url).origin, "页面已离开测试站点");
      if (current.includes(target)) return;
      await page.waitForTimeout(200);
    }
    throw Error("页面地址未包含预期路径");
  } else if (action === "fill") {
    const opts = { exact: true };
    const el = page
      .getByPlaceholder(target, opts)
      .or(page.getByLabel(target, opts))
      .or(page.getByRole("textbox", { name: target, exact: true }))
      .filter({ visible: true });
    await el.waitFor();
    const isAccountUser = value === accountMarkers.username;
    const isAccountPass = value === accountMarkers.password;
    if (isAccountUser || isAccountPass) {
      ensure(
        preset && preset.site === c.site,
        "未找到该站点的测试账号预设，请在项目设置中配置",
      );
      const secret = isAccountUser ? preset.username : preset.password;
      ensure(
        secret,
        isAccountPass
          ? "所选测试账号预设未配置密码"
          : "所选测试账号预设缺少账号",
      );
      const field = await el.elementHandle();
      protect(
        preset.origin === new URL(url).origin &&
          (await field.evaluate(
            (node, pass) =>
              node instanceof HTMLInputElement &&
              (pass
                ? node.type === "password"
                : ["text", "email", "tel"].includes(node.type)) &&
              (!node.form ||
                new URL(node.form.action).origin === location.origin),
            isAccountPass,
          )),
        "请核对测试账号所属站点及登录输入框类型",
      );
      await field.fill(secret).catch(() => {
        throw Error("测试账号填写失败，请检查登录表单");
      });
      if (state) state.loginField = field;
      return;
    }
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
