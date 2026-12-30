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
