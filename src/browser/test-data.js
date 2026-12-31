import { randomUUID } from "node:crypto";
import {
  createEntry,
  submitNew,
  recordAction,
  cleanup,
  titleField,
  protect,
  readAction,
  searchField,
  dangerous,
} from "../domain/test-data.js";

export function dataContext(instructions) {
  return {
    key: "CR-" + randomUUID().replaceAll("-", "").slice(0, 20),
    enabled: !!instructions?.trim(),
    verified: new Set(),
  };
}
const rows = "tr,[role=row],li,article,[data-testid=script-card]";
function ownedRow(page, state) {
  const label = page
    .getByText(state.key, { exact: true })
    .filter({ visible: true });
  return page.locator(rows).filter({ has: label, visible: true });
}
async function exactButton(scope, target) {
  const control = scope
    .getByRole("button", { name: target, exact: true })
    .filter({ visible: true });
  protect(
    (await control.count()) === 1,
    "目标按钮不唯一或不可用「" + target + "」",
  );
  return control;
}
async function safeSearch(el) {
  return el.evaluate(
    (e) =>
      e.matches(
        "input[type=search],input:not([type]),input[type=text],input[role=searchbox]",
      ) && !e.closest("tr,[role=row],[contenteditable=true]"),
  );
}
export async function guardedFill(page, c, state, el) {
  if (searchField.test(c.target)) {
    protect(await safeSearch(el), "仅允许搜索框");
    return el.fill(c.value);
  }
  protect(
    state.enabled &&
      state.opened &&
      c.site === "web" &&
      titleField.test(c.target) &&
      (c.value === state.key || c.action === "clear") &&
      !state.named,
    "仅允许新建表单中的空白标题",
  );
  const form = page.locator("form:visible").filter({ has: el });
  protect(
    (await form.count()) === 1 &&
      (await el.inputValue()) === "" &&
      (await el.evaluate(
        (e) =>
          !e.closest("tr,[role=row]") &&
          e.form?.matches("form") &&
          !e.form.querySelector('input[type=hidden][value]:not([value=""])'),
      )),
    "无法确认是独立的新建表单",
  );
  state.form = await form.elementHandle();
  protect(
    await state.form.evaluate(
      (form, old) => !old.includes(form),
      state.oldForms,
    ),
    "不能填写原有表单",
  );
  if (c.action === "clear") return; // The verified new title is already empty.
  await el.fill(state.key);
  state.title = await el.elementHandle();
  state.named = true;
}
export async function guardedClick(page, c, state) {
  const t = c.target;
  if (createEntry.test(t)) {
    protect(
      state.enabled && !state.opened && c.site === "web",
      "未授权创建或已创建",
    );
    const entry = await exactButton(page, t);
    protect(
      await entry.evaluate(
        (e) => !e.closest("form,tr,[role=row],article,li,a") && !e.form,
      ),
      "新建入口不能指向现有记录",
    );
    state.oldForms = await page.locator("form:visible").elementHandles();
    state.wrote = true;
    await entry.click();
    state.opened = true;
    return true;
  }
  if (submitNew.test(t) && state.named && !state.created && c.site === "web") {
    const form = page.locator("form:visible");
    const button = await exactButton(form, t);
    protect(
      await button.evaluate(
        (b, { form, title, key, old }) =>
          b.form === form &&
          form.contains(b) &&
          title.form === form &&
          title.value === key &&
          !old.includes(form) &&
          !form.querySelector('input[type=hidden][value]:not([value=""])'),
        {
          form: state.form,
          title: state.title,
          key: state.key,
          old: state.oldForms,
        },
      ),
      "创建表单或唯一标题已改变",
    );
    state.wrote = true;
    await button.click();
    state.created = true;
    return true;
  }
  if (recordAction.test(t)) {
    protect(
      state.enabled && state.created && state.verified.has(c.site),
      "尚未在本站核验本次测试记录",
    );
    protect(!cleanup.test(t) || c.site === "web", "请从 Web 清理本次数据");
    const row = ownedRow(page, state);
    protect(
      (await row.count()) === 1 && (await row.locator(rows).count()) === 0,
      "无法唯一定位本次创建的记录",
    );
    const button = await exactButton(row, t);
    protect(
      await button.evaluate((b) => !b.form && !b.closest("a,[role=link]")),
      "禁止跨记录表单操作",
    );
    state.wrote = true;
    await button.click();
    if (cleanup.test(t)) state.cleaned = true;
    return true;
  }
  return false;
}
export async function verifyRecord(page, site, state) {
  protect(state.created, "尚未创建测试记录");
  const row = ownedRow(page, state);
  await row.waitFor({ state: "visible" });
  protect(
    (await row.count()) === 1 && (await row.locator(rows).count()) === 0,
    "本次记录不唯一",
  );
  state.verified.add(site);
}
export async function readClick(locator, target) {
  const kind = await locator.evaluate((e, target) => {
    const ctrl = e.closest("button,a,input,[role=tab],[role=option]") || e;
    if (
      (ctrl.getAttribute("aria-label") || ctrl.innerText || "").trim() !==
      target
    )
      return "";
    if (
      ctrl.closest("form,[contenteditable=true]") ||
      ctrl.matches("input,[type=submit],[download]")
    )
      return "";
    if (
      ctrl.matches("a") &&
      (ctrl.origin !== location.origin ||
        /delete|logout|remove|approve|publish|disable/i.test(ctrl.href))
    )
      return "";
    if (
      target === "Discover" &&
      ctrl.matches("a[href]") &&
      ctrl.closest("nav,aside,header,[role=navigation]") &&
      ctrl.pathname === "/" &&
      !ctrl.search &&
      !ctrl.hash &&
      !ctrl.target
    )
      return "filter";
    if (
      ctrl.matches("[role=tab],[role=option]") &&
      !ctrl.closest("tr,[role=row],article")
    )
      return "filter";
    return "plain";
  }, target);
  protect(
    kind &&
      (readAction.test(target) ||
        (kind === "filter" && !dangerous.test(target))),
    "无法确认「" + target + "」是只读控件",
  );
}
