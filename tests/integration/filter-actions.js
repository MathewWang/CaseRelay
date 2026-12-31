import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { perform } from "../../src/browser/actions.js";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage();
  const url = "https://test.invalid/list";
  await p.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html; charset=utf-8",
      body: `
<label>分类<select><option>全部</option><option>新闻</option></select></label>
<input placeholder="搜索关键词" value="key">
<table><tr><td>现有记录</td><td><input placeholder="搜索姓名" value="keep"><select aria-label="状态筛选"><option>全部</option><option>新建</option></select></td></tr></table>
<article>第一行<button onclick="location.hash='one'">详情</button></article>
<article>第二行<button onclick="location.hash='two'">详情</button></article>`,
    }),
  );
  await p.goto(url);
  const run = (action, target, value, scope) =>
    perform(p, { action, target, value, scope }, url);
  await run("select", "分类", "新闻");
  assert.equal(await p.getByLabel("分类").inputValue(), "新闻");
  await run("clear", "搜索关键词");
  assert.equal(await p.getByPlaceholder("搜索关键词").inputValue(), "");
  await assert.rejects(run("clear", "搜索姓名"), /测试数据保护/);
  await assert.rejects(run("select", "状态筛选", "新建"), /测试数据保护/);
  assert.equal(await p.getByPlaceholder("搜索姓名").inputValue(), "keep");
  await assert.rejects(run("click", "详情", "", "行"), /不唯一/);
  await run("click", "详情", "", "第二行");
  await run("url", "#two");
  assert.equal(new URL(p.url()).hash, "#two");
  await p.setContent(`<form method="post" onsubmit="event.preventDefault();location.hash='signed'">
    <input placeholder="邮箱" type="email">
    <input placeholder="密码" type="password">
    <button>登录</button></form>`);
  const preset = {
    origin: new URL(url).origin,
    site: "web",
    username: "qa@example.test",
    password: "fixture-only",
  };
  const state = {};
  const login = (target, value, account = preset) =>
    perform(
      p,
      { site: "web", action: value ? "fill" : "click", target, value },
      url,
      state,
      account,
    );
  await assert.rejects(login("邮箱", "{{account.password}}"), /测试数据保护/);
  await assert.rejects(
    login("密码", "{{account.password}}", {
      ...preset,
      origin: "https://other.invalid",
    }),
    /测试数据保护/,
  );
  assert.equal(await p.getByPlaceholder("邮箱").inputValue(), "");
  await login("邮箱", "{{account.username}}");
  await login("密码", "{{account.password}}");
  assert.equal(await p.getByPlaceholder("密码").inputValue(), preset.password);
  await login("登录");
  assert.equal(new URL(p.url()).hash, "#signed");
} finally {
  await browser.close();
}
