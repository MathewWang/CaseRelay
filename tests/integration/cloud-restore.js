import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import { createApp } from "../../src/app.js";
import { openStore } from "../../src/storage/projects.js";
import { recoveryWork } from "../../cloud/recovery.mjs";
import { confirmPlan } from "../../cloud/review.mjs";
import { validate } from "../../src/domain/plan.js";
import { setTimeout as wait } from "node:timers/promises";

const dir = fs.mkdtempSync(os.tmpdir() + "/caserelay-recovery-");
const site = createServer((req, res) => {
  res.setHeader("content-type", "text/html");
  res.end("<h1>Ready</h1>");
});
site.listen(0, "127.0.0.1");
await once(site, "listening");
const origin = "https://team.example.com",
  port = 14754,
  device = crypto.randomUUID(),
  token = "a".repeat(64);
const projects = [
  {
    id: "default",
    name: "Recovered",
    kind: "codex",
    repo: "",
    admin: "",
    web: "http://127.0.0.1:" + site.address().port,
  },
];
fs.writeFileSync(
  dir + "/team.json",
  JSON.stringify({
    origin,
    api: "https://example.execute-api.us-east-2.amazonaws.com",
  }),
);
const base = {
  owner: "user",
  projectId: "default",
  device,
  sites: ["web"],
  goal: "read",
  title: "smoke",
};
const source = {
  ...base,
  id: "1-" + crypto.randomUUID(),
  status: "failed",
  planInputs: validate(
    [
      { action: "open", site: "web" },
      { action: "see", site: "web", target: "Ready" },
    ],
    base.sites,
  ),
  report: { cases: [{ name: "业务流程", status: "failed" }] },
};
let task = {
  ...base,
  id: "2-" + crypto.randomUUID(),
  status: "queued",
  sourceId: source.id,
};
const updates = [];
const original = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const b = JSON.parse(opts.body);
  assert.equal(b.device, device);
  if (b.action === "configure") return Response.json({});
  if (b.action === "poll")
    return Response.json({
      tasks: ["queued", "running", "approved"].includes(task.status)
        ? [await recoveryWork(task, async () => source)]
        : [],
    });
  assert.equal(b.action, "update");
  updates.push(b.status);
  task = {
    ...task,
    status: b.status,
    progress: b.progress,
    report: b.report || task.report,
    planContext: b.report?.context || task.planContext,
  };
  return Response.json({
    storedPlan: true,
    storedResult: b.status === "passed",
  });
};
const app = createApp({ origin, port, dir, consent: async () => true });
try {
  await app.listen({ port: 0, host: "127.0.0.1" });
  let key = "";
  async function post(url, payload = {}) {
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
  }
  key = (await post("/pair/redeem", await post("/pair/authorize"))).key;
  await post("/team/restore", { device, projects });
  await post("/team/restore", { device, projects, token });
  async function until(status) {
    for (
      let i = 0;
      i < 120 && task.status !== status && task.status !== "blocked";
      i++
    ) {
      await post("/team/wake");
      await wait(100);
    }
    assert.equal(task.status, status, task.progress);
  }
  await until("review");
  assert(!fs.existsSync(dir + "/" + task.id + ".proposal"));
  assert.deepEqual(updates, ["planning", "review"]);
  task = {
    ...confirmPlan(task),
    status: "approved",
    planInputs: task.report.inputs,
    planRef: task.id,
  };
  await until("passed");
  assert.equal(task.report.cases[0].status, "passed");
  assert.equal(task.report.steps.length, 2);
  assert.equal((await post("/team/cache", { device })).runs, 0);
  await app.close();
  const db = openStore(dir);
  try {
    assert.equal(db.allRuns().length, 1);
    assert(db.allRuns()[0].cloudSyncedAt);
  } finally {
    db.close();
  }
} finally {
  globalThis.fetch = original;
  await app.close();
  site.close();
  fs.rmSync(dir, { force: true, recursive: true });
}
