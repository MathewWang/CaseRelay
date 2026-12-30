import { visualFrame } from "./visual.js";
import { waitForCards } from "./discovery.js";
import { filterOptions } from "./filter-options.js";
import { assert as ensure } from "../domain/validation.js";
import { chromium } from "playwright-core";
import { menus, explore } from "../browser/navigation.js";
export function loginGate(text) {
  return (
    /使用飞书登录|飞书扫码登录|Sign in with (Feishu|Lark)/i.test(text) &&
    /登录后继续|暂不登录|在独立窗口完成登录|扫码登录|sign in to continue/i.test(
      text,
    )
  );
}
function authPrompt(text, url, status) {
  return (
    status === 401 ||
    loginGate(text) ||
    (/\/(login|signin|sign-in)(?:\/|$)/i.test(new URL(url).pathname) &&
      /登录|sign in|log in/i.test(text))
  );
}
export function createSessions(vault, env = {}) {
  const sessions = new Map();
  let profiles = [],
    locked = false;
  const pending = new Map();
  function restore() {
    sessions.clear();
    try {
      profiles = (vault?.load() || []).filter((p) => p.url === env[p.site]);
      for (const p of profiles) {
        p.status = p.status === "expired" ? "expired" : "saved";
        if (p.active && p.status !== "expired") sessions.set(p.site, p);
      }
      locked = false;
    } catch {
      locked = true;
      profiles = [];
    }
  }
  restore();
  function commit(next) {
    ensure(!locked, "会话文件无法解密，请解锁钥匙串后重新加载");
    try {
      vault?.save(next);
    } catch {
      throw Error("无法保存加密会话，请检查钥匙串和本地目录权限");
    }
    profiles = next;
    sessions.clear();
    for (const p of profiles)
      if (p.active && p.status !== "expired") sessions.set(p.site, p);
  }
  function list() {
    return profiles.map(({ site, name, id, active, status, savedAt }) => ({
      site,
      name,
      id,
      active,
      status,
      savedAt,
    }));
  }
  function cancel(site) {
    const p = pending.get(site);
    pending.delete(site);
    p?.browser.close().catch(() => {});
  }
  function clearSessions(site) {
    commit(site ? profiles.filter((p) => p.site !== site) : []);
    for (const k of pending.keys()) if (!site || k === site) cancel(k);
  }
  function select(site, id) {
    const found = profiles.find((p) => p.site === site && p.id === id);
    ensure(!id || found, "未找到测试账号");
    commit(
      profiles.map((p) =>
        p.site === site ? { ...p, active: p.id === id } : p,
      ),
    );
    cancel(site);
  }
  function forget(site, id) {
    ensure(
      profiles.some((p) => p.site === site && p.id === id),
      "未找到测试账号",
    );
    commit(profiles.filter((p) => p.id !== id));
    cancel(site);
  }
  function revisions() {
    return Object.fromEntries(
      [...sessions].map(([site, s]) => [site, s.version]),
    );
  }
  function sessionInfo() {
    return [...sessions.keys()];
  }
  function expire(site, session) {
    if (sessions.get(site)?.version !== session.version) return;
    commit(
      profiles.map((p) =>
        p.id === session.id
          ? { ...p, status: "expired", data: null, entry: p.url }
          : p,
      ),
    );
  }
  async function check(page, response) {
    const auth = page.relaySession;
    if (!auth) return;
    const { site, session } = auth;
    if (sessions.get(site)?.version !== session.version)
      throw Error("登录会话已切换，请重新确认");
    const text = await page
      .locator("body")
      .innerText({ timeout: 2000 })
      .catch(() => "");
    if (authPrompt(text, page.url(), response?.status())) {
      expire(site, session);
      throw Error("登录会话已过期，请重新登录 " + site);
    }
    session.status = "checked";
    // Keep rotated, previously saved cookies without copying unrelated browsing state.
    if (response?.ok()) {
      const cookies = await page.context().cookies();
      if (sessions.get(site) !== session) return;
      const updated = session.data.cookies.map(
        (old) =>
          cookies.find(
            (c) =>
              c.name === old.name &&
              c.domain === old.domain &&
              c.path === old.path,
          ) ?? old,
      );
      if (JSON.stringify(updated) !== JSON.stringify(session.data.cookies)) {
        const original = session.data.cookies;
        session.data.cookies = updated;
        try {
          commit(profiles);
        } catch (e) {
          session.data.cookies = original;
          throw e;
        }
      }
    }
  }
  async function login(site, url, requestedName) {
    ensure(url && ["web", "admin"].includes(site), "先保存站点地址");
    ensure(!locked, "请先解锁钥匙串并重新加载会话");
    const active = profiles.find((p) => p.site === site && p.active);
    let fallback = "默认账号";
    for (
      let i = 2;
      profiles.some((p) => p.site === site && p.name === fallback);
      i++
    )
      fallback = "默认账号 " + i;
    const name = String(requestedName ?? active?.name ?? fallback).trim();
    ensure(name && name.length <= 40, "请填写测试账号名称（最多 40 字）");
    ensure(
      requestedName == null ||
        !profiles.some((p) => p.site === site && p.name === name),
      "此名称已存在，请切换到该账号后重新登录",
    );
    const browser = await chromium.launch({
      channel: "chrome",
      headless: false,
    });
    try {
      const ctx = await browser.newContext();
      const p = await ctx.newPage();
      await p.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });
      // Wait for explicit capture from the CaseRelay window, never poll user credentials.
      const previous = pending.get(site);
      if (previous) await previous.browser.close();
      const timeout = setTimeout(() => browser.close().catch(() => {}), 600000);
      pending.set(site, { browser, ctx, url, name });
      browser.on("disconnected", () => {
        clearTimeout(timeout);
        if (pending.get(site)?.browser === browser) pending.delete(site);
      });
    } catch {
      await browser.close();
      throw Error("登录窗口打开失败，请检查地址");
    }
  }
  async function capture(site, url, current = false) {
    const obj = pending.get(site);
    ensure(obj && obj.url === url, "原登录窗口已失效，请重新打开");
    ensure(
      obj.ctx
        .pages()
        .some((p) => p.url().startsWith(new URL(url).origin + "/")),
      "请先回到配置的站点",
    );
    const page = obj.ctx
      .pages()
      .filter((p) => p.url().startsWith(new URL(url).origin + "/"))
      .at(-1);
    ensure(
      !authPrompt(
        await page.locator("body").innerText({ timeout: 4000 }),
        page.url(),
      ),
      "仍在飞书登录页，请完成授权并打开要测试的业务页面，再点使用会话。",
    );
    const entry = current ? page.url() : url;
    ensure(
      !/[?#&](code|access_token|token|id_token|ticket|password|refresh_token)=/i.test(
        entry,
      ),
      "请离开登录回调页，打开要测试的业务页面",
    );
    const data = await obj.ctx.storageState({ indexedDB: true });
    const u = new URL(url);
    data.cookies = data.cookies.filter((c) => {
      const domain = c.domain.replace(/^\./, "");
      return u.hostname === domain || u.hostname.endsWith("." + domain);
    });
    data.origins = data.origins.filter((o) => o.origin === u.origin);
    ensure(
      data.cookies.length || data.origins.length,
      "未检测到 Cookie 或本地存储",
    );
    ensure(pending.get(site) === obj, "登录窗口已失效");
    const existing = profiles.find(
      (p) => p.site === site && p.name === obj.name,
    );
    const record = {
      site,
      url,
      entry,
      data,
      id: existing?.id || crypto.randomUUID(),
      version: crypto.randomUUID(),
      active: true,
      name: obj.name,
      savedAt: Date.now(),
      status: "saved",
    };
    commit([
      ...profiles
        .filter((p) => p.id !== record.id)
        .map((p) => (p.site === site ? { ...p, active: false } : p)),
      record,
    ]);
    await obj.browser.close();
  }
  async function openPages(browser, urls, demo, use, versions = revisions()) {
    const pages = {};
    let shared;
    for (const [site, url] of Object.entries(urls)) {
      const session = use.includes(site) ? sessions.get(site) : null;
      ensure(
        !use.includes(site) ||
          (session?.url === url && versions[site] === session.version),
        "登录会话失效，请重新登录",
      );
      if (session?.entry) urls[site] = session.entry;
      const ctx =
        shared ||
        (await browser.newContext({
          viewport: { width: 1180, height: 760 },
          serviceWorkers: "block",
          acceptDownloads: false,
          storageState: session?.data,
        }));
      if (demo) shared = ctx;
      const p = (pages[site] = await ctx.newPage());
      if (session) p.relaySession = { site, session, check };
      p.setDefaultTimeout(7000);
      p.setDefaultNavigationTimeout(18000);
      await p.route("**/*", (route) => {
        const req = route.request();
        if (
          req.isNavigationRequest() &&
          req.frame() === p.mainFrame() &&
          new URL(req.url()).origin !== new URL(url).origin
        )
          return route.abort();
        return route.continue();
      });
      p.on("popup", (popup) => popup.close().catch(() => {}));
    }
    return pages;
  }
  async function inspect(urls, demo, use, options = {}) {
    const browser = await chromium.launch({ channel: "chrome" });
    try {
      const pages = await openPages(browser, urls, demo, use);
      const outline = {};
      await Promise.all(
        Object.entries(pages).map(async ([site, p]) => {
          const response = await p.goto(urls[site], {
            waitUntil: "domcontentloaded",
          });
          if (response?.status() === 401) await check(p, response);
          ensure(response?.ok(), "页面响应异常");
          await p.locator("body").filter({ hasText: /\S/ }).waitFor();
          await p.waitForTimeout(600);
          await check(p, response);
          if (
            site === "web" &&
            !demo &&
            (options.visual || !options.blind) &&
            /发现页|角色列表|首页.*feed/i.test(
              options.goal || (options.visual ? "发现页" : ""),
            ) &&
            (await p
              .locator(
                '[aria-label="Filter characters"],main a[href^="/characters/"]',
              )
              .count())
          ) {
            await waitForCards(p).catch(() => {});
            await check(p);
          }
          if (options.loadOnly) {
            await p
              .locator(
                "nav a[href],aside a[href],[role=navigation] a[href],[role=tab]",
              )
              .first()
              .waitFor({ timeout: 4000 })
              .catch(() => {});

            outline[site] = {
              entries: options.blind
                ? []
                : (await menus(p)).map((m) => m.label),
            };
            return;
          }
          let navigation;
          if (
            site === "admin" &&
            !demo &&
            options.goal &&
            !loginGate(await p.locator("body").innerText())
          ) {
            navigation = await explore(
              p,
              options.goal,
              options.path,
              options.visual && options.choose
                ? async (labels, route) =>
                    options.choose(
                      labels,
                      route,
                      await visualFrame(p, site, labels).catch(() => undefined),
                    )
                : options.choose,
              options.visual,
            );
          }
          outline[site] = await p.evaluate(
            (blind) => ({
              ...(blind
                ? {
                    landmarks: Array.from(
                      document.querySelectorAll(
                        "h1,h2,h3,[role=heading],nav a,aside a,[role=tab],button",
                      ),
                    )
                      .filter((e) => e.getClientRects().length)
                      .slice(0, 40)
                      .map((e) => e.innerText || ""),
                  }
                : {}),
              text: document.body.innerText.slice(0, 2500),
              controls: [
                ...document.querySelectorAll(
                  "button,a,input,textarea,select,[role=button]",
                ),
              ]
                .filter((e) => e.getClientRects().length)
                .slice(0, 60)
                .map((e) => [
                  e.tagName,
                  e.getAttribute("type"),
                  (
                    e.getAttribute("aria-label") ||
                    e.placeholder ||
                    e.labels?.[0]?.innerText ||
                    e.innerText ||
                    ""
                  ).slice(0, 90),
                ]),
            }),
            !!options.blind,
          );
          if (
            options.filters &&
            !demo &&
            !options.blind &&
            !loginGate(outline[site].text)
          ) {
            outline[site].filterOptions = await filterOptions(p);
            await check(p);
          }
          if (options.visual && !demo && !loginGate(outline[site].text)) {
            const labels = options.blind
              ? outline[site].landmarks
              : outline[site].controls.map((c) => c[2]);
            const image = await visualFrame(p, site, labels).catch(
              () => undefined,
            );
            if (image)
              Object.defineProperty(outline[site], "visual", { value: image });
          }
          if (navigation) await check(p);
          if (navigation) outline[site].navigation = navigation;
        }),
      );
      return outline;
    } catch (e) {
      if (e.message.includes("登录会话")) throw e;
      throw Error("读取页面失败，请检查固定网址、登录状态或跨域跳转");
    } finally {
      await browser.close();
    }
  }
  return {
    cancel,
    clearSessions,
    select,
    forget,
    list,
    restore,
    check,
    get locked() {
      return locked;
    },
    revisions,
    sessionInfo,
    login,
    capture,
    openPages,
    inspect,
  };
}
