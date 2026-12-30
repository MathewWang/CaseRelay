import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { executeScriptReview } from "../../src/runner/script-review.js";
import { clean } from "../../src/browser/script-review.js";
import { scriptPlan } from "../../src/domain/script-plan.js";
import { scriptRecipe } from "../../src/domain/script-recipe.js";

const declaration =
  '<input type="checkbox" aria-label="I confirm all characters are adults aged 18 or above and do not infringe third-party rights">';
const field = '<input placeholder="A title or character name."';
const form = `<form onsubmit="return false">
 ${field}><textarea placeholder="Write a public intro"></textarea>
 <textarea placeholder="Write the opening scene"></textarea>
 <textarea placeholder="Write private worldbuilding"></textarea>
 <input type=radio aria-label=Public checked><input type=radio aria-label=Male>
 ${declaration}
 <button onclick="avatar.showModal()">Add avatar</button>
 <button onclick="create(document.querySelector('input').value).then(()=>location.href='/edit/new-id')">Create</button>
 </form>
 <dialog id="avatar"><input placeholder="Enter a text prompt">
 <input type=radio aria-label="1pc" checked><span>Crystal Cel</span>
 <button onclick="generate();this.innerText='Pick';this.onclick=()=>{avatar.close();crop.showModal()}">Generate</button></dialog>
 <dialog id="crop">Avatar setting<button onclick="crop.close()">Save</button></dialog>`;
function editor(key, privateMode) {
  return `${field} value="${key}"><input type=radio name=p aria-label=Public ${privateMode ? "" : "checked"}>
 <input type=radio name=p aria-label=Private ${privateMode ? "checked" : ""}>${declaration}
 <button onclick="makePrivate().then(()=>this.innerText='Character updated successfully')">Update</button>`;
}
const list = `<a href="#">剧本管理</a>
 <input type=radio name=t aria-label=待审核 checked><input type=radio name=t aria-label=审核通过><input type=radio name=t aria-label=全部>
 <input placeholder="搜索角色名称、ID 或作者" oninput="lookup(this.value).then(key=>document.querySelectorAll('.key').forEach(el=>el.textContent=key))">
 <ul aria-label="角色列表"><li><h3><button onclick="throw Error('unrelated')">other</button></h3></li>
 <li><h3><button class=key onclick="drawer.showModal()"></button></h3></li></ul>
 <dialog id=drawer><header><h2 class=key></h2>#new-id ·</header>
 <div id=state>正在查看 v1 待审核 v1 单人角色 申请公开 Temporary QA check.</div>
 <button onclick="ready.hidden=false">下一步</button>
 <div id=ready hidden>所有启用语言的译文已生成。<button onclick="heat.showModal()">审核通过</button></div>
 </dialog>
 <dialog aria-label="审核通过 · 剧本加热配置" id=heat><span class=key></span> #new-id · v1
 <input type=checkbox id=box aria-label="审核通过后，对该版本注册自动加热任务" checked>
 <button onclick="approve(box.checked).then(()=>{heat.close();drawer.close();state.innerText='线上公开 v1'})">仅审核通过</button></dialog>`;

test("Chrome staged review matches creation, disables heating and refuses a changed owner", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const web = await browser.newPage(),
    admin = await browser.newPage();
  const env = { web: "https://web.invalid/", admin: "https://admin.invalid/" };
  const events = [];
  let key = "",
    privateMode = false;
  await web.exposeFunction("generate", () => events.push("generate"));
  await web.exposeFunction("create", (name) => {
    key = name;
    events.push("create");
  });
  await admin.exposeFunction("lookup", (id) =>
    id === "new-id" ? key : "unknown",
  );
  await admin.exposeFunction("approve", (heat) =>
    events.push(heat ? "heated" : "approved"),
  );
  await web.exposeFunction("makePrivate", () => {
    privateMode = true;
    events.push("private");
  });
  await web.route("**/*", (route) => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({
      contentType: "text/html; charset=utf-8",
      body:
        path === "/"
          ? '<a href="/create?tab=single">Create</a>'
          : path === "/create"
            ? form
            : editor(key, privateMode),
    });
  });
  await admin.route("**/*", (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: privateMode
        ? list.replace(/正在查看 v1.*check\./, "私有角色 线上公开 无 待审核 无")
        : list,
    }),
  );
  const r = {
    plan: scriptPlan(),
    dataPlan: scriptRecipe,
    env,
    use: ["web", "admin"],
    results: [],
  };
  await executeScriptReview(r, {
    browser,
    sessions: { openPages: async () => ({ web, admin }) },
    save() {},
  });
  assert.equal(r.status, "passed", r.error);
  assert.match(key, /^CR-[a-f0-9]+$/);
  privateMode = false;
  await assert.rejects(
    clean({
      web,
      submitted: true,
      id: "new-id",
      edit: env.web + "edit/new-id",
      urls: env,
      key: "other",
    }),
    /标题不匹配/,
  );
  assert.deepEqual(events, ["generate", "create", "approved", "private"]);
});

test("role limit blocks before avatar generation and reports quota instead of login", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const web = await browser.newPage(),
    admin = await browser.newPage();
  const env = {
    web: "https://web.invalid/create?tab=single",
    admin: "https://admin.invalid/",
  };
  await web.route("**/*", (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: `<div aria-hidden="true">${form}</div><div role="alertdialog" aria-label="Unlock more role cards">You’ve reached your limit of 3 characters. Upgrade your plan to create more.<button>Upgrade</button></div>`,
    }),
  );
  await admin.route("**/*", (route) =>
    route.fulfill({ contentType: "text/html; charset=utf-8", body: list }),
  );
  const r = {
    plan: scriptPlan(),
    dataPlan: scriptRecipe,
    env,
    use: ["web", "admin"],
    results: [],
  };
  await executeScriptReview(r, {
    browser,
    sessions: { openPages: async () => ({ web, admin }) },
    save() {},
  });
  assert.equal(r.status, "blocked");
  assert.match(r.error, /3 个角色的创建上限/);
  assert.ok(r.results.slice(1).every((step) => step.skipped));
});
