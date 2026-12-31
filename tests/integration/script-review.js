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

import { edit, revision } from "../../src/browser/script-review.js";
import { runStages } from "../../src/runner/script-review.js";
test("scoped edit submits once, verifies the new revision, and cleans up after conflict or mismatched identity", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const web = await browser.newPage(),
    admin = await browser.newPage();
  web.setDefaultTimeout(2500);
  admin.setDefaultTimeout(2500);
  const urls = { web: "https://web.invalid/", admin: "https://admin.invalid/" };
  const key = "CR-abcdef";
  await web.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html; charset=utf-8",
      body: editor(key, false),
    }),
  );
  await web.goto(urls.web + "edit/new-id");
  let mode, submitted;
  await admin.exposeFunction("lookup", (id) =>
    id === "new-id" ? key : "unknown",
  );
  await admin.exposeFunction("submitOnce", () => {
    submitted++;
    return mode;
  });
  await admin.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html; charset=utf-8",
      body: submitted
        ? list.replace(
            /正在查看 v1.*check\./,
            `正在查看 v2 待审核 v2 线上公开 v1 Temporary QA check. ${key} QA revision ${key}<button onclick="hist.showModal()">版本历史</button>`,
          ) +
          `<dialog aria-label="版本历史" id="hist"><ol><li><strong>v2</strong> 公开 待审核</li><li><strong>v1</strong> 公开 审核通过</li></ol></dialog>`
        : `<dialog id="base" open><header><h2>${key}</h2>#new-id · 正在查看 v1</header>最新版本 v1 线上公开 v1 待审核 无 单人角色
 <button onclick="editing.showModal()">编辑角色</button></dialog>
 <dialog id="editing" aria-label="编辑角色 · v1"><input aria-label="名字" value="${mode === "wrong" ? "other" : key}"><textarea id="intro" aria-label="简介">Temporary QA check. ${key}</textarea>
 <button onclick="editing.close();changed.innerText=intro.value;commit.showModal()">下一步</button></dialog>
 <dialog id="commit" aria-label="确认改动"><p>简介</p><p>Temporary QA check. ${key}</p><p id="changed"></p><p>提交后自动翻译所有启用语言，并进入审核。</p>
 <button onclick="submitOnce().then(m=>m==='conflict'?err.hidden=false:commit.close())">确认提交审核</button><span id="err" hidden>Conflict</span></dialog>`,
    }),
  );
  for (mode of ["wrong", "conflict", "ok"]) {
    submitted = 0;
    await admin.goto(urls.admin);
    const s = {
      web,
      admin,
      urls,
      submitted: true,
      attempted: true,
      key,
      id: "new-id",
      version: "v1",
    };
    const r = { plan: scriptPlan("description").slice(6), results: [] };
    await runStages(r, s, () => {}, {
      description: (s) => edit(s, "简介"),
      revision,
      clean: (s) => (s.private = true),
      verify: (s) => (s.checked = true),
    });
    assert.equal(s.checked, true);
    assert.equal(
      r.status,
      mode === "wrong" ? "blocked" : mode === "conflict" ? "failed" : "passed",
      r.error,
    );
    if (mode === "conflict") assert.match(r.error, /Conflict/);
    assert.equal(submitted, mode === "wrong" ? 0 : 1);
  }
});
