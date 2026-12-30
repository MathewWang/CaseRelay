import test from "node:test";
import assert from "node:assert/strict";
import { summarize, settle, unresolved } from "../../cloud/followup.mjs";
const parent = {
  status: "partial",
  report: {
    cases: [{ status: "passed" }],
    steps: ["original"],
    pending: [{ childId: "abc", active: true }, { name: "missing" }],
  },
};
test("a follow-up keeps the original evidence and completes only when every item has an outcome", () => {
  const next = settle(parent, { itemIndex: 0, id: "abc", status: "passed" });
  assert.equal(next.status, "partial");
  assert.equal(unresolved(next), 1);
  assert.equal(parent.report.pending[0].active, true);
  assert.deepEqual(next.report.steps, ["original"]);
  next.report.pending[1].result = "skipped";
  const done = summarize(next);
  assert.equal(done.status, "completed");
  assert.equal(done.progress, "通过 2 条 · 跳过 1 项");
  assert.throws(() =>
    settle(next, { id: "abc", itemIndex: 0, status: "passed" }),
  );
});
test("partial, blocked and cancelled follow-ups still require an explicit decision", () => {
  for (const status of ["blocked", "cancelled", "partial"]) {
    const next = settle(parent, { id: "abc", itemIndex: 0, status });
    assert.equal(unresolved(next), 2);
    assert.equal(next.report.pending[0].active, false);
  }
});
test("closing tasks cannot turn failures or environmental blocks into passes", () => {
  for (const status of ["failed", "blocked"]) {
    const task = summarize({ status, report: { pending: [] } });
    assert.equal(task.status, "completed");
    assert.ok(task.hasIssues);
    assert.match(task.progress, /失败|阻塞/);
  }
  const next = settle(parent, { id: "abc", itemIndex: 0, status: "failed" });
  next.report.pending[1].result = "skipped";
  assert.match(summarize(next).progress, /失败 1 条/);
});

import { taskFilter, followUpStatus } from "../../cloud/followup.mjs";
test("only test tasks count toward the dashboard limit; plans stay on the shelf", () => {
  const plans = [],
    r = { owner: "me", routineId: "r" };
  const rows = [
    { parentId: "main", status: "blocked" },
    { ...r, status: "review", id: "draft" },
    { ...r, status: "archived" },
    { ...r, status: "confirmed", owner: "other" },
    { ...r, status: "blocked", planRef: "r", id: "execution" },
    { id: "main", status: "partial" },
    { id: "normal", status: "review" },
  ];
  assert.deepEqual(
    rows.filter(taskFilter("me", plans)).map((t) => t.id),
    ["execution", "main", "normal"],
  );
  assert.deepEqual(
    plans.map((t) => t.id),
    ["draft"],
  );
  assert.equal(
    followUpStatus({
      pending: [
        { active: true, result: "review" },
        { active: false, result: "blocked" },
      ],
    }),
    "review",
  );
});
