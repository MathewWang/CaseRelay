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
test("only explicitly started tasks enter the queue, even after a legacy deadline", async () => {
  const tasks = [
    { id: 2, status: "queued" },
    { id: 1, status: "queued" },
    { id: 3, status: "waiting", deadline: 0 },
    { id: 4, status: "confirmed", deadline: 0 },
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
  assert.deepEqual(
    tasks.slice(2).map((t) => t.status),
    ["waiting", "confirmed"],
  );
  resume();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(started, [1, 2]);
});

test("different projects overlap, same project waits, lowering limits drains safely", async () => {
  const { createSlots } = await import("../../src/runner/slots.js");
  const slots = createSlots();
  for (const invalid of [0, 1.2, 5, "2"])
    assert.throws(() => slots.setLimit(invalid));
  const runs = ["A", "A", "B", "C"].map((project, id) => ({
    id,
    project,
    status: "queued",
  }));
  const started = [],
    release = [];
  const queue = createQueue({
    slots,
    allRuns: () => runs,
    projectOf: (r) => r.project,
    save() {},
    execute: async (r) => {
      started.push(r.id);
      await new Promise((resolve) => (release[r.id] = resolve));
      r.status = "passed";
    },
  });
  const finish = async (id) => {
    release[id]();
    await new Promise((r) => setImmediate(r));
  };
  queue.tick();
  assert.deepEqual(started, [0, 2]);
  slots.setLimit(1);
  await finish(0);
  assert.deepEqual(started, [0, 2]);
  await finish(2);
  assert.deepEqual(started, [0, 2, 1]);
  slots.setLimit(4);
  queue.tick();
  assert.deepEqual(started, [0, 2, 1, 3]);
  await finish(1);
  await finish(3);
  assert.equal(slots.used, 0);
});
