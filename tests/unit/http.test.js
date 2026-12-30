import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "../../src/app.js";
const host = "127.0.0.1:4317",
  origin = "http://" + host;
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "relay-http-"));
  const app = createApp({
    port: 4317,
    dir,
    provider: {
      async connection() {
        return { ok: true, version: "test" };
      },
    },
  });
  t.after(async () => {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return (url, payload = {}, headers = {}) =>
    app.inject({
      url,
      method: "POST",
      headers: { host, origin, ...headers },
      payload,
    });
}
test("local JSON API requires a matching host and origin", async (t) => {
  const post = fixture(t);
  assert.equal((await post("/state")).statusCode, 200);
  for (const headers of [
    { origin: "https://example.com" },
    { host: "localhost" },
    { origin: "" },
  ])
    assert.equal((await post("/state", {}, headers)).statusCode, 400);
});
test("provider injection is used by the status endpoint", async (t) => {
  const post = fixture(t);
  assert.equal((await post("/agent-status")).json().version, "test");
});
test("projects isolate settings and validate explicit project ids", async (t) => {
  const post = fixture(t);
  const next = (await post("/projects/create", { name: "Another" })).json();
  const projectId = next.id;
  const updated = await post("/settings", {
    projectId,
    repo: "https://github.com/owner/repo.git",
  });
  assert.equal(updated.json().env.repo, "owner/repo");
  assert.equal((await post("/state")).json().env.repo, "");
  assert.equal((await post("/state", { projectId: "absent" })).statusCode, 400);
});

test("switching providers keeps local model and sources isolated", async (t) => {
  const post = fixture(t);
  const fields = { web: "https://example.com", admin: "", repo: "" };
  await post("/agent", {
    name: "Original",
    kind: "codex",
    model: "test-model",
    files: "README.md",
  });
  assert.equal(
    (await post("/settings", { ...fields, kind: "other" })).statusCode,
    400,
  );
  const switched = (
    await post("/settings", { ...fields, kind: "antigravity" })
  ).json();
  assert.equal(switched.agent.kind, "antigravity");
  assert.equal(switched.agent.files, "");
  assert.equal(switched.agent.model, "");
  const back = (await post("/settings", { ...fields, kind: "codex" })).json();
  assert.equal(back.agent.model, "test-model");
  assert.equal(back.agent.files, "README.md");
});
