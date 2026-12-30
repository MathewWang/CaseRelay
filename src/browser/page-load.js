import { validate } from "../domain/plan.js";
import { assert } from "../domain/validation.js";
export const loaded = "页面主体加载完成";
export function loadPlan(scope, outline, blind) {
  const steps = [];
  for (const [site, page] of Object.entries(outline)) {
    const entries = page.entries || [];
    const targets = [
      ...new Set(
        entries.filter(
          (t) =>
            t.length >= 2 &&
            scope.includes(t) &&
            !entries.some(
              (other) =>
                other !== t && other.includes(t) && scope.includes(other),
            ),
        ),
      ),
    ];
    const listed = scope.match(
      /(?:^|[。\s：])([\p{L}\d]{2,16}(?:、[\p{L}\d]{2,16})+?)(?:等)?页面/u,
    );
    if (!blind && site === "admin" && listed) {
      for (const name of listed[1].replace(/等$/, "").split("、"))
        if (!targets.includes(name)) targets.push(name);
    }
    if (!targets.length) targets.push("");
    for (const name of targets) {
      const caseName =
        (site === "web" ? "Web" : "运营后台") +
        " · " +
        (name || "起始页") +
        "加载检查";
      const add = (action, target = "") =>
        steps.push({ site, caseName, action, target });
      add("open");
      if (name) add("menu", name);
      add("see", loaded + (name ? " · " + name : ""));
    }
  }
  return validate(steps, Object.keys(outline));
}

export async function verifyLoaded(page, target, url, timeout = 20000) {
  const name = target.slice(loaded.length).replace(/^ · /, "");
  const ready = () =>
    page.evaluate((name) => {
      const visible = (e) =>
        !!e.getClientRects().length &&
        getComputedStyle(e).visibility === "visible";
      const root =
        [...document.querySelectorAll("main,[role=main]")].find(visible) ||
        document.body;
      const content = [
        ...root.querySelectorAll(
          "h1,h2,h3,p,article,section,table,tbody,tr,canvas,[role=grid],[role=list],li,a,button,input,div,span",
        ),
      ].filter(
        (e) =>
          !e.closest("nav,aside,header nav,footer,[role=navigation]") &&
          visible(e),
      );
      if (!content.length) return false;
      const text = root.innerText.trim();
      const notices =
        [...root.querySelectorAll("h1,h2,h3,[role=alert],[role=status]")]
          .filter(visible)
          .map((e) => e.innerText)
          .join("\n") +
        "\n" +
        (text.length < 250 ? text.replace(/\n/g, " ") : "");

      if (
        /权限不足|无权访问|请先登录|登录后继续|加载失败|加载出错|请求失败|服务异常|访问被拒绝|网络错误|页面不存在|access denied|internal server error|not found|^(?:[45]\d\d(?:\s+(?:error|not found|forbidden))?|error)$/im.test(
          notices,
        )
      )
        return false;
      if (
        [
          ...root.querySelectorAll(
            "[aria-busy=true],[role=progressbar]:not([aria-valuenow]),.skeleton,.loading,input[type=password]",
          ),
        ].some(visible) ||
        /(^|\n)\s*(加载中|正在加载|loading)[. …。]*($|\n)/im.test(text)
      )
        return false;
      if (
        name &&
        !content.some(
          (e) =>
            e.matches("h1,h2,h3,[role=heading]") && e.innerText.includes(name),
        ) &&
        ![
          ...document.querySelectorAll(
            "[aria-current=page],[aria-selected=true]",
          ),
        ].some((e) => visible(e) && e.innerText.trim() === name)
      )
        return false;
      return content.some(
        (e) =>
          !e.closest("header,h1,h2,h3,[role=heading]") &&
          (e.matches("tbody tr,canvas,[role=row]") ||
            [...e.childNodes].some(
              (n) =>
                n.nodeType === 3 &&
                n.textContent.trim().length >= 2 &&
                n.textContent.trim() !== name &&
                !/^(首页|返回|刷新|加载|搜索|重试)$/.test(n.textContent.trim()),
            )),
      );
    }, name);
  const end = Date.now() + timeout;
  let since = 0;
  while (Date.now() < end) {
    assert(
      new URL(page.url()).origin === new URL(url).origin,
      "页面已离开测试站点",
    );
    if (await ready().catch(() => false)) {
      if (!since) since = Date.now();
      if (Date.now() - since >= 800) return;
    } else since = 0;
    await page.waitForTimeout(300);
  }
  throw Error(
    (name || "起始页") + "未正常加载，请检查登录、权限、报错或页面空白",
  );
}
