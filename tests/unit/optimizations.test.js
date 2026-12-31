import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import EventEmitter from "node:events";
import { validate } from "../../src/domain/plan.js";
import { checkDataPlan } from "../../src/domain/test-data.js";
import { attachDiagnostics } from "../../src/runner/steps.js";
import { executeCases } from "../../src/runner/cases.js";
import { runRoutes } from "../../src/routes/runs.js";
import { openStore } from "../../src/storage/projects.js";
import { createPlanner } from "../../src/agents/planner.js";
import {
  presetStore,
  createPresets,
  maskAccount,
} from "../../src/storage/preset-store.js";

test("plan validation supports hover, select, clear, url and scoped click", () => {
  const steps = validate(
    [
      { site: "web", action: "open", caseName: "表单与表格" },
      { site: "web", action: "hover", target: "更多操作", caseName: "表单与表格" },
      {
        site: "web",
        action: "select",
        target: "状态筛选",
        value: "已发布",
        caseName: "表单与表格",
      },
      { site: "web", action: "clear", target: "搜索框", caseName: "表单与表格" },
      {
        site: "web",
        action: "click",
        scope: "夏日活动",
        target: "详情",
        caseName: "表单与表格",
      },
      { site: "web", action: "url", target: "/detail", caseName: "表单与表格" },
      { site: "web", action: "see", target: "夏日活动", caseName: "表单与表格" },
    ],
    ["web"],
  );
  assert.equal(steps[2].label, "选择「状态筛选」 → 已发布");
  assert.equal(steps[4].scope, "夏日活动");
  assert.equal(steps[4].label, "在「夏日活动」内点击「详情」");
  assert.equal(steps[5].label, "验证地址「/detail」");

  assert.throws(
    () =>
      validate(
        [
          { site: "web", action: "open" },
          { site: "web", action: "select", target: "状态筛选", value: "" },
          { site: "web", action: "see", target: "ok" },
        ],
        ["web"],
      ),
    /步骤文字/,
  );
  assert.throws(
    () =>
      validate(
        [
          { site: "web", action: "open" },
          { site: "web", action: "clear", target: "登录密码" },
          { site: "web", action: "see", target: "ok" },
        ],
        ["web"],
      ),
    /手动登录/,
  );
});

test("data policy allows read-only hover/url/select/clear and blocks unsafe writes", () => {
  const safe = validate(
    [
      { site: "web", action: "open" },
      { site: "web", action: "hover", target: "帮助" },
      { site: "web", action: "select", target: "分类", value: "全部" },
      { site: "web", action: "clear", target: "搜索关键词" },
      { site: "web", action: "url", target: "/list" },
      { site: "web", action: "see", target: "列表" },
    ],
    ["web"],
  );
  assert.doesNotThrow(() => checkDataPlan(safe, ""));

  const unsafeClear = validate(
    [
      { site: "web", action: "open" },
      { site: "web", action: "clear", target: "用户昵称" },
      { site: "web", action: "see", target: "ok" },
    ],
    ["web"],
  );
  assert.throws(() => checkDataPlan(unsafeClear, ""), /测试数据保护/);

  const unsafeSelect = validate(
    [
      { site: "web", action: "open" },
      { site: "web", action: "select", target: "批量操作", value: "删除" },
      { site: "web", action: "see", target: "ok" },
    ],
    ["web"],
  );
  assert.throws(() => checkDataPlan(unsafeSelect, ""), /测试数据保护/);
});

test("attachDiagnostics captures sanitized console, pageerror and HTTP >=400 failures", () => {
  const page = new EventEmitter();
  const diag = attachDiagnostics(page);

  page.emit("console", {
    type: () => "log",
    text: () => "ignored info",
  });
  page.emit("console", {
    type: () => "error",
    text: () =>
      "Failed at https://secret.example.com/app?token=abc bearer secret123",
  });
  page.emit("pageerror", new Error("Cannot read properties of undefined"));
  page.emit("response", {
    status: () => 200,
    url: () => "https://example.com/api/ok",
    request: () => ({ method: () => "GET" }),
  });
  page.emit("response", {
    status: () => 502,
    url: () => "https://example.com/api/orders?token=xyz",
    request: () => ({ method: () => "POST" }),
  });

  assert.equal(diag.consoleErrors.length, 2);
  assert.ok(!diag.consoleErrors[0].includes("secret.example.com"));
  assert.ok(!diag.consoleErrors[0].includes("secret123"));
  assert.match(diag.consoleErrors[1], /^PageError: Cannot read properties/);
  assert.deepEqual(diag.networkErrors, ["POST /api/orders → HTTP 502"]);
});

test("planner.analyze forwards diagnostics to the model", async () => {
  let seenPrompt = "";
  const planner = createPlanner({
    invoke: async (_a, prompt) => {
      seenPrompt = prompt;
      return { summary: "接口 500 导致页面验证失败" };
    },
  });
  const text = await planner.analyze(
    {},
    {
      goal: "验证列表页",
      results: [
        {
          label: "验证可见「订单列表」",
          ok: false,
          error: "等待目标或页面超时",
          diagnostics: { networkErrors: ["GET /api/list → HTTP 500"] },
        },
      ],
    },
  );
  assert.equal(text, "接口 500 导致页面验证失败");
  assert.match(seenPrompt, /GET \/api\/list → HTTP 500/);
});

test("executeCases stops promptly when abortRequested is set", async () => {
  const r = {
    id: 1,
    goal: "测试中止",
    plan: [
      { caseName: "用例一", site: "web", action: "open", label: "打开" },
      { caseName: "用例一", site: "web", action: "see", label: "验证一" },
      { caseName: "用例二", site: "web", action: "open", label: "打开二" },
      { caseName: "用例二", site: "web", action: "see", label: "验证二" },
    ],
    results: [],
    status: "running",
  };
  let executed = 0;
  await executeCases(r, {
    prepare: async () => ({}),
    closePages: async () => {},
    save: () => {},
    step: async (_rt, c) => {
      executed++;
      if (executed === 1) r.abortRequested = true;
      return { label: c.label, ok: true };
    },
  });
  assert.equal(executed, 1);
  assert.equal(r.status, "blocked");
  assert.equal(r.cases[0].status, "blocked");
  assert.equal(r.cases[1].status, "blocked");
  assert.match(r.error, /已中止/);
});

test("run routes support aborting queued/running runs, deleting runs and cleaning old screenshots", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "relay-opt-"));
  try {
    const oldShot = path.join(dir, "old-1.png");
    const recentShot = path.join(dir, "recent-1.png");
    const delShot = path.join(dir, "del-1.png");
    fs.writeFileSync(oldShot, "x");
    fs.writeFileSync(recentShot, "x");
    fs.writeFileSync(delShot, "x");

    let aborted = false;
    const running = { id: 4, status: "running", results: [] };
    Object.defineProperty(running, "_abort", {
      value: () => (aborted = true),
      configurable: true,
    });
    const state = {
      runs: [
        running,
        { id: 3, status: "queued", results: [] },
        {
          id: 2,
          status: "passed",
          end: Date.now(),
          results: [{ ok: true, shot: "recent-1.png" }],
        },
        {
          id: 1,
          status: "passed",
          end: Date.now() - 20 * 86400000,
          results: [{ ok: true, shot: "old-1.png" }],
        },
        {
          id: 5,
          status: "failed",
          end: Date.now(),
          results: [{ ok: false, shot: "del-1.png" }],
        },
      ],
    };

    // Abort queued removes it
    runRoutes["/abort"]({ state }, { id: 3 });
    assert.ok(!state.runs.some((r) => r.id === 3));

    // Abort running flags and invokes _abort
    runRoutes["/abort"]({ state }, { id: 4 });
    assert.equal(running.abortRequested, true);
    assert.equal(aborted, true);

    // Delete finished run removes record + screenshot
    runRoutes["/delete-run"]({ state, dir }, { id: 5 });
    assert.ok(!state.runs.some((r) => r.id === 5));
    assert.equal(fs.existsSync(delShot), false);

    // Cleanup removes old screenshot and keeps recent screenshot
    const out = runRoutes["/cleanup"](
      { state, dir, save: () => {}, view: (s) => s },
      { keepRuns: 30, maxAgeDays: 14 },
    );
    assert.equal(out.removedShots, 1);
    assert.equal(fs.existsSync(oldShot), false);
    assert.equal(fs.existsSync(recentShot), true);
    assert.equal(state.runs.find((r) => r.id === 1).results[0].shot, undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("incremental SQLite save persists updates and deletions across reopen", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "relay-db-"));
  try {
    const s1 = openStore(dir);
    s1.store.projects[0].runs.push(
      { id: 10, status: "waiting", title: "A" },
      { id: 11, status: "passed", title: "B" },
    );
    s1.save();
    // Modify one run and delete another
    s1.store.projects[0].runs[0].status = "passed";
    s1.store.projects[0].runs.pop();
    s1.save();
    // No-op save should also succeed cleanly
    s1.save();
    s1.close();

    const s2 = openStore(dir);
    assert.equal(s2.store.projects[0].runs.length, 1);
    assert.equal(s2.store.projects[0].runs[0].id, 10);
    assert.equal(s2.store.projects[0].runs[0].status, "passed");
    s2.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("presetStore encrypts credentials on disk, masks public view and supports add/remove", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "relay-preset-"));
  const testKey = Buffer.alloc(32, 7);
  try {
    const store1 = createPresets(presetStore(dir, "default", () => testKey));
    const pub = store1.add({
      site: "web",
      name: "测试账号",
      username: "qa.user@example.com",
      password: "SuperSecretPassword!",
      note: "邮箱密码登录",
    });
    assert.equal(pub.name, "测试账号");
    assert.equal(pub.accountHint, "qa***@example.com");
    assert.equal(pub.hasPassword, true);
    assert.equal("password" in pub, false);
    assert.equal("username" in pub, false);
    assert.equal(maskAccount("13800138000"), "13***00");

    // Raw encrypted file must not leak plaintext credentials
    const raw = fs.readFileSync(path.join(dir, "presets", "default.bin"));
    assert.equal(raw.includes("SuperSecretPassword!"), false);
    assert.equal(raw.includes("qa.user@example.com"), false);

    // Reload across reopen
    const store2 = createPresets(presetStore(dir, "default", () => testKey));
    assert.equal(store2.list().length, 1);
    const full = store2.get(pub.id);
    assert.equal(full.username, "qa.user@example.com");
    assert.equal(full.password, "SuperSecretPassword!");

    // Reject duplicate name on same site
    assert.throws(
      () =>
        store2.add({
          site: "web",
          name: "测试账号",
          username: "other@example.com",
        }),
      /同名/,
    );

    store2.remove(pub.id);
    assert.equal(store2.list().length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("account preset placeholders pass plan validation and data policy while raw passwords stay blocked", () => {
  const loginSteps = validate(
    [
      { site: "web", action: "open", caseName: "密码登录" },
      {
        site: "web",
        action: "fill",
        target: "邮箱",
        value: "{{account.username}}",
        caseName: "密码登录",
      },
      {
        site: "web",
        action: "fill",
        target: "密码",
        value: "{{account.password}}",
        caseName: "密码登录",
      },
      { site: "web", action: "click", target: "登录", caseName: "密码登录" },
      { site: "web", action: "see", target: "欢迎回来", caseName: "密码登录" },
    ],
    ["web"],
  );
  assert.doesNotThrow(() => checkDataPlan(loginSteps, ""));

  assert.throws(
    () =>
      validate(
        [
          { site: "web", action: "open" },
          { site: "web", action: "fill", target: "密码", value: "plain123" },
          { site: "web", action: "see", target: "ok" },
        ],
        ["web"],
      ),
    /手动登录/,
  );
});
