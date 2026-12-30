import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { filterOptions } from "../../src/browser/filter-options.js";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  await page.setContent(`<button type="button" aria-haspopup="listbox" onclick="document.querySelector('ul').hidden=false">全部广告账号</button>
<ul hidden role="listbox"><li role="option" onclick="document.title='selected'">测试账号甲</li></ul>
<form><button type="button" aria-haspopup="listbox" onclick="document.title='form'">全部分组</button></form>
<button type="button" aria-haspopup="listbox" onclick="document.title='danger'">全部删除</button>
<script>document.onkeydown=e=>{if(e.key==='Escape')document.querySelector('ul').hidden=true}</script>`);
  assert.deepEqual(await filterOptions(page), [
    { label: "全部广告账号", options: ["测试账号甲"] },
  ]);
  assert.equal(await page.title(), "");
  assert.equal(await page.locator("ul").isVisible(), false);
} finally {
  await browser.close();
}
