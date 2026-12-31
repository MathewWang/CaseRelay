import { protect } from "../domain/test-data.js";
const role = (p, r, name) => p.getByRole(r, { name, exact: true });
const button = (p, name) => role(p, "button", name);
const radio = (p, name) => role(p, "radio", name);
const title = (p) =>
  p.getByPlaceholder("A title or character name.", { exact: true });
const search = (p) =>
  p.getByPlaceholder("搜索角色名称、ID 或作者", { exact: true });
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function visit(p, url) {
  const response = await p.goto(url, { waitUntil: "domcontentloaded" });
  protect(
    response?.ok() && new URL(p.url()).origin === new URL(url).origin,
    "无法访问原测试站点",
  );
  await p.relaySession?.check(p, response);
}
function checkNew(s) {
  const url = new URL(s.web.url());
  protect(
    url.origin === new URL(s.urls.web).origin &&
      url.pathname === "/create" &&
      url.search === "?tab=single" &&
      !s.id,
    "必须是独立新建页",
  );
}
function blockers(web) {
  return web.getByRole("alertdialog").or(web.getByRole("dialog"));
}
async function checkCreateAccess(web) {
  const dialogs = blockers(web);
  for (const dialog of await dialogs.all()) {
    const text = await dialog.innerText();
    const limit = text.match(
      /reached (?:your|the) limit of (\d+) characters/i,
    )?.[1];
    protect(
      !limit,
      "Web 账号已达到 " +
        limit +
        " 个角色的创建上限。请换用有空余名额的测试账号，或手动释放测试名额后重试。",
    );
    protect(
      !/Unlock more role cards/i.test(text),
      "Web 账号暂无新建角色名额，请检查账号额度",
    );
    protect(false, "Web 新建页有弹窗，请在该账号中处理后重试");
  }
}
export async function explore(s) {
  const { web, admin, urls } = s;
  await Promise.all([visit(web, urls.web), visit(admin, urls.admin)]);
  await role(admin, "link", "剧本管理").click();
  await search(admin).waitFor();
  await radio(admin, "待审核").waitFor();
  await radio(admin, "审核通过").waitFor();
  const create = role(web, "link", "Create");
  if (new URL(web.url()).pathname !== "/create") {
    protect(
      (await create.getAttribute("href")) === "/create?tab=single",
      "未找到单人剧本入口",
    );
    await create.click();
  }
  await title(web).or(blockers(web)).first().waitFor();
  await checkCreateAccess(web);
  await wait(900);
  checkNew(s);
  await checkCreateAccess(web);
  protect(
    (await web.locator("form").count()) === 1 &&
      (await title(web).inputValue()) === "" &&
      (await web
        .locator("form textarea")
        .evaluateAll((es) => es.length >= 3 && es.every((e) => !e.value))) &&
      !(await web.getByRole("dialog").count()),
    "新建表单非空或存在待恢复的草稿",
  );
  const avatar = button(web, "Add avatar");
  await avatar
    .or(blockers(web))
    .first()
    .waitFor()
    .catch(() =>
      protect(false, "Web 新建页未找到添加头像入口，请检查页面语言和控件"),
    );
  await checkCreateAccess(web);
  protect(await avatar.isVisible(), "Web 添加头像入口不可见");
  protect(
    await radio(web, "Public").isChecked(),
    "请确认使用公开提审的新建页面",
  );
  s.fresh = true;
}
export async function generate(s) {
  checkNew(s);
  protect(
    s.fresh && !s.generated && (await title(s.web).inputValue()) === "",
    "禁止重复生成",
  );
  const w = s.web;
  await checkCreateAccess(w);
  await button(w, "Add avatar").click();
  const dialog = w.getByRole("dialog");
  await dialog
    .getByPlaceholder("Enter a text prompt")
    .fill(
      "A simple flat illustration of an original teal radio telescope on a navy background, no people, no text, no logos.",
    );
  protect(await radio(dialog, "1pc").isChecked(), "仅允许一张头像");
  await dialog.getByText("Crystal Cel", { exact: true }).click();
  await button(dialog, "Generate").click({ trial: true });
  protect(await radio(dialog, "1pc").isChecked(), "仅允许生成一张头像");
  s.generated = true;
  await button(dialog, "Generate").click();
}
export async function pick({ web }) {
  const dialog = web.getByRole("dialog");
  await button(dialog, "Pick").click({ timeout: 120000 });
  await wait(900);
}
async function declaration(w) {
  const checkbox = w.getByRole("checkbox", {
    name: /I confirm all characters are adults aged 18 or above and do not infringe third-party rights/,
  });
  if (!(await checkbox.isChecked())) await checkbox.click();
}
export async function fill(s) {
  checkNew(s);
  const w = s.web;
  protect(s.fresh && (await title(w).inputValue()) === "", "标题不为空");
  await title(w).fill(s.key);
  await radio(w, "Male").click();
  await w
    .getByPlaceholder("Write a public intro", { exact: false })
    .fill(
      "Temporary QA check. A 35-year-old radio technician tests a telescope. " +
        s.key,
    );
  await w
    .getByPlaceholder("Write the opening scene", { exact: false })
    .fill(
      'At sunrise, the technician switches on the radio. "Testing the signal. Can you hear me?"',
    );
  await w
    .getByPlaceholder("Write private worldbuilding", { exact: false })
    .fill(
      "Original fictional character, a 35-year-old technician at a quiet radio observatory. This is an automated quality check.",
    );
  await declaration(w);
  protect(await button(w, "Create").isEnabled(), "创建按钮不可用");
}
export async function crop(s) {
  const d = s.web.getByRole("dialog").filter({ hasText: "Avatar setting" });
  await button(d, "Save")
    .filter({ hasText: /^Save$/ })
    .click();
  await d.waitFor({ state: "hidden" });
}
export async function dismiss(s) {
  const w = s.web;
  await wait(700);
  const promo = w.getByRole("dialog").filter({ hasText: "Try now" });
  if (await promo.count()) await w.keyboard.press("Escape");
  await promo.waitFor({ state: "hidden", timeout: 1800 });
}
export async function publish(s) {
  checkNew(s);
  const w = s.web;
  protect(
    !s.submitted &&
      s.fresh &&
      (await title(w).inputValue()) === s.key &&
      (await radio(w, "Public").isChecked()),
    "必须是本次全新剧本",
  );
  s.submitted = true;
  await button(w, "Create").click();
  await identify(s);
}
export async function identify(s) {
  const w = s.web;
  protect(s.submitted && !s.id, "仅允许记录一次新建 ID");
  await w.waitForURL(
    (u) =>
      u.origin === new URL(s.urls.web).origin &&
      /^\/edit\/[\w-]+$/.test(u.pathname),
    { timeout: 40000 },
  );
  s.id = new URL(w.url()).pathname.split("/").pop();
  s.edit = new URL(w.url()).origin + "/edit/" + s.id + "?tab=single";
  await wait(800);
}
async function owner(s) {
  const w = s.web;
  protect(
    s.submitted &&
      s.id &&
      s.edit &&
      new URL(s.edit).origin === new URL(s.urls.web).origin,
    "缺少新建凭证",
  );
  await visit(w, s.edit);
  await title(w).waitFor();
  await wait(650);
  await checkOwner(s);
}
async function checkOwner(s) {
  const url = new URL(s.web.url());
  protect(
    url.origin === new URL(s.urls.web).origin &&
      url.pathname === "/edit/" + s.id &&
      (await title(s.web).inputValue()) === s.key,
    "编辑页 ID 或标题不匹配",
  );
}
export async function locate(s, tab = "待审核") {
  const a = s.admin;
  protect(
    s.submitted &&
      s.id &&
      new URL(a.url()).origin === new URL(s.urls.admin).origin,
    "未获得本次创建 ID",
  );
  const filter = radio(a, tab);
  if (!(await filter.isChecked())) await filter.click();
  await search(a).fill(s.id);
  await wait(950);
  const card = a
    .locator('[aria-label="角色列表"] li')
    .filter({ has: role(a, "heading", s.key) });
  await card.waitFor({ timeout: 12000 });
  protect(
    (await filter.isChecked()) &&
      (await search(a).inputValue()) === s.id &&
      (await card.count()) === 1,
    "未匹配唯一剧本",
  );
  await button(card, s.key).click();
  await scoped(s).waitFor();
}
function scoped(s) {
  return s.admin.getByRole("dialog").filter({
    has: s.admin
      .locator("header")
      .filter({ has: role(s.admin, "heading", s.key) })
      .filter({ hasText: new RegExp("#" + s.id + "\\s*·") }),
  });
}
export async function verify(s) {
  await owner(s);
  protect(await radio(s.web, "Public").isChecked(), "新建记录未申请公开");
  await locate(s);
}
export async function next(s) {
  const d = scoped(s);
  await d.getByText("Temporary QA check.", { exact: false }).first().waitFor();
  const data = await d.innerText();
  const version = data.match(/正在查看 (v[0-9]+)\b/)?.[1];
  protect(
    version &&
      data.match(/待审核\s+(v[0-9]+)/)?.[1] === version &&
      data.includes("单人角色") &&
      data.includes("Temporary QA check.") &&
      data.includes(s.key),
    "未核对待审核单人版本",
  );
  s.version = version;
  protect(
    (await d.innerText()).includes("申请公开") &&
      !/将同步通过|同时通过子角色|多人角色/.test(await d.innerText()),
    "不是独立公开申请",
  );
  await button(d, "下一步").click();
  await wait(500);
}
export async function approve(s) {
  const d = scoped(s);
  await d
    .getByText("所有启用语言的译文已生成", { exact: false })
    .first()
    .waitFor({ timeout: 60000 });
  const content = await d.innerText();
  protect(
    !s.attempted &&
      content.match(/正在查看 (v[0-9]+)\b/)?.[1] === s.version &&
      content.includes("申请公开") &&
      content.includes("待审核") &&
      content.includes("所有启用语言的译文已生成") &&
      !content.includes("多人角色"),
    "当前审核条件不满足",
  );
  await checkOwner(s);
  protect(await radio(s.web, "Private").isEnabled(), "未找到私密入口");
  await s.admin.relaySession?.check(s.admin);
  await s.web.relaySession?.check(s.web);
  s.attempted = true;
  await button(d, "审核通过").click();
  await heat(s).waitFor();
  await noHeat(s);
  const confirm = heat(s);
  protect(
    (await confirm.innerText()).split(/\s+/).includes(s.version),
    "确认框版本不一致",
  );
  await button(confirm, "仅审核通过").click();
  await confirm.waitFor({ state: "hidden", timeout: 12000 });
  await d.waitFor({ state: "hidden", timeout: 12000 });
  await radio(s.admin, "审核通过").waitFor();
}
export async function approved(s) {
  await locate(s, "审核通过");
  protect(
    (await scoped(s).innerText()).match(/线上公开\s*(v[0-9]+)/)?.[1] ===
      s.version,
    "未验证线上公开版本",
  );
}
export async function clean(s) {
  await owner(s);
  const w = s.web;
  if (!(await radio(w, "Private").isChecked())) {
    protect(!s.cleaning, "请核对私密状态");
    await radio(w, "Private").click();
    await declaration(w);
    await checkOwner(s);
    protect(await radio(w, "Private").isChecked(), "未切换为私密");
    s.cleaning = true;
    await button(w, "Update").click();
    await w
      .getByText("Character updated successfully", { exact: true })
      .waitFor({ timeout: 18000 });
  }
  await owner(s);
  protect(await radio(w, "Private").isChecked(), "私密状态未保存");
  s.private = true;
}
export async function all(s) {
  await visit(s.admin, s.urls.admin);
  await role(s.admin, "link", "剧本管理").click();
  await wait(900);
  await locate(s, "全部");
  const text = await scoped(s).innerText();
  protect(
    text.includes("私有角色") &&
      /线上公开\s*无/.test(text) &&
      /待审核\s*无/.test(text),
    "请人工核对私密、公开和待审核状态",
  );
}
function heat(s) {
  return role(s.admin, "dialog", "审核通过 · 剧本加热配置")
    .filter({ hasText: s.key })
    .filter({ hasText: new RegExp("#" + s.id + "(?![\\w-])") });
}
export async function noHeat(s) {
  const d = heat(s);
  const box = role(d, "checkbox", "审核通过后，对该版本注册自动加热任务");
  if (await box.isChecked()) await box.click();
  protect(!(await box.isChecked()), "必须关闭自动加热");
}

function verifyResult(ok, message) {
  if (!ok) throw new Error(message, { cause: "verification" });
}
function editFailure(page) {
  return page
    .getByText(/^(Conflict|操作失败|提交失败|版本冲突|审核版本已更新)$/i)
    .first();
}
async function checkEditBase(s) {
  await checkOwner(s);
  await s.web.relaySession?.check(s.web);
  await s.admin.relaySession?.check(s.admin);
  protect(
    s.attempted &&
      !s.editSent &&
      new URL(s.admin.url()).origin === new URL(s.urls.admin).origin,
    "无法核验本次编辑来源",
  );
  // The parent drawer stays mounted behind the modal, but is aria-hidden.
  const parent = s.admin.getByRole("dialog", { includeHidden: true }).filter({
    has: s.admin
      .locator("header")
      .filter({ hasText: new RegExp("#" + s.id + "\\s*·") })
      .filter({
        has: s.admin
          .getByRole("heading", { includeHidden: true })
          .filter({ hasText: new RegExp("^" + s.key + "$") }),
      }),
  });
  const text = await parent.innerText();
  protect(
    text.match(/正在查看\s*(v\d+)\b/)?.[1] === s.version &&
      text.match(/线上公开\s*(v\d+)\b/)?.[1] === s.version &&
      text.match(/最新版本\s*(v\d+)\b/)?.[1] === s.version &&
      /待审核\s*无/.test(text) &&
      text.includes("单人角色"),
    "所属剧本或版本已变化，停止编辑",
  );
}
export async function edit(s, label) {
  await checkEditBase(s);
  const a = s.admin;
  await button(scoped(s), "编辑角色").click();
  const editor = role(a, "dialog", "编辑角色 · " + s.version);
  const intro = editor.getByLabel("简介", { exact: true });
  const field = editor.getByLabel(label, { exact: true });
  const original = await field.inputValue();
  protect(
    (await editor.getByLabel("名字", { exact: true }).inputValue()) === s.key &&
      (await intro.inputValue()).includes(s.key) &&
      original.trim(),
    "编辑表单与本次剧本不符",
  );
  s.change = original + " QA revision " + s.key;
  await field.fill(s.change);
  await button(editor, "下一步").click();
  const confirm = role(a, "dialog", "确认改动");
  await confirm.waitFor();
  await checkEditBase(s);
  const lines = (await confirm.locator("p").allInnerTexts()).map((v) =>
    v.trim(),
  );
  protect(
    lines.length === 4 &&
      lines[0] === label &&
      lines[1] === original &&
      lines[2] === s.change &&
      lines[3] === "提交后自动翻译所有启用语言，并进入审核。" &&
      !(await confirm.locator("img,video").count()),
    "确认改动包含额外字段、费用或其他版本",
  );
  const error = editFailure(a);
  protect(!(await error.isVisible()), "提交前页面已有错误");
  s.editSent = true;
  await button(confirm, "确认提交审核").click();
  await Promise.race([
    error.waitFor({ timeout: 15000 }),
    confirm.waitFor({ state: "hidden", timeout: 15000 }),
  ]).catch(() => {});
  await wait(350);
  if (await error.isVisible()) {
    const conflict = await a
      .getByText(/Conflict/i)
      .first()
      .isVisible();
    verifyResult(
      false,
      conflict
        ? "确认提交审核后出现 Conflict，未重复提交"
        : "确认提交审核后出现操作失败或版本冲突，未重复提交",
    );
  }
  protect(!(await confirm.isVisible()), "提交结果不明确，未重复提交");
}
export async function revision(s) {
  protect(s.editSent && s.change, "没有本次提交凭证");
  await visit(s.admin, s.urls.admin);
  await role(s.admin, "link", "剧本管理").click();
  await locate(s);
  const d = scoped(s);
  const v = "v" + (Number(s.version.slice(1)) + 1);
  const text = await d.innerText();
  verifyResult(
    text.match(/正在查看\s*(v\d+)\b/)?.[1] === v &&
      text.match(/待审核\s*(v\d+)\b/)?.[1] === v &&
      text.match(/线上公开\s*(v\d+)\b/)?.[1] === s.version &&
      text.includes(s.change),
    "未核实唯一新增的待审版本或修改内容",
  );
  await button(d, "版本历史").click();
  const history = role(s.admin, "dialog", "版本历史");
  const rows = history.getByRole("listitem");
  await rows.first().waitFor();
  const versions = await rows.allInnerTexts();
  verifyResult(
    (await rows.nth(0).locator("strong").innerText()) === v &&
      versions.filter((x) => x.includes("待审核")).length === 1 &&
      versions[0].includes("待审核") &&
      versions.length >= 2 &&
      (await rows.nth(1).locator("strong").innerText()) === s.version,
    "版本历史未显示唯一新增的待审核记录",
  );
}
