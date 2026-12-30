import test from "node:test";
import assert from "node:assert/strict";
import { executeCases } from "../../src/runner/cases.js";
import { groupCases, setupFor } from "../../src/domain/cases.js";
import { createQueue } from "../../src/runner/queue.js";

function plan(...steps) {
  return steps.map(([caseName, action]) => ({ caseName, action, site: "web" }));
}
async function run(plan, step) {
  const task = { goal: "test", results: [], plan };
  let context = 0;
  await executeCases(task, {
    prepare: () => ++context,
    closePages() {},
    save() {},
    step,
  });
  return task;
}
test("a successful retry stops immediately and retains prior evidence", async () => {
  const task = await run(plan(["A", "open"]), (n) => ({
    ok: n === 2,
    shot: n + ".png",
  }));
  assert.equal(task.status, "passed");
  assert.equal(task.cases[0].attempts.length, 2);
  assert.equal(task.cases[0].attempts[0].results[0].shot, "1.png");
  assert.equal(task.results[0].shot, "2.png");
});
test("three failures block dependent cases and allow fresh ones", async () => {
  const task = await run(
    plan(["A", "open"], ["B", "see"], ["A", "open"]),
    (n) => ({ ok: n > 3 }),
  );
  assert.deepEqual(
    task.cases.map((c) => [c.status, c.attempts.length]),
    [
      ["failed", 3],
      ["blocked", 0],
      ["passed", 1],
    ],
  );
  assert.equal(task.results[1].skipped, true);
});
test("a broken setup does not count as three business failures", async () => {
  const task = await run(plan(["A", "open"], ["B", "click"]), (n, c) => ({
    ok: c.action === "open" && n !== 2,
  }));
  assert.equal(task.status, "blocked");
  assert.deepEqual(
    task.cases[1].attempts.map((a) => a.status),
    ["failed", "blocked", "failed"],
  );
});
test("retest reconstructs navigation without replaying stale edits across reload", () => {
  const task = {
    goal: "test",
    plan: plan(
      ["first", "open"],
      ["first", "menu"],
      ["first", "fill"],
      ["second", "reload"],
      ["second", "see"],
    ),
  };
  assert.deepEqual(
    setupFor(task, groupCases(task.plan)[1]).map((c) => c.action),
    ["open", "menu"],
  );
});
test("timeout approvals respect queue order and prevent overlapping runs", async () => {
  const tasks = [
    { id: 2, status: "queued" },
    { id: 1, status: "waiting", deadline: 0 },
  ];
  const started = [];
  let resume;
  const queue = createQueue({
    allRuns: () => tasks,
    save() {},
    execute: async (r) => {
      started.push(r.id);
      if (r.id === 1) await new Promise((resolve) => (resume = resolve));
      r.status = "passed";
    },
  });
  queue.tick();
  queue.tick();
  assert.deepEqual(started, [1]);
  assert.equal(tasks[1].approval, "超时无异议");
  resume();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(started, [1, 2]);
});
