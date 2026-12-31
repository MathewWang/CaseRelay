import { isConsoleOrigin } from "../../src/domain/origin.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import { openStore } from "../../src/storage/projects.js";
import { blindPlan, validateBlind } from "../../src/domain/blind.js";
import { createApp } from "../../src/app.js";
import { defineProvider } from "../../src/sdk.js";
function tmp(t) {
  const dir = fs.mkdtempSync(os.tmpdir() + "/caserelay-");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
test("SQLite migrates once, retains snapshots and persists cancellations", (t) => {
  const dir = tmp(t);
  const original = {
    projects: [
      {
        id: "default",
        name: "demo",
        runs: [
          { id: 2, status: "passed" },
          { id: 1, status: "waiting" },
        ],
      },
    ],
  };
  fs.writeFileSync(dir + "/state.json", JSON.stringify(original));
  const a = openStore(dir);
  assert.deepEqual(a.store, original);
  a.save();
  a.store.projects[0].runs.pop();
  a.save();
  a.close();
  const b = openStore(dir);
  assert.equal(b.allRuns().length, 1);
  assert.equal(b.allRuns()[0].status, "passed");
  assert.deepEqual(JSON.parse(fs.readFileSync(dir + "/state.json")), original);
  b.close();
});
test("blind checks constrain provider output, ignore stale labels and validate edits", async () => {
  const data = await blindPlan(
    { web: { text: "商品目录\n123456\n帮助" }, admin: { text: "权限不足" } },
    { pickLandmarks: async () => [{ site: "web", target: "编造的目标" }] },
  );
  assert.equal(data.pending.length, 1);
  assert.ok(data.steps.some((x) => x.action === "reload"));
  assert.deepEqual(
    data.steps.filter((x) => x.action === "see").map((s) => s.target),
    ["商品目录", "商品目录", "帮助"],
  );
  for (const action of ["fill", "click", "menu", "enter"])
    assert.throws(() =>
      validateBlind(data.steps.map((s, i) => (i === 1 ? { ...s, action } : s))),
    );
});
test("invalid SDK adapters fail immediately", () =>
  assert.throws(() => defineProvider({})));
test("cloud access requires trusted origin, one-time ticket and revocable local authorization", async (t) => {
  const origin = "https://tests.example.com",
    host = "127.0.0.1:4317",
    base = "http://" + host;
  const app = createApp({ dir: tmp(t), port: 4317, origin });
  t.after(() => app.close());
  const post = (from, url, payload = {}, key = "") =>
    app.inject({
      method: "POST",
      url,
      payload,
      headers: { origin: from, host, authorization: "Bearer " + key },
    });
  assert.equal((await post(origin, "/state")).statusCode, 401);
  const { code } = (await post(base, "/pair/start")).json();
  assert.ok(code);
  assert.equal(
    (await post("https://wrong.example", "/pair/redeem", { code })).statusCode,
    400,
  );
  const res = await post(origin, "/pair/redeem", { code });
  const { key } = res.json();
  assert.ok(key);
  assert.equal((await post(origin, "/pair/redeem", { code })).statusCode, 401);
  assert.equal((await post(origin, "/state", {}, key)).statusCode, 403);
  assert.equal((await post(origin, "/agent", {}, key)).statusCode, 403);
  assert.equal((await post(origin, "/pair/start", {}, key)).statusCode, 403);
  await post(base, "/pair/revoke");
  assert.equal((await post(origin, "/state", {}, key)).statusCode, 401);
});

test("workspace uses a single canonical HTTPS origin", () => {
  assert.ok(isConsoleOrigin("https://tests.example.com"));
  assert.ok(isConsoleOrigin("https://dexample.cloudfront.net"));
  for (const origin of [
    "http://tests.example.com",
    "https://*.example.com",
    "https://user@tests.example.com",
    "https://tests.example.com:8888",
    "https://tests.example.com/path",
    "https://127.0.0.1",
    "https://localhost",
    "https://tests.example.com?x",
  ])
    assert.equal(isConsoleOrigin(origin), false);
});

test("inline setup requires local consent and only returns project metadata", async (t) => {
  const dir = tmp(t),
    origin = "https://team.example.com";
  fs.writeFileSync(
    dir + "/team.json",
    JSON.stringify({
      origin,
      api: "https://example.execute-api.us-east-2.amazonaws.com",
    }),
  );
  let approved = false;
  const app = createApp({
    dir,
    origin,
    port: 4317,
    consent: async () => approved,
  });
  t.after(() => app.close());
  const post = (url, payload = {}, key = "") =>
    app.inject({
      method: "POST",
      url,
      payload,
      headers: {
        host: "127.0.0.1:4317",
        origin,
        authorization: "Bearer " + key,
      },
    });
  assert.equal((await post("/pair/authorize")).statusCode, 400);
  assert.equal((await post("/team/setup")).statusCode, 401);
  assert.equal((await post("/team/presets")).statusCode, 401);
  approved = true;
  const { code } = (await post("/pair/authorize")).json();
  assert.ok(code);
  const { key } = (await post("/pair/redeem", { code })).json();
  const config = {
    projectId: "default",
    web: "https://example.com",
    admin: "",
    name: "Example",
    repo: "owner/repo",
  };
  assert.equal(
    (await post("/team/setup", { ...config, web: "bad" }, key)).statusCode,
    400,
  );
  assert.equal((await post("/team/project", {}, key)).json().name, "默认项目");
  const project = (await post("/team/setup", config, key)).json();
  assert.equal(project.error, undefined);
  assert.equal(project.name, "Example");
  assert.equal(project.env.web, config.web);
  const restore = { projectId: config.projectId, action: "restore" };
  assert.equal((await post("/presets", restore, key)).statusCode, 403);
  const restored = await post("/team/presets", restore, key);
  assert.equal(restored.statusCode, 200);
  assert.deepEqual(restored.json().presets, []);
  assert.ok(
    !("agent" in project || "runs" in project || "accounts" in project),
  );
  assert.equal(
    (
      await post(
        "/team/site",
        { ...config, action: "logout", site: "web" },
        key,
      )
    ).statusCode,
    400,
  );
  assert.equal((await post("/settings", config, key)).statusCode, 403);
});

test("one device keeps both project bindings and its limit after restart", async (t) => {
  const dir = tmp(t),
    origin = "https://team.example.com",
    port = 14753;
  fs.writeFileSync(
    dir + "/team.json",
    JSON.stringify({
      origin,
      api: "https://example.execute-api.us-east-2.amazonaws.com",
    }),
  );
  const device = crypto.randomUUID(),
    token = "a".repeat(64);
  let available = true;
  const provider = {
    connection: async () => ({
      ok: available,
      version: available ? "test" : "Agent 未登录",
    }),
  };
  const configs = [];
  t.mock.method(globalThis, "fetch", async (_url, opts) => {
    const body = JSON.parse(opts.body);
    assert.equal(body.device, device);
    assert.equal(opts.headers.authorization, "Bearer " + token);
    if (body.action === "configure") {
      if (body.projects.some((p) => p.project === "unavailable"))
        return Response.json({}, { status: 503 });
      configs.push(body);
    }
    return Response.json({ tasks: [] });
  });
  async function connect() {
    const app = createApp({
      dir,
      port,
      origin,
      provider,
      consent: async () => true,
    });
    let key = "";
    const post = async (url, payload = {}) => {
      const r = await app.inject({
        method: "POST",
        url,
        payload,
        headers: {
          host: "127.0.0.1:" + port,
          origin,
          authorization: "Bearer " + key,
        },
      });
      assert.equal(r.statusCode, 200, r.json().error);
      return r.json();
    };
    const { code } = await post("/pair/authorize");
    key = (await post("/pair/redeem", { code })).key;
    return { app, post };
  }
  const { app, post } = await connect();
  const setup = async (id, name) =>
    post("/team/setup", {
      projectId: id,
      name,
      web: "https://" + name + ".example.com",
      admin: "",
      repo: "team/" + name,
    });
  await setup("default", "alpha");
  await post("/team/connect", {
    projectId: "default",
    device,
    token,
    images: true,
  });
  const { id } = await post("/team/create", { name: "beta" });
  await setup(id, "beta");
  await post("/team/connect", { projectId: id, device, images: false });
  await post("/team/limit", { device, limit: 3 });
  await app.close();
  assert.equal(configs.length, 3);
  assert.deepEqual(
    configs.at(-1).projects.map((x) => x.repo),
    ["team/alpha", "team/beta"],
  );
  assert.ok(!JSON.stringify(configs).includes("alpha.example.com"));
  assert.deepEqual(
    JSON.parse(fs.readFileSync(dir + "/binding.json")).projects.map(
      (p) => p.images,
    ),
    [true, false],
  );
  const next = await connect();
  const project = await next.post("/team/project", { projectId: id });
  assert.equal(project.limit, 3);
  assert.deepEqual(project.linked, ["default", id]);
  assert.equal(project.name, "beta");
  const edit = {
    device,
    projectId: id,
    name: "updated",
    web: "https://new.example.com",
    admin: "https://admin.example.com",
    repo: "org/new",
  };
  await assert.rejects(
    next.post("/team/setup", { ...edit, device: "wrong" }),
    /关联该项目/,
  );
  await assert.rejects(
    next.post("/team/setup", { ...edit, name: "unavailable" }),
    /同步失败/,
  );
  assert.equal(
    (await next.post("/team/project", { projectId: id })).name,
    "beta",
  );
  const saved = await next.post("/team/setup", edit);
  assert.equal(saved.name, "updated");
  assert.equal(saved.env.admin, edit.admin);
  assert.deepEqual(
    configs.at(-1).projects.map((p) => p.repo),
    ["team/alpha", "org/new"],
  );
  assert.deepEqual(configs.at(-1).projects[1].sites, ["web", "admin"]);
  assert.equal(configs.at(-1).limit, 3);
  assert.ok(!JSON.stringify(configs).includes("admin.example.com"));
  const binding = JSON.parse(fs.readFileSync(dir + "/binding.json"));
  assert.deepEqual(
    binding.projects.map((p) => p.images),
    [true, false],
  );
  assert.deepEqual(JSON.parse(binding.projects[1].config)[1], saved.env);
  const switchTo = {
    device,
    projectId: id,
    agentOnly: true,
    kind: "antigravity",
  };
  assert.equal(saved.canSwitchAgent, true);
  await assert.rejects(
    next.post("/team/setup", { ...switchTo, device: "other" }),
    /设备关联/,
  );
  available = false;
  await assert.rejects(next.post("/team/setup", switchTo), /未登录/);
  assert.equal(
    (await next.post("/team/project", { projectId: id })).agentKind,
    "codex",
  );
  available = true;
  const changed = await next.post("/team/setup", {
    ...switchTo,
    web: "https://wrong.example.com",
    name: "ignored",
  });
  assert.deepEqual(changed, { ...saved, agentKind: "antigravity" });
  assert.equal(
    (await next.post("/team/project", { projectId: "default" })).agentKind,
    "codex",
  );
  const after = JSON.parse(fs.readFileSync(dir + "/binding.json"));
  assert.deepEqual(after.projects[0], binding.projects[0]);
  assert.equal(after.device, binding.device);
  assert.equal(after.projects[1].images, binding.projects[1].images);
  assert.equal(JSON.parse(after.projects[1].config)[2].kind, "antigravity");
  assert.deepEqual(
    await next.post("/team/setup", { ...switchTo, kind: "codex" }),
    saved,
  );
  await next.app.close();
});

test("team blind checks retain one refresh case per site", async () => {
  const data = await blindPlan(
    { web: { text: "首页推荐\n详情" }, admin: { text: "运营配置\n列表" } },
    { pickLandmarks: async () => [] },
    {},
    "",
    1,
  );
  assert.deepEqual(
    data.steps.filter((x) => x.action === "open").map((x) => x.site),
    ["web", "admin"],
  );
  assert.equal(data.steps.filter((x) => x.action === "reload").length, 2);
});
