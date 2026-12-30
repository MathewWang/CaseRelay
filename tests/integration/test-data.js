import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { dataContext } from "../../src/browser/test-data.js";
import { perform } from "../../src/browser/actions.js";
import { checkDataPlan, marker } from "../../src/domain/test-data.js";

const browser = await chromium.launch({ channel: "chrome" });
try {
  const ctx = await browser.newContext();
  const web = await ctx.newPage(),
    admin = await ctx.newPage();
  const state = dataContext("新建剧本、审核、删除");
  const other =
    '<article><b>用户剧本</b><button onclick="window.touched=true">审核通过</button><button onclick="window.touched=true">删除</button></article>';
  await ctx.route("**/*", (route) =>
    route.fulfill({
      contentType: "text/html;charset=utf-8",
      body:
        other +
        '<button role="tab" aria-selected="true" onclick="window.touched=true">待审核</button><button>待审核</button>' +
        `<button onclick="document.querySelector('template').after(document.querySelector('template').content.cloneNode(true))">新建剧本</button>
 <template><form onsubmit="event.preventDefault();const a=document.createElement('article');a.innerHTML='<b>'+this.firstChild.value+'</b><button onclick=this.parentNode.remove()>删除</button>';this.replaceWith(a)"><input placeholder="剧本标题"><button>提交审核</button></form></template>`,
    }),
  );
  const steps = [];
  async function step(site, action, target = "", value = "") {
    const c = { site, action, target, value };
    steps.push(c);
    await perform(
      site === "web" ? web : admin,
      c,
      "https://" + site + ".example.test",
      state,
    );
  }
  await step("web", "open");
  await assert.rejects(
    () =>
      perform(
        web,
        { site: "web", action: "click", target: "删除" },
        web.url(),
        state,
      ),
    /核验/,
  );
  await step("web", "click", "新建剧本");
  await step("web", "fill", "剧本标题", marker);
  await step("web", "click", "提交审核");
  await step("web", "see", marker);
  await step("admin", "open");
  await step("admin", "click", "待审核");
  await admin.evaluate((key) => {
    const a = document.createElement("article");
    a.innerHTML =
      "<b>" +
      key +
      '</b><button onclick="window.approved=true">审核通过</button>';
    document.body.append(a);
  }, state.key);
  await step("admin", "see", marker);
  await admin.evaluate(() =>
    document.body.append(
      document.querySelector("article:last-child").cloneNode(true),
    ),
  );
  await assert.rejects(
    () =>
      perform(
        admin,
        { site: "admin", action: "click", target: "审核通过" },
        admin.url(),
        state,
      ),
    /唯一/,
  );
  await admin.evaluate(() =>
    document.querySelector("article:last-child").remove(),
  );
  await step("admin", "click", "审核通过");
  assert.equal(await admin.evaluate(() => window.approved), true);
  await step("web", "click", "删除");
  await step("web", "absent", marker);
  checkDataPlan(steps, "仅创建测试剧本");
  for (const p of [admin, web]) {
    assert.equal(await p.evaluate(() => window.touched), undefined);
    assert.equal(await p.getByText("用户剧本").count(), 1);
  }
} finally {
  await browser.close();
}
